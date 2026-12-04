import assert from 'node:assert/strict'
import { products, recipe } from './workbench-1125-fixture.mjs'
import { workspaceKey } from '../src/workbench-1125.js'

// B5 版画与印刷序列移植验收：六入口场景、侧栏打样、运行失败定位与修复、
// 亮暗主题、1080px 无整页横向溢出。
export async function verifyPressScenes(browser, base) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
  })
  const errors = []
  try {
    const row = { id: 'test-plan', kind: 'bundle', ref: recipe.id, name: recipe.name, qty: {}, inputNso: { Jan: 2 } }
    const noRecipe = { id: 'missing', name: '示例待补机制', kind: 'bundle', ref: '', qty: {}, inputNso: { Jan: 1 } }
    await context.route('**/data/workbench-1125.local.json', (route) =>
      route.fulfill({ json: { products, recipes: [recipe] } }))
    await context.route('**/data/*.local.json', (route) => route.fulfill({ json: {} }))
    await context.addInitScript(({ key, saved }) => {
      if (localStorage.getItem(key) === null) localStorage.setItem(key, JSON.stringify(saved))
    }, { key: workspaceKey, saved: {
      version: 1, products, recipes: [recipe], plans: { Store: [row], KOL: [noRecipe] },
      reference: {}, pending: [], savedAt: '2026-02-01T12:00:00Z',
    } })
    const page = await context.newPage()
    page.on('pageerror', (e) => errors.push(e.message))
    const nav = (name) => page.locator('nav').getByRole('button', { name, exact: true })
    await page.goto(base + '/?version=1125', { waitUntil: 'networkidle' })
    await page.getByRole('heading', { name: '预测总表', exact: true }).waitFor()

    // 六个入口各自亮出自己的版画场景。
    const scenes = { 预测总表: 'plan', 分月明细: 'monthly', 看板: 'board', 交付: 'delivery', 机制拼法: 'recipes', 商品数据源: 'products' }
    for (const [tab, scene] of Object.entries(scenes)) {
      await nav(tab).click()
      const art = page.locator('.press-art[data-scene="' + scene + '"]')
      await art.waitFor()
      assert.equal(await art.getAttribute('hidden'), null, tab + ' scene visible')
      assert.equal(await page.locator('.press-art:not([hidden])').count(), 1, tab + ' only one scene')
    }
    await page.locator('.side-foot .proof-print').waitFor()

    // 运行失败：错误格定位 + 内联原因，两渠道已运行结果不动。
    const before = await page.evaluate((key) => JSON.parse(localStorage.getItem(key)).planRun, workspaceKey)
    await nav('预测总表').click()
    await page.getByRole('tab', { name: /^KOL/ }).click()
    await page
      .getByRole('button', { name: '运行全部计划', exact: true })
      .click()
    const planError = page.locator('.plan-error')
    await planError.waitFor()
    assert.match(await planError.innerText(), /选择机制/)
    const invalid = page.locator('input[aria-invalid="true"]')
    assert.ok((await invalid.count()) >= 1, 'error cell marked')
    assert.match(await page.locator('.mast .status').innerText(), /待运行|失败/)
    const after = await page.evaluate((key) => JSON.parse(localStorage.getItem(key)).planRun, workspaceKey)
    assert.deepEqual(after, before, '失败不改已发布快照')

    // 修好 KOL 行后运行成功。
    await page.getByLabel('计划行选品 · 示例待补机制', { exact: true }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByLabel('可用机制', { exact: true }).selectOption('manual')
    await dialog.getByRole('button', { name: '应用到计划', exact: true }).click()
    await page
      .getByRole('button', { name: '运行全部计划', exact: true })
      .click()
    await page.locator('.mast .status').filter({ hasText: '已运行' }).waitFor()
    assert.equal(await page.locator('.plan-error').count(), 0)

    // 亮暗主题下版画仍在。
    await page.getByRole('button', { name: '切换暗色', exact: true }).click()
    assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark')
    assert.equal(await page.locator('.press-art:not([hidden])').count(), 1)
    await page.getByRole('button', { name: '切换亮色', exact: true }).click()

    // 1080px：无整页横向溢出。
    await page.setViewportSize({ width: 1080, height: 600 })
    await page.evaluate(() => new Promise(requestAnimationFrame))
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    assert.ok(overflow <= 1, 'no page-level horizontal overflow at 1080px, got ' + overflow)

    assert.deepEqual(errors, [])
  } finally {
    await context.close()
  }
  console.log('PASS · 版画六场景/打样侧栏/失败定位修复/亮暗主题/1080px 无整页溢出')
}
