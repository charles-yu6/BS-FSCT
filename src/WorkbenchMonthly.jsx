import React, { Fragment, useState } from 'react'
import { months, format } from './model'
import { Dialog } from './controls'
import { DemandTrace, ProductFacts } from './WorkbenchDemand'
import { FrontCells, frontHeaders } from './WorkbenchEditors'

import { formatQty } from './workbench-1125'

// B5 月份栏：十二个等宽整格按钮铺满一行，方向键循环、Home/End 到两端。
export function MonthBar({ month, set }) {
  const index = months.indexOf(month)
  const keyDown = (e) => {
    if (e.altKey || e.metaKey || e.ctrlKey) return
    const steps = {
      ArrowLeft: months[(index + 11) % 12],
      ArrowRight: months[(index + 1) % 12],
      Home: months[0],
      End: months[11],
    }
    if (!Object.hasOwn(steps, e.key)) return
    e.preventDefault()
    const target = steps[e.key]
    set(target)
    // 十二个按钮常驻，离散键盘事件内 React 同步提交，直接移动焦点。
    document
      .querySelector('.wb1125 .months button[data-period="' + target + '"]')
      ?.focus()
  }
  return (
    <div
      className="months"
      role="group"
      aria-label="选择月份"
      onKeyDown={keyDown}
    >
      {months.map((m, i) => (
        <button
          key={m}
          data-period={m}
          aria-pressed={m === month}
          onClick={() => set(m)}
        >
          {i + 1}月
        </button>
      ))}
    </div>
  )
}

export function WorkbenchMonthly({
  visible,
  month,
  selectMonth,
  focusRow,
  showAll,
  recipeLink,
  recipes,
}) {
  const [channel, setChannel] = useState('')
  const [grouping, setGrouping] = useState('规格')
  const [trace, setTrace] = useState(null),
    [product, setProduct] = useState(null)
  const active = visible.filter((b) => !channel || b.channel === channel)
  const index = months.indexOf(month) + 1
  return (
    <div id="account-sheet">
      <MonthBar month={month} set={selectMonth} />
      <section className="ledger-paper">
        <div className="ledger-bar">
          <h2>{index} 月机制明细</h2>
          <div className="ledger-controls">
            {focusRow && <button onClick={showAll}>查看当月全部</button>}
            <label>
              渠道{' '}
              <select
                aria-label="分月渠道筛选"
                value={channel}
                onChange={(e) => setChannel(e.target.value)}
              >
                <option value="">全部</option>
                <option>Store</option>
                <option>KOL</option>
              </select>
            </label>
            <div className="ledger-switch">
              {['规格', '组件'].map((g) => (
                <button
                  key={g}
                  aria-pressed={g === grouping}
                  onClick={() => setGrouping(g)}
                >
                  {g}
                </button>
              ))}
            </div>
          </div>
        </div>
        {active.length ? (
          <div
            className="wb-scroll ledger-grid ledger-month"
            role="region"
            aria-label="分月需求网格"
            tabIndex={0}
          >
            <table>
              <thead>
                <tr>
                  {[
                    '计划 / 组件',
                    ...(grouping === '组件' ? ['适用规格'] : []),
                    '用途',
                    '每套件数',
                    '分月比例',
                    '需求件数',
                  ].map((h) => (
                    <th key={h}>{h}</th>
                  ))}
                </tr>
              </thead>
              {active.map((b) => {
                const groups =
                  grouping === '规格'
                    ? [...new Set(b.lines.map((l) => l.groupName))]
                    : ['']
                const cols = grouping === '规格' ? 5 : 6
                return (
                  <tbody
                    key={b.channel + b.id}
                    data-block={b.id}
                    data-channel={b.channel}
                  >
                    <tr className="ledger-group">
                      <th>{b.name}</th>
                      <td colSpan={cols - 1}>
                        <strong>
                          {b.channel}
                          {b.account && ' · ' + b.account}　
                          {b.gift ? '赠送' : '销售'} {formatQty(b.n)}{' '}
                          {b.cat === 'SINGLE'
                            ? '件'
                            : b.cat === 'Bundle'
                              ? '套'
                              : ''}
                        </strong>
                        <details>
                          <summary>计价明细</summary>
                          <p>
                            Offer {b.offer}　Campaign {b.campaign}　父 RSP{' '}
                            {b.rsp} 元　券 {b.coupon ?? '待确认'} 元　TTL{' '}
                            {b.ttl} 元　PPI{' '}
                            {b.ppi == null
                              ? '待确认'
                              : format(b.ppi * 100) + '%'}
                            　NSO {b.nso ?? '—'} 元
                          </p>
                          {recipes.some((r) => r.id === b.ref) && (
                            <button onClick={() => recipeLink(b.ref)}>
                              查看关联机制
                            </button>
                          )}
                        </details>
                      </td>
                    </tr>
                    {b.reasons.length > 0 && (
                      <tr>
                        <td colSpan={cols}>待核准 · {b.reasons.join('；')}</td>
                      </tr>
                    )}
                    {groups.map((group) => (
                      <Fragment key={group}>
                        {group && (
                          <tr className="ledger-spec">
                            <th>{group}</th>
                            <td colSpan={cols - 1} />
                          </tr>
                        )}
                        {b.lines
                          .filter((l) => !group || l.groupName === group)
                          .map((l, i) => (
                            <tr key={i} className="component">
                              <th>
                                <button onClick={() => setProduct(l.product)}>
                                  {l.product.shortName}
                                </button>
                              </th>
                              {grouping === '组件' && <td>{l.groupName}</td>}
                              <td>{l.role}</td>
                              <td>{l.qty}</td>
                              <td>{format(l.ratio * 100)}%</td>
                              <td>
                                {l.demand != null && (
                                  <button
                                    data-demand={l.demand}
                                    aria-label={
                                      l.product.shortName + ' 需求原数'
                                    }
                                    onClick={() =>
                                      setTrace({
                                        title:
                                          l.product.shortName + ' · ' + month,
                                        entries: [{ block: b, line: l }],
                                      })
                                    }
                                  >
                                    {formatQty(l.demand)}
                                  </button>
                                )}
                              </td>
                            </tr>
                          ))}
                      </Fragment>
                    ))}
                  </tbody>
                )
              })}
            </table>
          </div>
        ) : (
          <p className="catalog-empty">
            {channel && channel + ' · '}本月暂无分月明细。
          </p>
        )}
        {!!active.length && (
          <details className="ledger-more">
            <summary>完整来源字段</summary>
            <div className="wb-scroll" aria-label="分月原始字段" tabIndex={0}>
              <table className="month-table">
                <thead>
                  <tr>
                    {[
                      ...frontHeaders,
                      '正装QTY',
                      '赠品QTY / 组件需求',
                      'Value',
                      'TTL value',
                      'NSO（元）',
                      'PPI',
                      '适用规格',
                    ].map((h) => (
                      <th key={h}>{h}</th>
                    ))}
                  </tr>
                </thead>
                {active.map((b) => (
                  <tbody key={b.channel + b.id} data-source-block={b.id}>
                    <tr className="wb-month-group">
                      <th colSpan={18}>
                        <div>
                          <b>{b.name}</b>
                          {b.localRatio && <small>本月按本机比例拆分</small>}
                          {recipes.some((r) => r.id === b.ref) && (
                            <button onClick={() => recipeLink(b.ref)}>
                              查看关联机制
                            </button>
                          )}
                        </div>
                      </th>
                    </tr>
                    {b.reasons.length > 0 ? (
                      <tr>
                        <td colSpan={18}>
                          待核准 · {b.reasons.join('；')} · BB 数量{' '}
                          {formatQty(b.n)}
                        </td>
                      </tr>
                    ) : (
                      <>
                        <tr className="parent wb-parent">
                          <FrontCells
                            r={b}
                            channel={b.channel}
                            single={b.cat === 'SINGLE'}
                          />
                          <td>{formatQty(b.gift ? null : b.n)}</td>
                          <td>—</td>
                          <td>—</td>
                          <td>{format(b.ttl)}</td>
                          <td>{format(b.nso)}</td>
                          <td>
                            {b.ppi == null ? '—' : format(b.ppi * 100) + '%'}
                          </td>
                          <td>—</td>
                        </tr>
                        {b.lines.map((l, i) => (
                          <tr key={i} className="component">
                            <FrontCells
                              r={b}
                              channel={b.channel}
                              line={l}
                              p={l.product}
                            />
                            <td>—</td>
                            <td data-source-demand={l.demand}>
                              {formatQty(l.demand)}
                            </td>
                            <td>{format(l.value)}</td>
                            <td>—</td>
                            <td>—</td>
                            <td>—</td>
                            <td>
                              {l.groupName} · {format(l.ratio * 100)}%
                            </td>
                          </tr>
                        ))}
                      </>
                    )}
                  </tbody>
                ))}
              </table>
            </div>
          </details>
        )}
      </section>
      {product && (
        <Dialog title={product.shortName} onClose={() => setProduct(null)}>
          <div className="wb-editor">
            <ProductFacts product={product} />
          </div>
        </Dialog>
      )}
      {trace && <DemandTrace {...trace} close={() => setTrace(null)} />}
    </div>
  )
}
