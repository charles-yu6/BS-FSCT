import test from 'node:test'
import assert from 'node:assert/strict'
import { compareForecasts, compareOfferComponents, compareValue, currentForecastVersion, forecastVersions } from '../src/forecast-comparison.js'
const version=(id,rows,kind='est',month='2026-10')=>({id,year:2026,forecasts:[{workbookId:id,month,periodKinds:Array(12).fill(kind),rows}]})
const row=(label,value,month=9)=>({label,address:'C5',values:Array.from({length:12},(_,i)=>i===month?value:null)})
test('按日历月渠道场景对齐，不依赖行序或归档月份，分别保留ACT和EST',()=>{
 const a=version('a',[row('达播 base',2000),row('主号+商品卡 base',1000),row('TTL extra',0)],'est','2026-08')
 const b=version('b',[row('TTL extra',50),row('主号+商品卡 base',3000),row('达播 base',1000)],'act','2026-10')
 const result=compareForecasts(a,b,{year:2026,month:9})
 assert.equal(result.find(r=>r.channel==='Store').difference,2000)
 assert.equal(result.find(r=>r.channel==='Store').rate,2)
 assert.equal(result.find(r=>r.channel==='KOL').difference,-1000)
 assert.equal(result.find(r=>r.channel==='TTL').rate,null)
 assert.equal(result.find(r=>r.channel==='Store').a.kind,'EST')
 assert.equal(result.find(r=>r.channel==='Store').b.kind,'ACT')
 assert.equal(compareForecasts(a,b,{year:2027,month:9}).length,0)
})
test('缺行缺值与0不同，重名冲突不自动求和，主号原标签改变可见',()=>{
 const a=version('a',[row('主号 base',null),row('达播 extra',0)])
 const b=version('b',[row('主号+商品卡 base',500),row('彩妆 extra',20),row('彩妆 extra',30)])
 const rows=compareForecasts(a,b,{year:2026,month:9})
 assert.equal(rows.find(r=>r.channel==='Store').difference,null)
 assert.equal(rows.find(r=>r.channel==='Store').labelChanged,true)
 assert.equal(rows.find(r=>r.channel==='KOL').aValue,0)
 assert.equal(rows.find(r=>r.channel==='KOL').bValue,null)
 assert.equal(rows.find(r=>r.channel==='Makeup').ambiguous,true)
 assert.equal(rows.find(r=>r.channel==='Makeup').bValue,null)
 assert.deepEqual(compareValue(null,0),{difference:null,rate:null})
 assert.deepEqual(compareValue(0,5),{difference:5,rate:null})
})
test('当前版本ACT来自实际台账，EST来自网页预算，未填Extra不可把TTL补成Base',()=>{
 const book={planningYear:2026,periodTypesByYear:{2026:{Jan:'act',Dec:'est'}},reportedByYear:{2026:{Jan:{Store:{base:{amount:99}}}}},actualByYear:{2026:{Jan:{Store:{base:7}}}},budgetByMonth:{Jan:{Store:{base:99}},Dec:{Store:{base:3}}}}
 const current=currentForecastVersion(book,2026).forecasts[0]
 const base=current.rows.find(r=>r.channel==='Store'&&r.scenario==='base')
 assert.equal(base.values[0],7000)
 assert.equal(base.values[11],3000)
 assert.equal(current.rows.find(r=>r.channel==='Store'&&r.scenario==='total').values[11],null)
 assert.deepEqual(book.budgetByMonth.Dec.Store,{base:3})
})
test('同归档月不同版本可选择，版本不会被月份误合并',()=>{
 const versions=forecastVersions([{workbookId:'b',versionLabel:'V1',month:'2026-09'},{workbookId:'c',versionLabel:'V2',month:'2026-09'}],[])
 assert.equal(versions.length,2)
 assert.notEqual(versions[0].id,versions[1].id)
})
test('机制用唯一P映射对齐，按角色和活动分支拆行，新增缺失不视作数量0',()=>{
 const products=[{gcode:'123',omsCode:'P1'}]
 const a={components:[{sku:'123',name:'正装',role:'正装',qty:1},{sku:'123',name:'赠品',role:'正装赠品',period:'日常',qty:2}]}
 const b={components:[{sku:'P1',name:'正装',role:'正装',qty:1},{sku:'P1',name:'赠品',role:'正装赠品',period:'日常',qty:3},{sku:'P2',name:'新增',role:'小样/赠品',qty:1}]}
 const rows=compareOfferComponents(a,b,products)
 assert.equal(rows.length,3)
 assert.equal(rows.find(r=>r.role==='FG').status,'相同')
 assert.equal(rows.find(r=>r.period==='日常').difference,1)
 assert.equal(rows.find(r=>r.code==='P2').aQty,null)
 assert.equal(rows.find(r=>r.code==='P2').difference,null)
 assert.equal(rows.find(r=>r.code==='P2').status,'仅 B 见此组件')
})
test('同名称不同码不猜匹配，歧义产品码保留源身份，缺每套件数不变0',()=>{
 const rows=compareOfferComponents({components:[{name:'同名',sku:'123',role:'赠品',qty:null}]},{components:[{name:'同名',sku:'P1',role:'赠品',qty:2}]},[{gcode:'123',omsCode:'P1'},{gcode:'123',omsCode:'P2'}])
 assert.equal(rows.length,2)
 assert.equal(rows[0].unified,false)
 assert.equal(rows[0].aQty,null)
 assert.equal(rows[0].bQty,null)
 assert.equal(rows[1].code,'P1')
})

test('零与同款占位编码不跨版本视为同一SKU',()=>{
 const a={components:[{sku:'0',name:'占位甲',role:'赠品',qty:1,address:'A1'}]}
 const b={components:[{sku:'0',name:'占位乙',role:'赠品',qty:2,address:'A1'}]}
 assert.equal(compareOfferComponents(a,b,[]).length,2)
})

test('当前ACT以网页台账覆盖原件值，手动清空保持未知不回退原件',()=>{
 const source={planningYear:2026,periodTypesByYear:{2026:{Jan:'act'}},reportedByYear:{2026:{Jan:{Store:{base:{amount:100},total:{amount:110}}}}},actualByYear:{2026:{Jan:{Store:{base:25,extra:3,total:28}}}}}
 const read=book=>currentForecastVersion(book,2026).forecasts[0].rows.find(row=>row.channel==='Store'&&row.scenario==='base').values[0]
 assert.equal(read(source),25000)
 const cleared={...source,actualByYear:{2026:{Jan:{Store:{base:null,extra:3,total:null}}}}}
 assert.equal(read(cleared),null)
 assert.equal(read({...source,actualByYear:{}}),null)
})
test('当前EST缺Extra但源明确TTL时保留TTL，手改预算分项后不沿用旧TTL',()=>{
 const book={planningYear:2026,periodTypesByYear:{2026:{Dec:'est'}},budgetByMonth:{Dec:{Store:{base:3}}},reportedByYear:{2026:{Dec:{Store:{base:{amount:3},total:{amount:5}}}}}}
 const read=b=>currentForecastVersion(b,2026).forecasts[0].rows.find(row=>row.channel==='Store'&&row.scenario==='total').values[11]
 assert.equal(read(book),5000)
 assert.equal(read({...book,budgetByMonth:{Dec:{Store:{base:4}}}}),null)
 assert.equal(read({...book,budgetByMonth:{Dec:{Store:{base:4,extra:2}}}}),6000)
})
