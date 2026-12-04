export async function editRecipe1125(page, id) {
  const dialog = page.getByRole('dialog')
  if (await dialog.count()) await page.keyboard.press('Escape')
  await page.locator('tr[data-recipe-id="' + id + '"]').press('Enter')
  const edit = dialog.getByRole('button', { name: '编辑机制', exact: true })
  if (await edit.count()) await edit.click()
  await dialog.getByLabel('机制名称', { exact: true }).waitFor()
  const shares = dialog.locator('.recipe-percentages details')
  if ((await shares.count()) && (await shares.getAttribute('open')) === null)
    await shares.locator('summary').click()
}

export async function openSource1125(page) {
  const details = page
    .locator('details')
    .filter({ has: page.getByText('完整来源字段', { exact: true }) })
  if ((await details.getAttribute('open')) === null)
    await details.locator('summary').first().click()
}

export function month1125(page, month) {
  return page.locator('.months button[data-period="' + month + '"]')
}

export function variantRows(grid, id) {
  return grid
    .locator('tr.component-row')
    .filter({
      has: grid
        .page()
        .locator(
          'select[aria-label="适用范围"] option:checked:is([value=""],[value="' +
            id +
            '"])',
        ),
    })
}

export async function componentCodes(page, row) {
  const source = page
    .locator('.recipe-detail details')
    .filter({ has: page.getByText('来源编码与原始行', { exact: true }) })
  if ((await source.getAttribute('open')) === null)
    await source.locator('summary').first().click()
  // 原始行表的第一行是父套组，其后按组件编辑顺序列出来源字段。
  const lineIndex = Number(await row.getAttribute('data-line'))
  const cells = source
    .locator('table')
    .first()
    .locator('tbody tr')
    .nth(lineIndex + 1)
    .locator('td')
  return Promise.all([4, 5, 6].map((column) => cells.nth(column).innerText()))
}
