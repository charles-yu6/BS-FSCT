import { months } from './model.js'
import { validSnapshotDate } from './forecast-stock.js'

const record = value => value != null && typeof value === 'object' && !Array.isArray(value)
const nonnegative = value => Number.isFinite(value) && value >= 0
const units = value => Number.isSafeInteger(value) && value >= 0
const money = value => value == null || nonnegative(value)
const count = value => value == null || units(value)
const scenarios = ['base','extra']
export const kolStatuses = ['洽谈中','已确认','已播','已取消']
export const monthOfDay = date => months[Number(date?.slice(5,7))-1]
export const publishedSessions = book => (book.kolSessions || []).map(s=>s.published).filter(Boolean)

export function kolMonthlyBudget(normal,budgets,scenario) {
  const explicit = budgets?.KOL?.[scenario]
  if (nonnegative(explicit)) return {budget:explicit,source:'工作预算'}
  const prior = normal.filter(b=>b.channel==='KOL' && (b.scenario||'base')===scenario && nonnegative(b.nso))
  return prior.length ? {budget:prior.reduce((s,b)=>s+b.nso/1000,0),source:'已发布月度计划'} : {budget:null,source:'月预算待填'}
}

export function kolCalendarGroups(snapshots,period,normal,budgets) {
  return scenarios.map(scenario=>{
    const sessions = snapshots.filter(s=>s.date.slice(0,7)===period && s.scenario===scenario)
    const {budget,source} = kolMonthlyBudget(normal,budgets,scenario)
    const reserved = sessions.reduce((n,s)=>n+s.salesTarget,0)
    const remaining = budget == null ? null : budget-reserved
    const label = period+' KOL '+(scenario==='base'?'Base':'Extra')
    const issue = !sessions.length ? '' : budget==null ? label+' 尚无月预算，请先填写目标计划。' :
      remaining < -Math.max(1e-8,budget*1e-10) ? label+' 已安排合作销售目标超过月预算。' : ''
    return {scenario,budget,source,reserved,remaining,issue,sessions}
  })
}

export function validKolFields(book) {
  const unique = arr => Array.isArray(arr) && arr.every(x=>typeof x?.id==='string' && x.id) && new Set(arr.map(x=>x.id)).size===arr.length
  const alloc = a => typeof a.ref==='string' && ['mob','amount'].includes(a.mode) && money(a.value) &&
    record(a.componentQty) && Object.values(a.componentQty).every(units) && count(a.soldSets) && count(a.preparedSets)
  const snapshot = (p,id) => record(p) && p.sessionId===id && typeof p.creator==='string' && p.creator.trim() &&
    validSnapshotDate(p.date) && scenarios.includes(p.scenario) && nonnegative(p.salesTarget) && nonnegative(p.stockTarget) &&
    Number.isFinite(Date.parse(p.at)) && Array.isArray(p.blocks) && p.blocks.length>0 && p.blocks.every(b=>record(b) &&
      b.kolSessionId===id && b.channel==='KOL' && b.scenario===p.scenario && b.periodStart===p.date && b.periodEnd===p.date &&
      b.month===monthOfDay(p.date) && b.period===p.date.slice(0,7) && typeof b.id==='string' && typeof b.name==='string' &&
      units(b.n) && nonnegative(b.nso) && nonnegative(b.stockValue) && nonnegative(b.salesSets) &&
      Array.isArray(b.reasons) && b.reasons.length===0 && Array.isArray(b.lines) && b.lines.every(l=>record(l) &&
        typeof l.product?.omsCode==='string' && typeof l.role==='string' && nonnegative(l.demand) && nonnegative(l.price) &&
        nonnegative(l.qty) && nonnegative(l.salesDemand)))
  const sessions = book.kolSessions
  return (sessions===undefined || unique(sessions) && sessions.every(s=>typeof s.creator==='string' && typeof s.date==='string' &&
    kolStatuses.includes(s.status) && scenarios.includes(s.scenario) && money(s.salesTarget) && money(s.stockTarget) && money(s.actualSales) &&
    unique(s.allocations) && s.allocations.every(alloc) && (!s.published || snapshot(s.published,s.id)))) &&
    (book.kolStockByDate===undefined || record(book.kolStockByDate) && Object.entries(book.kolStockByDate).every(([date,stock])=>
      validSnapshotDate(date) && record(stock) && Object.entries(stock).every(([sku,value])=>sku.trim() &&
        record(value) && count(value.allocated) && count(value.used) && !(units(value.used) && units(value.allocated) && value.used>value.allocated))))
}
