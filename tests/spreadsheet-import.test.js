import test from 'node:test'
import assert from 'node:assert/strict'
import JSZip from 'jszip'
import { initialBook, publishPlan, readBackup } from '../src/workbench-1125.js'
import { createImportTemplate, importSchemas, prepareSpreadsheetImport } from '../src/spreadsheet-import.js'

const table = (scope, values) => ({
  name: importSchemas[scope].name,
  rows: [
    { number: 1, values: importSchemas[scope].headers },
    ...values.map((row, i) => ({ number: i + 2, values: row })),
  ],
})
const source = () => ({
  ...initialBook({ products: [{ id: 'existing', omsCode: 'P100', gcode: '00100', shortName: '旧商品', fullName:'旧商品', rrp:100, category:'FG/FOC', pairType:'其他',sfdy:7 }],recipes:[] }),
  budgetReference: { year: 2026 },
})

test('Excel patches same P code and retains omitted optional values, original book and stable references', () => {
  const book = source()
  const result = prepareSpreadsheetImport(book, [
    table('products', [[' p100 ', '00099', '更新商品', 'FG/FOC', '', '']]),
    table('targets', [['2026-11', '护肤', 20, 0], ['2027-01', '全店', 30, 5]]),
  ])
  assert.deepEqual(result.errors, [])
  assert.equal(result.next.products.length, 1)
  assert.equal(result.next.products[0].id, 'existing')
  assert.equal(result.next.products[0].gcode, '00099')
  assert.equal(result.next.products[0].rrp, 100)
  assert.equal(result.next.products[0].sfdy, 7)
  assert.equal(book.products[0].shortName, '旧商品')
  assert.deepEqual(result.next.budgetByMonth.Nov.Store, {base:20,extra:0})
  assert.deepEqual(result.next.budgetByYear['2027'].Jan.TTL, {base:30,extra:5})
  assert.equal(readBackup(JSON.stringify(result.next)).products[0].id, 'existing')
})

test('Excel import validates entire batch before writing and rejects case-insensitive duplicates', () => {
  const book = source()
  const invalid = prepareSpreadsheetImport(book, [
    table('targets', [['2026-11','护肤',20,0]]),
    table('products', [['P100','100','新商品','FG',100,0],[' p100 ','100','重复','FG',100,0]]),
  ])
  assert.equal(invalid.next, null)
  assert.match(invalid.errors.join(' '), /重复/)
  assert.equal(book.budgetByMonth, undefined)
})

test('A file can import products, grouped recipes and draft activity in one dependency-ordered transaction', () => {
  const book = source()
  const result = prepareSpreadsheetImport(book, [
    table('products', [['P200','00200','小样','POSM1',20,'']]),
    table('recipes', [
      ['r1','套组','护肤',100,0,'日常','p100','FG',1,'','','正装',100],
      ['r1','套组','护肤',100,0,'日常','P200','POSM1',2,'','','赠品',20],
    ]),
    table('activities', [
      ['event','双11','2026-10-20','2026-11-11','wave','第一段','2026-10-20','2026-11-11','护肤','Base',10,'r1','','MOB',100],
    ]),
  ])
  assert.deepEqual(result.errors, [])
  assert.equal(result.next.recipes[0].lines.length, 2)
  assert.equal(result.next.recipes[0].lines[0].sku,'existing')
  assert.equal(result.next.activityPlans[0].waves[0].allocations[0].ref,'r1')
  assert.equal(result.next.activityPlans[0].published,undefined)
  const imported = readBackup(JSON.stringify(result.next))
  imported.plans.Store = [{id:'line',kind:'bundle',ref:'r1',name:'计划',qty:{},inputNso:{Nov:10}}]
  const published = publishPlan(imported,new Date().toISOString())
  assert.equal(published.planRun.plans.Store[0].qty.Nov,100)
})

test('Broken references and invalid shares block mechanism import', () => {
  const missing = prepareSpreadsheetImport(source(), [table('recipes',[
    ['r','套组','护肤',100,0,'','P999','FG',1,'','','正装',100],
  ])])
  assert.equal(missing.next,null)
  assert.match(missing.errors.join(' '),/未找到/)
  const bad = prepareSpreadsheetImport(source(), [table('recipes',[
    ['r','套组','护肤',100,0,'','P100','FG',1,'A',60,'正装',100],
    ['r','套组','护肤',100,0,'','P100','FG',1,'B',30,'正装',100],
  ])])
  assert.equal(bad.next,null)
  assert.match(bad.errors.join(' '),/100%/)
})

test('Templates have headers and instructions without data examples or imports', async () => {
  const blob = await createImportTemplate('products')
  const zip = await JSZip.loadAsync(await blob.arrayBuffer())
  const sheet = await zip.file('xl/worksheets/sheet1.xml').async('string')
  assert.equal((sheet.match(/<row /g)||[]).length,1)
  assert.match(sheet,/产品代码/)
  assert.match(await zip.file('xl/worksheets/sheet2.xml').async('string'),/前导0/)
  const empty = prepareSpreadsheetImport(source(),[table('products',[])])
  assert.equal(empty.next,null)
  assert.match(empty.errors[0],/尚未填写/)
})

function kolSource() {
  const book = source()
  book.recipes = [{
    id: 'kol-recipe', name: '达人单品机制', channel: 'KOL',
    rsp: 100, coupon: 0, variants: [], shares: {},
    lines: [{ sku:'existing', role:'FG', qty:1, group:'', price:100 }],
  }]
  return book
}

test('KOL worksheet imports stable draft sessions after other sheets without posting demand', () => {
  const book = kolSource()
  const values = [
    'qa-kol-import', '2026-12-11', '验收达人', '已确认', 'Base',
    10, 9, '', '', 'kol-recipe', 'MOB', 100, '', '',
  ]
  const imported = prepareSpreadsheetImport(book, [table('kol', [values])])
  assert.deepEqual(imported.errors, [])
  assert.equal(imported.next.kolSessions.length, 1)
  const session = imported.next.kolSessions[0]
  assert.equal(session.stockTarget, 9)
  assert.equal(session.published, undefined)
  assert.equal(session.allocations[0].preparedSets, null)
  assert.equal(session.allocations[0].soldSets, null)
  assert.equal(readBackup(JSON.stringify(imported.next)).kolSessions[0].creator, '验收达人')
  const changed = structuredClone(imported.next)
  changed.kolSessions[0].allocations[0].componentQty = { 'component-key': 4 }
  changed.kolSessions[0].allocations[0].preparedSets = 90
  const second = prepareSpreadsheetImport(changed, [table('kol', [values])])
  assert.deepEqual(second.errors, [])
  assert.equal(second.next.kolSessions[0].allocations.length, 1)
  assert.equal(second.next.kolSessions[0].allocations[0].id, session.allocations[0].id)
  assert.deepEqual(second.next.kolSessions[0].allocations[0].componentQty, { 'component-key': 4 })
  assert.equal(second.next.kolSessions[0].allocations[0].preparedSets, 90)
})

test('KOL import rejects ambiguous repeated mechanisms, fractional counts and conflicting session headers atomically', () => {
  const book = kolSource()
  const row = ['session','2026-12-11','达人','已确认','Base',10,9,'','','kol-recipe','MOB',50,'','']
  const ambiguous = prepareSpreadsheetImport(book, [table('kol',[row,row])])
  assert.equal(ambiguous.next, null)
  assert.match(ambiguous.errors.join(' '), /重复机制/)
  const explicit = prepareSpreadsheetImport(book, [table('kol', [
    row.map((v,i)=>i===8?'line-a':v), row.map((v,i)=>i===8?'line-b':v),
  ])])
  assert.deepEqual(explicit.errors, [])
  assert.deepEqual(explicit.next.kolSessions[0].allocations.map(a=>a.id), ['line-a','line-b'])
  const fraction = prepareSpreadsheetImport(book, [table('kol', [
    row.map((v,i)=>i===11?100:i===12?1.2:v),
  ])])
  assert.equal(fraction.next,null)
  assert.match(fraction.errors.join(' '),/整数/)
  const conflict = prepareSpreadsheetImport(book, [table('kol', [
    row, row.map((v,i)=>i===2?'其他达人':i===8?'other-line':v),
  ])])
  assert.equal(conflict.next,null)
  assert.match(conflict.errors.join(' '),/须一致/)
  assert.equal(book.kolSessions,undefined)
})

test('KOL rows resolve mechanisms imported in the same workbook', () => {
  const book = source()
  const imported = prepareSpreadsheetImport(book, [
    table('kol', [
      ['new','2026-12-11','新达人','洽谈中','Extra',10,9,'','','new-kol','MOB',100,'',''],
    ]),
    table('recipes', [
      ['new-kol','新达人机制','KOL',100,0,'','P100','FG',1,'','','正装',100],
    ]),
  ])
  assert.deepEqual(imported.errors, [])
  assert.equal(imported.next.kolSessions[0].allocations[0].ref,'new-kol')
})

test('native numeric display formats never misread colored amounts or source ratios as dates',async()=>{
 const {decodeImportNumber}=await import('../src/spreadsheet-import.js')
 assert.equal(decodeImportNumber('9999999999999','[Red]#,##0.00',{native:true}),9999999999999)
 assert.equal(decodeImportNumber('9999999999999','[Red]#,##0.00'),9999999999999)
 assert.equal(decodeImportNumber('123456','[$USD-409]#,##0.00'),123456)
 assert.equal(decodeImportNumber('0.125','0.0%',{native:true}),0.125)
 assert.equal(decodeImportNumber('0.125','0.0%'),12.5)
 assert.equal(decodeImportNumber('123','000000',{native:true}),'000123')
 assert.equal(decodeImportNumber('7','0',{native:true}),7)
 assert.equal(decodeImportNumber('9999999999999','0 "days"'),9999999999999)
 const expected=new Date(Date.UTC(1899,11,30)+46000*86400000).toISOString().slice(0,10)
 assert.equal(decodeImportNumber('46000','yyyy-mm-dd'),expected)
 assert.equal(decodeImportNumber('46000','[Red]yyyy-mm-dd'),expected)
 assert.equal(decodeImportNumber('46000','yyyy-mm-dd',{native:true}),46000)
})
