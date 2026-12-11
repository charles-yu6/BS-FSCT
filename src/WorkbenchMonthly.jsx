import React, { Fragment, useEffect, useState } from 'react'
import { months, format } from './model'
import { Dialog } from './controls'
import { DemandTrace, ProductFacts } from './WorkbenchDemand'
import { FrontCells, frontHeaders } from './WorkbenchEditors'

import { formatQty } from './workbench-1125'
import { channelNames } from './activity-planning'
import './monthly-demand.css'
const moneyText=value=>!Number.isFinite(value)?'—':value>0&&value<.01?'<0.01':value.toLocaleString('zh-CN',{maximumFractionDigits:2})
const waveKey=b=>[b.channel,b.activityId,b.waveId,b.scenario,b.periodStart,b.periodEnd,b.kolSessionId].join('/')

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
  hideMonthBar=false,
}) {
  const [channel, setChannel] = useState('')
  const [grouping, setGrouping] = useState('规格')
  const [query,setQuery]=useState('')
  const [waveFilter,setWaveFilter]=useState('')
  useEffect(()=>setWaveFilter(''),[month])
  const [trace, setTrace] = useState(null),
    [product, setProduct] = useState(null)
  const search=query.trim().toLowerCase()
  const waveChoices=[...new Map(visible.filter(b=>!channel||b.channel===channel).map(b=>[waveKey(b),b])).entries()]
  const active = visible.filter(b=>(!channel||b.channel===channel)&&(!waveFilter||waveKey(b)===waveFilter)&&(!search||[b.name,b.sourceName,b.activityName,b.waveName,b.creator,...(b.lines||[]).flatMap(l=>[l.product?.shortName,l.product?.omsCode,l.product?.gcode])].some(value=>String(value||'').toLowerCase().includes(search))))
  const channels=['KOL','Store','Makeup'].map(code=>({code,blocks:active.filter(b=>b.channel===code)})).filter(c=>c.blocks.length)
  const pending=active.filter(b=>b.stockPending).length
  const channelWaves=blocks=>{
    const waves=new Map()
    for(const b of blocks){const key=waveKey(b);if(!waves.has(key))waves.set(key,{key,block:b,blocks:[]});waves.get(key).blocks.push(b)}
    return [...waves.values()].sort((a,b)=>(a.block.periodStart||'').localeCompare(b.block.periodStart||''))
  }
  const index = months.indexOf(month) + 1
  return (
    <div id="account-sheet" className="monthly-demand-view">
      {!hideMonthBar&&<MonthBar month={month} set={selectMonth} />}
      <section className="ledger-paper month-demand-paper">
        <div className="month-demand-heading">
          <div><h2>{index} 月机制与需求</h2><p>先看主推销售，再看每套组成和对应件数。按渠道、活动波段排列。</p></div>
          {focusRow&&<button type="button" onClick={showAll}>查看当月全部</button>}
        </div>
        <div className="month-demand-toolbar">
          <label>渠道<select aria-label="分月渠道筛选" value={channel} onChange={e=>{setChannel(e.target.value);setWaveFilter('')}}><option value="">全部渠道</option>{['KOL','Store','Makeup'].map(c=><option key={c} value={c}>{channelNames[c]}</option>)}</select></label>
          <label className="month-demand-wave-filter">活动 / 波段<select aria-label="月度活动波段筛选" value={waveFilter} onChange={e=>setWaveFilter(e.target.value)}><option value="">全部活动波段</option>{waveChoices.map(([key,b])=><option key={key} value={key}>{channelNames[b.channel]} · {b.kolSessionId?b.creator+' 场次':b.activityName||b.campaign||'常规'} · {b.periodStart?b.periodStart.slice(5)+'—'+b.periodEnd.slice(5):index+' 月'} · {b.scenario==='extra'?'Extra':'Base'}</option>)}</select></label>
          <label className="month-demand-search">查找主推或组件<input type="search" aria-label="查找月度机制" placeholder="主推名称、活动、P码或产品代码" value={query} onChange={e=>setQuery(e.target.value)}/></label>
          <div className="month-demand-grouping" role="group" aria-label="组件展示方式">{['规格','组件'].map(g=><button type="button" key={g} aria-pressed={g===grouping} onClick={()=>setGrouping(g)}>{g==='规格'?'按规格看':'按组件看'}</button>)}</div>
          <span className="month-demand-count">{active.length} 条销售计划{pending>0&&<strong> · {pending} 条组成待补</strong>}</span>
        </div>
        {pending>0&&<p className="month-demand-warning" role="status">销售已拆解；其中 {pending} 条尚未补齐赠品／SKU 机制。下方保留销售额和件／套，组件需求仅展示已核准部分。</p>}
        {active.length? <div className="month-demand-channels" role="region" aria-label="分月需求网格">
          {channels.map(({code,blocks})=><section key={code} className="month-demand-channel" data-month-channel={code} aria-label={channelNames[code]}>
            <header className="month-channel-heading"><h3>{channelNames[code]}</h3><span>{blocks.length} 条计划</span></header>
            {channelWaves(blocks).map(wave=>{
              const head=wave.block,title=head.kolSessionId?(head.creator||'达人')+' · 达人场次':head.activityName||head.campaign||'常规月度计划'
              return <section key={wave.key} className="month-demand-wave" data-wave={head.waveId||head.kolSessionId||'regular'}>
                <header className="month-wave-heading"><div><h4>{title}</h4>{head.waveName&&!title.includes(head.waveName)&&<span>{head.waveName}</span>}</div><div className="month-wave-meta"><span>{head.periodStart?head.periodStart+' 至 '+head.periodEnd:index+' 月'}</span><span className="month-scenario">{head.scenario==='extra'?'Extra':'Base'}</span></div></header>
                <div className="month-mechanism-list">{wave.blocks.map(b=>{
                  const groups=grouping==='规格'?[...new Set(b.lines.map(l=>l.groupName||'公共'))]:['']
                  return <article key={b.channel+b.id} className={'month-mechanism-card'+(b.stockPending?' is-pending':'')} data-block={b.id} data-channel={b.channel} data-stock-pending={b.stockPending?'true':'false'}>
                    <header className="month-mechanism-heading"><div className="month-mechanism-identity"><h5>{b.sourceName||b.name}</h5><div><span>{b.stockPending?'销售已拆 · 组成待补':b.gift?'赠送计划':'机制组成已展开'}</span>{b.account&&<span>{b.account}</span>}</div></div>
                      <dl className="month-mechanism-metrics"><div><dt>销售额 · 千元</dt><dd title={b.nso==null?'未知':String(b.nso/1000)+' 千元'}>{b.nso==null?'—':moneyText(b.nso/1000)}</dd></div><div><dt>{b.gift?'赠送件数':b.cat==='SINGLE'?'销售件数':'销售套数'}</dt><dd>{formatQty(b.gift?b.n:b.salesSets??b.n)}</dd></div>{b.kolSessionId&&<div><dt>预计备货 · 套</dt><dd>{formatQty(b.n)}</dd></div>}</dl>
                    </header>
                    {b.stockPending&&<div className="month-composition-pending"><strong>待补机制组成</strong><p>{(b.stockPendingReasons||['尚未核准SKU/赠品组合']).join('；')}</p><span>销售金额和销售件／套保留；不把未知组件当成 0 件。</span></div>}
                    {!!b.reasons?.length&&<p className="month-demand-warning">待核准 · {b.reasons.join('；')}</p>}
                    {!!b.lines.length&&<div className="month-components-scroll" role="region" aria-label={(b.sourceName||b.name)+' 机制组成'} tabIndex={0}>
                      <table className="month-components"><thead><tr><th>组件名称 / P码</th>{grouping==='组件'&&<th>适用规格</th>}<th>用途</th><th>每套件数</th><th>规格占比</th><th>需求件数</th></tr></thead><tbody>
                        {groups.map(group=><Fragment key={group}>{grouping==='规格'&&groups.length>1&&<tr className="month-component-spec"><th colSpan={5}>{group}</th></tr>}{b.lines.filter(l=>!group||(l.groupName||'公共')===group).map((l,i)=><tr key={group+i} className="component">
                          <th className="month-component-product"><button type="button" onClick={()=>setProduct(l.product)}>{l.product.shortName}</button><small>{l.product.omsCode}</small></th>
                          {grouping==='组件'&&<td>{l.groupName||'公共'}</td>}<td><span className="month-role">{l.role}</span></td><td>{formatQty(l.qty)}</td><td>{l.ratio==null?'—':format(l.ratio*100)+'%'}</td><td>{l.demand==null?'—':<button type="button" className="month-demand-number" data-demand={l.demand} aria-label={l.product.shortName+' 需求原数'} onClick={()=>setTrace({title:l.product.shortName+' · '+month,entries:[{block:b,line:l}]})}>{formatQty(l.demand)}</button>}</td>
                        </tr>)}</Fragment>)}
                      </tbody></table>
                    </div>}
                    {!b.lines.length&&!b.stockPending&&!b.reasons?.length&&<p className="month-composition-empty">暂无已展开组件，请核对关联机制。</p>}
                    <details className="month-mechanism-details"><summary>计价与来源{recipes.some(r=>r.id===b.ref)?' · 关联机制':''}</summary><dl><div><dt>主推售价</dt><dd>{moneyText(b.sourceRsp??b.rsp)} 元</dd></div><div><dt>优惠券</dt><dd>{b.coupon??'待确认'} 元</dd></div><div><dt>机制总价值</dt><dd>{b.ttl==null?'—':moneyText(b.ttl)+' 元'}</dd></div><div><dt>PPI</dt><dd>{b.ppi==null?'待确认':format(b.ppi*100)+'%'}</dd></div></dl>{(b.offer||b.campaign)&&<p>{b.offer&&'Offer '+b.offer}{b.offer&&b.campaign?' · ':''}{b.campaign&&'来源活动 '+b.campaign}</p>}{b.provenance&&<p>来源：{[b.provenance.sheet,b.provenance.cell].filter(Boolean).join(' · ')||'原件记录'}</p>}{b.kolSessionId&&<p>备货货值 {moneyText(b.stockValue)} 元</p>}{recipes.some(r=>r.id===b.ref)&&<button type="button" onClick={()=>recipeLink(b.ref)}>查看关联机制</button>}</details>
                  </article>
                })}</div>
              </section>
            })}
          </section>)}
        </div>:<p className="catalog-empty">{channel&&(channelNames[channel]||channel)+' · '}{query?'未找到匹配的主推或组件。':'本月暂无分月明细。'}</p>}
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
                          <td>{formatQty(b.gift ? null : b.salesSets ?? b.n)}</td>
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
