import assert from 'node:assert/strict'
import path from 'node:path'
import { mkdir } from 'node:fs/promises'
import { chromium } from 'playwright'
import {
  initialBook,
  publishPlan,
  workspaceKey,
} from '../src/workbench-1125.js'
import { products, recipe } from './workbench-1125-fixture.mjs'

const base = process.env.FCST_URL || 'http://127.0.0.1:5173'
const legacy = { ...recipe, id: 'sample-designated' }
const legacySeed = {
  products,
  recipes: [legacy],
  defaultWorkspace: 'products-only',
}
const existing = publishPlan(
  initialBook({
    products,
    recipes: [recipe],
    store: [
      { id: 'example-plan', kind: 'bundle', ref: recipe.id, qty: { Jan: 100 } },
    ],
    recipeArchive: { release: 'fixture', recipes: [legacy], pending: [] },
  }),
  '2026-01-02T00:00:00Z',
)
const ownedCatalogue = {
  ...existing,
  recipes: [
    recipe,
    ...Array.from({ length: 28 }, (_, i) => ({
      ...recipe,
      id: 'owned-' + i,
      name: '匿名自有机制 ' + (i + 1),
    })),
  ],
}
const sourceCatalogue = {
  ...legacySeed,
  products: Array.from({ length: 147 }, (_, i) => ({
    ...products[i % products.length],
    id: 'source-' + i, shortName: '示例商品 ' + i, fullName: '匿名来源商品 ' + i,
    类别: '示例分类', category1: '示例', channel: 'Store', omsCode: 'EXAMPLE-' + i,
    gcode: 'G-' + i, dmdUnit: 'D-' + i, cnCode: String(i).padStart(5, '0'),
  })),
  recipes: ownedCatalogue.recipes.map(r => ({
    ...r,
    lines: r.lines.map(line => ({
      ...line, sku: 'source-' + products.findIndex(p => p.id === line.sku),
    })),
  })),
  defaultRecipeIds: ownedCatalogue.recipes.map(r => r.id),
}
const evidence = process.env.FCST_EVIDENCE
if (evidence) await mkdir(evidence, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome' })
try {
  for (const [label, seed, profile] of [
    ['anonymous source catalogue', sourceCatalogue, null],
    ['historical implicit ID', legacySeed, null],
    ['stored 29 owner recipes', legacySeed, ownedCatalogue],
    [
      'explicit defaults',
      { ...legacySeed, defaultRecipeIds: [legacy.id] },
      null,
    ],
    [
      'markerless release',
      {
        ...legacySeed,
        defaultWorkspace: undefined,
        recipeRelease: { id: 'example', bindings: {} },
      },
      null,
    ],
    [
      'saved empty',
      { ...legacySeed, defaultRecipeIds: [legacy.id] },
      { ...initialBook({ products }), savedAt: '2026-01-02T00:00:00Z' },
    ],
    [
      'owned catalogue under a newer seed release',
      {
        ...legacySeed,
        defaultWorkspace: undefined,
        recipeRelease: { id: 'example', bindings: {} },
        pending: [],
      },
      existing,
    ],
  ]) {
    const ctx = await browser.newContext({
      viewport: { width: 1440, height: 900 },
    })
    try {
      if (seed)
        await ctx.route('**/data/*.local.json', (r) =>
          r.fulfill({
            json: r.request().url().includes('workbench-1125') ? seed : {},
          }),
        )
      if (profile)
        await ctx.addInitScript(
          ({ key, profile }) => {
            if (localStorage.getItem(key) === null)
              localStorage.setItem(key, JSON.stringify(profile))
          },
          { key: workspaceKey, profile },
        )
      const p = await ctx.newPage()
      p.setDefaultTimeout(5000)
      await p.goto(base + '/?version=1125')
      await p.locator('.wb1125').waitFor()
      const button = (name) =>
        p.getByRole('button', { name, exact: true }).filter({ visible: true })
      const nav = (name) =>
        p
          .locator('nav:visible')
          .getByRole('button', { name, exact: true })
          .click()
      const shot = async (name) => {
        if (evidence)
          await p.screenshot({ path: path.join(evidence, name + '.png') })
      }
      const read = () =>
        p.evaluate((k) => JSON.parse(localStorage.getItem(k)), workspaceKey)
      const src = seed
      assert.ok(src.products.length)
      await nav('机制拼法')
      const directory = p.locator('.recipe-directory tbody tr')
      assert.equal(await directory.count(), profile?.recipes.length || 0)
      if (label === 'historical implicit ID') await shot('new-empty')
      await nav('商品数据源')
      assert.equal(
        await p.locator('.product-source [data-product-id]').count(),
        src.products.length,
      )
      const fields = ['类别','category1','channel','gcode','dmdUnit','omsCode','cnCode','category','shortName','fullName','rrp','sfdy']
      const grid = await p.locator('.product-source tbody tr').evaluateAll(
        rs => rs.map(row => [...row.cells].map(cell => cell.textContent)),
      )
      assert.deepEqual(grid, src.products.map(item => fields.map(k => String(item[k] ?? ''))))
      await button('备份与状态').click()
      const dl = p.waitForEvent('download')
      await button('下载新版备份').click()
      const download = await dl,
        stream = await download.createReadStream(),
        chunks = []
      for await (const chunk of stream) chunks.push(chunk)
      const book = JSON.parse(Buffer.concat(chunks))
      await download.delete()
      assert.deepEqual(book.products, src.products)
      if (profile) assert.deepEqual(book, profile)
      assert.deepEqual(await read(), profile)
      await button('关闭').click()
      async function picker(channel) {
        await p.getByRole('tab', { name: new RegExp('^' + channel) }).click()
        await p.getByRole('button', { name: /^添加计划 · / }).click()
        await p.getByLabel('计划类型').selectOption('bundle')
        return p.getByLabel('可用机制', { exact: true })
      }
      await nav('预测总表')
      for (const channel of ['Store', 'KOL']) {
        const select = await picker(channel)
        assert.deepEqual(
          await select
            .locator('option')
            .evaluateAll((os) => os.map((o) => o.value)),
          ['', ...(profile?.recipes || []).map((r) => r.id)],
        )
        await button('关闭').click()
      }
      if (label === 'historical implicit ID') {
        await nav('机制拼法')
        await button('新增机制').click()
        await p.getByLabel('机制名称', { exact: true }).fill('匿名自建机制')
        await p.getByLabel('机制 Channel').selectOption('通用')
        await p.getByLabel('父行 RSP').fill('20')
        await button('＋ 添加组件').click()
        await p.getByLabel('商品源 SKU').click()
        await p.locator('[role=option][data-product-id=a]').click()
        await p.getByLabel('组件用途').selectOption('FG')
        await button('保存机制').click()
        const created = await read()
        assert.equal(created.recipes.length, 1)
        const own = created.recipes[0]
        await p.reload()
        await nav('机制拼法')
        await directory.press('Enter')
        await button('编辑机制').click()
        assert.equal(
          await p.getByLabel('机制名称', { exact: true }).inputValue(),
          own.name,
        )
        await button('取消').click()
        await nav('预测总表')
        for (const channel of ['Store', 'KOL']) {
          const select = await picker(channel)
          await select.selectOption(own.id)
          await button('应用到计划').click()
          assert.equal((await read()).plans[channel][0].ref, own.id)
        }
        console.log(
          'PASS owner-created recipe reopened and assigned in Store and KOL',
        )
      }
      if (label === 'markerless release') {
        await button('备份与状态').click()
        await p.locator('input[type=file]').setInputFiles({
          name: 'anonymous.json',
          mimeType: 'application/json',
          buffer: Buffer.from(JSON.stringify(existing)),
        })
        await button('确认恢复').click()
        const imported = await read()
        assert.deepEqual({ ...imported, savedAt: existing.savedAt }, existing)
        await p.reload()
        await nav('机制拼法')
        assert.equal(await directory.count(), 1)
        assert.deepEqual(await read(), imported)
        await shot('restored-catalogue')
        console.log(
          'PASS imported backup reopens with full plan, archive, refs and previous publication',
        )
      }
      console.log(
        'PASS',
        label,
        'products checked field-for-field:',
        src.products.length,
        'source recipes:',
        src.recipes.length,
        'initial recipes:',
        book.recipes.length,
      )
    } finally {
      await ctx.close()
    }
  }
} finally {
  await browser.close()
}
