import { ceilUnits } from '../src/unit-count.js'
import assert from 'node:assert/strict'
import { mkdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import JSZip from 'jszip'
import { serveTestCatalog } from './catalog-fixture.mjs'
import { serializeBackup } from '../src/storage.js'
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
const row = (n) => page.locator('tr[data-index="' + n + '"]')
const button = (name) =>
  /^选择机制 /.test(name)
    ? row(name.split(' ')[1]).locator('.pick')
    : page.getByRole('button', { name, exact: true })
const months = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ')
function label(name) {
  const [field, type, n] = name.split(' ')
  if (field === 'RSP') return row(type).locator('[data-col="0"]')
  if (type === 'UNITS')
    return row(n)
      .locator('xpath=following-sibling::tr[1]')
      .locator('[data-month="' + months.indexOf(field) + '"]')
  if (months.includes(field))
    return row(n).locator('[data-col="' + (months.indexOf(field) + 1) + '"]')
  return page.getByLabel(name, { exact: true })
}
async function read(name) {
  return (await label(name).textContent()).trim()
}
const click = (name) => button(name).click()
async function fill(name, value) {
  await label(name).fill(String(value))
}
async function title(name) {
  return label(name).getAttribute('title')
}
async function catalog() {
  if ((await page.locator('.catalog-fold').getAttribute('open')) === null)
    await page.locator('.catalog-fold summary').click()
}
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
async function restoreBook(profile, book) {
  await click('本地备份')
  await label('选择 JSON 备份').setInputFiles({
    name: 'previous.json',
    mimeType: 'application/json',
    buffer: Buffer.from(serializeBackup(profile, book)),
  })
  await click('确认恢复')
}
const book = (profile) =>
  page.evaluate(
    (p) => JSON.parse(localStorage.getItem('fcst-workbench-v2-' + p)),
    profile,
  )
try {
  await serveTestCatalog(page)
  const sample = JSON.parse(
    await readFile(new URL('../data/seed.sample.json', import.meta.url)),
  )
  await page.route('**/data/seed.local.json', (r) =>
    r.fulfill({ json: sample }),
  )
  const master = Object.fromEntries(
    ['FG', 'FOC', 'POSM'].map((category) => [category, { rows: [] }]),
  )
  await page.route('**/data/delivery.local.json', (r) =>
    r.fulfill({ json: master }),
  )
  // Exercise the original editable grid independently of any private BB dataset.
  await page.route('**/data/bb.local.json', (r) =>
    r.fulfill({ status: 404, body: '' }),
  )
  await page.goto(base + '/?version=2', { waitUntil: 'networkidle' })
  await page.getByRole('heading', { name: '销售预测总表' }).waitFor()
  assert.equal(await button('分月明细').isDisabled(), true)
  assert.equal(await read('Jan UNITS 1'), '')
  await shot('01-empty')
  assert.equal(await label('RSP 1').inputValue(), '')
  // A sample's RRP is reference-only, even after running and restoring the draft.
  await selectFirst(2, 2)
  assert.match(await row(2).innerText(), /POSM 小样 · 仅赠/)
  const referencePrice = row(2).getByTitle('商品参考价，仅赠')
  const giftMetric = row(2).locator('xpath=following-sibling::tr[1]').getByRole('rowheader', { name: '赠送件数' })
  for (const width of [380, 1440]) {
    await page.setViewportSize({ width, height: width === 380 ? 820 : 1000 })
    for (const cell of [referencePrice, giftMetric]) {
      const fits = await cell.evaluate(el => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight)
      assert.ok(fits, (await cell.innerText()) + ' should fit at ' + width + ' px')
    }
  }
  assert.match(await referencePrice.innerText(), /RRP 参考\s+233/)
  assert.equal(await row(2).locator('input').count(), 0)
  const giftInput = page.getByLabel('测试商品 3 · Jan 赠送件数', { exact: true })
  await giftInput.fill('2')
  await generate()
  await page.reload({ waitUntil: 'networkidle' })
  assert.equal(await giftInput.inputValue(), '2')
  for (const [metric, expected] of [['NSO', ''], ['Unit', ''], ['赠送件数', '2']]) {
    assert.equal(await page.locator('[data-total-row="' + metric + '"] [data-total="0"]').innerText(), expected)
  }
  const giftRun = (await book('local')).run[0]
  assert.equal(giftRun.issue, '')
  assert.equal(giftRun.units[0], 2)
  await click('POSM')
  const giftDownload = page.waitForEvent('download')
  await click('导出 3 张表')
  const giftZip = await JSZip.loadAsync(await readFile(await (await giftDownload).path()))
  const giftSheet = await giftZip.file('xl/worksheets/sheet1.xml').async('text')
  const giftRecord = [...giftSheet.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)]
    .find(match => match[1].includes('TEST-OMS3'))
  assert.ok(giftRecord)
  assert.match(giftRecord[1], /<c r="I\d+"[^>]*><v>2<\/v><\/c>/)
  for (const sheet of [2, 3])
    assert.ok(!(await giftZip.file('xl/worksheets/sheet' + sheet + '.xml').async('text')).includes('TEST-OMS3'))
  // Earlier versions stored a sample as 466 NSO / 233 RSP. Restore its two units.
  const previousGift = await book('local')
  const legacyRow = previousGift.rows[1]
  delete legacyRow.inputUnits
  legacyRow.nso[0] = 466
  legacyRow.rsp = 233
  await click('预测总表')
  await restoreBook('local', previousGift)
  assert.equal(await giftInput.inputValue(), '2')
  assert.equal(await page.locator('[data-total-row="NSO"] [data-total="0"]').innerText(), '')
  await giftInput.fill('3')
  await generate()
  assert.equal((await book('local')).run[0].units[0], 3)
  await page.evaluate(() => localStorage.clear())
  await page.reload({ waitUntil: 'networkidle' })
  await selectFirst(1)
  assert.equal(await label('RSP 1').inputValue(), '3800')
  assert.equal(
    await row(1)
      .getByText(/已保留你的/)
      .count(),
    0,
  )
  await fill('RSP 1', 2000)
  await selectFirst(1)
  assert.equal(await label('RSP 1').inputValue(), '2000')
  assert.equal(
    await row(1).getByText('目录价 3,800，已保留你的 2,000').count(),
    1,
  )
  await fill('Jan NSO 1', 380000)
  await generate()
  assert.equal(await read('Jan UNITS 1'), '190')
  await click('FG')
  const exported = page.waitForEvent('download')
  await click('导出 3 张表')
  const zip = await JSZip.loadAsync(
    await readFile(await (await exported).path()),
  )
  const fg = await zip.file('xl/worksheets/sheet3.xml').async('text')
  const item = [...fg.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)].find((m) =>
    m[1].includes('TEST-OMS1'),
  )
  assert.ok(item)
  assert.match(item[1], /<c r="O\d+"[^>]*><v>114<\/v><\/c>/)
  await click('预测总表')
  await fill('RSP 1', 1800)
  await fill('Jan NSO 1', 2620000)
  await fill('Feb NSO 1', 324000)
  assert.equal(await read('Jan UNITS 1'), '')
  await generate()
  assert.equal(Number(await title('Jan UNITS 1')), ceilUnits(2620000 / 1800))
  assert.equal(await read('Feb UNITS 1'), '180')
  assert.equal(await read('Mar UNITS 1'), '')
  assert.equal(await button('查看套数').count(), 0)
  assert.equal(
    await page.locator('.finance-sheet .column-labels th').count(),
    17,
  )
  await shot('02-units')
  await catalog()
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
  assert.equal(Number(await label('N 1').inputValue()), ceilUnits(2620000 / 1800))
  const ratioText = await label('O 1-1').locator('..').locator('td').nth(5).innerText()
  const ratio = Number(ratioText.split('×').at(-1).trim())
  const positionBeforeEdit = await label('N 1').boundingBox()
  await fill('N 1', 100)
  assert.equal((await label('N 1').boundingBox()).y, positionBeforeEdit.y)
  await fill('L 1-1', 3)
  await label('L 1-1').press('Tab')
  assert.equal(Number(await title('O 1-1')), ceilUnits(100 * 3 * ratio))
  await shot('04-month')
  await click('Feb')
  assert.equal(await label('N 1').inputValue(), '180')
  await click('预测总表')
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
  assert.equal(Number(await title('O 1-1')), ceilUnits(100 * 3 * ratio))
  await click('预测总表')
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
  await selectFirst(2)
  await fill('RSP 2', '')
  await fill('RSP 1', 0)
  await selectFirst(1)
  assert.equal(await label('RSP 1').inputValue(), '0')
  assert.equal(await row(1).getByText('目录价 3,800，已保留你的 0').count(), 1)
  await generate()
  assert.equal(await read('Jan UNITS 1'), '')
  assert.equal(await read('Jan UNITS 2'), '')
  assert.equal(await label('RSP 1').getAttribute('title'), 'RSP 为 0')
  assert.equal(await label('RSP 2').getAttribute('title'), '缺 RSP')
  assert.deepEqual(
    await page
      .locator('td.needs-price')
      .evaluateAll((cells) =>
        cells
          .map((td) => [Number(td.closest('tr').dataset.index), td.title])
          .sort((a, b) => a[0] - b[0]),
      ),
    [
      [1, 'RSP 为 0'],
      [2, '缺 RSP'],
      [3, '缺 RSP'],
      [4, '缺 RSP'],
    ],
  )
  await click('分月明细')
  assert.equal(await read('O 1-1'), '—')
  await click('预测总表')
  await click('切换亮色')
  await catalog()
  await click('新建套装')
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('套装名', { exact: true }).fill('键盘测试套组')
  await dialog.getByLabel('参考 RSP（元）').fill('100')
  for (const i of [1, 2]) {
    assert.equal(await label('类别 ' + i).inputValue(), '')
    await fill('品名 ' + i, '测试商品 ' + i)
    await fill('SKU ' + i, 'TEST-OMS' + i)
    await fill('单价 ' + i, 100)
  }
  await click('保存套装')
  assert.match(await dialog.getByRole('alert').innerText(), /用途/)
  await fill('SKU 1', '未知编码')
  assert.match(await label('类别 1').innerText(), /待核/)
  await click('保存套装')
  assert.match(await dialog.getByRole('alert').innerText(), /待核/)
  await fill('品名 1', '测试商品 3')
  await fill('SKU 1', 'TEST-OMS3')
  assert.deepEqual(await label('类别 1').locator('option[value]:not([value=""])').allTextContents(), ['POSM'])
  await label('类别 1').selectOption('POSM1')
  assert.deepEqual(await label('类别 2').locator('option[value]:not([value=""])').allTextContents(), ['FG', 'FOC'])
  await label('类别 2').selectOption('FG')
  const ratios = dialog.getByLabel('比例', { exact: true })
  await ratios.nth(0).fill('0.7')
  await click('保存套装')
  await dialog.getByRole('alert').waitFor()
  await ratios.nth(1).fill('0.3')
  await click('保存套装')
  await catalog()
  await fill('搜索机制库', '键盘测试')
  await catalog()
  await page.locator('.lib-table tbody button').first().click()
  await dialog.getByLabel('套装名', { exact: true }).fill('键盘测试改名')
  await click('保存套装')
  await click('添加计划行')
  await page
    .getByRole('dialog')
    .getByRole('button', { name: '套组', exact: true })
    .click()
  await click('选择机制 5')
  await fill('搜索商品或 Gcode', '键盘测试')
  assert.equal(await page.getByRole('option').count(), 0)
  await fill('搜索商品或 Gcode', '测试双拼')
  assert.equal(await page.getByRole('option').count(), 1)
  await label('搜索商品或 Gcode').press('ArrowDown')
  await label('搜索商品或 Gcode').press('Enter')
  assert.equal(await button('选择机制 5').innerText(), '测试双拼')
  await fill('RSP 5', 100)
  await fill('Jan NSO 5', 1000)
  await generate()
  await click('分月明细')
  assert.equal(Number(await title('O 3-1')), 7)
  assert.equal(Number(await title('O 3-2')), 3)
  await click('预测总表')
  // An older saved plan may still use a legacy mechanism that today's picker excludes.
  const previous = await book('local')
  const old = previous.library.find((b) => b.name === '键盘测试改名')
  assert.deepEqual(
    old.variants.map((v) => v.ratio),
    [0.7, 0.3],
  )
  previous.rows[4].bundleId = old.id
  await restoreBook('local', previous)
  assert.equal(await button('选择机制 5').innerText(), '键盘测试改名')
  await generate()
  await click('分月明细')
  assert.equal(Number(await title('O 3-1')), 7)
  assert.equal(Number(await title('O 3-2')), 3)
  await click('预测总表')
  await catalog()
  await fill('搜索机制库', '键盘测试')
  await catalog()
  await page.locator('.lib-table tbody button').first().click()
  await click('删除套装')
  await dialog.getByText(/计划正在使用/).waitFor()
  await click('返回')
  await click('关闭')
  await row(5).hover()
  await button('选择机制 5').click()
  await click('计划设置')
  await click('移除计划行')
  await click('移除计划行')
  await catalog()
  await page.locator('.lib-table tbody button').first().click()
  await click('删除套装')
  await click('确认删除')
  assert.equal(await page.locator('.lib-table tbody tr').count(), 0)
  // An absent local file must initialize a separate, usable sample workbook.
  await page.route('**/data/*.local.json', (r) =>
    r.fulfill({ status: 404, body: '' }),
  )
  await page.evaluate(() => localStorage.clear())
  await page.reload({ waitUntil: 'networkidle' })
  await page.getByText('示例机制库', { exact: false }).first().waitFor()
  await button('选择机制 1').click()
  assert.equal(await page.getByRole('option').count(), 0)
  await page.keyboard.press('Escape')
  const fallback = await book('sample')
  assert.deepEqual(fallback.library, sample)
  fallback.rows[0].bundleId = sample[0].id
  await restoreBook('sample', fallback)
  assert.equal(await button('选择机制 1').innerText(), '套组 A')
  await fill('RSP 1', 1800)
  await fill('Feb NSO 1', 324000)
  await generate()
  await click('分月明细')
  await click('Feb')
  assert.equal(Number(await title('O 1-3')), 216)
  assert.deepEqual(errors, [])
  console.log(
    'PASS · catalog/default and retained RSP through Units/XLSX, explicit run, 12 tabs, full-precision units, N/L, override choices and identity, refresh, blank/zero RSP, split validation, keyboard search, CRUD, dark mode, sample fallback',
  )
} finally {
  await browser.close()
}
