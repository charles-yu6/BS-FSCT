import { ceilUnits } from '../src/unit-count.js'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { calculate, monthData, months } from '../src/model.js'
import { deliveryModel, layouts, sheetDisplayTotals } from '../src/delivery-model.js'

const real = !!process.env.FCST_REPLICATION_LIVE
const shots = process.env.FCST_REPLICATION_SHOTS
const original = process.env.FCST_SOURCE_XLSX
const base = process.env.FCST_URL || 'http://127.0.0.1:5173'
const root = new URL('../data/', import.meta.url)
const read = async (file) => JSON.parse(await readFile(new URL(file, root)))
function fixture() {
  const id = 'sample',
    component = {
      id: '0',
      category: 'FG',
      sku: 'DEMO',
      name: '示例商品',
      qty: null,
      price: null,
      variant: '',
    }
  const bundle = {
    id,
    name: '示例套组',
    channel: 'Store',
    kind: '套组',
    components: [component],
    variants: [],
    rsp: 13,
    monthly: {
      Jan: {
        rsp: 13,
        headers: [4],
        conflicts: [],
        lines: [[0, 0, 2, 0.6, 5, component.name]],
      },
      Jun: {
        rsp: 13,
        headers: [7],
        conflicts: [],
        lines: [[0, 0, 1, 0.7, 5, component.name]],
      },
    },
  }
  const rows = (dataset) =>
    ['mapped', 'missing'].map((status, i) => ({
      id: dataset + i,
      bundleId: i ? '' : id,
      rsp: 13,
      nso: months.map((_, m) => ([0, 5].includes(m) ? 31 : '')),
      account: '主号',
      kind: '套组',
      memo: '',
      source: {
        number: 4 + i,
        role: 'product',
        dataset,
        channel: 'Store',
        name: i ? '待映射示例' : bundle.name,
        marks: {},
        spans: { B: 1, C: 1 },
        replication: {
          status,
          id: i ? '' : id,
          basis: 'RSP',
          candidates: i ? [] : [id],
        },
      },
    }))
  return {
    library: [bundle],
    plans: { store: rows('store'), kol: rows('kol') },
  }
}
const pack = real ? await read('mechanisms.local.json') : fixture()
const catalogue = real
  ? await read('delivery.local.json')
  : { POSM: { rows: [] }, FOC: { rows: [] }, FG: { rows: [] } }
const browser = await chromium.launch({ channel: 'chrome', headless: !shots })
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const errors = []
  page.on('pageerror', (err) => errors.push(err.message))
  if (!real) {
    await page.route('**/data/seed.local.json', (r) => r.fulfill({ json: [] }))
    await page.route('**/data/bb.local.json', (r) =>
      r.fulfill({ json: { rows: [] } }),
    )
    await page.route('**/data/mechanisms.local.json', (r) =>
      r.fulfill({ json: pack }),
    )
    await page.route('**/data/delivery.local.json', (r) =>
      r.fulfill({ json: catalogue }),
    )
  }
  const click = (name) =>
    page.getByRole('button', { name, exact: true }).click()
  const menu = () => page.getByLabel('更多', { exact: true }).click()
  async function capture(name, grid = false) {
    if (!shots) return
    await mkdir(shots, { recursive: true })
    // Keep the actual computed screen, conceal private SKU/name and numeric inputs on the evidence image.
    const hidden = grid
      ? '.delivery-row .delivery-cell:not([title="TOTAL"], [title="FG"], [title="FOC"], [title="POSM1"]), .delivery-extra td'
      : '.finance-sheet .pick, .finance-sheet input, .finance-sheet .cell-value, .finance-sheet .unit-type td, .finance-sheet td[data-year], .finance-sheet tfoot td'
    await page.screenshot({
      path: join(shots, '15-rep-' + name + '.png'),
      style:
        hidden +
        '{-webkit-text-security:disc!important;}',
      animations: 'disabled',
    })
  }
  await page.goto(base + '/?version=2', { waitUntil: 'networkidle' })
  const draft = await page.evaluate(() =>
    localStorage.getItem('fcst-workbench-v2-local'),
  )
  await menu()
  await click('从源表复算')
  await page.waitForURL('**/*source=workbook*')
  for (const dataset of ['store', 'kol']) {
    if (dataset === 'kol') {
      await menu()
      await click('切换至 KOL')
      assert.equal(await page.locator('.product-row').count(), 0)
      await page.getByLabel('显示历史 KOL BB').check()
    }
    await click('运行')
    const rows = pack.plans[dataset],
      run = calculate(rows, pack.library)
    const model = deliveryModel(run, {}, catalogue, rows)
    const saved = await page.evaluate(() =>
      JSON.parse(localStorage.getItem('fcst-workbench-v2-replication')),
    )
    const plan = dataset === 'store' ? saved : saved.kol
    assert.equal(plan.run.length, rows.length)
    for (const b of plan.run.filter((b) => !b.bundle))
      assert.ok(b.units.every((u) => u === null))
    if (dataset === 'store') {
      await capture('mapped-plan')
      await page.locator('.filter-chip').click()
      assert.equal(await page.locator('.product-row .is-mapped').count(), 0)
      assert.ok((await page.locator('.product-row').count()) > 0)
      await capture('pending')
      await page.locator('.filter-chip').click()
      await page.locator('.catalog-fold > summary').click()
      await page
        .getByRole('button', { name: /查看月度参数/ })
        .first()
        .click()
      await page.getByRole('dialog').getByRole('combobox').selectOption('Jun')
      await page.keyboard.press('Escape')
    }
    await click('分月明细')
    await click('Jun')
    const expected = monthData(run, 'Jun', {}).blocks.flatMap((b) =>
      b.lines.map((l) => ceilUnits(l.demand)),
    )
    const values = await page
      .locator('td.demand')
      .evaluateAll((list) =>
        list.map((el) => (el.title === '' ? null : Number(el.title))),
      )
    assert.deepEqual(values, expected)
    for (const [name, spec] of Object.entries(layouts)) {
      await click(name)
      await page.getByRole('grid').waitFor()
      const june = spec.columns.find(
        (c) =>
          c.group?.channel === 'all' &&
          c.group.metric === 'qty' &&
          c.label?.replace(/^27 /, '') === 'Jun',
      )
      const total = sheetDisplayTotals(spec, model.sheets[name])[june.i]
      const grid = page.getByRole('grid')
      if (june.i >= Number(spec.freeze.xSplit)) {
        const x = spec.columns
          .slice(Number(spec.freeze.xSplit), june.i)
          .reduce(
            (v, c) =>
              v + (c.label ? Math.max(64, Math.round(c.width * 7 + 8)) : 16),
            0,
          )
        await grid.evaluate(async (el, left) => {
          el.scrollLeft = left
          await new Promise((done) =>
            requestAnimationFrame(() => requestAnimationFrame(done)),
          )
        }, x)
      }
      const cell =
        june.i < Number(spec.freeze.xSplit)
          ? grid
              .locator('.delivery-row.total .key-strip [role=gridcell]')
              .nth(june.i)
          : grid.locator(
              '.delivery-row.total [data-column="' + june.letter + '"]',
            )
      if (total != null)
        assert.equal(Number(await cell.getAttribute('title')), total)
      if (real && dataset === 'store' && shots && june.i < Number(spec.freeze.xSplit)) {
        await grid.locator('.delivery-key-scroll').evaluate(async (el, index) => {
          const header = el.querySelectorAll('[role=columnheader]')[index]
          const left = header.getBoundingClientRect().left - el.getBoundingClientRect().left
          el.scrollLeft += left - el.clientWidth / 2
          await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
        }, june.i)
      }
      if (real && dataset === 'store')
        await capture(name.toLowerCase() + '-jun', true)
    }
    if (original && real) {
      const pending = page.waitForEvent('download')
      await click('导出 3 张表')
      const download = await pending
      execFileSync(
        'python3',
        [
          '-m',
          'scripts.verify_delivery',
          original,
          await download.path(),
          '--dataset',
          'source-' + dataset,
        ],
        { stdio: 'inherit' },
      )
    }
  }
  await page.reload({ waitUntil: 'networkidle' })
  assert.equal(await page.getByLabel('显示历史 KOL BB').isChecked(), false)
  await page.getByLabel('显示历史 KOL BB').check()
  await page.getByRole('button', { name: '分月明细', exact: true }).click()
  await click('预测总表')
  const mapped = page.locator('.product-row').filter({ has: page.locator('.is-mapped') }).first()
  const rowId = await mapped.getAttribute('data-plan-row')
  const price = mapped.locator('input[data-col="0"]')
  await price.fill(String(Number(await price.inputValue()) + 1))
  await page.locator('[data-plan-row="' + rowId + '"] [aria-label="待映射 · RSP 已更改"]').waitFor()
  await menu()
  await click('返回工作草案')
  assert.equal(
    await page.evaluate(() => localStorage.getItem('fcst-workbench-v2-local')),
    draft,
  )
  assert.deepEqual(errors, [])
  console.log(
    'PASS · source-derived Store/KOL plans, monthly recipe editor, blank unbound rows, delivery totals, persistence and draft isolation',
  )
} finally {
  await browser.close()
}
