import { months } from './model.js'
import { calendarErrors, channels, freshId, monthlyRow, planPrice } from './workbench-1125.js'
import { activeSchedules, currentBudgetMode, monthlyBudgets, workingYear } from './monthly-budget.js'
import { validSnapshotDate } from './forecast-stock.js'

export const channelNames = { Store: '护肤直播（主号＋商品卡）', Makeup: '彩妆直播', KOL: '达播' }
export const scenarios = { base: 'Base', extra: 'Extra' }
const nonnegative = value => Number.isFinite(value) && value >= 0
const asIso = date => date.toISOString().slice(0, 10)
const utc = value => new Date(value + 'T00:00:00Z')

export function splitPeriods(start, end) {
  if (!validSnapshotDate(start) || !validSnapshotDate(end) || start > end) return []
  const finish = utc(end)
  const days = (finish - utc(start)) / 86400000 + 1
  const pieces = []
  for (let cursor = utc(start); cursor <= finish;) {
    const next = new Date(cursor)
    next.setUTCDate(1)
    next.setUTCMonth(next.getUTCMonth() + 1)
    const last = new Date(Math.min(finish.getTime(), next.getTime() - 86400000))
    const span = (last - cursor) / 86400000 + 1
    pieces.push({ period: asIso(cursor).slice(0, 7), month: months[cursor.getUTCMonth()],
      start: asIso(cursor), end: asIso(last), days: span, share: span / days * 100 })
    cursor = next
  }
  return pieces
}

export const newAllocation = () => ({ id: freshId(), kind: 'bundle', ref: '', mode: 'mob', value: null })
export const newWave = (start, end) => ({ id: freshId(), name: '', start, end, channel: 'Store',
  scenario: 'base', target: null, monthShares: {}, allocations: [newAllocation()] })
export function newActivity(year, month) {
  const start = year + '-' + String(months.indexOf(month) + 1).padStart(2, '0') + '-01'
  const end = asIso(new Date(Date.UTC(year, months.indexOf(month) + 1, 0)))
  return { id: freshId(), name: '', allocationMode: 'campaign-share', start, end, waves: [newWave(start, end)] }
}

export function inspectActivity(book, activity, baseYear=workingYear(book)) {
  const byShare = activity.allocationMode === 'campaign-share'
  const errors = [], blocks = [], waves = []
  const targets = activity.waves.map(w => w.target).filter(nonnegative)
  const assigned = targets.length ? targets.reduce((sum, target) => sum + target, 0) : null
  const remaining = nonnegative(activity.target) && assigned != null ? activity.target - assigned : null
  const over = remaining != null && remaining < -Math.max(1e-8, activity.target * 1e-10)
  const budget = { assigned, remaining, over, missing: activity.waves.length - targets.length }
  if (activity.target != null && !nonnegative(activity.target)) errors.push('活动总目标须为非负数')
  if (over && !byShare) errors.push('波段目标合计超过活动总目标')
  if (!activity.name.trim()) errors.push('请填写活动名称')
  if (!validSnapshotDate(activity.start) || !validSnapshotDate(activity.end) || activity.start > activity.end)
    errors.push('请核对活动起止日')
  if (!activity.waves.length) errors.push('请添加波段')
  for (const [index, wave] of activity.waves.entries()) {
    const label = wave.name.trim() || '波段 ' + (index + 1)
    const warn = detail => errors.push(label + ' · ' + detail)
    const periods = splitPeriods(wave.start, wave.end)
    if (!periods.length || wave.start < activity.start || wave.end > activity.end) warn('波段日期须在活动内')
    if (!channels.includes(wave.channel) || !Object.hasOwn(scenarios, wave.scenario)) warn('请核对渠道和场景')
    if (!byShare && !nonnegative(wave.target)) warn('请填写渠道场景目标')
    if (byShare && Object.keys(wave.monthShares||{}).some(k=>!periods.some(p=>p.period===k))) warn('活动月占比含波段日期以外的月份')
    if (byShare) for (const p of periods) {
      p.monthShare = wave.monthShares?.[p.period]
      const budget = monthlyBudgets(book,Number(p.period.slice(0,4)),baseYear)?.[p.month]?.[wave.channel]?.[wave.scenario]
      p.target = nonnegative(budget) && nonnegative(p.monthShare) ? budget*p.monthShare/100 : null
      if (!nonnegative(p.monthShare) || p.monthShare > 100) warn(p.period+' 请填写该月活动占比（0–100%）')
      if (!nonnegative(budget)) warn(p.period+' 请先填写该渠道场景月目标')
      p.share = null
    }
    const waveTarget = byShare ? periods.every(p=>p.target!=null) ? periods.reduce((t,p)=>t+p.target,0) : null : wave.target
    if (!wave.allocations.length) warn('请选择商品或机制')
    if (!byShare && wave.splits != null) {
      for (const part of periods) part.share = wave.splits[part.period]
      if (Object.keys(wave.splits).length !== periods.length || periods.some(p => !nonnegative(p.share)) ||
        Math.abs(periods.reduce((total, p) => total + p.share, 0) - 100) > 1e-6) warn('手动归月比例合计须为 100%')
    }
    const calculationTarget=byShare?periods.reduce((t,p)=>t+(p.target??0),0):waveTarget
    let allocated = 0
    const items = []
    for (const a of wave.allocations) {
      const product = a.kind === 'single' && book.products.find(p => p.id === a.ref)
      const sourceProduct=a.kind==='source' && typeof a.sourceName==='string' && a.sourceName.trim() && nonnegative(a.sourceRsp) && a.sourceRsp>0 && a.provenance && typeof a.provenance==='object'
      const recipe = ['bundle','source'].includes(a.kind) && book.recipes.find(r => r.id === a.ref)
      const name = sourceProduct?a.sourceName:product?.shortName || recipe?.name || '未选商品或机制'
      if (!product && !recipe && !sourceProduct) warn(name)
      if (!sourceProduct && recipe && !['通用',wave.channel].includes(recipe.channel)) warn(name+' 机制渠道与波段不符')
      if (product && !String(product.category).split('/').includes('FG')) warn(name+' 单品须可用于 FG 销售')
      const amount = !nonnegative(a.value) ? null : a.mode === 'amount' ? a.value :
        a.mode === 'mob' && nonnegative(calculationTarget) ? calculationTarget * a.value / 100 : null
      if (amount == null) warn(name + ' 请填写金额或 MOB')
      if (byShare && a.mode !== 'mob') warn(name+' 活动内请按 MOB 占比分配')
      if (a.mode === 'mob' && a.value > 100) warn(name + ' MOB 超过 100%')
      const price = planPrice(book, a)
      const units = amount != null && Number.isFinite(price) && price > 0 ? amount * 1000 / price : null
      if (units == null && amount != null) warn(name + ' 缺少可用售价')
      items.push({ id: a.id, amount:byShare&&waveTarget==null?null:amount, units:byShare&&waveTarget==null?null:units, name })
      if (amount == null) continue
      allocated += amount
      if (units == null || (!product && !recipe && !sourceProduct)) continue
      for (const p of periods) {
        const fraction = byShare ? calculationTarget > 0 && p.target!=null ? p.target/calculationTarget : 0 : p.share/100
        if (!nonnegative(fraction) || fraction === 0) continue
        const row = { id: [activity.id, wave.id, a.id, p.period].join('/'), kind: a.kind, ref: a.ref,
          name, role: product ? 'FG' : '', scenario: wave.scenario, qty: { [p.month]: units * fraction } }
        let block
        if(sourceProduct){
          const reasons=[]
          if(!recipe)reasons.push(a.ref?'所绑机制已不可用':'尚未唯一绑定赠品/SKU机制')
          else if(!['通用',wave.channel].includes(recipe.channel))reasons.push('机制渠道不符')
          else if(Math.abs(recipe.rsp-a.sourceRsp)>1e-8*Math.max(1,a.sourceRsp))reasons.push('源主推售价与机制售价不一致，需核准')
          if(!reasons.length){block=monthlyRow(book,wave.channel,{...row,kind:'bundle'},p.month);reasons.push(...block.reasons)}
          const sourceFields={sourceProductId:[activity.id,wave.id,a.id].join('/'),sourceName:a.sourceName,sourceRsp:a.sourceRsp,sourceKey:a.sourceKey||'',provenance:a.provenance}
          block=reasons.length?{id:row.id,ref:a.ref,name,channel:wave.channel,n:units*fraction,nso:amount*1000*fraction,lines:[],reasons:[],month:p.month,scenario:wave.scenario,kind:'source',...sourceFields,stockPending:true,stockPendingReasons:reasons,candidateIds:a.candidateIds||[]}: {...block,...sourceFields,kind:'source',nso:amount*1000*fraction}
        }else block = monthlyRow(book, wave.channel, row, p.month)
        if (block.reasons.length) { warn(name + ' · ' + p.period + ' · ' + block.reasons.join('，')); continue }
        blocks.push({ ...block, activityId: activity.id, activityName: activity.name.trim(),
          waveId: wave.id, waveName: label, period: p.period, periodStart: p.start, periodEnd: p.end })
      }
    }
    if (byShare && Math.abs(wave.allocations.reduce((t,a)=>t+(a.mode==='mob' && nonnegative(a.value)?a.value:0),0)-100)>1e-6) warn('活动内商品／机制 MOB 合计须为 100%')
    if (!byShare && nonnegative(wave.target) && allocated - wave.target > Math.max(1e-8, wave.target * 1e-10)) warn('已分配金额超过波段目标')
    waves.push({ id: wave.id, items, periods, allocated, target:waveTarget })
  }
  return { errors: [...new Set(errors)], blocks, waves, budget }
}

export function updateActivity(book, draft, action = 'draft', at = new Date().toISOString(), baseYear=workingYear(book)) {
  if (draft.target != null && !nonnegative(draft.target)) throw Error('活动总目标须为非负数')
  const entries = book.activityPlans || []
  const previous = entries.find(item => item.id === draft.id)
  const { published: ignored, ...definition } = draft
  let published = previous?.published
  if(published?.allocationMode==='campaign-share'&&published.definitionRef==='activity'){
    const {published:ignored,...priorDefinition}=previous
    const {definitionRef:ignoredRef,...snapshot}=published
    published={...snapshot,definition:priorDefinition}
  }
  if (action === 'publish') {
    const check = inspectActivity(book, definition,baseYear)
    if (check.errors.length) throw Error(check.errors.join('；'))
    const groups = new Map(definition.waves.map(w => [w.channel+'/'+w.scenario,{channel:w.channel,scenario:w.scenario}]))
    const windows = splitPeriods(definition.start,definition.end).flatMap(p =>
      [...groups.values()].map(group=>({...group,period:p.period,start:p.start,end:p.end})))
    const stages = definition.waves.flatMap((wave,i)=>check.waves[i].periods.map(p => ({
      activityId:definition.id,waveId:wave.id, name:definition.name+' · '+(wave.name||'波段 '+(i+1)), channel:wave.channel,scenario:wave.scenario,
      period:p.period,start:p.start,end:p.end,target:definition.allocationMode==='campaign-share'?p.target:wave.target*p.share/100 })))
    published = { at, mode:currentBudgetMode, blocks:check.blocks, windows, stages, ...(definition.allocationMode==='campaign-share' && {allocationMode:'campaign-share',definition}) }
  } else if (action === 'withdraw') published = null
  const entry = { ...definition, ...(published && { published }) }
  const next = { ...book, activityPlans: previous ? entries.map(item => item.id === draft.id ? entry : item) : [...entries, entry] }
  if (action === 'publish') {
    const errors = calendarErrors(next,baseYear)
    if (errors.length) throw Error(errors.join('；'))
  }
  return compactActivitySnapshots(next)
}

export function savedActivityBlocks(book) {
  return refreshedSchedules(book).flatMap(snapshot => snapshot.blocks)
}

export function channelBudget(entry) {
  return nonnegative(entry?.base) && nonnegative(entry?.extra) ? entry.base + entry.extra : null
}

export function allocationTarget(book, channel, month) {
  const budget = book.budgetByMonth?.[month]?.[channel]
  if (budget && (budget.base != null || budget.extra != null))
    return { amount: channelBudget(budget), legacy: false }
  const saved = book.mobByChannel?.[channel]?.[month]?.target
  return { amount: saved ?? null, legacy: saved != null }
}

// Published definitions keep the human shares; monthly amounts follow the current budget.
export function refreshedSchedules(book, baseYear=workingYear(book)) {
  const result=(book.activityPlans||[]).filter(a=>a.published?.mode===currentBudgetMode).map(owner => {
    const snapshot=owner.published
    if (snapshot.allocationMode !== 'campaign-share') return snapshot
    const {published:ignored,...ownerDefinition}=owner
    const a=snapshot.definitionRef==='activity'?ownerDefinition:snapshot.definition
    if(!a)return snapshot
    const check=inspectActivity(book,a,baseYear)
    const stages=a.waves.flatMap((w,i)=>check.waves[i].periods.map(p=>({
      activityId:a.id,waveId:w.id,name:a.name+' · '+(w.name||'波段 '+(i+1)),channel:w.channel,scenario:w.scenario,
      period:p.period,start:p.start,end:p.end,target:p.target,monthShare:p.monthShare })))
    return {...snapshot,blocks:check.blocks,stages,windows:stages.map(({target,name,waveId,monthShare,...w})=>w),calculationIssues:check.errors}
  })
  const scopes=new Set(result.filter(s=>s.allocationMode==='campaign-share').flatMap(s=>s.windows.map(w=>w.period.slice(0,4)+'/'+w.channel+'/'+w.scenario)))
  return result.map(s=>s.allocationMode==='campaign-share'?s:{...s,
    windows:s.windows.filter(w=>!scopes.has(w.period.slice(0,4)+'/'+w.channel+'/'+w.scenario)),
    stages:s.stages.filter(w=>!scopes.has(w.period.slice(0,4)+'/'+w.channel+'/'+w.scenario)),
    blocks:s.blocks.filter(w=>!scopes.has(w.period.slice(0,4)+'/'+w.channel+'/'+w.scenario))})
}

export function campaignCoverage(book, year, baseYear=workingYear(book)) {
  const snapshots=refreshedSchedules(book,baseYear).filter(s=>s.allocationMode==='campaign-share')
  return Object.fromEntries(months.map((month,index)=>{
    const period=year+'-'+String(index+1).padStart(2,'0')
    const days=new Date(Date.UTC(year,index+1,0)).getUTCDate()
    const groups=[]
    for(const channel of channels) for(const scenario of ['base','extra']) {
      const stages=snapshots.flatMap(s=>s.stages.filter(w=>w.period===period&&w.channel===channel&&w.scenario===scenario))
      const counts=Array(days).fill(0)
      for(const w of stages) for(let d=Number(w.start.slice(-2));d<=Number(w.end.slice(-2));d++) counts[d-1]++
      const uncovered=[]
      for(let i=0;i<days;i++) if(!counts[i]) {let j=i;while(j+1<days&&!counts[j+1])j++;uncovered.push({start:period+'-'+String(i+1).padStart(2,'0'),end:period+'-'+String(j+1).padStart(2,'0')});i=j}
      groups.push({channel,scenario,shareTotal:stages.reduce((t,s)=>t+(s.monthShare??0),0),coverageDays:counts.filter(Boolean).length,monthDays:days,uncovered,overlaps:counts.filter(n=>n>1).length})
    }
    return [month,groups]
  }))
}


// Share-mode blocks are a derived view of the published definition and current
// budget. Keep one definition while it equals the draft; freeze it on draft edit.
// Historic amount-mode blocks are authoritative snapshots and stay untouched.
export function compactActivitySnapshots(book) {
 let changed=false
 const activityPlans=(book.activityPlans||[]).map(activity=>{
   const snapshot=activity.published
   if(snapshot?.allocationMode!=='campaign-share')return activity
   const {published:ignored,...definition}=activity
   const same=snapshot.definition&&JSON.stringify(snapshot.definition)===JSON.stringify(definition)
   if(!Object.hasOwn(snapshot,'blocks')&&!same)return activity
   const {blocks:ignoredBlocks,...published}=snapshot
   if(same){delete published.definition;published.definitionRef='activity'}
   changed=true
   return {...activity,published}
 })
 return changed?{...book,activityPlans}:book
}
