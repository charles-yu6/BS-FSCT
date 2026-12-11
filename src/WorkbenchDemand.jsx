import { sumSkuUnits, ceilUnits } from './unit-count.js'
import React, { useState } from 'react'
import { Dialog } from './controls'
import { months } from './model'
import { sum } from './delivery-model'
import { formatQty } from './workbench-1125'
import { Delivery } from './Delivery'
import { channelNames } from './activity-planning'
import { procurementRows } from './forecast-stock'

function Fact({ label, value }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{value === '' || value == null ? '未填写' : value}</dd>
    </div>
  )
}

export function ProductFacts({ product: p }) {
  const sample = p.category === 'POSM1'
  const applicability =
    p.pairType === '其他' ? '不适用' : !p.pairType ? '待确认小样类型' : ''
  return (
    <div className="product-facts">
      {p.fullName && p.fullName !== p.shortName && (
        <p className="product-fullname">{p.fullName}</p>
      )}
      <dl className="product-key-facts">
        <Fact label="Category" value={p.category} />
        <Fact label="源 RRP（元/件）" value={p.rrp} />
        <Fact label="SF DY仓（件）" value={p.sfdy == null ? null : formatQty(p.sfdy)} />
      </dl>
      <section>
        <h3>商品编码</h3>
        <dl className="product-codes">
          <Fact label="OMS商家编码" value={p.omsCode} />
          <Fact label="Gcode" value={p.gcode} />
          <Fact label="*DmdUnit" value={p.dmdUnit} />
          <Fact label="品牌CN码" value={p.cnCode} />
        </dl>
      </section>
      {sample && (
        <section>
          <h3>小样配套</h3>
          <dl className="product-pair-facts">
            <Fact label="小样类型" value={p.pairType} />
            {applicability && !p.origin && !p.texture ? (
              <Fact label="产地与质地" value={applicability} />
            ) : (
              <>
                <Fact label="产地" value={p.origin || applicability} />
                <Fact label="质地" value={p.texture || applicability} />
              </>
            )}
          </dl>
        </section>
      )}
      <details className="product-source-facts">
        <summary>来源资料</summary>
        <dl>
          <Fact label="类别" value={p['类别']} />
          <Fact label="Category1" value={p.category1} />
          <Fact label="Channel" value={p.channel} />
          {!p.fullName && <Fact label="产品名称" value={p.fullName} />}
        </dl>
      </details>
    </div>
  )
}

export function DemandTrace({ title, entries, close }) {
  return (
    <Dialog wide title={title} onClose={close}>
      <div className="wb-editor">
        <div className="wb-scroll ledger-grid">
          <table>
            <thead>
              <tr>
                {[
                  '计划 / 渠道',
                  '组件 / OMS',
                  '用途',
                  '适用规格',
                  '父行数量',
                  '件 / 套',
                  '分月比例',
                  '需求件数',
                ].map((h) => (
                  <th key={h}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {entries.map(({ block: b, line: l }, i) => (
                <tr key={i}>
                  <th>
                    {b.name}
                    <small>
                      {channelNames[b.channel] || b.channel} · {b.month}
                    </small>
                  </th>
                  <td>
                    {l.product.shortName}
                    <small>{l.product.omsCode}</small>
                  </td>
                  <td>{l.role}</td>
                  <td>{l.groupName}</td>
                  <td>
                    {formatQty(b.n)} {b.cat === 'SINGLE' ? '件' : '套'}
                  </td>
                  <td>{formatQty(l.qty)}</td>
                  <td>{l.ratio * 100}%</td>
                  <td>{formatQty(l.demand)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p>需求合计（件）　{formatQty(sumSkuUnits(entries,e=>e.line.product.omsCode,e=>e.line.demand))}</p>
        <details>
          <summary>计价与来源</summary>
          {entries.map(({ block: b, line: l }, i) => (
            <section key={i}>
              <h3>
                {b.name} · {l.product.shortName}
              </h3>
              <ProductFacts product={l.product} />
              <p>
                有效参考价 {l.price} 元/件 · 每套 Value {l.value} 元 · 父 RSP{' '}
                {b.rsp} 元 · TTL {b.ttl} 元
                {l.role === 'FG' && (
                  <> · 该渠道 FG 销售额 {l.salesRevenue ?? (l.salesDemand ?? l.demand) * l.price} 元</>
                )}
              </p>
            </section>
          ))}
        </details>
      </div>
    </Dialog>
  )
}

export function WorkbenchDemand({ sheet, projected, target, tabs, download }) {
  const [full, setFull] = useState(Boolean(target)),
    [trace, setTrace] = useState(null)
  const [channel, setChannel] = useState('')
  const stockPending = months.flatMap(month => (projected.blocks[month] || []).filter(block => block.stockPending && (!channel || block.channel === channel)))
  const pendingCount = new Set(stockPending.map(block => block.channel + '/' + (block.sourceProductId || block.ref || block.name))).size
  const bySku = new Map()
  for (const [index, month] of months.entries()) {
    const monthly = procurementRows(projected.blocks[month] || [], null, null, { tab:sheet })
    for (const row of monthly) {
      const value=channel ? row[channel] : row.demand
      if (value == null) continue
      if (!bySku.has(row.sku)) bySku.set(row.sku,{sku:row.sku,name:row.name,quantities:months.map(()=>null)})
      bySku.get(row.sku).quantities[index]=value
    }
  }
  const rows=[...bySku.values()]

  const totals = months.map((_, i) => sumSkuUnits(rows,row=>row.sku,row=>row.quantities[i]))
  function open(row, month) {
    const entries = projected.blocks[month].flatMap((block) =>
      (!channel || block.channel === channel ? block.lines : [])
        .filter(
          (l) =>
            (sheet === 'POSM' ? l.role?.startsWith('POSM') : l.role === sheet) &&
            l.product.omsCode === row.sku &&
            l.demand != null,
        )
        .map((line) => ({ block, line })),
    )
    setTrace({ title: row.name + ' · ' + month + ' 需求来源', entries })
  }
  return (
    <section className="ledger-paper demand-sheet" id="account-sheet">
      <div className="ledger-bar">
        {tabs}
        <label>渠道 <select aria-label="需求渠道筛选" value={channel} onChange={e => setChannel(e.target.value)}>
          <option value="">全渠道</option>
          {['KOL', 'Store', 'Makeup'].map(c => <option key={c} value={c}>{channelNames[c]}</option>)}
        </select></label><span>件</span>
        <button onClick={download}>{pendingCount ? '导出已知需求及待核清单' : '导出三渠道需求'}</button>
      </div>
      {pendingCount>0 && <div role="alert" className="stock-partial-notice"><strong>{pendingCount} 项主推品机制待核，当前 SKU 仅含已匹配部分。</strong>
        <p>销售金额与套数仍计入预估；未匹配部分的 SKU 件数未知，空白不代表零需求。导出同时附待核清单。</p></div>}
      <div
        className="wb-scroll ledger-grid"
        tabIndex={0}
        aria-label={sheet + ' 分月需求'}
      >
        <table>
          <thead>
            <tr>
              <th>商品 / OMS</th>
              {months.map((m, i) => (
                <th key={m}>{i + 1}月</th>
              ))}
              <th>{pendingCount ? '已知全年合计' : '全年合计'}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.sku}>
                <th>
                  {r.name}
                  <small>{r.sku}</small>
                </th>
                {r.quantities.map((v, i) => (
                  <td key={i}>
                    {v != null && (
                      <button
                        onClick={() => open(r, months[i])}
                        aria-label={r.name + ' ' + months[i] + ' 需求来源'}
                      >
                        {formatQty(v)}
                      </button>
                    )}
                  </td>
                ))}
                <td title={ceilUnits(sum(r.quantities)) ?? ''}>
                  {sum(r.quantities) != null && formatQty(sum(r.quantities))}
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th>{pendingCount ? '已知需求合计（件）' : '需求合计（件）'}</th>
              {[...totals, sumSkuUnits(rows,row=>row.sku,row=>sum(row.quantities))].map((v, i) => (
                <td key={i} title={v ?? ''}>
                  {v != null && formatQty(v)}
                </td>
              ))}
            </tr>
          </tfoot>
        </table>
      </div>
      {!rows.length && <p className="catalog-empty">{pendingCount ? '机制尚待匹配，当前没有已知 SKU 需求；不表示无须备货。' : '本表尚无已发布需求。'}</p>}
      {!channel && <details open={full} onToggle={(e) => setFull(e.currentTarget.open)}>
        <summary>历史模板布局 · {sheet}（当前三渠道请用上方筛选或导出）</summary>
        {full && (
          <div className="delivery-workspace">
            <Delivery
              name={sheet}
              model={projected.delivery}
              target={target}
              sourceLabels
              rawTitles
            />
          </div>
        )}
      </details>}
      {trace && <DemandTrace {...trace} close={() => setTrace(null)} />}
    </section>
  )
}
