import assert from 'node:assert/strict'
import test from 'node:test'
import { applyMob, inboundBalance, mobSummary, procurementRows, read617Snapshots } from '../src/forecast-stock.js'
import {
  applyRecipeRelease,
  catalogChange,
  catalogDeleteIssue,
  publishPlan,
  formatQty,
  pendingRun,
  runPlan,
  hasPlanInputs,
  combinationKey,
  findRecipe,
  initialBook,
  inventoryOrder,
  keyedRecipeLines,
  monthlyRow,
  projections,
  readBackup,
  recipeIssues,
  selectionIssues,
} from '../src/workbench-1125.js'
import { layouts, sheetTotals, sheetValue, sum } from '../src/delivery-model.js'
import { products, recipe } from './workbench-1125-fixture.mjs'
const plan = {
  id: 'test',
  kind: 'bundle',
  ref: recipe.id,
  qty: { Jan: 100, Feb: 40, Mar: 0 },
}
const book = initialBook({ products, recipes: [recipe], store: [plan] })

test('来源机制按月份取本机覆盖，保留原始比例并校验覆盖备份', () => {
  const source = {
    ...recipe,
    source: '示例原表',
    monthlySharesOnly: true,
    variants: recipe.variants.map((v) => ({ ...v, share: null })),
  }
  const override = {
    values: { v1: 0, v2: 100 },
    savedAt: '2026-01-01T00:00:00Z',
  }
  const revised = { ...source, shareOverrides: { Jan: override } }
  const current = { ...book, recipes: [revised] }
  assert.deepEqual(readBackup(JSON.stringify(current)), current)
  assert.deepEqual(monthlyRow(current, 'Store', plan, 'Jan').shares, [0, 100])
  assert.deepEqual(monthlyRow(current, 'Store', plan, 'Feb').shares, [25, 75])
  assert.deepEqual(monthlyRow(current, 'Store', plan, 'Mar').reasons, [
    '本月规格比例未经确认',
  ])
  for (const bad of [
    { v1: null, v2: 100 },
    { v1: 101, v2: -1 },
    { v1: 25, v2: 65 },
    { v1: 10, missing: 90 },
  ]) {
    const invalid = {
      ...source,
      shareOverrides: { Jan: { ...override, values: bad } },
    }
    assert.throws(
      () => readBackup(JSON.stringify({ ...book, recipes: [invalid] })),
      /备份结构无效/,
    )
  }
})

test('切换活动目录保留历史引用与数量，第二次打开不覆盖后增机制', () => {
  const pending = [{ name: '旧示例', reason: '待确认' }]
  const rows = [plan, { ...plan, id: 'unassigned', ref: '' }]
  const previous = initialBook({
    products,
    recipes: [recipe],
    store: rows,
    pending,
  })
  const current = {
    ...recipe,
    id: 'new-example',
    monthlySharesOnly: true,
    variants: recipe.variants.map((v) => ({ ...v, share: null })),
    referenceLines: [
      { sku: 'g', qty: null, price: 7, role: 'POSM1', group: '' },
    ],
  }
  const seed = {
    recipes: [current],
    pending: [],
    recipeRelease: {
      id: 'release-example',
      bindings: { test: current.id, unassigned: current.id },
    },
  }
  const next = applyRecipeRelease(previous, seed)
  assert.deepEqual(next.recipeArchive, {
    release: 'release-example',
    recipes: [recipe],
    pending,
  })
  const { referenceLines, ...base } = current
  assert.deepEqual(next.recipes, [{ ...base, lines: [...current.lines, { ...referenceLines[0], qty: 0 }] }])
  assert.deepEqual(next.plans.Store, [
    { ...plan, inputNso: { Jan: 2, Feb: 0.8, Mar: 0 } },
    { ...rows[1], ref: current.id, bindingNote: '', inputNso: {}, qtyMigration: {
      Jan: { qty: 100, reason: '缺 RSP' }, Feb: { qty: 40, reason: '缺 RSP' }, Mar: { qty: 0, reason: '缺 RSP' },
    } },
  ])
  const legacyBackup = { ...previous, plans: { ...previous.plans, Store: [plan, { ...rows[1], rsp: 999 }] } }
  const boundBeforeConversion = readBackup(JSON.stringify(legacyBackup), undefined, seed)
  assert.equal(boundBeforeConversion.plans.Store[1].ref, current.id)
  assert.deepEqual(boundBeforeConversion.plans.Store[1].inputNso, { Jan: 2, Feb: 0.8, Mar: 0 })
  assert.equal(findRecipe(next, plan.ref), recipe)
  assert.deepEqual(
    monthlyRow(next, 'Store', plan, 'Jan'),
    monthlyRow(previous, 'Store', plan, 'Jan'),
  )
  assert.deepEqual(selectionIssues(current, products), [])
  assert.deepEqual(
    monthlyRow(next, 'Store', next.plans.Store[1], 'Jan').reasons,
    ['本月规格比例未经确认'],
  )
  const resolved = monthlyRow(next, 'Store', next.plans.Store[1], 'Feb')
  assert.deepEqual(resolved.reasons, [])
  assert.deepEqual(
    resolved.lines.map((l) => l.demand),
    [40, 40, 20, 10, 60],
  )
  assert.equal(
    resolved.lines.some((l) => l.sku === 'g'),
    false,
  )
  const saved = readBackup(
    JSON.stringify({
      ...next,
      recipes: [...next.recipes, { ...recipe, id: 'later' }],
    }),
  )
  assert.equal(applyRecipeRelease(saved, seed), saved)
})

test('独立计划、重复 Gcode 与稳定引用、库存优先而未知可选', () => {
  assert.deepEqual(book.plans.KOL, [])
  assert.deepEqual(
    inventoryOrder(products).map((x) => x.id),
    ['b', 'c', 'e', 'f', 'g', 'a', 'd'],
  )
  const edited = structuredClone(book)
  edited.products.reverse()
  edited.products.find((p) => p.id === 'a').shortName = '改名示例'
  const block = monthlyRow(
    readBackup(JSON.stringify(edited)),
    'Store',
    plan,
    'Jan',
  )
  assert.equal(block.lines[0].product.shortName, '改名示例')
  assert.equal(block.lines[2].product.id, 'b')
  assert.throws(() => readBackup('{"version":2}'))
})
test('同分支水乳同源、其他进口组件不影响；用途或元数据异常不出数', () => {
  assert.deepEqual(recipeIssues(recipe, products, 'Jan'), [])
  const other = structuredClone(recipe)
  other.lines.push({ sku: 'g', role: 'POSM1', qty: 1, group: 'v1' })
  assert.deepEqual(recipeIssues(other, products, 'Jan'), [])
  other.lines[3].sku = 'f'
  assert.match(recipeIssues(other, products, 'Jan').join('；'), /混配/)
  other.lines[3].group = 'v2'
  assert.match(
    recipeIssues(other, products, 'Jan').join('；'),
    /缺同规格国产滋润乳/,
  )
  const unknown = products.map((p) => (p.id === 'c' ? { ...p, origin: '' } : p))
  assert.match(recipeIssues(recipe, unknown, 'Jan').join('；'), /产地/)
  assert.match(
    recipeIssues(
      recipe,
      products.map((p) => (p.id === 'c' ? { ...p, pairType: '' } : p)),
      'Jan',
    ).join('；'),
    /类型/,
  )
  const wrong = {
    ...recipe,
    lines: recipe.lines.map((l) => (l.sku === 'b' ? { ...l, role: 'FG' } : l)),
  }
  assert.equal(
    monthlyRow({ ...book, recipes: [wrong] }, 'Store', plan, 'Jan').lines
      .length,
    0,
  )
})
test('N 来自当月 BB，O 按规格，公共一次，FOC 参考价值、销售、券与 PPI 分开', () => {
  const calc = (m) => monthlyRow(book, 'Store', plan, m)
  const jan = calc('Jan')
  assert.deepEqual(
    jan.lines.map((l) => l.demand),
    [100, 100, 120, 60, 80],
  )
  assert.deepEqual(
    jan.lines.map((l) => l.value),
    [20, 11, 6, 4, 12],
  )
  assert.equal(jan.ttl, 41)
  assert.equal(jan.ppi, 18 / 41)
  assert.equal(jan.nso, 2000)
  assert.deepEqual(
    calc('Feb').lines.map((l) => l.demand),
    [40, 40, 20, 10, 60],
  )
  assert.equal(calc('Feb').nso, 800)
  assert.equal(calc('Mar').nso, 0)
  assert.deepEqual(
    calc('Apr').lines.map((l) => l.demand),
    Array(5).fill(null),
  )
  assert.equal(calc('Apr').nso, null)
})
test('件数显示：全精度原值只在显示时向上取整为千分位整数，空值显示 —', () => {
  // 补充材料点例：FG 3927.2、FOC 956.111111、POSM1 15486.8
  assert.equal(formatQty(3927.2), '3,928')
  assert.equal(formatQty(956.111111), '957')
  assert.equal(formatQty(15486.8), '15,487')
  // 追加点例：756.6 / 629.4 / 2187.3 / 1407.8
  assert.equal(formatQty(756.6), '757')
  assert.equal(formatQty(629.4), '630')
  assert.equal(formatQty(2187.3), '2,188')
  assert.equal(formatQty(1407.8), '1,408')
  assert.equal(formatQty(0), '0')
  assert.equal(formatQty(null), '—')
  assert.equal(formatQty(undefined), '—')
})

test('分月明细按发布机制规格顺序分段，行身份与各 SKU 全精度合计不变', () => {
  const mixed = {
    ...recipe,
    id: 'mixed-order',
    lines: [
      { sku: 'd', role: 'POSM1', qty: 2, group: 'v2' },
      { sku: 'a', role: 'FG', qty: 1, group: '' },
      { sku: 'b', role: 'POSM1', qty: 2, group: 'v1' },
      { sku: 'e', role: 'FOC', qty: 1, group: '' },
      { sku: 'c', role: 'POSM1', qty: 1, group: 'v1' },
    ],
  }
  const row = { ...plan, ref: mixed.id }
  const given = initialBook({ products, recipes: [mixed], store: [row] })
  const block = monthlyRow(given, 'Store', row, 'Jan')
  // 先滋润全段、再清爽全段；段内保持机制拼法原行顺序，共用件随首段原相对次序列出
  assert.deepEqual(
    block.lines.map((l) => [l.sku, l.groupName]),
    [
      ['a', '公共'],
      ['b', '滋润'],
      ['e', '公共'],
      ['c', '滋润'],
      ['d', '清爽'],
    ],
  )
  // 排序只重排既有行：与未交错写法的同一机制相比，行身份多重集一致
  const reference = monthlyRow(book, 'Store', plan, 'Jan')
  const identity = (lines) =>
    lines
      .map((l) => [l.sku, l.group, l.role, l.qty, l.inTotal].join('|'))
      .sort()
  assert.deepEqual(identity(block.lines), identity(reference.lines))
  // 各 SKU 全精度 demand 合计与 TTL 不随排序改变
  const perSku = (lines) => {
    const m = new Map()
    for (const l of lines) m.set(l.sku, (m.get(l.sku) ?? 0) + l.demand)
    return [...m.entries()].sort()
  }
  assert.deepEqual(perSku(block.lines), perSku(reference.lines))
  assert.equal(block.ttl, reference.ttl)
  // demand 保留全精度，不在模型层舍入
  assert.equal(block.lines.find((l) => l.sku === 'b').demand, 2 * 100 * 0.6)
})
test('三交付表按 OMS/用途/渠道取实际值，空月、实际零与金额均保留', () => {
  const b = structuredClone(book)
  b.plans.KOL.push({
    id: 'extra',
    kind: 'single',
    ref: 'b',
    role: 'POSM1',
    qty: { Jan: 2 },
  })
  const { delivery, blocks } = projections(b)
  assert.equal(blocks.Jan[1].nso, null)
  for (const [s, sku, metric, channel, expected] of [
    ['FG', 'a', 'qty', 'all', [100, 40, 0, null]],
    ['FG', 'a', 'nso', 'Store', [2000, 800, 0, null]],
    ['FOC', 'e', 'qty', 'Store', [100, 40, 0, null]],
    ['POSM', 'b', 'qty', 'Store', [120, 20, 0, null]],
    ['POSM', 'b', 'qty', 'KOL', [2, null, null, null]],
    ['POSM', 'b', 'qty', 'all', [122, 20, 0, null]],
  ]) {
    const r = delivery.sheets[s].rows.find((x) => x.sku === 'DEMO-' + sku)
    const values = layouts[s].columns.filter(
      (c) =>
        c.group?.supported &&
        c.group.metric === metric &&
        c.group.channel === channel &&
        c.indexes?.length === 1,
    )
    assert.deepEqual(
      values.slice(0, 4).map((c) => sheetValue(c, r)),
      expected,
    )
  }
})

test('a products-only seed without the designated recipe retains the catalogue and projects only new demand', () => {
  const seed = {
    products,
    store: [plan],
    recipes: [recipe],
    pending: [{ name: '旧示例', reason: '待确认' }],
    reference: { targets: { Jan: 1 } },
    recipeRelease: { id: 'sample-release', bindings: { [plan.id]: recipe.id } },
    recipeArchive: { release: 'sample-release', recipes: [recipe], pending: [] },
  }
  const ordinary = initialBook(seed)
  const local = { ...seed, defaultWorkspace: 'products-only' }
  const blank = initialBook(local)
  assert.deepEqual(blank, { ...initialBook({ products }), workspaceMode: 'products-only' })
  assert.deepEqual(applyRecipeRelease(readBackup(JSON.stringify(blank)), seed), blank)
  assert.deepEqual(applyRecipeRelease(ordinary, local), ordinary)
  const catalogue = { FG: { rows: [{ row: 5, sku: 'old-example', keys: [] }] } }
  const rows = book => projections(book, catalogue).delivery.sheets.FG.rows.map(r => r.sku)
  assert.deepEqual(rows(blank), [])
  assert.ok(rows(ordinary).includes('old-example'))
  const configured = { ...blank, recipes: [recipe], plans: { Store: [{ ...plan, ref: recipe.id, qty: { Feb: 4 } }], KOL: [] } }
  const reopened = applyRecipeRelease(readBackup(JSON.stringify(configured)), local)
  assert.deepEqual(reopened, { ...configured, plans: { ...configured.plans, Store: [{ ...configured.plans.Store[0], inputNso: { Feb: 0.08 } }] } })
  assert.deepEqual(rows(reopened), [products[0].omsCode])
  const { blocks } = projections(reopened, catalogue)
  assert.equal(blocks.Feb[0].n, 4)
  assert.deepEqual(blocks.Jan, [])
})


test('a fresh products-only book skips historical implicit defaults and retains source products', () => {
  const designated = {
    ...recipe,
    id: 'sample-designated',
    shares: { Jan: { v1: 60, v2: 40 } },
    referenceLines: [{ sku: 'g', qty: null }],
  }
  const seed = {
    defaultWorkspace: 'products-only',
    products,
    recipes: [recipe, designated],
    store: [plan],
    reference: { targets: { Jan: 3 } },
    pending: [{ name: '示例', reason: '待确认' }],
    recipeArchive: { release: 'archived', recipes: [recipe], pending: [] },
    recipeRelease: { id: 'example', bindings: { test: recipe.id } },
    monthlyShareSuggestions: { [designated.id]: { Jul: { v1: 70, v2: 30 } } },
  }
  const defaults = initialBook(seed)
  const { referenceLines, ...base } = designated
  const editable = { ...base, lines: [...designated.lines, { ...referenceLines[0], qty: 0 }] }
  const expected = {
    version: 1, nsoInputUnit: 'kCNY', workspaceMode: 'products-only', products, recipes: [],
    plans: { Store: [], KOL: [] }, reference: {}, pending: [], savedAt: null,
  }
  assert.deepEqual(defaults, expected)
  assert.deepEqual(applyRecipeRelease(defaults, seed), expected)
  const savedEmpty = { ...expected, recipes: [], savedAt: '2026-01-01T00:00:00Z' }
  assert.deepEqual(applyRecipeRelease(readBackup(JSON.stringify(savedEmpty)), seed), savedEmpty)
  assert.deepEqual(initialBook({ ...seed, recipes: undefined }).recipes, [])
  assert.deepEqual(initialBook({ ...seed, defaultWorkspace: undefined }).recipes, [recipe, editable])
})

test('a fresh local catalogue ignores explicit defaults and a saved catalogue retains its definitions', () => {
  const extra = { ...recipe, id: 'another', referenceLines: [{ sku: 'g', qty: 0 }] }
  const archived = { ...recipe, id: 'archive-only' }
  const seed = {
    defaultWorkspace: 'products-only', defaultRecipeIds: [extra.id, archived.id, recipe.id],
    products, recipes: [recipe, extra, { ...recipe, id: 'unlisted' }], store: [plan],
    recipeArchive: { release: 'fixture', recipes: [archived], pending: [] },
    pending: [{ name: 'fixture', reason: 'unknown SKU' }], reference: { sheet: 'fixture' },
  }
  const local = initialBook(seed)
  const { referenceLines, ...base } = extra
  const expected = { ...initialBook({ products }), workspaceMode: 'products-only', recipes: [] }
  assert.deepEqual(local, expected)
  assert.deepEqual(readBackup(JSON.stringify(local)), expected)
  const saved = { ...expected, recipes: [{ ...base, lines: [...extra.lines, ...referenceLines] }, recipe] }
  assert.deepEqual(applyRecipeRelease(readBackup(JSON.stringify(saved)), seed), saved)
  assert.throws(() => readBackup(JSON.stringify({
    ...local, recipes: [{ ...extra, referenceLines: [{ sku: 'g', qty: 1 }] }],
  })), /备份结构无效/)
})

test('组合身份取渠道与分段物料，排除来源、显示名、行序与月比例', () => {
  const renamed = {
    ...recipe, id: 'copy', name: '另一活动',
    variants: recipe.variants.map((v) => ({ ...v, id: 'new-' + v.id })),
    lines: recipe.lines.toReversed().map((l) => ({ ...l, group: l.group ? 'new-' + l.group : '' })),
    shares: { Mar: { 'new-v1': 80, 'new-v2': 20 } },
  }
  assert.equal(combinationKey(recipe), combinationKey(renamed))
  for (const patch of [{ qty: 2 }, { group: 'v1' }, { sku: 'e' }, { role: 'FOC' }]) {
    const changed = { ...recipe, lines: [{ ...recipe.lines[0], ...patch }, ...recipe.lines.slice(1)] }
    assert.notEqual(combinationKey(recipe), combinationKey(changed))
  }
  assert.notEqual(combinationKey(recipe), combinationKey({ ...recipe, channel: 'KOL' }))
})

test('合并来源的组件逐月参考价仍流入月表，空月保留空，已有存档独立', () => {
  const updated = {
    ...recipe, monthlySharesOnly: true, variants: recipe.variants.map((v) => ({ ...v, share: null })),
    shares: { Jan: { v1: 65, v2: 35 }, Feb: { v1: 0, v2: 100 } },
    campaignByMonth: { Feb: '示例春季活动' },
    lines: recipe.lines.map((line) => line.sku === 'e' ? { ...line, price: 8, priceByMonth: { Feb: 12 } } : line),
  }
  const current = { ...book, recipes: [updated] }
  const single = (m) => monthlyRow(current, 'Store', plan, m)
  assert.deepEqual(single('Jan').lines.map((l) => l.demand), [100, 100, 130, 65, 70])
  assert.deepEqual(single('Feb').lines.map((l) => l.demand), [40, 40, 0, 0, 80])
  assert.deepEqual([single('Jan').lines[1].price, single('Feb').lines[1].price], [8, 12])
  assert.deepEqual([single('Jan').campaign, single('Feb').campaign], [recipe.campaign, '示例春季活动'])
  assert.deepEqual(single('Mar').lines, [])
  const staleDefaults = { ...updated, variants: recipe.variants, shares: {} }
  assert.deepEqual(selectionIssues(staleDefaults, products), ['本月规格比例未经确认'])
  assert.deepEqual(selectionIssues(staleDefaults, products, { allowBlankMonth: true }), [])
  const cleared = { ...updated, shareOverrides: { Jan: { values: { v1: null, v2: null }, savedAt: new Date(0).toISOString() } } }
  const reset = readBackup(JSON.stringify({ ...current, recipes: [cleared] }))
  assert.deepEqual(monthlyRow(reset, 'Store', plan, 'Jan').reasons, ['本月规格比例未经确认'])
  assert.deepEqual(selectionIssues(cleared, products), [])
  assert.deepEqual(cleared.shares.Jan, { v1: 65, v2: 35 })
  assert.equal(applyRecipeRelease(book, { defaultWorkspace: 'products-only', recipes: [updated], recipeRelease: { id: 'new', bindings: {} } }), book)
})

test('旧件数迁移逐行保留身份与元数据，打开两次只迁移一次，归档与计划原样', () => {
  const original = { sku: 'g', group: '', qty: null, role: 'POSM1', offer: '示例小样', price: 7, sourceRows: [2, 11] }
  const explicit = { ...original, qty: 0, sourceRows: [4] }
  const legacy = { ...recipe, referenceLines: [original, explicit] }
  const archived = { release: 'snapshot', recipes: [legacy], pending: [] }
  const previous = { ...book, recipes: [legacy], recipeArchive: archived }
  let writes = 0
  const migrated = readBackup(JSON.stringify(previous), () => writes++)
  const line = { ...original, qty: 0 }
  assert.deepEqual(migrated, { ...previous, recipes: [{ ...recipe, lines: [...recipe.lines, line, explicit] }] })
  assert.deepEqual(readBackup(JSON.stringify(migrated), () => writes++), migrated)
  assert.equal(writes, 1)
  assert.equal(combinationKey(migrated.recipes[0]), combinationKey(recipe))
  for (const m of ['Jan', 'Feb', 'Mar']) {
    assert.deepEqual(monthlyRow(migrated, 'Store', plan, m), monthlyRow(book, 'Store', plan, m))
  }
  assert.deepEqual(projections(migrated).delivery, projections(book).delivery)
  const changed = { ...migrated, recipes: [{ ...recipe, lines: [...recipe.lines, { ...line, qty: 1 }, explicit] }] }
  const parts = monthlyRow(changed, 'Store', plan, 'Jan').lines.filter((l) => l.sku === line.sku)
  assert.deepEqual(parts.map((l) => l.demand), [100])
  assert.deepEqual(readBackup(JSON.stringify(changed), () => writes++), changed)
  assert.equal(writes, 1)
})

test('1125 两渠道套组和 FG 输入千元，数量与金额保留精度直到展示', () => {
  const catalogue = products.map(p => p.id === 'a' ? { ...p, rrp: 1800 } : p)
  const bundle = { ...plan, qty: {}, inputNso: { Jan: 1721, Feb: 0.882, Mar: 0.882, Apr: 0 } }
  const fg = { id: 'fg', kind: 'single', ref: 'a', role: 'FG', qty: {}, inputNso: { Jan: 1.8 } }
  const gift = { id: 'gift', kind: 'single', ref: 'e', role: 'FOC', qty: { Jan: 7 } }
  const blank = initialBook({ products: catalogue, recipes: [{ ...recipe, rsp: 1800 }] })
  const draft = { ...blank, planRun: pendingRun(blank), plans: {
    Store: [bundle, fg],
    KOL: [{ ...bundle, inputNso: { Jan: 0.9 } }, { ...fg, rsp: 200, inputNso: { Jan: 0.3 } }, gift],
  } }
  assert.deepEqual(projections(draft).blocks.Jan, [])
  const done = runPlan(draft, '2026-12-03T00:00:00Z')
  const qty = 1721000 / 1800
  const { blocks, delivery } = projections(done)
  assert.deepEqual(blocks.Jan.map(b => [b.n, b.nso]), [
    [qty, 1721000], [1, 1800], [0.5, 900], [1.5, 300], [7, null],
  ])
  assert.deepEqual(done.planRun.plans.Store[0].qty, { Jan: qty, Feb: 0.49, Mar: 0.49, Apr: 0 })
  assert.equal(sum(Object.values(done.plans.Store[0].inputNso)), 1721 + 0.882 + 0.882)
  assert.equal(Math.round(sum(Object.values(done.planRun.plans.Store[0].qty))), 957)
  assert.deepEqual(blocks.Jan[0].lines.map(l => l.demand), [qty, qty, 2 * qty * 0.6, qty * 0.6, 2 * qty * 0.4])
  assert.equal(blocks.Apr[0].nso, 0)
  assert.deepEqual(blocks.May, [])
  const sheet = delivery.sheets.FG
  const record = sheet.rows.find(r => r.sku === 'DEMO-a')
  const fgCol = letter => layouts.FG.columns.find(c => c.letter === letter)
  assert.equal(sheetValue(fgCol('O'), record), qty + 3)
  assert.equal(sheetValue(fgCol('H'), record), qty + 3 + 0.49 + 0.49)
  assert.equal(sheetValue(fgCol('CN'), record), 1724000)
  assert.equal(sheetValue(fgCol('CN'), record) / 1000, 1724)
  assert.equal(fgCol('CN').numberFormat, '#,##0,')
  assert.equal(sheetValue(fgCol('CG'), record), 1724000 + 882 + 882)
  assert.equal(sheetTotals(layouts.FG, sheet)[fgCol('CG').i], 1725764)
  assert.equal(record.item.channelRevenue.get('Store')[0], 1722800)
  assert.equal(record.item.channelRevenue.get('KOL')[0], 1200)
  for (const name of ['FOC', 'POSM']) {
    assert.ok(delivery.sheets[name].products.every(item => item.revenue.every(v => v === null)))
  }
  assert.equal(delivery.sheets.FOC.products[0].quantities[0], qty + 0.5 + 7)
  assert.equal(delivery.sheets.POSM.products.find(item => item.source.id === 'b').quantities[0],
    2 * qty * 0.6 + 0.6)
  assert.deepEqual(readBackup(JSON.stringify(done)), done)
  assert.deepEqual(projections(runPlan(readBackup(JSON.stringify(done)), done.planRun.at)), projections(done))
})

test('未注明单位的旧 NSO 原数待核对，上次发布值与售价保留到显式运行', () => {
  const at = '2026-11-01T00:00:00Z'
  const sale = { ...plan, qty: {}, inputNso: { Jan: 1721, Feb: 1721000 } }
  const dormant = { id: 'dormant', kind: 'single', ref: 'a', role: 'FOC', qty: { Jan: 3 }, inputNso: { Feb: 12 } }
  const snapshot = { ...sale, qty: { Jan: 1721 / 1800, Feb: 1721000 / 1800 } }
  const { nsoInputUnit, ...legacy } = initialBook({
    products: products.map(p => p.id === 'a' ? { ...p, rrp: 1800 } : p),
    recipes: [{ ...recipe, rsp: 1800 }],
  })
  legacy.plans = { Store: [sale], KOL: [dormant] }
  legacy.planRun = { dirty: false, at, plans: { Store: [snapshot], KOL: [dormant] },
    catalog: { recipes: legacy.recipes, products: legacy.products } }
  let writes = 0
  for (const dirty of [false, true]) {
    const oldRun = { ...legacy.planRun, dirty }
    const restored = readBackup(JSON.stringify({ ...legacy, planRun: oldRun }), () => writes++)
    assert.equal(restored.nsoInputUnit, 'kCNY')
    assert.equal(restored.plans.Store[0].reviewNsoUnit, true)
    assert.equal(restored.plans.KOL[0].reviewNsoUnit, true)
    assert.deepEqual(restored.plans.Store[0].inputNso, sale.inputNso)
    assert.deepEqual(restored.planRun, { ...oldRun, dirty: true })
    assert.equal(hasPlanInputs(restored), true)
    assert.equal(projections(restored).blocks.Jan[0].n, 1721 / 1800)
    assert.deepEqual(readBackup(JSON.stringify(restored), () => writes++), restored)
    // Jan was entered in thousands despite the old label. Feb was entered in yuan
    // and is explicitly corrected by the user before confirming the run.
    const corrected = { ...restored, plans: { ...restored.plans, Store: [
      { ...restored.plans.Store[0], inputNso: { ...sale.inputNso, Feb: 1721 } },
    ] } }
    assert.equal(projections(corrected).blocks.Jan[0].n, 1721 / 1800)
    const done = runPlan(corrected, '2026-12-03T00:00:00Z')
    assert.deepEqual(done.planRun.plans.Store[0].qty, { Jan: 1721000 / 1800, Feb: 1721000 / 1800 })
    assert.equal(done.plans.Store[0].reviewNsoUnit, undefined)
    assert.equal(done.plans.KOL[0].reviewNsoUnit, true)
    assert.deepEqual(done.plans.KOL[0].inputNso, dormant.inputNso)
    assert.deepEqual(readBackup(JSON.stringify(done), () => writes++), done)
    assert.deepEqual(projections(legacy).blocks.Jan.map(b => b.n), [1721 / 1800, 3])
  }
  assert.equal(writes, 2)
  const unrun = { ...legacy }
  delete unrun.planRun
  const first = readBackup(JSON.stringify(unrun))
  assert.equal(first.planRun, undefined)
  assert.deepEqual(first.plans.Store[0].inputNso, sale.inputNso)
  assert.equal(first.plans.Store[0].reviewNsoUnit, true)
})


test('销售金额与仅赠件数独立保存，全渠道运行后才发布数量和三表', () => {
  const at = '2026-02-01T12:00:00Z'
  const row = { ...plan, inputNso: { Jan: 2.001, Mar: 0 } }
  const gift = { id: 'gift', kind: 'single', ref: 'e', role: 'FOC', qty: { Jan: 3 } }
  let draft = { ...book, plans: { Store: [row], KOL: [gift] }, planRun: pendingRun(book) }
  assert.deepEqual(projections(draft).blocks, projections(book).blocks)
  const done = runPlan(draft, at)
  assert.deepEqual(done.plans.Store[0].qty, plan.qty)
  assert.deepEqual(done.planRun.plans.Store[0].qty, { Jan: 100.05, Mar: 0 })
  assert.equal(done.planRun.at, at)
  assert.equal(done.planRun.dirty, false)
  const results = projections(done)
  assert.deepEqual(results.blocks.Jan.map((b) => [b.n, b.nso]), [[100.05, 2001], [3, null]])
  assert.deepEqual(results.blocks.Feb, [])
  assert.equal(results.blocks.Mar[0].n, 0)
  assert.deepEqual(readBackup(JSON.stringify(done)), done)
  draft = { ...done, plans: { ...done.plans, Store: [{ ...row, inputNso: { Feb: 1 } }] }, planRun: pendingRun(done) }
  const before = catalogChange(draft, 'products', draft.products.map((p) => ({ ...p, omsCode: 'changed' })))
  assert.deepEqual(projections(readBackup(JSON.stringify(before))), results)
  const bad = { ...row, id: 'unbound', ref: '', inputNso: { Jan: 0 } }
  assert.throws(() => runPlan({ ...draft, plans: { ...draft.plans, KOL: [bad] } }, at), /KOL.*Jan.*选择机制/)
  assert.deepEqual(projections(draft), results)
  for (const [rsp, message] of [[0, /RSP 为 0/], [null, /缺 RSP/], [-1, /RSP 无效/], ['Infinity', /RSP 无效/]]) {
    const changed = catalogChange(done, 'recipes', [{ ...recipe, rsp }])
    assert.equal(changed.planRun.dirty, true)
    assert.deepEqual(projections(changed), results)
    const partial = runPlan(changed, at)
    assert.deepEqual(partial.planRun.plans.Store[0].qty, {})
    assert.deepEqual(projections(partial).blocks.Jan.map((b) => [b.channel, b.n]), [['KOL', 3]])
    assert.match(partial.planRun.warnings[0], message)
    assert.deepEqual(readBackup(JSON.stringify(partial)), partial)
  }
  for (const value of [-1, '1', Infinity]) {
    const invalid = { ...draft, plans: { ...draft.plans, Store: [{ ...row, inputNso: { Jan: value } }] } }
    assert.throws(() => runPlan(invalid, at), /非负数/)
    assert.throws(() => readBackup(JSON.stringify(invalid)), /备份结构无效/)
  }
  assert.throws(() => readBackup(JSON.stringify({ ...done, planRun: { ...done.planRun, plans: {} } })), /备份结构无效/)
  const clear = { ...done, plans: { Store: [], KOL: [] }, planRun: pendingRun(done) }
  assert.equal(hasPlanInputs(clear), true)
  assert.equal(hasPlanInputs(runPlan(clear, at)), false)
  const giftOnly = { ...book, plans: { Store: [], KOL: [gift] },
    products: products.map(p => p.id === gift.ref ? { ...p, rrp: 0 } : p) }
  assert.equal(hasPlanInputs(giftOnly), true)
  const given = runPlan(giftOnly, at)
  assert.deepEqual(projections(given).blocks.Jan.map(b => [b.n, b.lines[0].demand, b.nso]), [[3, 3, null]])
  assert.equal(given.planRun.warnings, undefined)
})

test('旧存档逐月迁移，活动金额优先且不改上次发布数量', () => {
  const units = { ...plan, inputMode: 'units', inputNso: { Jan: 11, Apr: 55 }, qty: { Jan: 7.5, Feb: 0 } }
  const missing = { ...units, id: 'missing', ref: '' }
  const zero = { ...units, id: 'zero', kind: 'single', ref: 'a', role: 'FG', rsp: 0 }
  const active = { ...units, id: 'active', inputMode: 'nso', inputNso: { Feb: 0 } }
  const gift = { ...units, id: 'gift', kind: 'single', ref: 'e', role: 'FOC' }
  const { nsoInputUnit, ...oldBook } = book
  const old = { ...oldBook, plans: { Store: [units, missing, zero], KOL: [active, gift] }, planRun: pendingRun(book) }
  let writes = 0
  const next = readBackup(JSON.stringify(old), () => writes++)
  const [converted, noPrice, zeroPrice] = next.plans.Store
  assert.deepEqual(converted.inputNso, { Jan: 0.15, Feb: 0 })
  assert.deepEqual(converted.legacyNso, { Jan: 11, Apr: 55 })
  assert.deepEqual(converted.qty, units.qty)
  assert.equal(converted.reviewNsoUnit, undefined)
  assert.deepEqual(runPlan(next, '2026-12-03T00:00:00Z').planRun.plans.Store[0].qty, units.qty)
  assert.deepEqual(noPrice.inputNso, {})
  assert.deepEqual(zeroPrice.inputNso, {})
  assert.match(noPrice.qtyMigration.Jan.reason, /缺 RSP/)
  assert.match(zeroPrice.qtyMigration.Feb.reason, /RSP 为 0/)
  assert.deepEqual(next.plans.KOL[0].inputNso, { Feb: 0 })
  assert.deepEqual(next.plans.KOL[1].qty, gift.qty)
  assert.deepEqual(next.planRun, old.planRun)
  assert.deepEqual(readBackup(JSON.stringify(next), () => writes++), next)
  const clean = { ...old.planRun, dirty: false, at: '2026-02-03T00:00:00Z' }
  const formerlyRun = readBackup(JSON.stringify({ ...old, planRun: clean }))
  assert.deepEqual(formerlyRun.planRun, { ...clean, dirty: true })
  assert.deepEqual(projections(formerlyRun), projections({ ...old, planRun: clean }))
  assert.equal(writes, 1)
})

test('B5 catalogue saves preserve the last complete run across reload, including CAT and monthly split', () => {
  const at = '2026-02-01T00:00:00Z'
  const rows = [{ ...plan, qty: {}, inputNso: { Jan: 2.701 } }]
  const saved = publishPlan(initialBook({ products, recipes: [recipe], store: rows }), at)
  const last = projections(saved)
  const next = { ...recipe, shares: { Jan: { v1: 0, v2: 100 } },
    lines: [...recipe.lines, { sku: 'a', role: 'FOC', qty: 1.5, group: 'v2' }] }
  const draft = readBackup(JSON.stringify(catalogChange(saved, 'recipes', [next])))
  assert.equal(draft.planRun.dirty, true)
  assert.deepEqual(projections(draft), last)
  const run = publishPlan(draft, at)
  const actual = projections(run).blocks.Jan[0]
  assert.deepEqual(actual.shares, [0, 100])
  assert.equal(actual.n, 2701 / 20)
  assert.equal(actual.lines.find(l => l.sku === 'a' && l.role === 'FOC').demand, 1.5 * actual.n)
  assert.deepEqual(projections(readBackup(JSON.stringify(run))), projections(run))
})

test('B5 publishes both channels atomically, identifies unusable months including explicit zero', () => {
  const at = '2026-02-01T00:00:00Z'
  const row = { ...plan, qty: {}, inputNso: { Jan: 1.7 } }
  const initial = publishPlan(initialBook({ products, recipes: [recipe], store: [row] }), at)
  const last = projections(initial)
  const missing = { ...recipe, monthlySharesOnly: true }
  const edited = catalogChange(initial, 'recipes', [missing])
  edited.plans = { Store: [{ ...row, inputNso: { Feb: 2 } }], KOL: [{ ...row, inputNso: { Jan: 0 } }] }
  for (const [book, channel, month, message] of [
    [edited, 'KOL', 'Jan', /比例/],
    [catalogChange(initial, 'recipes', [{ ...recipe, rsp: 0 }]), 'Store', 'Jan', /RSP/],
    [catalogChange(initial, 'recipes', [{ ...recipe, channel: 'KOL' }]), 'Store', 'Jan', /渠道/],
    [catalogChange(initial, 'recipes', [{ ...recipe, lines: [{ ...recipe.lines[0], role: '' }] }]), 'Store', 'Jan', /用途/],
    [{ ...edited, plans: { Store: [], KOL: [{ ...row, kind: 'single', role: 'FOC', ref: 'a', qty: { Feb: 0.5 } }] } }, 'KOL', 'Feb', /整件/],
  ]) {
    assert.throws(() => publishPlan(book, at), e =>
      e.rowId === row.id && e.channel === channel && e.month === month && message.test(e.message))
    assert.deepEqual(projections(book), last)
  }
  const empty = publishPlan({ ...edited, plans: { Store: edited.plans.Store, KOL: [] } }, at)
  assert.equal(projections(empty).blocks.Feb[0].n, 100)
})

test('B5 deletion protects catalogue, both plan versions, archived lines and open editors', () => {
  const at = '2026-02-01T00:00:00Z'
  const sold = publishPlan(book, at)
  const single = { id: 'gift', kind: 'single', ref: 'f', role: 'POSM1', qty: { Jan: 2 } }
  const held = { ...sold, plans: { Store: [], KOL: [single] }, planRun: pendingRun(sold) }
  assert.match(catalogDeleteIssue(held, 'recipes', recipe.id), /Store/)
  assert.match(catalogDeleteIssue(held, 'products', single.ref), /KOL/)
  assert.match(catalogDeleteIssue(held, 'products', 'a'), /机制/)
  const archived = { ...held, recipeArchive: { recipes: [{ ...recipe, referenceLines: [{ sku: 'g', qty: null }] }] } }
  assert.match(catalogDeleteIssue(archived, 'products', 'g'), /机制/)
  assert.equal(catalogDeleteIssue(held, 'products', 'g'), '')
  assert.match(catalogDeleteIssue(held, 'products', 'g', [{ ...recipe, lines: [{ sku: 'g', qty: 0 }] }]), /机制/)
  assert.equal(catalogDeleteIssue(held, 'recipes', 'unused'), '')
  const removed = catalogChange(held, 'recipes', [])
  assert.match(catalogDeleteIssue(removed, 'products', 'a'), /机制/)
})

test('a release-only backup migration writes once and keeps the published catalogue until rerun', () => {
  const at = '2026-03-01T00:00:00Z'
  const previous = publishPlan(book, at)
  const nextRecipe = { ...recipe, lines: [...recipe.lines, { sku: 'g', role: 'POSM1', group: '', qty: 2 }] }
  const seed = { recipes: [nextRecipe], pending: [], recipeRelease: { id: 'version-b', bindings: {} } }
  let writes = 0
  const draft = readBackup(JSON.stringify(previous), () => writes++, seed)
  assert.equal(draft.planRun.dirty, true)
  assert.deepEqual(projections(draft), projections(previous))
  const reopened = readBackup(JSON.stringify(draft), () => writes++, seed)
  assert.deepEqual(reopened, draft)
  assert.equal(writes, 1)
  const updated = projections(publishPlan(reopened, at)).blocks.Jan[0]
  assert.equal(updated.lines.find(l => l.sku === 'g').demand, 200)
})

test('部分 MOB 分配贯通计划发布，手填 NSO、未知比例与其他月份独立', () => {
  const single = { id: 'direct', kind: 'single', ref: 'a', role: 'FG', qty: {}, inputNso: { Jan: 0.1 } }
  const setup = { ...book, plans: { ...book.plans, Store: [book.plans.Store[0], single] } }
  const partial = { target: 4, shares: { test: 25 } }
  const next = { ...setup, ...applyMob(setup, 'Store', 'Jan', partial) }
  assert.equal(next.plans.Store[0].inputNso.Jan, 1)
  assert.equal(next.plans.Store[0].inputNso.Feb, 0.8)
  assert.deepEqual(next.plans.Store[1], single)
  assert.deepEqual(mobSummary(partial), { total: 25, remaining: 3, over: false })
  const run = publishPlan(next, '2026-01-01T01:00:00Z')
  assert.deepEqual(run.planRun.plans.Store.map(row => row.qty.Jan), [50, 5])
  assert.deepEqual(readBackup(JSON.stringify(run)), run)
  assert.throws(() => applyMob(next, 'Store', 'Jan', { target: 4, shares: { test: 80, direct: 21 } }))
  assert.throws(() => applyMob(next, 'Store', 'Jan', { shares: { test: 30 } }))
  const noShares = { target: 4, shares: {} }
  assert.equal(applyMob(next, 'Store', 'Jan', noShares).plans.Store[0].inputNso.Jan, undefined)
  assert.equal(applyMob(next, 'Store', 'Jan', { ...noShares, shares: { test: 0 } }).plans.Store[0].inputNso.Jan, 0)
  const manuallyChanged = { ...next, plans: { ...next.plans, Store: [
    { ...next.plans.Store[0], inputNso: { Jan: 0.5 } }, single,
  ] } }
  assert.equal(applyMob(manuallyChanged, 'Store', 'Jan', noShares).plans.Store[0].inputNso.Jan, 0.5)
})

test('同一实物 SKU 合并渠道及用途后扣一次当月库存，日期与缺库存均保留未知', () => {
  const date = '2026-01-01'
  const stock = { 'DEMO-a': 90, 'DEMO-b': 0, 'DEMO-e': 1000 }
  const gift = { id: 'kol', kind: 'single', ref: 'a', role: 'FOC', qty: { Jan: 3 } }
  const draft = { ...book, plans: { ...book.plans, KOL: [gift] },
    stockByMonth: { Jan: stock }, stockSnapshotByMonth: { Jan: date } }
  const published = publishPlan(draft, date + 'T09:00:00Z')
  const restored = readBackup(JSON.stringify(published))
  const blocks = projections(restored, null).blocks
  const jan = procurementRows(blocks.Jan, stock, date)
  const fg = jan.find(row => row.sku === 'DEMO-a')
  assert.deepEqual(fg, { sku: 'DEMO-a', name: '示例主品', Store: 100, Makeup: null, KOL: 3, roles: ['FG', 'FOC'],
    storeBase: 100, kolBase: 3, storeExtra: null, kolExtra: null, makeupBase: null, makeupExtra: null, productCodes: ['DEMO-DUP'],
    demand: 103, stock: 90, actual: null, remaining: 103, gap: 13, purchase: 13 })
  assert.equal(jan.find(row => row.sku === 'DEMO-b').purchase, 120)
  assert.equal(jan.find(row => row.sku === 'DEMO-e').purchase, 0)
  assert.equal(jan.find(row => row.sku === 'DEMO-c').purchase, null)
  assert.ok(procurementRows(blocks.Jan, stock).every(row => row.purchase === null))
  const feb = procurementRows(blocks.Feb, restored.stockByMonth.Feb, restored.stockSnapshotByMonth.Feb)
  assert.ok(feb.every(row => row.stock === null && row.KOL === null && row.purchase === null))
  const component = demand => [{ channel: 'Store', lines: [{ product: products[0], role: 'FG', demand }] }]
  assert.equal(procurementRows(component(12.01), stock, date)[0].purchase, 0)
  assert.equal(procurementRows(component(100.01), stock, date)[0].purchase, 11)
  assert.equal(procurementRows(component(100.00000000000001), stock, date)[0].purchase, 10)
  for (const invalid of [
    { stockByMonth: { Jan: { 'DEMO-a': -1 } } },
    { stockSnapshotByMonth: { Jan: '2026-02-30' } },
    { mobByChannel: { Store: { Jan: { target: 1, shares: { test: -1 } } } } },
  ]) assert.throws(() => readBackup(JSON.stringify({ ...restored, ...invalid })), /备份结构无效/)
})

test('经营拆解按行与月份覆盖每套用量，MOB 发布、库存与旧月份沿用同一拆分', () => {
  const original = publishPlan(book, '2026-01-01T00:00:00Z')
  const giftKey = keyedRecipeLines(recipe).find(({ line }) => line.role === 'FOC').key
  const input = { ...original, plans: { ...original.plans, KOL: [{ ...original.plans.Store[0], id: 'kol-plan' }] } }
  const mixed = { ...input, ...applyMob(input, 'Store', 'Jan', { target: 2, shares: { test: 50 } }) }
  mixed.plans = { ...mixed.plans, Store: mixed.plans.Store.map(row => ({ ...row,
    componentQty: { Jan: { [giftKey]: 3 } },
  })) }
  const run = readBackup(JSON.stringify(publishPlan(mixed, '2026-01-02T00:00:00Z')))
  const { blocks } = projections(run, null)
  const jan = procurementRows(blocks.Jan, { 'DEMO-e': 10 }, '2026-01-01').find(row => row.sku === 'DEMO-e')
  assert.equal(jan.Store, 150)
  assert.equal(jan.KOL, 100)
  assert.equal(jan.purchase, 240)
  assert.equal(blocks.Feb.find(block => block.channel === 'Store').lines.find(line => line.role === 'FOC').qty, 1)
  assert.equal(projections(original, null).blocks.Jan[0].lines.find(line => line.role === 'FOC').demand, 100)
  const reversed = { ...mixed, recipes: [{ ...recipe, lines: [...recipe.lines].reverse() }] }
  assert.equal(publishPlan(reversed, '2026-01-03T00:00:00Z').planRun.plans.Store[0].qty.Jan, 50)
  assert.equal(monthlyRow(reversed, 'Store', mixed.plans.Store[0], 'Jan').lines.find(line => line.role === 'FOC').qty, 3)
  const edited = structuredClone(run)
  edited.plans.Store[0].componentQty.Jan[giftKey] = -1
  assert.throws(() => readBackup(JSON.stringify(edited)), /备份结构无效/)
})

test('券前折扣与 Off% 逐规格计算，公共件一次、当月分摊价值、券及包材排除', async () => {
  const { recipePreCoupon, addSourceValueRoles, historicalPreCoupon } = await import('../src/pre-coupon.js')
  const inputs = {
    ...recipe, rsp: 999, coupon: 17,
    lines: [
      { sku: 'a', role: 'FG', qty: 2, price: 50 },
      { sku: 'e', role: 'FOC', qty: 1, price: 10 },
      { sku: 'b', role: 'POSM1', qty: 2, valueRole: 'gift', priceByMonth: { Jan: 10 }, price: 40, group: 'v1' },
      { sku: 'c', role: 'POSM1', qty: 1, valueRole: 'gift', price: 30, group: 'v2' },
      { sku: 'd', role: 'POSM1', qty: 5, valueRole: 'exclude', price: 400 },
    ],
  }
  const jan = recipePreCoupon(inputs, products, 'Jan')
  assert.equal(jan.mainValue, 100)
  assert.equal(jan.giftValue, 34)
  assert.equal(jan.discount, 100 / 134)
  assert.equal(jan.off, 1 - 100 / 134)
  assert.deepEqual(jan.groups.map(g => [g.giftValue, g.discount]), [[30,100/130],[40,100/140]])
  const feb = recipePreCoupon(inputs, products, 'Feb', { [keyedRecipeLines(inputs)[1].key]: 3 })
  assert.equal(feb.giftValue, 72.5)
  const noMix = recipePreCoupon(inputs, products, 'Jan', {}, [null, null])
  assert.equal(noMix.discount, null)
  assert.equal(noMix.off, null)
  assert.equal(noMix.groups[0].discount, 100 / 130)
  const unclear = structuredClone(inputs)
  delete unclear.lines[2].valueRole
  assert.equal(recipePreCoupon(unclear, products, 'Jan').discount, null)
  assert.equal(recipePreCoupon(unclear, products, 'Jan', {}, [0, 100]).discount, 100 / 140)
  const roleRestored = addSourceValueRoles([unclear], [inputs])[0]
  assert.equal(recipePreCoupon(roleRestored, products, 'Jan').discount, jan.discount)
  const noValue = { ...inputs, lines: inputs.lines.map(l => l.sku === 'e' ? { ...l, valueUnitPrice: null } : l) }
  assert.equal(recipePreCoupon(noValue, products, 'Jan').off, null)
  const referenceOnly = { ...inputs, variants: [], lines: [
    { sku: 'a', role: 'FG', qty: 1, price: 20, valueUnitPrice: 50 },
    { sku: 'e', role: 'FOC', qty: 2, price: 0, valueUnitPrice: 5 },
    { role: '券', qty: null, price: null }, { role: '耗材', qty: 3, price: 100 },
  ] }
  assert.equal(recipePreCoupon(referenceOnly, products, 'Jan').discount, 50 / 60)
  assert.deepEqual(historicalPreCoupon({ mainValue: 100, giftValue: 0 }), { mainValue: 100, giftValue: 0, discount: 1, off: 0 })
  assert.equal(historicalPreCoupon({ mainValue: 0, giftValue: 0 }).discount, null)
  assert.equal(historicalPreCoupon({ price: 100 }), null)
  assert.ok(Math.abs(historicalPreCoupon({ discount: 0.72, off: 0.28 }).off - 0.28) < 1e-10)
})

test('四个备货页按渠道、场景与实际用途拆分，617 P码库存与截至同天的已用件数只在TTL扣减', () => {
  const product = { shortName: '测试商品', omsCode: ' P100 ', gcode: '006' }
  const blocks = [
    ['Store', undefined, 'FG', 20], ['Makeup', 'base', 'FG', 5], ['KOL', 'Base', 'FOC', 10],
    ['Store', 'Extra', 'FOC', 7], ['KOL', 'extra', 'FG', 8], ['KOL', 'extra', 'POSM1', 0],
  ].map(([channel, scenario, role, demand]) => ({ channel, scenario, lines: [{ product, role, demand }] }))
  const [latest, prior] = read617Snapshots({ snapshots: [
    { date: '2026-11-01', available: { P100: 0 } },
    { date: '2026-11-08', warehouse: '示例发货仓', available: { ' p100 ': 25 } },
  ] })
  const rows = (tab, actuals, snap = latest) => procurementRows(blocks, snap.available, snap.date, { tab, actuals })
  assert.equal(latest.warehouse, '示例发货仓')
  const [ttl] = rows('TTL', { P100: 9 })
  assert.deepEqual([ttl.storeBase, ttl.makeupBase, ttl.kolBase, ttl.storeExtra, ttl.makeupExtra, ttl.kolExtra], [20, 5, 10, 7, null, 8])
  assert.deepEqual([ttl.demand, ttl.stock, ttl.actual, ttl.remaining, ttl.purchase], [50, 25, 9, 41, 16])
  assert.deepEqual([ttl.sku, ttl.productCodes], ['P100', ['006']])
  const [fg] = rows('FG', { P100: 9 }), [foc] = rows('FOC'), [posm] = rows('POSM')
  assert.deepEqual([fg.demand, fg.stock, fg.purchase, fg.actual, foc.demand, foc.stock, foc.remaining, posm.demand],
    [33, 25, null, null, 17, 25, null, 0])
  assert.deepEqual([fg.kolBase, foc.storeBase, posm.kolExtra], [null, null, 0])
  assert.equal(rows('TTL', undefined, prior)[0].purchase, 50)
  assert.equal(rows('TTL', undefined)[0].actual, null)
  assert.equal(rows('TTL', { P100: 0 })[0].actual, 0)
  assert.equal(rows('TTL', { P100: 99 })[0].purchase, 0)
  assert.equal(rows('TTL', undefined, { date: latest.date, available: {} })[0].purchase, null)
  assert.deepEqual(read617Snapshots(null), [])
  assert.throws(() => read617Snapshots({ snapshots: [prior, prior] }), /日期/)
  assert.throws(() => read617Snapshots({ snapshots: [{ date: latest.date, available: { P100: null } }] }), /库存记录/)
  const captured = { Nov: { '2026-11-08': { P100: 9 } } }
  assert.deepEqual(readBackup(JSON.stringify({ ...book, stockActualByMonth: captured })).stockActualByMonth, captured)
  assert.deepEqual(readBackup(JSON.stringify({ ...book, stockByYear: { 2027: { stockActualByMonth: captured } } }))
    .stockByYear['2027'].stockActualByMonth, captured)
  assert.throws(() => readBackup(JSON.stringify({ ...book, stockByYear: { wrong: {} } })), /备份结构无效/)
  for (const bad of [{ Nov: { 'not-a-date': { P100: 0 } } }, { Nov: { '2026-11-08': { P100: -1 } } }])
    assert.throws(() => readBackup(JSON.stringify({ ...book, stockActualByMonth: bad })), /备份结构无效/)
})

test('跨年多波段从对应年份工作预算预留，金额与手动归月在重开后保持', async () => {
  const { inspectActivity, savedActivityBlocks, splitPeriods, updateActivity } = await import('../src/activity-planning.js')
  const source = {...initialBook({ products, recipes:[recipe] }),planningYear:2026,
    budgetByMonth:{Dec:{Makeup:{extra:4},KOL:{base:2}}}, budgetByYear:{2027:{Jan:{Makeup:{extra:4},KOL:{base:2}}}}}
  const allocation = { id:'a1', kind:'single', ref:'a', mode:'amount', value:3 }
  const wave = { id:'w1', name:'第一段', start:'2026-12-31', end:'2027-01-02', channel:'Makeup',
    scenario:'extra', target:4, allocations:[allocation] }
  const second = { ...wave, id:'w2', name:'第二段', channel:'KOL', scenario:'base', target:2,
    splits:{ '2026-12':25, '2027-01':75 }, allocations:[{ ...allocation, mode:'mob', value:50 }] }
  const a = { id:'e', name:'跨年档期', start:wave.start, end:wave.end, waves:[wave,second] }
  const draft = updateActivity(source,a)
  assert.deepEqual(savedActivityBlocks(draft),[])
  assert.deepEqual(splitPeriods(wave.start,wave.end).map(p=>p.days),[1,2])
  assert.deepEqual(splitPeriods('2028-02-28','2028-03-01').map(p=>p.days),[2,1])
  assert.deepEqual(inspectActivity(source,a).errors,[])
  const partialBudget = { ...a, target:8 }
  assert.deepEqual(inspectActivity(source,partialBudget).budget,{ assigned:6, remaining:2, over:false, missing:0 })
  const partial = updateActivity(source,partialBudget,'publish')
  assert.equal(readBackup(JSON.stringify(partial)).activityPlans[0].target,8)
  const overBudget = { ...a, target:5 }
  assert.equal(updateActivity(source,overBudget).activityPlans[0].target,5)
  assert.throws(()=>updateActivity(source,overBudget,'publish'),/超过活动总目标/)
  assert.throws(()=>updateActivity(source,{...a,target:0},'publish'),/超过活动总目标/)
  assert.deepEqual(inspectActivity(source,{...a,target:8,waves:[wave,{...second,target:null}]}).budget,
    { assigned:4, remaining:4, over:false, missing:1 })
  assert.throws(()=>updateActivity(source,{...a,waves:[{...wave,splits:{'2026-12':40,'2027-01':50}}]},'publish'),/100%/)
  assert.throws(()=>updateActivity(source,{...a,waves:[{...wave,target:1}]},'publish'),/超过/)
  const posted = updateActivity(draft,a,'publish','2026-12-01T00:00:00Z')
  assert.deepEqual(readBackup(JSON.stringify(posted)),posted)
  const blocks = savedActivityBlocks(posted)
  assert.deepEqual(blocks.map(b=>[b.period,b.channel,b.scenario,Math.round(b.nso),b.lines[0].product.id]),
    [['2026-12','Makeup','extra',1000,'a'],['2027-01','Makeup','extra',2000,'a'],
      ['2026-12','KOL','base',250,'a'],['2027-01','KOL','base',750,'a']])
  const savedAgain = updateActivity(posted,{...a,name:'编辑草稿'})
  assert.deepEqual(savedActivityBlocks(savedAgain),blocks)
  const newPost = updateActivity(savedAgain,a,'publish')
  assert.equal(savedActivityBlocks(newPost).length,4)
  const jan = projections(newPost,null,{baseYear:2026,year:2027,includeMonthly:false})
  assert.equal(jan.blocks.Dec.length,0)
  assert.ok(Math.abs(jan.delivery.items[0].quantities[0]-137.5)<1e-8)
  assert.equal(savedActivityBlocks(updateActivity(newPost,a,'withdraw')).length,0)
})

test('彩妆工作预算、旧渠道和场景备份可共存', async () => {
  const { channelBudget } = await import('../src/activity-planning.js')
  const old = initialBook({ products })
  const mixed = { ...old, budgetByMonth:{ Nov:{ TTL:{base:5,extra:0},Makeup:{base:2,extra:0} } },
    plans:{...old.plans, Makeup:[{id:'m',kind:'single',ref:'a',role:'FG',scenario:'extra',qty:{},inputNso:{Nov:2}}]} }
  const posted = publishPlan(mixed,'2026-10-01T00:00:00Z')
  assert.deepEqual(readBackup(JSON.stringify(posted)),posted)
  assert.equal(channelBudget({base:2}),null)
  assert.equal(channelBudget({base:2,extra:0}),2)
  assert.equal(projections(posted).blocks.Nov[0].scenario,'extra')
  assert.equal(projections(posted).delivery.items[0].channels.get('Makeup')[10],100)
  assert.throws(()=>readBackup(JSON.stringify({...mixed,plans:{...mixed.plans,Makeup:[{...mixed.plans.Makeup[0],scenario:'bad'}]}})),/备份/)
  assert.throws(()=>readBackup(JSON.stringify({...mixed,activityPlans:[{id:'x',waves:null}]})),/备份/)
})

test('617 待入库按来源字段的包含关系汇总，总库存保留缺项，采购只用可用库存抵扣', () => {
  const incoming = { ' p100 ': { purchaseTwoDays: 3, transferPending: 5, purchasePending: 10 } }
  const raw = { date: '2026-11-01', available: { P100: 5 }, incoming }
  const snap = mode => read617Snapshots({ snapshots: [{ ...raw, inboundMode: mode }] })[0]
  const balance = snapshot => inboundBalance(snapshot.available.P100, snapshot.incoming.P100, snapshot.inboundMode)
  const included = snap('purchase-includes-near-term')
  assert.deepEqual([balance(included).pending, balance(included).total], [15, 20])
  assert.deepEqual([balance(snap('disjoint')).pending, balance(snap('disjoint')).total], [18, 23])
  assert.equal(balance(snap('unverified')).total, null)
  assert.equal(balance(snap('unverified')).missing, '口径待核')
  assert.equal(snap('future-mode').inboundMode, 'unverified')
  const absent = read617Snapshots({ snapshots: [{ date: raw.date, available: raw.available }] })[0]
  assert.equal(balance(absent).pending, null)
  assert.equal(balance(absent).missing, '待补分项')
  const partlyFilled = { purchaseTwoDays: null, transferPending: 2, purchasePending: 10 }
  assert.equal(inboundBalance(0, partlyFilled, 'disjoint').total, null)
  assert.equal(inboundBalance(0, partlyFilled, 'purchase-includes-near-term').total, 12)
  assert.equal(inboundBalance(null, partlyFilled, 'purchase-includes-near-term').total, null)
  assert.equal(inboundBalance(7, { purchaseTwoDays: 0, transferPending: 0, purchasePending: 0 }, 'unverified').total, 7)
  const plan = [{ channel: 'Store', lines: [{ role: 'FG', demand: 20,
    product: { omsCode: 'P100', shortName: '示例商品', gcode: '0010' } }] }]
  assert.equal(procurementRows(plan, included.available, included.date)[0].purchase, 15)
})

test('10.20 至 11.11 活动占用月预算，常规按互斥日期重算 SKU，其他渠道及场景保持原数', async () => {
  const {updateActivity} = await import('../src/activity-planning.js')
  const row = {id:'regular',kind:'single',role:'FG',ref:'a',qty:{},inputNso:{Oct:20,Nov:10}}
  const baseline = { ...initialBook({products,recipes:[recipe]}),planningYear:2026,
    plans:{Store:[row,{...row,id:'extra',scenario:'extra',inputNso:{Oct:3,Nov:7}}], KOL:[{...row,id:'kol'}]},
    budgetByMonth:{Oct:{Store:{base:30,extra:999},KOL:{base:999}}} }
  const original = publishPlan(baseline,'2026-10-01T00:00:00Z')
  const w = {id:'wave',name:'主波段',start:'2026-10-20',end:'2026-11-11',channel:'Store',scenario:'base',target:8,
    splits:{'2026-10':50,'2026-11':50}, allocations:[{id:'offer',kind:'bundle',ref:recipe.id,mode:'mob',value:75}]}
  const a={id:'campaign',name:'秋季',start:w.start,end:w.end,waves:[w]}
  const posted=updateActivity(original,a,'publish')
  const output=projections(readBackup(JSON.stringify(posted)))
  const groups = m => output.blocks[m].filter(b=>b.channel==='Store' && b.scenario==='base')
  assert.deepEqual(groups('Oct').map(b=>[b.periodStart,b.periodEnd,Math.round(b.nso)]),
    [['2026-10-01','2026-10-19',26000],['2026-10-20','2026-10-31',3000]])
  assert.deepEqual(groups('Nov').map(b=>[b.periodStart,b.periodEnd,Math.round(b.nso)]),
    [['2026-11-01','2026-11-11',3000],['2026-11-12','2026-11-30',6000]])
  for (const m of ['Oct','Nov']) {
    const g=output.groups[m][0]
    assert.equal(g.activityUnassigned,1)
    assert.equal(groups(m).reduce((s,b)=>s+b.nso/1000,0)+g.activityUnassigned,g.budget)
    assert.equal(groups(m).find(b=>b.activityId).lines.find(l=>l.role==='FOC').demand,150)
    for (const ch of ['extra','kol']) assert.equal(output.blocks[m].find(b=>b.id===ch).nso,projections(original).blocks[m].find(b=>b.id===ch).nso)
  }
  assert.equal(output.groups.Oct[0].source,'工作预算')
  assert.equal(output.groups.Nov[0].source,'已发布月销售额')
  assert.throws(()=>updateActivity(posted,{...a,id:'overlap'},'publish'),/波段日期重叠/)
  assert.throws(()=>updateActivity(original,{...a,waves:[{...w,target:70}]},'publish'),/超过月预算/)
  const old={...posted,activityPlans:posted.activityPlans.map(e=>({...e,published:{blocks:e.published.blocks,at:e.published.at}}))}
  assert.deepEqual(projections(readBackup(JSON.stringify(old))).blocks,projections(original).blocks)
  assert.deepEqual(projections(updateActivity(posted,a,'withdraw')).blocks,projections(original).blocks)
})

test('同月多个活动按档外天数分配常规金额，全月覆盖或缺少权重的余额留待分配', async () => {
  const {updateActivity} = await import('../src/activity-planning.js')
  const row={id:'ordinary',kind:'single',role:'FG',ref:'a',qty:{},inputNso:{Nov:30}}
  const source={...initialBook({products,store:[row]}),planningYear:2026,budgetByMonth:{Nov:{Store:{base:30}}}}
  const regular=publishPlan(source,'2026-10-01T00:00:00Z')
  const event=(id,start,end,target=3)=>({id,name:id,start,end,waves:[{id:'w',name:id,start,end,channel:'Store',scenario:'base',target,
    allocations:[{id:'s',kind:'single',ref:'a',mode:'amount',value:target}]}]})
  const first=event('前段','2026-11-03','2026-11-05'), second=event('后段','2026-11-11','2026-11-15',5)
  const revised=updateActivity(updateActivity(regular,first,'publish'),second,'publish')
  const blocks=projections(revised).blocks.Nov
  assert.deepEqual(blocks.map(b=>[b.periodStart.slice(-2),b.periodEnd.slice(-2),Math.round(b.nso)/1000]),
    [['01','02',2],['03','05',3],['06','10',5],['11','15',5],['16','30',15]])
  const all=projections(updateActivity(regular,event('整月','2026-11-01','2026-11-30'),'publish'))
  assert.equal(all.blocks.Nov.length,1)
  assert.equal(all.groups.Nov[0].unassigned,27)
  assert.match(all.groups.Nov[0].reason,/全月/)
  const noWeights=projections(updateActivity({...source,plans:{Store:[],KOL:[]}},first,'publish'))
  assert.equal(noWeights.blocks.Nov.length,1)
  assert.equal(noWeights.groups.Nov[0].unassigned,27)
  const fraction=publishPlan({...source,...applyMob(source,'Store','Nov',{target:30,shares:{ordinary:50}})},'2026-10-01T00:00:00Z')
  const partial=projections(updateActivity(fraction,first,'publish'))
  assert.equal(partial.groups.Nov[0].unassigned,13.5)
  assert.equal(partial.blocks.Nov.reduce((s,b)=>s+b.nso/1000,0),16.5)
  assert.throws(()=>updateActivity({...source,budgetByMonth:{}},first,'publish'),/工作预算/)
})

test('同一 P 码汇总后向上取整，正微量、真实小数和浮点整数边界能区分', async () => {
  const {ceilUnits,sumSkuUnits} = await import('../src/unit-count.js')
  assert.deepEqual([1660.49,3+Number.EPSILON*2,3.000000001,1e-16,0,-0.3,null,undefined].map(ceilUnits),
    [1661,3,4,1,0,0,null,null])
  assert.equal(sumSkuUnits([['P1',.24],['P1',.25],['P2',.1]],x=>x[0],x=>x[1]),2)
  assert.equal(sumSkuUnits([],x=>x[0],x=>x[1]),null)
  const line = demand=>({role:'FG',demand,product:{omsCode:'P1',shortName:'商品'}})
  const [row]=procurementRows([{channel:'KOL',lines:[line(1000.25),line(660.24)]}],{P1:4163},'2026-11-01')
  assert.deepEqual([row.kolBase,row.demand,row.remaining].map(ceilUnits),[1661,1661,1661])
  assert.equal(row.purchase,0)
  const [consumed]=procurementRows([{channel:'Store',lines:[line(10.000000000000002)]}],
    {P1:0},'2026-11-01',{actuals:{P1:10}})
  assert.equal(consumed.purchase,0)
})

import { initialOfferRevision, mergedProducts, prepareOffer } from '../src/unified-catalog.js'
import { allocationTarget } from '../src/activity-planning.js'

test('商品库按物理编码合并归档候选，编辑编码后仍保留同一实体', () => {
  const enrolled = [{...products[0],omsCode:'P001',catalogOriginSku:'P000'}]
  const history = [{omsCode:'p000'},{omsCode:' P001 '},{omsCode:'P002'},{omsCode:'p002'}]
  const merged = mergedProducts(enrolled, history)
  assert.equal(merged.length,2)
  assert.equal(merged[0].product,enrolled[0])
  assert.equal(merged[1].archive,history[2])
  assert.equal(enrolled.length,1)
})

test('机制修订可独立恢复，确认单个活动的完整组件后方可投入计划', () => {
  const offer = {id:'history-set',title:'测试组合',channel:'Store',price:'20',month:'2026-03',components:[
    {name:'正装',sku:products[0].omsCode,role:'FG',qty:'1',period:'共用'},
    {name:'赠品 A',sku:products[4].omsCode,role:'FOC',qty:1,period:'A'},
    {name:'赠品 B',sku:'待匹配',role:'FOC',qty:2,period:'B',share:'50%'},
  ]}
  const revision = initialOfferRevision(offer)
  assert.ok(prepareOffer(offer,revision,products).errors.length)
  revision.components.forEach(c=>{c.selected=true})
  const errors=prepareOffer(offer,revision,products).errors.join(' ')
  assert.match(errors,/不同活动/)
  assert.match(errors,/唯一 P 码/)
  assert.match(errors,/分支占比/)
  const revised=readBackup(JSON.stringify({...book,offerRevisions:{[offer.id]:revision}}))
  assert.equal(revised.recipes.length,book.recipes.length)
  assert.deepEqual(revised.offerRevisions[offer.id],JSON.parse(JSON.stringify(revision)))
  revision.components[2].selected=false
  const ready=prepareOffer(offer,revision,products)
  assert.deepEqual(ready.errors,[])
  assert.deepEqual(selectionIssues(ready.recipe,products),[])
  assert.deepEqual(ready.recipe.lines.map(c=>c.sku),[products[0].id,products[4].id])
  assert.throws(()=>readBackup(JSON.stringify({...book,offerRevisions:{bad:{}}})),/备份结构无效/)
})

test('渠道 MOB 使用唯一工作预算，已有半填场景不会回退旧目标', () => {
  const legacy={mobByChannel:{Store:{Nov:{target:86,shares:{}}}}}
  assert.deepEqual(allocationTarget(legacy,'Store','Nov'),{amount:86,legacy:true})
  const select = entry => allocationTarget({...legacy,budgetByMonth:{Nov:{Store:entry}}},'Store','Nov')
  assert.deepEqual(select({base:50}),{amount:null,legacy:false})
  assert.deepEqual(select({base:0,extra:0}),{amount:0,legacy:false})
  assert.deepEqual(select({base:70,extra:20}),{amount:90,legacy:false})
})

import { inspectSession, kolInventory, newKolSession, writeSession } from '../src/kol-workspace.js'
import { updateActivity } from '../src/activity-planning.js'
import { planCalendar } from '../src/workbench-1125.js'

const kolRecipe={...recipe,id:'kol-test-recipe',name:'测试双件套',variants:[],shares:{},lines:[
  {sku:'a',role:'FG',qty:1,group:''},{sku:'e',role:'FOC',qty:1,group:''}
]}
function kolFixture(){
  const row=(id,scenario='base')=>({id,kind:'bundle',ref:kolRecipe.id,name:'普通行 '+id,scenario,inputNso:{Dec:2},qty:{}})
  const base=initialBook({products,recipes:[kolRecipe]})
  return publishPlan({...base,planningYear:2026,plans:{Store:[row('store')],Makeup:[row('makeup')],KOL:[row('base'),row('extra','extra')]},
    budgetByMonth:{Dec:{KOL:{base:8,extra:2}}}},'2026-12-01T00:00:00Z')
}
function kolEvent(id,creator,date,sales,stock) {
  const s=newKolSession(date)
  return {...s,id,creator,status:'已确认',salesTarget:sales,stockTarget:stock,
    allocations:[{...s.allocations[0],ref:kolRecipe.id,value:100}]}
}
test('KOL 场次按合作目标占预算，备货独立计件，替换同场景活动和月机制且撤回可恢复',()=>{
  let b=kolFixture()
  const wave={id:'w',name:'波段',channel:'KOL',scenario:'base',target:2,start:'2026-12-20',end:'2026-12-20',
    allocations:[{id:'a',kind:'bundle',ref:kolRecipe.id,mode:'mob',value:100}]}
  b=updateActivity(b,{id:'old',name:'旧活动',start:wave.start,end:wave.end,waves:[wave]},'publish',undefined,2026)
  const projection=book=>projections(book,null,{baseYear:2026,year:2026})
  const original=projection(b).blocks.Dec
  const same=original.filter(x=>x.channel!=='KOL'||x.scenario==='extra')
  const draft=kolEvent('live1','示例达人','2026-12-10',2,2.205)
  const fgKey=keyedRecipeLines(kolRecipe)[0].key,giftKey=keyedRecipeLines(kolRecipe)[1].key
  draft.allocations[0].componentQty={[fgKey]:2,[giftKey]:3}
  const next=writeSession(b,draft,'publish',2026)
  const calendar=projection(next)
  assert.deepEqual(calendar.errors,[])
  const session=calendar.blocks.Dec.find(b=>b.kolSessionId)
  assert.equal(session.nso,2000)
  assert.equal(session.stockValue,2205)
  assert.equal(session.n,111)
  assert.equal(session.lines[0].demand,222)
  assert.equal(session.lines[0].salesRevenue,2000)
  assert.equal(session.lines[1].demand,333)
  assert.deepEqual(kolRecipe.lines.map(l=>l.qty),[1,1])
  assert.deepEqual(calendar.blocks.Dec.filter(x=>x.channel!=='KOL'||x.scenario==='extra').map(b=>[b.id,b.n,b.nso]),same.map(b=>[b.id,b.n,b.nso]))
  assert.equal(calendar.blocks.Dec.filter(b=>b.channel==='KOL' && b.scenario==='base').length,1)
  const group=calendar.kolGroups.Dec[0]
  assert.deepEqual([group.budget,group.reserved,group.remaining],[8,2,6])
  const second=kolEvent('live2','乙','2026-12-10',6.01,1)
  assert.throws(()=>writeSession(next,second,'publish',2026),/超过月预算/)
  const changed={...draft,stockTarget:1.8,actualSales:2.4,allocations:[{...draft.allocations[0],preparedSets:111,soldSets:100}]}
  const saved=writeSession(next,changed,'draft',2026)
  assert.equal(projection(saved).blocks.Dec.find(b=>b.kolSessionId).stockValue,2205)
  const updated=writeSession(saved,changed,'publish',2026)
  assert.equal(updated.kolSessions[0].published.blocks[0].n,90)
  assert.deepEqual(readBackup(JSON.stringify(updated)).kolSessions,updated.kolSessions)
  const reverted=writeSession(updated,changed,'withdraw',2026)
  assert.deepEqual(projection(reverted).blocks.Dec,original)
})
test('达人库存同P码全池扣一次，日期窗前场次占用、同日已播和达人筛选能分别核对',()=>{
  let b=kolFixture()
  for (const [i,day,qty,status] of [[0,'09',10,'已播'],[1,'10',5,'已播'],[2,'11',18,'已确认'],[3,'12',12,'已确认']]) {
    const event={...kolEvent('s'+i,i%2?'达人乙':'达人甲','2026-12-'+day,0.1,qty*0.02),status}
    b=writeSession(b,event,'publish',2026)
  }
  const sku=products[0].omsCode
  b={...b,kolStockByDate:{'2026-12-10':{[sku]:{allocated:40,used:15}}}}
  const rows=(from,to,creator,date='2026-12-10')=>kolInventory(b,from,to,creator,date).find(r=>r.sku===sku)
  const row=rows('2026-12-09','2026-12-13','达人甲')
  assert.deepEqual([row.demand,row.creatorDemand,row.remainingDemand,row.balance,row.gap],[45,28,30,25,5])
  const later=rows('2026-12-12','2026-12-13','达人乙')
  assert.deepEqual([later.priorReserved,later.demand,later.remainingDemand,later.gap],[18,12,12,5])
  assert.equal(rows('2026-12-09','2026-12-13','','2026-12-08').gap,null)
  assert.equal(kolInventory(b,'2026-12-09','2026-12-13','','2026-12-10').find(r=>r.sku===products[4].omsCode).balance,null)
  assert.deepEqual(readBackup(JSON.stringify(b)).kolStockByDate,b.kolStockByDate)
})
test('KOL 草稿与实际保留缺值，额外备货、合作零销售、机制金额与比例均独立校验',()=>{
  const b=kolFixture(), s=kolEvent('s','甲','2026-12-10',2,3)
  s.allocations=[{...s.allocations[0],id:'a',mode:'amount',value:1.5},{...s.allocations[0],id:'b',value:25}]
  const preview=inspectSession(b,s)
  assert.deepEqual(preview.errors,[])
  assert.deepEqual(preview.rows.map(r=>[r.salesAmount,r.stockAmount,r.sets]),[[1.5,2.25,113],[0.5,0.75,38]])
  const saved=writeSession(b,s,'draft',2026)
  assert.equal(saved.kolSessions[0].actualSales,null)
  assert.equal(saved.kolSessions[0].allocations[0].soldSets,null)
  assert.equal(planCalendar(saved,{year:2026,baseYear:2026}).blocks.Dec.some(b=>b.kolSessionId),false)
  assert.throws(()=>writeSession(b,{...s,allocations:[{...s.allocations[0],preparedSets:1,soldSets:2}]},'draft',2026),/超过实备/)
  assert.throws(()=>writeSession(b,{...s,allocations:[s.allocations[0]]},'publish',2026),/100%/)
})

test('KOL 每个场次同一P码同用途汇总取整后交付，两场各0.4件备2件，合作金额保持原值',()=>{
  const fractional={...kolRecipe,variants:[{id:'first',name:'甲',share:40},{id:'other',name:'乙',share:60}],
    lines:[{sku:'a',role:'FG',qty:1,group:''},{sku:'e',role:'FOC',qty:1,group:'first'}]}
  let source={...kolFixture(),recipes:[fractional]}
  const create=id=>kolEvent(id,'达人'+id,'2026-12-10',0.031,0.02)
  for (const id of ['one','two']) source=writeSession(source,create(id),'publish',2026)
  const projected=projections(source,null,{year:2026,baseYear:2026})
  const sessions=projected.blocks.Dec.filter(b=>b.kolSessionId)
  assert.deepEqual(sessions.map(b=>b.lines.find(l=>l.role==='FOC').demand),[1,1])
  assert.deepEqual(sessions.map(b=>b.nso),[31,31])
  assert.deepEqual(sessions.map(b=>b.lines.find(l=>l.role==='FG').salesRevenue),[31,31])
  assert.ok(sessions.every(b=>Math.abs(b.lines.find(l=>l.role==='FOC').salesDemand-.62)<1e-10))
  const sku=products[4].omsCode
  assert.equal(kolInventory(source,'2026-12-10','2026-12-10','','2026-12-10').find(r=>r.sku===sku).demand,2)
  assert.equal(procurementRows(sessions,{},'').find(r=>r.sku===sku).kolBase,2)
  const multi=create('duplicate')
  multi.allocations=[{...multi.allocations[0],id:'A',value:50},{...multi.allocations[0],id:'B',value:50}]
  const sameSession=inspectSession(source,multi)
  assert.deepEqual(sameSession.errors,[])
  assert.deepEqual(sameSession.blocks.map(b=>b.lines.find(l=>l.role==='FOC').demand),[1,0])
  assert.equal(sameSession.blocks.reduce((sum,b)=>sum+b.nso,0),31)
})
