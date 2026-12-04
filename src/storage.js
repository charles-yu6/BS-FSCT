import { categories, months, newBook, newRow } from './model.js'
import { kolAccounts, invalidateRows, placement } from './plan-view.js'

export const storageKey = (profile) => 'fcst-workbench-v2-' + profile
const profiles = ['local', 'sample']
const record = (v) => v && typeof v === 'object' && !Array.isArray(v)
const str = (v) => typeof v === 'string'
const num = (v) => typeof v === 'number' && Number.isFinite(v)
const scalar = (v) => str(v) || num(v)
const optionalNumber = (v) =>
  v == null || v === '' || (scalar(v) && Number.isFinite(Number(v)))
const unique = (items) =>
  Array.isArray(items) &&
  items.every((i) => record(i) && str(i.id) && i.id) &&
  new Set(items.map((i) => i.id)).size === items.length
const date = (v) => typeof v === 'string' && Number.isFinite(Date.parse(v))
function validBundle(b) {
  return (
    record(b) &&
    str(b.id) &&
    str(b.name) &&
    str(b.kind) &&
    (['Store', 'KOL'].includes(b.channel) ||
      (b.monthly && b.channel === 'Risk')) &&
    (!b.monthly ||
      (record(b.monthly) &&
        Object.entries(b.monthly).every(
          ([m, recipe]) =>
            months.includes(m) &&
            record(recipe) &&
            optionalNumber(recipe.rsp) &&
            Array.isArray(recipe.conflicts) &&
            Array.isArray(recipe.headers) &&
            Array.isArray(recipe.lines) &&
            recipe.lines.every(
              (line) =>
                Array.isArray(line) &&
                line.length === 6 &&
                Number.isInteger(line[0]) &&
                b.components?.[line[0]] &&
                Number.isInteger(line[1]) &&
                line.slice(2, 5).every(optionalNumber) &&
                str(line[5]),
            ),
        ))) &&
    optionalNumber(b.rsp) &&
    optionalNumber(b.coupon) &&
    (b.campaign == null || str(b.campaign)) &&
    (b.source == null || str(b.source)) &&
    unique(b.variants) &&
    unique(b.components) &&
    b.variants.every(
      (v) => str(v.name) && num(v.ratio) && v.ratio >= 0 && v.ratio <= 1,
    ) &&
    b.components.every(
      (c) =>
        str(c.name) &&
        str(c.sku) &&
        categories.includes(c.category) &&
        optionalNumber(c.price) &&
        optionalNumber(c.qty) &&
        (c.variant === '' || b.variants.some((v) => v.id === c.variant)),
    )
  )
}
function validSource(s) {
  return (
    record(s) &&
    Number.isInteger(s.number) &&
    ['product', 'slot', 'reference'].includes(s.role) &&
    str(s.name) &&
    str(s.channel) &&
    (!s.edited || (Array.isArray(s.edited) && s.edited.every(str))) &&
    record(s.marks) &&
    Object.values(s.marks).every((m) =>
      ['constant', 'reference', 'arithmetic', 'cached', 'edited'].includes(m),
    ) &&
    record(s.spans) &&
    ['B', 'C'].every((c) => Number.isInteger(s.spans[c]) && s.spans[c] >= 0)
  )
}
function fillMissingAccountNames(plan) {
  if (!Array.isArray(plan?.rows)) return
  for (const row of plan.rows) {
    if (record(row) && row.account == null) row.account = placement(row)?.account.name ?? (row.source ? '' : '主号')
  }
  if (Array.isArray(plan.run)) for (const block of plan.run) {
    if (record(block) && block.account == null)
      block.account = plan.rows.find((r) => r?.id === block.rowId)?.account || '主号'
  }
}
function validate(book) {
  fillMissingAccountNames(book)
  if (
    !record(book) ||
    !unique(book.library) ||
    !book.library.every(validBundle) ||
    (book.accounts != null && (!unique(book.accounts) ||
      !book.accounts.every((a) => str(a.name) && a.name.trim() && (!a.inputMode || a.inputMode === 'units')) ||
      new Set(book.accounts.map((a) => a.name)).size !== book.accounts.length)) ||
    !unique(book.rows) ||
    !book.rows.every(
      (r) =>
        str(r.account) &&
        (r.accountId == null || str(r.accountId)) &&
        str(r.kind) &&
        str(r.memo) &&
        scalar(r.rsp) &&
        str(r.bundleId) &&
        (!r.bundleId || book.library.some((b) => b.id === r.bundleId)) &&
        Array.isArray(r.nso) &&
        r.nso.length === 12 &&
        r.nso.every(scalar) &&
        (r.inputMode !== 'units' ||
          (Array.isArray(r.inputUnits) &&
            r.inputUnits.length === 12 &&
            r.inputUnits.every(scalar))) &&
        (!r.source || validSource(r.source)),
    ) ||
    !record(book.edits) ||
    !Object.values(book.edits).every(
      (e) => record(e) && num(e.value) && str(e.label),
    ) ||
    typeof book.dirty !== 'boolean' ||
    (book.pendingRows != null &&
      !(Array.isArray(book.pendingRows) && book.pendingRows.every(str))) ||
    !(
      book.run === null ||
      (Array.isArray(book.run) &&
        book.run.every(
          (b) =>
            record(b) &&
            str(b.rowId) &&
            str(b.account) &&
            str(b.issue) &&
            (b.bundle === null || validBundle(b.bundle)) &&
            (!b.monthBundles || (record(b.monthBundles) &&
              Object.entries(b.monthBundles).every(([m, v]) => months.includes(m) && (v === null || validBundle(v))))) &&
            Array.isArray(b.units) &&
            b.units.length === 12 &&
            b.units.every((v) => num(v) || v === null),
        ))
    ) ||
    !date(book.savedAt) ||
    !(book.runAt === null || date(book.runAt))
  )
    throw Error('备份的工作区字段或数据格式不完整')
  if (book.kol) validate({ ...book.kol, library: book.library })
  return book
}

export function sampleKolRows() {
  return kolAccounts.flatMap((account) =>
    account.ranges.flatMap(([start, end, kind]) =>
      Array.from({ length: end - start + 1 }, (_, i) => {
        const n = start + i
        const row = newRow(account.name, kind)
        const units = account.inputMode === 'units'
        row.rsp = 11
        if (units) {
          row.inputMode = 'units'
          row.inputUnits = months.map(() => '')
        }
        if (i === 0) (units ? row.inputUnits : row.nso)[0] = units ? 3 : 33
        return {
          ...row,
          id: 'sample-kol-' + n,
          source: {
            dataset: 'kol',
            number: n,
            role: 'product',
            name: '示例产品 ' + n,
            channel: units ? 'KOL' : 'Store',
            marks: {},
            spans: { B: 1, C: 1 },
          },
        }
      }),
    ),
  )
}

export function createKolPlan(rows, library) {
  return {
    rows: rows.map((row) => {
      if (row.source.role !== 'product') return row
      const candidates = library.filter(
        (b) =>
          b.name.trim() === row.source.name.trim() &&
          b.channel === row.source.channel,
      )
      return {
        ...row,
        bundleId: candidates.length === 1 ? candidates[0].id : '',
      }
    }),
    run: null,
    runAt: null,
    dirty: false,
    edits: {},
    savedAt: new Date().toISOString(),
  }
}

// The original Store book remains the on-disk root; both plans reference its catalog.
export function updatePlan(workspace, source, update) {
  const isKol = source === 'kol'
  const active = isKol
    ? { ...workspace.kol, library: workspace.library }
    : workspace
  const next = { ...update(active), savedAt: new Date().toISOString() }
  const { library, ...plan } = next
  const other = isKol ? workspace : workspace.kol
  let invalid = {}
  if (other && library !== workspace.library) {
    const changed = new Set(
      workspace.library.filter((b) => !library.includes(b)).map((b) => b.id),
    )
    invalid = invalidateRows(
      other,
      other.rows.filter((r) => changed.has(r.bundleId)).map((r) => r.id),
    )
  }
  if (isKol) return { ...workspace, ...invalid, library, kol: plan }
  return other ? { ...next, kol: { ...other, ...invalid } } : next
}
export function serializeBackup(profile, book) {
  return JSON.stringify(
    { format: 'fcst-workbook', version: 2, profile, book },
    null,
    2,
  )
}
export function parseBackup(text) {
  const data = JSON.parse(text)
  if (
    !record(data) ||
    data.format !== 'fcst-workbook' ||
    data.version !== 2 ||
    !(profiles.includes(data.profile) || data.profile === 'replication')
  )
    throw Error('请选择 FCST 导出的第 2 版 JSON 备份')
  validate(data.book)
  return data
}
export function sourceBook(pack, saved) {
  if (saved) {
    const book = validate(JSON.parse(saved))
    if (!pack?.mappingVersion || book.sourceHash !== pack.sha256 ||
        (book.mappingVersion || 1) >= pack.mappingVersion) return book
    const upgrade = (plan, imported) => {
      const changed = []
      const rows = plan.rows.map((row) => {
        const prior = row.source?.replication
        const fresh = imported.find((r) => r.id === row.id)
        if (!fresh || !prior || prior.manual || prior.status === 'changed' ||
            prior.id !== row.bundleId || Number(row.rsp) !== Number(fresh.rsp)) return row
        const next = fresh.source.replication
        if ([next.id, ...Object.values(next.monthOverrides || {})]
          .some((id) => id && !book.library.some((b) => b.id === id))) return row
        if (next.id !== prior.id || JSON.stringify(next.monthOverrides) !== JSON.stringify(prior.monthOverrides))
          changed.push(row.id)
        return { ...row, bundleId: next.id, source: { ...row.source, replication: next } }
      })
      return { ...plan, rows, ...invalidateRows(plan, changed) }
    }
    return validate({ ...upgrade(book, pack.plans.store), kol: upgrade(book.kol, pack.plans.kol),
      mappingVersion: pack.mappingVersion })
  }
  if (!pack?.plans?.store || !pack.plans.kol || !Array.isArray(pack.library))
    throw Error('请先用 scripts.import_mechanisms 从源工作簿生成本机机制库。')
  const plan = (rows) => ({
    rows,
    edits: {},
    run: null,
    runAt: null,
    dirty: false,
    savedAt: new Date().toISOString(),
  })
  return validate({
    ...plan(pack.plans.store),
    sourceHash: pack.sha256,
    mappingVersion: pack.mappingVersion,
    library: pack.library,
    kol: plan(pack.plans.kol),
  })
}
function attachRows(rows, catalog, original) {
  const eligible = new Set(
    catalog
      .filter(
        (item) =>
          JSON.stringify(item) ===
          JSON.stringify(original.find((seed) => seed.id === item.id)),
      )
      .map((item) => item.id),
  )
  return rows.map((row) => ({
    ...row,
    bundleId: eligible.has(row.bundleId) ? row.bundleId : '',
  }))
}
export function openBook(storage, defaultProfile, library, importedRows) {
  const preferred = storage.getItem('fcst-active-profile')
  const profile =
    profiles.includes(preferred) && storage.getItem(storageKey(preferred))
      ? preferred
      : defaultProfile === 'sample' && storage.getItem(storageKey('local'))
        ? 'local'
        : defaultProfile
  const current = storage.getItem(storageKey(profile))
  const legacy = current
    ? null
    : storage.getItem('fcst-workbench-v1-' + profile)
  const book = current
    ? validate(JSON.parse(current))
    : legacy
      ? JSON.parse(legacy)
      : newBook(library)
  if (!current) {
    fillMissingAccountNames(book)
    book.savedAt = new Date().toISOString()
    book.runAt = null
  }
  if (
    profile === 'local' &&
    importedRows?.length &&
    !book.bbInitialized &&
    !book.rows.some((r) => r.source)
  ) {
    // Keep old drafts and snapshots; add source rows once, before the user's prior plan.
    const previous = current || legacy ? book.rows : []
    book.rows = [
      ...attachRows(importedRows, book.library, library),
      ...previous,
    ]
    book.bbInitialized = true
    book.savedAt = new Date().toISOString()
    if (book.run) book.dirty = true
  }
  return { profile, book }
}
