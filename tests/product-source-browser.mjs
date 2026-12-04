import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { workspaceKey } from '../src/workbench-1125.js'
import { measure } from './visual-system.mjs'

const headers = [
  '类别',
  'Category1',
  'Channel',
  'Gcode',
  '*DmdUnit',
  'OMS商家编码',
  '品牌CN码',
  'Category',
  '产品短名称',
  '产品名称',
  'RRP',
  'SF DY仓',
]
const keys = [
  '类别',
  'category1',
  'channel',
  'gcode',
  'dmdUnit',
  'omsCode',
  'cnCode',
  'category',
  'shortName',
  'fullName',
  'rrp',
  'sfdy',
]
const products = Array.from({ length: 64 }, (_, i) => ({
  id: 'example-' + i,
  类别: '示例分类',
  category1: '示例组-' + i,
  channel: '示例渠道',
  gcode: '000' + (i === 32 ? 30 : i),
  dmdUnit: '000D' + i,
  omsCode: '000OMS' + i,
  cnCode: '000CN' + i,
  category: i % 2 ? 'POSM1' : 'FG/FOC',
  shortName: i === 30 || i === 32 ? '示例同名商品' : '示例短名-' + i,
  fullName: '示例完整名称-' + i + ' · 包装及规格说明'.repeat(10),
  rrp: i === 0 ? 0 : i + 0.25,
  sfdy: i === 1 ? null : i,
  origin: '国产',
  pairType: i === 32 ? '水' : '其他',
  texture: i === 32 ? '滋润' : '',
}))
const displayed = (product) => keys.map((key) => String(product[key] ?? ''))

// Measure only the visible intersection of each cell and the scrollport.
// The sticky header correctly covers rows scrolled above the body viewport.
function probe(el) {
  const table = el.querySelector('table')
  const box = el.getBoundingClientRect()
  const left = Math.max(0, box.left + el.clientLeft)
  const right = Math.min(innerWidth, box.left + el.clientLeft + el.clientWidth)
  const top = box.top + el.clientTop
  const bottom = Math.min(innerHeight, top + el.clientHeight)
  const heads = [...table.tHead.rows[0].cells]
  const headerBottom = heads[0].getBoundingClientRect().bottom
  const result = {
    x: el.scrollLeft,
    y: el.scrollTop,
    headerOffset: heads[0].getBoundingClientRect().top - top,
    delta: 0,
    hits: 0,
    scrollbarHits: 0,
    missed: [],
    lastColumnVisible: false,
    lastRowVisible: false,
    width: document.documentElement.scrollWidth,
  }
  function check(cell, minY, maxY) {
    const r = cell.getBoundingClientRect()
    const frozenRight = heads[0].getBoundingClientRect().right
    const x1 = Math.max(cell.cellIndex ? frozenRight : left, r.left),
      x2 = Math.min(right, r.right)
    const y1 = Math.max(minY, r.top),
      y2 = Math.min(maxY, r.bottom)
    if (x2 - x1 < 3 || y2 - y1 < 3) return
    for (const x of [x1 + 1, (x1 + x2) / 2, x2 - 1]) {
      const y = (y1 + y2) / 2
      const element = document.elementFromPoint(x, y)
      // macOS overlay scrollbars intercept their own track while scrolling.
      if (element === el && (right - x <= 16 || bottom - y <= 16)) {
        result.scrollbarHits++
        continue
      }
      const hit = element?.closest('th,td')
      result.hits++
      if (hit !== cell)
        result.missed.push([
          cell.parentElement.rowIndex,
          cell.cellIndex,
          hit?.cellIndex,
          x,
          y1,
          y2,
          element?.tagName,
          element?.className,
        ])
    }
  }
  for (const head of heads) check(head, top, headerBottom)
  const rows = [...table.tBodies[0].rows]
  for (const row of rows) {
    if (
      row.getBoundingClientRect().bottom <= headerBottom ||
      row.getBoundingClientRect().top >= bottom
    )
      continue
    for (const cell of row.cells) {
      const r = cell.getBoundingClientRect(),
        h = heads[cell.cellIndex].getBoundingClientRect()
      result.delta = Math.max(
        result.delta,
        Math.abs(r.left - h.left),
        Math.abs(r.right - h.right),
      )
      check(cell, headerBottom, bottom)
    }
  }
  const last = heads.at(-1).getBoundingClientRect()
  result.lastColumnVisible = last.left >= left - 1 && last.right <= right + 1
  const finalRow = rows.at(-1).getBoundingClientRect()
  result.lastRowVisible =
    finalRow.top >= headerBottom && finalRow.bottom <= bottom + 1
  return result
}

export async function verifyProductSource(browser, base, evidence) {
  const measurements = []
  if (evidence) await mkdir(evidence, { recursive: true })
  for (const width of [1440, 1080])
    for (const theme of ['light', 'dark']) {
      const context = await browser.newContext({
        viewport: { width, height: width === 1080 ? 600 : 960 },
        colorScheme: theme,
      })
      try {
        await context.route('**/data/*.local.json', (route) =>
          route.fulfill({
            json: route.request().url().endsWith('workbench-1125.local.json')
              ? { products }
              : {},
          }),
        )
        await context.addInitScript((key) => {
          const write = Storage.prototype.setItem
          window.sourceWrites = 0
          Storage.prototype.setItem = function (k, v) {
            if (k === key) {
              if (window.failProductWrite)
                throw new DOMException('fixture', 'QuotaExceededError')
              window.sourceWrites++
            }
            return write.call(this, k, v)
          }
        }, workspaceKey)
        const page = await context.newPage()
        await page.goto(base + '/?version=1125')
        const nav = async () => {
          await page.locator('.wb1125').waitFor()
          const target = () =>
            page
              .locator('nav:visible')
              .getByRole('button', { name: '商品数据源' })
          if (!(await target().count()))
            await page.getByRole('button', { name: '打开导航' }).click()
          await target().click()
        }
        await nav()
        const grid = page.getByRole('region', { name: '商品数据源表' })
        const search = page.getByLabel('搜索商品')
        assert.equal(await page.locator('main table').count(), 1)
        assert.equal(
          await grid.locator('tbody tr[data-product-id]').count(),
          products.length,
        )
        assert.equal(
          await page.getByRole('button', { name: /按商品|源表 12 列/ }).count(),
          0,
        )
        assert.equal(
          await page.getByRole('region', { name: '商品索引' }).count(),
          0,
        )
        await search.fill(products[32].shortName)
        assert.deepEqual(
          await grid
            .locator('tbody tr')
            .evaluateAll((rs) => rs.map((r) => r.dataset.productId)),
          [products[30].id, products[32].id],
        )
        const opener = grid.locator('[data-product-id="example-32"]')
        assert.equal(
          await opener.locator('[data-field="omsCode"]').innerText(),
          products[32].omsCode,
        )
        assert.equal(await opener.getByRole('button').count(), 0)
        await search.press('Tab')
        assert.equal(
          await page
            .getByRole('button', { name: '＋ 新增商品' })
            .evaluate((e) => e === document.activeElement),
          true,
        )
        await page.keyboard.press('Tab')
        assert.equal(
          await grid.evaluate((el) => document.activeElement === el),
          true,
        )
        await page.keyboard.press('Tab')
        assert.equal(
          await page.evaluate(() => document.activeElement.dataset.productId),
          products[30].id,
        )
        await page.keyboard.press('Tab')
        assert.equal(
          await opener.evaluate((el) => document.activeElement === el),
          true,
        )
        await page.keyboard.press('Enter')
        assert.equal(
          await page
            .getByRole('dialog')
            .locator('.product-codes div')
            .filter({ hasText: 'OMS商家编码' })
            .locator('dd')
            .innerText(),
          products[32].omsCode,
        )
        await page.keyboard.press('Escape')
        await page.waitForFunction(
          () =>
            document.activeElement?.closest('tr')?.dataset.productId ===
            'example-32',
        )
        assert.equal(await page.evaluate(() => window.sourceWrites), 0)
        await page.getByLabel('搜索商品').fill('')
        await nav()
        const rows = grid.locator('tbody tr')
        await rows.first().waitFor()
        assert.deepEqual(
          await grid.locator('thead th').allTextContents(),
          headers,
        )
        const values = () =>
          rows.evaluateAll((rs) =>
            rs.map((r) => [...r.cells].map((c) => c.textContent)),
          )
        assert.deepEqual(await values(), products.map(displayed))
        const costs = await page.evaluate(measure)
        assert.ok(Math.min(costs.minima.text, costs.minima.numbers) >= 4.5)
        // Keep the approved full-width layout for the natural-width check, then
        // exercise the same 100+ px horizontal travel on a constrained viewport.
        await grid.evaluate((el) => {
          if (el.scrollWidth - el.clientWidth <= 100)
            el.style.maxWidth = el.scrollWidth - 180 + 'px'
        })
        const extent = await grid.evaluate((el) => {
          el.scrollIntoView({ block: 'nearest' })
          el.scrollTo(el.scrollWidth, el.scrollHeight)
          const end = [el.scrollLeft, el.scrollTop]
          el.scrollTo(0, 0)
          return end
        })
        assert.ok(extent[0] > 100 && extent[1] > 1000, JSON.stringify(extent))
        const [endX, endY] = extent,
          midX = Math.floor(endX / 2),
          midY = Math.floor(endY / 2)
        await grid.hover()
        await page.mouse.wheel(110, 160)
        await page.waitForFunction(() => {
          const e = document.querySelector('.product-source')
          return e.scrollLeft > 0 && e.scrollTop > 0
        })
        const positions = [
          [0, 0],
          [midX, 0],
          [endX, 0],
          [0, midY],
          [midX, midY],
          [endX, midY],
          [0, endY],
          [midX, endY],
          [endX, endY],
          [0, 0],
        ]
        for (const [index, [x, y]] of positions.entries()) {
          await grid.evaluate((el, [x, y]) => el.scrollTo(x, y), [x, y])
          await page.evaluate(
            () =>
              new Promise((r) =>
                requestAnimationFrame(() => requestAnimationFrame(r)),
              ),
          )
          const m = await grid.evaluate(probe)
          assert.deepEqual([m.x, m.y, m.width], [x, y, width])
          assert.ok(
            m.hits > 0 && m.delta <= 0.1 && Math.abs(m.headerOffset) <= 1,
            JSON.stringify(m),
          )
          assert.deepEqual(
            m.missed,
            [],
            JSON.stringify({ width, theme, index, m }),
          )
          if (x === endX) assert.ok(m.lastColumnVisible)
          if (y === endY) assert.ok(m.lastRowVisible)
          measurements.push({
            width,
            theme,
            index,
            ...m,
            minContrast: costs.minima.text,
          })
          const shot = { 0: 'origin', 4: 'middle', 8: 'end' }[index]
          if (evidence && shot)
            await page.screenshot({
              path: join(evidence, [theme, width, shot].join('-') + '.png'),
            })
        }

        const category = rows.nth(32).locator('td').nth(7)
        await category.evaluate((el) =>
          el.scrollIntoView({ block: 'center', inline: 'center' }),
        )
        assert.equal(await category.textContent(), 'FG/FOC')
        assert.ok(
          await category.evaluate((el) => {
            const text = document.createRange()
            text.selectNodeContents(el.querySelector('.source-value'))
            const r = text.getBoundingClientRect()
            return [r.left + 1, r.x + r.width / 2, r.right - 1].every(
              (x) =>
                document
                  .elementFromPoint(x, r.y + r.height / 2)
                  ?.closest('td') === el,
            )
          }),
        )
        if (evidence)
          await page.screenshot({
            path: join(evidence, theme + '-' + width + '-category.png'),
          })
        // Two products share the same display name. Click the visible ninth cell of the second one.
        const target = products[32],
          peer = products[30]
        const row = rows.nth(32),
          edit = row.locator('th .source-value')
        await edit.evaluate((el) =>
          el.scrollIntoView({ block: 'center', inline: 'center' }),
        )
        const at = await edit.evaluate((el) => {
          const b = el.getBoundingClientRect(),
            x = b.x + b.width / 2,
            y = b.y + b.height / 2
          return {
            x,
            y,
            self: el === document.elementFromPoint(x, y),
            w: b.width,
            h: b.height,
            col: el.closest('th').cellIndex,
          }
        })
        assert.equal(at.self, true)
        assert.equal(at.col, 8)
        await page.mouse.move(0, 0)
        const appearance = () =>
          row.evaluate((r) => ({
            colors: [...r.cells].map(
              (c) => getComputedStyle(c).backgroundColor,
            ),
            rect: r.getBoundingClientRect().toJSON(),
          }))
        const idle = await appearance()
        await page.mouse.move(at.x, at.y)
        const hover = await appearance()
        assert.deepEqual(hover.rect, idle.rect)
        assert.ok(hover.rect.height >= 44 && hover.rect.width >= 44)
        assert.ok(hover.colors.every((color, i) => color !== idle.colors[i]))
        assert.equal(
          await edit.evaluate((el) => getComputedStyle(el).cursor),
          'pointer',
        )
        const offset = () =>
          grid.evaluate((el) => [el.scrollLeft, el.scrollTop, scrollX, scrollY])
        const beforeOpen = await offset()
        if (evidence)
          await page.screenshot({
            path: join(evidence, theme + '-' + width + '-hover.png'),
          })
        await edit.click()
        assert.equal(
          await grid.locator('input,select,[contenteditable=true]').count(),
          0,
        )
        const dialog = page.getByRole('dialog')
        assert.equal(
          await dialog.getByRole('heading', { level: 2 }).innerText(),
          target.shortName,
        )
        assert.deepEqual(
          await dialog.locator('.product-codes dd').allTextContents(),
          [target.omsCode, target.gcode, target.dmdUnit, target.cnCode],
        )
        await dialog
          .getByRole('button', { name: '编辑商品', exact: true })
          .click()
        assert.deepEqual(
          await dialog.locator('.form-section h3').allTextContents(),
          ['商品身份', '商品编码', '价格与库存'],
        )
        assert.deepEqual(
          await dialog.locator('.form-section label span').allTextContents(),
          [
            headers[8],
            headers[9],
            headers[0],
            headers[1],
            headers[2],
            headers[7],
            ...headers.slice(3, 7),
            'RRP（元/件）',
            'SF DY仓（件）',
          ],
        )
        assert.equal(
          await dialog.getByLabel(/配套类型|产地|水乳规格/).count(),
          0,
        )
        assert.equal(
          await dialog.locator('input, select, textarea').count(),
          headers.length,
        )
        for (const [i, key] of keys.entries()) {
          assert.equal(
            await dialog.getByLabel(headers[i], { exact: true }).inputValue(),
            String(target[key] ?? ''),
          )
        }
        assert.equal(await page.evaluate(() => window.sourceWrites), 0)
        await dialog
          .getByLabel('OMS商家编码', { exact: true })
          .fill('000EDIT32')
        await dialog.getByLabel('SF DY仓', { exact: true }).fill('0')
        await dialog.getByRole('button', { name: '保存商品' }).click()
        await page.waitForFunction(
          (id) => document.activeElement?.dataset.productId === id,
          target.id,
        )
        assert.deepEqual(await offset(), beforeOpen)
        const expected = displayed({ ...target, omsCode: '000EDIT32', sfdy: 0 })
        assert.deepEqual((await values())[32], expected)
        await page.reload()
        await nav()
        await page.getByLabel('搜索商品').fill('000EDIT32')
        assert.deepEqual(await values(), [expected])
        await page.getByLabel('搜索商品').fill(peer.omsCode)
        assert.deepEqual(await values(), [displayed(peer)])
        await verifyCardEditing(
          page,
          target,
          peer,
          nav,
          evidence && join(evidence, theme + '-' + width),
        )
      } finally {
        await context.close()
      }
    }
  if (evidence)
    await writeFile(
      join(evidence, 'green.json'),
      JSON.stringify(measurements, null, 2),
    )
  console.log(
    'PASS · 商品数据源 12 列逐格、同名编辑持久化、两种桌面宽度、亮暗共四种组合各十个滚动位置',
  )
}

// Only the explicit card action can change a product, even when names coincide.
async function verifyCardEditing(page, target, peer, nav, shotPrefix) {
  const grid = page.getByRole('region', { name: '商品数据源表' })
  const search = page.getByLabel('搜索商品')
  const row = grid.locator('[data-product-id="' + target.id + '"]')
  const dialog = page.getByRole('dialog')
  const edit = (key) =>
    dialog.getByLabel(headers[keys.indexOf(key)], { exact: true })
  const open = async () => {
    await row.locator('[data-field="shortName"]').click()
    await dialog.getByRole('button', { name: '编辑商品', exact: true }).click()
  }
  const save = () => dialog.getByRole('button', { name: '保存商品' }).click()
  const state = () =>
    page.evaluate((k) => JSON.parse(localStorage.getItem(k)), workspaceKey)
  const writes = () => page.evaluate(() => window.sourceWrites)
  await search.fill(target.shortName)
  assert.equal(await grid.locator('tbody tr').count(), 2)
  const original = await state()
  for (const key of keys) {
    const text = row.locator('[data-field="' + key + '"] .source-value')
    await text.scrollIntoViewIfNeeded()
    const offset = () => grid.evaluate((el) => [el.scrollLeft, el.scrollTop, scrollY])
    const before = await offset()
    await text.click()
    assert.equal(await dialog.count(), 1)
    assert.equal(
      await dialog.locator('.product-codes dd').first().innerText(),
      original.products.find((p) => p.id === target.id).omsCode,
    )
    assert.equal(await grid.locator('input,select,[contenteditable=true]').count(), 0)
    await page.keyboard.press('Escape')
    await page.waitForFunction((id) => document.activeElement?.dataset.productId === id, target.id)
    assert.deepEqual(await offset(), before)
    assert.notEqual(await text.evaluate((el) => getComputedStyle(el.closest('td,th')).boxShadow), 'none')
  }
  assert.deepEqual(await state(), original)
  await row.focus()
  await page.keyboard.press('Enter')
  await dialog.getByRole('button', { name: '编辑商品', exact: true }).click()
  await edit('gcode').fill('00000032')
  await edit('gcode').press('Tab')
  assert.equal(
    await edit('dmdUnit').evaluate((el) => document.activeElement === el),
    true,
  )
  await edit('shortName').fill('临时名称')
  await dialog.getByRole('button', { name: '取消' }).click()
  assert.deepEqual(await state(), original)
  await open()
  assert.equal(await edit('shortName').inputValue(), target.shortName)
  await edit('shortName').fill('示例已改品名')
  await edit('gcode').fill('00000032')
  assert.deepEqual(
    await edit('category')
      .locator('option')
      .evaluateAll((os) => os.map((o) => o.value)),
    ['', 'FG/FOC', 'FG', 'FOC', 'POSM1'],
  )
  await edit('category').selectOption('POSM1')
  await edit('category').press('Shift+Tab')
  assert.equal(
    await edit('channel').evaluate((el) => el === document.activeElement),
    true,
  )
  await edit('sfdy').fill('')
  await edit('shortName').press('Enter')
  assert.equal(await writes(), 0)
  if (shotPrefix)
    await page.screenshot({ path: shotPrefix + '-product-card.png' })
  await save()
  assert.equal(
    (await state()).products.find((p) => p.id === target.id).sfdy,
    null,
  )
  assert.equal(await grid.locator('tbody tr').count(), 1)
  assert.equal(
    await grid.locator('tbody tr').getAttribute('data-product-id'),
    peer.id,
  )
  await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === '搜索商品')
  assert.equal(await search.inputValue(), target.shortName)
  await search.fill('00000032')
  for (const stock of [0, 18]) {
    await open()
    await edit('sfdy').fill(String(stock))
    await save()
    assert.equal(
      (await state()).products.find((p) => p.id === target.id).sfdy,
      stock,
    )
  }
  const saved = await state()
  assert.deepEqual(
    saved.products.find((p) => p.id === target.id),
    {
      ...original.products.find((p) => p.id === target.id),
      gcode: '00000032',
      shortName: '示例已改品名',
      category: 'POSM1',
      sfdy: 18,
    },
  )
  assert.deepEqual(
    saved.products.find((p) => p.id === peer.id),
    peer,
  )
  await page.reload()
  await nav()
  await search.fill('00000032')
  assert.deepEqual(
    await row.locator('th,td').allTextContents(),
    displayed(saved.products.find((p) => p.id === target.id)),
  )
  for (const [key, bad] of [
    ['gcode', ''],
    ['shortName', '   '],
    ['rrp', '-1'],
  ]) {
    await open()
    await edit(key).fill(bad)
    await save()
    assert.equal(await edit(key).evaluate((el) => el.validity.valid), false)
    assert.deepEqual(await state(), saved)
    await dialog.getByRole('button', { name: '取消' }).click()
  }
  await open()
  await edit('sfdy').fill('')
  await edit('sfdy').press('e')
  assert.equal(await edit('sfdy').evaluate((el) => el.validity.badInput), true)
  await save()
  assert.deepEqual(await state(), saved)
  await edit('sfdy').fill('19')
  await page.evaluate(() => (window.failProductWrite = true))
  await save()
  assert.match(
    await dialog.getByRole('alert').innerText(),
    /未写入.*QuotaExceededError/,
  )
  assert.doesNotMatch(await page.locator('.mast .status').innerText(), /已保存/)
  assert.equal(await edit('sfdy').inputValue(), '19')
  assert.deepEqual(await state(), saved)
  await page.evaluate(() => (window.failProductWrite = false))
  await save()
  assert.equal(await page.getByRole('alert').count(), 0)
  assert.equal(
    (await state()).products.find((p) => p.id === target.id).sfdy,
    19,
  )
  assert.equal(await writes(), 1)
  await search.fill('')
  await open()
  const replacements = [
    '示例组类',
    '系列二',
    '示例渠道二',
    '000A32',
    '000B32',
    '000C32',
    '000D32',
    'FOC',
    '示例终稿',
    '示例全名',
    '0.125',
    '12',
  ]
  for (const [i, key] of keys.entries()) {
    if (key === 'category') await edit(key).selectOption(replacements[i])
    else await edit(key).fill(replacements[i])
    await edit(key).press('Tab')
  }
  assert.equal(
    await dialog
      .getByRole('button', { name: '取消', exact: true })
      .evaluate((el) => el === document.activeElement),
    true,
  )
  assert.deepEqual(
    await state().then((s) => s.products.find((p) => p.id === peer.id)),
    peer,
  )
  await save()
  await page.reload()
  await nav()
  assert.deepEqual(await row.locator('th,td').allTextContents(), replacements)
  const amended = (await state()).products.find((p) => p.id === target.id)
  assert.deepEqual([amended.rrp, amended.sfdy], [0.125, 12])
  for (const key of ['pairType', 'origin', 'texture'])
    assert.equal(amended[key], target[key])
  assert.deepEqual(
    (await state()).products.filter((p) => p.id !== target.id),
    original.products.filter((p) => p.id !== target.id),
  )
}
