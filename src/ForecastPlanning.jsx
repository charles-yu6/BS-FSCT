import { formatUnits as qty } from './unit-count.js'
import React, { useEffect, useId, useState } from 'react'
import { createPortal } from 'react-dom'
import { Dialog } from './controls'
import { format, months } from './model'
import { allocationTarget, channelNames } from './activity-planning'
import { MonthBar } from './WorkbenchMonthly'
import { inboundBalance, inboundFields, inboundRules, mobAmount, mobEligible, mobSummary, procurementRows, read617Snapshots, stockDemandColumns, stockTabs } from './forecast-stock'
import './forecast-planning.css'

const monthLabel = month => (months.indexOf(month) + 1) + ' 月'

function setValue(map, key, value) {
  const next = { ...map }
  if (value === '') delete next[key]
  else next[key] = Number(value)
  return next
}

export function PreviewSource({ preview }) {
  if (typeof preview?.title !== 'string' || !preview.title.trim() || !Array.isArray(preview.notes)) return null
  const notes = preview.notes.filter(note => typeof note === 'string' && note.trim())
  if (!notes.length) return null
  return (
    <aside className="forecast-source" aria-label="样例来源与口径">
      <strong>{preview.title}</strong>
      {notes.map((note, index) => <p key={index}>{note}</p>)}
    </aside>
  )
}

export function MobDialog({ book, channel, month, setMonth, close, apply }) {
  const [drafts, edit] = useState({})
  const saved = book.mobByChannel?.[channel]?.[month]
  const rows = (book.plans[channel] ?? []).filter(mobEligible)
  const { amount, legacy } = allocationTarget(book, channel, month)
  const entry = drafts[month] ?? {
    target: amount,
    shares: Object.fromEntries(rows.filter(row => saved && Object.hasOwn(saved.shares, row.id))
      .map(row => [row.id, saved.shares[row.id]])),
  }
  const { total, remaining, over } = mobSummary(entry)
  const [applied, note] = useState('')
  const [failure, fail] = useState('')
  const change = next => {
    note('')
    fail('')
    edit({ ...drafts, [month]: next })
  }
  return (
    <Dialog wide title={'渠道 MOB 分配 · ' + channel} onClose={close}>
      <div className="wb-editor mob-editor">
        <div className="forecast-inputs">
          <label>计划月份
            <select value={month} onChange={e => { setMonth(e.target.value); note(''); fail('') }}>
              {months.map(m => <option key={m} value={m}>{monthLabel(m)}</option>)}
            </select>
          </label>
          <div><small>{legacy ? '上次保存的分配目标' : '渠道月预算'}（千元）</small><strong>{format(entry.target)}</strong></div>
        </div>
        <p>{amount == null ? '请先在全店月度预算填写此渠道的 Base 和 Extra。' : '填入 MOB 的计划按渠道预算分配。其他计划可在年度计划中直接填写。'}</p>
        {rows.length ? (
          <div className="wb-scroll forecast-grid">
            <table>
              <thead><tr><th>计划 / 商品</th><th>当前 NSO（千元）</th><th>MOB 占比（%）</th><th>分配 NSO（千元）</th></tr></thead>
              <tbody>{rows.map(row => (
                <tr key={row.id}>
                  <th>{row.name || row.id}{row.account && <small>{row.account}</small>}</th>
                  <td>{format(row.inputNso?.[month])}</td>
                  <td><input aria-label={(row.name || row.id) + ' MOB 占比'} type="number"
                    step="any" min="0" placeholder="待分配" value={entry.shares[row.id] ?? ''}
                    onChange={e => e.target.validity.valid && change({
                      ...entry, shares: setValue(entry.shares, row.id, e.target.value),
                    })} /></td>
                  <td>{format(mobAmount(entry.target, entry.shares[row.id]))}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        ) : <p>请先在当前渠道添加并选定销售机制或 FG 单品。</p>}
        <p className={'forecast-summary' + (over ? ' invalid' : '')} role="status">
          合计 {format(total)}%　{over ? '超出目标 ' : 'MOB 待分配目标 '}{format(remaining == null ? null : Math.abs(remaining))} 千元
          {over && '，请将合计占比调至 100% 以内。'}
        </p>
        {failure && <p role="alert">{failure}</p>}
        {applied && <p role="status">{applied}</p>}
        <div className="actions">
          <button type="button" className="primary" disabled={!rows.length || entry.target == null || over}
            onClick={() => {
              try {
                if (apply(month, entry)) note(monthLabel(month) + '草稿已更新，可继续分配其他月份或关闭后运行全部计划。')
              } catch (e) { fail(e.message) }
            }}>应用到本月计划</button>
          <button type="button" onClick={close}>关闭分配</button>
        </div>
      </div>
    </Dialog>
  )
}

function use617Inventory(load617, refresh617) {
  const [request, setRequest] = useState(null)
  const [state, setState] = useState({ snapshots: [], status: 'loading' })
  useEffect(() => {
    if (!load617) return
    let current = true
    setState(previous => request ? { ...previous, status: 'refreshing' } : { snapshots: [], status: 'loading' })
    async function load() {
      if (request?.sync) await request.sync()
      const snapshots = read617Snapshots(await load617('oms-617.local.json'))
      if (request && !snapshots.length) throw Error('本机尚无可用的 617 日库存快照')
      if (current) setState({ snapshots, status: snapshots.length ? 'ready' : 'missing' })
    }
    load().catch(error => {
      if (current) setState(previous => ({ ...previous, status: 'error', message: error.message }))
    })
    return () => { current = false }
  }, [load617, request])
  return { ...state, refresh: () => setRequest({ sync: refresh617 }) }
}

function StockCountInput({ name, value, placeholder, disabled, change }) {
  return <input type="number" min="0" step="1" aria-label={name} value={value ?? ''}
    placeholder={placeholder} disabled={disabled} onChange={e => {
      if (e.target.validity.valid && (e.target.value === '' || Number.isSafeInteger(e.target.valueAsNumber)))
        change(e.target.value)
    }} />
}


function StockInfo({ label, text, symbol = false, children }) {
  const id = useId()
  const [position, place] = useState(null)
  const show = event => {
    const rect = event.currentTarget.getBoundingClientRect()
    const width = Math.min(265, window.innerWidth - 20)
    const below = window.innerHeight - rect.bottom >= rect.top
    place({ width, left: Math.max(10, Math.min(rect.right - width, window.innerWidth - width - 10)),
      ...(below ? { top: rect.bottom + 5 } : { bottom: window.innerHeight - rect.top + 5 }) })
  }
  useEffect(() => {
    if (!position) return
    const hide = () => place(null)
    window.addEventListener('scroll', hide, true)
    window.addEventListener('resize', hide)
    return () => {
      window.removeEventListener('scroll', hide, true)
      window.removeEventListener('resize', hide)
    }
  }, [position])
  return <>
    <button type="button" className={symbol ? 'stock-help' : 'stock-inbound-count'} aria-label={label}
      aria-describedby={position ? id : undefined} onPointerEnter={show} onPointerLeave={() => place(null)}
      onFocus={show} onBlur={() => place(null)} onClick={show}
      onKeyDown={e => { if (e.key === 'Escape') place(null) }}>{children}</button>
    {position && createPortal(<div id={id} role="tooltip" className="stock-tooltip" style={position}>{text}</div>, document.body)}
  </>
}

function InboundCells({ available, parts, mode, sku }) {
  const { pending, total, missing } = inboundBalance(available, parts, mode)
  const components = inboundFields.map(({ key, label }) => label + '　' +
    (parts?.[key] == null ? '未提供' : qty(parts[key]) + ' 件'))
  return <>
    <td><StockInfo label={sku + ' 待入库明细'} text={components.join('\n') + '\n' + inboundRules[mode]}>
      {pending == null ? <small>{missing}</small> : qty(pending)}
    </StockInfo></td>
    <td>{total == null ? <small>{available == null ? '待补库存' : missing}</small> : qty(total)}</td>
  </>
}

export function StockForecast({ book, projected, month, selectMonth, save, goPlan, load617, planYear, refresh617 }) {
  const [tab, setTab] = useState('TTL')
  const [source, chooseSource] = useState(load617 ? '617' : 'book')
  const [selectedDate, selectDate] = useState('')
  const inventory = use617Inventory(load617, refresh617)
  const remote = source === '617'
  const latest = inventory.snapshots[0]
  const snapshot = selectedDate ? inventory.snapshots.find(item => item.date === selectedDate) : latest
  const stock = remote ? snapshot?.available : book.stockByMonth?.[month]
  const date = (remote ? snapshot?.date : book.stockSnapshotByMonth?.[month]) ?? ''
  const period = /^\d{4}$/.test(planYear) ? planYear + '-' + String(months.indexOf(month) + 1).padStart(2, '0') : ''
  const snapshotMonth = date.slice(0, 7)
  const beforeMonth = Boolean(period && date && snapshotMonth < period)
  const afterMonth = Boolean(period && date && snapshotMonth > period)
  const inbound = remote ? snapshot : null
  const inboundMode = inbound?.inboundMode ?? 'unverified'
  const inboundHelp = '617 来源字段为采购今明入库、调拨单待入库、采购待入库。' +
    (remote ? inboundRules[inboundMode] : '本地月度库存只记录可用件数。') + '总库存为可用库存加待入库。'
  const actualDates = book.stockActualByMonth?.[month]
  const actuals = beforeMonth ? undefined : actualDates?.[date]
  const blocks = (projected.blocks[month] ?? []).filter(block => book.planRun?.at || block.activityId || block.kolSessionId)
  const stockPending = blocks.filter(block => block.stockPending)
  const pendingCount = new Set(stockPending.map(block => block.channel + '/' + (block.sourceProductId || block.ref || block.name))).size
  const rows = procurementRows(blocks, stock, date, { tab, actuals })
  const missing = rows.filter(row => row.stock == null).length
  const unresolved = blocks.filter(block => block.reasons?.length).length
  const isTotal = tab === 'TTL'
  const actualMonth = book.periodTypesByYear?.[planYear]?.[month] === 'act'
  const changeDate = value => {
    const dates = { ...book.stockSnapshotByMonth }
    if (value) dates[month] = value
    else delete dates[month]
    save({ ...book, stockSnapshotByMonth: dates }, false)
  }
  const changeStock = (sku, raw) => save({
    ...book, stockByMonth: { ...book.stockByMonth, [month]: setValue(stock, sku, raw) },
  }, false)
  const changeActual = (sku, raw) => {
    if (!date || beforeMonth) return
    save({ ...book, stockActualByMonth: {
      ...book.stockActualByMonth, [month]: { ...actualDates, [date]: setValue(actuals, sku, raw) },
    } }, false)
  }
  return (
    <div id="account-sheet">
      <MonthBar month={month} set={selectMonth} />
      <section className="ledger-paper stock-forecast">
        <div className="ledger-bar stock-heading">
          <div><h2>{monthLabel(month)}备货需求</h2><p>按 SKU 月结 · 件</p></div>
          <div className="stock-source-controls">
            <label>库存来源
              <select value={source} onChange={e => chooseSource(e.target.value)}>
                {load617 && <option value="617">617 日库存</option>}
                <option value="book">本地月度库存（可编辑）</option>
              </select>
            </label>
            {remote ? <>
              <label>库存快照日期<select value={selectedDate} disabled={!latest}
                onChange={e => selectDate(e.target.value)}>
                <option value="">{latest ? '最近 · ' + latest.date : '暂无快照'}</option>
                {inventory.snapshots.map(item => <option key={item.date} value={item.date}>{item.date}</option>)}
              </select></label>
              <button type="button" disabled={['loading', 'refreshing'].includes(inventory.status)}
                onClick={inventory.refresh} title={refresh617 ? '获取 617 最新库存并重读快照' : '重新读取本地快照'}>刷新库存</button>
            </> : <label>库存快照日期
              <input type="date" max="9999-12-31" value={date} onChange={e => {
                if (e.target.validity.valid) changeDate(e.target.value)
              }} /></label>}
          </div>
        </div>
        {(snapshot?.warehouse && remote || beforeMonth || afterMonth) && <p className="stock-warehouse">
          {remote && snapshot?.warehouse && <span>617 可用库存 · {snapshot.warehouse}　</span>}
          {beforeMonth && '快照早于计划月，按整月需求试算。'}
          {afterMonth && '快照晚于计划月，累计已用仅填该计划月的实际消耗。'}
        </p>}
        {remote && inventory.status === 'loading' && <p role="status">正在读取 617 库存快照…</p>}
        {remote && inventory.status === 'refreshing' && <p role="status">
          {refresh617 ? '正在从 EBHD 获取 617 日库存…' : '正在重读 617 库存快照…'}
        </p>}
        {remote && inventory.status === 'missing' && <p role="status">本机尚无 617 日库存。可切换到本地月度库存核算。</p>}
        {remote && inventory.status === 'error' && <p role="alert">617 库存更新失败 · {inventory.message}{snapshot && '。仍显示 ' + snapshot.date + ' 的快照。'}</p>}
        {remote && selectedDate && inventory.status === 'ready' && !snapshot &&
          <p role="alert">此日期的快照已不可用，请重新选择库存快照日期。</p>}
        {book.planRun?.dirty && blocks.some(block => !block.activityId && !block.kolSessionId) && <p role="status">历史月计划仍显示上次运行结果；修改这些历史计划后需重新运行。活动与主推品销售按当前发布内容汇总。</p>}
        {unresolved > 0 && <p role="alert">{unresolved} 条计划待核准，需求仅含已展开的组件。</p>}
        {actualMonth && <div role="status" className="stock-partial-notice"><strong>本月为 Act 实际月</strong>
          <p>此源未给实际 SKU 销量／耗用，库存件数未知，不能按 MOB 补算。</p></div>}
        {pendingCount > 0 && <div role="alert" className="stock-partial-notice"><strong>{pendingCount} 项主推品机制待核，当前 SKU 仅含已匹配部分。</strong>
          <p>销售目标、MOB、销售金额与套数已保留。完整 SKU 需求和订货量需待机制匹配后确认；下方仅显示已知缺口。</p>
          <details><summary>查看待核主推品</summary><ul>{stockPending.map((block,index)=><li key={block.id+'/'+index}>{block.name} · {channelNames[block.channel]||block.channel} · {(block.stockPendingReasons||[]).join('；')||'尚未唯一匹配赠品机制'}</li>)}</ul></details>
        </div>}
        <div className="stock-switch">
          <div role="group" aria-label="备货用途" className="stock-tabs">
            {stockTabs.map(name => <button type="button" aria-pressed={tab === name}
              key={name} onClick={() => setTab(name)}>{name}</button>)}
          </div>
          <span>{isTotal ? '库存 Gap：正数缺货、负数富余。建议订货只取正缺口；同一 P 码库存只扣一次。' : '仅列 ' + tab + ' 用途需求。库存为各用途共享参考，订货量见 TTL'}</span>
        </div>
        {rows.length ? <>
          <div className="wb-scroll ledger-grid forecast-grid stock-grid-scroll" role="region" aria-label="SKU 备货表" tabIndex={0}>
            <table className={isTotal ? 'stock-total' : 'stock-role'}>
              <colgroup>
                <col className="stock-name-col" />
                {isTotal && <col className="stock-gap-col" />}
                <col className="stock-demand-col" /><col className="stock-input-col" />
                {isTotal && <col className="stock-input-col" />}
                <col span="2" className="stock-code-col" /><col span="6" className="stock-demand-col" />
                <col span="2" className="stock-input-col" />
                {isTotal && <><col className="stock-input-col" /><col className="stock-demand-col" /></>}
              </colgroup>
              <thead><tr>
                <th scope="col" rowSpan="2" className="stock-text-heading">商品 / 用途</th>
                {isTotal && <th scope="col" rowSpan="2" className="stock-gap-heading">库存 Gap <StockInfo symbol label="库存 Gap 说明" text="库存 Gap＝剩余需求－仓库可用库存。正数为缺货，负数为富余；在途不抵扣。机制未完全匹配时仅为已知部分，库存或日期缺失则未知。">?</StockInfo></th>}
                <th scope="col" rowSpan="2">{pendingCount ? '已知合计需求' : '合计需求'}</th><th scope="col" rowSpan="2">{isTotal ? '仓库可用库存' : '共享可用库存'}</th>
                {isTotal && <th scope="col" rowSpan="2">建议订货{pendingCount>0 && <small>仅已知部分</small>}</th>}
                <th scope="col" rowSpan="2" className="stock-text-heading">商家编码<br/>（P 码）</th><th scope="col" rowSpan="2" className="stock-text-heading">产品代码</th>
                {['KOL', 'Store', 'Makeup'].map(channel => <th key={channel} scope="colgroup" colSpan="2" className="stock-channel-heading">{channelNames[channel]}</th>)}
                <th scope="col" rowSpan="2">待入库 <StockInfo symbol label="待入库口径说明" text={inboundHelp}>?</StockInfo></th>
                <th scope="col" rowSpan="2">总库存</th>
                {isTotal && <><th scope="col" rowSpan="2">本月累计已用</th><th scope="col" rowSpan="2">剩余需求</th></>}
              </tr><tr>
                {stockDemandColumns.map(({ key, label, scenario }) => <th scope="col" key={key} aria-label={label}>{scenario === 'base' ? 'Base' : 'Extra'}</th>)}
              </tr></thead>
              <tbody>{rows.map(row => (
                <tr key={row.sku}>
                  <th scope="row" className="stock-name">{row.name}<small>{[...new Set(row.roles.map(role => role.startsWith('POSM') ? 'POSM' : role))].join(' / ')}</small></th>
                  {isTotal && <td className="stock-gap" data-gap-state={row.gap==null?'unknown':row.gap>0?'short':row.gap<0?'surplus':'balanced'}>
                    {row.gap==null ? <small>{row.stock==null?'库存未知':'日期未知'}</small> : <>{row.gap>0?'+':''}{qty(row.gap)}<small>{pendingCount>0?'仅已知部分':row.gap>0?'缺货':row.gap<0?'富余':'平衡'}</small></>}
                  </td>}
                  <td className="stock-subtotal">{qty(row.demand)}</td>
                  <td>{remote || !isTotal ? row.stock == null ? <small>{remote && snapshot ? '未匹配' : '待补库存'}</small> : qty(row.stock) :
                    <StockCountInput name={row.sku + ' 仓库可用库存'} value={row.stock} placeholder="待补库存"
                      change={raw => changeStock(row.sku, raw)} />}</td>
                  {isTotal && <td className="purchase-value">{row.purchase != null ? <>{qty(row.purchase)}{pendingCount>0 && <small>仅已知部分</small>}</> :
                    <small>{row.stock == null ? '待补库存' : '待补日期'}</small>}</td>}
                  <td className="stock-code">{row.sku}</td>
                  <td className="stock-code">{row.productCodes.join(' / ') || '待补映射'}</td>
                  {stockDemandColumns.map(({ key }) => <td key={key}>{qty(row[key])}</td>)}
                  <InboundCells available={row.stock} parts={inbound?.incoming[row.sku]} mode={inboundMode} sku={row.sku} />
                  {isTotal && <>
                    <td><StockCountInput name={row.sku + ' 本月累计已用'} value={row.actual} disabled={!date || beforeMonth}
                      placeholder={beforeMonth ? '计划月前' : date ? '未录' : '待选日期'} change={raw => changeActual(row.sku, raw)} /></td>
                    <td>{qty(row.remaining)}{row.actual == null && <small>按整月</small>}</td>
                  </>}
                </tr>
              ))}</tbody>
            </table>
          </div>
          <p className="stock-foot">{rows.length} 个 SKU · {missing} 个缺可用库存。达播、护肤直播（主号＋商品卡）、彩妆直播分别计需，共享仓库库存仅在 TTL 抵扣一次。历史计划未标场景的归 Base。「—」表示该渠道及场景未发布该 SKU 的需求。</p>
          {isTotal && <p className="stock-foot">累计已用按库存快照日录入本月已发或已消耗件数。剩余需求扣除累计已用，未录时以整月需求试算。总库存含待入库。库存 Gap＝剩余需求－当前仓库可用库存（不含待入库），正数缺货、负数富余；建议订货＝max（库存 Gap，0）。同月同 P 码按渠道、Base／Extra 和用途分别汇总后向上取整，再合计为 TTL；建议订货只抵扣一次仓库库存。</p>}
        </> : <div className="wb-empty">
          <p className="wb-empty-title">{actualMonth ? '本月为 Act 实际月；此源未给实际 SKU 销量／耗用，库存件数未知，不能按 MOB 补算。' : <>{monthLabel(month)}{isTotal ? '' : ' ' + tab} {pendingCount ? 'SKU 需求待机制匹配，当前尚无已知部分' : '暂无已发布的 SKU 需求'}</>}</p>
          <button type="button" onClick={goPlan}>去预测总表</button>
        </div>}
      </section>
    </div>
  )
}
