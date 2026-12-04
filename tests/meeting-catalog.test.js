import assert from 'node:assert/strict'
import test from 'node:test'
import {
  catalogOptions,
  withShares,
  withSavedShares,
} from '../src/meeting-catalog.js'
import { calculate, monthData, newRow } from '../src/model.js'

test('only verified options enter plan choices and changed shares reach month demand', () => {
  const offers = [1, 2].map((n) => ({
    row: n,
    gcode: 'G' + n,
    omsCode: 'P' + n,
    shortName: '商品' + n,
    rrp: 50,
    类别: '产品',
  }))
  const conf = (n) => ({
    selectable: true,
    month: 'Jan',
    headerRow: n,
    variants: [
      {
        recipeId: 'r' + n,
        ratio: 100,
        components: [
          { offerRow: n, gcode: 'G' + n, category: 'FG', qn: 1, price: 50 },
        ],
      },
    ],
  })
  const bundle = {
    id: 'b',
    name: '套组',
    channel: 'Store',
    rsp: 50,
    selectable: true,
    configurations: [conf(1), conf(2)],
  }
  const opts = catalogOptions(offers, {
    bundles: [bundle, { ...bundle, id: 'bad', configurations: [conf(3)] }],
  })
  assert.equal(opts.bundles.length, 1)
  assert.equal(opts.singles.length, 2)
  const b = withShares(opts.bundles[0], [25, 75])
  const refreshed = withSavedShares(opts.bundles[0], { ...b, components: [] })
  assert.deepEqual(refreshed, b)
  assert.equal(
    withSavedShares(opts.bundles[0], { ...b, variants: [] }),
    opts.bundles[0],
  )
  const plan = { ...newRow(), bundleId: b.id, rsp: 50, nso: [5000] }
  assert.deepEqual(
    monthData(calculate([plan], [b]), 'Jan', {}).blocks[0].lines.map(
      (l) => l.demand,
    ),
    [25, 75],
  )
})
