import { newRow } from '../src/model.js'

const range = (first, last) => Array.from({ length: last - first + 1 }, (_, i) => first + i)
const pad = n => String(n).padStart(2, '0')

// Keep the plan row positions contractual but generate their contents independently of the workbooks.
function planBlock(account, first, last, kind, channel = 'Store') {
  return range(first, last).map(n => ({
    ...newRow(account, kind),
    id: 'demo-bb-' + n,
    source: {
      number: n, name: '示例计划位 ' + n, role: kind === '主推' ? 'reference' : 'product', channel,
      marks: {}, spans: { B: 1, C: 1 },
    },
  }))
}
const main = 'Y27 STORE1 主号'
const matrix = 'Y27 STORE2 矩阵号'
export const storeRows = [
  ...planBlock(main, 4, 14, '套组'), ...planBlock(main, 15, 19, '单品'),
  ...planBlock(matrix, 29, 39, '套组'), ...planBlock(matrix, 40, 44, '单品'),
  ...planBlock(matrix, 108, 109, '套组'), ...planBlock(matrix, 110, 111, '单品'),
]
storeRows[0].rsp = 7001.375
storeRows[0].nso[0] = 0
storeRows[0].source.marks.G = 'constant'

// These are source positions, independent of the app's account partitioning logic.
const historyBlocks = [
  [main, 4, 14, 19, 'Store'], [matrix, 22, 32, 37, 'Store'],
  ['Y27 KOL', 40, 46, 54, 'KOL'], ['Y27 KOL risk', 58, 64, 73, 'Risk'],
  ['Y27 KOL OPP', 75, 81, 95, 'KOL'],
]
export const kolRows = historyBlocks.flatMap(([account, first, lastSet, last, channel]) => [
  ...planBlock(account, first, lastSet, '套组', channel),
  ...planBlock(account, lastSet + 1, last, '单品', channel),
]).map(row => {
  row.id = 'demo-history-' + row.source.number
  row.source.dataset = 'kol'
  row.rsp = 11.875
  if (row.source.channel === 'Store') row.nso[0] = 2 * row.rsp
  else {
    row.inputMode = 'units'
    row.inputUnits = [2, ...Array(11).fill('')]
  }
  return row
})

// Large enough to exercise the full, scrollable picker. Identifiers exist only in this fixture.
export const offers = range(1, 160).map(n => ({
  row: n, gcode: String(990000 + n), dmdUnit: 'DEMO-D-' + n,
  omsCode: 'DEMO-OMS-' + n, cnCode: 'DEMO-CN-' + n, channel: 'Store',
  shortName: '示例单品 ' + pad(n), 类别: n % 3 === 0 ? '中小样' : '产品',
  rrp: n % 3 === 0 ? 2.375 : 6001.125,
}))

function component(offer, category, qn) {
  return { offerRow: offer.row, gcode: offer.gcode, category, qn, price: category === 'FOC' ? 0 : offer.rrp }
}
function baseBundle(n) {
  return { id: 'demo-set-' + n, name: '示例套组 ' + pad(n), channel: 'Store', rsp: offers[0].rrp }
}
export const selectable = range(1, 8).map(n => {
  const [a, b, gift] = offers.slice((n - 1) * 3, n * 3)
  return {
    ...baseBundle(n), selectable: true, reviewConfigurations: [],
    configurations: [{
      month: 'Jan', headerRow: 4, selectable: true,
      variants: [
        { recipeId: n + '-a', ratio: 70, components: [component(a, 'FG', 1), component(gift, 'POSM', 2)] },
        { recipeId: n + '-b', ratio: 30, components: [component(b, 'FG', 1), component(a, 'FOC', 1)] },
      ],
    }],
  }
})

export const unavailable = range(9, 32).map(n => {
  const missing = n % 2 ? ['示例缺件甲 ' + n, '示例缺件乙 ' + n] : []
  const issues = missing.length ? [] : ['配套待确认']
  const unresolved = missing.map((sourceName, i) => ({ row: i + 5, sourceName, issues: ['商品源无对应编码'] }))
  const bundle = {
    ...baseBundle(n), selectable: false, configurations: [],
    reviewConfigurations: [{
      month: 'Jan', headerRow: 4, issues, variants: [{ components: [], unresolved, issues: [] }],
    }],
  }
  if (n === 9) {
    // A stale approval cannot admit a configuration whose component code no longer matches the offer row.
    const [config] = selectable[0].configurations
    const [variant] = config.variants
    const stale = { ...variant.components[1], gcode: 'DEMO-UNLISTED' }
    bundle.selectable = true
    bundle.configurations = [{ ...config, variants: [{ ...variant, components: [variant.components[0], stale] }] }]
  }
  return { bundle, missing, issues }
})

export async function serveMeetingFixture(page) {
  const files = {
    'offer-source.local.json': { rows: offers },
    'recipes.local.json': { bundles: [...selectable, ...unavailable.map(x => x.bundle)] },
    'bb.local.json': { rows: [
      ...storeRows, ...planBlock(main, 3, 3, '主推'), ...planBlock(matrix, 47, 47, '主推'),
      ...planBlock('Y27 KOL', 48, 62, '套组', 'KOL'),
      ...planBlock('Y27 KOL risk', 66, 80, '套组', 'Risk'),
    ] },
    'kol-bb.local.json': { rows: kolRows },
    'seed.local.json': [],
    'delivery.local.json': { FG: { rows: [] }, FOC: { rows: [] }, POSM: { rows: [] } },
  }
  await page.route('**/data/*.local.json', route => {
    const name = new URL(route.request().url()).pathname.split('/').pop()
    return Object.hasOwn(files, name) ? route.fulfill({ json: files[name] }) : route.abort()
  })
}
