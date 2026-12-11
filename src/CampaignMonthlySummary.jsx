import React, { useMemo, useState } from 'react'
import { months } from './model'
import { planCalendar } from './workbench-1125'
import { monthlyBudgets } from './monthly-budget'
import { channelNames } from './activity-planning'
import { ceilUnits, formatUnits } from './unit-count'
import { procurementRows } from './forecast-stock'
import { overviewPeriodCell } from './monthly-overview'
import { amountText } from './BudgetAllocation'
import './business-breakdown.css'

const order=['KOL','Store','Makeup']
const total = (rows,read) => { const values=rows.map(read).filter(Number.isFinite); return values.length ? values.reduce((sum,value)=>sum+value,0) : null }
const mechanismKey = block => [block.channel,block.kind||'bundle',block.ref,block.scenario,
  block.activityId||block.kolSessionId,block.waveId||'',block.sourceProductId||''].join('/')
const salesUnits = blocks => {
  const groups=new Map()
  for(const block of blocks) {
    const value=block.salesSets??block.n
    if(!Number.isFinite(value))continue
    const key=mechanismKey(block)
    groups.set(key,(groups.get(key)||0)+value)
  }
  return groups.size ? [...groups.values()].reduce((sum,value)=>sum+ceilUnits(value),0) : null
}
const skuUnits = blocks => {
  const rows=procurementRows(blocks,{},'')
  return rows.length ? rows.reduce((sum,row)=>sum+row.demand,0) : null
}
export function CampaignMonthlySummary({book,year,baseYear,month,setMonth,goActivity,goStock}) {
  const [channel,setChannel]=useState('Store')
  const calendar=useMemo(()=>planCalendar(book,{year,baseYear,includeMonthly:year===baseYear&&Boolean(book.planRun?.at)}),[book,year,baseYear])
  const budgets=monthlyBudgets(book,year,baseYear)
  const rowsFor=m=>(calendar.blocks[m]||[]).filter(block=>block.activityId||block.kolSessionId)
  const isActual=String(book.periodTypesByYear?.[year]?.[month]).toLowerCase()==='act'
  const blocks=isActual?[]:rowsFor(month).filter(block=>block.channel===channel)
  const stockPending=blocks.some(block=>block.stockPending)
  const recipeGroups=new Map()
  for(const block of blocks){
    const key=mechanismKey(block)
    if(!recipeGroups.has(key))recipeGroups.set(key,{key,name:block.name||block.ref,scenario:block.scenario,blocks:[]})
    recipeGroups.get(key).blocks.push(block)
  }
  const amount=total(blocks,b=>b.nso/1000)
  const budget=overviewPeriodCell(budgets?.[month],[],channel,'ttl','tgt',false,{periodType:book.periodTypesByYear?.[year]?.[month],actuals:book.actualByYear?.[year]?.[month],reported:book.reportedByYear?.[year]?.[month]}).value
  const monthGroups=isActual?[]:(calendar.groups[month]||[]).filter(g=>g.channel===channel)
  return <div className="business-breakdown campaign-summary">
    <section className="break-section">
      <div className="break-heading"><h2>机制月度结果</h2><div className="summary-actions">
        <button type="button" onClick={goActivity}>编辑活动与机制 ↑</button><select aria-label="查看汇总月份" value={month} onChange={e=>setMonth(e.target.value)}>{months.map((m,i)=><option key={m} value={m}>{i+1}月</option>)}</select>
        <select aria-label="查看汇总业务" value={channel} onChange={e=>setChannel(e.target.value)}>{order.map(c=><option key={c} value={c}>{channelNames[c]}</option>)}</select>
      </div></div>
      <div className="summary-metrics"><div><span>已拆销售额 · 千元</span><b>{amountText(amount)}</b></div><div><span>月度 MOB</span><b>{amount!=null&&budget>0?amountText(amount/budget*100)+'%':'—'}</b></div><div><span>预计销售 · 套 / 件</span><b>{formatUnits(salesUnits(blocks))||'—'}</b></div><div><span>SKU 需求 · 件</span><b>{stockPending?'待核':formatUnits(skuUnits(blocks))||'—'}</b>{stockPending&&skuUnits(blocks)!=null&&<small>已知 {formatUnits(skuUnits(blocks))} 件</small>}</div></div>
      {isActual&&<p className="summary-warning">本月为 Act 实际，实际金额见上方总览。该来源未提供实际 MOB 或实际件数，活动预估不适用。</p>}
      {monthGroups.filter(g=>g.mode==='campaign-share').map(g=><p className="summary-warning" key={g.channel+g.scenario}>{g.scenario==='extra'?'Extra':'Base'}：活动占比 {amountText(g.shareTotal)}% · {g.unassigned == null ? '待分配金额待填' : g.unassigned < -1e-8 ? '超额分配 '+amountText(-g.unassigned)+' 千元' : '待分配 '+amountText(g.unassigned)+' 千元'} · 日期覆盖 {g.coverageDays}/{g.monthDays} 天{g.uncovered?.length>0?' · 尚有日期未安排':''}{g.issues?.length?' · '+g.issues.join('；'):''}</p>)}
      {recipeGroups.size>0?<div className="break-table-scroll"><table className="break-table"><thead><tr><th>商品 / 机制</th><th>场景</th><th>月度 MOB</th><th>金额 · 千元</th><th>源售价 · 元</th><th>销售 · 套 / 件</th><th>SKU 需求 · 件</th></tr></thead><tbody>
        {[...recipeGroups.values()].map(group=>{const money=total(group.blocks,b=>b.nso/1000);return <tr key={group.key}><th>{group.name}<small>{[...new Set(group.blocks.map(b=>b.activityName||b.kolCreator||'达人场次'))].join(' / ')}</small></th><td>{group.scenario==='extra'?'Extra':'Base'}</td><td>{money!=null&&budget>0?amountText(money/budget*100)+'%':'—'}</td><td>{amountText(money)}</td><td>{[...new Set(group.blocks.map(b=>b.sourceRsp).filter(Number.isFinite))].map(amountText).join(' / ')||'—'}</td><td>{formatUnits(salesUnits(group.blocks))||'—'}</td><td>{group.blocks.some(b=>b.stockPending)?<>待绑机制{skuUnits(group.blocks)!=null&&<small>已知 {formatUnits(skuUnits(group.blocks))} 件</small>}</>:formatUnits(skuUnits(group.blocks))||'—'}</td></tr>})}
      </tbody></table></div>:<p className="summary-empty">{isActual?'Act 实际月不参与活动目标拆解。':'该业务本月尚无已发布活动或达人场次。到活动排期分配日销及大促，或在 KOL 工作台发布达人场次。'}</p>}
      <p className="break-note">销售套数按活动机制分别向上取整；SKU 需求按月、渠道、场景、用途归并同一 P 码后取整，两者可能存在舍入差。</p>
      <div className="break-bottom"><small>此处为活动计算结果。修改活动占比、机制及月度目标后，汇总随之更新。</small><button onClick={goStock}>查看库存备货 →</button></div>
    </section>
  </div>
}
