import { openSource1125 } from './1125-test-navigation.mjs'
// 1125 月份控件与三个结果页就近刷新（验收 msg_fc755667c717 的回归套件）：
// - 分月明细 / 看板：十二个等宽整格月份按钮铺满，无下拉；ArrowLeft/Right 循环、
//   Home/End 到两端，焦点跟随；1080px 仍平铺不横向滚动。
// - 分月明细 / 交付 / 看板：就近刷新只读取最近成功发布快照——不发布、不整页重载、
//   保留月份 / 类别 / 筛选 / 滚动与未运行草稿；覆盖编辑草稿后、运行后、失败后、
//   空态下另一页签发布四种场景。
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { products, recipe } from './workbench-1125-fixture.mjs'
import { workspaceKey } from '../src/workbench-1125.js'

export async function verifyMonthRefresh(browser, base, shotsDir) {
  if (shotsDir) await mkdir(shotsDir, { recursive: true })
  const row = {
    id: 'test-plan',
    kind: 'bundle',
    ref: recipe.id,
    name: recipe.name,
    qty: {},
    inputNso: { Jan: 2 },
  }
  const seed = (overrides = {}) => ({
    version: 1,
    products,
    recipes: [recipe],
    plans: { Store: [row], KOL: [] },
    reference: {},
    pending: [],
    savedAt: '2026-02-01T12:00:00Z',
    ...overrides,
  })
  const makePage = async (saved, viewport = { width: 1440, height: 960 }) => {
    const context = await browser.newContext({ viewport, colorScheme: 'light' })
    await context.route('**/data/*.local.json', (route) =>
      route.fulfill({
        json: route.request().url().includes('workbench-1125.local.json')
          ? { products, recipes: [recipe], store: [] }
          : {},
      }),
    )
    await context.addInitScript(
      ({ key, saved }) => {
        if (localStorage.getItem(key) === null)
          localStorage.setItem(key, JSON.stringify(saved))
      },
      { key: workspaceKey, saved },
    )
    const page = await context.newPage()
    page.setDefaultTimeout(6000)
    const errors = []
    page.on('pageerror', (err) => errors.push(err.message))
    return { context, page, errors }
  }
  const nav = (page) => async (name) => {
    await page.locator('.wb1125').waitFor()
    const target = () =>
      page.locator('nav:visible').getByRole('button', { name, exact: true })
    if (!(await target().count()))
      await page.getByRole('button', { name: '打开导航' }).click()
    await target().click()
  }
  const demands = (page) =>
    page
      .locator('[data-demand]')
      .evaluateAll((tds) => tds.map((td) => td.getAttribute('data-demand')))
  const monthBar = async (page, label) => {
    const bar = page.locator('.months')
    assert.equal(await bar.count(), 1, label + ' 只有一组月份栏')
    assert.equal(
      await bar.locator('button').count(),
      12,
      label + ' 十二个月按钮',
    )
    assert.equal(
      await page.locator('select[aria-label="月份"]').count(),
      0,
      label + ' 无月份下拉框',
    )
    assert.deepEqual(
      await bar
        .locator('button')
        .evaluateAll((bs) => bs.map((b) => b.getAttribute('aria-pressed'))),
      ['true', ...Array(11).fill('false')],
      label + ' 默认选中 Jan',
    )
    const tile = await bar.evaluate((el) => {
      const r = el.getBoundingClientRect()
      const bs = [...el.querySelectorAll('button')].map((b) =>
        b.getBoundingClientRect(),
      )
      return {
        left: r.left,
        right: r.right,
        widths: bs.map((b) => b.width),
        first: bs[0].left,
        last: bs.at(-1).right,
        scrollable: el.scrollWidth > el.clientWidth + 1,
      }
    })
    assert.equal(tile.scrollable, false, label + ' 月份栏自身不横向滚动')
    assert.ok(
      Math.max(...tile.widths) - Math.min(...tile.widths) <= 1,
      label + ' 十二格等宽：' + JSON.stringify(tile.widths),
    )
    assert.ok(
      Math.abs(tile.first - tile.left) <= 2 &&
        Math.abs(tile.last - tile.right) <= 2,
      label + ' 首末两格铺满容器',
    )
    return bar
  }

  // —— 有数据：运行发布后逐页核验 ——
  const { context, page, errors } = await makePage(seed())
  const go = nav(page)
  await page.goto(base + '/?version=1125')
  await page.getByRole('button', { name: '运行全部计划', exact: true }).click()
  await page.locator('.mast .status', { hasText: '已运行' }).waitFor()

  await go('分月明细')
  const bar = await monthBar(page, '分月明细')
  // 键盘：方向键循环 + Home/End，焦点跟随（B5 行为）
  await bar.getByRole('button', { name: '2月', exact: true }).click()
  await page.locator('h2', { hasText: '2 月机制明细' }).waitFor()
  await page.keyboard.press('ArrowRight')
  await page.locator('h2', { hasText: '3 月机制明细' }).waitFor()
  await page.waitForFunction(
    () => document.activeElement?.dataset.period === 'Mar',
  )
  assert.equal(
    await page.locator(':focus').getAttribute('data-period'),
    'Mar',
    '焦点跟随到 Mar',
  )
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('ArrowLeft')
  await page.locator('h2', { hasText: '1 月机制明细' }).waitFor()
  await page.keyboard.press('ArrowLeft')
  await page.locator('h2', { hasText: '12 月机制明细' }).waitFor()
  assert.equal(
    await page
      .locator('.months button[aria-pressed="true"]')
      .getAttribute('data-period'),
    'Dec',
    'ArrowLeft 从 Jan 循环到 Dec',
  )
  await page.keyboard.press('ArrowRight')
  await page.locator('h2', { hasText: '1 月机制明细' }).waitFor()
  await page.keyboard.press('End')
  await page.locator('h2', { hasText: '12 月机制明细' }).waitFor()
  await page.waitForFunction(
    () => document.activeElement?.dataset.period === 'Dec',
  )
  if (shotsDir)
    await page.screenshot({ path: join(shotsDir, 'monthly-1440-light-dec.png') })
  await page.keyboard.press('Home')
  await page.locator('h2', { hasText: '1 月机制明细' }).waitFor()
  if (shotsDir)
    await page.screenshot({ path: join(shotsDir, 'monthly-1440-light-jan.png') })
  // 1080px：仍十二格平铺
  await page.setViewportSize({ width: 1080, height: 600 })
  await monthBar(page, '分月明细 1080px')
  await page.locator('.months button').last().click()
  await page.locator('h2', { hasText: '12 月机制明细' }).waitFor()
  if (shotsDir)
    await page.screenshot({ path: join(shotsDir, 'monthly-1080-short-light-dec.png') })
  await page.setViewportSize({ width: 1440, height: 960 })
  await page.getByRole('button', { name: '1月', exact: true }).click()

  // 看板：月份栏 + 切换联动分月渠道明细
  await go('看板')
  const boardBar = await monthBar(page, '看板')
  assert.deepEqual(
    await page.locator('main tbody tr').first().locator('td').allTextContents(),
    ['100', '100', '260', '2', '0'],
    '看板首行 Jan 已发布值',
  )
  await boardBar.getByRole('button', { name: '3月', exact: true }).click()
  await page.locator('h2', { hasText: '分月渠道明细 · 3月' }).waitFor()
  assert.deepEqual(
    await page.locator('main tbody tr').first().locator('td').allTextContents(),
    ['—', '—', '—', '', '0'],
    '看板切到 Mar 后联动（无输入月份按空显示）',
  )
  await page.keyboard.press('Home')
  await page.locator('h2', { hasText: '分月渠道明细 · 1月' }).waitFor()
  if (shotsDir)
    await page.screenshot({ path: join(shotsDir, 'board-1440-light.png') })
  if ((await page.locator('html').getAttribute('data-theme')) !== 'dark')
    await page.getByRole('button', { name: '切换暗色' }).click()
  if (shotsDir)
    await page.screenshot({ path: join(shotsDir, 'board-1440-dark.png') })
  await page.getByRole('button', { name: '切换亮色' }).click()

  // 三个结果页各有一个就近刷新按钮
  for (const name of ['分月明细', '交付', '看板']) {
    await go(name)
    assert.equal(
      await page.getByRole('button', { name: '刷新', exact: true }).count(),
      1,
      name + ' 有一个就近刷新按钮',
    )
  }

  // —— 跨页签发布：刷新读取新快照，不整页重载 ——
  await go('分月明细')
  await page.evaluate(() => {
    window.__stay = 'A'
  })
  assert.deepEqual(await demands(page), ['100', '100', '120', '60', '80'])
  const pageB = await context.newPage()
  await pageB.goto(base + '/?version=1125')
  await pageB
    .locator('[data-plan="test-plan"]')
    .getByLabel('Jan NSO（千元）')
    .fill('5')
  await pageB.getByRole('button', { name: '运行全部计划', exact: true }).click()
  await pageB.locator('.mast .status', { hasText: '已运行' }).waitFor()
  await pageB.close()
  assert.deepEqual(
    await demands(page),
    ['100', '100', '120', '60', '80'],
    '页签 B 发布后页签 A 仍是旧快照',
  )
  if (shotsDir)
    await page.screenshot({ path: join(shotsDir, 'refresh-stale.png') })
  await page.getByRole('button', { name: '刷新', exact: true }).click()
  await page.waitForFunction(
    () =>
      [...document.querySelectorAll('[data-demand]')].map(
        (td) => td.getAttribute('data-demand'),
      ).join(',') === '250,250,300,150,200',
  )
  assert.deepEqual(
    await demands(page),
    ['250', '250', '300', '150', '200'],
    '刷新后读取到页签 B 发布的快照',
  )
  assert.equal(
    await page.evaluate(() => window.__stay),
    'A',
    '刷新没有整页重载',
  )
  assert.equal(
    await page.locator(':focus').textContent(),
    '刷新',
    '刷新后焦点回到刷新按钮',
  )
  await page.locator('h2', { hasText: '1 月机制明细' }).waitFor()
  assert.match(
    await page.locator('.mast .status').innerText(),
    /已刷新/,
    '刷新给出已刷新回执',
  )
  if (shotsDir)
    await page.screenshot({ path: join(shotsDir, 'refresh-adopted.png') })
  await go('看板')
  assert.deepEqual(
    await page.locator('main tbody tr').first().locator('td').allTextContents(),
    ['250', '250', '650', '5', '0'],
    '看板同步到最新发布快照',
  )

  // —— 编辑草稿后刷新：显示保持上次发布，草稿不丢 ——
  await go('预测总表')
  await page
    .locator('[data-plan="test-plan"]')
    .getByLabel('Feb NSO（千元）')
    .fill('3')
  await page.locator('.mast .status', { hasText: '草稿待运行' }).waitFor()
  await go('分月明细')
  await page.getByRole('button', { name: '2月', exact: true }).click()
  const febPublished = await demands(page)
  await page.getByRole('button', { name: '刷新', exact: true }).click()
  assert.deepEqual(await demands(page), febPublished, '草稿后刷新仍显示上次发布')
  assert.match(await page.locator('.mast .status').innerText(), /已刷新/)
  await go('预测总表')
  assert.equal(
    await page
      .locator('[data-plan="test-plan"]')
      .getByLabel('Feb NSO（千元）')
      .inputValue(),
    '3',
    '刷新不丢未运行草稿',
  )

  // —— 运行后刷新：本页签发布后刷新是无害重复读取 ——
  await page.locator('.mast .status', { hasText: '草稿待运行' }).waitFor()
  await page.getByRole('button', { name: '运行全部计划', exact: true }).click()
  await page.locator('.mast .status', { hasText: '已运行' }).waitFor()
  await go('分月明细')
  await page.getByRole('button', { name: '2月', exact: true }).click()
  assert.deepEqual(await demands(page), ['150', '150', '75', '37.5', '225'])
  await page.getByRole('button', { name: '刷新', exact: true }).click()
  assert.deepEqual(
    await demands(page),
    ['150', '150', '75', '37.5', '225'],
    '运行后刷新保持本次发布结果',
  )
  assert.match(await page.locator('.mast .status').innerText(), /已刷新/)
  // 滚动位置在刷新后保留
  await openSource1125(page)
  const scroller = page.getByLabel('分月原始字段')
  const canScroll = await scroller.evaluate(
    (el) => el.scrollWidth > el.clientWidth + 1,
  )
  if (canScroll) {
    const beforeRefresh = await scroller.evaluate((el) => {
      el.scrollLeft = Math.min(240, el.scrollWidth - el.clientWidth)
      return el.scrollLeft
    })
    assert.ok(beforeRefresh > 0)
    await page.getByRole('button', { name: '刷新', exact: true }).click()
    assert.equal(
      await scroller.evaluate((el) => el.scrollLeft),
      beforeRefresh,
      '刷新保留横向滚动位置',
    )
  }

  // —— 失败后刷新：显示仍是最后一次成功发布的快照 ——
  // 模拟一次真实的机制编辑：catalogChange 先把当前目录快照进 planRun.catalog 再改 RSP。
  const broken = await page.evaluate((key) => {
    const b = JSON.parse(localStorage.getItem(key))
    b.planRun = {
      ...b.planRun,
      catalog: { products: b.products, recipes: b.recipes },
      dirty: true,
    }
    b.recipes = b.recipes.map((r, i) => (i === 0 ? { ...r, rsp: 0 } : r))
    localStorage.setItem(key, JSON.stringify(b))
    return true
  }, workspaceKey)
  assert.ok(broken)
  await page.reload()
  await page.getByRole('button', { name: '运行全部计划', exact: true }).click()
  await page.locator('.plan-error').waitFor()
  assert.match(
    await page.locator('.plan-error').innerText(),
    /Store · 示例机制 · \w{3}：/,
  )
  await go('交付')
  await page.getByRole('tab', { name: /^FG/ }).click()
  // 交付表虚拟化渲染，读当前可视单元格：上次发布（Jan 5 + Feb 3）的 FG 主品
  // FY27 合计 400 必须在场，且刷新前后完全一致。
  await page.getByText('完整工作表 · FG', { exact: true }).click()
  const annual = page.locator('.delivery-row.total [data-column="H"]')
  await annual.waitFor()
  assert.equal(await annual.innerText(), '400', 'FG 模板 H4 的 FY27 已发布件数')
  const cellsBefore = await page.getByRole('gridcell').allTextContents()
  assert.ok(cellsBefore.includes('400'), '失败后交付仍显示上次发布结果')
  await page.getByRole('button', { name: '刷新', exact: true }).click()
  assert.match(await page.locator('.mast .status').innerText(), /已刷新/)
  assert.deepEqual(
    await page.getByRole('gridcell').allTextContents(),
    cellsBefore,
    '失败后刷新不覆盖上次发布结果',
  )
  if (shotsDir)
    await page.screenshot({ path: join(shotsDir, 'delivery-after-failure.png') })
  assert.deepEqual(errors, [])
  await context.close()

  // —— 空态：本页签从未运行，另一页签首次发布后刷新即得 ——
  const fresh = await makePage(seed())
  const goFresh = nav(fresh.page)
  await fresh.page.goto(base + '/?version=1125')
  await fresh.page.evaluate(() => {
    window.__stay = 'fresh'
  })
  await goFresh('分月明细')
  await fresh.page.locator('.mast .status', { hasText: '待运行' }).waitFor()
  assert.equal(
    await fresh.page.getByRole('button', { name: '刷新', exact: true }).count(),
    1,
    '空态也有就近刷新按钮',
  )
  const freshB = await fresh.context.newPage()
  await freshB.goto(base + '/?version=1125')
  await freshB
    .getByRole('button', { name: '运行全部计划', exact: true })
    .click()
  await freshB.locator('.mast .status', { hasText: '已运行' }).waitFor()
  await freshB.close()
  await fresh.page.getByRole('button', { name: '刷新', exact: true }).click()
  assert.deepEqual(
    await demands(fresh.page),
    ['100', '100', '120', '60', '80'],
    '空态下刷新读取另一页签首次发布',
  )
  assert.equal(
    await fresh.page.evaluate(() => window.__stay),
    'fresh',
    '空态刷新没有整页重载',
  )
  assert.deepEqual(fresh.errors, [])
  await fresh.context.close()

  console.log(
    'PASS · 1125 月份栏十二格铺满与方向键/Home/End、看板无下拉、三个结果页就近刷新（跨页签发布/草稿后/运行后/失败后/空态首次发布）不重载且保留滚动与焦点',
  )
}
