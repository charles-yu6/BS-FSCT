import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {
  newRow,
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
    FOC: 180,
    POSM1: 100,
    POSM2: 40,
  })
  assert.equal(monthData(run, 'Feb', edits).totals.FOC, 216)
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
