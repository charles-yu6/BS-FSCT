import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import path from 'node:path'
import { chromium } from 'playwright'

const base = process.env.FCST_URL || 'http://127.0.0.1:5173'
const shots = process.env.FCST_SHOTS
if (shots) await mkdir(shots, { recursive: true })
const browser = await chromium.launch({
  channel: process.env.FCST_BROWSER || 'chrome',
  args: ['--disable-background-networking'],
})
const page = await browser.newPage({
  viewport: { width: 1440, height: 1000 },
  colorScheme: 'light',
})
page.setDefaultTimeout(6500)
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
async function shot(name) {
  if (shots)
    await page.screenshot({
      path: path.join(shots, name + '.png'),
      animations: 'disabled',
    })
}
const button = (name) => page.getByRole('button', { name, exact: true })
const label = (name) => page.getByLabel(name, { exact: true })
const read = async (name) => (await label(name).textContent()).trim()
const click = (name) => button(name).click()
const fill = (name, value) => label(name).fill(String(value))
const title = (name) => label(name).getAttribute('title')
async function selectFirst(row, index = 0) {
  await click('选择机制 ' + row)
  await page
    .getByRole('listbox', { name: '机制选项' })
    .getByRole('option')
    .nth(index)
    .click()
}
async function generate() {
  await click('运行')
  await page
    .getByRole('status')
    .filter({ hasText: '已生成 Jan–Dec，12 页' })
    .waitFor()
}
try {
  await page.goto(base, { waitUntil: 'networkidle' })
  await page.getByRole('heading', { name: '销售预测总表' }).waitFor()
  assert.equal(await button('分月明细').isDisabled(), true)
  assert.equal(await read('Jan UNITS 1'), '')
  await shot('01-empty')
  await selectFirst(1)
  assert.equal(await label('RSP 1').inputValue(), '')
  await fill('RSP 1', 1800)
  await fill('Jan NSO 1', 2620000)
  await fill('Feb NSO 1', 324000)
  assert.equal(await read('Jan UNITS 1'), '')
  await generate()
  assert.equal(Number(await title('Jan UNITS 1')), 2620000 / 1800)
  assert.equal(await read('Feb UNITS 1'), '180')
  assert.equal(await read('Mar UNITS 1'), '0')
  assert.equal(
    await page.locator('.grid-scroll').evaluate((el) => el.scrollLeft > 0),
    true,
  )
  await shot('02-units')
  await page.locator('.lib-table tbody button').first().click()
  await page.getByRole('dialog').waitFor()
  await shot('03-editor')
  await click('关闭')
  await click('分月明细')
  assert.equal(await page.locator('.months button').count(), 12)
  for (const m of 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(
    ' ',
  )) {
    await click(m)
    await page.getByRole('heading', { name: m + ' 机制明细' }).waitFor()
  }
  await click('Jan')
  assert.equal(Number(await label('N 1').inputValue()), 2620000 / 1800)
  const originalL = Number(await label('L 1-1').inputValue())
  const originalO = Number(await title('O 1-1'))
  const ratio = originalO / (originalL * (2620000 / 1800))
  const positionBeforeEdit = await label('N 1').boundingBox()
  await fill('N 1', 100)
  assert.equal((await label('N 1').boundingBox()).y, positionBeforeEdit.y)
  await fill('L 1-1', 3)
  await label('L 1-1').press('Tab')
  assert.equal(Number(await title('O 1-1')), 100 * 3 * ratio)
  await shot('04-month')
  await click('Feb')
  assert.equal(await label('N 1').inputValue(), '180')
  await click('预测总表')
  await click('NSO')
  await fill('Jan NSO 1', 360000)
  assert.equal(await read('Jan UNITS 1'), '')
  await click('运行')
  await page.getByRole('dialog').getByText('2', { exact: true }).waitFor()
  await click('取消')
  assert.equal(await read('Jan UNITS 1'), '')
  await click('运行')
  await click('保留手改')
  assert.equal(await read('Jan UNITS 1'), '200')
  await click('切换暗色')
  await shot('05-dark')
  await page.reload({ waitUntil: 'networkidle' })
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark')
  await click('分月明细')
  assert.equal(await label('N 1').inputValue(), '100')
  assert.equal(Number(await title('O 1-1')), 100 * 3 * ratio)
  await click('预测总表')
  await click('NSO')
  await selectFirst(1, 1)
  await click('运行')
  await page
    .getByRole('dialog')
    .getByText(/2 处手改暂时无法匹配/)
    .waitFor()
  await click('保留手改')
  await page.getByRole('button', { name: /2 处月表手改.*2 处暂未匹配/ }).click()
  assert.equal(await page.getByRole('dialog').locator('li').count(), 2)
  await click('关闭')
  await click('分月明细')
  assert.equal(await label('N 1').inputValue(), '200')
  await click('预测总表')
  await click('NSO')
  await selectFirst(1)
  await click('运行')
  await click('保留手改')
  await click('分月明细')
  assert.equal(await label('N 1').inputValue(), '100')
  await click('预测总表')
  await click('运行')
  await click('覆盖手改')
  await click('分月明细')
  assert.equal(await label('N 1').inputValue(), '200')
  assert.equal(Number(await label('L 1-1').inputValue()), originalL)
  await click('预测总表')
  await click('NSO')
  await selectFirst(2)
  await fill('RSP 1', 0)
  await generate()
  assert.equal(await read('Jan UNITS 1'), '')
  assert.equal(await read('Jan UNITS 2'), '')
  await page.getByRole('alert').filter({ hasText: '1 行缺 RSP' }).waitFor()
  await page.getByRole('alert').filter({ hasText: '1 行RSP 为 0' }).waitFor()
  await click('分月明细')
  assert.equal(await read('O 1-1'), '—')
  await click('预测总表')
  await click('切换亮色')
  await click('新建套装')
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('套装名', { exact: true }).fill('键盘测试套组')
  await dialog.getByLabel('参考 RSP（元）').fill('100')
  for (const i of [1, 2]) {
    await fill('品名 ' + i, '示例 ' + i)
    await fill('SKU ' + i, 'SKU-00' + i)
    await fill('单价 ' + i, 100)
  }
  const ratios = dialog.getByLabel('比例', { exact: true })
  await ratios.nth(0).fill('0.7')
  await click('保存套装')
  await dialog.getByRole('alert').waitFor()
  await ratios.nth(1).fill('0.3')
  await click('保存套装')
  await fill('搜索机制库', '键盘测试')
  await page.locator('.lib-table tbody button').first().click()
  await dialog.getByLabel('套装名', { exact: true }).fill('键盘测试改名')
  await click('保存套装')
  await click('添加计划行')
  await click('选择机制 5')
  await fill('搜索可选套装', '键盘测试')
  await label('搜索可选套装').press('ArrowDown')
  await label('搜索可选套装').press('Enter')
  assert.equal(await button('选择机制 5').innerText(), '键盘测试改名')
  await fill('RSP 5', 100)
  await fill('Jan NSO 5', 1000)
  await generate()
  await click('分月明细')
  assert.equal(Number(await title('O 3-1')), 7)
  assert.equal(Number(await title('O 3-2')), 3)
  await click('预测总表')
  await fill('搜索机制库', '键盘测试')
  await page.locator('.lib-table tbody button').first().click()
  await click('删除套装')
  await dialog.getByText(/计划正在使用/).waitFor()
  await click('返回')
  await click('关闭')
  await click('NSO')
  await click('移除计划行 5')
  await click('移除计划行')
  await page.locator('.lib-table tbody button').first().click()
  await click('删除套装')
  await click('确认删除')
  assert.equal(await page.locator('.lib-table tbody tr').count(), 0)
  // An absent local file must initialize a separate, usable sample workbook.
  await page.route('**/data/seed.local.json', (r) =>
    r.fulfill({ status: 404, body: '' }),
  )
  await page.reload({ waitUntil: 'networkidle' })
  await page.getByText('示例机制库', { exact: false }).first().waitFor()
  await selectFirst(1)
  assert.equal(await button('选择机制 1').innerText(), '套组 A')
  await fill('RSP 1', 1800)
  await fill('Feb NSO 1', 324000)
  await generate()
  await click('分月明细')
  await click('Feb')
  assert.equal(Number(await title('O 1-3')), 216)
  assert.deepEqual(errors, [])
  console.log(
    'PASS · explicit run, 12 tabs, full-precision units, N/L, override choices and identity, refresh, blank/zero RSP, split validation, keyboard search, CRUD, dark mode, sample fallback',
  )
} finally {
  await browser.close()
}
