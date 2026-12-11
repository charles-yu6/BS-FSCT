import test from 'node:test'
import assert from 'node:assert/strict'
import { procurementRows, stockDemandColumns } from '../src/forecast-stock.js'
import { formatUnits } from '../src/unit-count.js'

const product = { shortName: '共享单品', omsCode: 'P1', gcode: 'C1' }
const block = (channel, scenario, role, demand) => ({ channel, scenario, lines: [{ product, role, demand }] })

test('三渠道六场景分别计需，同一P码共享库存及已用只扣一次', () => {
  const blocks = [block('KOL','base','FG',10), block('KOL','extra','FOC',4),
    block('Store','base','FG',20), block('Store','extra','FOC',6),
    block('Makeup','base','FG',30), block('Makeup','extra','POSM1',8)]
  const [ttl] = procurementRows(blocks, {P1:40}, '2026-12-10', {actuals:{P1:5}})
  assert.deepEqual(stockDemandColumns.map(c => ttl[c.key]), [10,4,20,6,30,8])
  assert.deepEqual([ttl.KOL,ttl.Store,ttl.Makeup,ttl.demand], [14,26,38,78])
  assert.deepEqual([ttl.actual,ttl.remaining,ttl.purchase], [5,73,33])
  for (const tab of ['FG','FOC','POSM']) {
    const [row] = procurementRows(blocks,{P1:40},'2026-12-10',{tab,actuals:{P1:5}})
    assert.equal(row.stock,40)
    assert.equal(row.purchase,null)
    assert.equal(row.actual,null)
  }
  assert.equal(procurementRows(blocks,null,'2026-12-10')[0].purchase,null)
})

test('已发零需求与未发渠道区别保留，护肤和彩妆独立且显示件数向上取整', () => {
  const [row] = procurementRows([block('Store','base','FG',0.4),block('Store','base','FG',0.4),
    block('Makeup','extra','FG',0),block('KOL','base','FG',2)],{P1:1},'2026-12-10')
  assert.equal(row.storeBase,1)
  assert.equal(row.makeupBase,null)
  assert.equal(row.makeupExtra,0)
  assert.equal(row.kolExtra,null)
  assert.equal(formatUnits(row.storeBase),'1')
  assert.equal(formatUnits(row.demand),'3')
  assert.equal(row.purchase,2)
})

test('当前交付表及Excel按三渠道输出金额与整数件数，彩妆不再合入护肤', async () => {
  const { currentDeliveryRows, sheetValue, layouts } = await import('../src/delivery-model.js')
  const { deliveryArchive } = await import('../src/delivery-export.js')
  const series=value=>[value,...Array(11).fill(null)]
  const item={sku:'P1',category:'FG',name:'测试正装',source:{gcode:'C1'},
    channels:new Map([['KOL',series(2)],['Store',series(3)],['Makeup',series(5)]]),
    channelRevenue:new Map([['KOL',series(200)],['Store',series(450)],['Makeup',series(1000)]]),
    quantities:series(10),revenue:series(1650)}
  const gift={...item,category:'FOC',name:'同码赠品',channelRevenue:undefined,
    channels:new Map([['Makeup',series(0.25)]]),quantities:series(0.25)}
  const model={items:[item,gift]}
  const fg=currentDeliveryRows(model,'FG')
  const row=(channel,metric)=>fg.find(r=>r.channel===channel && r.metric===metric)
  assert.equal(row('Store','qty').values[0],3)
  assert.equal(row('Makeup','qty').values[0],5)
  assert.equal(row('TTL','qty').values[0],10)
  assert.equal(row('TTL','nso').values[0],1650)
  assert.equal(row('Makeup','nso').values[0],1000)
  assert.equal(row('Store','qty').values[1],null)
  assert.equal(currentDeliveryRows(model,'TTL').find(r=>r.channel==='Makeup' && r.metric==='qty').values[0],6)
  assert.equal(currentDeliveryRows(model,'TTL').find(r=>r.channel==='TTL' && r.metric==='qty').values[0],11)
  const storeColumn=layouts.FG.columns.find(c=>c.group?.channel==='Store' && c.group.metric==='qty' && c.indexes?.length===1 && c.indexes[0]===0)
  assert.equal(sheetValue(storeColumn,{item}),3)
  const zip=await deliveryArchive(model,new Date('2026-12-10T00:00:00Z'))
  const workbook=await zip.file('xl/workbook.xml').async('string')
  assert.match(workbook,/name="TTL"/)
  assert.match(workbook,/name="FG"/)
  const xml=await zip.file('xl/worksheets/sheet2.xml').async('string')
  assert.match(xml,/护肤直播（主号＋商品卡）/)
  assert.match(xml,/彩妆直播/)
  assert.match(xml,/达播/)
  assert.match(xml,/<v>1000<\/v>/)
  assert.ok(!xml.includes('<v>8</v>'))
  assert.ok(!xml.includes('<v>0.25</v>'))
})


test('采购及四表同月按P码渠道场景用途先取整，再相加，金额不跟随件数放大', async () => {
  const { currentDeliveryRows } = await import('../src/delivery-model.js')
  const exact = {Store:100000/1980,Makeup:50000/1980,KOL:20000/1980}
  const blocks=Object.entries(exact).map(([channel,demand])=>block(channel,'base','FG',demand))
  const [row]=procurementRows(blocks,{P1:10},'2026-10-01')
  assert.deepEqual([row.Store,row.Makeup,row.KOL,row.demand,row.purchase],[51,26,11,88,78])
  const values=value=>[...Array(9).fill(null),value,null,null]
  const item={sku:'P1',category:'FG',name:'共享单品',
    channels:new Map(Object.entries(exact).map(([channel,value])=>[channel,values(value)])),
    channelScenarioQuantities:new Map(Object.entries(exact).map(([channel,value])=>[channel+'/base',values(value)])),
    channelRevenue:new Map(Object.entries(exact).map(([channel,value])=>[channel,values(value*1980)]))}
  for (const tab of ['TTL','FG']) {
    const rows=currentDeliveryRows({items:[item]},tab)
    assert.equal(rows.find(r=>r.channel==='TTL' && r.metric==='qty').values[9],88)
    assert.equal(rows.find(r=>r.channel==='TTL' && r.metric==='nso').values[9],170000)
  }
  const quantity = entries => procurementRows(entries,null,null)[0].demand
  assert.equal(quantity([block('Store','base','FG',0.4),block('Makeup','base','FG',0.4)]),2)
  assert.equal(quantity([block('Store','base','FG',0.4),block('Store','base','FG',0.4)]),1)
  assert.equal(quantity([block('Store','base','FG',0.4),block('Store','extra','FG',0.4)]),2)
  assert.equal(quantity([block('Store','base','FG',0.4),block('Store','base','FOC',0.4)]),2)
  const sceneItem={...item,channelRevenue:undefined,channels:new Map([['Store',values(0.8)]]),
    channelScenarioQuantities:new Map([['Store/base',values(0.4)],['Store/extra',values(0.4)]])}
  const gift={...sceneItem,category:'FOC',channels:new Map([['Store',values(0.4)]]),
    channelScenarioQuantities:new Map([['Store/base',values(0.4)]])}
  const combined=currentDeliveryRows({items:[sceneItem,gift]},'TTL')
  assert.equal(combined.find(r=>r.channel==='TTL' && r.metric==='qty').values[9],3)
  assert.equal(currentDeliveryRows({items:[sceneItem,gift]},'FG').find(r=>r.channel==='TTL' && r.metric==='qty').values[9],2)
  assert.equal(currentDeliveryRows({items:[sceneItem,gift]},'FOC').find(r=>r.channel==='TTL' && r.metric==='qty').values[9],1)
})


test('POSM不同类别同P码先合并、用途表与TTL同数', async () => {
  const {currentDeliveryRows}=await import('../src/delivery-model.js')
  const v=[0.4,...Array(11).fill(null)]
  const item=category=>({sku:'P1',category,name:'包材',channels:new Map([['Store',v]]),channelScenarioQuantities:new Map([['Store/base',v]])})
  const model={items:[item('POSM1'),item('POSM2')]}
  for (const tab of ['TTL','POSM']) {
    const rows=currentDeliveryRows(model,tab)
    assert.equal(rows.filter(r=>r.channel==='Store').length,1)
    assert.equal(rows.find(r=>r.channel==='TTL').values[0],1)
    const [stock]=procurementRows([block('Store','base','POSM1',0.4),block('Store','base','POSM2',0.4)],null,null,{tab})
    assert.equal(stock.demand,1)
  }
})


test('机制待核时导出只标已知SKU并附完整销售待核清单，不把未知当零', async () => {
  const {deliveryArchive}=await import('../src/delivery-export.js')
  const model={items:[],stockPendingBlocks:[{id:'p1',stockPending:true,stockPendingReasons:['同名同价机制多于一个'],
    name:'明确主推品',month:'Dec',period:'2026-12',channel:'Store',scenario:'base',n:10.2,nso:20196,
    provenance:{sheet:'BB辅助表',cell:'G15'}}]}
  const zip=await deliveryArchive(model,new Date('2026-12-10T00:00:00Z'))
  const workbook=await zip.file('xl/workbook.xml').async('string')
  assert.match(workbook,/name="待核主推清单"/)
  const known=await zip.file('xl/worksheets/sheet1.xml').async('string')
  assert.match(known,/已知 SKU 需求/)
  assert.match(known,/不代表完整备货/)
  assert.ok(!known.includes('明确主推品'))
  const pending=await zip.file('xl/worksheets/sheet5.xml').async('string')
  assert.match(pending,/明确主推品/)
  assert.match(pending,/同名同价机制多于一个/)
  assert.match(pending,/<v>20196<\/v>/)
  assert.match(pending,/<v>11<\/v>/)
  assert.match(pending,/BB辅助表/)
  assert.match(pending,/G15/)
  assert.match(pending,/SKU 需求未知/)
})


test('库存Gap有正缺货和负富余，先取整需求再抵扣一次可用库存，建议订货只取正值', () => {
  const rows=(demand,stock,date='2026-12-11',options={})=>procurementRows([block('Store','base','FG',demand)],stock,date,options)[0]
  assert.deepEqual([rows(10.2,{P1:5}).gap,rows(10.2,{P1:5}).purchase],[6,6])
  assert.deepEqual([rows(10.2,{P1:20}).gap,rows(10.2,{P1:20}).purchase],[-9,0])
  assert.deepEqual([rows(10.2,{P1:5},'2026-12-11',{actuals:{P1:3}}).remaining,rows(10.2,{P1:5},'2026-12-11',{actuals:{P1:3}}).gap],[8,3])
  assert.equal(rows(10,{},'2026-12-11').gap,null)
  assert.equal(rows(10,{P1:5},'').gap,null)
  for(const tab of ['FG','FOC','POSM']) {
    const [row]=procurementRows([block('Store','base',tab==='POSM'?'POSM1':tab,10)],{P1:5},'2026-12-11',{tab})
    assert.equal(row.gap,null)
    assert.equal(row.purchase,null)
  }
  const partial=[block('Store','base','FG',10),{stockPending:true,channel:'Store',scenario:'base',lines:[]}]
  assert.equal(procurementRows(partial,{P1:5},'2026-12-11')[0].gap,5)
})
