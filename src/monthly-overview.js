import { procurementRows } from './forecast-stock.js'

const channels=['Store','Makeup','KOL']
export function overviewTarget(budgets,channel,scenario) {
  const entry=budgets?.[channel]
  if(scenario!=='ttl')return Number.isFinite(entry?.[scenario])?entry[scenario]:null
  return Number.isFinite(entry?.base)&&Number.isFinite(entry?.extra)?entry.base+entry.extra:Number.isFinite(entry?.total)?entry.total:null
}
export function overviewResult(budgets,allBlocks,channel,scenario) {
  const selectedChannels=channel==='TTL'?channels:[channel]
  const selectedFields=scenario==='ttl'?['base','extra']:[scenario]
  const blocks=allBlocks.filter(b=>(b.activityId||b.kolSessionId)&&selectedChannels.includes(b.channel)&&selectedFields.includes(b.scenario))
  const known=blocks.filter(b=>Number.isFinite(b.nso))
  const amount=known.length?known.reduce((sum,b)=>sum+b.nso/1000,0):overviewTarget(budgets,channel,scenario)===0?0:null
  const partial=amount!=null&&selectedChannels.some(ch=>selectedFields.some(sf=>
    !known.some(b=>b.channel===ch&&b.scenario===sf)&&overviewTarget(budgets,ch,sf)!==0))
  return {blocks,amount,partial}
}
export function overviewCell(budgets,blocks,channel,scenario,metric,calculationUnknown=false) {
  const tgt=overviewTarget(budgets,channel,scenario)
  if(metric==='tgt')return {value:tgt,partial:false}
  const result=overviewResult(budgets,blocks,channel,scenario)
  if(metric==='amount')return {value:result.amount,partial:result.partial}
  if(metric==='mob')return {value:tgt>0&&result.amount!=null?result.amount/tgt*100:null,partial:result.partial}
  if(metric==='gap')return {value:Number.isFinite(tgt)&&!calculationUnknown?tgt-(result.amount??0):null,partial:result.partial}
  const rows=procurementRows(result.blocks,{},'')
  return {value:rows.length?rows.reduce((sum,row)=>sum+row.demand,0):null,partial:result.partial||result.blocks.some(block=>block.stockPending),stockPending:result.blocks.some(block=>block.stockPending)}
}

// Imported ACT belongs to a separate signed actual ledger; it is never a forecast input.
export function overviewActual(actuals,channel,scenario) {
  const entry=actuals?.[channel]
  if(scenario!=='ttl')return Number.isFinite(entry?.[scenario])?entry[scenario]:null
  if(Number.isFinite(entry?.total))return entry.total
  return Number.isFinite(entry?.base)&&Number.isFinite(entry?.extra)?entry.base+entry.extra:null
}
export function overviewPeriodCell(budgets,blocks,channel,scenario,metric,calculationUnknown=false,context={}) {
  const periodType=String(context.periodType??'').trim().toLowerCase()
  if(metric==='forecast'&&periodType!=='est')return {value:null,partial:false,actual:false,readOnly:true,notApplicable:true,excludedFromForecast:true}
  const effectiveMetric=metric==='forecast'?'tgt':metric
  if(metric==='actual')return {value:overviewActual(context.actuals,channel,scenario),partial:false,actual:true,readOnly:true}
  if(periodType==='act')return {
    value:metric==='tgt'?overviewActual(context.actuals,channel,scenario):null,
    partial:false,actual:true,readOnly:true,notApplicable:metric!=='tgt',
  }
  const effective={...budgets}
  const splitPending=[]
  for(const c of ['TTL',...channels]) {
    const entry=budgets?.[c],reported=context.reported?.[c]
    const source=reported&&Object.fromEntries(['base','extra','total'].map(field=>[field,typeof reported[field]==='object'?reported[field]?.amount:reported[field]]))
    const complete=Number.isFinite(entry?.base)&&Number.isFinite(entry?.extra)
    const changed=['base','extra'].some(field=>Number.isFinite(entry?.[field])&&entry[field]!==source?.[field])
    if(!complete&&!changed&&Number.isFinite(source?.total)) {
      effective[c]={...entry,total:source.total}
      splitPending.push(c)
    }
  }
  return {...overviewCell(effective,blocks,channel,scenario,effectiveMetric,calculationUnknown),actual:false,
    splitPending:scenario==='ttl'&&splitPending.includes(channel),readOnly:effectiveMetric!=='tgt'||scenario==='ttl'}
}

const actualChannels=['TTL','Store','Makeup','KOL']
const actualFields=['base','extra','total']
const isRecord=value=>value!=null&&typeof value==='object'&&!Array.isArray(value)
function actualInput(value,label) {
  if(value==null||typeof value==='string'&&value.trim()==='')return null
  if(typeof value!=='number'&&typeof value!=='string')throw Error(label+' 须为有限金额或留空')
  const number=Number(value)
  if(!Number.isFinite(number))throw Error(label+' 须为有限金额或留空')
  return number
}
// The actual ledger is independent of targets, activity splits, SKU usage and
// imported source records. TTL is an explicit human entry, never a channel sum.
export function saveActualMonth(book,{year,month,values,markAsAct=false},at=new Date().toISOString()) {
  if(!Number.isInteger(Number(year))||!/^\d{4}$/.test(String(year)))throw Error('请核对实际年月')
  const months=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec']
  if(!months.includes(month)||!isRecord(values)||typeof markAsAct!=='boolean'||!Number.isFinite(Date.parse(at)))throw Error('请核对实际月份、金额和保存时间')
  const previous=book.actualByYear?.[year]?.[month]||{},nextMonth={...previous},changes=[]
  for(const [channel,patch] of Object.entries(values)) {
    if(!actualChannels.includes(channel)||!isRecord(patch)||Object.keys(patch).some(key=>!actualFields.includes(key)))throw Error('实际金额渠道或字段无效')
    const old=previous[channel]||{},entry={...old},provided=actualFields.filter(field=>Object.hasOwn(patch,field)&&patch[field]!==undefined)
    if(!provided.length)continue
    for(const field of provided)entry[field]=actualInput(patch[field],channel+' '+field)
    const splitChanged=provided.some(field=>field!=='total')
    let derivedTotal=false
    if(Number.isFinite(entry.base)&&Number.isFinite(entry.extra)) {
      const calculated=entry.base+entry.extra
      if(!Number.isFinite(calculated))throw Error(channel+' 实际合计超出金额范围')
      if(!splitChanged&&provided.includes('total')&&Number.isFinite(entry.total)&&Math.abs(entry.total-calculated)>1e-8*Math.max(1,Math.abs(calculated)))throw Error(channel+' 已填Base与Extra，合计自动计算；请修改分项或留空分项后单独录入合计')
      entry.total=calculated;derivedTotal=true
    }else if(splitChanged&&!provided.includes('total')){entry.total=null;derivedTotal=true}
    for(const field of actualFields)if(!Object.is(old[field],entry[field])&&!(old[field]===undefined&&entry[field]===undefined))changes.push({channel,field,before:old[field]??null,after:entry[field]??null,hadBefore:Object.hasOwn(old,field),derived:field==='total'&&derivedTotal})
    nextMonth[channel]=entry
  }
  const previousPeriodType=book.periodTypesByYear?.[year]?.[month]??null
  const periodType=markAsAct?'act':previousPeriodType
  if(!changes.length&&periodType===previousPeriodType)return book
  const next={...book,actualByYear:{...book.actualByYear,[year]:{...book.actualByYear?.[year],[month]:nextMonth}},actualEntryHistory:[...(book.actualEntryHistory||[]),{id:crypto.randomUUID(),source:'web',at,year:Number(year),month,changes,previousPeriodType,periodType,markedAsAct:markAsAct}]}
  if(markAsAct)next.periodTypesByYear={...book.periodTypesByYear,[year]:{...book.periodTypesByYear?.[year],[month]:'act'}}
  return next
}
