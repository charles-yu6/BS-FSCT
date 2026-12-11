import test from 'node:test'
import assert from 'node:assert/strict'
import { initialBook,readBackup } from '../src/workbench-1125.js'
import { detectNativeWorkbook,parseV6Targets,parseV3Offers,prepareNativeWorkbookImport,applyNativeSourceBundle } from '../src/native-workbook-import.js'
import { months } from '../src/model.js'
const row=(number,entries)=>{const values=[];for(const [col,value] of Object.entries(entries))values[Number(col)-1]=value;return {number,values}}
const base=()=>({...initialBook({products:[],recipes:[]}),budgetReference:{year:2026},budgetByYear:{2027:{Jan:{Store:{base:9,extra:7}}}}})
const targetSheet=()=>({name:'FCST大数 ',rows:[row(38,{19:'Y27 FCST Oct',...Object.fromEntries(months.map((m,i)=>[i+20,m]))}),...[['KOL',39,1000],['Store',42,2000],['Makeup',43,3000],['TTL',44,6000]].map(([c,n,v])=>row(n,{19:c+' base',...Object.fromEntries(months.map((m,i)=>[i+20,v]))}))]})
test('native V6 requires explicit version, imports only that annual Base and preserves Extra/manual data',()=>{
 const sheet=targetSheet(),book=base();assert.deepEqual(detectNativeWorkbook([sheet]),['v6-targets'])
 const pending=prepareNativeWorkbookImport(book,[sheet]);assert.equal(pending.next,null);assert.match(pending.errors.join(' '),/选择/)
 const result=prepareNativeWorkbookImport(book,[sheet],{targetVersion:'y27-fcst-oct',filename:'targets.xlsx'})
 assert.deepEqual(result.errors,[]);assert.equal(result.changes.length,48)
 assert.deepEqual(result.next.budgetByYear[2027].Jan.Store,{base:2,extra:7});assert.equal(book.budgetByYear[2027].Jan.Store.base,9)
 assert.ok(result.changes.every(c=>c.source.row));assert.ok(readBackup(JSON.stringify(result.next)))
})
test('native missing target caches fail instead of zero, total scenario is never invented',()=>{
 const sheet=targetSheet();sheet.rows[1].values[19]=undefined
 assert.match(parseV6Targets([sheet],{targetVersion:'y27-fcst-oct'}).errors.join(' '),/缺少/)
 const legacy={name:'FCST大数',rows:[row(33,{3:'LE3',...Object.fromEntries(months.map((m,i)=>[i+4,m]))}),...[[34,'SC'],[35,'MU'],[36,'达播']].map(([n,c])=>row(n,{3:c,...Object.fromEntries(months.map((m,i)=>[i+4,1000]))}))]}
 assert.match(parseV6Targets([legacy],{targetVersion:'y26-le3'}).errors.join(' '),/未标Base/)
})
const offerTables=()=>[{name:'mapping',rows:[row(3,{1:'P100',2:'001',11:'主品',13:'FG',19:100}),row(4,{1:'P200',2:'002',11:'小样',13:'POSM',19:20})]}, {name:'自播offer 11月平销-12月',merges:['A5:A8','D5:D8','E5:E8'],rows:[row(5,{1:'护肤',4:'组合',5:'11月平销',6:'正装',7:'001',8:'P100',9:'主品',10:1,12:100,13:100}),row(6,{6:'促销品',7:'002',8:'P200',9:'小样',10:2,12:20,13:40}),row(7,{6:'会员券',9:'优惠券',13:5}),row(8,{6:'正装',7:'001',8:'P100',9:'主品',10:1,12:100,13:100})]}]
test('native Offer uses merged anchors, exact product mapping, gift roles and coupon separate from stock',()=>{
 const parsed=parseV3Offers(offerTables(),{filename:'offers.xlsx'});assert.equal(parsed.mechanisms.length,2);assert.equal(parsed.mechanisms[1].channel,'Store');assert.equal(parsed.mechanisms[0].coupon.amount,5)
 const result=applyNativeSourceBundle(base(),parsed,{filename:'offers.xlsx'})
 assert.deepEqual(result.errors,[]);assert.equal(result.next.recipes.length,2)
 assert.equal(result.next.recipes[0].lines.length,2);assert.equal(result.next.recipes[0].lines[1].role,'FOC');assert.equal(result.next.recipes[0].rsp,100);assert.equal(result.next.recipes[0].coupon,5)
 assert.equal(result.next.plans.Store.length,0);assert.ok(readBackup(JSON.stringify(result.next)))
})
test('unresolved aggregate main remains pending and never guessed from title; existing user edits stay',()=>{
 const tables=offerTables();tables[1].rows[0].values[7]='同款';tables[1].rows[0].values[6]=''
 let result=prepareNativeWorkbookImport(base(),tables)
 assert.equal(result.next.recipes.length,1);assert.equal(result.pending.length,1)
 const b=base();b.products=[{id:'mine',omsCode:'P100',gcode:'manual',shortName:'我的名称',category:'FG/FOC',pairType:'其他',rrp:123}]
 result=prepareNativeWorkbookImport(b,offerTables())
 assert.equal(result.next.products.find(p=>p.id==='mine').rrp,123);assert.equal(result.next.products.find(p=>p.id==='mine').shortName,'我的名称')
})

test('current V6 distinguishes signed ACT, EST, unknown Extra and readonly annual reference',()=>{
 const rows=[row(84,{3:'Y26 FCST Oct',17:'LE2',...Object.fromEntries(months.map((m,i)=>[i+4,m]))}),row(83,Object.fromEntries(months.map((m,i)=>[i+4,i<9?'act':'EST'])))]
 for(const [n,c] of [[85,'KOL'],[88,'Store'],[89,'Makeup'],[90,'TTL'],[91,'KOL'],[94,'Store'],[95,'Makeup'],[96,'TTL'],[97,'KOL'],[100,'Store'],[101,'Makeup'],[102,'TTL']])rows.push(row(n,{3:c,...Object.fromEntries(months.map((m,i)=>[i+4,n===85&&i===5?-1000:n===91&&i===10?undefined:1000]))}))
 const b=base();b.budgetByMonth={Nov:{KOL:{base:4,extra:9}}}
 const result=prepareNativeWorkbookImport(b,[{name:'FCST大数 ',rows}])
 assert.deepEqual(result.errors,[]);assert.equal(result.next.actualByYear[2026].Jun.KOL.base,-1)
 assert.equal(result.next.periodTypesByYear[2026].Nov,'est');assert.equal(result.next.budgetByMonth.Nov.KOL.extra,undefined)
 assert.equal(result.next.budgetReference.year,2026)
})
