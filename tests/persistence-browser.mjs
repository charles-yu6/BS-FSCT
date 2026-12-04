import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright'

const base = process.env.FCST_URL || 'http://127.0.0.1:5173'
const origin = new URL(base).origin
const key = 'fcst-workbench-v2-local'
const selectionKey = key + '-source'
const browser = await chromium.launch({ channel: process.env.FCST_BROWSER || 'chrome' })
try {
  const context = await browser.newContext({ permissions: ['clipboard-read', 'clipboard-write'] })
  const page = await context.newPage()
  page.setDefaultTimeout(5000)
  const fixture = JSON.parse(await readFile(new URL('../data/seed.sample.json', import.meta.url)))
  fixture[0].name = '诊断私有机制标记'
  fixture[0].components[0].name = '诊断私有商品标记'
  fixture[0].rsp = 76543219
  await page.route('**/data/seed.local.json', r => r.fulfill({ json: fixture }))
  await page.route('**/data/bb.local.json', r => r.fulfill({ json: { rows: [] } }))
  await page.addInitScript(({ key, selectionKey }) => {
    const original = Storage.prototype.setItem
    window.writeFault = {}
    window.attempts = []
    Storage.prototype.setItem = function (name, value) {
      if (name === key || name === selectionKey) {
        window.attempts.push(name)
        if (window.writeFault[name])
          throw new DOMException('诊断私有错误详情', window.writeFault[name])
      }
      return original.call(this, name, value)
    }
  }, { key, selectionKey })
  await page.goto(base + '/?version=2', { waitUntil: 'networkidle' })
  const requests = []
  page.on('request', req => requests.push(req.url()))
  const click = name => page.getByRole('button', { name, exact: true }).click()
  const tab = name => page.getByRole('tab', { name: new RegExp('^' + name) }).click()
  const field = label => page.getByRole('dialog').getByText(label, { exact: true })
  const value = label => field(label).locator('xpath=following-sibling::dd[1]')
  const data = () => page.evaluate(key => localStorage.getItem(key), key)
  const jan = page.locator('[data-plan-row]').first().locator('[data-col="1"]')
  const mainStatus = () => value('主数据写入').innerText()
  const selectionStatus = () => value('来源选择写入').innerText()
  async function summary() {
    await click('复制诊断摘要')
    await page.getByText('摘要已复制', { exact: true }).waitFor()
    const text = await page.evaluate(() => navigator.clipboard.readText())
    const lines = text.split('\n').map(line => line.split('='))
    assert.ok(lines.every(pair => pair.length === 2))
    assert.deepEqual(lines.map(pair => pair[0]).sort(),
      ['origin', 'key', 'selectionKey', 'mainWrite', 'selectionWrite', 'bytes', 'quota', 'lastMainSuccess'].sort())
    for (const secret of [fixture[0].name, fixture[0].components[0].name, 'RSP', '76543219', '87654321', '98765432101', '诊断私有错误详情'])
      assert.ok(!text.includes(secret), 'diagnostics must contain only storage metadata')
    return Object.fromEntries(lines)
  }

  await jan.fill('87654321')
  await click('本地备份')
  await field('主数据写入').waitFor()
  const realQuota = await page.evaluate(async () => (await navigator.storage.estimate()).quota)
  await page.waitForFunction(() => !document.querySelector('dialog').innerText.includes('读取中'))
  const normal = await summary()
  const stored = await data()
  assert.equal(JSON.parse(stored).rows[0].nso[0], '87654321')
  assert.equal(normal.bytes, String(Buffer.byteLength(stored, 'utf16le')))
  assert.equal(await mainStatus(), '成功')
  assert.equal(await selectionStatus(), '成功')
  assert.deepEqual(normal, {
    origin, key, selectionKey, mainWrite: 'ok', selectionWrite: 'ok',
    bytes: normal.bytes, quota: String(realQuota), lastMainSuccess: normal.lastMainSuccess,
  })
  assert.equal(new Date(normal.lastMainSuccess).toISOString(), normal.lastMainSuccess)
  assert.equal(await value('最近成功写入时间').locator('time').getAttribute('datetime'), normal.lastMainSuccess)
  console.log('EVIDENCE normal:', JSON.stringify(normal))
  await click('关闭')

  await page.evaluate(key => { window.writeFault[key] = 'QuotaExceededError'; window.attempts = [] }, key)
  await jan.fill('98765432101')
  const alert = page.getByRole('alert')
  assert.match(await alert.innerText(), /主数据未保存.*QuotaExceededError/s)
  await tab('KOL')
  assert.equal(await page.evaluate(key => localStorage.getItem(key), selectionKey), 'kol')
  assert.equal(await data(), stored)
  assert.ok(!(await page.locator('body').innerText()).includes('已保存'))
  await click('本地备份')
  const failed = await summary()
  assert.match(await mainStatus(), /失败.*QuotaExceededError/s)
  assert.equal(await selectionStatus(), '成功')
  assert.equal(failed.mainWrite, 'fail QuotaExceededError')
  assert.equal(failed.selectionWrite, 'ok')
  assert.equal(failed.lastMainSuccess, normal.lastMainSuccess)
  assert.equal(await value('最近成功写入时间').locator('time').getAttribute('datetime'), normal.lastMainSuccess)
  assert.equal(Number(failed.bytes), Number(normal.bytes) + 6)
  assert.deepEqual(await page.evaluate(() => window.attempts), [key, selectionKey, key, selectionKey])
  console.log('EVIDENCE main failure:', normal.lastMainSuccess, '→', failed.lastMainSuccess, failed.mainWrite, failed.selectionWrite)
  await click('关闭')

  await page.evaluate(({ key, selectionKey }) => {
    delete window.writeFault[key]
    window.writeFault[selectionKey] = 'SecurityError'
    navigator.storage.estimate = async () => { throw new DOMException('blocked', 'SecurityError') }
  }, { key, selectionKey })
  await tab('Store')
  assert.match(await alert.innerText(), /来源选择未保存.*SecurityError/s)
  assert.equal(JSON.parse(await data()).rows[0].nso[0], '98765432101')
  assert.equal(await page.evaluate(key => localStorage.getItem(key), selectionKey), 'kol')
  await click('本地备份')
  await page.getByRole('dialog').getByText('不可用', { exact: true }).waitFor()
  const partial = await summary()
  assert.equal(partial.mainWrite, 'ok')
  assert.equal(partial.selectionWrite, 'fail SecurityError')
  assert.equal(partial.quota, '不可用')
  assert.ok(partial.lastMainSuccess > normal.lastMainSuccess)
  await page.evaluate(() => {
    navigator.clipboard.writeText = async () => { throw new DOMException('blocked', 'NotAllowedError') }
  })
  await click('复制诊断摘要')
  assert.equal(await page.getByLabel('诊断摘要纯文本').inputValue(),
    Object.entries(partial).map(([name, value]) => name + '=' + value).join('\n'))
  assert.deepEqual(requests, [])
  console.log('EVIDENCE selection failure:', partial.mainWrite, partial.selectionWrite, 'quota=' + partial.quota)
  // If every write is denied on first paint, no historical/edit timestamp counts as a success.
  const fresh = await context.newPage()
  await fresh.route('**/data/*.local.json', route => route.fulfill({ status: 404, body: '' }))
  await fresh.addInitScript(() => {
    Storage.prototype.setItem = function () { throw new DOMException('restricted', 'SecurityError') }
    navigator.storage.estimate = undefined
  })
  await fresh.goto(base + '/?version=2', { waitUntil: 'networkidle' })
  assert.match(await fresh.getByRole('alert').innerText(), /主数据未保存.*SecurityError.*来源选择未保存.*SecurityError/s)
  await fresh.getByRole('button', { name: '本地备份', exact: true }).click()
  await fresh.getByText('本页尚无成功记录', { exact: true }).waitFor()
  await fresh.getByText('不可用', { exact: true }).waitFor()
  await fresh.close()
  console.log('PASS · real storage and clipboard, independent main/selection failures, success clock, UTF-16 bytes, origin quota and metadata-only summary; zero diagnostic requests')
} finally {
  await browser.close()
}
