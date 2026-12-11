import test from 'node:test'
import assert from 'node:assert/strict'
import {initialBook,planCalendar} from '../src/workbench-1125.js'
import {updateActivity} from '../src/activity-planning.js'
import {newKolSession,newKolAllocation,writeSession} from '../src/kol-workspace.js'
import {overviewCell,overviewResult} from '../src/monthly-overview.js'
import {products,recipe} from './workbench-1125-fixture.mjs'
const make=()=>({...initialBook({products,recipes:[recipe],store:[]}),planningYear:2026,budgetByMonth:{Oct:{TTL:{base:100,extra:0},Store:{base:100,extra:0},Makeup:{base:0,extra:0},KOL:{base:0,extra:0}},Nov:{Store:{base:200,extra:0}}}})
const activity=()=>({id:'cross',name:'cross',allocationMode:'campaign-share',start:'2026-10-20',end:'2026-11-11',waves:[{id:'wave',name:'wave',start:'2026-10-20',end:'2026-11-11',channel:'Store',scenario:'base',monthShares:{'2026-10':20,'2026-11':80},allocations:[{id:'a',kind:'bundle',ref:recipe.id,mode:'mob',value:100}]}]})
test('monthly overview keeps human targets while cross-month mechanisms roll up to monthly MOB',()=>{
  const b=updateActivity(make(),activity(),'publish'),p=planCalendar(b)
  assert.equal(overviewCell(b.budgetByMonth.Oct,p.blocks.Oct,'Store','base','tgt').value,100)
  assert.equal(overviewCell(b.budgetByMonth.Oct,p.blocks.Oct,'Store','base','amount').value,20)
  assert.equal(overviewCell(b.budgetByMonth.Oct,p.blocks.Oct,'Store','base','mob').value,20)
  assert.equal(overviewCell(b.budgetByMonth.Nov,p.blocks.Nov,'Store','base','amount').value,160)
  assert.equal(overviewCell(b.budgetByMonth.Nov,p.blocks.Nov,'Store','base','gap').value,40)
  assert.equal(b.budgetByMonth.Nov.Store.base,200)
})
test('KOL sales amount stays independent of larger stock target in monthly overview',()=>{
  let b=make();b.budgetByMonth.Oct.KOL={base:20,extra:0}
  const s=newKolSession('2026-10-05');s.creator='测试';s.salesTarget=4;s.stockTarget=6;s.status='已确认'
  const a=newKolAllocation();a.ref=recipe.id;a.value=100;s.allocations=[a]
  b=writeSession(b,s,'publish',2026);const blocks=planCalendar(b).blocks.Oct
  assert.equal(overviewCell(b.budgetByMonth.Oct,blocks,'KOL','base','amount').value,4)
  assert.equal(overviewCell(b.budgetByMonth.Oct,blocks,'KOL','base','mob').value,20)
  assert.equal(blocks.find(b=>b.kolSessionId).stockValue,6000)
})
test('no published split is unallocated, missing target unknown, and partial totals explicit',()=>{
  const budgets=make().budgetByMonth.Oct
  assert.equal(overviewCell(budgets,[],'Store','base','amount').value,null)
  assert.equal(overviewCell(budgets,[],'Store','base','gap').value,100)
  assert.equal(overviewCell(budgets,[],'Store','base','gap',true).value,null)
  assert.equal(overviewCell({},[],'Store','base','gap').value,null)
  assert.equal(overviewCell(budgets,[],'Makeup','base','amount').value,0)
  const partial=overviewResult({Store:{base:100}},[{activityId:'a',channel:'Store',scenario:'base',nso:20000,lines:[]}],'TTL','base')
  assert.equal(partial.amount,20);assert.equal(partial.partial,true)
})

test('signed ACT is read-only and cannot be replaced by a forecast split',async()=>{
  const {overviewPeriodCell}=await import('../src/monthly-overview.js')
  const budgets={KOL:{base:200,extra:0}},actuals={KOL:{base:-678.28,total:-678.28}}
  const before=JSON.stringify(budgets)
  const context={periodType:'act',actuals}
  assert.equal(overviewPeriodCell(budgets,[],'KOL','base','tgt',false,context).value,-678.28)
  assert.equal(overviewPeriodCell(budgets,[],'KOL','ttl','tgt',false,context).value,-678.28)
  for(const metric of ['amount','mob','gap','sku']) {
    const cell=overviewPeriodCell(budgets,[],'KOL','base',metric,false,context)
    assert.equal(cell.value,null);assert.equal(cell.notApplicable,true);assert.equal(cell.readOnly,true)
  }
  assert.equal(JSON.stringify(budgets),before)
})
test('explicit reported TTL survives missing Extra without inventing zero and stops overriding edited Base',async()=>{
  const {overviewPeriodCell}=await import('../src/monthly-overview.js')
  const budgets={KOL:{base:1535.389}},context={periodType:'est',reported:{KOL:{base:{amount:1535.389,source:{cell:'N85'}},total:{amount:1535.389,source:{cell:'N97'}}}}}
  const cell=overviewPeriodCell(budgets,[],'KOL','ttl','tgt',false,context)
  assert.equal(cell.value,1535.389);assert.equal(cell.splitPending,true)
  assert.equal(budgets.KOL.extra,undefined)
  assert.equal(overviewPeriodCell({KOL:{base:1600}},[],'KOL','ttl','tgt',false,context).value,null)
})
test('source product sales remain visible while SKU composition is explicitly pending',()=>{
  const budgets={Store:{base:100,extra:0}},blocks=[{activityId:'a',channel:'Store',scenario:'base',nso:20000,stockPending:true,lines:[]}]
  assert.equal(overviewCell(budgets,blocks,'Store','base','amount').value,20)
  const sku=overviewCell(budgets,blocks,'Store','base','sku')
  assert.equal(sku.value,null);assert.equal(sku.stockPending,true);assert.equal(sku.partial,true)
})

test('web actual edits preserve signed zero and unknown values, recompute totals, and keep TTL independently entered',async()=>{
 const {saveActualMonth,overviewPeriodCell}=await import('../src/monthly-overview.js')
 const b=make();b.periodTypesByYear={2026:{Oct:'est'}};b.actualByYear={2026:{Oct:{Store:{base:5,extra:2,total:70},TTL:{total:99}}}}
 b.reportedByYear={2026:{Oct:{Store:{total:{amount:70}}}}};b.stockByMonth={Oct:{P1:4}}
 const next=saveActualMonth(b,{year:2026,month:'Oct',values:{Store:{base:-1,extra:0,total:70},KOL:{total:0},Makeup:{base:''}}},'2026-12-10T01:00:00Z')
 assert.deepEqual(next.actualByYear[2026].Oct.Store,{base:-1,extra:0,total:-1})
 assert.equal(next.actualByYear[2026].Oct.KOL.total,0);assert.equal(next.actualByYear[2026].Oct.Makeup.base,null)
 assert.equal(next.actualByYear[2026].Oct.TTL.total,99)
 for(const key of ['budgetByMonth','budgetByYear','activityPlans','planRun','stockByMonth','reportedByYear'])assert.equal(next[key],b[key])
 assert.equal(next.periodTypesByYear,b.periodTypesByYear);assert.equal(next.periodTypesByYear[2026].Oct,'est')
 assert.equal(overviewPeriodCell(b.budgetByMonth.Oct,[],'Store','base','actual',false,{periodType:'est',actuals:next.actualByYear[2026].Oct}).value,-1)
 assert.equal(overviewPeriodCell(b.budgetByMonth.Oct,[],'Store','base','tgt',false,{periodType:'est',actuals:next.actualByYear[2026].Oct}).value,100)
 assert.equal(next.actualEntryHistory[0].source,'web');assert.ok(next.actualEntryHistory[0].changes.some(c=>c.field==='total'&&c.before===70&&c.after===-1))
 assert.equal(b.actualByYear[2026].Oct.Store.base,5)
})

test('clearing a split invalidates stale actual total; total-only and unknown are explicit, invalid values rejected',async()=>{
 const {saveActualMonth}=await import('../src/monthly-overview.js')
 let b=make();b.actualByYear={2026:{Oct:{Store:{base:5,extra:2,total:70}}}}
 b=saveActualMonth(b,{year:2026,month:'Oct',values:{Store:{extra:' '}}})
 assert.deepEqual(b.actualByYear[2026].Oct.Store,{base:5,extra:null,total:null})
 b=saveActualMonth(b,{year:2026,month:'Oct',values:{Store:{base:null,extra:null,total:-3}}})
 assert.deepEqual(b.actualByYear[2026].Oct.Store,{base:null,extra:null,total:-3})
 assert.equal(saveActualMonth(b,{year:2026,month:'Oct',values:{Store:{base:undefined}}}),b)
 for(const value of [NaN,Infinity,'oops',true])assert.throws(()=>saveActualMonth(b,{year:2026,month:'Oct',values:{Store:{base:value}}}))
})

test('recording current actual never ends forecast until explicitly marked ACT; audit and status survive backup reload',async()=>{
 const {saveActualMonth}=await import('../src/monthly-overview.js')
 const {readBackup}=await import('../src/workbench-1125.js')
 const a=activity();a.waves[0].target=null
 let b=updateActivity(make(),a,'publish')
 const original=planCalendar(b).blocks.Oct
 b=saveActualMonth(b,{year:2026,month:'Oct',values:{Store:{base:-2,extra:0}}})
 assert.deepEqual(planCalendar(b).blocks.Oct,original)
 assert.equal(b.periodTypesByYear,undefined)
 b=saveActualMonth(b,{year:2026,month:'Oct',values:{},markAsAct:true},'2026-12-10T02:00:00Z')
 assert.equal(b.periodTypesByYear[2026].Oct,'act');assert.equal(planCalendar(b).blocks.Oct.length,0)
 const restored=readBackup(JSON.stringify(b))
 assert.equal(restored.actualByYear[2026].Oct.Store.base,-2);assert.equal(restored.actualEntryHistory.length,2)
 assert.equal(restored.actualEntryHistory[1].markedAsAct,true);assert.equal(planCalendar(restored).blocks.Oct.length,0)
 const bad=structuredClone(restored);bad.actualByYear[2026].Oct.Store.base='-2';assert.throws(()=>readBackup(JSON.stringify(bad)))
 const badStatus=structuredClone(restored);badStatus.periodTypesByYear[2026].Oct='automatic';assert.throws(()=>readBackup(JSON.stringify(badStatus)))
})

test('strict forecast shows only current EST budget, preserves explicit zero and unknown, and stays editable by split',async()=>{
 const {overviewPeriodCell}=await import('../src/monthly-overview.js')
 const budgets={Store:{base:125,extra:0},Makeup:{base:null}},context={periodType:' EST ',actuals:{Store:{base:900,extra:400},Makeup:{base:600}}}
 const before=JSON.stringify({budgets,context})
 const base=overviewPeriodCell(budgets,[],'Store','base','forecast',false,context)
 assert.equal(base.value,125);assert.equal(base.readOnly,false);assert.equal(base.actual,false)
 assert.equal(overviewPeriodCell(budgets,[],'Store','extra','forecast',false,context).value,0)
 assert.equal(overviewPeriodCell(budgets,[],'Makeup','base','forecast',false,context).value,null)
 const total=overviewPeriodCell(budgets,[],'Store','ttl','forecast',false,context)
 assert.equal(total.value,125);assert.equal(total.readOnly,true)
 assert.equal(JSON.stringify({budgets,context}),before)
})

test('forecast excludes ACT and unmarked periods even when actual and old budget exist',async()=>{
 const {overviewPeriodCell}=await import('../src/monthly-overview.js')
 const budgets={Store:{base:500,extra:0}},actuals={Store:{base:-12,total:-12}}
 for(const periodType of ['ACT','act',' Act ',undefined,null,'']){
   const cell=overviewPeriodCell(budgets,[],'Store','base','forecast',false,{periodType,actuals})
   assert.equal(cell.value,null);assert.equal(cell.readOnly,true);assert.equal(cell.excludedFromForecast,true);assert.equal(cell.actual,false)
 }
 assert.equal(overviewPeriodCell(budgets,[],'Store','base','actual',false,{periodType:'est',actuals}).value,-12)
 assert.equal(overviewPeriodCell(budgets,[],'Store','base','tgt',false,{periodType:'act',actuals}).value,-12)
})

test('EST forecast keeps explicit reported total with unknown split, without leaking ACT totals or overriding manual changes',async()=>{
 const {overviewPeriodCell}=await import('../src/monthly-overview.js')
 const budgets={KOL:{base:80}},reported={KOL:{base:{amount:80},total:{amount:90}}}
 const total=overviewPeriodCell(budgets,[],'KOL','ttl','forecast',false,{periodType:'est',reported})
 assert.equal(total.value,90);assert.equal(total.splitPending,true);assert.equal(budgets.KOL.extra,undefined)
 assert.equal(overviewPeriodCell(budgets,[],'KOL','extra','forecast',false,{periodType:'est',reported}).value,null)
 assert.equal(overviewPeriodCell({KOL:{base:85}},[],'KOL','ttl','forecast',false,{periodType:'est',reported}).value,null)
 assert.equal(overviewPeriodCell(budgets,[],'KOL','ttl','forecast',false,{periodType:'act',reported,actuals:{KOL:{total:100}}}).value,null)
})
