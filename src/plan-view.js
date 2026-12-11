import { ceilUnits } from './unit-count.js'
import { giftUnitInputs, isGiftSingle, missing, months, priceIssue, unitColumns } from './model.js'

export const accounts = [
  {
    name: 'Y27 STORE1 主号',
    promotion: 3,
    ranges: [
      [4, 14, '套组'],
      [15, 19, '单品'],
    ],
  },
  {
    name: 'Y27 STORE2 矩阵号',
    promotion: 47,
    ranges: [
      [29, 39, '套组'],
      [40, 44, '单品'],
      [108, 109, '套组'],
      [110, 111, '单品'],
    ],
  },
  {
    name: 'Y27 KOL',
    ranges: [
      [48, 54, '套组'],
      [55, 62, '单品'],
    ],
  },
  {
    name: 'Y27 KOL risk',
    ranges: [
      [66, 72, '套组'],
      [73, 80, '单品'],
    ],
  },
]

export const kolAccounts = [
  {
    name: accounts[0].name,
    promotion: 3,
    ranges: [
      [4, 14, '套组'],
      [15, 19, '单品'],
    ],
  },
  {
    name: accounts[1].name,
    ranges: [
      [22, 32, '套组'],
      [33, 37, '单品'],
    ],
  },
  {
    name: accounts[2].name,
    promotion: 39,
    inputMode: 'units',
    ranges: [
      [40, 46, '套组'],
      [47, 54, '单品'],
    ],
  },
  {
    name: accounts[3].name,
    inputMode: 'units',
    ranges: [
      [58, 64, '套组'],
      [65, 73, '单品'],
    ],
  },
  {
    name: 'Y27 KOL OPP',
    inputMode: 'units',
    ranges: [
      [75, 81, '套组'],
      [82, 95, '单品'],
    ],
  },
]

export function placement(row) {
  if (!row.source) return null
  for (const account of row.source.dataset === 'kol' ? kolAccounts : accounts) {
    if (row.source.number === account.promotion)
      return { account, kind: '主推' }
    for (const [first, last, kind] of account.ranges)
      if (row.source.number >= first && row.source.number <= last)
        return { account, kind }
  }
  return null
}

export function partitionRows(rows, source = 'store', savedAccounts) {
  const imported = rows.some((r) => r.source)
  const fromWorkbook = rows.some((r) => r.source?.replication)
  const defaults = source === 'kol' ? kolAccounts : accounts
  const accountList = savedAccounts ?? defaults.map((a) => ({
    id: a.name, name: a.name, inputMode: fromWorkbook ? undefined : a.inputMode,
  }))
  const sections = accountList.map((a) => ({ ...a, promotion: null, rows: [], memberIds: [] }))
  for (const row of rows) {
    const place = placement(row)
    if (!place && row.source) continue
    const id = place?.account.name ?? row.accountId ??
      defaults.find((a) => a.name === row.account)?.name ?? defaults[row.account === '矩阵号' ? 1 : 0].name
    const section = sections.find((s) => s.id === id)
    if (!section) continue
    section.memberIds.push(row.id)
    if (
      imported &&
      !place &&
      !row.custom &&
      !row.bundleId &&
      !row.memo &&
      missing(row.rsp) &&
      row.nso.every(missing)
    )
      continue
    if (place?.kind === '主推') section.promotion = row
    else section.rows.push({ row, kind: place?.kind || row.kind })
  }
  const entries = sections.flatMap((s) => s.rows)
  const mapped = entries.filter(({ row }) => row.bundleId).length
  const slots = entries.filter(
    ({ row }) => !row.bundleId && row.source?.role === 'slot',
  ).length
  return {
    sections,
    imported,
    count: entries.length,
    mapped,
    slots,
    pending: entries.length - mapped - slots,
  }
}

export function sumInputs(values) {
  const numbers = values
    .filter((v) => !missing(v))
    .map(Number)
    .filter(Number.isFinite)
  return numbers.length ? numbers.reduce((a, b) => a + b, 0) : null
}

export function cellMark(row, col) {
  return row.source?.edited?.includes(col) ? 'edited' : row.source?.marks[col]
}
export function visibleInput(row, col, value) {
  if (missing(value)) return ''
  const mark = cellMark(row, col)
  return Number(value) === 0 && ['constant', 'arithmetic', 'cached'].includes(mark)
    ? ''
    : value
}
export function cellOrigin(row, col) {
  return (
    {
      constant: '源表输入',
      arithmetic: '源表输入（纯数字算式）',
      reference: '引用留空',
      cached: '源表 NSO 公式缓存',
      edited: '已改',
    }[cellMark(row, col)] || (row.source ? '待填' : '手工填写')
  )
}
export function inputPatch(row, column, patch) {
  if (!row.source) return patch
  return {
    ...patch,
    source: {
      ...row.source,
      edited: [...new Set([...(row.source.edited || []), column])],
    },
  }
}

// Old dirty backups did not record which products changed.
function changedRows(book) {
  return book.dirty
    ? (book.pendingRows ?? book.run?.map((block) => block.rowId) ?? [])
    : []
}

export function invalidateRows(book, ids) {
  if (!book.run || !ids.length) return {}
  return {
    dirty: true,
    pendingRows: [...new Set([...changedRows(book), ...ids])],
  }
}

export function currentUnits(book) {
  const changed = new Set(changedRows(book))
  return new Map(
    (book.run || [])
      .filter((block) => !changed.has(block.rowId))
      .map((block) => [block.rowId, block.units]),
  )
}

export function displayedUnits(raw) {
  return (raw || []).map((amount) =>
    ceilUnits(amount),
  )
}

export function rowFigures(row, raw, bundle) {
  if (isGiftSingle(bundle)) {
    return { giftOnly: true, nso: months.map(() => null), units: giftUnitInputs(row) }
  }
  if (row.inputMode === 'units') {
    const units = row.inputUnits.map((v, i) =>
      visibleInput(row, unitColumns[i], v),
    )
    const validPrice = !priceIssue(row)
    const nso = months.map((_, i) =>
      units[i] === '' || raw?.[i] == null || !validPrice
        ? null
        : Math.round(raw[i] * Number(row.rsp)) || 0,
    )
    return { nso, units, inputMode: 'units' }
  }
  const nso = row.nso.map((v, i) =>
    visibleInput(row, String.fromCharCode(71 + i), v),
  )
  const rawUnits = nso.map((v,i) => v === '' ? null : raw?.[i])
  return { nso, units:displayedUnits(rawUnits), rawUnits }
}

export function monthTotals(figures, index) {
  const contributors = figures.filter((r) => {
    if (r.giftOnly) return false
    const value = Number((r.inputMode === 'units' ? r.units : r.nso)[index])
    return Number.isFinite(value) && value !== 0
  })
  return {
    nso: sumInputs(contributors.map((r) => r.nso[index])),
    units: sumInputs(contributors.map((r) => (r.rawUnits ?? r.units)[index])),
  }
}
