import test from 'node:test'
import assert from 'node:assert/strict'
import {activityOverview} from '../src/activity-overview.js'
import {initialBook} from '../src/workbench-1125.js'
import {updateActivity} from '../src/activity-planning.js'
import {products,recipe} from './workbench-1125-fixture.mjs'
const book=()=>({...initialBook({products,recipes:[recipe],store:[]}),planningYear:2026,budgetByMonth:{Oct:{Store:{base:100,extra:30}},Nov:{Store:{base:200,extra:50}}}})
const activity=()=>({id:'promotion',name:'跨月活动',allocationMode:'campaign-share',start:'2026-10-20',end:'2026-11-11',waves:[{id:'wave',name:'波段',channel:'Store',scenario:'base',start:'2026-10-20',end:'2026-11-11',target:null,monthShares:{'2026-10':20,'2026-11':80},allocations:[{id:'one',kind:'bundle',ref:recipe.id,mode:'mob',value:25},{id:'two',kind:'source',ref:'',mode:'mob',value:75,sourceName:'人工主推',sourceRsp:100,provenance:{sheet:'BB',cell:'A15'}}]}]})
test('read-only activity overview uses each month target and human shares without day averaging',()=>{
 const b=book(),a=activity(),before=JSON.stringify({b,a}),view=activityOverview(b,a,{view:'draft'}),[oct,nov]=view.waves[0].periods
 assert.equal(oct.monthTgt,100);assert.equal(oct.activityShare,20);assert.equal(oct.activityTarget,20)
 assert.equal(oct.items[0].mob,25);assert.equal(oct.items[0].monthlyMob,5);assert.equal(oct.items[0].amount,5);assert.equal(oct.items[0].units,250)
 assert.equal(nov.activityTarget,160);assert.equal(nov.items[0].monthlyMob,20);assert.equal(nov.items[0].amount,40)
 assert.equal(oct.start,'2026-10-20');assert.equal(oct.end,'2026-10-31');assert.equal(nov.start,'2026-11-01');assert.equal(nov.end,'2026-11-11')
 assert.equal(JSON.stringify({b,a}),before)
})
test('published definition stays separate from edited draft, and unpublished never pretends to be published',()=>{
 let b=book(),a=activity();assert.equal(activityOverview(b,a).unpublished,true)
 b=updateActivity(b,a,'publish');a=structuredClone(b.activityPlans[0]);a.waves[0].monthShares['2026-10']=40;b=updateActivity(b,a,'draft')
 const published=activityOverview(b,b.activityPlans[0]),draft=activityOverview(b,b.activityPlans[0],{view:'draft'})
 assert.equal(published.isPublished,true);assert.equal(published.isDraftDifferent,true);assert.equal(published.waves[0].periods[0].activityTarget,20)
 assert.equal(draft.isPublished,false);assert.equal(draft.waves[0].periods[0].activityTarget,40)
})
test('ACT never becomes an activity forecast, Extra empty stays unknown, and explicit zero stays zero',()=>{
 const b=book(),a=activity();b.periodTypesByYear={2026:{Oct:'act',Nov:'est'}};b.actualByYear={2026:{Oct:{Store:{base:-3}}}}
 const actual=activityOverview(b,a,{view:'draft'}).waves[0].periods[0]
 assert.equal(actual.periodType,'act');assert.equal(actual.actualAmount,-3);assert.equal(actual.activityTarget,null)
 assert.ok(actual.items.every(i=>i.amount===null&&i.units===null&&i.monthlyMob===null))
 a.waves[0].scenario='extra';a.waves[0].monthShares['2026-11']=null;a.waves[0].allocations[0].value=null
 let extra=activityOverview(b,a,{view:'draft'}).waves[0].periods[1]
 assert.equal(extra.activityShare,null);assert.equal(extra.activityTarget,null);assert.equal(extra.items[0].mob,null);assert.equal(extra.items[0].amount,null)
 a.waves[0].monthShares['2026-11']=0;a.waves[0].allocations[0].value=0
 extra=activityOverview(b,a,{view:'draft'}).waves[0].periods[1]
 assert.equal(extra.activityTarget,0);assert.equal(extra.items[0].amount,0)
})
test('same-name source rows keep independent identities, source price and true channel MOB despite recipe binding',()=>{
 const b=book(),a=activity();a.waves[0].allocations=[{id:'source-A',kind:'source',ref:recipe.id,mode:'mob',value:40,sourceName:'人给同名主推',sourceRsp:100,sourceChannel:'主号',sourceMobPercent:90,provenance:{cell:'F15'}},{id:'source-B',kind:'source',ref:'',mode:'mob',value:60,sourceName:'人给同名主推',sourceRsp:200,sourceChannel:'商品卡',sourceMobPercent:80,provenance:{cell:'U15'}}]
 const items=activityOverview(b,a,{view:'draft'}).waves[0].periods[0].items
 assert.equal(items.length,2);assert.notEqual(items[0].id,items[1].id);assert.notEqual(items[0].sourceProductId,items[1].sourceProductId)
 assert.equal(items[0].sourceName,'人给同名主推');assert.equal(items[0].sourceRsp,100);assert.equal(items[0].mob,40);assert.equal(items[0].monthlyMob,8);assert.equal(items[0].sourceMobPercent,90)
 assert.equal(items[1].sourceRsp,200);assert.equal(items[1].monthlyMob,12);assert.equal(items[0].stockPending,true);assert.equal(items[1].stockPending,true)
 assert.equal(items[0].units,80);assert.equal(items[1].units,60)
})
