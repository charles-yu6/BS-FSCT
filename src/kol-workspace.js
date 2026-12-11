import { calendarErrors, freshId, keyedRecipeLines, monthlyRow, planPrice } from './workbench-1125.js'
import { ceilUnits, stableUnits } from './unit-count.js'
import { validSnapshotDate } from './forecast-stock.js'
import { monthOfDay } from './kol-calendar.js'

const nonnegative = n => Number.isFinite(n) && n>=0
export const newKolAllocation = () => ({id:freshId(),ref:'',mode:'mob',value:null,componentQty:{},soldSets:null,preparedSets:null})
export const newKolSession = date => ({id:freshId(),creator:'',date,status:'洽谈中',scenario:'base',salesTarget:null,
  stockTarget:null,actualSales:null,allocations:[newKolAllocation()]})

// Stock is shipped per session. Round each physical SKU and purpose once
// across the session's mechanisms, then retain integer detail on each line.
function roundShipment(blocks) {
  const groups = new Map()
  for (const block of blocks) for (const line of block.lines) {
    const key = JSON.stringify([line.product.omsCode.trim().toUpperCase(),line.role])
    if (!groups.has(key)) groups.set(key,[])
    groups.get(key).push(line)
  }
  for (const lines of groups.values()) {
    const total = ceilUnits(lines.reduce((sum,line)=>sum+line.demand,0))
    const portions = lines.map(line=>{
      const raw = stableUnits(line.demand)
      const whole = Math.floor(raw)
      return {line,whole,fraction:raw-whole}
    })
    const extra = total-portions.reduce((sum,p)=>sum+p.whole,0)
    portions.sort((a,b)=>b.fraction-a.fraction)
    portions.forEach((p,index)=>{p.line.demand = p.whole+(index<extra ? 1 : 0)})
  }
}

export function inspectSession(book,session) {
  const errors=[], blocks=[], rows=[]
  const warn = text => {if (!errors.includes(text)) errors.push(text)}
  const {date,salesTarget,stockTarget} = session
  const month = monthOfDay(date)
  if (!validSnapshotDate(date)) warn('请选择有效场次日期')
  if (!session.creator.trim()) warn('请填写达人名称')
  if (session.status==='已取消') warn('已取消的场次请撤回发布')
  if (!nonnegative(salesTarget) || !nonnegative(stockTarget)) warn('请分别填写合作销售目标和备货货值')
  if (!session.allocations.length) warn('请添加本场机制')
  let totalShare=0
  for (const a of session.allocations) {
    const recipe=book.recipes.find(r=>r.id===a.ref)
    if (!recipe || !['KOL','通用'].includes(recipe.channel)) warn('请选择适用于 KOL 的机制')
    const share=!nonnegative(a.value) ? null : a.mode==='mob' ? a.value/100 :
      salesTarget>0 ? a.value/salesTarget : null
    if (share==null || share>1+1e-10) warn('请核对机制金额或比例；合作目标为零时请按比例分配')
    if (share!=null) totalShare+=share
    const salesAmount=share!=null && nonnegative(salesTarget) ? share*salesTarget : null
    const stockAmount=share!=null && nonnegative(stockTarget) ? share*stockTarget : null
    const price=recipe && planPrice(book,{kind:'bundle',ref:recipe.id})
    const salesSets=salesAmount!=null && price>0 ? salesAmount*1000/price : null
    const sets=stockAmount!=null && price>0 ? ceilUnits(stockAmount*1000/price) : null
    if (recipe && !(price>0)) warn('机制缺少有效的套组售价')
    if (a.soldSets!=null && a.preparedSets!=null && a.soldSets>a.preparedSets) warn('实际售出套数超过实备套数，请核实补货和盘点')
    if (recipe && validSnapshotDate(date) && sets!=null && salesSets!=null) {
      const pricedRecipe={...recipe,lines:keyedRecipeLines(recipe).map(({line,key})=>({...line,kolLineKey:key}))}
      const source={...book,recipes:book.recipes.map(r=>r.id===recipe.id?pricedRecipe:r)}
      const block=monthlyRow(source,'KOL',{id:session.id+'/'+a.id,ref:a.ref,kind:'bundle',name:recipe.name,
        qty:{[month]:sets},scenario:session.scenario,componentQty:{[month]:a.componentQty}},month,{negotiatedPrice:true})
      for (const reason of block.reasons) warn(recipe.name+' · '+reason)
      if (!block.reasons.length) {
        const fgValue=block.lines.filter(l=>l.role==='FG').reduce((sum,l)=>sum+l.qty*l.ratio*l.price,0)
        if (!(fgValue>0)) warn(recipe.name+' · 正装价值待核，无法分配合作销售额')
        else blocks.push({...block,kolSessionId:session.id,kolAllocationId:a.id,creator:session.creator.trim(),
          period:date.slice(0,7),periodStart:date,periodEnd:date,nso:salesAmount*1000,stockValue:stockAmount*1000,salesSets,
          lines:block.lines.map(l=>({...l,salesDemand:l.qty*l.ratio*salesSets,
            ...(l.role==='FG' && {salesRevenue:salesAmount*1000*l.qty*l.ratio*l.price/fgValue})}))})
      }
    }
    rows.push({id:a.id,recipe,salesAmount,stockAmount,sets,salesSets})
  }
  if (Math.abs(totalShare-1)>1e-8) warn('请将本场机制分配合计填至 100% 再发布')
  roundShipment(blocks)
  return {rows,blocks,errors,totalShare}
}

export function writeSession(book,session,action,baseYear,at=new Date().toISOString()) {
  const existing=book.kolSessions||[], previous=existing.find(s=>s.id===session.id)
  const {published:ignored,...definition}=session
  let published=previous?.published
  const validNumber=n=>n==null || nonnegative(n)
  const validUnits=n=>n==null || nonnegative(n) && Number.isSafeInteger(n)
  if (![definition.actualSales,definition.salesTarget,definition.stockTarget].every(validNumber) ||
    definition.allocations.some(a=>!validNumber(a.value) || !validUnits(a.soldSets) || !validUnits(a.preparedSets) ||
      Object.values(a.componentQty).some(n=>!validUnits(n)))) throw Error('金额须为非负数，件数与套数须为非负整数')
  if (definition.allocations.some(a=>a.preparedSets!=null && a.soldSets!=null && a.soldSets>a.preparedSets))
    throw Error('实际售出套数超过实备套数，请核实补货和盘点')
  if (action==='publish') {
    const result=inspectSession(book,session)
    if (result.errors.length) throw Error(result.errors.join('；'))
    published={sessionId:session.id,at,date:session.date,creator:session.creator.trim(),scenario:session.scenario,
      salesTarget:session.salesTarget,stockTarget:session.stockTarget,blocks:result.blocks}
  } else if (action==='withdraw') published=null
  const entry={...definition,...(published && {published})}
  const next={...book,kolSessions:previous ? existing.map(s=>s.id===entry.id?entry:s) : [...existing,entry]}
  if (action==='publish' || action==='withdraw') {
    const errors=calendarErrors(next,baseYear)
    if (errors.length) throw Error(errors.join('；'))
  }
  return next
}

// Each P code belongs to a single dated KOL pool. A creator filter narrows the demand
// column only; it can never turn a shared balance into separate per-creator allocations.
export function kolInventory(book,from,to,creator,date) {
  const stock=book.kolStockByDate?.[date] || {}
  const bySku=new Map()
  function get(sku,name) {
    if (!bySku.has(sku)) bySku.set(sku,{sku,name:name||sku,demand:null,creatorDemand:null,remainingDemand:0,priorReserved:0})
    return bySku.get(sku)
  }
  for (const entry of book.kolSessions || []) {
    const session=entry.published
    if (!session || session.date>to || session.date<from && session.date<date) continue
    const inRange=session.date>=from
    const alreadyAired=session.date===date && entry.status==='已播' && entry.date===session.date && entry.creator.trim()===session.creator
    const reserve=session.date>=date && !alreadyAired
    for (const block of session.blocks) for (const line of block.lines) {
      const r=get(line.product.omsCode,line.product.shortName)
      if (inRange) {
        r.demand=(r.demand??0)+line.demand
        if (!creator || creator===session.creator) r.creatorDemand=(r.creatorDemand??0)+line.demand
        if (reserve) r.remainingDemand+=line.demand
      } else if (reserve) r.priorReserved+=line.demand
    }
  }
  for (const sku of Object.keys(stock)) get(sku,book.products.find(p=>p.omsCode===sku)?.shortName)
  return [...bySku.values()].map(r=>{
    const {allocated,used}=stock[r.sku]||{}
    const balance=allocated!=null && used!=null ? allocated-used : null
    const openDemand=ceilUnits(r.remainingDemand+r.priorReserved)
    const applicable=validSnapshotDate(date) && date<=to && (r.demand!=null || r.priorReserved>0)
    return {...r,demand:ceilUnits(r.demand),creatorDemand:ceilUnits(r.creatorDemand),allocated,used,balance,
      openDemand:applicable?openDemand:null,remainingDemand:applicable?ceilUnits(r.remainingDemand):null,
      priorReserved:applicable?ceilUnits(r.priorReserved):null,
      gap:applicable && balance!=null ? Math.max(0,openDemand-balance) : null}
  }).sort((a,b)=>a.sku.localeCompare(b.sku))
}
