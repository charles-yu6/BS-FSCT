import {
  editRecipe1125,
  month1125,
  openSource1125,
  variantRows,
} from './1125-test-navigation.mjs'
import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium } from 'playwright'
import JSZip from 'jszip'
import { verifyPlanRun } from './plan-run-1125-browser.mjs'
import { verifyPlanExcel } from './plan-excel-1125-browser.mjs'
import { verifyPressScenes } from './press-1125-browser.mjs'
import { verifyNsoKunit } from './nso-kunit-browser.mjs'
import { verifyProductSource } from './product-source-browser.mjs'
import { verifyMonthRefresh } from './month-refresh-1125-browser.mjs'
import { measure } from './visual-system.mjs'
import { products, recipe } from './workbench-1125-fixture.mjs'
import { monthlyRow, workspaceKey } from '../src/workbench-1125.js'

const base = process.env.FCST_URL || 'http://127.0.0.1:5173'
const shots = process.env.FCST_1125_SHOTS
const browser = await chromium.launch({
  channel: process.env.FCST_BROWSER || 'chrome',
})
try {
  await verifyPlanRun(browser, base)
  await verifyPlanExcel(browser, base)
  await verifyPressScenes(browser, base)
  await verifyNsoKunit(browser, base)
  await verifyProductSource(browser, base, process.env.FCST_PRODUCT_SHOTS)
  await verifyMonthRefresh(browser, base, process.env.FCST_REFRESH_SHOTS)
  const context = await browser.newContext({
    viewport: { width: 1440, height: 960 },
    colorScheme: 'light',
  })
  const page = await context.newPage()
  page.setDefaultTimeout(6000)
  const errors = []
  page.on('pageerror', (err) => errors.push(err.message))
  await page.addInitScript(() => {
    if (!localStorage.getItem('fcst-workbench-v2-local'))
      localStorage.setItem('fcst-workbench-v2-local', 'old-sentinel')
  })
  await context.route('**/data/*.local.json', (route) => {
    const file = new URL(route.request().url()).pathname.split('/').pop()
    if (file === 'workbench-1125.local.json')
      return route.fulfill({ json: { products, recipes: [], store: [] } })
    if (file === 'delivery.local.json') return route.fulfill({ json: {} })
    throw Error('意外请求 ' + file)
  })
  const button = (name) => page.getByRole('button', { name, exact: true })
  const label = (name) => page.getByLabel(name, { exact: true })
  const click = (name) => button(name).filter({ visible: true }).click()
  const nav = async (name) => {
    await page.locator('.wb1125').waitFor()
    if (await page.getByRole('dialog').count())
      await page.keyboard.press('Escape')
    const target = () =>
      page.locator('nav:visible').getByRole('button', { name, exact: true })
    if (!(await target().count()))
      await page.getByRole('button', { name: '打开导航' }).click()
    await target().click()
  }
  const dlg = page.getByRole('dialog')
  const tab = (name) =>
    page.getByRole('tab', { name: new RegExp('^' + name) }).click()
  const book = () =>
    page.evaluate((k) => JSON.parse(localStorage.getItem(k)), workspaceKey)
  await page.goto(base)
  await nav('商品数据源')
  await click('＋ 新增商品')
  await label('产品短名称').fill('示例新品')
  await label('Gcode').fill('DEMO-Z')
  await label('OMS商家编码').fill('DEMO-NEW')
  await label('*DmdUnit').fill('DEMO-D-NEW')
  await label('RRP').fill('5')
  await label('SF DY仓').fill('30')
  await label('Category').selectOption('FG/FOC')
  assert.equal(await dlg.locator('input,select').count(), 12)
  assert.equal(await dlg.getByLabel(/配套类型|产地|水乳规格/).count(), 0)
  await click('保存商品')
  const newId = (await book()).products.at(-1).id
  await page.locator('[data-product-id="' + newId + '"] [data-field="shortName"]').click()
  await click('编辑商品')
  await label('产品短名称').fill('示例新品改名')
  await click('保存商品')
  await page.reload()
  await nav('机制拼法')
  await click('新增机制')
  await label('机制名称').fill('示例人工组合')
  await page.getByText('Offer、活动与券', { exact: true }).click()
  await label('Campaign').fill('示例活动')
  await label('机制 Channel').selectOption('通用')
  await label('coupon（元）').fill('2')
  await label('父行 RSP（元/套）').fill('20')
  await page.getByText('规格名称', { exact: true }).click()
  await click('添加规格')
  await click('添加规格')
  await label('规格名 1').fill('滋润')
  await label('规格名 2').fill('清爽')
  await page.getByText('每月 NSO 占比（%）', { exact: true }).click()
  await label('Jan 滋润 比例').fill('60')
  assert.equal(await label('Jan 清爽 比例').inputValue(), '')
  await label('Jan 清爽 比例').fill('40')
  assert.equal(await label('Jan 滋润 比例').inputValue(), '60')
  await label('Feb 滋润 比例').fill('25')
  await label('Feb 清爽 比例').fill('75')
  for (const m of ['Mar', 'Apr', 'Dec']) {
    await label(m + ' 滋润 比例').fill('60')
    await label(m + ' 清爽 比例').fill('40')
  }
  for (const l of recipe.lines) {
    await click('＋ 添加组件')
    const c = page.locator('.recipe-components .component-row').last(),
      sel = c.getByLabel('商品源 SKU')
    await sel.click()
    const options = page
      .getByRole('listbox', { name: '商品选项' })
      .getByRole('option')
    const values = await options.evaluateAll((os) =>
      os.map((o) => o.dataset.productId),
    )
    assert.deepEqual(values, ['b', 'c', 'e', 'f', 'g', newId, 'a', 'd'])
    assert.deepEqual(
      await options.first().locator('strong,small').allTextContents(),
      ['示例滋润水', 'DEMO-b · DEMO-DUP · DEMO-D1'],
    )
    const id = l.sku === 'c' ? 'f' : l.sku
    await page.locator('[role="option"][data-product-id="' + id + '"]').click()
    await c.getByLabel('组件用途').selectOption(l.role)
    await c
      .getByLabel('适用范围')
      .selectOption({
        label:
          l.group === 'v1'
            ? '滋润'
            : l.group === 'v2'
              ? '清爽'
              : '全部规格共用',
      })
    await c.getByLabel('每套 qty').fill(String(l.qty))
  }
  const components = page.locator('.recipe-components')
  assert.deepEqual(await components.locator('thead th').allTextContents(), [
    '商品 / OMS',
    'Cat',
    '适用范围',
    '件 / 套',
    '源 RRP（元/件）',
    '配套组',
    '操作',
  ])
  assert.deepEqual(
    await components
      .locator('tbody tr')
      .evaluateAll((rs) => rs.map((r) => r.cells.length)),
    Array(5).fill(7),
  )
  const scopeSelect = components
    .locator('.component-row')
    .first()
    .getByLabel('适用范围')
  const specs = {}
  for (const name of ['滋润', '清爽'])
    specs[name] = await scopeSelect
      .getByRole('option', { name, exact: true })
      .getAttribute('value')
  const seg = (name) => variantRows(components, specs[name])
  assert.deepEqual(
    await Promise.all(Object.keys(specs).map((k) => seg(k).count())),
    [4, 3],
  )
  assert.equal(await dlg.getByText('来源编码与原始行', { exact: true }).count(), 0)
  for (const [field, value] of [
    ['机制名称', '示例人工组合'],
    ['机制 Channel', '通用'],
    ['Campaign', '示例活动'],
    ['coupon（元）', '2'],
    ['父行 RSP（元/套）', '20'],
  ]) assert.equal(await label(field).inputValue(), value)
  const rspRows = (scope) =>
    scope.evaluateAll((rows) =>
      rows.map((tr) => [
        tr.dataset.sku,
        tr.querySelector('.sku-rsp').textContent,
      ]),
    )
  assert.deepEqual(await rspRows(seg('滋润')), [
    ['a', '20'],
    ['e', '11'],
    ['b', '3'],
    ['f', '4'],
  ])
  assert.deepEqual(await rspRows(seg('清爽')), [
    ['a', '20'],
    ['e', '11'],
    ['d', '6'],
  ])
  assert.equal(
    await components.locator(
      '.sku-rsp :is(input,select,textarea,button,[contenteditable=true])',
    ).count(),
    0,
  )
  await click('＋ 添加组件')
  const draftRow = components.locator('.component-row').last()
  await draftRow.getByLabel('适用范围').selectOption(specs['清爽'])
  assert.equal(await draftRow.locator('.sku-rsp').textContent(), '')
  await draftRow.getByLabel('商品源 SKU').click()
  await page.locator('[role="option"][data-product-id="g"]').click()
  assert.equal(await draftRow.locator('.sku-rsp').textContent(), '7')
  await draftRow.getByLabel('商品源 SKU').click()
  await page.locator('[role="option"][data-product-id="d"]').click()
  assert.equal(await draftRow.locator('.sku-rsp').textContent(), '6')
  await draftRow.getByRole('button', { name: /^移除组件/ }).click()
  assert.equal(await seg('清爽').count(), 3)
  await click('保存机制')
  assert.match(await page.getByRole('alert').innerText(), /国产与进口混配/)
  assert.deepEqual((await book()).recipes, [])
  await nav('预测总表')
  await page.getByRole('button', { name: /^添加计划 · / }).click()
  await label('计划类型').selectOption('bundle')
  assert.equal(await label('可用机制').locator('option').count(), 1)
  await click('关闭')
  await nav('机制拼法')
  await click('继续新增机制')
  const pair = components.locator('[data-sku="f"]')
  await pair.getByLabel('商品源 SKU').click()
  await page.locator('[role="option"][data-product-id="c"]').click()
  await components
    .locator('[data-sku="c"]')
    .getByLabel('组件用途')
    .selectOption('POSM1')
  await click('保存机制')
  assert.deepEqual(
    (await book()).recipes[0].lines.map((l) => Object.keys(l).sort().join(',')),
    Array(5).fill('group,qty,role,sku'),
  )
  const detail = page.locator('.recipe-detail')
  const editStored = async () =>
    editRecipe1125(page, (await book()).recipes[0].id)
  await editStored()
  const projection = async (month, n) => {
    const b = await book()
    return monthlyRow(
      b,
      'Store',
      { kind: 'bundle', ref: b.recipes[0].id, qty: { [month]: n } },
      month,
    )
  }
  const demands = async (month, n) =>
    (await projection(month, n)).lines.map((l) => l.demand)
  assert.deepEqual(await demands('Jan', 100), [100, 100, 120, 60, 80])
  assert.deepEqual(
    (await projection('Jan', 100)).lines.map((l) => l.demand * l.price),
    [2000, 1100, 360, 240, 480],
  )
  await detail.getByLabel('Jan 滋润 比例').fill('55')
  assert.equal(await detail.getByLabel('Jan 清爽 比例').inputValue(), '40')
  await detail.getByLabel('Jan 清爽 比例').fill('45')
  assert.equal(await detail.getByLabel('Jan 滋润 比例').inputValue(), '55')
  assert.deepEqual(await demands('Jan', 100), [100, 100, 120, 60, 80])
  await click('保存机制')
  await page.reload()
  await nav('机制拼法')
  await editStored()
  assert.equal(await detail.getByLabel('Jan 滋润 比例').inputValue(), '55')
  assert.equal(await detail.getByLabel('Jan 清爽 比例').inputValue(), '45')
  assert.deepEqual(await demands('Jan', 100), [
    100,
    100,
    200 * (55 / 100),
    100 * (55 / 100),
    90,
  ])
  await detail.getByLabel('Jan 滋润 比例').fill('60')
  assert.equal(await detail.getByLabel('Jan 清爽 比例').inputValue(), '45')
  await detail.getByLabel('Jan 清爽 比例').fill('40')
  await click('保存机制')
  await editStored()
  assert.equal(await detail.getByLabel('Jan 滋润 比例').inputValue(), '60')
  assert.equal(await detail.getByLabel('Feb 滋润 比例').inputValue(), '25')
  assert.deepEqual(await demands('Feb', 40), [40, 40, 20, 10, 60])
  const id = (await book()).recipes[0].id
  async function addRow(kind, ref, role) {
    const ids = () =>
      page
        .locator('[data-plan]')
        .evaluateAll((rows) => rows.map((row) => row.dataset.plan))
    const previous = await ids()
    await page.getByRole('button', { name: /^添加计划 · / }).click()
    await label('计划类型').selectOption(kind)
    if (kind === 'single') {
      await label('商品源 SKU').selectOption(ref)
      await label('本行用途').selectOption(role)
    } else await label('可用机制').selectOption(ref)
    await click('应用到计划')
    const added = (await ids()).filter((id) => !previous.includes(id))
    assert.equal(added.length, 1)
    const row = page.locator('[data-plan="' + added[0] + '"]')
    await row.locator('input[data-month]:focus').waitFor()
    return row
  }
  await nav('预测总表')
  const store = await addRow('bundle', id)
  for (const [m, n] of Object.entries({ Jan: '2', Feb: '0.8', Mar: '0' }))
    await store.getByLabel(m + ' NSO（千元）').fill(n)
  assert.deepEqual(
    await page.locator('.annual-head th[scope=colgroup]').allTextContents(),
    ['Q1', 'Q2', 'Q3', 'Q4'],
  )
  assert.deepEqual(
    await Promise.all(
      ['Jan', 'Apr', 'Jul', 'Oct']
        .map((m) => store.getByLabel(m + ' NSO（千元）').inputValue())
        .concat(store.locator('.nso-type .year-cell').innerText()),
    ),
    ['2', '', '', '', '2.8'],
  )
  assert.equal(await store.locator('.nso-type input').count(), 12)
  assert.equal(await store.locator('.unit-type :is(input,select,textarea,[contenteditable=true])').count(), 0)
  assert.deepEqual(
    await page
      .locator('.finance-sheet tfoot tr > th')
      .evaluateAll((cells) =>
        cells.map((cell) => [cell.textContent, getComputedStyle(cell).bottom]),
      ),
    [
      ['NSO Total 千元', 'auto'],
      ['Unit Total 套＋件', 'auto'],
    ],
  )
  await addRow('single', newId, 'FG')
  const firstJan = page.locator('[data-plan]').first().getByLabel('Jan NSO（千元）')
  await firstJan.press('ArrowRight')
  assert.equal(
    await page.locator(':focus').getAttribute('aria-label'),
    'Feb NSO（千元）',
  )
  await page.locator(':focus').press('Enter')
  assert.equal(
    await page
      .locator(':focus')
      .evaluate(
        (el) =>
          el.closest('[data-plan]') ===
          document.querySelectorAll('[data-plan]')[1],
      ),
    true,
  )
  await tab('KOL')
  assert.equal(await page.locator('[data-plan]').count(), 0)
  await page.setViewportSize({ width: 1080, height: 600 })
  const empty = await page
    .getByText('暂无计划。', { exact: true })
    .boundingBox()
  assert.ok(empty.x >= 0 && empty.x + empty.width <= 1080 && empty.y >= 0 && empty.y + empty.height <= 600, '空 KOL 在首屏可见')
  await page.setViewportSize({ width: 1440, height: 960 })
  const kol = await addRow('single', newId, 'FOC')
  await kol.getByLabel('Jan 赠送件数').fill('3')
  const kolBundle = await addRow('bundle', id)
  await kolBundle.getByLabel('Dec NSO（千元）').fill('0.2')
  assert.match(
    await page.locator('.mast .status').getAttribute('title'),
    /待重新运行/,
  )
  assert.equal(await kol.getByRole('combobox').count(), 0)
  assert.equal(await kol.getByLabel(/ NSO（千元）$/).count(), 0)
  await nav('分月明细')
  assert.equal(await page.locator('[data-block]').count(), 0)
  await nav('预测总表')
  await click('运行全部计划')
  assert.match(await page.locator('.mast .status').textContent(), /已运行/)
  const linked = await book()
  await nav('商品数据源')
  const mainSku = page.locator('[data-product-id="a"]')
  await mainSku.locator('[data-field="omsCode"]').click()
  await click('编辑商品')
  await label('产品短名称').fill('示例已引用主品')
  await label('SF DY仓').fill('23')
  await click('保存商品')
  const amended = await book()
  assert.deepEqual(amended.plans, linked.plans)
  assert.deepEqual(amended.recipes, linked.recipes)
  await nav('机制拼法')
  await editStored()
  const ranked = detail
    .locator('.component-row')
    .first()
    .getByLabel('商品源 SKU')
  assert.match(await ranked.innerText(), /示例已引用主品/)
  assert.equal(await ranked.getAttribute('data-product-id'), 'a')
  await ranked.click()
  assert.deepEqual(
    await page
      .getByRole('option')
      .evaluateAll((os) =>
        os.filter((o) => o.dataset.productId).map((o) => o.dataset.productId),
      ),
    ['a', 'b', 'c', 'e', 'f', 'g', newId, 'd'],
  )
  await page.keyboard.press('Escape')
  assert.equal(
    await detail.locator('[data-sku="a"] .sku-rsp').first().textContent(),
    '20',
  )
  await page.reload()
  const saved = await book()
  assert.deepEqual(saved.planRun.plans.KOL[1].qty, { Dec: 10 })
  assert.deepEqual(saved.plans.KOL[1].inputNso, { Dec: 0.2 })
  assert.deepEqual(saved.plans.Store[0].inputNso, { Jan: 2, Feb: 0.8, Mar: 0 })
  assert.deepEqual(saved.plans.KOL[0].qty, { Jan: 3 })
  assert.deepEqual(saved.planRun.plans.Store[0].qty, { Jan: 100, Feb: 40, Mar: 0 })
  assert.deepEqual(
    saved.plans.KOL.map((r) => r.ref),
    [newId, id],
  )
  await tab('KOL')
  assert.equal(await kolBundle.getByLabel('Dec 已发布销售量').innerText(), '10')
  assert.equal(await kol.getByLabel('Jan 赠送件数').inputValue(), '3')
  await tab('Store')
  assert.equal(await store.getByLabel('Mar 已发布销售量').innerText(), '0')
  assert.equal(await store.getByLabel('Apr 已发布销售量').innerText(), '')
  await page.locator('[data-plan]').first().getByRole('button').first().click()
  await page.getByRole('button', { name: '查看分月明细', exact: true }).click()
  await openSource1125(page)
  assert.deepEqual(await page.locator('[data-demand]').allTextContents(), [
    '100',
    '100',
    '120',
    '60',
    '80',
  ])
  // 同一配置在分月明细中按发布规格顺序分段（共用件随首段原行序）
  assert.deepEqual(
    await page
      .locator('section [data-source-block] tr.component td:last-child')
      .allTextContents(),
    ['公共 · 100%', '公共 · 100%', '滋润 · 60%', '滋润 · 60%', '清爽 · 40%'],
  )
  assert.match(await page.locator('.wb-parent').textContent(), /2,000/)
  const front = page.getByLabel('分月原始字段').locator('table')
  assert.deepEqual((await front.locator('thead th').allTextContents()).slice(0, 11), [
    'Campaign',
    'Channel',
    'Product',
    'coupon',
    'Gcode',
    '*DmdUnit',
    '商家编码',
    'Cat',
    'Offer',
    'qty',
    'RSP',
  ])
  assert.deepEqual(
    (await front.locator('.wb-parent').first().locator('td').allTextContents()).slice(0, 11),
    [
      '示例活动',
      'Store',
      '示例人工组合',
      '2',
      '',
      '',
      '',
      'Bundle',
      '示例人工组合',
      '',
      '20',
    ],
  )
  assert.deepEqual(
    (await front.locator('tr.component').nth(2).locator('td').allTextContents()).slice(0, 11),
    [
      '',
      'Store',
      '',
      '',
      'DEMO-DUP',
      'DEMO-D1',
      'DEMO-b',
      'POSM1',
      '示例滋润水',
      '2',
      '3',
    ],
  )
  await page.locator('details .wb-month-group button').first().click()
  assert.equal(
    await dlg.getByRole('heading', { name: '示例人工组合' }).count(),
    1,
  )
  assert.equal(await dlg.locator('input,select').count(), 0)
  const linkedComponents = dlg.getByRole('table', { name: '机制组件明细' })
  assert.deepEqual(await linkedComponents.locator('tbody th small').allTextContents(), ['DEMO-a', 'DEMO-e', 'DEMO-b', 'DEMO-c', 'DEMO-d'])
  assert.match(await dlg.locator('.recipe-overview').innerText(), /Store · RSP 20/)
  await click('Store · 示例人工组合 · 查看分月')
  assert.equal(await page.locator('[data-block]').count(), 1)
  await month1125(page, 'Feb').click()
  assert.deepEqual(await page.locator('[data-demand]').allTextContents(), [
    '40',
    '40',
    '20',
    '10',
    '60',
  ])
  await month1125(page, 'Mar').click()
  assert.deepEqual(
    await page.locator('[data-demand]').allTextContents(),
    Array(5).fill('0'),
  )
  await month1125(page, 'Apr').click()
  assert.equal(
    await page
      .locator('section [data-source-block] tr.component')
      .first()
      .locator('td')
      .nth(12)
      .textContent(),
    '—',
  )
  await month1125(page, 'Jan').click()
  await nav('看板')
  assert.deepEqual(
    await page.locator('main tbody tr').first().locator('td').allTextContents(),
    ['100', '100', '260', '2', '0'],
  )
  await page.getByText('全年分析与来源对照', { exact: true }).click()
  await page.locator('.deck-panels .chart-section').first().waitFor()
  assert.equal(await page.locator('.deck-panels .chart-section').count(), 6)
  await click('千元 NSO')
  assert.deepEqual(
    await page.locator('.deck-trend .chart-legend button').allTextContents(),
    ['FG'],
  )
  await click('件数')
  await nav('交付')
  await tab('POSM')
  await page.getByText('完整工作表 · POSM', { exact: true }).click()
  await page.locator('.delivery-row.total').waitFor()
  const exportPromise = page.waitForEvent('download')
  await click('导出三表值快照')
  const xlsx = await JSZip.loadAsync(
    await readFile(await (await exportPromise).path()),
  )
  async function cells(sheet, expected) {
    const xml = await xlsx
      .file('xl/worksheets/sheet' + sheet + '.xml')
      .async('string')
    assert.doesNotMatch(xml, /<f[ >]/)
    for (const [address, value] of Object.entries(expected)) {
      const match = xml.match(
        new RegExp('<c r="' + address + '"[^>]*><v>([^<]+)</v>'),
      )
      assert.equal(Number(match?.[1]), value, address)
    }
  }
  await cells(1, { Q3: 120, R3: 20, S3: 0, Q4: 60, Q5: 80 })
  // The manually added FOC merchant code sorts before the lower-case synthetic component.
  await cells(2, { R3: 3, BH3: 3, R4: 100, AM4: 100 })
  await cells(3, { O5: 100, P5: 40, Q5: 0, CN5: 2000, CO5: 800 })
  await nav('看板')
  if (shots) {
    await mkdir(shots, { recursive: true })
    const audit = []
    for (const width of [1440, 1080])
      for (const theme of ['light', 'dark']) {
        await page.setViewportSize({ width, height: width === 1080 ? 600 : 960 })
        if ((await page.locator('html').getAttribute('data-theme')) !== theme)
          await click(theme === 'dark' ? '切换暗色' : '切换亮色')
        for (const [i, t] of [
          '预测总表',
          '商品数据源',
          '机制拼法',
          '分月明细',
          '看板',
          'POSM',
          'FOC',
          'FG',
        ].entries()) {
          if (['POSM', 'FOC', 'FG'].includes(t)) {
            await nav('交付')
            await tab(t)
          } else await nav(t)
          const info = await page.evaluate(measure)
          assert.equal(info.document, info.viewport, t + ' ' + width)
          assert.ok(
            Math.min(info.minima.text, info.minima.numbers) >= 4.5,
            t + ' ' + JSON.stringify(info),
          )
          const fit = {}
          const name = theme + '-' + width + '-' + (i + 1)
          await page.screenshot({
            path: join(shots, name + '.png'),
            animations: 'disabled',
          })
          if (t === '预测总表') {
            Object.assign(
              fit,
              await page.locator('.sheet-scroll').evaluate((el) => {
                const pin = el.querySelector('.product-cell')
                const input = el.querySelector('input')
                const x = pin.getBoundingClientRect().left
                el.scrollLeft = 220
                const metrics = {
                  scroll: el.scrollLeft,
                  maxScroll: el.scrollWidth - el.clientWidth,
                  pinnedDelta: pin.getBoundingClientRect().left - x,
                  inputSize: [input.offsetWidth, input.offsetHeight],
                  spans: Array.from(
                    el.querySelectorAll('.annual-head th[scope=colgroup]'),
                    (th) => th.colSpan,
                  ),
                  columns: el.querySelectorAll('col').length,
                  months: [...el.querySelector('.annual-months').cells].map(
                    (th) => th.textContent,
                  ),
                  numberAlign: getComputedStyle(input).textAlign,
                }
                el.scrollLeft = 0
                return metrics
              }),
            )
            assert.equal(fit.scroll, Math.min(220, fit.maxScroll))
            assert.equal(fit.pinnedDelta, 0)
            assert.deepEqual(fit.spans, [3, 3, 3, 3])
            assert.equal(fit.columns, 16)
            assert.deepEqual(
              fit.months,
              Array.from({ length: 12 }, (_, i) => i + 1 + '月'),
            )
            assert.equal(fit.numberAlign, 'right')
            assert.ok(Math.min(...fit.inputSize) >= 44, JSON.stringify(fit))
            const input = page
              .locator('[data-plan]')
              .first()
              .getByLabel('Jan NSO（千元）')
            const blank = await input.evaluate((el) => ({
              border: getComputedStyle(el).borderWidth,
              color: getComputedStyle(el).color,
            }))
            assert.equal(blank.border, '0px')
            await input.click()
            assert.equal(
              await input.evaluate((el) => el === document.activeElement),
              true,
            )
            assert.notEqual(
              await input.evaluate((el) => getComputedStyle(el).color),
              blank.color,
            )
            await page.screenshot({
              path: join(shots, name + '-edit.png'),
              animations: 'disabled',
            })
            await input.blur()
          }
          if (t === '机制拼法') {
            await editStored()
            assert.equal(await label('Feb 滋润 比例').inputValue(), '25')
            assert.equal(
              await detail.evaluate((el) => el.scrollWidth <= el.clientWidth),
              true,
            )
            await page.screenshot({ path: join(shots, name + '-editor.png') })
            const rsp = await components.evaluate((el) => {
              const head = Array.from(el.querySelectorAll('thead th'))
              const col = head.findIndex(
                (th) => th.textContent === '源 RRP（元/件）',
              )
              const first = el.querySelector('.component-row')
              const delta = (tr) =>
                Math.abs(
                  head[col].getBoundingClientRect().left -
                    tr.cells[col].getBoundingClientRect().left,
                )
              const box = el.getBoundingClientRect()
              const result = {
                col,
                sticky: getComputedStyle(head[col]).position,
                aligned: delta(first),
                readOnly: !el.querySelector(
                  '.sku-rsp :is(input,select,textarea,button)',
                ),
              }
              el.scrollLeft += Math.max(
                0,
                first.cells[col].getBoundingClientRect().right - box.right + 8,
              )
              el.scrollTop = el.scrollHeight
              const lastRow = Array.from(
                el.querySelectorAll('.component-row'),
              ).at(-1)
              result.scrolled = [el.scrollLeft, el.scrollTop]
              result.headStuck =
                Math.abs(
                  head[col].getBoundingClientRect().top -
                    el.getBoundingClientRect().top,
                ) <= 1
              result.lastVisible =
                lastRow.getBoundingClientRect().bottom <= box.bottom + 1
              result.alignedScrolled = delta(lastRow)
              result.rows = Array.from(
                el.querySelectorAll('.component-row'),
                (tr) => [tr.dataset.sku, tr.cells[col].textContent],
              )
              return result
            })
            assert.equal(rsp.col, 4)
            assert.equal(rsp.sticky, 'sticky')
            assert.ok(rsp.aligned <= 1 && rsp.alignedScrolled <= 1)
            assert.ok(rsp.readOnly && rsp.headStuck && rsp.lastVisible)
            assert.deepEqual(rsp.rows, [
              ['a', '20'],
              ['e', '11'],
              ['b', '3'],
              ['c', '4'],
              ['d', '6'],
            ])
            await components.scrollIntoViewIfNeeded()
            await page.screenshot({
              path: join(shots, name + '-rsp.png'),
              animations: 'disabled',
            })
            await components.evaluate((el) => {
              el.scrollLeft = 0
              el.scrollTop = 0
            })
          }
          if (t === '商品数据源') {
            await page
              .locator('[data-product-id="' + newId + '"] [data-field="sfdy"]')
              .click()
            await click('编辑商品')
            assert.equal(
              await dlg.evaluate((el) => el.scrollWidth <= el.clientWidth),
              true,
            )
            await page.screenshot({
              path: join(shots, name + '-editor.png'),
              animations: 'disabled',
            })
            await click('关闭')
          }
          if (t === '分月明细') {
            await openSource1125(page)
            const scroll = page.getByLabel('分月原始字段')
            await scroll.evaluate((el) => {
              el.scrollLeft = el.scrollWidth
            })
            await page.screenshot({
              path: join(shots, name + '-quantities.png'),
              animations: 'disabled',
            })
            await page.locator('details .wb-month-group button').first().click()
            await dlg.getByRole('table', { name: '机制组件明细' }).scrollIntoViewIfNeeded()
            await page.screenshot({
              path: join(shots, name + '-mechanism.png'),
              animations: 'disabled',
            })
            await click('关闭')
          }
          audit.push({
            name,
            width,
            theme,
            view: t,
            minContrast: info.minima.text,
            minNumberContrast: Number.isFinite(info.minima.numbers)
              ? info.minima.numbers
              : null,
            ...fit,
          })
        }
      }
    await writeFile(
      join(shots, 'measurements.json'),
      JSON.stringify(audit, null, 2),
    )
  }
  await nav('预测总表')
  await click('备份与状态')
  const backupPromise = page.waitForEvent('download')
  await click('下载新版备份')
  const backup = await readFile(await (await backupPromise).path())
  assert.deepEqual(JSON.parse(backup), await book())
  await click('关闭')
  await page.locator('[data-plan]').first().getByLabel('Jan NSO（千元）').fill('0.055')
  await click('备份与状态')
  await page.locator('input[type=file]').setInputFiles({
    name: 'backup.json',
    mimeType: 'application/json',
    buffer: backup,
  })
  await click('确认恢复')
  assert.deepEqual((await book()).plans, saved.plans)
  assert.deepEqual((await book()).recipes, saved.recipes)
  assert.deepEqual((await book()).products, saved.products)
  await page.reload()
  const second = await context.newPage()
  await second.goto(base)
  await second
    .locator('[data-plan]')
    .first()
    .getByLabel('Feb NSO（千元）')
    .fill('0.041')
  await page.locator('[data-plan]').first().getByLabel('Feb NSO（千元）').fill('0.039')
  assert.match(await page.getByRole('alert').textContent(), /其他页签/)
  assert.equal((await book()).plans.Store[0].inputNso.Feb, 0.041)
  await second.close()
  await page.reload()
  const last = (await book()).savedAt
  await page.evaluate((key) => {
    const write = Storage.prototype.setItem
    Storage.prototype.setItem = function (k, v) {
      if (k === key) throw new DOMException('demo', 'QuotaExceededError')
      return write.call(this, k, v)
    }
  }, workspaceKey)
  await page.locator('[data-plan]').first().getByLabel('Jan NSO（千元）').fill('0.077')
  assert.match(
    await page.getByRole('alert').textContent(),
    /QuotaExceededError/,
  )
  assert.equal((await book()).savedAt, last)
  assert.equal((await book()).plans.Store[0].inputNso.Jan, 2)
  assert.equal(
    await page.evaluate(() => localStorage.getItem('fcst-workbench-v2-local')),
    'old-sentinel',
  )
  await page.reload()
  await nav('商品数据源')
  await page.locator('[data-product-id="d"] [data-field="rrp"]').click()
  await click('编辑商品')
  await label('RRP').fill('0')
  await click('保存商品')
  await nav('机制拼法')
  await editStored()
  assert.equal(
    await detail.locator('[data-sku="d"] .sku-rsp').textContent(),
    '0',
  )
  await nav('商品数据源')
  await page.locator('[data-product-id="d"] [data-field="rrp"]').click()
  await click('编辑商品')
  await label('RRP').fill('6')
  await click('保存商品')
  await nav('机制拼法')
  await editStored()
  assert.equal(
    await detail.locator('[data-sku="d"] .sku-rsp').textContent(),
    '6',
  )
  assert.deepEqual(errors, [])
  console.log(
    'PASS · 1125 合成工作区：维护 SKU、库存顺序、跨计划机制与单品、拒绝混配、逐月比例与空零、三张导出表精确值、刷新/备份恢复/写满保护与旧键隔离、组件表只读源 RRP 列随绑定 SKU 与商品主档更新、NSO 千元点例与旧值提示',
  )
} finally {
  await browser.close()
}
