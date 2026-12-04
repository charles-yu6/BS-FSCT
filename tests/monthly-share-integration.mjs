import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { measure } from './visual-system.mjs'
import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { chromium } from 'playwright'
import { products, recipe } from './workbench-1125-fixture.mjs'
import {
  initialBook,
  workspaceKey,
  publishPlan,
  sharesFor,
} from '../src/workbench-1125.js'
import { months } from '../src/model.js'

const base = process.env.FCST_URL || 'http://127.0.0.1:5173'
const evidence = process.env.FCST_EVIDENCE
const baseline = process.argv.includes('--before')
const mapKey = { v1: 'rich', v2: 'light' }
const bundle = {
  ...recipe,
  id: 'anonymous-pair',
  name: '示例双版本套组',
  monthlySharesOnly: true,
  variants: recipe.variants.map((v) => ({
    ...v,
    id: mapKey[v.id],
    share: null,
  })),
  lines: recipe.lines.map((l) => ({ ...l, group: mapKey[l.group] || '' })),
  shares: {
    Jan: { rich: 100, light: 0 },
    Mar: { rich: 37.5, light: 62.5 },
    Dec: { rich: 0, light: 100 },
  },
}
const single = {
  ...bundle,
  id: 'anonymous-single',
  name: '示例单品',
  variants: [],
  shares: {},
  lines: [bundle.lines[0]],
}
const sample = {
  products,
  recipes: [bundle, single],
  store: [
    {
      id: 'anonymous-plan',
      name: '匿名套组计划',
      kind: 'bundle',
      ref: bundle.id,
      qty: { Jan: 100 },
    },
  ],
}
const saved = publishPlan(initialBook(sample), '2026-01-01T00:00:00Z')
const browser = await chromium.launch({
  channel: 'chrome',
  headless: !process.env.FCST_NATIVE_PASTE,
})
try {
  if (evidence) await mkdir(evidence, { recursive: true })
  for (const [width, height] of [
    [1440, 900],
    [1080, 550],
  ])
    for (const theme of ['light', 'dark']) {
      const ctx = await browser.newContext({
        viewport: { width, height },
        colorScheme: theme,
      })
      await ctx.route('**/data/*.local.json', (r) => r.fulfill({ json: {} }))
      await ctx.addInitScript(
        ({ key, saved, theme }) => {
          if (!localStorage.getItem(key))
            localStorage.setItem(key, JSON.stringify(saved))
          localStorage.setItem(key + '-theme', theme)
          const write = Storage.prototype.setItem
          Storage.prototype.setItem = function (k, v) {
            if (k === key && window.rejectSave)
              throw new DOMException('模拟磁盘空间不足', 'QuotaExceededError')
            return write.call(this, k, v)
          }
        },
        { key: workspaceKey, saved, theme },
      )
      const p = await ctx.newPage()
      p.setDefaultTimeout(4500)
      const button = (name) => p.getByRole('button', { name, exact: true })
      const shot = async (name) => {
        if (evidence)
          await p.screenshot({
            path: path.join(
              evidence,
              name + '-' + width + '-' + theme + '.png',
            ),
          })
      }
      async function nav(name) {
        const entry = p
          .locator('nav:visible')
          .getByRole('button', { name, exact: true })
        if (!(await entry.count())) await button('打开导航').click()
        await entry.click()
      }
      async function open(id = bundle.id) {
        await p.locator('[data-recipe-id="' + id + '"]').press('Enter')
        if (await button('编辑机制').count()) await button('编辑机制').click()
        const summary = p.locator('.recipe-percentages summary')
        if (await summary.count()) await summary.click()
      }
      await p.goto(base + '/?version=1125')
      await p.locator('.wb1125').waitFor()
      await nav('机制拼法')
      await open()
      await p
        .locator('.recipe-percentages')
        .evaluate((e) => e.scrollIntoView({ block: 'start' }))
      if (baseline)
        assert.equal(
          await p.locator('.monthly-share-entry').count(),
          0,
          '改前截图须使用原正式版本',
        )
      await shot(baseline ? 'before' : 'after')
      if (!baseline)
        await exercise({ p, button, open, nav, shot, width, theme })
      await ctx.close()
    }
} finally {
  await browser.close()
}
console.log('PASS', baseline ? '4 baseline views' : '4 production editor views')

async function exercise({ p, button, open, nav, shot, width, theme }) {
  const entry = p.locator('.monthly-share-entry'),
    matrix = entry.locator('.share-matrix')
  const review = p.getByRole('dialog', { name: '确认覆盖月份' })
  const read = () =>
    p.evaluate((k) => JSON.parse(localStorage.getItem(k)), workspaceKey)
  const snap = () =>
    matrix
      .locator('tbody tr')
      .evaluateAll((rows) =>
        rows.map((tr) =>
          [...tr.querySelectorAll('input')].map((el) => el.value),
        ),
      )
  const light = entry.getByLabel('批填清爽（%）'),
    rich = entry.getByLabel('批填滋润（%）')
  const cell = (m, v) =>
    matrix.getByLabel(m + ' ' + v + ' 比例', { exact: true })
  const pair = async (a, b) => {
    await light.fill(a)
    await rich.fill(b)
  }
  const apply = () => entry.getByRole('button', { name: /^应用到 / }).click()
  const accept = () => button('确认并应用').click()
  const orig = ['light', 'rich'].map((id) =>
    months.map((m) => String(bundle.shares[m]?.[id] ?? '')),
  )
  assert.deepEqual(await snap(), orig)
  assert.deepEqual(await matrix.locator('thead th').allTextContents(), [
    '规格（%） / 月份',
    ...months.map((_, i) => i + 1 + '月'),
  ])
  assert.deepEqual(await matrix.locator('tbody th').allTextContents(), [
    '清爽',
    '滋润',
  ])
  const matrixScroll = await scanScroll(matrix, false)
  const contrast = await p.evaluate(measure)
  assert.ok(
    contrast.minima.text >= 4.5 && contrast.minima.numbers >= 4.5,
    JSON.stringify(contrast),
  )
  assert.equal(
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    true,
  )
  const initial = await read()
  await button('选择2月').click()
  await button('选择4月').click()
  await button('选择2月').evaluate((el) => {
    const data = new DataTransfer()
    data.setData('text/plain', '20\t30\n80\t70')
    el.dispatchEvent(
      new ClipboardEvent('paste', {
        clipboardData: data,
        bubbles: true,
        cancelable: true,
      }),
    )
  })
  assert.match(await entry.getByRole('alert').innerText(), /连续月份/)
  assert.deepEqual(await snap(), orig)
  await pair('40', '60')
  await matrix.scrollIntoViewIfNeeded()
  await shot('selected-months')
  await apply()
  const sparse = structuredClone(orig)
  for (const i of [1, 3]) {
    sparse[0][i] = '40'
    sparse[1][i] = '60'
  }
  assert.deepEqual(await snap(), sparse)
  await button('撤销上次应用').click()
  assert.deepEqual(await snap(), orig)
  await button('下半年').click()
  await button('选择4月').click({ modifiers: ['Shift'] })
  assert.deepEqual(
    await matrix.locator('button[aria-pressed=true]').allTextContents(),
    ['4月', '5月', '6月', '7月'],
  )
  await button('上半年').click()
  await light.fill('45')
  assert.equal(await rich.inputValue(), '')
  await button('保存机制').click()
  assert.match(await entry.getByRole('alert').innerText(), /尚未应用/)
  assert.deepEqual(await read(), initial)
  await p.keyboard.press('Escape')
  await open(single.id)
  assert.equal(await p.locator('.recipe-percentages').count(), 0)
  await button('取消').click()
  await open()
  assert.equal(await light.inputValue(), '45')
  await rich.fill('55')
  await apply()
  assert.deepEqual(await snap(), orig)
  await p.keyboard.press('Escape')
  assert.equal(
    await button('应用到 1–6月').evaluate((e) => e === document.activeElement),
    true,
  )
  await apply()
  await accept()
  const half = orig.map((row, j) =>
    row.map((n, i) => (i < 6 ? ['45', '55'][j] : n)),
  )
  assert.deepEqual(await snap(), half)
  await cell('Mar', '清爽').fill('0')
  assert.equal(await cell('Mar', '滋润').inputValue(), '55')
  await cell('Mar', '清爽').press('Enter')
  assert.equal(
    await cell('Mar', '滋润').evaluate((e) => e === document.activeElement),
    true,
  )
  await cell('Mar', '滋润').fill('100')
  await cell('Mar', '滋润').press('Enter')
  assert.equal(
    await cell('Apr', '清爽').evaluate((e) => e === document.activeElement),
    true,
  )
  const exception = structuredClone(half)
  exception[0][2] = '0'
  exception[1][2] = '100'
  assert.deepEqual(await snap(), exception)
  await shot('edit')
  await button('全年').click()
  await pair('60', '40')
  await apply()
  await accept()
  const all = [Array(12).fill('60'), Array(12).fill('40')]
  assert.deepEqual(await snap(), all)
  const rows = [
    ['25', '', ...months.slice(2, -1).map((_, i) => String(i + 11)), '100'],
    ['75', '', ...months.slice(2, -1).map((_, i) => String(89 - i)), '0'],
  ]
  rows[0][2] = '0'
  rows[1][2] = '100'
  const serialize = (data) => data.map((row) => row.join('\t')).join('\n')
  const paste = async (data, where = cell('Jan', '清爽')) => {
    await where.focus()
    await where.evaluate(
      (el, raw) => {
        const transfer = new DataTransfer()
        transfer.setData('text/plain', raw)
        el.dispatchEvent(
          new ClipboardEvent('paste', {
            clipboardData: transfer,
            bubbles: true,
            cancelable: true,
          }),
        )
      },
      typeof data === 'string' ? data : serialize(data),
    )
  }
  for (const [change, match] of [
    [
      (r) => {
        r[0][7] = '99'
      },
      /8月.*合计/,
    ],
    [
      (r) => {
        r[1][3] = 'Q'
      },
      /4月.*滋润/,
    ],
    [
      (r) => {
        r[1].pop()
      },
      /12月.*滋润/,
    ],
    [
      (r) => {
        r[1][5] = ''
      },
      /6月.*同时/,
    ],
    [
      (r) => {
        r[0][1] = '101'
      },
      /2月.*清爽.*0–100/,
    ],
  ]) {
    const invalid = structuredClone(rows)
    change(invalid)
    await paste(invalid)
    assert.match(await entry.getByRole('alert').innerText(), match)
    assert.deepEqual(await snap(), all)
    assert.deepEqual(await read(), initial)
  }
  await shot('rejected')
  await paste(rows, cell('Jan', '滋润'))
  assert.match(await entry.getByRole('alert').innerText(), /清爽行/)
  assert.deepEqual(await snap(), all)
  if (process.env.FCST_NATIVE_PASTE && width === 1440 && theme === 'light')
    await nativePaste(p, cell('Jan', '清爽'), rows)
  else await paste(rows)
  assert.deepEqual(await snap(), all)
  assert.deepEqual(await review.locator('thead th').allTextContents(), [
    '月份',
    '原清爽 %',
    '原滋润 %',
    '新清爽 %',
    '新滋润 %',
  ])
  assert.deepEqual(
    await review
      .locator('tbody tr')
      .evaluateAll((rs) =>
        rs.map((r) => [...r.cells].map((c) => c.textContent)),
      ),
    months.map((_, i) => [
      i + 1 + '月',
      '60',
      '40',
      rows[0][i] || '空',
      rows[1][i] || '空',
    ]),
  )
  const reviewScroll = await scanScroll(
    review.locator('.share-review-scroll'),
    true,
    async (stage) => shot('review-' + stage),
  )
  if (evidence)
    await writeFile(
      path.join(evidence, 'measure-' + width + '-' + theme + '.json'),
      JSON.stringify(
        { matrixScroll, reviewScroll, contrast: contrast.minima },
        null,
        2,
      ),
    )
  await button('返回编辑').click()
  assert.deepEqual(await snap(), all)
  await paste(rows)
  await accept()
  assert.deepEqual(await snap(), rows)
  await shot('paste')
  await button('撤销上次应用').click()
  assert.deepEqual(await snap(), all)
  await paste(rows)
  await accept()
  await paste('100\t\t0\n0\t\t100', cell('Apr', '清爽'))
  await accept()
  const custom = structuredClone(rows)
  custom[0].splice(3, 3, '100', '', '0')
  custom[1].splice(3, 3, '0', '', '100')
  assert.deepEqual(await snap(), custom)
  await button('撤销上次应用').click()
  assert.deepEqual(await snap(), rows)
  await button('取消选月').click()
  assert.equal(await matrix.locator('button[aria-pressed=true]').count(), 0)
  await button('选择3月').click()
  await button('清空所选占比').click()
  await accept()
  assert.equal(await cell('Mar', '清爽').inputValue(), '')
  assert.equal(await cell('Mar', '滋润').inputValue(), '')
  await button('撤销上次应用').click()
  assert.deepEqual(await snap(), rows)
  await p.evaluate(() => (window.rejectSave = true))
  await button('保存机制').click()
  assert.match(
    await p.locator('.recipe-save').innerText(),
    /QuotaExceededError/,
  )
  assert.deepEqual(await read(), initial)
  assert.deepEqual(await snap(), rows)
  await p.evaluate(() => (window.rejectSave = false))
  await button('保存机制').click()
  assert.equal(await p.getByRole('dialog').count(), 0)
  const stored = await read()
  assert.deepEqual(stored.planRun, {
    ...initial.planRun,
    dirty: true,
    catalog: initial.planRun.catalog || {
      products: initial.products,
      recipes: initial.recipes,
    },
  })
  assert.deepEqual(stored.plans, initial.plans)
  assert.deepEqual(stored.recipes[1], initial.recipes[1])
  assert.deepEqual(stored.recipes[0].shares, bundle.shares)
  const values = stored.recipes[0].shareOverrides
  for (const [i, m] of months.entries()) {
    assert.deepEqual(
      sharesFor(stored.recipes[0], m),
      [rows[1][i], rows[0][i]].map((v) => (v === '' ? null : Number(v))),
    )
    assert.ok(values[m].savedAt)
  }
  await open()
  assert.deepEqual(await snap(), rows)
  await cell('Dec', '清爽').fill('50')
  await cell('Dec', '滋润').fill('50')
  await button('取消').click()
  await open()
  assert.deepEqual(await snap(), rows)
  await p.reload()
  await p.locator('.wb1125').waitFor()
  await nav('机制拼法')
  await open()
  assert.deepEqual(await snap(), rows)
  assert.deepEqual(await read(), stored)
  await matrix.scrollIntoViewIfNeeded()
  await shot('reopened')
  await p.keyboard.press('Escape')
  const demands = async () => {
    await nav('分月明细')
    await p.locator('.months button[data-period="Jan"]').click()
    return p
      .locator('[data-block="anonymous-plan"] [data-demand]')
      .allTextContents()
  }
  assert.deepEqual(await demands(), ['100', '100', '200', '100', '0'])
  await nav('预测总表')
  await button('运行全部计划').click()
  await p.locator('.mast .status').filter({ hasText: '已运行' }).waitFor()
  assert.deepEqual(await demands(), ['100', '100', '150', '75', '50'])
  console.log(
    'PASS',
    width,
    theme,
    'all months, keys, atomic validation, overwrite, undo, close, retry, original publication',
  )
}

async function scanScroll(region, vertical, shot = async () => {}) {
  const measurements = []
  await region.scrollIntoViewIfNeeded()
  const states = vertical
    ? [
        [0, 0],
        [0.5, 0],
        [1, 0],
        [0, 0.5],
        [0, 1],
        [0.5, 0.5],
        [1, 1],
        [0, 0],
      ]
    : [
        [0, 0],
        [0.5, 0],
        [1, 0],
        [0, 0],
      ]
  for (const [x, y] of states) {
    const geometry = await region.evaluate(
      (el, [x, y]) => {
        const mx = el.scrollWidth - el.clientWidth,
          my = el.scrollHeight - el.clientHeight
        el.scrollTo({ left: x * mx, top: y * my, behavior: 'instant' })
        const t = el.querySelector('table'),
          head = t.tHead.rows[0],
          body = t.tBodies[0].rows
        const bounds = el.getBoundingClientRect(),
          first = head.cells[0].getBoundingClientRect(),
          last = head.cells[head.cells.length - 1].getBoundingClientRect()
        const pinnedRow = body[body.length - 1].cells[0].getBoundingClientRect()
        const colAligned = [...head.cells].every(
          (c, i) =>
            Math.abs(
              c.getBoundingClientRect().x -
                body[0].cells[i].getBoundingClientRect().x,
            ) < 1,
        )
        const cell = body[body.length - 1].cells[head.cells.length - 1]
        const r = cell.getBoundingClientRect()
        const stickyHit = head.cells[0].contains(
          document.elementFromPoint(
            first.x + first.width / 2,
            first.y + first.height / 2,
          ),
        )
        const lastHit = cell.contains(
          document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2),
        )
        return {
          mx,
          my,
          x: el.scrollLeft,
          y: el.scrollTop,
          colAligned,
          pinned:
            Math.abs(first.x - pinnedRow.x) < 1 &&
            Math.abs(first.x - bounds.x) < 3,
          lastVisible: last.right <= bounds.right + 1,
          stickyHit,
          lastHit,
        }
      },
      [x, y],
    )
    measurements.push(geometry)
    if (vertical)
      assert.ok(geometry.mx > 0 && geometry.my > 0, JSON.stringify(geometry))
    if (!geometry.mx) assert.ok(geometry.lastVisible)
    for (const [actual, max, factor] of [
      [geometry.x, geometry.mx, x],
      [geometry.y, geometry.my, y],
    ])
      assert.ok(Math.abs(actual - max * factor) <= 1)
    assert.ok(
      geometry.colAligned && geometry.pinned && geometry.stickyHit,
      JSON.stringify(geometry),
    )
    if (x === 1) assert.ok(geometry.lastVisible)
    if (x === 1 && (!vertical || y === 1))
      assert.ok(geometry.lastHit, JSON.stringify(geometry))
    if (x === y && x > 0) await shot(x === 1 ? 'end' : 'mid')
  }
  return measurements
}

async function nativePaste(page, cell, rows) {
  const { execFileSync } = await import('node:child_process')
  const restore = await preserveClipboard()
  const osa = (script) =>
    execFileSync('osascript', ['-e', script], {
      encoding: 'utf8',
      timeout: 20000,
    }).trim()
  let workbook
  try {
    const raw = rows.map((row) => row.join('\t')).join('\n')
    execFileSync('pbcopy', { input: raw })
    await cell.focus()
    await cell.evaluate((e) =>
      e.addEventListener(
        'paste',
        (ev) => {
          window.trustedSharePaste = ev.isTrusted
        },
        { once: true },
      ),
    )
    await cell.press('Meta+v')
    await page.getByRole('dialog', { name: '确认覆盖月份' }).waitFor()
    await page.getByRole('button', { name: '返回编辑' }).click()
    assert.equal(await page.evaluate(() => window.trustedSharePaste), true)
    console.log('PASS macOS pasteboard → trusted Chrome paste, 2 × 12')
    workbook = osa(
      'tell application "Microsoft Excel" to get name of (make new workbook)',
    )
    assert.match(workbook, /^[\w\p{L} .()-]+$/u)
    const cells = rows
      .flatMap((row, i) =>
        row.flatMap((v, j) =>
          v === ''
            ? []
            : [
                `set value of range "${String.fromCharCode(65 + j)}${i + 1}" of ws to ${v}`,
              ],
        ),
      )
      .join('\n')
    osa(`tell application "Microsoft Excel"
activate
set wb to workbook "${workbook}"
if name of active workbook is not "${workbook}" then error "临时工作簿未激活"
set ws to worksheet 1 of wb
${cells}
select range "A1:L2" of ws
copy range range "A1:L2" of ws
end tell
tell application "System Events" to tell process "Microsoft Excel"
set frontmost to true
if not frontmost then error "Excel 未激活"
keystroke "c" using command down
end tell
delay 0.4`)
    await page.bringToFront()
    await cell.focus()
    await cell.press('Meta+v')
    await page.getByRole('dialog', { name: '确认覆盖月份' }).waitFor()
    const pasted = execFileSync('pbpaste', { encoding: 'utf8' })
      .replace(/\r\n?/g, '\n')
      .replace(/\n$/, '')
    assert.equal(pasted, raw)
    console.log(
      'PASS Microsoft Excel temporary workbook A1:L2 → Chrome Meta+V, exact 24 cells',
    )
  } finally {
    try {
      if (workbook)
        osa(
          `tell application "Microsoft Excel" to close workbook "${workbook}" saving no`,
        )
    } finally {
      await restore()
    }
  }
}

async function preserveClipboard() {
  const swift = spawn(
    "swift",
    [
      "-e",
      `
import AppKit
import Darwin
let pb=NSPasteboard.general
let saved=(pb.pasteboardItems ?? []).map { item in
  item.types.compactMap { type in item.data(forType:type).map { (type,$0) } }
}
print("ready"); fflush(stdout)
_ = readLine()
pb.clearContents()
let restored=saved.map { entries in
  let item=NSPasteboardItem()
  for (type,data) in entries {item.setData(data,forType:type)}
  return item
}
if !restored.isEmpty {pb.writeObjects(restored)}
`,
    ],
    { stdio: ["pipe", "pipe", "inherit"] },
  );
  await new Promise((resolve, reject) => {
    swift.stdout.once("data", resolve);
    swift.once("error", reject);
    swift.once("exit", () => reject(Error("系统剪贴板暂存未启动")));
  });
  return async () => {
    const done = once(swift, "exit");
    swift.stdin.end("\n");
    await done;
  };
}
