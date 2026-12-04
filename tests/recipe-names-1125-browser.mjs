import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { chromium } from 'playwright'
import { initialBook, workspaceKey } from '../src/workbench-1125.js'
import { products, recipe } from './workbench-1125-fixture.mjs'

const name = '星图*2  +  雾灯 · 甲 | 乙 / 丙'
const twins = [
  { ...recipe, id: 'test-blue', name },
  { ...recipe, id: 'test-gold', name, lines: recipe.lines.filter(l => l.sku !== 'e') },
]
const archived = { ...recipe, id: 'test-archive', name: '旧图*1 + 灯 | 归档' }
const originalRecipes = [twins[0], { ...twins[1], name: '改名前的星图' }]
const original = initialBook({
  products,
  recipes: originalRecipes,
  recipeArchive: { release: 'fixture', recipes: [archived], pending: [] },
  store: [archived, ...originalRecipes].map(r => ({
    id: 'existing-' + r.id, name: r.name, kind: 'bundle', ref: r.id, qty: {}, inputNso: {},
  })),
})
const url = (process.env.FCST_URL || 'http://127.0.0.1:5173') + '/?version=1125'
const profile = await mkdtemp(path.join(os.tmpdir(), 'fcst-recipe-names-'))
async function open() {
  const ctx = await chromium.launchPersistentContext(profile, { channel: 'chrome' })
  await ctx.route('**/data/*.local.json', route => route.fulfill({ json: {} }))
  const page = ctx.pages()[0]
  await page.goto(url)
  await page.locator('.wb1125').waitFor()
  return { ctx, page }
}
const read = page => page.evaluate(k => JSON.parse(localStorage.getItem(k)), workspaceKey)
const nav = (page, name) => page.getByRole('navigation').getByRole('button', { name, exact: true }).click()
const button = (page, name) => page.getByRole('button', { name, exact: true }).filter({ visible: true })
async function directory(page) {
  await nav(page, '机制拼法')
  for (const r of twins) {
    const cell = page.locator('tr[data-recipe-id="' + r.id + '"] th')
    assert.equal(await cell.textContent(), name)
    assert.equal(await cell.innerText(), name)
  }
}
async function assertChoices(select) {
  assert.deepEqual(await select.locator('option:enabled').evaluateAll(options =>
    options.filter(o => o.value).map(o => [o.value, o.label, o.textContent]),
  ), twins.map(r => [r.id, name, name]))
}
let session
try {
  session = await open()
  let { page } = session
  await page.evaluate(([k, b]) => localStorage.setItem(k, JSON.stringify(b)), [workspaceKey, original])
  await page.reload()
  await nav(page, '机制拼法')
  const target = () => page.locator('tr[data-recipe-id="test-gold"]')
  await target().press('Enter')
  await button(page, '编辑机制').click()
  await page.getByLabel('机制名称', { exact: true }).fill(name)
  await button(page, '保存机制').click()
  await page.getByRole('dialog').waitFor({ state: 'hidden' })
  const renamed = await read(page)
  assert.deepEqual(renamed.recipes, twins)
  assert.deepEqual(renamed.plans, original.plans)
  assert.deepEqual(renamed.products, products)
  await directory(page)
  await nav(page, '预测总表')
  for (const r of twins) {
    await button(page, '添加计划 · Store').click()
    await page.getByLabel('计划类型').selectOption('bundle')
    const picker = page.getByLabel('可用机制', { exact: true })
    await assertChoices(picker)
    await picker.selectOption(r.id)
    await button(page, '应用到计划').click()
    assert.equal((await read(page)).plans.Store.at(-1).ref, r.id)
  }
  const saved = await read(page)
  assert.deepEqual(saved.plans.Store.slice(0, original.plans.Store.length), original.plans.Store)
  assert.deepEqual(saved.plans.Store.slice(-2).map(r => [r.ref, r.name]), twins.map(r => [r.id, name]))
  await session.ctx.close()
  session = await open()
  page = session.page
  assert.deepEqual(await read(page), saved)
  assert.deepEqual(saved.products, products)
  assert.deepEqual(saved.recipes, twins)
  await directory(page)
  await target().click()
  await button(page, '编辑机制').click()
  assert.equal(await page.getByLabel('机制名称', { exact: true }).inputValue(), name)
  await page.keyboard.press('Escape')
  await nav(page, '预测总表')
  for (const plan of [saved.plans.Store[0], ...saved.plans.Store.slice(-2)]) {
    const row = page.locator('tbody[data-plan="' + plan.id + '"]')
    await row.locator('.plan-link').click()
    await row.getByRole('button', { name: /^计划行选品/ }).click()
    const picker = page.getByLabel('可用机制', { exact: true })
    assert.equal(await picker.inputValue(), plan.ref)
    await assertChoices(picker)
    const selected = picker.locator('option:checked')
    assert.equal(await selected.evaluate(o => o.label), plan.name)
    assert.equal(await selected.evaluate(o => o.disabled), plan.ref === archived.id)
    await page.keyboard.press('Escape')
    await row.getByRole('button', { name: '查看机制' }).click()
    const mechanism = [archived, ...twins].find(r => r.id === plan.ref)
    const details = page.getByRole('dialog').locator('table').first()
    const codes = await details.locator('tbody tr:not(.wb-parent) td:nth-child(7)').allTextContents()
    assert.deepEqual(codes, mechanism.lines.map(l => products.find(p => p.id === l.sku).omsCode))
    await page.keyboard.press('Escape')
  }
  console.log('PASS editor save, exact names and spaces, distinct selections, archive, persisted refs and products after browser restart')
} finally {
  await session?.ctx.close()
  await rm(profile, { recursive: true, force: true })
}
