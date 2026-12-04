import assert from 'node:assert/strict'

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

export async function assertComponentIdentity(row, product) {
  const picker = row.getByLabel('商品源 SKU', { exact: true })
  const codes = [
    product.omsCode,
    product.fullName !== product.shortName && product.fullName,
    product.gcode,
    product.dmdUnit,
  ].filter(Boolean)
  assert.equal(await picker.getAttribute('data-product-id'), product.id)
  assert.equal(await picker.locator('small').textContent(), product.omsCode || '')
  assert.equal(
    await picker.getAttribute('aria-description'),
    [product.shortName, ...codes].join(' · '),
  )
}
