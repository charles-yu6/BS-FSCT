import assert from 'node:assert/strict'
import { products, recipe } from './workbench-1125-fixture.mjs'
import { workspaceKey } from '../src/workbench-1125.js'

// Exercise the grouped desktop/mobile navigation alongside a failed and corrected plan run.
export async function verifyPressScenes(browser, base) {
  const context = await browser.newContext({
    colorScheme: 'light',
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
    await page.getByRole('heading', { name: '目标计划', exact: true }).waitFor()

    const groups = [
      ['工作流程', ['目标计划','活动排期','月度需求','库存备货']],
      ['基础资料', ['商品库','机制库']],
      ['版本记录', ['历史版本']],
    ]
    for (const [section, destinations] of groups) {
      const group = page.getByRole('navigation', { name: section, exact: true })
      for (const tab of destinations) {
        const button = group.getByRole('button', { name: tab, exact: true })
        await button.click()
        await page.getByRole('heading', { level: 1, name: tab, exact: true }).waitFor()
        assert.equal(await button.getAttribute('aria-current'), 'page')
        assert.equal(await page.locator('nav button[aria-current="page"]').count(), 1)
      }
    }
    assert.equal(await page.getByRole('navigation', { name: '原始资料', exact: true }).count(), 0)

    // 运行失败：错误格定位 + 内联原因，两渠道已运行结果不动。
    const before = await page.evaluate((key) => JSON.parse(localStorage.getItem(key)).planRun, workspaceKey)
    await nav('目标计划').click()
    await page.getByRole('button',{name:'年度计划',exact:true}).click()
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

    await page.getByRole('button', { name: '切换暗色', exact: true }).click()
    await page.reload()
    await page.getByRole('heading', { level: 1, name: '目标计划', exact: true }).waitFor()
    assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark')
    assert.equal(await nav('目标计划').getAttribute('aria-current'), 'page')
    await page.getByRole('button', { name: '切换亮色', exact: true }).click()
    assert.equal(await page.locator('html').getAttribute('data-theme'), 'light')

    async function noOverflow(width) {
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
      assert.ok(overflow <= 1, 'no page-level horizontal overflow at ' + width + 'px, got ' + overflow)
    }
    await page.setViewportSize({ width: 1080, height: 600 })
    await noOverflow(1080)
    await page.setViewportSize({ width: 390, height: 844 })
    await page.getByRole('button', { name: '打开导航', exact: true }).click()
    const mobileNav = page.getByRole('dialog', { name: '页面导航' })
    await mobileNav.getByRole('navigation', { name: '工作流程' })
      .getByRole('button', { name: '库存备货', exact: true }).click()
    await page.getByRole('heading', { level: 1, name: '库存备货', exact: true }).waitFor()
    assert.equal(await mobileNav.count(), 0)
    await noOverflow(390)

    const backup = await page.evaluate(key => JSON.parse(localStorage.getItem(key)), workspaceKey)
    await page.route('**/data/forecast-preview.local.json', route => route.fulfill({ json: {
      backup, initialMonth: 'Nov', source: { title: '示例工作簿', sheets: [
        { id: 'sample', name: '计划示例', rows: 1, columns: 1, file: 'sample-sheet.json', hidden: false },
      ] },
    } }))
    await page.route('**/data/sample-sheet.json', route =>
      route.fulfill({ json: { rows: [[1, [[1, '示例标题']]]] } }))
    await page.goto(base + '/?case=cpb-nov')
    await page.getByRole('heading', { level: 1, name: '目标计划', exact: true }).waitFor()
    await page.getByRole('button', { name: '打开导航', exact: true }).click()
    await mobileNav.getByRole('navigation', { name:'版本记录' })
      .getByRole('button', { name:'历史版本', exact:true }).click()
    await page.getByRole('heading',{level:1,name:'历史版本',exact:true}).waitFor()
    await noOverflow(390)

    assert.deepEqual(errors, [])
  } finally {
    await context.close()
  }
  console.log('PASS · 分组导航/移动端版本记录/失败定位修复/亮暗主题/桌面与移动端无整页溢出')
}
