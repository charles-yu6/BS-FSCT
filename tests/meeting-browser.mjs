import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { measure } from './visual-system.mjs'
import { kolRows, offers, selectable, serveMeetingFixture, storeRows, unavailable } from './meeting-fixture.mjs'

const browser = await chromium.launch({
  channel: process.env.FCST_BROWSER || 'chrome',
  headless: true,
})
const output = process.env.FCST_MEETING_EVIDENCE
const base = process.env.FCST_URL || 'http://127.0.0.1:5173'
const errors = [],
  requests = [],
  results = []
const evidence = {}
const shown = n => n.toLocaleString('en-US', { maximumFractionDigits: 6 })
function expectedPreview(variants, shares, units) {
  const demand = [], amounts = []
  for (const [i, variant] of variants.entries()) {
    for (const part of variant.components) {
      const quantity = units * shares[i] / 100 * part.qn
      demand.push(shown(quantity))
      amounts.push(quantity * part.price)
    }
  }
  return { demand, amounts: amounts.map(shown), amount: shown(amounts.reduce((a, b) => a + b, 0)) + ' 元' }
}
try {
  if (output) await mkdir(output, { recursive: true })
  const p = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    colorScheme: 'light',
  })
  p.setDefaultTimeout(7000)
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('request', (r) => requests.push(new URL(r.url()).pathname))
  const click = (name) => p.getByRole('button', { name, exact: true }).click()
  const tab = (name) =>
    p.getByRole('tab', { name: new RegExp('^' + name) }).click()
  const nav = (name) =>
    p.locator('nav').getByRole('button', { name, exact: true }).click()
  const state = () =>
    p.evaluate(() =>
      JSON.parse(localStorage.getItem('fcst-workbench-v2-local')),
    )
  await serveMeetingFixture(p)
  await p.goto(base + '/?version=2')
  await p.locator('[data-plan-row]').first().waitFor()
  assert.equal(await p.getByRole('tab').count(), 2)
  const origins = await p
    .locator('[data-plan-row] .row-origin')
    .allTextContents()
  assert.deepEqual(
    [
      origins.length,
      origins.filter((x) => x.includes('STORE1')).length,
      origins.filter((x) => x.includes('STORE2') && !x.includes('追加')).length,
      origins.filter((x) => x.includes('追加')).length,
    ],
    [storeRows.length,
      storeRows.filter(r => r.account.includes('STORE1')).length,
      storeRows.filter(r => r.account.includes('STORE2') && r.source.number < 108).length,
      storeRows.filter(r => r.source.number >= 108).length],
  )
  evidence.store = {
    rows: origins.length,
    first: origins[0],
    additional: origins.filter((x) => x.includes('追加')),
  }
  await tab('KOL')
  assert.equal(await p.locator('[data-plan-row]').count(), 0)
  assert.equal((await p.locator('[data-total]').allTextContents()).join(''), '')
  assert.ok(!requests.some((u) => u.endsWith('/kol-bb.local.json')))
  await p.getByRole('checkbox').check()
  await p.waitForFunction(
    count => document.querySelectorAll('[data-plan-row]').length === count,
    kolRows.length,
  )
  assert.deepEqual(await p.locator('[data-plan-row]').evaluateAll(rows => rows.map(r => r.dataset.planRow).sort()),
    kolRows.map(r => r.id).sort())
  await p.getByRole('checkbox').uncheck()
  assert.equal(await p.locator('[data-plan-row]').count(), 0)
  await p.reload()
  await p.getByRole('checkbox').waitFor()
  assert.equal(await p.getByRole('checkbox').isChecked(), false)
  assert.equal(await p.locator('[data-plan-row]').count(), 0)
  const oldKol = JSON.stringify((await state()).kol)
  evidence.kol = { default: 0, enabled: kolRows.length, defaultRequests: 0 }
  await tab('Store')
  const firstPlan = storeRows[0]
  const first = p.locator('[data-plan-row="' + firstPlan.id + '"]')
  const zeroCell = first.locator('[data-col="1"]')
  assert.equal(await zeroCell.inputValue(), '')
  await zeroCell.fill('0')
  assert.equal(await zeroCell.inputValue(), '0')
  assert.ok(
    await zeroCell
      .locator('..')
      .evaluate((el) => el.classList.contains('filled-number')),
  )
  assert.equal(
    await p.locator('.unit-row .filled-number,tfoot .filled-number').count(),
    0,
  )
  const picker = p.getByRole('button', { name: /^选择套组/ }).first()
  await picker.click()
  const options = p.getByRole('option')
  assert.equal(await options.count(), selectable.length)
  const choices = await options.locator('strong').allTextContents()
  assert.deepEqual(choices, selectable.map(b => b.name))
  await p.keyboard.press('Escape')
  await p
    .getByRole('button', { name: /^选择单品/ })
    .first()
    .click()
  assert.equal(await options.count(), offers.length)
  assert.deepEqual(await options.locator('strong').allTextContents(), offers.map(o => o.shortName))
  for (const width of [380, 1440]) {
    await p.setViewportSize({ width, height: width === 380 ? 820 : 900 })
    assert.ok(await p.locator('.picker-popup').evaluate(el =>
      [...el.querySelectorAll('input,button')].every(control => {
        const box = control.getBoundingClientRect()
        return box.width >= 44 && box.height >= 44
      })
    ), 'picker targets at ' + width + ' px')
  }
  const searched = offers.at(-1)
  await p.getByRole('combobox').fill(searched.gcode)
  assert.equal(await options.count(), 1)
  assert.equal(await options.locator('strong').innerText(), searched.shortName)
  assert.ok((await options.locator('small').innerText()).includes(searched.gcode))
  await p.keyboard.press('Escape')
  evidence.choices = { singles: offers.length, bundles: choices }
  await nav('机制拼法')
  const list = p.locator('.recipe-list button')
  assert.equal(await list.count(), selectable.length + unavailable.length)
  assert.equal(await list.filter({ hasText: '不可选' }).count(), unavailable.length)
  assert.deepEqual(await list.filter({ has: p.getByText('可选', { exact: true }) }).locator('strong').allTextContents(), choices)
  for (const { bundle, missing, issues } of unavailable) {
    const blocked = list.filter({ has: p.getByText(bundle.name, { exact: true }) })
    await blocked.click()
    const detail = p.locator('.recipe-detail')
    assert.match(await detail.innerText(), /缺少|待确认|配套/)
    assert.doesNotMatch(await detail.textContent(), /POSM[12]/i)
    assert.equal(await detail.getByRole('heading', { level: 2 }).innerText(), bundle.name)
    assert.equal(await blocked.locator('.recipe-reason').innerText(), missing.length ? '缺 ' + missing.join('、') : issues[0])
    if (missing.length)
      assert.equal(await detail.locator('p').first().textContent(), '缺少商品源 Gcode　' + missing.join('、'))
    else
      assert.deepEqual(await detail.locator('details[open] > ul > li').allTextContents(), issues)
  }
  const selected = selectable[0]
  const variants = selected.configurations[0].variants
  const shares = [60, 40]
  const units = 100
  await list.filter({ has: p.getByText(selected.name, { exact: true }) }).click()
  assert.deepEqual(await p.locator('.recipe-table tbody tr td:first-of-type').allTextContents(),
    variants.flatMap(v => v.components.map(c => c.category)))
  const preview = async () => ({
    demand: await p.locator('[data-demand]').allTextContents(),
    amounts: await p.locator('[data-amount]').allTextContents(),
    amount: await p.locator('.recipe-sum strong').innerText(),
  })
  assert.equal(await p.getByLabel('测算套数').inputValue(), String(units))
  const before = await preview()
  assert.deepEqual(before, expectedPreview(variants, variants.map(v => v.ratio), units))
  await p.getByLabel('拼法 1 比例').fill(String(shares[0]))
  assert.equal(await p.getByLabel('拼法 2 比例').inputValue(), String(shares[1]))
  const after = await preview()
  assert.deepEqual(after, expectedPreview(variants, shares, units))
  assert.notDeepEqual(before.demand, after.demand)
  assert.notEqual(before.amount, after.amount)
  await click('保存比例')
  await p.reload()
  await nav('机制拼法')
  assert.equal(await p.getByLabel('拼法 1 比例').inputValue(), String(shares[0]))
  assert.deepEqual(await preview(), after)
  evidence.ratio = { before, after }
  await nav('预测总表')
  await picker.click()
  await p
    .getByRole('option')
    .filter({ has: p.getByText(selected.name, { exact: true }) })
    .click()
  assert.equal(await first.locator('[data-col="0"]').inputValue(), String(firstPlan.rsp))
  assert.equal(await first.getByText(/目录价/).innerText(), '目录价 ' + shown(selected.rsp) + '，已保留你的 ' + shown(firstPlan.rsp))
  await first.locator('[data-col="0"]').fill(String(selected.rsp))
  await first.locator('[data-col="1"]').fill(String(selected.rsp * units))
  await click('运行')
  const w = await state()
  const rowId = await first.getAttribute('data-plan-row')
  const block = w.run.find((b) => b.rowId === rowId)
  assert.equal(block.units[0], units)
  assert.equal(block.bundle.channel, selected.channel)
  assert.deepEqual(
    block.bundle.variants.map((v) => v.ratio),
    shares.map(percent => percent / 100),
  )
  assert.equal(JSON.stringify(w.kol), oldKol)
  await nav('分月明细')
  const componentNames = variants.flatMap(v => v.components.map(part => offers.find(o => o.row === part.offerRow).shortName))
  assert.deepEqual(await p.locator('.month-table .child-name').allTextContents(), componentNames)
  const pages = [
    '预测总表',
    '分月明细',
    'POSM',
    'FOC',
    'FG',
    '看板',
    '机制拼法',
  ]
  for (const width of [1440, 380]) {
    await p.setViewportSize({ width, height: width === 380 ? 820 : 900 })
    for (const theme of ['light', 'dark']) {
      if ((await p.locator('html').getAttribute('data-theme')) !== theme)
        await click(theme === 'light' ? '切换亮色' : '切换暗色')
      for (const name of pages) {
        await nav(name)
        if (['POSM', 'FOC', 'FG'].includes(name))
          await p.locator('.delivery-row.total').waitFor()
        await p.evaluate(async () => {
          scrollTo(0, 0)
          await document.fonts.ready
          await new Promise((r) =>
            requestAnimationFrame(() => requestAnimationFrame(r)),
          )
        })
        const metrics = await p.evaluate(measure)
        assert.equal(metrics.document, width, name + ' overflowing')
        assert.ok(
          !/POSM[12]/i.test(await p.locator('body').innerText()),
          name + ' leaked old category',
        )
        assert.ok(
          metrics.minima.text >= 4.5 && metrics.minima.numbers >= 4.5,
          JSON.stringify({ width, theme, name, metrics }),
        )
        assert.ok(
          metrics.fontSizes.every((n) => [10, 11, 12, 13, 20, 28].includes(n)),
          JSON.stringify({ name, metrics }),
        )
        const controls = await p.evaluate(() =>
          [
            ...document.querySelectorAll(
              'button, input:not([type=checkbox]), select, summary, .kol-history',
            ),
          ]
            .filter(
              (e) =>
                e.checkVisibility({ visibilityProperty: true }) && !e.disabled,
            )
            .map((e) => ({
              tag: e.tagName,
              class: e.className,
              w: e.getBoundingClientRect().width,
              h: e.getBoundingClientRect().height,
            })),
        )
        assert.deepEqual(
          controls.filter((c) => c.w < 43.99 || c.h < 43.99),
          [],
          name + ' touch targets',
        )
        assert.ok((await p.locator('button.primary:visible').count()) <= 1)
        results.push({
          width,
          theme,
          page: name,
          ...metrics,
          minTarget: Math.min(...controls.map((e) => Math.min(e.w, e.h))),
        })
        const snap =
          (width === 1440) === (theme === 'light') ? '预测总表' : '机制拼法'
        if (output && name === snap)
          await p.screenshot({
            path: join(output, theme + '-' + width + '.png'),
            animations: 'disabled',
          })
      }
    }
  }
  // Observe painted frames through repeated account and worksheet transitions.
  await nav('预测总表')
  await p.evaluate(() => {
    window.meetingFrames = { count: 0, empty: 0, wrongTheme: 0, on: true }
    const sample = () => {
      const f = window.meetingFrames
      if (!f.on) return
      f.count++
      if (
        !document.querySelector('nav .nav-active') ||
        !document.querySelector('main h1')
      )
        f.empty++
      if (document.documentElement.dataset.theme !== 'dark') f.wrongTheme++
      requestAnimationFrame(sample)
    }
    requestAnimationFrame(sample)
  })
  for (let i = 0; i < 3; i++) {
    await tab('KOL')
    await tab('Store')
    await nav('机制拼法')
    await nav('预测总表')
  }
  evidence.frames = await p.evaluate(() => {
    window.meetingFrames.on = false
    const css = getComputedStyle(document.querySelector('nav button'))
    return {
      ...window.meetingFrames,
      transition: css.transitionProperty,
      duration: css.transitionDuration,
      gap: document.querySelector('.product-gap').getBoundingClientRect()
        .height,
      numeric: getComputedStyle(document.querySelector('.finance-sheet'))
        .fontVariantNumeric,
    }
  })
  assert.ok(evidence.frames.count >= 12)
  assert.equal(evidence.frames.empty, 0)
  assert.equal(evidence.frames.wrongTheme, 0)
  assert.equal(evidence.frames.duration, '0.12s')
  assert.equal(evidence.frames.gap, 6)
  assert.match(evidence.frames.numeric, /tabular-nums/)
  assert.deepEqual(errors, [])
  assert.deepEqual([...new Set(requests.filter(url => url.endsWith('.local.json')))].sort(), [
    '/data/bb.local.json', '/data/delivery.local.json', '/data/kol-bb.local.json',
    '/data/offer-source.local.json', '/data/recipes.local.json', '/data/seed.local.json',
  ])
  console.log('PASS · synthetic Store/KOL plans, full picker and blocked recipes, share recalculation, seven views in four visual states')
  console.log(JSON.stringify(evidence, null, 2))
  if (output)
    await writeFile(
      join(output, 'measurements.json'),
      JSON.stringify({ evidence, results, errors }, null, 2),
    )
} finally {
  await browser.close()
}
