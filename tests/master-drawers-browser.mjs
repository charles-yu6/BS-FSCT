import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { chromium } from 'playwright'
import {
  initialBook,
  catalogDeleteIssue,
  selectionIssues,
  sharesFor,
  workspaceKey,
} from '../src/workbench-1125.js'

import { products, recipe } from './workbench-1125-fixture.mjs'

const source = {
  products,
  recipes: Array.from({ length: 32 }, (_, i) => ({ ...recipe, id: 'drawer-' + i, name: '匿名机制 ' + i, channel: 'Store' })),
}
const base = process.env.FCST_URL || 'http://127.0.0.1:5173'
const out = process.env.FCST_EVIDENCE
if (!out) throw Error('设置 FCST_EVIDENCE 为私有证据目录')
const before = !!process.env.FCST_BASELINE
const browser = await chromium.launch({ channel: 'chrome' })
const results = []
try {
  for (const [width, height] of [
    [1440, 900],
    [1080, 550],
    [380, 680],
  ].filter(([w]) => !process.env.FCST_WIDTHS || process.env.FCST_WIDTHS.split(',').includes(String(w))))
    for (const theme of ['light', 'dark']) {
      const dir = path.join(out, 'masters', width + '-' + theme)
      await fs.mkdir(dir, { recursive: true })
      const ctx = await browser.newContext({
        viewport: { width, height },
        reducedMotion: 'reduce',
        recordVideo: { dir, size: { width, height } },
      })
      await ctx.route('**/data/*.local.json', r => r.fulfill({json: {}}))
      await ctx.addInitScript(
        ({ key, theme, saved }) => {
          if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(saved))
          localStorage.setItem(key + '-theme', theme)
          const write = Storage.prototype.setItem
          Storage.prototype.setItem = function (k, v) {
            if (window.failNextMasterWrite && k === key) {
              window.failNextMasterWrite = false
              throw new DOMException(
                '专项模拟存储空间不足',
                'QuotaExceededError',
              )
            }
            return write.call(this, k, v)
          }
        },
        { key: workspaceKey, theme, saved: initialBook(source) },
      )
      const page = await ctx.newPage()
      page.setDefaultTimeout(6000)
      try {
        await page.goto(base + '/?version=1125', { waitUntil: 'networkidle' })
        const eligible = source.recipes.filter(
          (r) =>
            r.channel === 'Store' &&
            r.variants.length === 2 &&
            r.lines.length > 4 &&
            !selectionIssues(r, source.products, { allowBlankMonth: true })
              .length,
        )
        const sample = eligible[Math.floor(eligible.length / 2)]
        const other = eligible.find((r) => r.id !== sample.id)
        const target =
          source.products.find(
            (p) =>
              process.env.FCST_PROBE_OMS &&
              p.omsCode === process.env.FCST_PROBE_OMS,
          ) ||
          source.products.find(
            (p) => p.category === 'POSM1' && p.fullName !== p.shortName,
          )
        const nav = async (name) => {
          if (width === 380)
            await page.getByRole('button', { name: '打开导航' }).click()
          await page
            .getByRole('navigation')
            .getByRole('button', { name, exact: true })
            .filter({ visible: true })
            .click()
        }
        const dialog = page.getByRole('dialog')
        const button = (name) =>
          dialog.getByRole('button', { name, exact: true })
        const shot = (name) =>
          page.screenshot({ path: path.join(dir, name + '.png') })
        const pos = (grid) =>
          grid.evaluate((e) => [e.scrollLeft, e.scrollTop, window.scrollY])
        const read = () =>
          page.evaluate(
            (key) => JSON.parse(localStorage.getItem(key)),
            workspaceKey,
          )
        const focused = (loc) =>
          loc.evaluate((e) => e === document.activeElement)
        const info = { width, height, theme }
        await nav('机制拼法')
        const grid = page.locator('.recipe-directory')
        const filter = page.getByLabel('筛选机制')
        await filter.fill('Store')
        const rowFor = (r) =>
          before
            ? grid
                .locator('tbody tr')
                .nth(
                  source.recipes
                    .filter((s) => s.channel === 'Store')
                    .findIndex((s) => s.id === r.id),
                )
            : grid.locator('tr[data-recipe-id="' + r.id + '"]')
        const row = rowFor(sample)
        await row.evaluate((e) => e.scrollIntoView({ block: 'center' }))
        await grid.evaluate(
          (e) => (e.scrollLeft = (e.scrollWidth - e.clientWidth) * 0.5),
        )
        const clickCell = async (target, container) => {
          const rect = await target.boundingBox(),
            g = await container.boundingBox()
          await page.mouse.click(
            Math.min(
              g.x + g.width - 15,
              Math.max(g.x + 15, rect.x + rect.width / 2),
            ),
            rect.y + rect.height / 2,
          )
        }
        await shot('机制-目录')
        if (before) {
          await row.locator('td').last().click()
          assert.equal(await page.locator('.recipe-detail').count(), 0)
          await row.getByRole('button').click()
          await page.locator('.recipe-detail').waitFor()
          await shot('机制-编辑')
          await page
            .locator('.recipe-detail')
            .getByText('每月规格份额（%）', { exact: true })
            .click()
          await shot('机制-份额')
          console.log('PASS baseline name-only inline editing', width, theme)
          continue
        }
        await row.locator('td').last().click()
        const restore = await pos(grid)
        const heading = dialog.getByRole('heading', {
          name: sample.name,
          exact: true,
        })
        assert.ok(await focused(heading))
        await dialog.evaluate((e) => (e.dataset.sameDrawer = 'recipe'))
        assert.equal(
          await dialog
            .getByRole('table', { name: '机制组件明细' })
            .locator('tbody tr')
            .count(),
          sample.lines.length,
        )
        const overview = await dialog
          .getByRole('table', { name: '机制组件明细' })
          .locator('tbody tr')
          .evaluateAll((rs) =>
            rs.map((r) => [...r.cells].map((c) => c.innerText)),
          )
        for (const [i, l] of sample.lines.entries()) {
          const p = source.products.find((p) => p.id === l.sku)
          assert.deepEqual(overview[i].slice(1), [
            l.role,
            sample.variants.find((v) => v.id === l.group)?.name ||
              l.group ||
              '全部规格共用',
            String(l.qty ?? ''),
            String(p?.rrp ?? ''),
            l.pair || '',
          ])
        }
        await shot('机制-详情')
        const readWidth = (await dialog.boundingBox()).width
        await dialog.getByText('每月规格份额（%）', { exact: true }).click()
        assert.deepEqual(
          await dialog
            .locator('.recipe-ratio-scroll tbody tr')
            .first()
            .locator('td')
            .allTextContents(),
          [
            'Jan',
            'Feb',
            'Mar',
            'Apr',
            'May',
            'Jun',
            'Jul',
            'Aug',
            'Sep',
            'Oct',
            'Nov',
            'Dec',
          ].map((m) => String(sharesFor(sample, m)[0] ?? '')),
        )
        await button('编辑机制').click()
        assert.equal(await dialog.getAttribute('data-same-drawer'), 'recipe')
        assert.ok(await focused(dialog.getByLabel('机制名称', { exact: true })))
        await shot('机制-编辑')
        const original = (await read())?.planRun
        await dialog.getByText('每月 NSO 占比（%）', { exact: true }).click()
        const share = (i) =>
          dialog.getByLabel('Dec ' + sample.variants[i].name + ' 比例', {
            exact: true,
          })
        await share(0).fill('45')
        await share(1).fill('55')
        await shot('机制-份额')
        const outside = async () => {
          const bounds = await dialog.boundingBox()
          await page.mouse.click(bounds.x / 2, Math.min(85, bounds.height / 2))
          await dialog.waitFor({ state: 'detached' })
        }
        await outside()
        assert.ok(await focused(row))
        assert.deepEqual(await pos(grid), restore)
        const neighbor = rowFor(other)
        await neighbor.press('Enter')
        assert.ok(
          await focused(
            dialog.getByRole('heading', { name: other.name, exact: true }),
          ),
        )
        assert.equal(await button('保存机制').count(), 0)
        await page.keyboard.press('Escape')
        await row.press('Enter')
        assert.ok(await focused(dialog.getByLabel('机制名称', { exact: true })))
        await dialog.getByText('每月 NSO 占比（%）', { exact: true }).click()
        assert.equal(await share(0).inputValue(), '45')
        const kept = await pos(grid)
        await page.evaluate(() => (window.failNextMasterWrite = true))
        await button('保存机制').click()
        await dialog.getByText(/未写入.*QuotaExceededError/).waitFor()
        assert.equal(await share(1).inputValue(), '55')
        await shot('机制-保存失败')
        await button('保存机制').click()
        await dialog.waitFor({ state: 'detached' })
        assert.ok(await focused(row))
        assert.deepEqual(await pos(grid), kept)
        assert.equal(await filter.inputValue(), 'Store')
        const saved = await read()
        assert.deepEqual(
          sharesFor(
            saved.recipes.find((r) => r.id === sample.id),
            'Dec',
          ),
          [45, 55],
        )
        assert.deepEqual(saved.planRun, original)
        await shot('机制-回原行')
        const deletable = saved.recipes.find(
          (r) => !catalogDeleteIssue(saved, 'recipes', r.id),
        )
        if (deletable) {
          await filter.fill(deletable.name)
          await grid
            .locator('tr[data-recipe-id="' + deletable.id + '"]')
            .press('Enter')
          await button('编辑机制').click()
          await button('删除机制').click()
          assert.ok(await focused(button('取消')))
          assert.equal(await page.locator('dialog[open]').count(), 1)
          await page.keyboard.press('Enter')
          assert.ok(
            await focused(dialog.getByLabel('机制名称', { exact: true })),
          )
          assert.equal((await read()).recipes.length, saved.recipes.length)
          await button('取消').click()
          await filter.fill('Store')
        }

        await page
          .getByRole('button', { name: '新增机制', exact: true })
          .click()
        await dialog
          .getByLabel('机制名称', { exact: true })
          .fill('匿名新增机制')
        await outside()
        const resume = page.getByRole('button', { name: '继续新增机制' })
        assert.ok(await focused(resume))
        await resume.press('Enter')
        assert.equal(
          await dialog.getByLabel('机制名称', { exact: true }).inputValue(),
          '匿名新增机制',
        )
        await button('取消').click()
        await nav('商品数据源')
        const prodGrid = page.locator('.product-source')
        const prodFilter = page.getByLabel('搜索商品')
        await prodFilter.fill(target.shortName.slice(0, 2))
        const prod = prodGrid.locator('[data-product-id="' + target.id + '"]')
        await prod.evaluate((e) => e.scrollIntoView({ block: 'center' }))
        await prodGrid.evaluate(
          (e) => (e.scrollLeft = (e.scrollWidth - e.clientWidth) * 0.5),
        )
        await clickCell(prod.locator('td').first(), prodGrid)
        const prodPos = await pos(prodGrid)
        await dialog
          .getByRole('heading', { name: target.shortName, exact: true })
          .waitFor()
        const prodWidth = (await dialog.boundingBox()).width
        assert.ok(
          width === 380 ? readWidth === prodWidth : readWidth > prodWidth,
        )
        await dialog.evaluate((e) => (e.dataset.sameDrawer = 'product'))
        await shot('商品-详情')
        await button('编辑商品').press('Enter')
        assert.equal(await dialog.getAttribute('data-same-drawer'), 'product')
        const price = dialog.getByLabel('RRP', { exact: true })
        await price.fill('19.88')
        await shot('商品-编辑')
        await outside()
        assert.ok(await focused(prod))
        assert.deepEqual(await pos(prodGrid), prodPos)
        const nextProd = prodGrid
          .locator('tbody tr')
          .filter({ hasNotText: target.omsCode })
          .first()
        if (await nextProd.count()) {
          await nextProd.press('Enter')
          await button('编辑商品').waitFor()
          await page.keyboard.press('Escape')
        }
        await prod.press('Enter')
        assert.equal(await price.inputValue(), '19.88')
        await page.evaluate(() => (window.failNextMasterWrite = true))
        await button('保存商品').click()
        await dialog
          .getByRole('alert')
          .filter({ hasText: 'QuotaExceededError' })
          .waitFor()
        await shot('商品-保存失败')
        const finalPos = await pos(prodGrid)
        await button('保存商品').click()
        await dialog.waitFor({ state: 'detached' })
        assert.ok(await focused(prod))
        assert.deepEqual(await pos(prodGrid), finalPos)
        assert.equal(
          (await read()).products.find((p) => p.id === target.id).rrp,
          19.88,
        )
        assert.deepEqual((await read()).planRun, original)
        await shot('商品-回原行')
        results.push({
          ...info,
          recipeWidth: readWidth,
          productWidth: prodWidth,
          recipeComponents: sample.lines.length,
          recipeScroll: restore,
          productScroll: prodPos,
        })
        console.log(
          'PASS same native drawers; exact cells; resume, save failure, focus, snapshot',
          width,
          theme,
        )
      } finally {
        const v = page.video()
        await ctx.close()
        await v.saveAs(path.join(dir, '两页主档实录.webm'))
        await v.delete()
        await fs.writeFile(
          path.join(out, 'masters.json'),
          JSON.stringify(results, null, 2),
        )
      }
    }
} finally {
  await browser.close()
}
