import { ceilUnits, sumSkuUnits } from './unit-count.js'
import schema from './delivery-sheets.json' with { type: 'json' }
import { months, monthData, missing } from './model.js'

export const sheetNames = Object.keys(schema.sheets)
export const categoryOf = (name) => (name === 'POSM' ? 'POSM1' : name)
export const sheetOf = (category) =>
  category.startsWith('POSM') ? 'POSM' : category
const periodNames = [...months, 'Q1', 'Q2', 'Q3', 'Q4', 'H1', 'H2']
const fullYear = months.map((_, index) => index)
function periodIndexes(label) {
  if (months.includes(label)) return [months.indexOf(label)]
  if (/^[QH][1-4]$/.test(label)) {
    const length = label[0] === 'Q' ? 3 : 6
    return fullYear.slice((+label[1] - 1) * length, +label[1] * length)
  }
  return fullYear
}
export function sum(values) {
  const present = values.filter(Number.isFinite)
  return present.length ? present.reduce((a, b) => a + b, 0) : null
}
const emptyMonths = () => months.map(() => null)
function layout(name) {
  const sheet = schema.sheets[name]
  const bands = []
  let band
  const columns = sheet.columns.map((column, i) => {
    const { label } = column
    const period = label?.replace(/^(26|27)\s+/, '')
    const starts = i >= sheet.keyCount && label && !periodNames.includes(period)
    if (starts) {
      const kind = column.band || 'QTY'
      const channel = /^FY27/.test(label)
        ? 'all'
        : { STORE: 'Store', KOL: 'KOL' }[period]
      const metric = kind === 'QTY' ? 'qty' : kind === "NSO (K')" ? 'nso' : null
      const supported = !!(channel && metric && !label.startsWith('26'))
      band = {
        id: i,
        title: [column.band, label.replace(/\s+/g, ' ')]
          .filter(Boolean)
          .join(' · '),
        channel,
        metric,
        supported,
      }
      bands.push(band)
    }
    return {
      ...column,
      i,
      group: band,
      indexes: label && band ? periodIndexes(period) : null,
    }
  })
  return {
    ...sheet,
    name,
    bands,
    columns,
    skuIndex: columns.findIndex((c) => c.label === '商家编码'),
    categoryIndex: columns.findIndex((c) => c.label === 'Category'),
    descriptionIndex: columns.findIndex(
      (c) => c.label === 'Product description - CN',
    ),
    priceIndex: columns.findIndex((c) => c.label === 'RSP'),
  }
}
export const layouts = Object.fromEntries(
  sheetNames.map((name) => [name, layout(name)]),
)

function newItem(component) {
  return {
    sku: component.sku,
    category: component.category,
    name: component.name,
    firstMonth: months.length,
    prices: new Set(),
    channels: new Map(),
    quantities: emptyMonths(),
    revenue: emptyMonths(),
  }
}
const idFor = (category, sku) => JSON.stringify([category, sku])
function addMonth(values, i, value) {
  if (Number.isFinite(value)) values[i] = (values[i] ?? 0) + value
}

export function deliveryModel(run, edits, catalogue, legacyRows = []) {
  const items = new Map(),
    mechanisms = new Map(),
    distribution = new Map()
  const legacy = new Map(legacyRows.map((row) => [row.id, row]))
  const unbound = (run || []).filter((b) => !b.bundle && b.name)
  for (let i = 0; i < months.length; i++) {
    for (const block of monthData(run, months[i], edits).blocks) {
      const bundle = block.bundle
      const channel = bundle.channel || '待映射'
      if (!distribution.has(channel)) distribution.set(channel, emptyMonths())
      if (!mechanisms.has(bundle.id))
        mechanisms.set(bundle.id, { name: bundle.name, values: emptyMonths() })
      const row = legacy.get(block.rowId)
      const input = row?.inputMode === 'units' ? row.inputUnits : row?.nso
      // Older runs stored an empty Store input as zero. Explicit month overrides still win.
      const observed =
        !!edits[block.key] ||
        (Number.isFinite(block.base) && block.base !== 0) ||
        (block.inputPresent?.[i] ?? (input && !missing(input[i])))
      for (const line of block.lines) {
        const c = line.component
        if (!c.category) continue
        const qty = observed && !missing(line.l) ? line.demand : null
        addMonth(distribution.get(channel), i, qty)
        addMonth(mechanisms.get(bundle.id).values, i, qty)
        if (!c.sku) continue
        const key = idFor(c.category, c.sku)
        if (!items.has(key)) items.set(key, newItem(c))
        const item = items.get(key)
        if (observed && i < item.firstMonth) item.firstMonth = i
        if (!missing(c.price)) item.prices.add(Number(c.price))
        if (!item.channels.has(channel))
          item.channels.set(channel, emptyMonths())
        addMonth(item.channels.get(channel), i, qty)
        if (['Store', 'Makeup', 'KOL'].includes(channel))
          addMonth(item.quantities, i, qty)
      }
    }
  }
  return deliveryFromItems(items, catalogue, mechanisms, distribution, unbound.length)
}

export function deliveryFromItems(items, catalogue, mechanisms, distribution, unbound) {
  const sheets = {}
  for (const name of sheetNames) {
    const spec = layouts[name],
      category = categoryOf(name)
    const master = catalogue?.[name]?.rows || []
    const known = new Set(master.map((r) => r.sku))
    const products = [...items.values()].filter(
      (item) => item.category === category,
    )
    const additions = products.filter((p) => !known.has(p.sku)).sort((a, b) => {
      if (a.firstMonth !== b.firstMonth) return a.firstMonth - b.firstMonth
      if (a.sku === b.sku) return 0
      return a.sku < b.sku ? -1 : 1
    })
    const last = master.at(-1)?.row ?? spec.first - 1
    const rows = [
      ...master,
      ...additions.map((p, i) => ({
        row: last + i + 1,
        appended: true,
        sku: p.sku,
        keys: [],
      })),
    ].map((record) => {
      const item = items.get(idFor(category, record.sku))
      const keys = record.keys.slice()
      keys[spec.skuIndex] ??= record.sku
      keys[spec.categoryIndex] ??= category
      keys[spec.descriptionIndex] ??= item?.name
      if (item && spec.priceIndex >= 0 && item.prices.size === 1) {
        const [price] = item.prices
        if (record.referencePrice == null || record.referencePrice === price)
          keys[spec.priceIndex] ??= price
      }
      if (item?.source) {
        const source = item.source
        spec.columns.slice(0, spec.keyCount).forEach((col, i) => {
          if (col.label === 'Gcode') keys[i] = source.gcode
          if (col.label === '*DmdUnit') keys[i] = source.dmdUnit
        })
        keys[spec.descriptionIndex] = source.fullName || source.shortName
        if (spec.priceIndex >= 0) keys[spec.priceIndex] = item.prices.size === 1 ? [...item.prices][0] : null
      }
      if (!item?.channelRevenue && item && name === 'FG' && Number.isFinite(keys[spec.priceIndex])) {
        item.price = keys[spec.priceIndex]
        item.revenue = item.quantities.map((q) =>
          q == null ? null : q * item.price,
        )
      }
      return {
        row: record.row,
        sku: record.sku,
        keys,
        item,
        appended: record.appended,
      }
    })
    const available = new Set()
    for (const b of spec.bands) {
      if (
        b.supported &&
        products.some((p) => series(p, b)?.some(Number.isFinite))
      )
        available.add(b.id)
    }
    sheets[name] = {
      rows,
      addedCount: additions.length,
      products,
      available,
      sourceTotal: catalogue?.[name]?.sourceTotal ?? null,
      total: sum(products.map((p) => sum(p.quantities))),
      duplicates: rows.length - new Set(rows.map((r) => r.sku)).size,
    }
  }
  return {
    sheets,
    items: [...items.values()],
    mechanisms: [...mechanisms.values()],
    unbound,
    distribution,
  }
}

function channelSeries(map, channel) {
  return map.get(channel)
}

function series(item, band) {
  const qty =
    band.channel === 'all' ? item.quantities : channelSeries(item.channels, band.channel)
  if (band.metric === 'qty') return qty
  if (item.channelRevenue) return band.channel === 'all' ? item.revenue : channelSeries(item.channelRevenue, band.channel)
  if (Number.isFinite(item.price))
    return qty?.map((q) => (q == null ? null : q * item.price))
}

export function sheetValue(column, record) {
  if (!column.group) return record.keys?.[column.i] ?? null
  if (!column.label || !column.group.supported || !record.item) return null
  const values = series(record.item, column.group)
  return values ? sum(column.indexes.map((i) => values[i])) : null
}
export function sheetTotals(spec, sheet) {
  return spec.columns.map((col) =>
    col.group?.supported
      ? sum(sheet.products.map((item) => sheetValue(col, { item })))
      : null,
  )
}

export function sheetDisplayValue(column, record) {
  const value = sheetValue(column, record)
  return column.group?.metric === 'qty' ? ceilUnits(value) : value
}

export function sheetDisplayTotals(spec, sheet) {
  return spec.columns.map(c => c.group?.supported && c.group.metric === 'qty'
    ? sumSkuUnits(sheet.products, p => p.sku, p => sheetValue(c,{ item:p }))
    : c.group?.supported ? sum(sheet.products.map(p=>sheetValue(c,{item:p}))) : null)
}

// Current delivery rows use independent business channels. The original two-channel
// template remains available only as a legacy layout; it does not merge Makeup.
export function currentDeliveryRows(model, sheet) {
  const items = (model.items || []).filter(item => sheet === 'TTL' || sheetOf(item.category) === sheet)
  const groups = new Map()
  for (const item of items) {
    const key = sheet === 'TTL' ? item.sku : sheetOf(item.category) + '/' + item.sku
    if (!groups.has(key)) groups.set(key, { sku:item.sku, name:item.name || item.source?.shortName || '',
      productCode:item.source?.gcode || '', roles:new Set(), quantities:new Map(), revenue:new Map() })
    const group=groups.get(key)
    group.roles.add(item.category)
    const quantities = item.channelScenarioQuantities || new Map([...item.channels].map(([channel,values])=>[channel+'/base',values]))
    for (const [scope,values] of quantities) {
      const key=scope+'/'+(sheetOf(item.category))
      if (!group.quantities.has(key)) group.quantities.set(key,emptyMonths())
      values.forEach((value,index)=>addMonth(group.quantities.get(key),index,value))
    }
    if (item.category === 'FG') for (const channel of ['KOL','Store','Makeup']) {
      const values=item.channelRevenue?.get(channel) || (!item.channelRevenue && Number.isFinite(item.price)
        ? item.channels.get(channel)?.map(value=>value==null?null:value*item.price) : null)
      if (!values) continue
      if (!group.revenue.has(channel)) group.revenue.set(channel,emptyMonths())
      values.forEach((value,index)=>addMonth(group.revenue.get(channel),index,value))
    }
  }

  return [...groups.values()].sort((a,b)=>a.sku.localeCompare(b.sku)).flatMap(group => {
    const rows=[]
    for (const metric of ['qty','nso']) {
      const map=metric==='qty'?new Map():group.revenue
      if (metric === 'qty') for (const [scope,values] of group.quantities) {
        const channel=scope.split('/')[0]
        if (!map.has(channel)) map.set(channel,emptyMonths())
        values.forEach((value,index)=>addMonth(map.get(channel),index,ceilUnits(value)))
      }
      if (!map.size) continue
      for (const channel of ['KOL','Store','Makeup','TTL']) {
        const values=channel==='TTL' ? months.map((_,index)=>sum([...map.values()].map(series=>series[index]))) : map.get(channel)
        if (!values) continue
        const display=metric==='qty'?values.map(ceilUnits):values
        rows.push({ sku:group.sku, name:group.name, productCode:group.productCode, roles:[...group.roles].join('/'),
          channel,metric,values:display,annual:sum(values) })
      }
    }
    return rows
  })
}
