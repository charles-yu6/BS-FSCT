import { inspectActivity } from './activity-planning.js'
import { monthlyBudgets, workingYear } from './monthly-budget.js'
import { planPrice, recipeIssues } from './workbench-1125.js'
const finite=Number.isFinite
const value=n=>finite(n)?n:null
const definitionOf=activity=>{const {published:ignored,...definition}=activity;return definition}
function bindingState(book,allocation,channel,month,price,block) {
  if(block?.stockPending)return {stockPending:true,matchingStatus:'组成待补',matchingReasons:block.stockPendingReasons||[]}
  if(allocation.kind==='single')return {stockPending:!!block?.reasons?.length,matchingStatus:block?.reasons?.length?'单品待核':'单品销售',matchingReasons:block?.reasons||[]}
  const recipe=book.recipes.find(r=>r.id===allocation.ref)
  if(!recipe)return {stockPending:true,matchingStatus:'待绑定机制',matchingReasons:['尚未唯一绑定赠品／SKU机制']}
  if(!['通用',channel].includes(recipe.channel))return {stockPending:true,matchingStatus:'渠道待核',matchingReasons:['机制渠道不符']}
  if(allocation.kind==='source'&&(!finite(price)||Math.abs(recipe.rsp-price)>1e-8*Math.max(1,price)))return {stockPending:true,matchingStatus:'售价待核',matchingReasons:['原件主推售价与机制售价不一致']}
  const reasons=recipeIssues(recipe,book.products,month)
  return {stockPending:reasons.length>0,matchingStatus:reasons.length?'组成待补':'已绑定机制',matchingReasons:reasons,recipeName:recipe.name}
}

// A read-only view over the existing activity engine. Published figures always
// use their own definition; incomplete inputs remain unknown rather than zero.
export function activityOverview(book,activity,{baseYear=workingYear(book),view='published'}={}) {
  if(!['draft','published'].includes(view))throw Error('活动概览仅支持草稿或已发布视图')
  if(!activity)return {definition:null,name:'',waves:[],view,isPublished:false,isDraftDifferent:false,publishedAt:null}
  const draft=definitionOf(activity),snapshot=activity.published
  const publishedDefinition=snapshot?.definitionRef==='activity'?draft:snapshot?.definition||null
  const definition=view==='draft'?draft:publishedDefinition
  const common={definition,name:definition?.name||activity.name||'',view,publishedAt:snapshot?.at||null,isPublished:view==='published'&&!!publishedDefinition,hasPublishedSnapshot:!!publishedDefinition,isDraftDifferent:!!publishedDefinition&&JSON.stringify(draft)!==JSON.stringify(publishedDefinition)}
  if(!definition)return {...common,waves:[],errors:[],unpublished:true}
  const check=inspectActivity(book,definition,baseYear)
  const waves=definition.waves.map((wave,index)=>({
    id:wave.id,name:wave.name,channel:wave.channel,scenario:wave.scenario,
    periods:check.waves[index].periods.map(period=>{
      const year=Number(period.period.slice(0,4)),isActual=book.periodTypesByYear?.[year]?.[period.month]==='act'
      const monthTgt=isActual?null:value(monthlyBudgets(book,year,baseYear)?.[period.month]?.[wave.channel]?.[wave.scenario])
      const activityShare=value(wave.monthShares?.[period.period])
      const activityTarget=isActual?null:definition.allocationMode==='campaign-share'?value(period.target):finite(wave.target)&&finite(period.share)?wave.target*period.share/100:null
      const items=wave.allocations.map((allocation,itemIndex)=>{
        const source=allocation.kind==='source',recipe=book.recipes.find(r=>r.id===allocation.ref),product=allocation.kind==='single'&&book.products.find(p=>p.id===allocation.ref)
        const sourceName=source?allocation.sourceName:product?.shortName||recipe?.name||'未选择商品／机制'
        const sourceRsp=source?value(allocation.sourceRsp):value(planPrice(book,allocation))
        const mob=allocation.mode==='mob'?value(allocation.value):null
        const monthlyMob=isActual?null:finite(activityShare)&&finite(mob)?activityShare*mob/100:null
        const amount=isActual?null:allocation.mode==='mob'?finite(activityTarget)&&finite(mob)?activityTarget*mob/100:null:finite(allocation.value)&&finite(period.share)?allocation.value*period.share/100:null
        const units=amount!=null&&sourceRsp>0?amount*1000/sourceRsp:null
        const id=[definition.id,wave.id,allocation.id,period.period].join('/')
        const block=check.blocks.find(b=>b.id===id)
        const binding=bindingState(book,allocation,wave.channel,period.month,sourceRsp,block)
        return {id:allocation.id,sourceProductId:[definition.id,wave.id,allocation.id].join('/'),ref:allocation.ref,kind:allocation.kind,sourceName,sourceChannel:allocation.sourceChannel||'',sourceRsp,sourceMobPercent:value(allocation.sourceMobPercent),provenance:allocation.provenance||null,mob,monthlyMob,amount,units,...binding}
      })
      return {period:period.period,month:period.month,start:period.start,end:period.end,monthTgt,activityShare,activityTarget,periodType:isActual?'act':'est',actualAmount:value(book.actualByYear?.[year]?.[period.month]?.[wave.channel]?.[wave.scenario]),stockPendingCount:items.filter(item=>item.stockPending).length,items}
    }),
  }))
  return {...common,waves,errors:check.errors}
}
