import React, { useEffect, useMemo, useState } from 'react'
import { WorkbookSource, validSource } from './WorkbookSource'
import { compareForecasts, compareOfferComponents, compareValue, currentForecastVersion, forecastVersions, offerVersions } from './forecast-comparison.js'
import { workingYear } from './monthly-budget.js'
import './forecast-archive.css'

const distinct = items => [...new Set(items.filter(Boolean))]
const newestMonths = items => distinct(items.map(item => item.month)).sort().reverse()
const currency = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 })
const sourceKey = source => source.id || 'cpb-nov-tgt'

export function useForecastArchive(source, localFile) {
  const [state, setState] = useState({ status: 'loading', workbooks: [], forecasts: [] })
  const [attempt, retry] = useState(0)
  useEffect(() => {
    if (!source) return
    let active = true
    setState({ status: 'loading', workbooks: [], forecasts: [] })
    localFile('forecast-history.local.json').then(data => {
      if (!active) return
      if (data == null) {
        setState({ status: 'missing', workbooks: [], forecasts: [] })
        return
      }
      if (data.version !== 1 || !Array.isArray(data.workbooks) || !Array.isArray(data.forecasts) ||
          !data.workbooks.every(validSource))
        throw Error('档案索引格式不完整')
      setState({
        status: 'ready', workbooks: data.workbooks, forecasts: data.forecasts,
        products: Array.isArray(data.products) ? data.products : [],
        offers: Array.isArray(data.offers) ? data.offers : [],
      })
    }).catch(error => {
      if (active) setState({ status: 'error', message: error.message, workbooks: [], forecasts: [] })
    })
    return () => { active = false }
  }, [source, localFile, attempt])
  const books = useMemo(() => {
    if (!source) return []
    const id = sourceKey(source)
    const existing = state.workbooks.find(item => item.id === id)
    return [{ ...existing, ...source, id }, ...state.workbooks.filter(item => item.id !== id)]
  }, [source, state.workbooks])
  return { ...state, books, retry: () => retry(n => n + 1) }
}

export function ArchiveStatus({ archive }) {
  if (archive.status === 'loading') return <p role="status">正在读取本机历史档案…</p>
  if (archive.status === 'error') return <p role="alert">历史档案读取失败 · {archive.message}　<button onClick={archive.retry}>重试</button></p>
  if (archive.status === 'missing') return <p role="status">本机尚未载入历史档案。</p>
  return null
}

export function ArchiveBrowser({ archive, location, setLocation, localFile, cache, goBack }) {
  const { books } = archive
  const month = location.month || ''
  const category = location.category || ''
  const withinPeriod = books.filter(book => !month || book.month === month)
  const options = withinPeriod.filter(book => !category || book.category === category)
  const selected = options.find(book => book.id === location.workbookId) || options[0]
  const periods = newestMonths(books)
  const categories = distinct(withinPeriod.map(book => book.category))
  return <div className="archive-page">
    <div className="archive-filters">
      <label>档案月份<select value={month} onChange={e => setLocation({ month: e.target.value })}>
        <option value="">全部月份</option>{periods.map(m => <option key={m}>{m}</option>)}
      </select></label>
      <label>来源分类<select value={category} onChange={e => setLocation({ month, category: e.target.value })}>
        <option value="">全部来源</option>{categories.map(c => <option key={c}>{c}</option>)}
      </select></label>
      <label className="archive-book">工作簿<select value={selected?.id || ''} onChange={e =>
        setLocation({ month, category, workbookId: e.target.value })}>
        {options.map(book => <option key={book.id} value={book.id}>{[book.month, book.title].filter(Boolean).join(' · ')}</option>)}
      </select></label>
      {(location.fromHistory || location.returnTab) &&
        <button onClick={() => goBack(location.returnTab || '历史预估')}>返回历史版本</button>}
    </div>
    <ArchiveStatus archive={archive} />
    {selected && <WorkbookSource source={selected} {...{ localFile, cache }} sheetId={location.sheetId} address={location.address}
      selectSheet={sheetId => setLocation({ ...location, workbookId: selected.id, sheetId, address: '' })} />}
  </div>
}

export function SourcePicker({ books, openSource }) {
  return <div className="archive-launch">
    <label>核对来源工作簿<select value="" onChange={e => openSource({ workbookId: e.target.value })}>
      <option value="">选择工作簿并查看原表…</option>
      {books.map(book => <option key={book.id} value={book.id}>{[book.month, book.category, book.title].filter(Boolean).join(' · ')}</option>)}
    </select></label>
  </div>
}

const versionKey = forecast => JSON.stringify([forecast.workbookId, forecast.versionLabel])

function Money({ value }) {
  return <td title={Number.isFinite(value) ? value + ' 元' : undefined}>{Number.isFinite(value) ? currency.format(value / 1000) : ''}</td>
}

function ArchiveSnapshot({ archive, choice, setChoice, openSource }) {
  const { forecasts, books } = archive
  const months = newestMonths(forecasts)
  const month = months.includes(choice.month) ? choice.month : months[0]
  const period = forecasts.filter(forecast => forecast.month === month)
  const versions = [...new Map(period.map(forecast => [versionKey(forecast), forecast])).values()]
  const version = versions.find(item => versionKey(item) === choice.version) ?? versions[0]
  const current = version ? period.filter(item => versionKey(item) === versionKey(version)) : []
  const book = version && books.find(item => item.id === version.workbookId)
  const versionLabel = item => {
    const sameLabel = versions.filter(other => other.versionLabel === item.versionLabel).length > 1
    const name = sameLabel && books.find(source => source.id === item.workbookId)?.title
    return [item.versionLabel || '原表版本', name].filter(Boolean).join(' · ')
  }
  function locate(forecast, address) {
    openSource({ workbookId: forecast.workbookId, sheetId: forecast.sheetId, address, fromHistory: true })
  }
  return <div className="archive-page">
    <ArchiveStatus archive={archive} />
    {archive.status === 'ready' && !forecasts.length && <p>已载入工作簿，尚未提取可核对的历史预估行。</p>}
    {version && <>
      <div className="archive-filters">
        <label>预估归档月份<select value={month} onChange={e => setChoice({ month: e.target.value })}>
          {months.map(m => <option key={m}>{m}</option>)}
        </select></label>
        <label>预估版本<select value={versionKey(version)} onChange={e => setChoice({ month, version: e.target.value })}>
          {versions.map(item => <option key={versionKey(item)} value={versionKey(item)}>{versionLabel(item)}</option>)}
        </select></label>
        <span>{[book?.category, book?.title].filter(Boolean).join(' · ')}</span>
      </div>
      <p className="archive-note">金额单位为千元，全年取自原表。点击行标可核对原始单元格。</p>
      {current.map(forecast => {
        const sheet = book?.sheets.find(item => item.id === forecast.sheetId)
        return <section className="ledger-paper archive-forecast" key={forecast.id}>
          <div className="ledger-bar"><div><h2>{forecast.title}</h2><small>{sheet?.name}</small></div>
            {sheet && <button onClick={() => locate(forecast, forecast.rows[0]?.address)}>查看原表</button>}
          </div>
          <div className="wb-scroll archive-table" role="region" aria-label={forecast.title + ' 月度预估'} tabIndex={0}>
            <table><thead><tr><th scope="col">原表行标</th>
              {Array.from({ length: 12 }, (_, i) => {
                const kind = String(forecast.periodKinds?.[i] || '').trim().toLowerCase()
                const label = { act: '实绩', est: '预估' }[kind]
                return <th scope="col" key={i}>{i + 1}月{label && <small title={kind}>{label}</small>}</th>
              })}<th scope="col">全年</th>
            </tr></thead><tbody>{forecast.rows.map((row, i) => <tr key={row.address + ':' + i}>
              <th scope="row">{sheet && row.address
                ? <button type="button" onClick={() => locate(forecast, row.address)} title={'定位 ' + sheet.name + ' ' + row.address}>
                  {row.label || '第 ' + row.row + ' 行'}<small>{row.address}</small></button>
                : row.label || '第 ' + row.row + ' 行'}</th>
              {Array.from({ length: 12 }, (_, i) => <Money key={i} value={row.values?.[i]} />)}
              <Money value={row.total} />
            </tr>)}</tbody></table>
          </div>
        </section>
      })}
    </>}
  </div>
}

const amount = value => Number.isFinite(value) ? currency.format(value / 1000) : '—'
const signedText = (value, scale = 1) => {
  if (!Number.isFinite(value)) return '—'
  const formatted = currency.format(Math.abs(value * scale))
  return formatted === currency.format(0) ? formatted : (value > 0 ? '+' : '-') + formatted
}
const signed = value => signedText(value, 1 / 1000)
const rate = value => Number.isFinite(value) ? signedText(value, 100) + '%' : '—'
const count = value => Number.isFinite(value) ? currency.format(value) : '—'
const channelLabel = value => ({Store:'护肤直播（主号＋商品卡）',Makeup:'彩妆直播',KOL:'达播','通用':'通用'}[value]||value)
const offerKey = offer => JSON.stringify([offer.channel,String(offer.title||'').replace(/\s+/g,'')])
function VersionSelect({label,options,value,change}) {
  return <label className="comparison-version">{label}<select aria-label={label} value={value} onChange={event=>change(event.target.value)}>
    {options.map(option=><option key={option.id} value={option.id}>{option.label}</option>)}
  </select></label>
}
function SourceLink({entry,openSource}) {
  return entry?.source?.workbookId && entry?.source?.address ? <button type="button" className="comparison-source" onClick={()=>openSource({...entry.source,fromHistory:true})}>{entry.source.address}</button> : null
}
function AmountComparison({archive,book,openSource}) {
  const historical=useMemo(()=>forecastVersions(archive.forecasts,archive.books),[archive.forecasts,archive.books])
  const years=[...new Set([...historical.map(v=>v.year),...(book?[workingYear(book),...Object.keys(book.budgetByYear||{}).map(Number),...Object.keys(book.reportedByYear||{}).map(Number)]:[])])].filter(Number.isFinite).sort()
  const [year,setYear]=useState(years.at(-1)||new Date().getFullYear()),[month,setMonth]=useState(11)
  const [aId,chooseA]=useState(''),[bId,chooseB]=useState('')
  const options=[...historical,...(book?[currentForecastVersion(book,year)]:[])]
  const a=options.find(v=>v.id===aId)||options[0],b=options.find(v=>v.id===bId)||(book?options.at(-1):historical[1]||historical[0])
  const rows=compareForecasts(a,b,{year,month})
  return <section className="ledger-paper comparison-panel">
    <div className="archive-filters"><VersionSelect label="对比版本 A" options={options} value={a?.id||''} change={chooseA}/>
      <VersionSelect label="对比版本 B" options={options} value={b?.id||''} change={chooseB}/>
      <label>目标年份<select aria-label="对比目标年份" value={year} onChange={e=>setYear(Number(e.target.value))}>{years.map(y=><option key={y}>{y}</option>)}</select></label>
      <label>目标月份<select aria-label="对比目标月份" value={month} onChange={e=>setMonth(Number(e.target.value))}>{Array.from({length:12},(_,i)=><option key={i} value={i}>{i+1} 月</option>)}</select></label>
    </div>
    <p className="archive-note comparison-note">按同一日历月份、渠道和 Base／Extra／TTL 对齐，金额单位为千元。差额＝B－A，变化率＝(B－A)／A；缺失或 A 为零时变化率显示 —。</p>
    <div className="wb-scroll comparison-table" role="region" aria-label="历史目标版本差异" tabIndex={0}><table><thead><tr>
      <th>渠道 · 场景</th><th>A 金额</th><th>B 金额</th><th>差额 B－A</th><th>变化率</th><th>口径／来源</th>
    </tr></thead><tbody>{rows.map(row=><tr key={row.key} data-changed={row.difference!==null&&Math.abs(row.difference)>1e-8||undefined}>
      <th>{row.label}</th><td>{amount(row.aValue)}<small>{row.a?.kind||'类型未标注'}</small><SourceLink entry={row.a} openSource={openSource}/></td>
      <td>{amount(row.bValue)}<small>{row.b?.kind||'类型未标注'}</small><SourceLink entry={row.b} openSource={openSource}/></td>
      <td title={Number.isFinite(row.difference)?row.difference+' 元':undefined}>{signed(row.difference)}</td><td title={Number.isFinite(row.rate)?String(row.rate*100)+'%':undefined}>{rate(row.rate)}</td><td className="comparison-text">{row.status||(!Number.isFinite(row.aValue)&&!Number.isFinite(row.bValue)?'A／B 金额均未提供':!Number.isFinite(row.aValue)?'A 金额未提供':!Number.isFinite(row.bValue)?'B 金额未提供':null)||(!row.a?.kind||!row.b?.kind?'月份类型待核':row.a.kind!==row.b.kind?'ACT／EST 类型不同，请区分实绩与预估':'同月对齐')}
        {row.labelChanged&&<small>原行名：{row.a.label} → {row.b.label}，请核对渠道范围。</small>}</td>
    </tr>)}</tbody></table></div>
    {!rows.length&&<p className="history-empty">所选版本未提供该年份的月度金额，不能跨年份直接对齐。</p>}
    <p className="archive-note comparison-note">当前工作版本：Act 读取实际台账，Est 读取网页工作预算；分项尚未修改时保留原件明确给出的 TTL，其他缺失保持未知。历史 MOB 和 SKU 销售件数未被此档案索引提取，暂不生成这两项差异。</p>
  </section>
}
function OfferComparison({archive,openSource}) {
  const options=useMemo(()=>offerVersions(archive.offers,archive.books),[archive.offers,archive.books])
  const [aId,chooseA]=useState(''),[bId,chooseB]=useState(''),[selected,chooseKey]=useState(''),[offerAId,chooseOfferA]=useState(''),[offerBId,chooseOfferB]=useState('')
  const a=options.find(v=>v.id===aId)||options[0]
  const aKeys=new Set((a?.offers||[]).map(offerKey))
  const sharedVersion=options.find(v=>v.id!==a?.id&&v.offers.some(offer=>aKeys.has(offerKey(offer))))
  const b=options.find(v=>v.id===bId)||sharedVersion||options[1]||options[0]
  const titles=[...new Map([...(a?.offers||[]),...(b?.offers||[])].map(o=>[offerKey(o),o])).values()].sort((a,b)=>a.title.localeCompare(b.title))
  const sharedTitle=titles.find(o=>(a?.offers||[]).some(x=>offerKey(x)===offerKey(o))&&(b?.offers||[]).some(x=>offerKey(x)===offerKey(o)))
  const key=titles.some(o=>offerKey(o)===selected)?selected:(sharedTitle||titles[0])&&offerKey(sharedTitle||titles[0])
  const candidatesA=(a?.offers||[]).filter(o=>offerKey(o)===key),candidatesB=(b?.offers||[]).filter(o=>offerKey(o)===key)
  const offerA=candidatesA.find(o=>o.id===offerAId)||(candidatesA.length===1?candidatesA[0]:null)
  const offerB=candidatesB.find(o=>o.id===offerBId)||(candidatesB.length===1?candidatesB[0]:null)
  const rows=compareOfferComponents(offerA,offerB,archive.products),price=compareValue(offerA?.price,offerB?.price)
  const candidate=(label,list,value,change)=><label>{label}<select aria-label={label} value={value?.id||''} onChange={e=>change(e.target.value)}><option value="">{list.length?'请选择具体活动／源行':'本版未见此机制'}</option>{list.map(o=><option key={o.id} value={o.id}>{[o.period,o.price==null?'售价未标':o.price+'元',o.address].filter(Boolean).join(' · ')}</option>)}</select></label>
  const locate=offer=>openSource({workbookId:offer.workbookId,sheetId:offer.sheetId,address:offer.address,fromHistory:true})
  return <section className="ledger-paper comparison-panel"><div className="archive-filters">
    <VersionSelect label="机制来源 A" options={options} value={a?.id||''} change={id=>{chooseA(id);chooseOfferA('')}}/>
    <VersionSelect label="机制来源 B" options={options} value={b?.id||''} change={id=>{chooseB(id);chooseOfferB('')}}/>
    <label className="comparison-version">同一主推机制<select aria-label="对比主推机制" value={key||''} onChange={e=>{chooseKey(e.target.value);chooseOfferA('');chooseOfferB('')}}>{titles.map(o=><option key={offerKey(o)} value={offerKey(o)}>{channelLabel(o.channel)} · {o.title}</option>)}</select></label>
    {candidate('A 具体机制',candidatesA,offerA,chooseOfferA)}{candidate('B 具体机制',candidatesB,offerB,chooseOfferB)}
  </div>
  <p className="archive-note comparison-note">仅按同渠道、同精确主推名称找候选；同名多活动必须选具体源行。件数为每套配方用量，不是预估销售件数。</p>
  <div className="comparison-prices"><span>A 售价（元／套） <b>{count(offerA?.price)}</b> {offerA&&<button onClick={()=>locate(offerA)}>查看 A 原表</button>}</span><span>B 售价（元／套） <b>{count(offerB?.price)}</b> {offerB&&<button onClick={()=>locate(offerB)}>查看 B 原表</button>}</span><span>售价差额（元） <b>{Number.isFinite(price.difference)?(price.difference>0?'+':'')+count(price.difference):'—'}</b></span></div>
  {(!offerA&&candidatesA.length>1||!offerB&&candidatesB.length>1)&&<p className="comparison-note" role="status">同名候选不止一个，请先选择具体活动／源行；尚未选择的一侧不判断组件增减。</p>}
  {(offerA||offerB)&&<div className="wb-scroll comparison-table" role="region" aria-label="历史机制组成差异" tabIndex={0}><table><thead><tr><th>组件／编码</th><th>用途 · 活动／分支</th><th>A 每套件数</th><th>B 每套件数</th><th>差额</th><th>状态</th></tr></thead><tbody>{rows.map(row=><tr key={row.key} data-changed={row.status!=='相同'||undefined}><th>{row.name||'原件组件'}<small>{row.code}{!row.unified&&' · 源编码未统一到 P 码'}</small></th><td className="comparison-text">{row.role}<small>{[row.period,row.share].filter(Boolean).join(' · ')||'共用'}</small></td><td>{count(row.aQty)}</td><td>{count(row.bQty)}</td><td>{Number.isFinite(row.difference)?(row.difference>0?'+':'')+count(row.difference):'—'}</td><td className="comparison-text">{(!offerA&&candidatesA.length||!offerB&&candidatesB.length)?'另一侧待选择，暂不判断增减':row.status}</td></tr>)}</tbody></table></div>}
  {!options.length&&<p className="history-empty">历史档案没有机制组成，暂不能比较。</p>}
  <p className="archive-note comparison-note">P 码与产品代码仅通过档案中唯一、明确的 mapping 对齐；其余按源编码＋用途＋活动／分支保留。任一版本未见该组件不代表销量为零。</p>
  </section>
}
export function ForecastArchive({archive,book,...props}) {
  const [mode,setMode]=useState('版本对比'),[comparison,setComparison]=useState('月度目标')
  return <div className="archive-page"><div className="workflow-tabs" role="group" aria-label="历史版本查看方式">{['版本对比','原表版本'].map(value=><button key={value} aria-pressed={mode===value} onClick={()=>setMode(value)}>{value}</button>)}</div>
    {mode==='原表版本'?<ArchiveSnapshot archive={archive} {...props}/>:<><ArchiveStatus archive={archive}/>
      <div className="workflow-tabs" role="group" aria-label="历史对比内容">{['月度目标','机制变化'].map(value=><button key={value} aria-pressed={comparison===value} onClick={()=>setComparison(value)}>{value}</button>)}</div>
      {archive.status==='ready'&&(comparison==='月度目标'?<AmountComparison archive={archive} book={book} openSource={props.openSource}/>:<OfferComparison archive={archive} openSource={props.openSource}/>)}
    </>}
  </div>
}
