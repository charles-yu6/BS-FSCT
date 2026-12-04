// Synthetic products for isolated browser runs. The recipe points to a specific offer row and Gcode.
export async function serveTestCatalog(page) {
  const rows = [1, 2, 3].map((n) => ({
    row: n,
    gcode: 'TEST-G' + n,
    omsCode: 'TEST-OMS' + n,
    shortName: '测试商品 ' + n,
    类别: n === 3 ? '中小样' : '产品',
    rrp: n === 3 ? 233 : 100,
  }))
  const bundles = [
    ['cream', '测试水霜', 3800, [60, 40]],
    ['pair', '测试双拼', 100, [70, 30]],
  ].map(([id, name, rsp, shares]) => ({
    id,
    name,
    rsp,
    channel: 'Store',
    selectable: true,
    reviewConfigurations: [],
    configurations: [
      {
        month: 'Jan',
        headerRow: 4,
        selectable: true,
        variants: shares.map((ratio, i) => ({
          recipeId: id + i,
          ratio,
          components: [
            {
              offerRow: rows[i].row,
              gcode: rows[i].gcode,
              category: 'FG',
              qn: 1,
              price: 100,
            },
          ],
        })),
      },
    ],
  }))
  await page.route('**/data/offer-source.local.json', (r) =>
    r.fulfill({ json: { rows } }),
  )
  await page.route('**/data/recipes.local.json', (r) =>
    r.fulfill({ json: { bundles } }),
  )
}
