import assert from 'node:assert/strict'
import test from 'node:test'
import { calculate, editKey, months } from '../src/model.js'
import {
  deliveryModel,
  layouts,
  sheetTotals,
  sheetDisplayTotals,
  sheetDisplayValue,
  sheetValue,
} from '../src/delivery-model.js'

test('source duplicates repeat the SUMIFS value while FY totals count plan demand once', () => {
  const component = {
    id: 'c',
    sku: 'TEST',
    name: '示例',
    category: 'FOC',
    qty: 2,
    price: 12,
    variant: 'v',
  }
  const bundle = {
    id: 'a',
    name: 'A',
    channel: 'Store',
    variants: [{ id: 'v', ratio: 0.5 }],
    components: [component],
  }
  const second = { ...bundle, id: 'b', channel: 'KOL' }
  const row = {
    id: 'p',
    bundleId: 'a',
    rsp: 20,
    nso: months.map((_, i) => (i === 0 ? 50 : i === 1 ? 0 : '')),
  }
  const run = calculate(
    [row, { ...row, id: 'p2', bundleId: 'b' }],
    [bundle, second],
  )
  const edits = { [editKey('Jan', run[0], component)]: { value: 4 } }
  const catalogue = {
    FOC: { rows: [24, 29].map((n) => ({ row: n, sku: 'TEST', keys: [] })) },
  }
  const model = deliveryModel(run, edits, catalogue)
  const sheet = model.sheets.FOC,
    spec = layouts.FOC,
    col = (letter) => spec.columns.find((c) => c.letter === letter)
  assert.equal(sheet.rows.length, 2)
  for (const r of sheet.rows) {
    assert.equal(sheetValue(col('AM'), r), 5)
    assert.equal(sheetValue(col('BH'), r), 2.5)
    assert.equal(sheetValue(col('R'), r), 7.5)
    assert.equal(sheetValue(col('S'), r), 0)
    assert.equal(sheetValue(col('T'), r), null)
    assert.equal(sheetValue(col('CC'), r), null)
  }
  assert.equal(sheetTotals(spec, sheet)[col('J').i], 7.5)
  assert.equal(sheet.total, 7.5)
  assert.equal(sheetDisplayValue(col('R'),sheet.rows[0]),8)
  assert.equal(sheetDisplayValue(col('S'),sheet.rows[0]),0)
  assert.equal(sheetDisplayValue(col('T'),sheet.rows[0]),null)
  assert.equal(sheetDisplayTotals(spec,sheet)[col('J').i],8)
})
test('unknown prices and unmatched rows cannot manufacture revenue or component demand', () => {
  const item = {
    id: 'c',
    sku: 'TEST',
    category: 'FG',
    qty: 1,
    price: 50,
    variant: '',
    name: '示例',
  }
  const bundle = {
    id: 'b',
    channel: 'Store',
    components: [item],
    variants: [],
    name: '示例机制',
  }
  const run = [
    { rowId: 'a', units: months.map(() => 2), bundle, issue: '' },
    { rowId: 'u', name: '待映射', bundle: null, units: months.map(() => 3) },
  ]
  const model = deliveryModel(
    run,
    {},
    { FG: { rows: [{ row: 5, sku: 'TEST', referencePrice: 10, keys: [] }] } },
  )
  assert.equal(model.unbound, 1)
  assert.equal(model.sheets.FG.total, 24)
  assert.equal(model.sheets.FOC.total, null)
  const c = (letter) => layouts.FG.columns.find((v) => v.letter === letter)
  for (const letter of ['CG', 'FF', 'HL', 'OD', 'QJ'])
    assert.equal(sheetValue(c(letter), model.sheets.FG.rows[0]), null)
})

test('the source roster stays in place and new codes follow first planned month then code', () => {
  function plan(sku, month, category = 'POSM1', value = 7) {
    return {
      rowId: category + sku,
      issue: '',
      units: months.map((_, i) => (i === month ? value : null)),
      inputPresent: months.map((_, i) => i === month),
      bundle: {
        id: category + sku,
        channel: 'Store',
        variants: [],
        components: [{ sku, category, qty: 1, variant: '' }],
      },
    }
  }
  const master = {
    POSM: { rows: [3, 6].map((row) => ({ row, sku: 'BASE', keys: [] })) },
  }
  const run = [
    plan('YEAR-BLANK', -1),
    plan('SEP', 8),
    plan('B', 5),
    plan('A', 5),
    plan('ZERO', 2, 'POSM1', 0),
    plan('BASE', 5),
    plan('A', 1, 'FG'),
    plan('EXTRA', 0, 'POSM2'),
    plan('A', 7),
  ]
  for (const sequence of [run, run.toReversed()]) {
    const { sheets } = deliveryModel(sequence, {}, master)
    assert.deepEqual(
      sheets.POSM.rows.map((r) => [r.row, r.sku]),
      [
        [3, 'BASE'],
        [6, 'BASE'],
        [7, 'ZERO'],
        [8, 'A'],
        [9, 'B'],
        [10, 'SEP'],
        [11, 'YEAR-BLANK'],
      ],
    )
    assert.equal(sheets.POSM.addedCount, 5)
    assert.equal(sheets.FG.addedCount, 1)
    assert.equal(sheets.FOC.addedCount, 0)
    const added = sheets.POSM.rows[3]
    assert.equal(
      sheetValue(
        layouts.POSM.columns.find((c) => c.letter === 'I'),
        added,
      ),
      14,
    )
    assert.deepEqual(added.item.quantities, [
      null,
      null,
      null,
      null,
      null,
      7,
      null,
      7,
      null,
      null,
      null,
      null,
    ])
    assert.equal(sheets.POSM.rows[2].item.quantities[2], 0)
    assert.ok(sheets.POSM.rows.at(-1).item.quantities.every((v) => v === null))
  }
})
