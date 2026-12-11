import { keyedRecipeLines, sharesFor, validShares } from './workbench-1125.js'

const amount = value => Number.isFinite(value) && value >= 0
const fraction = value => amount(value) && value <= 1

export function componentValueRole(line) {
  if (['main', 'gift', 'exclude'].includes(line.valueRole)) return line.valueRole
  if (line.role === 'FG') return 'main'
  if (line.role === 'FOC') return 'gift'
  if (['券', 'coupon', '耗材', '包材'].includes(line.role)) return 'exclude'
  // POSM1 in the active source includes both samples and packing materials.
  return null
}

export function componentValuePrice(line, product, month) {
  return Object.hasOwn(line, 'valueUnitPrice') ? line.valueUnitPrice
    : line.priceByMonth?.[month] ?? line.price ?? product?.rrp
}

function ratios(mainValue, giftValue) {
  const total = mainValue + giftValue
  const discount = amount(mainValue) && amount(giftValue) && Number.isFinite(total) && total > 0
    ? mainValue / total : null
  return { mainValue, giftValue, discount, off: discount == null ? null : 1 - discount }
}

function valuesOf(lines) {
  if (!lines.length) return ratios(null, null)
  let main = 0, gift = 0, hasMain = false
  for (const { role, qty, price } of lines) {
    if (role === 'exclude' || qty === 0) continue
    const value = amount(qty) && amount(price) && Number.isFinite(qty * price) ? qty * price : null
    if (role === 'main') {
      hasMain = true
      main = amount(main) && value != null ? main + value : null
    } else {
      gift = role === 'gift' && amount(gift) && value != null ? gift + value : null
    }
  }
  return ratios(hasMain ? main : null, gift)
}

export function recipePreCoupon(recipe, products, month, overrides = {}, shares = sharesFor(recipe, month)) {
  const lines = keyedRecipeLines(recipe).map(({ key, line }) => {
    const product = products.find(p => p.id === line.sku)
    return {
      group: line.group || '', role: componentValueRole(line),
      qty: overrides[key] ?? line.qty,
      price: componentValuePrice(line, product, month),
    }
  })
  if (!recipe.variants.length) return lines.some(line => line.group) ? ratios(null, null) : valuesOf(lines)
  const groups = recipe.variants.map((variant, i) => ({
    label: variant.name, share: shares[i],
    ...valuesOf(lines.filter(line => !line.group || line.group === variant.id)),
  }))
  const usable = validShares(shares) && lines.every(line => !line.group || recipe.variants.some(v => v.id === line.group))
  const weighted = key => {
    if (!usable) return null
    let sum = 0
    for (const group of groups) {
      if (group.share === 0) continue
      if (!amount(group[key])) return null
      sum += group[key] * (group.share / 100)
    }
    return sum
  }
  return { ...ratios(weighted('mainValue'), weighted('giftValue')), groups }
}

export function historicalPreCoupon(source) {
  if (!source || typeof source !== 'object') return null
  const main = amount(source.mainValue) ? source.mainValue : null
  const gift = amount(source.giftValue) ? source.giftValue : null
  if (main != null && gift != null) return ratios(main, gift)
  const discount = fraction(source.discount) ? source.discount :
    fraction(source.off) ? 1 - source.off : null
  if (discount == null || (fraction(source.off) && Math.abs(1 - discount - source.off) > 1e-6)) return null
  return { mainValue: main, giftValue: gift, discount, off: 1 - discount }
}

// Apply source classification to existing preview edits only when the original
// material, usage, variant and occurrence still match.
export function addSourceValueRoles(recipes, sourceRecipes) {
  if (!Array.isArray(sourceRecipes)) return recipes
  const sources = new Map(sourceRecipes.map(recipe => [recipe.id, recipe]))
  return recipes.map(recipe => {
    const source = sources.get(recipe.id)
    if (!source) return recipe
    const reference = new Map(keyedRecipeLines(source).map(({ key, line }) => [key, line]))
    return { ...recipe, lines: keyedRecipeLines(recipe).map(({ key, line }) => {
      const original = reference.get(key)
      if (!original) return line
      return { ...line,
        ...(line.valueRole == null && original.valueRole && { valueRole: original.valueRole }),
        ...(!Object.hasOwn(line, 'valueUnitPrice') && Object.hasOwn(original, 'valueUnitPrice') &&
          { valueUnitPrice: original.valueUnitPrice }),
      }
    }) }
  })
}

const percent = new Intl.NumberFormat('zh-CN', { style: 'percent', maximumFractionDigits: 2 })
export const percentOf = value => fraction(value) ? percent.format(value) : '—'
