import React, { useMemo } from 'react'
import { ArchiveStatus } from './ForecastArchive'
import { historicalPreCoupon } from './pre-coupon'
import { PreCoupon } from './PreCoupon'
import './history-catalog.css'

const text = value => String(value ?? '').trim()
const searchable = value => text(value).toUpperCase()
const productPageSize = 15
const offerPageSize = 10
const roleNames = { FG: '正装', FOC: '赠品' }
const newestFirst = (a, b) => text(b.month).localeCompare(text(a.month))

function Pager({ noun, count, page, size, change }) {
  const pages = Math.ceil(count / size)
  return <div className="history-pager">
    <span>{count} {noun}{pages > 1 && ' · 第 ' + (page + 1) + ' / ' + pages + ' 页'}</span>
    {pages > 1 && <div>
      <button type="button" disabled={page === 0} onClick={() => change(page - 1)}>上一页</button>
      <button type="button" disabled={page + 1 >= pages} onClick={() => change(page + 1)}>下一页</button>
    </div>}
  </div>
}

export function CatalogMode({ productPage, active, choose, historicalCount, currentCount }) {
  const historical = productPage ? '历史商品' : '历史机制'
  const current = productPage ? '已收录商品' : '当前机制'
  return <div role="group" aria-label={productPage ? '商品目录' : '机制目录'} className="history-modes">
    {[[historical, 'history', historicalCount], [current, 'current', currentCount]].map(([label, mode, count]) =>
      <button type="button" key={mode} aria-label={label} aria-pressed={active === mode} onClick={() => choose(mode)}>
        {label}{count != null && <small>{count.toLocaleString('zh-CN')}</small>}
      </button>)}
  </div>
}

export function HistoricalProducts({ archive, products, view, setView, openSource, choose }) {
  const existing = useMemo(() => new Set(products.map(item => searchable(item.omsCode)).filter(Boolean)), [products])
  const candidates = archive.products || []
  const term = searchable(view.query)
  const matches = useMemo(() => candidates.filter(candidate => {
    if (!candidate) return false
    const included = existing.has(searchable(candidate.omsCode))
    if ((view.status === 'included' && !included) || (view.status === 'new' && included)) return false
    return !term || [candidate.gcode, candidate.omsCode, candidate.shortName, candidate.fullName]
      .some(value => searchable(value).includes(term))
  }), [candidates, existing, view.status, term])
  const page = Math.min(view.page || 0, Math.max(0, Math.ceil(matches.length / productPageSize) - 1))
  if (archive.status !== 'ready') return <ArchiveStatus archive={archive} />
  return <section className="ledger-paper history-catalog">
    <div className="history-filters">
      <label>搜索历史商品<input type="search" value={view.query || ''} placeholder="商品名、P 码或 Gcode"
        onChange={e => setView({ ...view, query: e.target.value, page: 0 })} /></label>
      <label>收录状态<select value={view.status || ''} onChange={e => setView({ ...view, status: e.target.value, page: 0 })}>
        <option value="">全部</option><option value="new">待收录</option><option value="included">已收录</option>
      </select></label>
    </div>
    <Pager noun="条商品" count={matches.length} size={productPageSize} page={page} change={page => setView({ ...view, page })} />
    {matches.length ? <div className="history-scroll">
      <table aria-label="历史商品列表"><thead><tr>
        {['商品', 'P 码 / Gcode', '用途', '来源', '收录状态'].map(label => <th key={label} scope="col">{label}</th>)}
      </tr></thead><tbody>{matches.slice(page * productPageSize, (page + 1) * productPageSize).map((item, i) => {
        const included = existing.has(searchable(item.omsCode))
        const source = archive.books.find(book => book.id === item.workbookId)
        return <tr key={JSON.stringify([item.workbookId, item.sheetId, item.address, item.omsCode, i])}>
          <th scope="row">{item.shortName || item.fullName || item.omsCode}
            {item.fullName && item.fullName !== item.shortName && <small>{item.fullName}</small>}</th>
          <td>{item.omsCode || '—'}<small>{item.gcode}</small></td>
          <td>{item.category || '—'}</td>
          <td>{source && item.address && <button className="history-link" onClick={() => openSource(item)} title={source.title}>
            {source.month} · {item.address}</button>}</td>
          <td>{included ? <span>已收录</span> : <button onClick={e => choose(item, e.currentTarget)}>预填新增商品</button>}</td>
        </tr>
      })}</tbody></table></div> : <p className="history-empty">{candidates.length ? '没有符合条件的历史商品。' : '档案中尚无历史商品明细。'}</p>}
  </section>
}

export function HistoricalOffers({ archive, view, setView, openSource }) {
  const offers = useMemo(() => (archive.offers || []).filter(Boolean).slice().sort(newestFirst), [archive.offers])
  const months = useMemo(() => [...new Set(offers.map(offer => offer.month).filter(Boolean))], [offers])
  const channelOptions = useMemo(() => [...new Set(offers.map(offer => offer.channel).filter(Boolean))], [offers])
  const term = searchable(view.query)
  const matches = useMemo(() => offers.filter(offer => {
    if ((view.month && offer.month !== view.month) || (view.channel && offer.channel !== view.channel)) return false
    return !term || [offer.title, offer.period].some(value => searchable(value).includes(term)) ||
      offer.components?.some(part => [part.name, part.sku, part.period, part.note].some(value => searchable(value).includes(term)))
  }), [offers, view.month, view.channel, term])
  const page = Math.min(view.page || 0, Math.max(0, Math.ceil(matches.length / offerPageSize) - 1))
  const visible = matches.slice(page * offerPageSize, (page + 1) * offerPageSize)
  const selected = visible.find(offer => offer.id === view.selected) || visible.find(offer => offer.components?.length) || visible[0]
  const source = selected && archive.books.find(item => item.id === selected.workbookId)
  const sheet = source?.sheets.find(item => item.id === selected.sheetId)
  const filterBy = (field, value) => setView({ ...view, [field]: value, page: 0, selected: null })
  function locate(address) {
    openSource({ workbookId: selected.workbookId, sheetId: selected.sheetId, address })
  }
  if (archive.status !== 'ready') return <ArchiveStatus archive={archive} />
  return <section className="ledger-paper history-catalog">
    <div className="history-filters">
      <label>归档月份<select value={view.month || ''} onChange={e => filterBy('month', e.target.value)}>
        <option value="">全部月份</option>{months.map(month => <option key={month}>{month}</option>)}</select></label>
      <label>渠道<select value={view.channel || ''} onChange={e => filterBy('channel', e.target.value)}>
        <option value="">全部渠道</option>{channelOptions.map(channel => <option key={channel}>{channel}</option>)}</select></label>
      <label>搜索历史机制<input type="search" value={view.query || ''} placeholder="机制、组件名称或编码"
        onChange={e => filterBy('query', e.target.value)} /></label>
    </div>
    <div className="history-offer-layout">
      <div className="history-offer-menu">
        <Pager noun="条机制" count={matches.length} page={page} size={offerPageSize}
          change={page => setView({ ...view, page, selected: null })} />
        <div role="group" aria-label="历史机制列表" className="history-offer-list">{visible.map(offer =>
          <button type="button" key={offer.id} aria-pressed={selected?.id === offer.id}
            onClick={() => setView({ ...view, selected: offer.id })}>
            <strong>{offer.title}</strong><small>{[offer.month, offer.channel, offer.period].filter(Boolean).join(' · ')}</small>
          </button>)}</div>
      </div>
      {selected ? <article className="history-offer-detail">
        <header><h2>{selected.title}</h2>
          <p>{[selected.channel, selected.month && '归档 ' + selected.month, selected.period, selected.price != null && selected.price !== '' ? '价格 ' + selected.price + ' 元' : ''].filter(Boolean).join(' · ')}</p>
        </header>
        {selected.preCoupon && <PreCoupon value={historicalPreCoupon(selected.preCoupon)} label="历史原表 · 每套" />}
        {Array.isArray(selected.preCouponByGroup) && selected.preCouponByGroup.map((group, i) =>
          <PreCoupon key={i} value={historicalPreCoupon(group)} label={group.label} />)}
        <p className="history-period-note">按原表活动和占比核对组件。不同活动的赠品分别列示。</p>
        <div className="history-scroll"><table aria-label="历史机制组件明细">
          <thead><tr><th scope="col">组件 / 编码</th><th scope="col">用途</th><th scope="col">活动 / 占比</th><th scope="col">每套件数</th><th scope="col">原表</th></tr></thead>
          <tbody>{(selected.components || []).map((part, i) => <tr key={part.address + ':' + i}>
            <th scope="row">{part.name || '名称待确认'}<small>{part.sku}</small>{part.note && <small>{part.note}</small>}</th>
            <td>{roleNames[part.role] ? roleNames[part.role] + ' · ' : ''}{part.role || '—'}</td>
            <td>{part.period || '—'}{part.share != null && part.share !== '' && <small>{part.share}</small>}</td>
            <td>{part.qty ?? '待确认'}</td><td>{part.address &&
              <button className="history-link" onClick={() => locate(part.address)}>{part.address}</button>}</td>
          </tr>)}</tbody>
        </table></div>
        {!selected.components?.length && <p className="history-empty">这条机制尚无可核对的组件行。</p>}
        {source && <p className="history-provenance">{source.title} · {sheet?.name}　
          {selected.address && <button className="history-link" onClick={() => locate(selected.address)}>{selected.address}</button>}</p>}
      </article> : <p className="history-empty">{offers.length ? '没有符合条件的历史机制。' : '档案中尚无历史机制明细。'}</p>}
    </div>
  </section>
}
