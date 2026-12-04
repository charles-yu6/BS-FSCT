// The stored model keeps its existing material keys and OMS-based delivery identity.
export function materialLabel(key) {
  return { POSM1: 'POSM', POSM2: '其他赠材' }[key] ?? key
}

export function withShares(bundle, percentages) {
  return {
    ...bundle,
    variants: bundle.variants.map((v, i) => ({
      ...v,
      ratio: percentages[i] / 100,
    })),
  }
}

// Only allocation is user-editable. Component identities and prices come from the current catalog.
export function withSavedShares(bundle, saved) {
  if (
    !saved ||
    !bundle.variants.length ||
    saved.variants.length !== bundle.variants.length
  )
    return bundle
  const savedRatios = new Map(saved.variants.map((v) => [v.id, v.ratio]))
  const ratios = bundle.variants.map((v) => savedRatios.get(v.id))
  if (
    !ratios.every((r) => Number.isFinite(r) && r >= 0 && r <= 1) ||
    Math.abs(ratios.reduce((a, b) => a + b, 0) - 1) > 1e-8
  )
    return bundle
  return {
    ...bundle,
    variants: bundle.variants.map((v, i) => ({ ...v, ratio: ratios[i] })),
  }
}

export function catalogOptions(offers = [], catalog) {
  const byRow = new Map(offers.map((o) => [o.row, o]))
  const singles = offers.map((o) => {
    const sample = o['类别'] === '中小样'
    return {
      id: 'offer-row-' + o.row,
      name: o.shortName,
      kind: '单品',
      channel: 'Store',
      rsp: sample ? null : o.rrp,
      source:
        o.gcode +
        ' · ' +
        (sample ? 'POSM 小样 · 仅赠' : 'FG 卖品 / FOC 免费正装') +
        (o.omsCode ? '' : ' · 缺 OMS 交付码'),
      variants: [],
      components: [
        {
          id: '1',
          name: o.shortName,
          sku: o.omsCode || '',
          qty: 1,
          price: o.rrp,
          category: sample ? 'POSM1' : 'FG',
          variant: '',
        },
      ],
    }
  })
  const bundles = []
  for (const b of catalog?.bundles || []) {
    if (!b.selectable) continue
    const variants = [],
      components = []
    const seen = new Set()
    const configurations = b.configurations.filter(
      (c) =>
        c.selectable &&
        c.variants.length &&
        c.variants.every(
          (v) =>
            v.recipeId &&
            v.components.length &&
            v.components.every(
              (r) => r.gcode && byRow.get(r.offerRow)?.gcode === r.gcode,
            ),
        ),
    )
    for (const c of configurations) {
      for (const v of c.variants) {
        if (seen.has(v.recipeId)) continue
        seen.add(v.recipeId)
        // The first verified header supplies initial allocation. Other months are alternatives.
        const id = v.recipeId
        variants.push({
          id,
          name:
            c.month +
            ' · 源行 ' +
            c.headerRow +
            ' / ' +
            (c.variants.indexOf(v) + 1),
          ratio: c === configurations[0] ? v.ratio / 100 : 0,
        })
        v.components.forEach((r, i) => {
          const o = byRow.get(r.offerRow)
          components.push({
            id: id + '-' + i,
            variant: id,
            name: o.shortName,
            sku: o.omsCode || '',
            category: r.category === 'POSM' ? 'POSM1' : r.category,
            qty: r.qn,
            price: r.price,
          })
        })
      }
    }
    if (variants.length)
      bundles.push({
        id: 'catalog-' + b.id,
        name: b.name,
        kind: '套组',
        channel: b.channel,
        rsp: b.rsp ?? configurations[0].rsp,
        source: '机制拼法',
        variants,
        components,
      })
  }
  return { singles, bundles }
}

// Historic account membership stays on the original rows. Only the sheet projection is merged.
export function mergedSection(layout, source, history) {
  const rows = [],
    promotions = []
  for (const s of layout.sections) {
    for (const entry of s.rows) {
      const r = entry.row
      if (
        source === 'store' &&
        (r.source?.channel === 'KOL' ||
          r.source?.channel === 'Risk' ||
          (!r.source && /kol|risk/i.test(s.name)))
      )
        continue
      if (source === 'kol' && !history && r.source) continue
      rows.push({
        ...entry,
        origin: r.source
          ? (r.account.trim().replace(/\s+/g, ' ') || s.name) +
            (source === 'store' && r.source.number >= 108 ? ' · 追加' : '') +
            ' · ' +
            r.source.number +
            ' 行'
          : (r.account || s.name) + ' · 手工',
      })
    }
    if (
      s.promotion &&
      ((source === 'store' && /STORE/i.test(s.id)) ||
        (source === 'kol' && history))
    )
      promotions.push({ row: s.promotion, name: s.name })
  }
  return {
    id: source,
    name: source === 'store' ? 'Store' : 'KOL',
    rows,
    promotions,
  }
}

export function recipeIssues(b) {
  const missing = new Set(),
    other = new Set()
  for (const c of b.reviewConfigurations)
    for (const v of c.variants) {
      for (const row of v.unresolved) {
        if (!row.gcode)
          missing.add(row.sourceName || row.sourceSku || '未命名组件')
        for (const issue of row.issues || [])
          if (!issue.includes('商品源无对应编码'))
            other.add(issue + '（' + (row.sourceName || '未命名组件') + '）')
      }
      for (const issue of [...v.issues, ...c.issues]) other.add(issue)
    }
  return { missing: [...missing], other: [...other] }
}
