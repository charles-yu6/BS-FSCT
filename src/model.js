export const months = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(
  ' ',
)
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
export function priceIssue(row) {
  if (missing(row.rsp)) return '缺 RSP'
  if (Number(row.rsp) === 0) return 'RSP 为 0'
  if (!(Number(row.rsp) > 0)) return 'RSP 无效'
  return ''
}
export function calculate(rows, library) {
  return rows
    .filter((row) => row.bundleId)
    .map((row) => {
      const bundle = library.find((item) => item.id === row.bundleId)
      if (!bundle) throw Error('计划行的机制已缺失')
      const issue = priceIssue(row)
      return {
        rowId: row.id,
        account: row.account,
        bundle,
        issue,
        units: row.nso.map((value) =>
          issue ? null : Number(value || 0) / Number(row.rsp),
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
export function applicableKeys(run) {
  const keys = new Set()
  for (const block of run)
    for (const month of months) {
      if (block.issue) continue
      keys.add(editKey(month, block))
      for (const component of block.bundle.components)
        keys.add(editKey(month, block, component))
    }
  return keys
}
export function monthData(run, month, edits) {
  const totals = Object.fromEntries(categories.map((category) => [category, 0]))
  const blocks = (run || []).map((block) => {
    const key = editKey(month, block)
    const base = block.units[months.indexOf(month)]
    const n = base == null ? null : (edits[key]?.value ?? base)
    const lines = block.bundle.components.map((component) => {
      const lineKey = editKey(month, block, component)
      const l =
        base == null ? component.qty : (edits[lineKey]?.value ?? component.qty)
      const variant = block.bundle.variants.find(
        (v) => v.id === component.variant,
      )
      const ratio = variant?.ratio ?? 1
      const demand = n == null ? null : n * (l || 0) * ratio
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
