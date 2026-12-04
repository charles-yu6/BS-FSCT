import assert from 'node:assert/strict'
import { products, recipe } from './workbench-1125-fixture.mjs'
import { workspaceKey } from '../src/workbench-1125.js'

// B5 Excel 交互移植验收：矩形粘贴原子校验、撤销、只读提示、整表复制/回贴、
// 选区复制，以及机制与商品的引用保护删除。
export async function verifyPlanExcel(browser, base) {
  const context = await browser.newContext({
    permissions: ['clipboard-read', 'clipboard-write'],
  })
  try {
    const rowA = {
      id: 'pa',
      kind: 'bundle',
      ref: recipe.id,
      name: recipe.name,
      qty: {},
      inputNso: { Jan: 2 },
    }
    const rowB = {
      id: 'pb',
      kind: 'bundle',
      ref: recipe.id,
      name: recipe.name + '二',
      qty: {},
      inputNso: {},
    }
    await context.route('**/data/*.local.json', (route) =>
      route.fulfill({
        json: route.request().url().includes('workbench-1125.local.json')
          ? { products, recipes: [recipe] }
          : {},
      }),
    )
    await context.addInitScript(
      ({ key, saved }) => {
        if (localStorage.getItem(key) === null)
          localStorage.setItem(key, JSON.stringify(saved))
      },
      {
        key: workspaceKey,
        saved: {
          version: 1,
          products,
          recipes: [recipe],
          plans: { Store: [rowA, rowB], KOL: [] },
          reference: {},
          pending: [],
          savedAt: '2026-02-01T12:00:00Z',
        },
      },
    )
    const page = await context.newPage()
    const pageErrors = []
    page.on('pageerror', (e) => pageErrors.push(e.message))
    await page.goto(base + '/?version=1125', { waitUntil: 'networkidle' })
    const status = page.locator('.mast .status')
    const pasteStatus = page.locator('.paste-status')
    const planError = page.locator('.plan-error')
    const rangeInfo = page.locator('.range-info')
    const lineA = page.locator('[data-plan="pa"]')
    const lineB = page.locator('[data-plan="pb"]')
    const input = (line, month) => line.getByLabel(month + ' NSO（千元）')
    const clip = (text) =>
      page.evaluate((t) => navigator.clipboard.writeText(t), text)
    const readClip = () => page.evaluate(() => navigator.clipboard.readText())
    const paste = (text, target) =>
      target.evaluate((el, t) => {
        const dt = new DataTransfer()
        dt.setData('text/plain', t)
        el.dispatchEvent(
          new ClipboardEvent('paste', {
            clipboardData: dt,
            bubbles: true,
            cancelable: true,
          }),
        )
      }, text)

    // 基线运行：Jan 2 千元 / RSP 20 = 100 件。
    await input(lineA, 'Jan').waitFor()
    await page
      .getByRole('button', { name: '运行全部计划', exact: true })
      .click()
    await status.filter({ hasText: '已运行' }).waitFor()
    assert.equal(await lineA.getByLabel('Jan 已发布销售量').innerText(), '100')

    // 复制整表：剪贴板带表头与全部行。
    await page.getByRole('button', { name: '复制整表', exact: true }).click()
    await pasteStatus.filter({ hasText: '已复制 Store 整表' }).waitFor()
    const whole = await readClip()
    assert.ok(whole.startsWith('渠道\t'))
    assert.equal(whole.trimEnd().split('\n').length, 1 + 2 * 2 + 2) // 表头、两条计划各两行、渠道两项合计

    // 矩形粘贴：2×2 原子应用，跨行跨年列不改。
    await paste('3\t4\n5\t6', input(lineA, 'Jan'))
    await pasteStatus.filter({ hasText: '粘贴选区 · 4 格已改' }).waitFor()
    assert.equal(await input(lineA, 'Jan').inputValue(), '3')
    assert.equal(await input(lineA, 'Feb').inputValue(), '4')
    assert.equal(await input(lineB, 'Jan').inputValue(), '5')
    assert.equal(await input(lineB, 'Feb').inputValue(), '6')
    assert.ok(
      (await page.locator('.finance-sheet td.changed').count()) >= 4,
      '粘贴后改动格带 changed 标记',
    )
    assert.equal(await lineA.getByLabel('Jan 已发布销售量').innerText(), '100')

    // 撤销：一次撤销整次粘贴。
    await page.getByRole('button', { name: '撤销粘贴', exact: true }).click()
    await pasteStatus.filter({ hasText: '已撤销整次粘贴' }).waitFor()
    assert.equal(await input(lineA, 'Jan').inputValue(), '2')
    assert.equal(await input(lineB, 'Jan').inputValue(), '')

    // 原子校验：任一格非法，整次放弃、已有值不动。
    await paste('7\tx', input(lineA, 'Jan'))
    await planError.waitFor()
    assert.match(
      await planError.innerText(),
      /示例机制 \/ Feb，请输入 0 或正数/,
    )
    assert.match(await planError.innerText(), /整次未写入/)
    assert.equal(await input(lineA, 'Jan').inputValue(), '2')
    // 下一次成功粘贴后错误条清除。
    await paste('2', input(lineA, 'Jan'))
    assert.equal(await planError.count(), 0)

    // 整表回贴：保留表头与指标，只回填月份输入格。
    const lines = whole.split('\n').map((l) => l.split('\t'))
    lines[1][6] = '9' // pa · NSO · Jan
    await paste(lines.map((l) => l.join('\t')).join('\n'), input(lineA, 'Mar'))
    await pasteStatus.filter({ hasText: '整表按计划编号与月份回填' }).waitFor()
    assert.equal(await input(lineA, 'Jan').inputValue(), '9')
    assert.equal(await input(lineA, 'Feb').inputValue(), '')

    // 表头被改动的整表：校验失败、整次放弃。
    const bad = whole.split('\n')
    bad[0] = bad[0].replace('指标', '改动')
    await paste(bad.join('\n'), input(lineA, 'Jan'))
    await planError.waitFor()
    assert.match(await planError.innerText(), /请保留整表表头/)
    assert.equal(await input(lineA, 'Jan').inputValue(), '9')

    // 只读格提示：结果行与年度列点选后说明只读。
    await lineA.getByLabel('Jan 已发布销售量').click()
    assert.match(await rangeInfo.innerText(), /（只读）/)
    assert.match(await rangeInfo.innerText(), /结果/)

    // 选区复制：Shift 扩展后复制选区为矩形 TSV。
    await input(lineA, 'Jan').click()
    await page.keyboard.down('Shift')
    await input(lineA, 'Feb').click()
    await page.keyboard.up('Shift')
    await page.getByRole('button', { name: '复制选区', exact: true }).click()
    assert.equal(
      (await readClip()).replace(/\r\n/g, '\n').replace(/\n$/, ''),
      '9\t',
    )

    // 帮助框列两种格式。
    await page.getByLabel('粘贴格式帮助', { exact: true }).click()
    assert.match(
      await page.getByRole('dialog').innerText(),
      /输入选区.*整表回贴/s,
    )
    await page.keyboard.press('Escape')

    // 机制删除保护：被计划引用的机制在原地说明理由、不弹确认框。
    await page
      .locator('nav')
      .getByRole('button', { name: '机制拼法', exact: true })
      .click()
    await page.locator('tr[data-recipe-id=manual]').press('Enter')
    await page.getByRole('button', { name: '编辑机制', exact: true }).click()
    await page.getByRole('button', { name: '删除机制', exact: true }).click()
    const recipeAlert = page.locator('.notice.error[role="alert"]')
    await recipeAlert.waitFor()
    assert.match(await recipeAlert.innerText(), /计划「示例机制」正在引用/)
    assert.equal(
      await page.getByRole('dialog', { name: '删除机制', exact: true }).count(),
      0,
    )
    assert.equal(
      await page.getByRole('dialog', { name: '编辑机制', exact: true }).count(),
      1,
    )
    await page.keyboard.press('Escape')
    assert.deepEqual(pageErrors, [])

    // 商品删除保护：被机制引用的商品不显示删除键、原地说明理由。
    await page
      .locator('nav')
      .getByRole('button', { name: '商品数据源', exact: true })
      .click()
    await page.locator('[data-product-id="a"]').click()
    const editor = page.getByRole('dialog')
    await editor.waitFor()
    await editor.getByRole('button', { name: '编辑商品', exact: true }).click()
    assert.match(
      await editor.locator('p[role="alert"]').innerText(),
      /正在引用/,
    )
    assert.equal(
      await editor.getByRole('button', { name: '删除商品' }).count(),
      0,
    )
    await editor.getByRole('button', { name: '取消', exact: true }).click()

    // 无引用商品：确认后删除。
    await page
      .locator('nav')
      .getByRole('button', { name: '商品数据源', exact: true })
      .click()
    await page.getByRole('button', { name: '＋ 新增商品', exact: true }).click()
    const addDialog = page.getByRole('dialog')
    await addDialog.getByLabel(/产品短名称/).fill('临时商品')
    await addDialog.getByLabel('Gcode', { exact: true }).fill('TMP-G-1')
    await addDialog.getByLabel('OMS商家编码', { exact: true }).fill('TMP-OMS-1')
    await addDialog.getByLabel('Category', { exact: true }).selectOption('FG')
    await addDialog
      .getByRole('button', { name: '保存商品', exact: true })
      .click()
    const added = page.locator('[data-product-id]', { hasText: '临时商品' })
    await added.waitFor()
    const addedId = await added.getAttribute('data-product-id')
    await added.click()
    const editor2 = page.getByRole('dialog')
    await editor2.getByRole('button', { name: '编辑商品', exact: true }).click()
    await editor2.getByRole('button', { name: '删除商品', exact: true }).click()
    const confirm = page.getByRole('dialog', { name: '删除商品' })
    await confirm.waitFor()
    await confirm.getByRole('button', { name: '确认删除', exact: true }).click()
    await page.waitForTimeout(200)
    assert.equal(
      await page.locator('[data-product-id="' + addedId + '"]').count(),
      0,
    )
    assert.deepEqual(pageErrors, [])
  } finally {
    await context.close()
  }
  console.log('PASS · 总表 Excel 粘贴/撤销/只读/整表回贴与机制商品删除保护')
}
