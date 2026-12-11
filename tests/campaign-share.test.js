import test from 'node:test'
import assert from 'node:assert/strict'
import {initialBook,planCalendar,readBackup} from '../src/workbench-1125.js'
import {inspectActivity,updateActivity,campaignCoverage} from '../src/activity-planning.js'
import {products,recipe} from './workbench-1125-fixture.mjs'
import {newKolSession,newKolAllocation,writeSession} from '../src/kol-workspace.js'
const make=()=>({...initialBook({products,recipes:[recipe],store:[]}),planningYear:2026,budgetByMonth:{Oct:{Store:{base:100,extra:0},Makeup:{base:50,extra:0},KOL:{base:20,extra:0}},Nov:{Store:{base:200,extra:0},Makeup:{base:100,extra:0},KOL:{base:40,extra:0}}}})
const activity=(id='sale',start='2026-10-20',end='2026-11-11',share={'2026-10':20,'2026-11':80},channel='Store')=>({id,name:id,allocationMode:'campaign-share',start,end,waves:[{id:id+'-w',name:id,start,end,channel,scenario:'base',target:null,monthShares:share,allocations:[{id:id+'-a',kind:'bundle',ref:recipe.id,mode:'mob',value:100}]}]})
test('cross-month activity uses human monthly share, recomputes budget, preserves archive backup',()=>{
  let b=make(),a=activity();assert.deepEqual(inspectActivity(b,a).errors,[])
  b=updateActivity(b,a,'publish');let p=planCalendar(b)
  assert.equal(p.blocks.Oct[0].nso,20000);assert.equal(p.blocks.Nov[0].nso,160000)
  assert.equal(p.groups.Oct[0].shareTotal,20);assert.equal(p.groups.Oct[0].coverageDays,12)
  assert.equal(p.blocks.Jan.length,0)
  b={...b,budgetByMonth:{...b.budgetByMonth,Oct:{...b.budgetByMonth.Oct,Store:{base:150,extra:0}}}}
  assert.equal(planCalendar(b).blocks.Oct[0].nso,30000)
  assert.ok(readBackup(JSON.stringify(b)))
})
test('partial calendar is savable, complete month conserves amount, overlap and >100 reject per scope',()=>{
  let b=updateActivity(make(),activity('first','2026-10-01','2026-10-19',{'2026-10':30}),'publish')
  b=updateActivity(b,activity('second','2026-10-20','2026-10-31',{'2026-10':70}),'publish')
  assert.equal(planCalendar(b).blocks.Oct.reduce((t,b)=>t+b.nso,0),100000)
  const coverage=campaignCoverage(b,2026).Oct.find(g=>g.channel==='Store'&&g.scenario==='base')
  assert.equal(coverage.shareTotal,100);assert.equal(coverage.coverageDays,31)
  assert.throws(()=>updateActivity(b,activity('overlap','2026-10-15','2026-10-21',{'2026-10':1}),'publish'),/重叠|超过/)
  b=updateActivity(b,activity('makeup','2026-10-01','2026-10-31',{'2026-10':100},'Makeup'),'publish')
  assert.equal(planCalendar(b).blocks.Oct.filter(b=>b.channel==='Makeup').reduce((t,b)=>t+b.nso,0),50000)
  const bad=activity();bad.waves[0].allocations[0].value=80
  assert.match(inspectActivity(b,bad).errors.join(' '),/100%/)
})
test('KOL session consumes only its matching campaign and keeps independent stock target',()=>{
  let b=make()
  b=updateActivity(b,activity('kol-first','2026-10-01','2026-10-19',{'2026-10':50},'KOL'),'publish')
  b=updateActivity(b,activity('kol-second','2026-10-20','2026-10-31',{'2026-10':50},'KOL'),'publish')
  const s=newKolSession('2026-10-05');s.creator='测试';s.salesTarget=4;s.stockTarget=6;s.status='已确认'
  const a=newKolAllocation();a.ref=recipe.id;a.value=100;s.allocations=[a]
  b=writeSession(b,s,'publish',2026)
  const blocks=planCalendar(b).blocks.Oct
  assert.equal(blocks.filter(b=>b.activityId==='kol-first').reduce((t,b)=>t+b.nso,0),6000)
  assert.equal(blocks.filter(b=>b.activityId==='kol-second').reduce((t,b)=>t+b.nso,0),10000)
  assert.equal(blocks.reduce((t,b)=>t+b.nso,0),20000)
  assert.equal(blocks.find(b=>b.kolSessionId).n,300)
})

test('missing published budget stays unknown; wrong channel and out-of-range month reject',()=>{
 let b=updateActivity(make(),activity(),'publish')
 b.budgetByMonth.Oct.Store={extra:0}
 const p=planCalendar(b),g=p.groups.Oct.find(g=>g.channel==='Store')
 assert.equal(g.budget,null);assert.equal(g.reserved,null);assert.equal(g.salesAmount,null);assert.match(p.errors.join(' '),/月目标|月预算/)
 const a=activity();a.waves[0].monthShares['2026-12']=20
 assert.match(inspectActivity(make(),a).errors.join(' '),/以外/)
 b=make();b.recipes=[{...recipe,channel:'Makeup'}]
 assert.match(inspectActivity(b,activity()).errors.join(' '),/渠道/)
})

test('share Excel supports human channel names and deduplicates identical cross-month recipe rows', async()=>{
 const {prepareSpreadsheetImport,importSchemas}=await import('../src/spreadsheet-import.js')
 const values={'活动ID':'excel-share','活动名称':'双11','活动开始':'2026-10-20','活动结束':'2026-11-11','波段ID':'wave','波段名称':'全周期','波段开始':'2026-10-20','波段结束':'2026-11-11','渠道':'护肤直播（主号＋商品卡）','场景':'Base','波段目标（千元）':'','机制ID':recipe.id,'商品P码':'','分配方式':'MOB','分配值':100,'分配逻辑':'活动占比','年月':'2026-10','活动占月目标（%）':20}
 const headers=importSchemas.activities.headers
 const tables=[{name:'活动波段',rows:[{number:1,values:headers},...[values,{...values,'年月':'2026-11','活动占月目标（%）':80}].map((r,i)=>({number:i+2,values:headers.map(h=>r[h])}))]}]
 const result=prepareSpreadsheetImport(make(),tables,{year:2026})
 assert.deepEqual(result.errors,[])
 const next=result.book??result.next
 assert.ok(next,JSON.stringify(Object.keys(result)))
 assert.equal(next.activityPlans[0].waves[0].allocations.length,1)
 assert.deepEqual(inspectActivity(next,next.activityPlans[0]).errors,[])
})

test('source product sales conserve independently from partial SKU and bind only equal-price mechanisms',()=>{
 let b=make(),a=activity('source-sales','2026-10-01','2026-10-31',{'2026-10':100})
 a.waves[0].allocations=[{id:'p1',kind:'source',ref:'',mode:'mob',value:40,sourceName:'人工主推甲',sourceRsp:100,provenance:{sheet:'BB',cell:'F15'}},{id:'p2',kind:'source',ref:recipe.id,mode:'mob',value:60,sourceName:'人工主推乙',sourceRsp:recipe.rsp,provenance:{sheet:'BB',cell:'F16'}}]
 assert.deepEqual(inspectActivity(b,a).errors,[])
 b=updateActivity(b,a,'publish')
 const p=planCalendar(b)
 assert.equal(p.blocks.Oct.reduce((t,b)=>t+b.nso,0),100000)
 const first=p.blocks.Oct.find(b=>b.sourceName==='人工主推甲')
 assert.equal(first.n,400);assert.equal(first.stockPending,true);assert.equal(first.lines.length,0)
 assert.ok(p.blocks.Oct.find(b=>b.sourceName==='人工主推乙').lines.length>0)
 assert.notEqual(p.blocks.Oct[0].sourceProductId,p.blocks.Oct[1].sourceProductId)
 assert.ok(readBackup(JSON.stringify(b)))
 a.waves[0].allocations[1].sourceRsp=99
 assert.equal(inspectActivity(b,a).blocks.filter(b=>b.stockPending).length,2)
 const invalid=structuredClone(a);delete invalid.waves[0].allocations[0].provenance
 assert.ok(inspectActivity(b,invalid).errors.length>0)
})

test('only explicit ACT periods stop forecast calculation; signed actual and historic plans stay intact',()=>{
 let b=updateActivity(make(),activity(),'publish')
 b.actualByYear={2026:{Oct:{Store:{base:-5}}}};b.periodTypesByYear={2026:{Oct:'act',Nov:'est'}}
 const plans=JSON.stringify(b.plans),p=planCalendar(b)
 assert.equal(p.blocks.Oct.length,0);assert.ok(p.blocks.Nov.length>0)
 assert.equal(b.actualByYear[2026].Oct.Store.base,-5);assert.equal(JSON.stringify(b.plans),plans)
})

test('compact share snapshots keep one definition, freeze draft edits, and preserve published outputs through backup reload',async()=>{
 const {compactActivitySnapshots}=await import('../src/activity-planning.js')
 let b=updateActivity(make(),activity(),'publish')
 assert.equal(b.activityPlans[0].published.definitionRef,'activity')
 assert.equal(b.activityPlans[0].published.blocks,undefined)
 const before=planCalendar(b),serialized=JSON.stringify(b)
 b=readBackup(serialized)
 assert.deepEqual(planCalendar(b),before)
 const draft=structuredClone(b.activityPlans[0]);draft.waves[0].monthShares['2026-10']=40
 const pending=updateActivity(b,draft,'draft')
 assert.equal(pending.activityPlans[0].published.definition.waves[0].monthShares['2026-10'],20)
 assert.equal(pending.activityPlans[0].waves[0].monthShares['2026-10'],40)
 assert.deepEqual(planCalendar(pending),before)
 assert.deepEqual(planCalendar(readBackup(JSON.stringify(pending))),before)
 const published=updateActivity(pending,draft,'publish')
 assert.equal(planCalendar(published).blocks.Oct[0].nso,40000)
 assert.equal(published.activityPlans[0].published.definitionRef,'activity')
 const legacy={...make(),activityPlans:[{id:'legacy',published:{mode:'monthly-budget',blocks:[{n:17,lines:[{qty:3}]}]}}]}
 assert.equal(compactActivitySnapshots(legacy),legacy)
})
