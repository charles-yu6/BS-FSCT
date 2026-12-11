import { ceilUnits, stableUnits } from './unit-count.js'
import { months } from './model.js'

const nonnegative = value => Number.isFinite(value) && value >= 0
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const entriesMatch = (map, check) =>
  record(map) && Object.entries(map).every(([key, value]) => check(key, value))
const stockMap = map => entriesMatch(map, (sku, qty) =>
  sku.trim() && nonnegative(qty) && Number.isSafeInteger(qty))
const periodsMatch = (map, check) =>
  entriesMatch(map, (key, value) => months.includes(key) && check(value))

export function validSnapshotDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(value + 'T00:00:00Z')
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
}

export const mobEligible = row =>
  Boolean(row.ref) && (row.kind === 'bundle' || (row.kind === 'single' && row.role === 'FG'))

export function validForecastFields(book) {
  const mobEntry = entry => record(entry) &&
    (entry.target === undefined || nonnegative(entry.target)) &&
    entriesMatch(entry.shares, (id, share) => id.length && nonnegative(share) && share <= 100) &&
    !mobSummary(entry).over
  const channelMonths = (channel, map) =>
    ['Store', 'Makeup', 'KOL'].includes(channel) && periodsMatch(map, mobEntry)
  const validStockFields = fields =>
    record(fields) &&
    (fields.stockByMonth === undefined || periodsMatch(fields.stockByMonth, stockMap)) &&
    (fields.stockActualByMonth === undefined || periodsMatch(fields.stockActualByMonth, dates =>
      entriesMatch(dates, (date, actuals) => validSnapshotDate(date) && stockMap(actuals)))) &&
    (fields.stockSnapshotByMonth === undefined || periodsMatch(fields.stockSnapshotByMonth, validSnapshotDate))
  return validStockFields(book) &&
    (book.stockByYear === undefined || entriesMatch(book.stockByYear, (year, fields) =>
      /^\d{4}$/.test(year) && validStockFields(fields))) &&
    (book.mobByChannel === undefined || entriesMatch(book.mobByChannel, channelMonths))
}

export function mobSummary(entry) {
  const total = Object.values(entry.shares).reduce((sum, value) => sum + value, 0)
  const over = total > 100 + 1e-8
  const remaining = entry.target == null ? null :
    entry.target * (Math.abs(100 - total) <= 1e-8 ? 0 : (100 - total) / 100)
  return { total, remaining, over }
}

export function mobAmount(target, share) {
  return target == null || share == null ? null : target * (share / 100)
}

// Apply the chosen rows to the same drafts as the annual grid. Removing a
// prior split clears its calculated value only if it is still the active draft.
export function applyMob(book, channel, month, entry) {
  const rows = book.plans[channel] ?? []
  const previous = book.mobByChannel?.[channel]?.[month]
  const shares = entry.shares
  if (!nonnegative(entry.target) || !entriesMatch(shares, (id, share) =>
    nonnegative(share) && share <= 100 && rows.some(row => row.id === id && mobEligible(row))) ||
    mobSummary(entry).over) throw Error('请核对渠道目标和 MOB 占比，合计应在 0% 至 100% 之间。')
  const values = rows.map(row => {
    if (!mobEligible(row)) return row
    const share = Object.hasOwn(shares, row.id) ? shares[row.id] : null
    const oldShare = previous && Object.hasOwn(previous.shares, row.id) ? previous.shares[row.id] : null
    if (share == null && (oldShare == null ||
        row.inputNso?.[month] !== mobAmount(previous.target, oldShare))) return row
    const inputNso = { ...row.inputNso }
    if (share == null) delete inputNso[month]
    else inputNso[month] = mobAmount(entry.target, share)
    const next = { ...row, inputNso }
    if (share != null && row.qtyMigration?.[month]) {
      next.qtyMigration = { ...row.qtyMigration }
      delete next.qtyMigration[month]
      if (!Object.keys(next.qtyMigration).length) delete next.qtyMigration
    }
    return next
  })
  return {
    plans: { ...book.plans, [channel]: values },
    mobByChannel: { ...book.mobByChannel, [channel]: { ...book.mobByChannel?.[channel], [month]: entry } },
  }
}

export const stockDemandColumns = [
  { key: 'kolBase', channel: 'KOL', scenario: 'base', label: '达播 Base 需求' },
  { key: 'kolExtra', channel: 'KOL', scenario: 'extra', label: '达播 Extra 需求' },
  { key: 'storeBase', channel: 'Store', scenario: 'base', label: '护肤直播 Base 需求' },
  { key: 'storeExtra', channel: 'Store', scenario: 'extra', label: '护肤直播 Extra 需求' },
  { key: 'makeupBase', channel: 'Makeup', scenario: 'base', label: '彩妆直播 Base 需求' },
  { key: 'makeupExtra', channel: 'Makeup', scenario: 'extra', label: '彩妆直播 Extra 需求' },
]
export const stockTabs = ['TTL', 'FG', 'FOC', 'POSM']

const pCode = value => String(value ?? '').trim().replace(/^p(?=\d)/, 'P')

export const inboundFields = [
  { key: 'purchaseTwoDays', label: '采购今明入库' },
  { key: 'transferPending', label: '调拨单待入库' },
  { key: 'purchasePending', label: '采购待入库' },
]

export const inboundRules = {
  unverified: '采购今明入库与采购待入库的包含关系待核，三项均为零时合计为零。',
  'purchase-includes-near-term': '采购待入库已包含采购今明入库。待入库按采购待入库加调拨单待入库计算。',
  disjoint: '三个字段分别计数，待入库按三项相加计算。',
}

function readIncoming(raw, date) {
  if (raw == null) return {}
  if (!record(raw)) throw Error(date + ' 的待入库记录格式无效')
  const values = Object.create(null)
  for (const [code, fields] of Object.entries(raw)) {
    const sku = pCode(code)
    if (!sku || Object.hasOwn(values, sku) || !record(fields))
      throw Error(date + ' 存在无效或重复的待入库记录')
    const parts = {}
    for (const { key } of inboundFields) {
      const quantity = fields[key] ?? null
      if (quantity !== null && !Number.isSafeInteger(quantity)) throw Error(date + ' 的待入库件数无效')
      parts[key] = quantity
    }
    values[sku] = parts
  }
  return values
}

export function inboundBalance(available, parts, mode) {
  let pending = null
  let missing = '待补分项'
  if (parts) {
    const { purchaseTwoDays, transferPending, purchasePending } = parts
    if (inboundFields.every(({ key }) => parts[key] === 0)) pending = 0
    else if (mode === 'purchase-includes-near-term') {
      if (purchasePending != null && transferPending != null) pending = purchasePending + transferPending
    } else if (mode === 'disjoint') {
      if (inboundFields.every(({ key }) => parts[key] != null)) pending = purchaseTwoDays + transferPending + purchasePending
    } else if (inboundFields.some(({ key }) => parts[key] != null)) missing = '口径待核'
  }
  return { pending, total: pending != null && available != null ? available + pending : null, missing }
}

export function read617Snapshots(payload) {
  if (payload == null) return []
  if (!Array.isArray(payload.snapshots)) throw Error('617 文件缺少快照列表')
  const seen = new Set()
  const snapshots = payload.snapshots.map(snapshot => {
    const date = snapshot?.date
    if (!validSnapshotDate(date) || seen.has(date)) throw Error('617 快照日期缺失、无效或重复')
    seen.add(date)
    if (!record(snapshot.available)) throw Error(date + ' 缺少按 P 码列出的可用库存')
    const available = Object.create(null)
    for (const [raw, quantity] of Object.entries(snapshot.available)) {
      const sku = pCode(raw)
      if (!sku || Object.hasOwn(available, sku) || !Number.isSafeInteger(quantity))
        throw Error(date + ' 存在无效或重复的库存记录')
      available[sku] = quantity
    }
    const inboundMode = Object.hasOwn(inboundRules, snapshot.inboundMode) ? snapshot.inboundMode : 'unverified'
    return { date, available, inboundMode, incoming: readIncoming(snapshot.incoming, date),
      warehouse: typeof snapshot.warehouse === 'string' ? snapshot.warehouse.trim() : '' }
  })
  return snapshots.sort((a, b) => b.date.localeCompare(a.date))
}

const stockRole = role => role?.startsWith('POSM') ? 'POSM' : role

function demandKey(block) {
  const channel = { Store: 'store', Makeup: 'makeup', KOL: 'kol' }[block.channel]
  const scenario = String(block.scenario ?? '').trim().toLowerCase() || 'base'
  if (!channel || !['base', 'extra'].includes(scenario)) return null
  return channel + (scenario === 'extra' ? 'Extra' : 'Base')
}

const channelSum = (base, extra) => base == null && extra == null ? null : (base ?? 0) + (extra ?? 0)

// Signed shortage against available stock only. Incoming stock is deliberately
// excluded; a negative result is surplus, and missing inputs stay unknown.
export function inventoryGap(remaining, available, date) {
  if (!Number.isFinite(remaining) || !Number.isFinite(available) || !validSnapshotDate(date)) return null
  return ceilUnits(remaining) - available
}

export function procurementRows(blocks, stock, date, { tab = 'TTL', actuals } = {}) {
  const skus = new Map()
  for (const block of blocks) {
    const bucket = demandKey(block)
    for (const line of block.lines) {
      if (line.demand == null || (tab !== 'TTL' && stockRole(line.role) !== tab)) continue
      const sku = pCode(line.product.omsCode)
      if (!sku) continue
      if (!skus.has(sku)) {
        skus.set(sku, { sku, name: line.product.shortName, codes: new Set(), roles: new Set(), rawDemand: new Map(),
          storeBase: null, kolBase: null, storeExtra: null, kolExtra: null, makeupBase: null, makeupExtra: null, demand: 0 })
      }
      const row = skus.get(sku)
      const productCode = String(line.product.gcode ?? '').trim()
      if (productCode) row.codes.add(productCode)
      row.roles.add(line.role)
      const scope = (bucket || 'other') + '/' + stockRole(line.role)
      row.rawDemand.set(scope, (row.rawDemand.get(scope) ?? 0) + line.demand)
    }
  }
  return Array.from(skus.values(), ({ codes, roles, rawDemand, ...row }) => {
    for (const [scope, exact] of rawDemand) {
      const bucket = scope.split('/')[0]
      const units = ceilUnits(exact)
      row.demand += units
      if (bucket !== 'other') row[bucket] = (row[bucket] ?? 0) + units
    }
    const available = stock && Object.hasOwn(stock, row.sku) ? stock[row.sku] : null
    const dated = validSnapshotDate(date)
    const actual = tab === 'TTL' && dated && actuals && Object.hasOwn(actuals, row.sku)
      ? actuals[row.sku] : null
    // The plan, MTD consumption and shared inventory must refer to the same physical SKU.
    const remaining = tab === 'TTL' ? Math.max(0, stableUnits(row.demand) - (actual ?? 0)) : null
    const gap = tab === 'TTL' ? inventoryGap(remaining, available, date) : null
    const purchase = gap == null ? null : Math.max(0, gap)
    return { ...row, gap, productCodes: [...codes], roles: [...roles], stock: available, actual, remaining, purchase,
      Store: channelSum(row.storeBase, row.storeExtra), Makeup: channelSum(row.makeupBase, row.makeupExtra), KOL: channelSum(row.kolBase, row.kolExtra) }
  }).sort((a, b) => a.sku.localeCompare(b.sku))
}
