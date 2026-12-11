import React, { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { months } from './model'
import { channels, planCalendar } from './workbench-1125'
import { monthlyBudgets } from './monthly-budget'
import { channelBudget, channelNames } from './activity-planning'
import { overviewResult, overviewActual, overviewPeriodCell } from './monthly-overview'
import { ActualsEditor } from './ActualsEditor'
import { formatUnits } from './unit-count'
import './annual-targets.css'
import './forecast-view-switch.css'

export const amountText = value => Number.isFinite(value) ? value.toLocaleString('zh-CN', { maximumFractionDigits: 2 }) : '—'
const order = ['TTL', 'KOL', 'Store', 'Makeup']
const fields = [['base', 'Base'], ['extra', 'Extra'], ['ttl', 'TTL']]
const moneyText=value=>Number.isFinite(value)?value.toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2}):'—'
const completeSum = values => values.every(Number.isFinite) ? values.reduce((a,b)=>a+b,0) : null

function BudgetAmount({ label, value, change }) {
  const input = useRef(null)
  const [text, setText] = useState(null)
  const editing = text !== null
  useLayoutEffect(() => { if (editing) input.current.select() }, [editing])
  return <input ref={input} aria-label={label} type="number" min="0" step="any" placeholder="待填"
    value={editing ? text : Number.isFinite(value) ? value.toFixed(2) : ''} onFocus={() => setText(value == null ? '' : String(value))}
    onChange={event => { setText(event.target.value); change(event.target.value) }} onBlur={() => setText(null)} />
}

export function BudgetAllocation({ book, save, goActivity, conflict, budgetYear, baseYear, years, setBudgetYear, month, setMonth, goHistory }) {
  const saved = monthlyBudgets(book,budgetYear,baseYear) || {}
  const [draft, setDraft] = useState(null)
  const [feedback, tell] = useState('')
  const [metric, setMetric] = useState('tgt')
  const [view,setView]=useState('rolling')
  const [editingActuals,setEditingActuals]=useState(false)
  const monthScroller=useRef(null)
  useLayoutEffect(()=>{
    const viewport=monthScroller.current
    const selected=viewport?.querySelector('thead .selected-month')
    if(!viewport||!selected)return
    const bounds=viewport.getBoundingClientRect(),cell=selected.getBoundingClientRect()
    const frozenWidth=viewport.querySelector('thead th:first-child')?.getBoundingClientRect().width||175
    const leftEdge=bounds.left+frozenWidth+4,rightEdge=bounds.right-8
    const yearlyWidth=month==='Dec'?(selected.nextElementSibling?.getBoundingClientRect().width||0):0
    if(cell.right+yearlyWidth>rightEdge)viewport.scrollLeft+=cell.right+yearlyWidth-rightEdge
    else if(cell.left<leftEdge)viewport.scrollLeft-=leftEdge-cell.left
  },[month,budgetYear])
  const scrollMonths=direction=>monthScroller.current?.scrollBy({left:direction*264,behavior:'smooth'})
  const values = draft ?? saved
  const periodTypes=book.periodTypesByYear?.[budgetYear]||{}
  const actuals=book.actualByYear?.[budgetYear]||{}
  const isActual=m=>String(periodTypes[m]).toLowerCase()==='act'
  const isEstimate=m=>String(periodTypes[m]).toLowerCase()==='est'
  const estimateMonths=months.filter(isEstimate)
  const viewLabels={rolling:'当前滚动 Act＋Est',forecast:'预估 Est',actual:'实际 Act'}
  const viewDescription=view==='forecast'?'仅展示当前标记为 Est 的销售预估，合计不含 Act 实际。Act 月原始预估需在历史版本查看，不以实际金额代替。':view==='actual'?'展示独立录入的实际金额，Est 月已记录的月中实际也可查看；不替换月度目标或活动 MOB。':'Act 月显示已发生实际，Est 月显示当前销售目标；全年为 Act＋Est 滚动合计。活动只承接 Est 月目标。'
  const selectView=next=>{setView(next);setMetric('tgt')}
  const initialReference=book.initialForecastReference?.year===budgetYear?book.initialForecastReference:null
  function write(month,channel,field,text) {
    if(isActual(month))return
    const next = {...values[month]?.[channel]}
    if (text === '') delete next[field]
    else next[field] = Number(text)
    setDraft({...values,[month]:{...values[month],[channel]:next}})
    tell('')
  }
  const invalid = Object.values(values).some(month=>Object.values(month).some(entry=>
    Object.values(entry).some(v=>!Number.isFinite(v)||v<0)))
  const updatedBook = budgetYear===baseYear ? {...book,budgetByMonth:values} :
    {...book,budgetByYear:{...book.budgetByYear,[budgetYear]:values}}
  const difference = (month,field) => {
    if(isActual(month)||view==='forecast'&&!isEstimate(month))return null
    const ttl = field==='ttl' ? channelBudget(values[month]?.TTL) : values[month]?.TTL?.[field]
    const split = completeSum(channels.map(channel=>field==='ttl' ? channelBudget(values[month]?.[channel]) : values[month]?.[channel]?.[field]))
    return Number.isFinite(ttl)&&split!=null ? ttl-split : null
  }
  const over = months.some(m=>['base','extra'].some(k=>difference(m,k)<-1e-8))
  const calendar = useMemo(()=>planCalendar(invalid?book:updatedBook,{year:budgetYear,baseYear,
    includeMonthly:budgetYear===baseYear&&Boolean(book.planRun?.at)}),[book,draft,budgetYear,baseYear,invalid])
  const metrics = [['tgt',view==='forecast'?'Est 月度目标':'当前滚动金额'],['amount','已拆销售额'],['mob','月度 MOB'],['gap','待拆金额'],['sku','SKU 需求']]
  const metricUnit = view!=='actual'&&metric==='mob'?'%':view!=='actual'&&metric==='sku'?'件':'千元'
  const periodContext=m=>({periodType:periodTypes[m],actuals:actuals[m],reported:book.reportedByYear?.[budgetYear]?.[m]})
  const targetFor = (m,c,f) => overviewPeriodCell(values[m],[],c,f,'tgt',false,periodContext(m)).value
  const resultFor = (m,c,f) => overviewResult(values[m],calendar.blocks[m]||[],c,f)
  const forecastTargetFor=(m,c,f)=>isEstimate(m)?overviewPeriodCell(values[m],[],c,f,'forecast',false,periodContext(m)).value:null
  const actualFor=(m,c,f)=>overviewActual(actuals[m],c,f)
  const metricFor = (m,c,f) => {
    if(view==='forecast'&&!isEstimate(m))return {value:null,readOnly:true,excludedFromView:true}
    const selectedMetric=view==='actual'?'actual':view==='forecast'&&metric==='tgt'?'forecast':metric
    return overviewPeriodCell(values[m],calendar.blocks[m]||[],c,f,selectedMetric,calendar.errors.length>0,periodContext(m))
  }
  const estimateTotals=estimateMonths.map(m=>forecastTargetFor(m,'TTL','ttl'))
  const estimateTotal=estimateTotals.length?completeSum(estimateTotals):null
  const actualTotals=months.map(m=>actualFor(m,'TTL','ttl')).filter(Number.isFinite)
  const actualTotal=actualTotals.length?actualTotals.reduce((a,b)=>a+b,0):null
  const tableTotalLabel=view==='forecast'?'预估合计':view==='actual'?'已录实际合计':'滚动全年合计'
  const metricLabel=view==='actual'?'已录实际金额':metrics.find(([key])=>key===metric)?.[1]||''
  const currentIsActual=isActual(month)
  const currentTarget=currentIsActual?overviewActual(actuals[month],'TTL','ttl'):targetFor(month,'TTL','ttl')
  const currentResult=resultFor(month,'TTL','ttl')
  const display = value => view!=='actual'&&metric==='sku'?formatUnits(value):view!=='actual'&&metric==='mob'?amountText(value)+(Number.isFinite(value)?'%':''):moneyText(value)
  return <section className="planner-panel budget-panel annual-targets" aria-label="月度目标总览" data-view={view}>
    <header><div><h2>{view==='forecast'?'月度预估 Est':view==='actual'?'月度实际 Act':'月度目标总览'}</h2><p>{viewDescription}</p></div>
      <div className="planner-buttons"><button type="button" onClick={()=>setEditingActuals(true)}>录入 / 修改实际</button><label>预算年份 <select aria-label="预算年份" value={budgetYear} onChange={e=>setBudgetYear(Number(e.target.value))}>
        {[...new Set([...years,baseYear+1])].sort().map(y=><option key={y}>{y}</option>)}</select></label></div></header>
    <div className="forecast-view-toolbar"><div className="forecast-view-switch" role="group" aria-label="目标计划预估与实际视图">
      {Object.entries(viewLabels).map(([key,label])=><button type="button" key={key} aria-pressed={view===key} onClick={()=>selectView(key)}>{label}</button>)}
    </div>{goHistory&&<button type="button" className="forecast-history-link" onClick={goHistory}>查看历史预估 →</button>}</div>
    <div className="monthly-overview-bar"><div className="monthly-goal-metrics">
      {view==='actual'?<>
        <div><span>{months.indexOf(month)+1}月全店已录实际 · 千元</span><b>{moneyText(actualFor(month,'TTL','ttl'))}</b></div>
        <div><span>已录实际合计 · 千元</span><b>{moneyText(actualTotal)}</b><small>{actualTotals.length}/12 月已录，空白不补零</small></div>
      </>:view==='forecast'?<>
        <div><span>{months.indexOf(month)+1}月全店 Est 预估 · 千元</span><b>{moneyText(forecastTargetFor(month,'TTL','ttl'))}</b>{!isEstimate(month)&&<small>{isActual(month)?'本月为 Act，原始预估见历史版本':'来源未标 Est，未纳入预估'}</small>}</div>
        <div><span>Est 预估合计 · 千元</span><b>{moneyText(estimateTotal)}</b><small>{estimateMonths.length?estimateMonths.map(m=>months.indexOf(m)+1+'月').join('、'):'尚无标记 Est 的月份'}</small></div>
        <div><span>{months.indexOf(month)+1}月待拆金额 · 千元</span><b>{moneyText(isEstimate(month)?overviewPeriodCell(values[month],calendar.blocks[month]||[],'TTL','ttl','gap',calendar.errors.length>0,periodContext(month)).value:null)}</b></div>
      </>:<>
        <div><span>{months.indexOf(month)+1}月全店{currentIsActual?'实际':' TGT'} · 千元</span><b>{moneyText(currentTarget)}</b></div>
        {currentIsActual?<div><span>活动拆解</span><b>不适用</b><small>实际月可通过上方入口修改</small></div>:<>
          <div><span>已拆销售额 · 千元{currentResult.partial?' · 部分已拆':''}</span><b>{currentResult.amount==null&&Number.isFinite(currentTarget)?'未拆':moneyText(currentResult.amount)}</b></div>
          <div><span>待拆金额 · 千元</span><b>{moneyText(overviewPeriodCell(values[month],calendar.blocks[month]||[],'TTL','ttl','gap',calendar.errors.length>0,periodContext(month)).value)}</b></div>
        </>}
      </>}
    </div>{view==='actual'?<span className="forecast-metric-note">独立实际金额 · 千元</span>:<label>查看指标 <select aria-label="月度总览指标" value={metric} onChange={e=>{setMetric(e.target.value);if(e.target.value!=='tgt')setView('forecast')}}>{metrics.map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>}</div>
    <p className="planner-note">{viewLabels[view]} · 当前 {months.indexOf(month)+1} 月 · {metricLabel}（{metricUnit}）{view==='forecast'?' · Act 月保留位置，— 表示未纳入 Est 预估':''}</p>
    <div className="annual-month-navigation"><span>1–12 月完整保留 · 左右浏览月份，业务名称固定在左侧</span><div>
      <button type="button" aria-label="向左浏览月份" onClick={()=>scrollMonths(-1)}>← 前面月份</button>
      <button type="button" aria-label="向右浏览月份" onClick={()=>scrollMonths(1)}>后面月份 →</button>
    </div></div>
    <div ref={monthScroller} className="annual-target-scroll" role="region" aria-label="十二个月目标预算表，可横向滚动" tabIndex={0}>
      <table className="annual-target-table"><colgroup><col className="annual-label-column"/><col span={12} className="annual-month-column"/><col className="annual-total-column"/></colgroup><thead><tr><th>业务</th>{months.map((m,i)=><th key={m} className={m===month?'selected-month':''}><button type="button" aria-pressed={m===month} aria-label={'查看'+(i+1)+'月目标'} onClick={()=>setMonth(m)}>{i+1}月<small>{isActual(m)?view==='forecast'?'Act · 不计预估':'Act 实际':isEstimate(m)?'Est 预估':'未标记'}</small></button></th>)}<th>{tableTotalLabel}</th></tr></thead>
        {fields.map(([field,label])=><tbody key={field} className="annual-scenario-group">
          <tr className="annual-scenario-heading"><th colSpan={14} scope="rowgroup"><span className="annual-scenario-label">{label}<small>{field==='ttl'?'Base ＋ Extra · 自动合计':metricLabel+' · '+metricUnit}</small></span></th></tr>
          {order.map(channel=>{
            const cells = months.map(m=>metricFor(m,channel,field))
            const row = cells.map(cell=>cell.value)
            const aggregateMonths=view==='actual'?months:view==='forecast'?estimateMonths:months
            const aggregateRow=aggregateMonths.map(m=>row[months.indexOf(m)])
            const knownAnnual=aggregateRow.filter(Number.isFinite)
            const annual = view!=='actual'&&metric==='mob' ? (()=>{const scopedMonths=aggregateMonths.filter(m=>!isActual(m));const amounts=scopedMonths.map(m=>resultFor(m,channel,field).amount);const goals=scopedMonths.map(m=>targetFor(m,channel,field));const goal=completeSum(goals),money=completeSum(amounts);return goal>0&&money!=null?money/goal*100:null})() : view==='actual'?(knownAnnual.length?knownAnnual.reduce((a,b)=>a+b,0):null):aggregateRow.length?completeSum(aggregateRow):null
            return <tr key={channel} className={[channel==='TTL'?'annual-whole':'',field==='ttl'?'annual-subtotal':''].filter(Boolean).join(' ')}>
              <th scope="row">{channel==='TTL'?<strong>全店合计</strong>:<span>{channelNames[channel]}</span>}</th>
              {months.map((m,i)=><td key={m}>{cells[i].readOnly?<><b title={cells[i].notApplicable?'Act 实际月不参与活动预估；未提供实际件数':undefined}>{cells[i].stockPending?'待核':display(row[i])}</b>{cells[i].splitPending&&<small>源合计 · 分项待填</small>}{cells[i].stockPending&&Number.isFinite(row[i])?<small>已知 {formatUnits(row[i])} 件</small>:cells[i].partial&&<small>部分已拆</small>}</>:<BudgetAmount label={budgetYear+'年 '+(i+1)+'月 '+channel+' '+label+' 工作预算'}
                value={row[i]} change={text=>write(m,channel,field,text)} />}</td>)}
              <td className="annual-year"><b>{cells.some(cell=>cell.stockPending)?'待核':display(annual)}</b>{cells.some(cell=>cell.stockPending)&&Number.isFinite(annual)&&<small>已知 {formatUnits(annual)} 件</small>}{(annual==null||view==='actual'&&knownAnnual.length<12)&&<small>{knownAnnual.length}/{aggregateMonths.length} 月有值</small>}</td>
            </tr>
          })}
          {view!=='actual'&&metric==='tgt' && <tr className="annual-balance"><th scope="row"><span>待分配</span></th>
            {months.map(m=>{const value=difference(m,field);return <td key={m} className={value < -1e-8?'annual-over':''}>{moneyText(value)}</td>})}
            <td className="annual-year">{moneyText((view==='forecast'?estimateMonths:months).length?completeSum((view==='forecast'?estimateMonths:months).map(m=>difference(m,field))):null)}</td>
          </tr>}
        </tbody>)}
      </table></div>
    <div className="planner-footer"><p className="planner-note">Act 默认只读，可通过「录入 / 修改实际」调整并保留正负值；Est 目标可编辑。活动 MOB、待拆及 SKU 需求不适用于 Act 月，源表未给实际件数。空白仍为未知。月度 MOB＝已拆金额 ÷ Est 月对应场景渠道 TGT。</p>
      <div className="planner-buttons">{view==='actual'?<button type="button" onClick={()=>setEditingActuals(true)}>录入 / 修改实际</button>:<><button disabled={conflict||invalid||!draft} onClick={()=>{if(save(updatedBook,false)){setDraft(null);tell('全年工作预算已保存，活动金额将按新预算汇总')}}}>保存月度目标</button>
        <button onClick={goActivity}>编辑活动与机制 ↓</button></>}</div></div>
    {initialReference&&<details className="forecast-source-reference"><summary>来源参考 · {initialReference.label || 'LE2'}（仅全年）</summary>
      <p className="planner-note">源表 Q 列只提供全年 Base 参考，没有同年逐月初始计划；右侧 Y27／Y28 是其他年度参考。</p>
      <table><thead><tr><th>业务</th><th>最初全年 Base · 千元</th></tr></thead><tbody>{order.map(channel=>{
        const source=initialReference.annual?.[channel]?.base
        const value=Number.isFinite(source)?source:source?.value
        return <tr key={channel}><th>{channel==='TTL'?'全店合计':channelNames[channel]}</th><td>{moneyText(value)}</td></tr>
      })}</tbody></table>
    </details>}
    {calendar.errors.length>0&&<p role="alert" className="annual-over">当前年份月度拆解待核对：{calendar.errors.join('；')}。依赖条件未齐的金额保持未知，请补齐目标与活动配置。</p>}
    {over&&<p role="alert" className="annual-over">部分月份的渠道预算超过全店对应场景目标，请核对红色差额。</p>}
    {feedback&&<p className="planner-note" role="status">{feedback}</p>}
    {editingActuals&&<ActualsEditor {...{book,save,conflict,month}} year={budgetYear} close={()=>setEditingActuals(false)} onSaved={({year,month:savedMonth})=>{setBudgetYear(year);setMonth(savedMonth);setView('actual');setMetric('tgt');tell('网页实际已保存；目标预算与活动分配保持独立')}} />}
  </section>
}
