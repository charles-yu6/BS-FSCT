import {
  editRecipe1125,
  month1125,
  openSource1125,
  variantRows,
  componentCodes,
} from './1125-test-navigation.mjs'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { measure } from './visual-system.mjs'
import { months } from '../src/model.js'
import { initialBook, readBackup, workspaceKey } from '../src/workbench-1125.js'
import { products, recipe } from './workbench-1125-fixture.mjs'

const legacySource = {
  ...recipe,
  id: 'source-example',
  referenceLines: [
    { sku: 'g', group: '', role: 'POSM1', qty: null },
    { sku: 'f', group: '', role: 'POSM1', qty: 0 },
  ],
  source: '源表示例!4',
  monthlySharesOnly: true,
  variants: recipe.variants.map((v) => ({ ...v, share: null })),
  shares: { Jan: { v1: 57, v2: 43 } },
}
const { referenceLines, ...sourceFields } = legacySource
const editableZeros = referenceLines.map((line) => ({ ...line, qty: 0 }))
const source = { ...sourceFields, lines: [...recipe.lines, ...editableZeros] }
const variantProducts = [
  ['fg-rich', '示例正装甲', 'a'],
  ['fg-light', '示例正装乙', 'a'],
  ['light-water', '示例轻型水', 'b'],
  ['light-lotion', '示例轻型乳', 'c'],
].map(([id, shortName, template]) => ({
  ...products.find((p) => p.id === template),
  id,
  shortName,
  texture: '清爽',
  gcode: 'G-' + id,
  dmdUnit: 'D-' + id,
  omsCode: 'O-' + id,
}))
const other = {
  ...source,
  id: 'second-example',
  name: '另一个示例机制',
  rsp: 40,
  shares: { Jan: { v1: 60, v2: 40 } },
  lines: [
    { sku: 'fg-rich', group: 'v1', role: 'FG', qty: 1 },
    { sku: 'a', group: '', role: 'FG', qty: 1 },
    { sku: 'b', group: 'v1', role: 'POSM1', qty: 2 },
    { sku: 'c', group: 'v1', role: 'POSM1', qty: 2 },
    { sku: 'fg-light', group: 'v2', role: 'FG', qty: 1 },
    { sku: 'light-water', group: 'v2', role: 'POSM1', qty: 2 },
    { sku: 'light-lotion', group: 'v2', role: 'POSM1', qty: 2 },
    { sku: 'e', group: '', role: 'FOC', qty: 1 },
    ...editableZeros,
  ],
}
const plan = {
  id: 'plan-example',
  name: '示例计划',
  kind: 'bundle',
  ref: source.id,
  qty: { Jan: 100, Jul: 100, Aug: 100 },
}
const twin = {
  ...products.find((p) => p.id === 'e'),
  id: 'twin',
  gcode: '000EX',
  dmdUnit: '000DX',
  omsCode: '000OX',
}
const sample = {
  products: [...products, twin, ...variantProducts],
  recipes: [source, other],
  store: [
    plan,
    { ...plan, id: 'other-plan', ref: other.id, qty: { Jan: 100 } },
  ],
  recipeArchive: {
    release: 'sample',
    recipes: [{ ...recipe, id: 'archived', name: '归档示例' }],
    pending: [{ name: '旧记录', reason: '旧来源' }],
  },
  monthlyShareSuggestions: {
    [source.id]: Object.fromEntries(months.map((m) => [m, { v1: 71, v2: 29 }])),
  },
}
const base = process.env.FCST_URL || 'http://127.0.0.1:5173'
const browser = await chromium.launch({
  channel: process.env.FCST_BROWSER || 'chrome',
  headless: !process.env.FCST_RECIPE_SHOTS,
})
try {
  const evidence = process.env.FCST_RECIPE_SHOTS
  if (evidence) await mkdir(evidence, { recursive: true })
  const metrics = []
  for (const width of [1440, 1080])
    for (const theme of ['light', 'dark']) {
      const ctx = await browser.newContext({
        viewport: { width, height: width === 1080 ? 600 : 960 },
        colorScheme: theme,
      })
      await ctx.route('**/data/*.local.json', (route) => {
        const seedRequest = route
          .request()
          .url()
          .endsWith('/workbench-1125.local.json')
        return route.fulfill({ json: seedRequest ? sample : {} })
      })
      const page = await ctx.newPage()
      page.setDefaultTimeout(6000)
      await page.addInitScript(
        ({ key, previous }) => {
          if (!localStorage.getItem(key))
            localStorage.setItem(key, JSON.stringify(previous))
          const write = Storage.prototype.setItem
          Storage.prototype.setItem = function (k, v) {
            if (k === key && window.quotaFailure)
              throw new DOMException('模拟空间不足', 'QuotaExceededError')
            if (k === key) window.writes = (window.writes || 0) + 1
            return write.call(this, k, v)
          }
        },
        {
          key: workspaceKey,
          previous: { ...initialBook(sample), recipes: [legacySource, other] },
        },
      )
      await page.goto(new URL('/?version=1125', base).href)
      // 严格发布失败分支：Jul 比例未确认 → 整次失败，报错带渠道/行/月并定位到原格，不落任何部分结果
      await page
        .getByRole('button', { name: '运行全部计划', exact: true })
        .click()
      await page
        .locator('.plan-error')
        .filter({ hasText: '本月规格比例未经确认' })
        .waitFor()
      assert.equal(await page.locator('.mast .status').innerText(), '运行失败')
      assert.match(
        await page.locator('.plan-error').innerText(),
        /Store · 示例计划 · Jul：本月规格比例未经确认/,
      )
      assert.equal(
        await page
          .locator(
            'input[data-row="plan-example"][data-month="Jul"][aria-invalid="true"]',
          )
          .count(),
        1,
      )
      const nav = async (n) => {
        if (await page.getByRole('dialog').count())
          await page.keyboard.press('Escape')
        // 与 workbench-1125-browser.mjs 相同：等应用挂载；窄屏侧边导航收起时先打开抽屉
        await page.locator('.wb1125').waitFor()
        const target = () =>
          page
            .locator('nav:visible')
            .getByRole('button', { name: n, exact: true })
        if (!(await target().count()))
          await page.getByRole('button', { name: '打开导航' }).click()
        await target().click()
        if (n === '机制拼法') await editRecipe1125(page, source.id)
      }
      const ratios = page.getByRole('table', { name: '月份比例' })
      const detail = page.locator('.recipe-detail')
      const save = detail.getByRole('button', { name: '保存机制', exact: true })
      const field = (month, i) =>
        detail.getByLabel(month + ' ' + source.variants[i].name + ' 比例', {
          exact: true,
        })
      const read = () =>
        page.evaluate((k) => JSON.parse(localStorage.getItem(k)), workspaceKey)
      assert.ok(!(await read()).planRun, '发布失败不落 planRun')
      // 严格发布契约：三展示页只读已发布快照；资料改动后须回总表显式运行才更新
      const rerun = async () => {
        await nav('预测总表')
        await page
          .getByRole('button', { name: '运行全部计划', exact: true })
          .click()
        await page
          .locator('.mast .status')
          .filter({ hasText: '已运行' })
          .waitFor()
      }
      const shot = async (stage) => {
        if (evidence)
          await page.screenshot({
            path: join(
              evidence,
              [theme, width, 'recipe', stage].join('-') + '.png',
            ),
          })
      }
      await nav('机制拼法')
      const firstRow = page.locator('.recipe-components .component-row').first()
      for (const name of ['商品源 SKU', '每套 qty', '组件用途']) {
        const control = firstRow.getByLabel(name)
        // 编辑表横向滚动后，逐项核对控件尺寸和鼠标命中位置
        await control.scrollIntoViewIfNeeded()
        assert.equal(
          await control.evaluate((el) => {
            const box = el.getBoundingClientRect()
            return (
              box.left >= 0 &&
              box.right <= innerWidth &&
              box.bottom <= innerHeight &&
              box.width >= 44 &&
              box.height >= 44 &&
              el.contains(
                document.elementFromPoint(
                  box.x + box.width / 2,
                  box.y + box.height / 2,
                ),
              )
            )
          }),
          true,
          name,
        )
      }
      await page.locator('.recipe-components').evaluate((el) => {
        el.scrollLeft = 0
      })
      assert.equal(
        await page
          .locator('.recipe-components')
          .evaluate((el) => el.scrollLeft),
        0,
      )
      const before = await read()
      // 旧格式升级在加载时写入一次（不依赖运行）；发布失败分支不额外写入、不落 planRun
      assert.deepEqual(before.recipes, [source, other])
      assert.equal(
        await page.evaluate(() => window.writes),
        1,
        '旧格式升级在加载时写入一次',
      )
      await page.reload()
      await nav('机制拼法')
      assert.equal(await page.evaluate(() => window.writes || 0), 0)
      assert.deepEqual(await read(), before)
      assert.deepEqual(
        await page.locator('.recipe-directory tbody th').allTextContents(),
        [source.name, other.name],
      )
      assert.doesNotMatch(
        await page.locator('main').innerText(),
        /查看来源机制|查看父行与组件字段|测算套数|预计件数|参考金额|历史配置待核准|关联计划与月表|源表示例!4|保存比例/,
      )
      assert.equal(await page.getByLabel('比例适用月').count(), 0)
      assert.equal(
        await detail.locator('.recipe-percentages summary').innerText(),
        '每月 NSO 占比（%）',
      )
      assert.deepEqual(
        await ratios.getByRole('columnheader').allTextContents(),
        ['规格（%） / 月份', ...months.map((_, i) => i + 1 + '月')],
      )
      assert.deepEqual(await ratios.getByRole('rowheader').allTextContents(), [
        '清爽',
        '滋润',
      ])
      assert.equal(await ratios.getByRole('spinbutton').count(), 24)
      for (const m of months) {
        assert.equal(await field(m, 0).inputValue(), m === 'Jan' ? '57' : '')
        assert.equal(await field(m, 1).inputValue(), m === 'Jan' ? '43' : '')
      }
      assert.equal(await save.isDisabled(), true)
      assert.deepEqual(await read(), before)
      // 比例只改当前格：输入、逐位删除、清空、失焦、反向编辑都不向另一格代填。
      const jul0 = field('Jul', 0)
      const jul1 = field('Jul', 1)
      await jul0.click()
      await page.keyboard.type('60')
      assert.equal(await jul0.inputValue(), '60')
      assert.equal(await jul1.inputValue(), '')
      await jul1.fill('40')
      assert.equal(await jul0.inputValue(), '60')
      // 逐位删除 60：另一格始终保持 40
      await jul0.press('End')
      await jul0.press('Backspace')
      assert.equal(await jul0.inputValue(), '6')
      assert.equal(await jul1.inputValue(), '40')
      await jul0.press('Backspace')
      assert.equal(await jul0.inputValue(), '')
      assert.equal(await jul1.inputValue(), '40')
      // 失焦也不代填、不回写
      await jul0.press('Tab')
      assert.equal(await jul0.inputValue(), '')
      assert.equal(await jul1.inputValue(), '40')
      await jul1.scrollIntoViewIfNeeded()
      await shot('ratio-no-autofill')
      // 输入 9 再清空：另一格仍不变
      await jul0.click()
      await page.keyboard.type('9')
      assert.equal(await jul0.inputValue(), '9')
      assert.equal(await jul1.inputValue(), '40')
      await jul0.press('ControlOrMeta+a')
      await jul0.press('Backspace')
      assert.equal(await jul0.inputValue(), '')
      assert.equal(await jul1.inputValue(), '40')
      // 反向编辑第二格：第一格保持原值
      await jul0.fill('60')
      await jul1.press('End')
      await jul1.press('Backspace')
      assert.equal(await jul1.inputValue(), '4')
      assert.equal(await jul0.inputValue(), '60')
      await jul1.press('Backspace')
      assert.equal(await jul1.inputValue(), '')
      assert.equal(await jul0.inputValue(), '60')
      await page.keyboard.type('40')
      assert.equal(await jul1.inputValue(), '40')
      assert.equal(await jul0.inputValue(), '60')
      // 其他月不变，草稿未写盘
      assert.equal(await field('Jan', 0).inputValue(), '57')
      assert.equal(await field('Jan', 1).inputValue(), '43')
      assert.equal(await field('Aug', 0).inputValue(), '')
      assert.equal(await field('Aug', 1).inputValue(), '')
      assert.deepEqual(await read(), before)
      await detail.getByRole('button', { name: '取消', exact: true }).click()
      await editRecipe1125(page, source.id)
      assert.equal(await jul0.inputValue(), '')
      assert.equal(await jul1.inputValue(), '')
      assert.equal(await save.isDisabled(), true)
      assert.deepEqual(await read(), before)
      const grid = detail.getByRole('region', { name: '组件拼法表' })
      const rich = variantRows(grid, 'v1')
      const light = variantRows(grid, 'v2')
      const row = (segment, sku) =>
        segment.and(grid.locator('[data-sku="' + sku + '"]'))
      const qty = (segment, sku) => row(segment, sku).getByLabel('每套 qty')
      assert.deepEqual(await grid.locator('thead th').allTextContents(), [
        '商品 / OMS',
        'Cat',
        '适用范围',
        '件 / 套',
        '源 RRP（元/件）',
        '配套组',
        '操作',
      ])
      const originalFields = detail.getByText('来源编码与原始行', {
        exact: true,
      })
      await originalFields.click()
      const parentCells = originalFields.locator('..').locator('.wb-parent td')
      assert.equal(await parentCells.nth(2).innerText(), source.name)
      assert.equal(await parentCells.nth(7).innerText(), 'Bundle')
      assert.deepEqual(
        await Promise.all(
          [4, 5, 6, 9].map((i) => parentCells.nth(i).innerText()),
        ),
        ['', '', '', ''],
      )
      assert.equal(
        await detail.getByLabel('机制名称').inputValue(),
        source.name,
      )
      assert.deepEqual(await ratios.getByRole('rowheader').allTextContents(), [
        '清爽',
        '滋润',
      ])
      for (const [segment, id] of [
        [rich, 'v1'],
        [light, 'v2'],
      ]) {
        const expected = source.lines.filter((l) => !l.group || l.group === id)
        assert.deepEqual(
          await segment.evaluateAll((rows) => rows.map((r) => r.dataset.sku)),
          expected.map((l) => l.sku),
        )
        for (const line of expected) {
          const sku = products.find((p) => p.id === line.sku),
            el = row(segment, line.sku)
          assert.deepEqual(await componentCodes(page, el), [
            sku.gcode,
            sku.dmdUnit,
            sku.omsCode,
          ])
          assert.equal(await el.getByLabel('组件用途').inputValue(), line.role)
          assert.equal(
            await el.getByLabel('适用范围').inputValue(),
            line.group || '',
          )
        }
        assert.doesNotMatch(
          (await segment.allInnerTexts()).join(' '),
          /空件数，不计|零件数，不计/,
        )
        for (const sku of ['g', 'f']) {
          const zero = row(segment, sku)
          assert.equal(await qty(segment, sku).inputValue(), '0')
          assert.equal(await qty(segment, sku).isEditable(), true)
          assert.equal(await zero.getByLabel('适用范围').inputValue(), '')
          assert.equal(await zero.getByLabel('配套组').isEditable(), true)
          assert.equal(
            await zero.getByRole('button', { name: /^移除组件/ }).isVisible(),
            true,
          )
        }
      }
      await grid.scrollIntoViewIfNeeded()
      await shot('top')
      await light.last().scrollIntoViewIfNeeded()
      await shot('second-segment')
      await grid.evaluate((el) => el.scrollTo(0, 0))
      // Removing from one segment must leave the other in place. Splitting preserves its previous qty.
      if ((await row(rich, 'e').getByLabel('适用范围').inputValue()) === '')
        await row(rich, 'e').getByLabel('适用范围').selectOption('__split')
      await row(rich, 'e')
        .getByRole('button', { name: /^移除组件/ })
        .click()
      assert.equal(await row(rich, 'e').count(), 0)
      assert.equal(await qty(light, 'e').inputValue(), '1')
      await detail.getByRole('button', { name: '取消', exact: true }).click()
      await editRecipe1125(page, source.id)
      await row(light, 'e').getByLabel('适用范围').selectOption('__split')
      await qty(rich, 'e').fill('4')
      assert.equal(await qty(light, 'e').inputValue(), '1')
      if ((await row(rich, 'e').getByLabel('适用范围').inputValue()) === '')
        await row(rich, 'e').getByLabel('适用范围').selectOption('__split')
      await row(rich, 'e')
        .getByRole('button', { name: /^移除组件/ })
        .click()
      assert.equal(await row(rich, 'e').count(), 0)
      assert.equal(await qty(light, 'e').inputValue(), '1')
      await detail.getByRole('button', { name: '取消', exact: true }).click()
      await editRecipe1125(page, source.id)
      await row(light, 'e')
        .getByRole('button', { name: /^移除组件/ })
        .click()
      assert.equal(await grid.locator('[data-sku="e"]').count(), 0)
      await detail.getByRole('button', { name: '取消', exact: true }).click()
      await editRecipe1125(page, source.id)
      assert.deepEqual(await read(), before)
      // Exercise the anchored grid with enough real controls to span both axes.
      for (let i = 0; i < 9; i++)
        await detail.getByRole('button', { name: '＋ 添加组件' }).click()
      const addedOffer = grid.locator(
        '[data-line="' + (source.lines.length + 8) + '"] .recipe-offer button',
      )
      await addedOffer.evaluate(
        (el) => new Promise((resolve) => requestAnimationFrame(resolve)),
      )
      assert.equal(
        await addedOffer.evaluate((el) => el === document.activeElement),
        true,
      )
      await grid.scrollIntoViewIfNeeded()
      const ext = await grid.evaluate((e) => [
        e.scrollWidth - e.clientWidth,
        e.scrollHeight - e.clientHeight,
      ])
      assert.ok(ext[1] > 0)
      // Desktop now has room for every code. Exercise real two-axis overflow
      // there too, using a constrained pane after checking the natural layout.
      if (!ext[0]) {
        assert.ok([1440, 1080].includes(width))
        assert.equal(await grid.locator('thead th').last().isVisible(), true)
        await grid.evaluate((e) => {
          e.style.maxWidth = '680px'
        })
        ext[0] = await grid.evaluate((e) => e.scrollWidth - e.clientWidth)
      }
      assert.ok(ext[0] > 0)
      for (const [x, y] of [
        [0, 0],
        [0.5, 0],
        [1, 0],
        [0, 0.5],
        [1, 0.5],
        [1, 1],
        [0.5, 0.5],
        [0.5, 1],
        [0, 1],
        [0, 0],
      ]) {
        await grid.evaluate(
          (e, [x, y]) =>
            e.scrollTo(
              Math.round((e.scrollWidth - e.clientWidth) * x),
              Math.round((e.scrollHeight - e.clientHeight) * y),
            ),
          [x, y],
        )
        await page.evaluate(
          () =>
            new Promise((r) =>
              requestAnimationFrame(() => requestAnimationFrame(r)),
            ),
        )
        const probe = (e) => {
          const rect = e.getBoundingClientRect(),
            head = [...e.querySelectorAll('thead th')],
            rows = [...e.querySelectorAll('tbody tr')],
            last = head.at(-1).getBoundingClientRect()
          let delta = 0,
            hits = 0,
            scrollbarHits = 0
          const missed = []
          const innerRight = rect.left + e.clientLeft + e.clientWidth
          const innerBottom = rect.top + e.clientTop + e.clientHeight
          const firstHead = head[0].getBoundingClientRect()
          const finalRow = rows.at(-1).getBoundingClientRect()
          for (const cell of head) {
            const box = cell.getBoundingClientRect(),
              left = Math.max(
                cell.cellIndex ? firstHead.right : rect.left + 1,
                box.left,
              ),
              right = Math.min(innerRight - 16, box.right)
            if (right - left < 4) continue
            const hit = document.elementFromPoint(
              (left + right) / 2,
              (box.top + box.bottom) / 2,
            )
            hits++
            if (hit?.closest('th') !== cell)
              missed.push(['head', cell.cellIndex])
          }
          for (const row of rows)
            for (const cell of row.cells) {
              const c = cell.getBoundingClientRect(),
                start = [...row.cells]
                  .slice(0, cell.cellIndex)
                  .reduce((n, c) => n + c.colSpan, 0),
                h = head[start].getBoundingClientRect(),
                end = head[start + cell.colSpan - 1].getBoundingClientRect()
              delta = Math.max(
                delta,
                Math.abs(c.left - h.left),
                Math.abs(c.right - end.right),
              )
              const left = Math.max(
                  c.left,
                  cell.cellIndex ? firstHead.right : rect.left + 2,
                ),
                right = Math.min(c.right, innerRight)
              const top = Math.max(c.top, h.bottom),
                bottom = Math.min(c.bottom, innerBottom)
              if (right - left > 4 && bottom - top > 4) {
                const x = (left + right) / 2,
                  y = (top + bottom) / 2,
                  hit = document.elementFromPoint(x, y)
                if (
                  hit === e &&
                  (innerRight - x <= 16 || innerBottom - y <= 16)
                ) {
                  scrollbarHits++
                  continue
                }
                hits++
                if (hit?.closest('th,td') !== cell)
                  missed.push([
                    row.rowIndex,
                    cell.cellIndex,
                    x,
                    y,
                    hit?.tagName,
                    hit === e ? 'scrollport' : hit?.className,
                  ])
              }
            }
          return {
            width: document.documentElement.scrollWidth,
            x: e.scrollLeft,
            y: e.scrollTop,
            delta,
            hits,
            miss: missed.length,
            missed,
            scrollbarHits,
            headerOffset: firstHead.top - rect.top - e.clientTop,
            last: last.left >= rect.left && last.right <= innerRight + 1,
            lastRow:
              finalRow.top >= firstHead.bottom &&
              finalRow.bottom <= innerBottom + 1,
          }
        }
        let g = await grid.evaluate(probe)
        const firstMiss = g.miss
        if (
          g.miss &&
          g.missed.every((point) => point.at(-1) === 'scrollport')
        ) {
          // macOS can overlay its transient horizontal scrollbar while scrolling.
          // Require the very same points to hit the intended cells after it fades.
          await page.mouse.move(2, 2)
          for (let tick = 0; tick < 15 && g.miss; tick++) {
            await new Promise((resolve) => setTimeout(resolve, 100))
            g = await grid.evaluate(probe)
          }
        }
        assert.deepEqual([g.width, g.miss], [width, 0], JSON.stringify(g))
        // 滚动位置与 headerOffset/delta 一样允许亚像素偏差（Retina 下半像素滚动）
        assert.ok(
          Math.abs(g.x - Math.round(ext[0] * x)) <= 1 &&
            Math.abs(g.y - Math.round(ext[1] * y)) <= 1,
          JSON.stringify([g.x, g.y]) +
            ' vs ' +
            JSON.stringify([Math.round(ext[0] * x), Math.round(ext[1] * y)]),
        )
        assert.ok(g.hits > 0 && g.delta < 1)
        assert.ok(Math.abs(g.headerOffset) <= 1)
        if (x === 1) assert.ok(g.last)
        if (y === 1) assert.ok(g.lastRow)
        metrics.push({ width, theme, firstMiss, ...g })
        if (x === 1 && y === 1) await shot('end')
        if (x === 0.5 && y === 0.5) await shot('middle')
      }
      await detail.getByRole('button', { name: '取消', exact: true }).click()
      await editRecipe1125(page, source.id)
      assert.equal(
        await detail.locator('.component-row').count(),
        source.lines.length,
      )
      assert.deepEqual(await read(), before)
      await row(rich, 'e').getByLabel('商品源 SKU').focus()
      for (const label of ['组件用途', '适用范围', '每套 qty']) {
        await page.keyboard.press('Tab')
        assert.equal(
          await row(rich, 'e')
            .getByLabel(label)
            .evaluate((el) => el === document.activeElement),
          true,
        )
      }
      await qty(rich, 'e').press('ControlOrMeta+a')
      await page.keyboard.insertText('2')
      assert.equal(await qty(light, 'e').inputValue(), '2')
      await qty(light, 'e').fill('1')
      const offers = row(light, 'e').getByLabel('商品源 SKU')
      await offers.click()
      const choose = page.getByRole('listbox', { name: '商品选项' })
      await page
        .getByRole('combobox', { name: '搜索商品或 Gcode' })
        .fill(twin.shortName)
      assert.deepEqual(
        await choose
          .getByRole('option')
          .evaluateAll((os) => os.map((o) => o.dataset.productId)),
        ['e', 'twin'],
      )
      await choose.locator('[data-product-id="twin"]').click()
      for (const segment of [rich, light]) {
        assert.deepEqual(await componentCodes(page, row(segment, 'twin')), [
          twin.gcode,
          twin.dmdUnit,
          twin.omsCode,
        ])
        assert.equal(await row(segment, 'e').count(), 0)
      }
      await row(light, 'twin').getByLabel('组件用途').selectOption('FOC')
      const line = row(rich, 'b')
      await line.getByLabel('每套 qty').fill('3')
      assert.equal(await detail.getByText('采用建议').count(), 0)
      await field('Jan', 1).focus()
      await page.keyboard.press('Tab')
      assert.equal(
        await field('Feb', 1).evaluate((el) => el === document.activeElement),
        true,
      )
      for (const m of ['Jan', 'Jun', 'Dec', 'Jun', 'Jan']) {
        const input = field(m, 1)
        await input.scrollIntoViewIfNeeded()
        const visible = await input.evaluate((el) => {
          const box = el.getBoundingClientRect()
          return [
            box.width >= 44,
            box.height >= 44,
            document.elementFromPoint(
              box.x + box.width / 2,
              box.y + box.height / 2,
            ) === el,
            document.documentElement.scrollWidth === innerWidth,
          ]
        })
        assert.deepEqual(visible, [true, true, true, true])
        if (m === 'Dec') await shot('december')
      }
      // 合法 0/100 需两格都明确输入，不再自动补差
      await field('Aug', 0).fill('0')
      assert.equal(await field('Aug', 1).inputValue(), '')
      await field('Aug', 1).fill('100')
      assert.equal(await field('Aug', 0).inputValue(), '0')
      await field('Jul', 0).fill('50')
      assert.equal(await field('Jul', 1).inputValue(), '')
      await field('Jul', 1).fill('40')
      for (const invalid of ['', '-1', '105']) {
        await field('Jul', 0).fill(invalid)
        await save.click()
        // 不完整或越界只拦截提示，不代填、不写盘
        assert.deepEqual(await read(), before)
        assert.equal(await field('Jul', 0).inputValue(), invalid)
        assert.equal(await field('Jul', 1).inputValue(), '40')
        if (invalid === '')
          assert.match(await detail.getByRole('alert').innerText(), /比例须为/)
      }
      await field('Jul', 0).fill('68')
      assert.equal(await field('Jul', 1).inputValue(), '40')
      await field('Jul', 1).fill('32')
      assert.equal(await field('Jul', 0).inputValue(), '68')
      assert.equal(await field('Aug', 0).inputValue(), '0')
      assert.equal(await field('Aug', 1).inputValue(), '100')
      assert.equal(await field('Sep', 0).inputValue(), '')
      assert.equal(await field('Sep', 1).inputValue(), '')
      await nav('分月明细')
      // 严格发布失败不产出部分结果：展示页没有任何已发布数据
      assert.equal(await page.locator('[data-block="plan-example"]').count(), 0)
      assert.deepEqual(await read(), before)
      await nav('机制拼法')
      await editRecipe1125(page, other.id)
      assert.equal(await field('Jul', 0).inputValue(), '')
      await editRecipe1125(page, source.id)
      assert.equal(await field('Jul', 0).inputValue(), '68')
      await page.evaluate(() => (window.quotaFailure = true))
      await save.click()
      assert.match(
        await detail.getByRole('status').innerText(),
        /QuotaExceededError/,
      )
      assert.deepEqual(await read(), before)
      assert.equal(await field('Jul', 0).inputValue(), '68')
      assert.match(await page.locator('.mast .status').innerText(), /^$/)
      await page.evaluate(() => (window.quotaFailure = false))
      await save.focus()
      await page.keyboard.press('Enter')
      const after = await read(),
        stored = after.recipes[0]
      assert.equal(await page.evaluate(() => window.writes), 1)
      // 机制改动只标记待重跑：planRun 置脏并冻结改动前目录，不产生新发布
      assert.equal(after.planRun?.dirty, true)
      assert.equal(after.planRun?.at, null)
      assert.deepEqual(stored.shareOverrides.Jul.values, { v1: 68, v2: 32 })
      assert.deepEqual(stored.shareOverrides.Aug.values, { v1: 0, v2: 100 })
      const lines = structuredClone(source.lines)
      lines[2].qty = 3
      lines[1] = { ...lines[1], sku: 'twin' }
      assert.deepEqual(after, {
        ...before,
        savedAt: after.savedAt,
        planRun: after.planRun,
        recipes: [
          {
            ...source,
            lines,
            shareOverrides: {
              Jul: stored.shareOverrides.Jul,
              Aug: stored.shareOverrides.Aug,
            },
          },
          other,
        ],
      })
      assert.deepEqual(readBackup(JSON.stringify(after)), after)
      await page.reload()
      await nav('机制拼法')
      assert.equal(await field('Jul', 0).inputValue(), '68')
      assert.equal(await line.getByLabel('每套 qty').inputValue(), '3')
      assert.deepEqual(await componentCodes(page, row(light, 'twin')), [
        twin.gcode,
        twin.dmdUnit,
        twin.omsCode,
      ])
      assert.equal(
        await row(rich, 'twin').getByLabel('组件用途').inputValue(),
        'FOC',
      )
      assert.equal(
        (await read()).recipes[0].lines.filter((l) => l.sku === 'twin').length,
        1,
      )
      await field('Jul', 0).scrollIntoViewIfNeeded()
      await shot('saved')
      const contrast = await page.evaluate(measure)
      assert.ok(contrast.minima.text >= 4.5, JSON.stringify(contrast))
      metrics.push({
        theme,
        width,
        contrast: contrast.minima.text,
        julyInput: await field('Jul', 0).boundingBox(),
        save: await save.boundingBox(),
      })
      // 保存机制并刷新后：工作区已重读新比例，但三展示页仍读旧发布（此处尚无成功发布）
      await nav('分月明细')
      assert.equal(await page.locator('[data-block="plan-example"]').count(), 0)
      // 回总表显式运行后才发布新比例与三表
      await rerun()
      assert.equal((await read()).planRun.dirty, false)
      await nav('分月明细')
      for (const [m, expected] of Object.entries({
        Jul: [100, 100, 204, 68, 64],
        Aug: [100, 100, 0, 0, 200],
        Jan: [100, 100, 171, 57, 86],
      })) {
        await month1125(page, m).click()
        assert.deepEqual(
          await page
            .locator('[data-block="plan-example"] [data-demand]')
            .allTextContents(),
          expected.map(String),
        )
      }
      await nav('机制拼法')
      await page.keyboard.press('Escape')
      const newIds = []
      for (const name of ['合成组合甲', '合成组合乙']) {
        await page
          .getByRole('button', { name: '新增机制', exact: true })
          .click()
        await detail.getByLabel('机制名称', { exact: true }).fill(name)
        await detail.getByLabel('父行 RSP').fill('20')
        await detail.getByRole('button', { name: '＋ 添加组件' }).click()
        await detail.getByLabel('商品源 SKU').click()
        await page.locator('[role="option"][data-product-id="a"]').click()
        await detail.getByLabel('组件用途').selectOption('FG')
        assert.equal(await ratios.count(), 0)
        if (newIds.length) {
          const previous = await read()
          await save.click()
          assert.match(
            await detail.getByRole('alert').innerText(),
            /同一渠道已有相同配方/,
          )
          assert.deepEqual(await read(), previous)
          await detail.getByLabel('机制 Channel').selectOption('KOL')
        }
        await save.click()
        newIds.push((await read()).recipes.at(-1).id)
      }
      assert.equal(new Set([source.id, other.id, ...newIds]).size, 4)
      const expanded = await read()
      assert.deepEqual(expanded.recipes.slice(0, 2), after.recipes)
      assert.deepEqual(expanded.plans, before.plans)
      assert.deepEqual(expanded.recipeArchive, before.recipeArchive)
      await page.reload()
      await nav('机制拼法')
      for (const entry of expanded.recipes.slice(2)) {
        await editRecipe1125(page, entry.id)
        assert.equal(
          await detail.getByLabel('机制名称', { exact: true }).inputValue(),
          entry.name,
        )
        assert.equal(
          await detail.getByLabel('商品源 SKU').getAttribute('data-product-id'),
          'a',
        )
        assert.equal(await detail.getByLabel('组件用途').inputValue(), 'FG')
        assert.deepEqual(entry.lines, [
          { sku: 'a', role: 'FG', qty: 1, group: '' },
        ])
      }
      await editRecipe1125(page, source.id)
      const single = expanded.recipes.at(-1)
      await editRecipe1125(page, single.id)
      await detail.getByText('规格名称', { exact: true }).click()
      await detail.getByRole('button', { name: '添加规格' }).click()
      await detail.getByLabel('规格名 1').fill('合成单规格')
      await detail.locator('.recipe-percentages summary').click()
      await detail.getByLabel('Jan 合成单规格 比例').fill('100')
      const only = grid.locator('.component-row')
      const group = await only
        .getByLabel('适用范围')
        .getByRole('option', { name: '合成单规格', exact: true })
        .getAttribute('value')
      await only.getByLabel('适用范围').selectOption(group)
      await save.click()
      const singleSaved = await read()
      assert.equal(
        singleSaved.recipes.at(-1).lines[0].group,
        singleSaved.recipes.at(-1).variants[0].id,
      )
      assert.deepEqual(
        singleSaved.recipes.slice(0, -1),
        expanded.recipes.slice(0, -1),
      )
      await page.reload()
      await nav('机制拼法')
      await editRecipe1125(page, single.id)
      assert.equal(
        await only.getByLabel('商品源 SKU').getAttribute('data-product-id'),
        'a',
      )
      assert.equal(
        await detail.getByLabel('Jan 合成单规格 比例').inputValue(),
        '100',
      )
      await editRecipe1125(page, source.id)
      const otherBlock = page.locator('[data-source-block="other-plan"]')
      const verifyJan = async (foc) => {
        await nav('分月明细')
        await month1125(page, 'Jan').click()
        await openSource1125(page)
        assert.deepEqual(
          await otherBlock
            .locator('tr.component')
            .evaluateAll((rows) =>
              rows.map((r) => [
                r.cells[6].textContent,
                r.cells[7].textContent,
                r.querySelector('[data-source-demand]').textContent,
                r.cells[r.cells.length - 1].textContent,
              ]),
            ),
          // 已运行块按发布机制的规格顺序分段：滋润全段（含共用件按机制原行序）→ 清爽全段
          [
            ['O-fg-rich', 'FG', '60', '滋润 · 60%'],
            ['DEMO-a', 'FG', '100', '公共 · 100%'],
            ['DEMO-b', 'POSM1', '120', '滋润 · 60%'],
            ['DEMO-c', 'POSM1', '120', '滋润 · 60%'],
            ...(foc === '100' ? [['DEMO-e', 'FOC', foc, '公共 · 100%']] : []),
            ['O-fg-light', 'FG', '40', '清爽 · 40%'],
            ['O-light-water', 'POSM1', '80', '清爽 · 40%'],
            ['O-light-lotion', 'POSM1', '80', '清爽 · 40%'],
            ...(foc === '100' ? [] : [['DEMO-e', 'FOC', foc, '清爽 · 40%']]),
          ],
        )
      }
      await verifyJan('100')
      await nav('机制拼法')
      await editRecipe1125(page, other.id)
      if ((await row(rich, 'e').getByLabel('适用范围').inputValue()) === '')
        await row(rich, 'e').getByLabel('适用范围').selectOption('__split')
      await row(rich, 'e')
        .getByRole('button', { name: /^移除组件/ })
        .click()
      await save.click()
      const scoped = await read()
      assert.deepEqual(scoped.recipes[1], {
        ...other,
        lines: other.lines.map((l) =>
          l.sku === 'e' ? { ...l, group: 'v2' } : l,
        ),
      })
      assert.deepEqual(scoped.plans, before.plans)
      assert.deepEqual(scoped.recipeArchive, before.recipeArchive)
      assert.deepEqual(scoped.recipes[0], singleSaved.recipes[0])
      await page.reload()
      await verifyJan('100') // 保存并刷新后三展示页仍读旧发布
      await rerun()
      await verifyJan('40') // 回总表重新运行后才看到新拼法
      await nav('机制拼法')
      await editRecipe1125(page, other.id)
      assert.equal(await row(rich, 'e').count(), 0)
      assert.equal(await qty(light, 'e').inputValue(), '1')
      await editRecipe1125(page, source.id)
      const second = await ctx.newPage()
      await second.goto(new URL('/?version=1125', base).href)
      await second.locator('.wb1125').waitFor()
      const secondNav = () =>
        second
          .locator('nav:visible')
          .getByRole('button', { name: '机制拼法', exact: true })
      if (!(await secondNav().count()))
        await second.getByRole('button', { name: '打开导航' }).click()
      await secondNav().click()
      await editRecipe1125(second, source.id)
      const december = second.getByLabel('Dec 滋润 比例', { exact: true })
      assert.equal(await december.inputValue(), '')
      await december.fill('71')
      assert.equal(await second.getByLabel('Dec 清爽 比例').inputValue(), '')
      await second.getByLabel('Dec 清爽 比例', { exact: true }).fill('29')
      assert.equal(await december.inputValue(), '71')
      await second
        .getByRole('button', { name: '保存机制', exact: true })
        .click()
      const winner = await read()
      await field('Jul', 0).fill('100')
      assert.equal(await field('Jul', 1).inputValue(), '32')
      await field('Jul', 1).fill('0')
      assert.equal(await field('Jul', 0).inputValue(), '100')
      await save.click()
      assert.match(await detail.getByRole('status').innerText(), /其他页签/)
      assert.deepEqual(await read(), winner)
      assert.deepEqual(winner.recipes[0].shareOverrides.Jul.values, {
        v1: 68,
        v2: 32,
      })
      assert.deepEqual(winner.recipes[0].shareOverrides.Dec.values, {
        v1: 71,
        v2: 29,
      })
      await page.reload()
      await nav('机制拼法')
      const state = await read()
      const input = qty(rich, 'g')
      await input.focus()
      await input.press('ControlOrMeta+a')
      await page.keyboard.press('-')
      assert.equal(await input.evaluate((el) => el.validity.badInput), true)
      await page.keyboard.press('1')
      assert.equal(await input.inputValue(), '-1')
      await save.click()
      assert.equal(
        await input.evaluate((el) => el.validity.rangeUnderflow),
        true,
      )
      assert.deepEqual(await read(), state)
      for (const [entry, expected] of [
        ['1', 100],
        ['0', 0],
      ]) {
        if (entry === '0') {
          // 件数必填。清空须保留草稿和前次存档，显式 0 才可保存。
          const previous = await read()
          await qty(rich, 'g').fill('')
          assert.equal(await qty(light, 'g').inputValue(), '')
          await save.click()
          assert.equal(
            await qty(rich, 'g').evaluate((e) => e.validity.valueMissing),
            true,
          )
          assert.deepEqual(await read(), previous)
        }
        await qty(rich, 'g').fill(entry)
        assert.equal(await qty(light, 'g').inputValue(), entry)
        await save.click()
        assert.equal(await page.getByRole('dialog').count(), 0)
        await page.reload()
        await nav('机制拼法')
        assert.equal(await qty(rich, 'g').inputValue(), entry)
        assert.equal(
          (await read()).recipes[0].lines.find((l) => l.sku === 'g').qty,
          Number(entry),
        )
        await rerun()
        await nav('分月明细')
        await month1125(page, 'Jan').click()
        await openSource1125(page)
        const part = page
          .locator('[data-source-block="plan-example"] tr.component')
          .filter({ has: page.getByText('DEMO-g', { exact: true }) })
        assert.deepEqual(
          await part.locator('[data-source-demand]').allTextContents(),
          expected ? [String(expected)] : [],
        )
        await nav('机制拼法')
      }
      assert.deepEqual((await read()).recipes, state.recipes)
      // 全部主动清空可存为空：清掉已存的 Dec 两格后保存，月份回到空白
      await field('Dec', 0).fill('')
      assert.equal(await field('Dec', 1).inputValue(), '29')
      await field('Dec', 1).fill('')
      assert.equal(await field('Dec', 0).inputValue(), '')
      await save.click()
      assert.deepEqual((await read()).recipes[0].shareOverrides.Dec.values, {
        v1: null,
        v2: null,
      })
      await page.reload()
      await nav('机制拼法')
      assert.equal(await field('Dec', 0).inputValue(), '')
      assert.equal(await field('Dec', 1).inputValue(), '')
      assert.equal(await field('Jul', 0).inputValue(), '68')
      assert.equal(await field('Jul', 1).inputValue(), '32')
      await ctx.close()
    }
  if (evidence)
    await writeFile(
      join(evidence, 'recipe-measurements.json'),
      JSON.stringify(metrics, null, 2),
    )
  console.log(
    'PASS · 严格发布失败定位不落盘、保存后旧发布快照与总表重跑更新、单父行与分段完整配方、同名 SKU 三码、共用/专用和单段移除、100 套分月与未选零贡献、单规格/无规格、比例逐格输入不代填与清空存空、两月整套保存及冲突、两种桌面宽度、亮暗共四种组合',
  )
} finally {
  await browser.close()
}
