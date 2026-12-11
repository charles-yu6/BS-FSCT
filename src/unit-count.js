const integerFormat = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 })

// Disregard at most four relative machine epsilons, capped at one ten-millionth
// of a unit. A genuinely positive quantity below one still needs a whole unit.
export function stableUnits(value) {
  if (!Number.isFinite(value)) return null
  const nearest = Math.round(value)
  const tolerance = Math.min(1e-7, 4 * Number.EPSILON * Math.max(1, Math.abs(value)))
  return nearest !== 0 && Math.abs(value - nearest) <= tolerance ? nearest : value
}

export function ceilUnits(value) {
  const stable = stableUnits(value)
  return stable === null ? null : Math.ceil(stable) || 0
}

export function formatUnits(value, empty = '—') {
  const units = ceilUnits(value)
  return units == null ? empty : integerFormat.format(units)
}

// Consolidate physical SKUs within the requested period and scope, then add
// whole units. Source rows, amounts, percentages and stored demand stay exact.
export function sumSkuUnits(items, skuOf, quantityOf) {
  const bySku = new Map()
  for (const item of items) {
    const quantity = quantityOf(item)
    if (!Number.isFinite(quantity)) continue
    const sku = skuOf(item)
    bySku.set(sku, (bySku.get(sku) ?? 0) + quantity)
  }
  if (!bySku.size) return null
  let total = 0
  for (const value of bySku.values()) total += ceilUnits(value)
  return total
}
