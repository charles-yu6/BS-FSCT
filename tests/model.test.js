import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {
  newRow,
  months,
  calculate,
  altered,
  editKey,
  monthData,
  applicableKeys,
} from '../src/model.js'
const library = JSON.parse(
  fs.readFileSync(new URL('../data/seed.sample.json', import.meta.url)),
)
const row = { ...newRow(), bundleId: library[0].id, rsp: '1800' }
row.nso[0] = '2620000'
row.nso[1] = '324000'
test('BB keeps fractions, separates an invalid denominator from a valid zero quantity', () => {
  assert.deepEqual(calculate([row], library)[0].units.slice(0, 3), [
    2620000 / 1800,
    180,
    0,
  ])
  for (const rsp of ['', '0'])
    assert.equal(calculate([{ ...row, rsp }], library)[0].units[0], null)
})
test('monthly overrides follow month, plan row, mechanism and component role', () => {
  const run = calculate([row], library)
  const nKey = editKey('Jan', run[0])
  const lKey = editKey('Jan', run[0], library[0].components[2])
  const edits = altered(
    altered({}, nKey, 100, run[0].units[0], 'N'),
    lKey,
    3,
    2,
    'L',
  )
  assert.deepEqual(monthData(run, 'Jan', edits).totals, {
    FG: 100,
    FOC: 0,
    POSM1: 180,
    POSM2: 140,
  })
  assert.equal(monthData(run, 'Feb', edits).totals.POSM1, 216)
  assert.equal(
    monthData(calculate([{ ...row, rsp: '900' }], library), 'Jan', edits)
      .blocks[0].n,
    100,
  )
  assert.equal(
    applicableKeys(
      calculate([{ ...row, bundleId: library[1].id }], library),
    ).has(nKey),
    false,
  )
  const invalid = calculate([{ ...row, rsp: 0 }], library)
  assert.equal(monthData(invalid, 'Jan', edits).blocks[0].n, null)
  assert.equal(applicableKeys(invalid).has(lKey), false)
})

import {
  createKolPlan,
  sampleKolRows,
  updatePlan,
  openBook,
  parseBackup,
  serializeBackup,
  sourceBook,
  storageKey,
} from '../src/storage.js'
test('KOL quantity input, exact unique mechanism binding and a shared catalog across independent snapshots', () => {
  const input = sampleKolRows()
  const target = input.find((r) => r.account === 'Y27 KOL')
  target.source.name = 'Sample'
  target.inputUnits[0] = 3.5
  const bundle = { ...library[0], name: 'Sample', channel: 'KOL' }
  const lib = [bundle]
  const kol = createKolPlan(input, lib)
  const row = kol.rows.find((r) => r.id === target.id)
  assert.equal(row.bundleId, bundle.id)
  assert.equal(
    createKolPlan([target], [bundle, { ...bundle, id: 'second' }]).rows[0]
      .bundleId,
    '',
  )
  assert.equal(
    createKolPlan([target], [{ ...bundle, name: 'Sample XL' }]).rows[0]
      .bundleId,
    '',
  )
  assert.equal(
    createKolPlan([target], [{ ...bundle, channel: 'Store' }]).rows[0].bundleId,
    '',
  )
  assert.deepEqual(
    partitionRows(kol.rows, 'kol').sections.map((s) => s.rows.length),
    [16, 16, 15, 16, 21],
  )
  assert.equal(rowFigures(row).nso[0], null)
  const units = calculate([row], lib)[0].units
  assert.deepEqual(units.slice(0, 2), [3.5, null])
  assert.deepEqual(rowFigures(row, units).nso.slice(0, 2), [39, null])
  const fakeStore = { ...kol, library: lib, run: calculate([row], lib), kol }
  const generated = updatePlan(fakeStore, 'kol', (p) => ({
    ...p,
    run: calculate([row], lib),
  }))
  assert.equal(generated.run, fakeStore.run)
  const renamed = updatePlan(generated, 'kol', (p) => ({
    ...p,
    library: [{ ...bundle, name: 'Renamed' }],
  }))
  assert.equal(renamed.library[0].name, 'Renamed')
  assert.ok(renamed.pendingRows.includes(row.id))
  assert.equal(renamed.kol.library, undefined)
  assert.deepEqual(parseBackup(serializeBackup('local', renamed)).book, renamed)
})
test('BB quantities are independent of mapping; missing reverse inputs stay unavailable', () => {
  const source = {
    number: 4,
    role: 'product',
    name: 'Sample',
    channel: 'Store',
    marks: { G: 'reference' },
    spans: { B: 1, C: 1 },
  }
  const bb = {
    ...newRow(),
    source,
    rsp: 10,
    nso: ['', '', 50, ...Array(9).fill('')],
  }
  const run = calculate(
    [bb, { ...bb, id: 'ref', source: { ...source, role: 'reference' } }],
    library,
  )
  assert.equal(run.length, 1)
  assert.deepEqual(run[0].units.slice(0, 3), [null, 0, 5])
  assert.equal(monthData(run, 'Mar', {}).blocks.length, 0)
  const reverse = calculate(
    [{ ...bb, bundleId: library[0].id, source: { ...source, channel: 'KOL' } }],
    library,
  )
  assert.deepEqual(reverse[0].units.slice(0, 3), [null, null, 5])
  const key = editKey('Jan', reverse[0])
  assert.equal(
    monthData(reverse, 'Jan', { [key]: { value: 5, label: 'N' } }).blocks[0].n,
    5,
  )
})
test('load BB once, retain legacy user state and restore supported versioned backups', () => {
  const map = new Map(),
    storage = { getItem: (k) => map.get(k) ?? null }
  const original = openBook(storage, 'local', library).book
  original.rows[0].memo = 'kept'
  map.set('fcst-workbench-v1-local', JSON.stringify(original))
  const imported = { ...newRow(), id: 'source-1' }
  const migrated = openBook(storage, 'local', library, [imported]).book
  assert.equal(migrated.rows.length, 5)
  assert.equal(migrated.rows[1].memo, 'kept')
  map.set(storageKey('local'), JSON.stringify(migrated))
  assert.deepEqual(
    openBook(storage, 'local', library, [imported]).book,
    migrated,
  )
  assert.deepEqual(
    parseBackup(serializeBackup('local', migrated)).book,
    migrated,
  )
  assert.throws(() =>
    parseBackup(serializeBackup('sample', { ...migrated, rows: [{}] })),
  )
})

import { partitionRows, placement, sumInputs } from '../src/plan-view.js'
test('four accounts cover exactly the 66 source plan positions, with promotions outside the numeric rows', () => {
  const rows = Array.from({ length: 119 }, (_, i) => ({
    ...newRow(),
    source: { number: i + 1, role: 'reference' },
  }))
  const layout = partitionRows(rows)
  assert.deepEqual(
    layout.sections.map((s) => s.rows.length),
    [16, 20, 15, 15],
  )
  assert.deepEqual(
    layout.sections.map((s) => s.promotion?.source.number),
    [3, 47, undefined, undefined],
  )
  assert.equal(
    layout.sections.reduce((total, s) => total + s.rows.length, 0),
    layout.count,
  )
  assert.equal(layout.count, 66)
  assert.equal(layout.count, layout.mapped + layout.pending + layout.slots)
  assert.deepEqual(
    layout.sections[1].rows.slice(-4).map((e) => [e.row.source.number, e.kind]),
    [
      [108, '套组'],
      [109, '套组'],
      [110, '单品'],
      [111, '单品'],
    ],
  )
  assert.equal(placement(rows[14]).kind, '单品')
  for (const n of [1, 2, 20, 28, 45, 46, 63, 64, 65, 81, 107, 112, 119])
    assert.equal(placement(rows[n - 1]), null)
  assert.equal(sumInputs(['', null, ' ']), null)
  assert.equal(sumInputs([0, ' ', 5, -5]), 0)
  assert.equal(partitionRows([...rows, newRow()]).count, 66)
  assert.equal(partitionRows([newRow(), newRow('矩阵号')]).count, 2)
})

import {
  currentUnits,
  displayedUnits,
  invalidateRows,
  rowFigures,
  monthTotals,
} from '../src/plan-view.js'
test('plan figures distinguish blanks, imported zeros, entered zeros and positive fractions', () => {
  const row = {
    nso: ['', 0, '0', 0, 2, -2, 5],
    source: {
      marks: { H: 'constant', I: 'arithmetic', J: 'constant' },
      edited: ['J'],
    },
  }
  const raw = [0, 0, 0, 0, 0.2, -0.2, null]
  const result = rowFigures(row, raw)
  assert.deepEqual(result.nso, ['', '', '', 0, 2, -2, 5])
  assert.deepEqual(result.units, [null, null, null, 0, 1, 0, null])
  for (const i of [0, 1, 2, 3])
    assert.deepEqual(monthTotals([result], i), { nso: null, units: null })
  assert.deepEqual(monthTotals([result], 4), { nso: 2, units: 0.2 })
  assert.deepEqual(monthTotals([result], 6), { nso: 5, units: null })
  const offset = [
    { nso: [2], units: [0] },
    { nso: [-2], units: [0] },
  ]
  assert.deepEqual(monthTotals(offset, 0), { nso: 0, units: 0 })
  assert.deepEqual(raw, [0, 0, 0, 0, 0.2, -0.2, null])
})
test('monthly product quantities display whole units; dirty snapshots retain unrelated rows', () => {
  const run = [
    { rowId: 'a', units: [0.49, 1.49, 0, null] },
    { rowId: 'b', units: [1.5, 1.5] },
  ]
  const book = { run, dirty: false }
  assert.deepEqual(displayedUnits(currentUnits(book).get('a')), [1, 2, 0, null])
  assert.equal(sumInputs(displayedUnits(run[0].units)), 3)
  assert.equal(sumInputs(displayedUnits(run[1].units)), 4)
  const edited = { ...book, ...invalidateRows(book, ['a']) }
  assert.deepEqual([...currentUnits(edited).keys()], ['b'])
  assert.deepEqual(currentUnits(edited).get('b'), [1.5, 1.5])
  assert.deepEqual(run[0].units, [0.49, 1.49, 0, null])
  assert.equal(currentUnits({ ...book, dirty: true }).size, 0)
})

test('workbook recipes use this month’s quantities and ratios, keep missing months blank and ignore audit N', () => {
  const template = {
    id: 'a',
    sku: 'EXAMPLE',
    name: '',
    category: 'POSM1',
    variant: '',
    qty: null,
    price: null,
  }
  const bundle = {
    id: 'b',
    name: 'Example',
    channel: 'Store',
    variants: [],
    components: [template],
    monthly: {
      Jan: {
        lines: [[0, 0, 2, 0.25, null, 'Jan component']],
        headers: [4],
        conflicts: [],
        checkN: 999,
      },
      Jun: {
        lines: [
          [0, 0, 3, 0.5, null, 'Jun component'],
          [0, 1, 2, null, null, 'Unresolved'],
        ],
        headers: [7],
        conflicts: [],
      },
    },
  }
  const row = {
    id: 'r',
    bundleId: 'b',
    rsp: 2,
    nso: months.map((_, i) => (i === 0 || i === 5 ? 7 : '')),
    source: { role: 'product', replication: {}, marks: {}, channel: 'Store' },
  }
  const run = calculate([row], [bundle])
  assert.equal(run[0].units[0], 3.5)
  assert.equal(run[0].units[1], null)
  assert.equal(monthData(run, 'Jan', {}).blocks[0].lines[0].demand, 1.75)
  assert.deepEqual(monthData(run, 'Feb', {}).blocks[0].lines, [])
  const lines = monthData(run, 'Jun', {}).blocks[0].lines
  assert.deepEqual(
    lines.map((l) => l.demand),
    [5.25, null],
  )
  const edits = { [lines[0].key]: { value: 4 } }
  assert.equal(monthData(run, 'Jun', edits).blocks[0].lines[0].demand, 7)
  assert.equal(monthData(run, 'Jan', edits).blocks[0].lines[0].demand, 1.75)
})

test('a source rule update preserves edited inputs, manual selections and the last run', () => {
  const [first, second] = library
  const rows = ['auto', 'manual', 'changed'].map((id) => ({
    ...newRow(), id, rsp: 7, bundleId: id === 'manual' ? first.id : '',
    source: { role: 'product', number: 4, channel: 'Store', name: 'Example',
      marks: {}, spans: { B: 1, C: 1 },
      replication: { id: '', status: id === 'changed' ? 'changed' : 'ambiguous' } },
  }))
  const pack = { sha256: 'same', library, plans: { store: rows, kol: rows } }
  const old = sourceBook(pack)
  old.rows[0].nso[0] = 17
  old.run = calculate(old.rows, library)
  const fresh = rows.map((r) => ({ ...r, bundleId: second.id,
    source: { ...r.source, replication: { status: 'mapped', id: second.id } } }))
  const updated = sourceBook({ ...pack, mappingVersion: 2, plans: { store: fresh, kol: fresh } }, JSON.stringify(old))
  assert.deepEqual(updated.rows.map((r) => r.bundleId), [second.id, first.id, ''])
  assert.equal(updated.rows[0].nso[0], 17)
  assert.deepEqual(updated.run, old.run)
  assert.deepEqual(updated.pendingRows, ['auto'])
  assert.deepEqual(sourceBook(null, JSON.stringify(updated)), updated)
})

test('month-specific source aliases use their own recipe and edit keys', () => {
  const example = { ...library[0], components: [library[0].components[0]] }
  const recipe = (qty) => ({ lines: [[0, 0, qty, 0.5, 1, 'example']], headers: [5], conflicts: [], rsp: 7 })
  const a = { ...example, id: 'a', monthly: { Feb: recipe(2) } }
  const b = { ...example, id: 'b', monthly: { Jan: recipe(3) } }
  const plan = { ...newRow(), rsp: 7, bundleId: 'a', nso: months.map(() => 11),
    source: { role: 'product', replication: { id: 'a', monthOverrides: { Jan: 'b' } } } }
  const run = calculate([plan], [a,b])
  const jan = monthData(run,'Jan',{}).blocks[0], feb = monthData(run,'Feb',{}).blocks[0]
  assert.equal(jan.bundle.id, 'b')
  assert.equal(jan.lines[0].demand, 11/7*3*0.5)
  assert.equal(feb.lines[0].demand, 11/7)
  assert.ok(applicableKeys(run).has(jan.lines[0].key))
  const manual = { ...plan, source: { ...plan.source, replication: { ...plan.source.replication, manual: true } } }
  assert.deepEqual(monthData(calculate([manual],[a,b]),'Jan',{}).blocks[0].lines, [])
})

test('old storage and backups preserve saved tab order, names and row bindings', () => {
  const book = openBook({ getItem: () => null }, 'local', library).book
  const [first, matrix] = partitionRows(book.rows).sections
  book.accounts = [
    { id: 'custom', name: '主号' },
    { id: matrix.id, name: matrix.name },
    { id: first.id, name: '旧版主账号' },
    { id: 'empty', name: '空账号' },
  ]
  const customRow = { ...newRow('主号'), accountId: 'custom' }
  book.rows.push(customRow)
  delete book.rows[0].account
  const expected = structuredClone(book)
  expected.rows[0].account = '主号'
  const storage = { getItem: key => key === storageKey('local') ? JSON.stringify(book) : null }
  for (const loaded of [
    openBook(storage, 'local', library).book,
    parseBackup(serializeBackup('local', book)).book,
  ]) {
    assert.deepEqual(loaded, expected)
    const { sections } = partitionRows(loaded.rows, 'store', loaded.accounts)
    assert.deepEqual(sections.map(({ id, name }) => ({ id, name })), book.accounts)
    assert.deepEqual(sections.map(s => s.rows.map(({ row }) => row.id)), [
      [customRow.id],
      book.rows.slice(2, 4).map(r => r.id),
      book.rows.slice(0, 2).map(r => r.id),
      [],
    ])
  }
})
