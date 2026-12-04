export const months = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(
  ' ',
)
export const unitColumns = 'T U V W X Y Z AA AB AC AD AE'.split(' ')
export const categories = ['FG', 'FOC', 'POSM1', 'POSM2']
export const uid = () => crypto.randomUUID()
export const format = (value) =>
  value == null
    ? '—'
    : value.toLocaleString('en-US', { maximumFractionDigits: 6 })
export const missing = (value) => value == null || String(value).trim() === ''
export function newRow(account = '主号', kind = '套组') {
  return {
    id: uid(),
    account,
    kind,
    bundleId: '',
    rsp: '',
    memo: '',
    nso: months.map(() => ''),
  }
}
export function newBook(library) {
  return {
    library,
    rows: [
      newRow(),
      newRow('主号', '单品'),
      newRow('矩阵号'),
      newRow('矩阵号', '单品'),
    ],
    run: null,
    dirty: false,
    edits: {},
  }
}
export const unitsFromNso = (nso, rsp) => Number(nso) / Number(rsp)
export function priceIssue(row) {
  if (missing(row.rsp)) return '缺 RSP'
  if (Number(row.rsp) === 0) return 'RSP 为 0'
  if (!(Number(row.rsp) > 0)) return 'RSP 无效'
  return ''
}
// The persisted component role also identifies catalog singles from older backups.
export const isGiftSingle = (bundle) =>
  bundle?.id.startsWith('offer-row-') && bundle.components[0]?.category === 'POSM1'

export function giftUnitInputs(row) {
  if (row.inputUnits) return row.inputUnits
  // Before quantity entry existed, saved sample demand was expressed as NSO / RSP.
  return row.nso.map(value =>
    !missing(value) && Number.isFinite(Number(value)) && !priceIssue(row)
      ? Number(value) / Number(row.rsp) : '')
}

export const isPlan = (row) =>
  row.source ? row.source.role === 'product' : !!row.bundleId

export function calculate(rows, library) {
  return rows
    .filter((row) => isPlan(row) || row.source?.role === 'slot')
    .map((row) => {
      const bundle = library.find((item) => item.id === row.bundleId)
      if (row.bundleId && !bundle) throw Error('计划行的机制已缺失')
      const gift = isGiftSingle(bundle)
      if (gift) row = { ...row, inputMode: 'units', inputUnits: giftUnitInputs(row) }
      const issue = gift ? '' : priceIssue(row)
      const binding = row.source?.replication
      const monthBundles = {}
      if (bundle && !binding?.manual && binding?.id === bundle.id) {
        for (const [month, id] of Object.entries(binding.monthOverrides || {})) {
          const other = library.find((b) => b.id === id)
          monthBundles[month] = other?.monthly?.[month]
            ? { ...other, monthly: { [month]: other.monthly[month] } }
            : null
        }
      }
      return {
        rowId: row.id,
        account: row.account,
        bundle: bundle || null,
        ...(Object.keys(monthBundles).length && { monthBundles }),
        sourceRow: row.source?.number,
        name: row.source?.name,
        issue,
        inputPresent: (row.inputMode === 'units'
          ? row.inputUnits
          : row.nso
        ).map((value) => !missing(value)),
        units: (row.inputMode === 'units' ? row.inputUnits : row.nso).map(
          (value, i) => {
            if (row.source?.replication && !bundle) return null
            if (row.inputMode === 'units')
              return missing(value) || !Number.isFinite(Number(value))
                ? null
                : Number(value)
            if (issue) return null
            const src = row.source
            if (missing(value)) {
              const col = String.fromCharCode(71 + i)
              if (
                src &&
                (src.replication ||
                  src.dataset === 'kol' ||
                  src.channel !== 'Store' ||
                  src.marks[col] === 'reference')
              )
                return null
            }
            const numeric = Number(value)
            return Number.isFinite(numeric) ? unitsFromNso(numeric, row.rsp) : null
          },
        ),
      }
    })
}
// The same SKU may appear under multiple material roles and variant branches.
export function editKey(month, block, component) {
  const keys = [month, block.rowId, block.bundle.id]
  if (component)
    keys.push(
      component.id,
      component.sku,
      component.category,
      component.variant,
    )
  return JSON.stringify(keys)
}
export function monthComponents(bundle, month) {
  if (!bundle.monthly) return bundle.components
  return (bundle.monthly[month]?.lines || []).map(
    ([index, slot, qty, ratio, price, name]) => ({
      ...bundle.components[index],
      id: index + ':' + slot,
      name,
      qty,
      ratio,
      price,
    }),
  )
}
function blockForMonth(block, month) {
  return Object.hasOwn(block.monthBundles || {}, month)
    ? { ...block, bundle: block.monthBundles[month] }
    : block
}
export function applicableKeys(run) {
  const keys = new Set()
  for (const entry of run)
    for (const month of months) {
      const block = blockForMonth(entry, month)
      if (!block.bundle || block.issue) continue
      keys.add(editKey(month, block))
      for (const component of monthComponents(block.bundle, month))
        keys.add(editKey(month, block, component))
    }
  return keys
}
export function monthData(run, month, edits) {
  const totals = Object.fromEntries(categories.map((category) => [category, 0]))
  const blocks = (run || [])
    .map((block) => blockForMonth(block, month))
    .filter((block) => block.bundle)
    .map((block) => {
      const key = editKey(month, block)
      const base = block.units[months.indexOf(month)]
      const n = block.issue ? null : (edits[key]?.value ?? base)
      const lines = monthComponents(block.bundle, month).map((component) => {
        const lineKey = editKey(month, block, component)
        const l = block.issue
          ? component.qty
          : (edits[lineKey]?.value ?? component.qty)
        const variant = block.bundle.variants.find(
          (v) => v.id === component.variant,
        )
        const ratio = block.bundle.monthly
          ? component.ratio
          : (variant?.ratio ?? 1)
        const demand =
          n == null || ratio == null || (block.bundle.monthly && missing(l))
            ? null
            : n * (l || 0) * ratio
        if (demand != null) totals[component.category] += demand
        return { component, key: lineKey, l, variant, ratio, demand }
      })
      return { ...block, key, n, base, lines }
    })
  return { blocks, totals }
}
export function altered(edits, key, value, base, label) {
  const next = { ...edits }
  if (missing(value) || Number(value) === base) delete next[key]
  else next[key] = { value: Number(value), label }
  return next
}
