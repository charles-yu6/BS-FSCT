import { months } from './model.js'

export const currentBudgetMode = 'monthly-budget'
const dayMs = 86400000
const utcDay = iso => Date.parse(iso + 'T00:00:00Z') / dayMs
const isoDay = day => new Date(day * dayMs).toISOString().slice(0, 10)
const sum = (items, read) => items.reduce((total, item) => total + read(item), 0)
const within = (a, b) => Math.abs(a-b) <= 1e-8 * Math.max(1, Math.abs(a), Math.abs(b))
export const periodKey = (year, month) => year + '-' + String(months.indexOf(month) + 1).padStart(2,'0')
export const workingYear = book => Number(book.budgetReference?.year || book.planningYear) || new Date().getFullYear()
export const monthlyBudgets = (book, year, baseYear) => Number(year) === Number(baseYear) ? book.budgetByMonth : book.budgetByYear?.[year]

export function activeSchedules(book) {
  return (book.activityPlans || []).map(a => a.published).filter(p => p?.mode === currentBudgetMode)
}

export function calendarBounds(period) {
  const [year, month] = period.split('-').map(Number)
  return { start: period+'-01', end: new Date(Date.UTC(year, month, 0)).toISOString().slice(0,10) }
}

function outsideDates(period, windows) {
  const bounds = calendarBounds(period)
  let next = utcDay(bounds.start)
  const spans = []
  const add = (from, to) => { if (to >= from) spans.push({ start:isoDay(from), end:isoDay(to), days:to-from+1 }) }
  for (const window of [...windows].sort((a,b) => a.start.localeCompare(b.start))) {
    add(next, utcDay(window.start)-1)
    next = Math.max(next, utcDay(window.end)+1)
  }
  add(next, utcDay(bounds.end))
  return spans
}

function splitRegular(row, ratio, dates, period) {
  return { ...row, id:row.id+'/'+dates.start, sourceRowId:row.id, period,
    periodStart:dates.start, periodEnd:dates.end, n:row.n*ratio,
    nso:row.nso == null ? null : row.nso*ratio,
    lines:row.lines.map(l => ({...l, demand:l.demand == null ? null : l.demand*ratio})) }
}

function ordinaryCoverage(monthRows, channel, scenario, mix, budget) {
  if (!mix || !(mix.target > 0)) return 1
  const sales = monthRows.filter(row=>row.channel===channel && Number.isFinite(row.nso) && !row.gift)
  const matched = sales.filter(row=>Object.hasOwn(mix.shares || {},row.id) &&
    within(row.nso/1000, mix.target*mix.shares[row.id]/100))
  if (!matched.some(row=>row.scenario===scenario)) return 1
  const scopes = new Set(matched.map(row=>row.scenario))
  const groupAmount = sum(sales.filter(row=>row.scenario===scenario), row=>row.nso/1000)
  if (scopes.size === 1) return Math.min(1,groupAmount/mix.target)
  const explicitlySplit = Number.isFinite(budget?.base) && Number.isFinite(budget?.extra) &&
    within(budget.base+budget.extra,mix.target) && budget[scenario]>0
  if (explicitlySplit) return Math.min(1,groupAmount/budget[scenario])
  // A historic MOB without scenario budgets only specifies overall coverage.
  // Keep the same confirmed coverage within each independent scenario budget.
  return Math.min(1,sum(sales,row=>row.nso/1000)/mix.target)
}

export function settleMonth(normal, snapshots, period, budgets, mixes) {
  const perGroup = new Map()
  for (const snapshot of snapshots) {
    const seen=new Set()
    for (const range of snapshot.windows.filter(w => w.period === period)) {
      const key = range.channel+'/'+range.scenario
      if(seen.has(key)) continue
      seen.add(key)
      if (!perGroup.has(key)) perGroup.set(key,{ channel:range.channel,scenario:range.scenario,windows:[],stages:[],offers:[] })
      const group = perGroup.get(key)
      group.windows.push(...snapshot.windows.filter(w=>w.period===period&&w.channel===range.channel&&w.scenario===range.scenario))
      group.stages.push(...snapshot.stages.filter(s=>s.period===period && s.channel===range.channel && s.scenario===range.scenario))
      group.offers.push(...snapshot.blocks.filter(b=>b.period===period && b.channel===range.channel && b.scenario===range.scenario))
    }
  }
  for(const snapshot of snapshots.filter(s=>s.allocationMode==='campaign-share'))
    for(const w of snapshot.windows.filter(w=>w.period.slice(0,4)===period.slice(0,4))) {
      const key=w.channel+'/'+w.scenario
      if(!perGroup.has(key)) perGroup.set(key,{channel:w.channel,scenario:w.scenario,windows:[],stages:[],offers:[]})
    }
  if (!perGroup.size) return {blocks:normal,groups:[],errors:[]}
  const blocks = [], errors = [], groups = []
  const bounds = calendarBounds(period)
  for (const b of normal) if (!perGroup.has(b.channel+'/'+b.scenario))
    blocks.push({...b,period,periodStart:bounds.start,periodEnd:bounds.end})
  for (const group of perGroup.values()) {
    const { channel, scenario, windows, stages, offers } = group
    const label = period+' · '+channel+' '+(scenario === 'base' ? 'Base' : 'Extra')+' · '
    const rows = normal.filter(b => b.channel === channel && b.scenario === scenario)
    const sales = rows.filter(b => Number.isFinite(b.nso) && b.nso >= 0)
    const basis = sum(sales,b=>b.nso/1000)
    const explicit = budgets?.[channel]?.[scenario]
    const isCampaignShare = snapshots.some(s=>s.allocationMode==='campaign-share' && s.windows.some(w=>w.period.slice(0,4)===period.slice(0,4)&&w.channel===channel&&w.scenario===scenario))
    const budget = Number.isFinite(explicit) ? explicit : !isCampaignShare && sales.length ? basis : null
    const reserved = stages.every(s=>Number.isFinite(s.target)) ? sum(stages,s=>s.target) : null
    const remaining = budget == null || reserved == null ? null : within(budget,reserved) ? 0 : budget-reserved
    const salesAmount = isCampaignShare && budget==null ? null : sum(offers,b=>b.nso/1000)
    const spans = outsideDates(period,windows)
    if (isCampaignShare) {
      const shareTotal=stages.reduce((t,s)=>t+(s.monthShare??0),0)
      const monthDays=Number(bounds.end.slice(-2))
      const counts=Array(monthDays).fill(0)
      for(const w of stages) for(let d=Number(w.start.slice(-2));d<=Number(w.end.slice(-2));d++) counts[d-1]++
      const overlaps=counts.filter(n=>n>1).length
      const issues=[]
      if (overlaps) issues.push(label+'活动波段日期重叠 '+overlaps+' 天')
      if(shareTotal>100+1e-6) issues.push(label+'活动占比合计超过 100%')
      if(budget==null && stages.length) issues.push(label+'请先填写月预算')
      groups.push({channel,scenario,mode:'campaign-share',budget,source:'月目标 × 活动占比',reserved,
        remaining,shareTotal,coverageDays:counts.filter(Boolean).length,monthDays,uncovered:spans,
        salesAmount,activityUnassigned:budget==null?null:reserved-salesAmount,
        unassigned:budget==null?null:budget-salesAmount,reason:shareTotal<100-1e-6?'活动占比尚未分满':counts.some(n=>!n)?'活动日期尚未覆盖全月':'',issues})
      blocks.push(...offers)
      errors.push(...issues)
      continue
    }
    const days = sum(spans,s=>s.days)
    const issues = []
    const ordered = [...stages].sort((a,b)=>a.start.localeCompare(b.start))
    let last
    for (const s of ordered) {
      if (last && s.start <= last.end) issues.push(label+last.name+' 与 '+s.name+' 波段日期重叠（'+s.start+'）')
      if (!last || s.end > last.end) last=s
    }
    if (budget == null) issues.push(label+'请先填写该月渠道场景工作预算，或发布常规销售计划')
    else if (remaining < 0) issues.push(label+'活动占用 '+reserved.toLocaleString('zh-CN')+' 千元，超过月预算 '+budget.toLocaleString('zh-CN')+' 千元')
    if (salesAmount>reserved && !within(salesAmount,reserved)) issues.push(label+'活动机制金额超过归月目标')
    const coverage = ordinaryCoverage(normal,channel,scenario,mixes?.[channel]?.[months[Number(period.slice(5))-1]],budgets?.[channel])
    const ordinaryAllocated = remaining>0 && days && basis>0 ? remaining*coverage : 0
    const unassigned = remaining>0 && !within(ordinaryAllocated,remaining) ? remaining-ordinaryAllocated : null
    groups.push({channel,scenario,budget,source:Number.isFinite(explicit)?'工作预算':'已发布月销售额',
      reserved,remaining,salesAmount,activityUnassigned:within(reserved,salesAmount)?0:reserved-salesAmount,
      unassigned, reason:unassigned == null ? '' : !days?'全月均在活动档期内':!basis?'缺少已发布常规机制金额权重':'常规 MOB 尚未分满',issues})
    if (issues.length) { errors.push(...issues); blocks.push(...rows); continue }
    blocks.push(...offers)
    for (const span of spans) {
      for (const row of rows) {
        const fraction = row.gift ? span.days/days : basis > 0 ? ordinaryAllocated/basis*span.days/days : 0
        if (row.gift || remaining>0 && basis>0) blocks.push(splitRegular(row,fraction,span,period))
      }
    }
  }
  blocks.sort((a,b)=>(a.periodStart||bounds.start).localeCompare(b.periodStart||bounds.start) ||
    (a.periodEnd||bounds.end).localeCompare(b.periodEnd||bounds.end))
  return {blocks,groups,errors}
}
