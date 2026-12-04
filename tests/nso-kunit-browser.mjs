import { month1125, openSource1125 } from './1125-test-navigation.mjs'
import assert from 'node:assert/strict'
import { mkdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import JSZip from 'jszip'
import { products, recipe } from './workbench-1125-fixture.mjs'
import { workspaceKey } from '../src/workbench-1125.js'
import { measure } from './visual-system.mjs'

// NSO 千元专项浏览器验收：旧版元值迁入提示、1721/1800 点例显示 956、
// 草稿不改上次运行快照、双渠道合计、0 与空、保存刷新。
export async function verifyNsoKunit(browser, base) {
  const shots = process.env.FCST_1125_SHOTS
  const context = await browser.newContext()
  const errors = []
  // 点例 RSP 1800：FG 商品价同步为 1800，否则机制检查“FG 金额与父行 RSP 不一致”挡住合计。
  const priced = products.map((p) => (p.id === 'a' ? { ...p, rrp: 1800 } : p))
  const legacyRow = (id, inputNso, row) => ({
    id,
    kind: 'bundle',
    ref: recipe.id,
    name: recipe.name,
    row,
    label: '框架',
    inputMode: 'nso',
    inputNso,
    qty: {},
  })
  await context.route('**/data/*.local.json', (route) =>
    route.fulfill({
      json: route.request().url().includes('workbench-1125.local.json')
        ? { products: priced, recipes: [recipe], store: [] }
        : {},
    }),
  )
  // 旧版工作区（无 nsoInputUnit）：Store Jan 1721 已是千元值；KOL Feb 1721000 是旧版元值。
  await context.addInitScript(
    ({ key, saved }) => {
      if (localStorage.getItem(key) === null)
        localStorage.setItem(key, JSON.stringify(saved))
    },
    {
      key: workspaceKey,
      saved: {
        version: 1,
        products: priced,
        recipes: [{ ...recipe, rsp: 1800 }],
        plans: {
          Store: [legacyRow('old-store', { Jan: 1721 }, 'A1')],
          KOL: [legacyRow('old-kol', { Feb: 1721000 }, 'B2')],
        },
        reference: {},
        pending: [],
        savedAt: '2026-11-20T08:00:00.000Z',
      },
    },
  )
  const page = await context.newPage()
  page.setDefaultTimeout(6000)
  page.on('pageerror', (err) => errors.push(err.message))
  const nav = async (name) => {
    await page.locator('.wb1125').waitFor()
    const target = () =>
      page.locator('nav:visible').getByRole('button', { name, exact: true })
    if (!(await target().count()))
      await page.getByRole('button', { name: '打开导航' }).click()
    await target().click()
  }
  const tab = (name) =>
    page.getByRole('tab', { name: new RegExp('^' + name) }).click()
  const run = page.getByRole('button', { name: '运行全部计划', exact: true })
  const book = () =>
    page.evaluate((k) => JSON.parse(localStorage.getItem(k)), workspaceKey)
  const store = page.locator('[data-plan="old-store"]')
  const kol = page.locator('[data-plan="old-kol"]')
  const qty = (row, month) => row.getByLabel(month + ' 已发布销售量')
  const exact = String(1721000 / 1800)

  // 1) 旧版迁入：原数保留并打标，运行前提示汇总两个渠道，不代填、不自动运行。
  await page.goto(base + '/?version=1125')
  const review = page.locator('p.review-nso[role=status]')
  assert.match(
    await review.innerText(),
    /旧版 NSO 原数已保留。请核对 Store／KOL 的月度输入，原来按元填写的值请换成千元，已经按千元填写的可直接运行。/,
  )
  assert.match(await review.innerText(), /Store · 示例机制；KOL · 示例机制/)
  assert.equal(await store.getByLabel('Jan NSO（千元）').inputValue(), '1721')
  assert.equal((await book()).plans.Store[0].reviewNsoUnit, true)
  assert.equal((await book()).plans.KOL[0].reviewNsoUnit, true)
  assert.equal((await book()).planRun, undefined)

  // 2) 表头与行标签标明单位：RSP（元）、NSO 千元。
  const head = await page.locator('.finance-sheet thead').innerText()
  assert.match(head, /RSP\s+元/)
  assert.match(head, /全年合计/)
  assert.equal(
    await page.locator('tfoot th').first().textContent(),
    'NSO Total 千元',
  )
  assert.match(await store.locator('.nso-type .metric-name').innerText(), /NSO/)
  assert.match(
    await store.locator('.nso-type .metric-name').innerText(),
    /千元/,
  )
  if (shots) {
    await mkdir(shots, { recursive: true })
    await page.setViewportSize({ width: 1440, height: 960 })
    const info = await page.evaluate(measure)
    assert.equal(info.document, info.viewport, '旧值提示无整页溢出')
    assert.ok(
      Math.min(info.minima.text, info.minima.numbers) >= 4.5,
      JSON.stringify({ minima: info.minima, smallest: info.smallest }),
    )
    await page.screenshot({
      path: join(shots, 'case-nso-review-notice.png'),
      animations: 'disabled',
    })
  }

  // 3) 只改旧元值行：KOL Feb 1721000 元 → 1721 千元；未运行前提示保留。
  await tab('KOL')
  assert.equal(await kol.getByLabel('Feb NSO（千元）').inputValue(), '1721000')
  await kol.getByLabel('Feb NSO（千元）').fill('1721')
  assert.equal(await review.count(), 1)
  await tab('Store')
  assert.equal(await store.getByLabel('Jan NSO（千元）').inputValue(), '1721')

  // 4) 运行：1721 千元 / RSP 1800 元 = 956.111… 件，显示千分位整数 956。
  await run.click()
  assert.equal(await review.count(), 0)
  assert.equal(await qty(store, 'Jan').innerText(), '956')
  // 表内显示整数，悬停、存储和 data-demand 保留全精度。
  assert.equal(await qty(store, 'Jan').getAttribute('title'), exact)
  assert.equal((await book()).planRun.plans.Store[0].qty.Jan, 1721000 / 1800)
  // 行内年度列与表尾合计：NSO 直接加千元原值，正装先加原数再取整。
  assert.deepEqual(await store.locator('td.year-cell').allTextContents(), [
    '1,721',
    '956',
  ])
  const feet = page.locator('.finance-sheet tfoot tr')
  assert.equal(await feet.nth(0).locator('td').nth(0).innerText(), '1,721')
  assert.equal(await feet.nth(0).locator('td').nth(12).innerText(), '1,721')
  assert.equal(await feet.nth(1).locator('td').nth(0).innerText(), '956')
  assert.equal(await feet.nth(1).locator('td').nth(12).innerText(), '956')

  // 5) 全精度传到分月明细：需求属性保留原数，NSO（元）列精确到元。
  await store.locator('.plan-link').click()
  await store.getByRole('button', { name: '查看分月明细' }).click()
  await month1125(page, 'Jan').click()
  assert.equal(
    await page.locator('[data-demand]').first().getAttribute('data-demand'),
    exact,
  )
  await openSource1125(page)
  const parent = await page.locator('.wb-parent').first().innerText()
  assert.match(parent, /956/)
  assert.doesNotMatch(parent, /956\.111111/)
  assert.match(parent, /1,721,000/)

  // 6) 三表导出为全精度原值（FG 表 O5=Jan 件数、CN5=Jan NSO 元）。
  await nav('交付')
  const exportPromise = page.waitForEvent('download')
  await page
    .getByRole('button', { name: '导出三表值快照', exact: true })
    .click()
  const xlsx = await JSZip.loadAsync(
    await readFile(await (await exportPromise).path()),
  )
  const fg = await xlsx.file('xl/worksheets/sheet3.xml').async('string')
  const cell = (ref) =>
    Number(fg.match(new RegExp('<c r="' + ref + '"[^>]*><v>([^<]+)</v>'))?.[1])
  assert.ok(Math.abs(cell('O5') - 1721000 / 1800) < 1e-9, 'FG Jan 件数全精度')
  assert.equal(cell('CN5'), 1721000)

  // 7) 新建草稿不改上次运行快照，重新运行后才更新。
  await nav('预测总表')
  await store.getByLabel('Jan NSO（千元）').fill('3000')
  assert.equal(await qty(store, 'Jan').innerText(), '956')
  assert.equal((await book()).planRun.plans.Store[0].qty.Jan, 1721000 / 1800)
  assert.match(
    await page.locator('.mast .status').getAttribute('title'),
    /总表已修改，待重新运行/,
  )
  await run.click()
  assert.equal(await qty(store, 'Jan').innerText(), '1,667')
  assert.equal((await book()).planRun.plans.Store[0].qty.Jan, 3000000 / 1800)

  // 8) 0 是有效输入、空是未填；保存后刷新仍在。
  await store.getByLabel('Mar NSO（千元）').fill('0')
  await run.click()
  assert.equal(await qty(store, 'Mar').innerText(), '0')
  assert.equal(await qty(store, 'Apr').innerText(), '')
  const saved = await book()
  assert.equal(saved.plans.Store[0].inputNso.Mar, 0)
  assert.ok(!('Apr' in saved.plans.Store[0].inputNso))
  await page.reload()
  assert.equal((await book()).plans.Store[0].inputNso.Jan, 3000)
  assert.equal(await qty(store, 'Jan').innerText(), '1,667')

  // 9) 双渠道：KOL Feb 1721 千元同样运行出 956，合计直接加千元原值。
  await tab('KOL')
  assert.equal(await qty(kol, 'Feb').innerText(), '956')
  const kfeet = page.locator('.finance-sheet tfoot tr')
  assert.equal(await kfeet.nth(0).locator('td').nth(1).innerText(), '1,721')
  assert.equal(await kfeet.nth(1).locator('td').nth(1).innerText(), '956')

  // 10) 截图证据：956 与千元表头，1440 亮 / 1080 矮窗暗。
  if (shots) {
    await tab('Store')
    for (const [width, theme] of [
      [1440, 'light'],
      [1080, 'dark'],
    ]) {
      await page.setViewportSize({ width, height: width === 1080 ? 600 : 960 })
      if ((await page.locator('html').getAttribute('data-theme')) !== theme)
        await page
          .getByRole('button', {
            name: theme === 'dark' ? '切换暗色' : '切换亮色',
            exact: true,
          })
          .click()
      const info = await page.evaluate(measure)
      assert.equal(info.document, info.viewport, '千元点例无整页溢出 ' + width)
      assert.ok(
        Math.min(info.minima.text, info.minima.numbers) >= 4.5,
        JSON.stringify({ minima: info.minima, smallest: info.smallest }),
      )
      await page.screenshot({
        path: join(shots, 'case-nso-kunit-' + theme + '-' + width + '.png'),
        animations: 'disabled',
      })
    }
  }
  assert.deepEqual(errors, [])
  await context.close()
}
