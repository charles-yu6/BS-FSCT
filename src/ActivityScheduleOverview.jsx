import React, { useState } from 'react'
import { months } from './model'
import { channelNames, newActivity, scenarios } from './activity-planning'
import { activityOverview } from './activity-overview'
import { amountText } from './BudgetAllocation'
import { formatUnits } from './unit-count'

const percent=value=>Number.isFinite(value)?value.toLocaleString('zh-CN',{maximumFractionDigits:3})+'%':'—'
const knownTotal=values=>values.some(Number.isFinite)?values.filter(Number.isFinite).reduce((a,b)=>a+b,0):null
export function ActivityScheduleOverview({book,year,baseYear,month,setMonth,editActivity,goMonthly}) {
  const [localMonth,setLocalMonth]=useState(month),[channel,setChannel]=useState('Store'),[scenario,setScenario]=useState('base')
  const [selectedKey,select]=useState(''),[previewView,setPreviewView]=useState('published'),[query,search]=useState(''),[sortOrder,setSortOrder]=useState('mob')
  const activeMonth=setMonth?month:localMonth
  const period=year+'-'+String(months.indexOf(activeMonth)+1).padStart(2,'0')
  const entries=[],legacyEntries=[]
  for(const owner of book.activityPlans||[]) {
    const view=owner.published?'published':'draft'
    const overview=activityOverview(book,owner,{baseYear,view})
    if(owner.published&&!(overview?.waves||[]).length)legacyEntries.push(owner)
    for(const wave of overview?.waves||[]) for(const p of wave.periods||[]) {
      if(p.period!==period||(channel!=='all'&&wave.channel!==channel)||(scenario!=='all'&&wave.scenario!==scenario))continue
      entries.push({key:owner.id+'/'+wave.id,owner,overview,wave,p,view})
    }
  }
  entries.sort((a,b)=>(a.p.start||a.wave.start||'').localeCompare(b.p.start||b.wave.start||''))
  const selected=entries.find(row=>row.key===selectedKey)||entries[0]
  const actualView=selected?.owner.published?previewView:'draft'
  const selectedOverview=selected&&activityOverview(book,selected.owner,{baseYear,view:actualView})
  const selectedWave=selectedOverview?.waves.find(w=>w.id===selected.wave.id)
  const selectedPeriod=selectedWave?.periods.find(p=>p.period===period)
  const items=selectedPeriod?.items||[]
  const visibleItems=items.filter(item=>!query.trim()||(item.sourceName+' '+(item.sourceChannel||'')+' '+(item.recipeName||'')).toLowerCase().includes(query.trim().toLowerCase()))
  if(sortOrder==='mob')visibleItems.sort((a,b)=>(Number.isFinite(b.mob)?b.mob:-1)-(Number.isFinite(a.mob)?a.mob:-1))
  const mobTotal=knownTotal(items.map(item=>item.mob)),missingMob=items.filter(item=>!Number.isFinite(item.mob)).length
  function choose(row){select(row.key);setPreviewView(row.view);search('')}
  function changeMonth(value){if(setMonth)setMonth(value);else setLocalMonth(value);select('');search('')}
  function beginNew(){const a=newActivity(year,activeMonth);a.waves=a.waves.map(w=>({...w,channel:channel==='all'?'Store':channel,scenario:scenario==='all'?'base':scenario}));editActivity(a)}
  return <section className="activity-schedule" aria-label="活动排期总览">
    <header className="activity-schedule-heading"><div><h2>活动与主推品 MOB</h2><p>先选活动波段，再看主推品分配。活动占比 × 活动内 MOB ＝ 月度 MOB，承接该月渠道 TGT。</p></div><button type="button" onClick={beginNew}>新增活动</button></header>
    <div className="activity-schedule-filters">
      <label>目标月份<select aria-label="排期目标月份" value={activeMonth} onChange={e=>changeMonth(e.target.value)}>{months.map((m,i)=><option key={m} value={m}>{year}年 {i+1}月</option>)}</select></label>
      <label>渠道<select aria-label="排期渠道" value={channel} onChange={e=>{setChannel(e.target.value);select('');search('')}}><option value="all">全部渠道</option>{['Store','Makeup','KOL'].map(c=><option key={c} value={c}>{channelNames[c]}</option>)}</select></label>
      <div role="group" aria-label="排期预算场景" className="activity-schedule-scenarios">{['base','extra','all'].map(s=><button type="button" key={s} aria-pressed={scenario===s} onClick={()=>{setScenario(s);select('');search('')}}>{s==='all'?'全部':scenarios[s]}</button>)}</div>
      <small>Extra 独立填写，不沿用 Base MOB。</small>
    </div>
    <div className="activity-wave-list" role="region" aria-label="当月活动波段列表" tabIndex={0}>
      <table><thead><tr><th>日期</th><th>活动 / 波段</th><th>渠道 · 场景</th><th>活动占月 TGT</th><th>承接月 TGT · 千元</th><th>分配状态</th><th></th></tr></thead><tbody>
        {entries.map(row=>{const isSelected=selected?.key===row.key;const shares=row.p.items?.map(item=>item.mob)||[];const mob=knownTotal(shares);return <tr key={row.key} data-selected={isSelected||undefined}>
          <td>{(row.p.start||row.wave.start||'').slice(5)}—{(row.p.end||row.wave.end||'').slice(5)}</td>
          <th scope="row"><button type="button" aria-pressed={isSelected} onClick={()=>choose(row)}>{row.overview.name||row.owner.name}<small>{row.wave.name||'未命名波段'}</small></button></th>
          <td>{channelNames[row.wave.channel]}<small>{scenarios[row.wave.scenario]}</small></td><td>{percent(row.p.activityShare)}</td><td>{amountText(row.p.activityTarget)}</td>
          <td><span className={row.view==='published'?'schedule-published':'schedule-draft'}>{row.view==='published'?'已计入':'仅草稿'}</span><small>{mob==null?'主推 MOB 待填':'主推 MOB '+percent(mob)}{row.overview.isDraftDifferent?' · 另有草稿':''}</small></td>
          <td><button type="button" className="activity-row-open" onClick={()=>choose(row)}>看主推 MOB</button></td>
        </tr>})}
      </tbody></table>
      {!entries.length&&<p className="activity-schedule-empty">该月份、渠道和场景暂无活动波段。可新增活动并填写占比与主推品 MOB。</p>}
    </div>
    {legacyEntries.length>0&&<details className="activity-legacy-entry"><summary>旧版活动兼容入口 · {legacyEntries.length} 条</summary><p>旧版快照保留，未混入当前活动占比总览；可进入编辑界面核对原计划。</p><div>{legacyEntries.map(owner=><button type="button" key={owner.id} onClick={()=>editActivity(owner)}>{owner.name||'旧版活动'}</button>)}</div></details>}
    {selected&&<section className="activity-mob-panel" aria-label="所选活动主推品MOB">
      <header><div><h3>{selectedOverview?.name||selected.owner.name} · {selectedWave?.name||selected.wave.name}</h3><p>{selectedPeriod?.start} 至 {selectedPeriod?.end} · {channelNames[selected.wave.channel]} · {scenarios[selected.wave.scenario]}　月 TGT {amountText(selectedPeriod?.monthTgt)} 千元　× 活动占比 {percent(selectedPeriod?.activityShare)}　＝ {amountText(selectedPeriod?.activityTarget)} 千元</p></div>
        <button type="button" onClick={()=>editActivity(selected.owner)}>编辑活动</button></header>
      <div className="activity-mob-tools"><div className="activity-version-switch" role="group" aria-label="活动预览版本">
        {selected.owner.published&&<button type="button" aria-pressed={actualView==='published'} onClick={()=>setPreviewView('published')}>已计入版本</button>}
        <button type="button" aria-pressed={actualView==='draft'} onClick={()=>setPreviewView('draft')}>{selected.owner.published?'草稿预览':'草稿 · 未计入'}</button></div>
        <label>排序<select aria-label="主推品排序" value={sortOrder} onChange={e=>setSortOrder(e.target.value)}><option value="mob">活动内 MOB 从高到低</option><option value="source">原表顺序</option></select></label><label>找主推品<input type="search" aria-label="搜索活动主推品" placeholder="商品名、来源或机制" value={query} onChange={e=>search(e.target.value)}/></label></div>
      <div className={'activity-view-note '+(actualView==='draft'?'is-draft':'')}>{actualView==='published'?'当前展示已计入版本，金额按最新月 TGT 计算。':'当前仅为草稿预览，不代表已计入月度需求；需在编辑活动中发布。'}<span><strong>活动内 MOB 合计 {percent(mobTotal)}</strong>{missingMob?' · '+missingMob+'项待填':''} · {visibleItems.length}/{items.length} 个主推项</span></div>
      <div className="activity-mob-list" role="region" aria-label="主推品MOB清单" tabIndex={0}><table><thead><tr><th>主推品</th><th>来源</th><th>售价 · 元</th><th>活动内 MOB</th><th>月度 MOB</th><th>该月销售 · 千元</th><th>预计套 / 件</th><th>机制匹配</th></tr></thead><tbody>
        {visibleItems.map(item=><tr key={item.id}><th scope="row">{item.sourceName}<small>{item.recipeName||''}</small></th><td>{item.sourceChannel||'—'}</td><td>{amountText(item.sourceRsp)}</td><td title={Number.isFinite(item.sourceMobPercent)?'原表'+(item.sourceChannel||'来源')+'内 MOB '+percent(item.sourceMobPercent):undefined}>{percent(item.mob)}</td><td>{percent(item.monthlyMob)}</td><td>{amountText(item.amount)}</td><td>{formatUnits(item.units)}</td><td><span className={item.stockPending?'schedule-pending':''}>{item.matchingStatus||(item.stockPending?'待绑 / 待核':'已匹配')}</span></td></tr>)}
      </tbody></table></div>
      {!visibleItems.length&&<p className="activity-schedule-empty">{items.length?'没有匹配的主推品。':'该版本尚无此月波段或主推项，请进入编辑活动核对。'}</p>}
      <footer>活动内 MOB 按整个渠道活动归一；护肤与商品卡等来源分别保留。未匹配机制仍可展示销售预估，SKU 件数待核。{goMonthly&&actualView==='published'&&<button type="button" onClick={()=>goMonthly({period,month:activeMonth})}>查看月度需求 →</button>}</footer>
    </section>}
  </section>
}
