import { month1125, openSource1125 } from './1125-test-navigation.mjs'
import assert from 'node:assert/strict'
import { products, recipe } from './workbench-1125-fixture.mjs'
import { workspaceKey } from '../src/workbench-1125.js'

export async function verifyPlanRun(browser, base) {
  const context = await browser.newContext()
  try {
    const row = { id: 'test-plan', kind: 'bundle', ref: recipe.id, name: recipe.name, qty: { Jan: 7, Mar: 0 }, inputMode: 'units', hasUnitDraft: true, inputNso: { Jan: 19 } }
    await context.route('**/data/*.local.json', (route) => route.fulfill({ json:
      route.request().url().includes('workbench-1125.local.json')
        ? { products, recipes: [recipe], store: [row] } : {},
    }))
    const noPrice = { ...row, id: 'missing', name: '示例待补价', kind: 'single', ref: 'a', role: 'FG', rsp: 0 }
    await context.addInitScript(({ key, saved }) => {
      if (localStorage.getItem(key) === null) localStorage.setItem(key, JSON.stringify(saved))
      window.workspaceWrites = 0
      const write = Storage.prototype.setItem
      Storage.prototype.setItem = function (k, v) {
        if (k === key && sessionStorage.getItem('test-block-migration'))
          throw new DOMException('fixture', 'QuotaExceededError')
        if (k === key) window.workspaceWrites++
        return write.call(this, k, v)
      }
    }, { key: workspaceKey, saved: {
      version: 1, products, recipes: [recipe], plans: { Store: [row], KOL: [noPrice] },
      reference: {}, pending: [], savedAt: '2026-02-01T12:00:00Z',
    } })
    const page = await context.newPage()
    const nav = (name) => page.locator('nav').getByRole('button', { name, exact: true }).click()
    const run = page.getByRole('button', { name: '运行全部计划', exact: true })
    const status = page.locator('.mast .status')
    const line = page.locator('[data-plan="test-plan"]')
    const input = (month) => line.getByLabel(month + ' NSO（千元）')
    const qty = (month) => line.getByLabel(month + ' 已发布销售量')
    const book = () => page.evaluate((key) => JSON.parse(localStorage.getItem(key)), workspaceKey)
    await page.goto(base + '/?version=1125')
    assert.equal(await line.getByRole('combobox').count(), 0)
    assert.doesNotMatch(await page.locator('main').innerText(), /按件数|按 NSO|直接填数量/)
    assert.equal(await line.locator('.nso-type input').count(), 12)
    assert.equal(await line.locator('.unit-type :is(input,textarea,select,[contenteditable=true])').count(), 0)
    assert.equal(await input('Jan').inputValue(), '0.14')
    assert.equal(await input('Mar').inputValue(), '0')
    assert.equal(await input('Feb').inputValue(), '')
    const migrationNotice = page.locator('p.notice[role=status]', { hasText: '旧件数迁移时' })
    assert.match(await migrationNotice.innerText(), /KOL.*Jan 7 件（RSP 为 0）/)
    const migrated = await book()
    assert.deepEqual(migrated.plans.Store[0].inputNso, { Jan: 0.14, Mar: 0 })
    assert.deepEqual(migrated.plans.KOL[0].inputNso, {})
    assert.equal(await page.evaluate(() => window.workspaceWrites), 1)
    await page.reload()
    await input('Jan').waitFor()
    assert.equal(await page.evaluate(() => window.workspaceWrites), 0)
    assert.deepEqual(await book(), migrated)
    const valid = await book()
    await input('Jan').fill('-1')
    assert.equal(await input('Jan').inputValue(), '0.14')
    assert.deepEqual(await book(), valid)
    await input('Jan').fill('2')
    await run.focus()
    await run.press('Enter')
    assert.equal(await qty('Jan').innerText(), '100')
    assert.match(await status.getAttribute('title'), /已运行.*\d{2}:\d{2}/)
    await input('Feb').fill('1.001')
    await page.reload()
    assert.equal(await line.locator('select').count(), 0)
    assert.equal(await input('Feb').inputValue(), '1.001')
    assert.equal(await qty('Feb').innerText(), '')
    assert.match(await status.getAttribute('title'), /待重新运行/)
    await line.locator('.plan-link').click()
    await line.getByRole('button', { name: '查看分月明细' }).click()
    await month1125(page, 'Feb').click()
    await openSource1125(page)
    assert.equal(await page.locator('.wb-parent td').nth(11).innerText(), '—')
    await nav('预测总表')
    await run.click()
    await page.reload()
    assert.equal(await qty('Feb').innerText(), '50')
    assert.equal(await qty('Feb').getAttribute('title'), '50.05')
    await nav('分月明细')
    await month1125(page, 'Feb').click()
    assert.deepEqual(await page.locator('[data-demand]').allTextContents(), ['50', '50', '25', '13', '75'])
    assert.deepEqual(
      await page.locator('[data-demand]').evaluateAll((tds) => tds.map((td) => td.getAttribute('data-demand'))),
      ['50.05', '50.05', '25.025', '12.5125', String(2 * 50.05 * 0.75)],
    )
    await nav('预测总表')
    await input('May').fill('1.23')
    await input('Mar').fill('0')
    await input('Apr').fill('9')
    await input('Apr').fill('')
    await run.click()
    assert.equal(await qty('Mar').innerText(), '0')
    assert.equal(await qty('Apr').innerText(), '')
    assert.equal(await qty('May').innerText(), '62')
    assert.equal(await qty('May').getAttribute('title'), '61.5')
    assert.equal((await book()).planRun.plans.Store[0].qty.May, 61.5)
    await input('Jan').focus()
    await input('Jan').press('ArrowRight')
    assert.equal(await input('Feb').evaluate(el => el === document.activeElement), true)
    assert.equal(await qty('Jan').innerText(), '100')
    assert.equal(await input('Jan').inputValue(), '2')
    assert.equal(await line.locator('.unit-type input').count(), 0)
    await input('Jan').fill('2.002')
    const previous = (await book()).planRun
    await page.evaluate(key => {
      const write = Storage.prototype.setItem
      Storage.prototype.setItem = function(k, value) {
        if (k === key) throw new DOMException('test', 'QuotaExceededError')
        return write.call(this, k, value)
      }
    }, workspaceKey)
    await run.click()
    assert.match(await page.getByRole('alert').innerText(), /QuotaExceededError/)
    assert.equal(await qty('Jan').innerText(), '100')
    assert.deepEqual((await book()).planRun, previous)
    await page.reload()
    await page.getByRole('button', { name: '添加计划 · Store' }).click()
    await page.getByLabel('计划类型').selectOption('bundle')
    await page.getByRole('button', { name: '应用到计划' }).click()
    const unbound = page.locator('[data-plan]').last()
    assert.equal(await unbound.getByRole('combobox').count(), 0)
    await unbound.getByLabel('Jan NSO（千元）').fill('0')
    await run.click()
    assert.match(
      await page.locator('.plan-error').innerText(),
      /Jan：待人工选择机制/,
    )
    assert.equal(await qty('Jan').innerText(), '100')
    assert.deepEqual((await book()).planRun, previous)
    // publishPlan 严格发布：价格未核准的月份让整次运行失败，
    // 定位到出错格，两个渠道的已发布快照保持不动。
    for (const rsp of [0, null]) {
      const saved = await book()
      saved.plans.Store = [saved.plans.Store[0]]
      saved.plans.Store[0].rsp = 999
      saved.recipes[0].rsp = rsp
      saved.planRun = previous
      await page.evaluate(([key, b]) => localStorage.setItem(key, JSON.stringify(b)), [workspaceKey, saved])
      await page.reload()
      await run.click()
      const planError = page.locator('.plan-error')
      await planError.waitFor()
      assert.match(await planError.innerText(), /Store · 示例机制 · Jan：/)
      assert.equal(await status.innerText(), '运行失败')
      const flagged = page.locator('input[aria-invalid="true"]')
      assert.ok((await flagged.count()) >= 1)
      assert.equal(await flagged.first().inputValue(), '2.002')
      assert.equal(
        await line.locator('.rsp-cell').innerText(),
        rsp === 0 ? '0' : '',
      )
      assert.equal(await qty('Jan').innerText(), '100')
      assert.deepEqual((await book()).planRun, previous)
      await page.reload()
      assert.match(await status.getAttribute('title'), /待重新运行/)
      assert.equal(await page.locator('.plan-error').count(), 0)
    }
    const single = { ...row, id: 'fg', kind: 'single', role: 'FG', ref: 'a', qty: { Jan: 2 } }
    const fgAndGifts = {
      ...migrated, plans: { Store: [
        single,
        { id: 'foc', name: '示例赠品', kind: 'single', role: 'FOC', ref: 'a', qty: {} },
        { id: 'sample', name: '示例小样', kind: 'single', role: 'POSM1', ref: 'b', qty: {} },
      ], KOL: [noPrice] },
    }
    await page.evaluate(([key, saved]) => {
      localStorage.setItem(key, JSON.stringify(saved))
      sessionStorage.setItem('test-block-migration', '1')
    }, [workspaceKey, fgAndGifts])
    await page.reload()
    assert.match(await page.getByRole('alert').innerText(), /迁移未写入.*QuotaExceededError/)
    assert.deepEqual(await book(), fgAndGifts)
    await page.evaluate(() => sessionStorage.removeItem('test-block-migration'))
    await page.reload()
    const fg = page.locator('[data-plan="fg"]')
    assert.equal(await fg.getByLabel('Jan NSO（千元）').inputValue(), '0.04')
    assert.equal(await fg.getByLabel('Jan 已发布销售量').innerText(), '')
    await fg.getByLabel('Jan NSO（千元）').fill('0.045')
    for (const [id, units] of [['sample', '9'], ['foc', '4']]) {
      const gift = page.locator('[data-plan="' + id + '"]')
      assert.equal(await gift.getByLabel(/ NSO（千元）$/).count(), 0)
      assert.equal(await gift.getByLabel('Jan 已运行赠送需求').innerText(), '')
      assert.equal(await gift.getByLabel(/ 赠送件数$/).count(), 12)
      await gift.getByLabel('Jan 赠送件数').fill(units)
    }
    await run.click()
    assert.equal(await fg.getByLabel('Jan 已发布销售量').innerText(), '2')
    assert.equal(
      await fg.getByLabel('Jan 已发布销售量').getAttribute('title'),
      '2.25',
    )
    await nav('交付')
    for (const [seg, col, expected, shown] of [['POSM', 'Q', '9', '9'], ['FOC', 'R', '4', '4'], ['FG', 'O', '2.25', '2']]) {
      await page.getByRole('tab', { name: new RegExp('^' + seg) }).click()
      await page.getByText('完整工作表 · ' + seg, { exact: true }).click()
      // Delivery 网格按需渲染视口内列；滚动把目标列带进视口再断言。
      for (
        let i = 0;
        i < 24 &&
        !(await page
          .locator('.delivery-row.total [data-column="' + col + '"]')
          .count());
        i++
      ) {
        await page.locator('.delivery-viewport').evaluate((el) => {
          el.scrollLeft += 500
        })
        await page.waitForTimeout(120)
      }

      const totalCell = page.locator(
        '.delivery-row.total [data-column="' + col + '"]',
      )
      // 可见数量取整，悬停与原数一致。
      assert.equal(await totalCell.innerText(), shown)
      assert.equal(await totalCell.getAttribute('title'), expected)
      assert.equal(await totalCell.getAttribute('data-raw'), expected)
    }
    await nav('预测总表')
    const dualPurpose = page.locator('[data-plan="foc"]')
    async function selectRole(role) {
      if (
        (await dualPurpose
          .locator('.plan-link')
          .getAttribute('aria-expanded')) !== 'true'
      )
        await dualPurpose.locator('.plan-link').click()
      await dualPurpose.getByRole('button', { name: /计划行选品/ }).click()
      await page.getByLabel('本行用途').selectOption(role)
      await page.getByRole('button', { name: '应用到计划' }).click()
    }
    await selectRole('FG')
    assert.equal(await dualPurpose.getByLabel('Jan NSO（千元）').inputValue(), '')
    await dualPurpose.getByLabel('Jan NSO（千元）').fill('0.06')
    await selectRole('FOC')
    assert.equal(await dualPurpose.getByLabel('Jan 赠送件数').inputValue(), '4')
    assert.equal(await dualPurpose.getByLabel(/ NSO（千元）$/).count(), 0)
    await selectRole('FG')
    assert.equal(await dualPurpose.getByLabel('Jan NSO（千元）').inputValue(), '0.06')
    assert.equal(await dualPurpose.locator('.unit-type input').count(), 0)
    await page.getByRole('tab', { name: /^KOL/ }).click()
    const missingPrice = page.locator('[data-plan="missing"]')
    assert.equal(await missingPrice.getByLabel('Jan NSO（千元）').inputValue(), '')
    await missingPrice.getByLabel('Jan NSO（千元）').fill('0')
    const unresolved = await migrationNotice.innerText()
    assert.doesNotMatch(unresolved, /Jan/)
    assert.match(unresolved, /Mar 0 件（RSP 为 0）/)
    await page.reload()
    assert.deepEqual((await book()).plans.KOL[0].inputNso, { Jan: 0 })
    assert.deepEqual(Object.keys((await book()).plans.KOL[0].qtyMigration), ['Mar'])
    console.log('PASS · 1125 总表 NSO 唯一录入、旧件数迁移与二次刷新幂等、运行时点、刷新、跨月小数、空零、无绑定与写入失败保护')
  } finally {
    await context.close()
  }
}
