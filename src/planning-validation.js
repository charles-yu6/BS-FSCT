import { validKolFields } from './kol-calendar.js'
import { months } from './model.js'
const record = value => value != null && typeof value === 'object' && !Array.isArray(value)
const number = v => Number.isFinite(v) && v >= 0
const channel = c => ['Store', 'Makeup', 'KOL'].includes(c)
const scenario = s => ['base', 'extra'].includes(s)
const keyed = xs => Array.isArray(xs) && xs.every(x => typeof x?.id === 'string' && x.id) &&
  new Set(xs.map(x => x.id)).size === xs.length
const matches = (obj, check) => record(obj) && Object.entries(obj).every(([key,value]) => check(key,value))
const period = p => /^\d{4}-(0[1-9]|1[0-2])$/.test(p)

export function validPlanningFields(book) {
  const budget = entry => matches(entry, (k,n) => ['base','extra'].includes(k) && number(n))
  const split = (p,n) => period(p) && (n === null || Number.isFinite(n))
  const dateText = s => typeof s === 'string'
  const block = b => record(b) && typeof b.id === 'string' && typeof b.name === 'string' &&
    typeof b.activityId === 'string' && typeof b.waveId === 'string' && channel(b.channel) && scenario(b.scenario) &&
    period(b.period) && months[Number(b.period.slice(-2)) - 1] === b.month &&
    dateText(b.periodStart) && dateText(b.periodEnd) && number(b.n) && number(b.nso) &&
    Array.isArray(b.reasons) && b.reasons.length === 0 && Array.isArray(b.lines) &&
    b.lines.every(l => l && typeof l.role === 'string' && typeof l.product?.omsCode === 'string' &&
      number(l.demand) && number(l.qty) && number(l.price))
  const allocation = a => (['single','bundle'].includes(a.kind) || (a.kind==='source' && typeof a.sourceName==='string' && a.sourceName.trim() && number(a.sourceRsp) && a.sourceRsp>0 && record(a.provenance))) && typeof a.ref === 'string' &&
    ['mob','amount'].includes(a.mode) && (a.value === null || Number.isFinite(a.value))
  const wave = w => typeof w.name === 'string' && dateText(w.start) && dateText(w.end) && channel(w.channel) &&
    scenario(w.scenario) && (w.target === null || Number.isFinite(w.target)) && (w.monthShares == null || matches(w.monthShares,split)) && keyed(w.allocations) &&
    w.allocations.every(allocation) && (w.splits == null || matches(w.splits,split))
  const range = x => record(x) && period(x.period) && channel(x.channel) && scenario(x.scenario) &&
    typeof x.start === 'string' && typeof x.end === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x.start) &&
    /^\d{4}-\d{2}-\d{2}$/.test(x.end) && x.start.slice(0,7) === x.period && x.end.slice(0,7) === x.period && x.start<=x.end
  const schedule = p => p.mode === undefined || (p.mode === 'monthly-budget' && Array.isArray(p.windows) &&
    p.windows.every(range) && Array.isArray(p.stages) && p.stages.every(s=>range(s) && number(s.target) &&
      typeof s.name === 'string' && typeof s.waveId === 'string'))
  const shareDefinition = (a,p) => p.allocationMode==='campaign-share' && (
    (p.definitionRef==='activity'&&p.definition==null&&a.allocationMode==='campaign-share') ||
    (p.definitionRef==null&&record(p.definition)&&p.definition.id===a.id&&p.definition.allocationMode==='campaign-share'&&typeof p.definition.name==='string'&&dateText(p.definition.start)&&dateText(p.definition.end)&&keyed(p.definition.waves)&&p.definition.waves.every(wave)))
  const activity = a => (a.allocationMode == null || a.allocationMode==='campaign-share') && typeof a.name === 'string' && (a.target == null || number(a.target)) && dateText(a.start) && dateText(a.end) && keyed(a.waves) &&
    a.waves.every(wave) && (a.published == null || (typeof a.published.at === 'string' &&
    Number.isFinite(Date.parse(a.published.at)) && schedule(a.published) &&
    (a.published.allocationMode!=='campaign-share'||shareDefinition(a,a.published)) &&
    ((a.published.blocks===undefined&&shareDefinition(a,a.published)) || (Array.isArray(a.published.blocks)&&a.published.blocks.every(b => block(b) && b.activityId === a.id)))))
  const budgetYear = entries => matches(entries, (m, group) => months.includes(m) &&
    matches(group, (c,e) => (c === 'TTL' || channel(c)) && budget(e)))
  const revision = r => record(r) && typeof r.title === 'string' && typeof r.channel === 'string' &&
    (r.price == null || Number.isFinite(r.price)) && Array.isArray(r.components) &&
    r.components.every(c => record(c) && typeof c.selected === 'boolean' && typeof c.code === 'string' &&
      (c.qty == null || Number.isFinite(c.qty)))
  const importBatch = b => record(b) && typeof b.id === 'string' && typeof b.filename === 'string' &&
    typeof b.at === 'string' && Number.isFinite(Date.parse(b.at)) && number(b.added) && number(b.updated) &&
    Array.isArray(b.sheets) && b.sheets.every(name => typeof name === 'string')
  const actualEntry = value => matches(value,(field,amount)=>['base','extra','total'].includes(field)&&(amount===null||Number.isFinite(amount)))
  const actualMonth = value => matches(value,(c,entry)=>(c==='TTL'||channel(c))&&actualEntry(entry))
  const actualYears = value => matches(value,(year,entries)=>/^\d{4}$/.test(year)&&matches(entries,(month,entry)=>months.includes(month)&&actualMonth(entry)))
  const statusYears = value => matches(value,(year,entries)=>/^\d{4}$/.test(year)&&matches(entries,(month,status)=>months.includes(month)&&['act','est'].includes(status)))
  const actualChange = c => record(c)&&(c.channel==='TTL'||channel(c.channel))&&['base','extra','total'].includes(c.field)&&(c.before===null||Number.isFinite(c.before))&&(c.after===null||Number.isFinite(c.after))&&typeof c.hadBefore==='boolean'&&typeof c.derived==='boolean'
  const actualHistory = value => Array.isArray(value)&&value.every(entry=>record(entry)&&typeof entry.id==='string'&&entry.source==='web'&&Number.isFinite(Date.parse(entry.at))&&Number.isInteger(entry.year)&&/^\d{4}$/.test(String(entry.year))&&months.includes(entry.month)&&Array.isArray(entry.changes)&&entry.changes.every(actualChange)&&[null,'act','est'].includes(entry.previousPeriodType)&&[null,'act','est'].includes(entry.periodType)&&typeof entry.markedAsAct==='boolean')
  return (book.actualByYear===undefined||actualYears(book.actualByYear)) &&
    (book.periodTypesByYear===undefined||statusYears(book.periodTypesByYear)) &&
    (book.actualEntryHistory===undefined||actualHistory(book.actualEntryHistory)) && validKolFields(book) && (book.offerRevisions === undefined || matches(book.offerRevisions,(id,r)=>id && revision(r))) &&
    (book.importHistory === undefined || Array.isArray(book.importHistory) && book.importHistory.every(importBatch)) &&
    (book.budgetByMonth === undefined || budgetYear(book.budgetByMonth)) &&
    (book.budgetByYear === undefined || matches(book.budgetByYear,(y,entry)=>/^\d{4}$/.test(y) && budgetYear(entry))) &&
    (book.activityPlans === undefined || keyed(book.activityPlans) && book.activityPlans.every(activity))
}
