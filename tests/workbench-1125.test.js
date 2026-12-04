import assert from 'node:assert/strict'
import test from 'node:test'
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
test('件数显示：全精度原值只在显示时舍入为千分位整数，空值显示 —', () => {
  // 补充材料点例：FG 3927.2、FOC 956.111111、POSM1 15486.8
  assert.equal(formatQty(3927.2), '3,927')
  assert.equal(formatQty(956.111111), '956')
  assert.equal(formatQty(15486.8), '15,487')
  // 追加点例：756.6 / 629.4 / 2187.3 / 1407.8
  assert.equal(formatQty(756.6), '757')
  assert.equal(formatQty(629.4), '629')
  assert.equal(formatQty(2187.3), '2,187')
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
