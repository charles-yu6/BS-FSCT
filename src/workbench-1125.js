import { compactActivitySnapshots, refreshedSchedules } from './activity-planning.js'
import { kolCalendarGroups, publishedSessions } from './kol-calendar.js'
import { activeSchedules, monthlyBudgets, periodKey, settleMonth, workingYear } from './monthly-budget.js'
import { validPlanningFields } from './planning-validation.js'
import { validForecastFields } from './forecast-stock.js'
import { months, priceIssue, unitsFromNso } from './model.js'
import { deliveryFromItems, sum } from './delivery-model.js'

export const workspaceKey = 'fcst-workbench-1125-v1'
export const channels = ['Store', 'Makeup', 'KOL']
export const categories = ['FG/FOC', 'FG', 'FOC', 'POSM1', 'FOC/POSM1', 'FG/POSM1', 'FG/FOC/POSM1']
export const emptyMonths = () => months.map(() => null)
export const freshId = () => crypto.randomUUID()
export { formatUnits as formatQty } from './unit-count.js'
const finite = Number.isFinite
const validNumber = (n) => finite(n) && n >= 0
const yuanPerThousand = 1000
const nsoInputUnit = 'kCNY'
export const eligible = (product) => (product?.category || '').split('/')
export function inventoryOrder(products) {
  return [...products].sort((a, b) => Number(b.sfdy > 0) - Number(a.sfdy > 0))
}
function editableRecipe(recipe) {
  if (!Object.hasOwn(recipe, 'referenceLines') && !recipe.lines.some((l) => l.qty == null))
    return recipe
  const { referenceLines, ...rest } = recipe
  const lines = [...recipe.lines, ...(referenceLines || [])]
  return { ...rest, lines: lines.map((l) => l.qty == null ? { ...l, qty: 0 } : l) }
}

function countedLines(recipe) {
  return recipe.lines.filter((line) => line.qty !== 0)
}

export function initialBook(seed = {}) {
  if (seed.defaultWorkspace === 'products-only') {
    return {
      ...initialBook({ products: seed.products }),
      workspaceMode: 'products-only',
    }
  }
  const book = {
    version: 1,
    nsoInputUnit,
    products: seed.products || [],
    recipes: (seed.recipes || []).map(editableRecipe),
    ...(seed.recipeArchive && { recipeArchive: seed.recipeArchive }),
    plans: { Store: seed.store || [], KOL: [] },
    reference: seed.reference || {},
    pending: seed.pending || [],
    savedAt: null,
  }
  return migratePlanInputs(applyRecipeRelease(book, seed))
}

export function applyRecipeRelease(book, seed) {
  const release = seed?.recipeRelease
  if (
    seed?.defaultWorkspace === 'products-only' ||
    book.workspaceMode === 'products-only' ||
    !release ||
    book.recipeArchive?.release === release.id
  ) return book
  const active = seed.recipes.map(editableRecipe)
  const ids = new Set(active.map((r) => r.id))
  if (
    !book.plans.Store.some((r) => Object.hasOwn(release.bindings, r.id)) &&
    !active.some((r) =>
      r.lines.some((l) => book.products.some((p) => p.id === l.sku)),
    )
  )
    return book
  const usable = new Set(
    active
      .filter((r) => !selectionIssues(r, book.products).length)
      .map((r) => r.id),
  )
  const archive = book.recipeArchive
  const run = book.planRun
  return {
    ...book,
    ...(run && { planRun: {
      ...run, dirty: true,
      catalog: {
        products: book.products, recipes: book.recipes, recipeArchive: archive ?? null,
        ...run.catalog,
      },
    } }),
    recipeArchive: {
      release: release.id,
      recipes: [
        ...(archive?.recipes || []),
        ...book.recipes.filter((r) => !ids.has(r.id)),
      ],
      pending: [...(archive?.pending || []), ...book.pending],
    },
    recipes: active,
    pending: seed.pending,
    plans: {
      ...book.plans,
      Store: book.plans.Store.map((r) => {
        const ref = release.bindings[r.id]
        return !r.ref && r.kind === 'bundle' && usable.has(ref)
          ? { ...r, ref, bindingNote: '' }
          : r
      }),
    },
  }
}

export const findRecipe = (book, id) =>
  book.recipes.find((r) => r.id === id) ||
  book.recipeArchive?.recipes.find((r) => r.id === id)

// Source row, activity and monthly shares do not identify a configuration.
function componentKey(recipe, line) {
  const variant = recipe.variants.find((v) => v.id === line.group)
  return JSON.stringify([line.sku, line.role, line.qty, variant?.name ?? null])
}

export function combinationKey(recipe) {
  return JSON.stringify([
    recipe.channel,
    recipe.variants.map((v) => v.name).sort(),
    countedLines(recipe).map((line) => componentKey(recipe, line)).sort(),
  ])
}

export function selectionIssues(recipe, products, { allowBlankMonth = false } = {}) {
  const confirmed = Object.keys({ ...recipe.shares, ...recipe.shareOverrides })
    .filter((m) => !recipe.variants.length || !sharesFor(recipe, m).every((n) => n === null))
  const periods =
    recipe.monthlySharesOnly && confirmed.length
      ? confirmed
      : ['', ...confirmed]
  return [...new Set(periods.flatMap((m) => recipeIssues(recipe, products, m, { allowBlankMonth })))]
}

export const giftPlan = (row) => row.kind === 'single' && ['POSM1', 'FOC'].includes(row.role)
export function planPrice(book, row) {
  if (row.kind === 'source' && row.provenance && row.sourceName) return row.sourceRsp
  if (row.kind === 'bundle') return findRecipe(book, row.ref)?.rsp
  return row.rsp ?? book.products.find((p) => p.id === row.ref)?.rrp
}

function planPriceIssue(rsp) {
  return priceIssue({ rsp }) || (!finite(Number(rsp)) ? 'RSP 无效' : '')
}

// Convert drafts only. A published row's qty remains the result of its original run.
function migratePlanInputs(book) {
  const oldUnit = book.nsoInputUnit === undefined
  let changed = oldUnit
  let needsRun = false
  const plans = {}
  for (const channel of channels) {
    if (!book.plans[channel]) continue
    plans[channel] = book.plans[channel].map((row) => {
      const gift = giftPlan(row)
      // Old NSO cells were labelled yuan. Their numbers may have been entered in
      // either unit. Keep every value (including dormant gift-row sales drafts).
      if (oldUnit && (gift || row.inputMode !== 'units') && Object.keys(row.inputNso || {}).length) {
        row = { ...row, reviewNsoUnit: true }
        if (!gift) needsRun = true
      }
      if (row.inputMode === undefined && row.hasUnitDraft === undefined && (gift || row.inputNso))
        return row
      changed = true
      const { inputMode, hasUnitDraft, ...next } = row
      if (gift) return next
      if (inputMode === 'nso') return { ...next, inputNso: row.inputNso ?? {} }

      // An unassigned framework row may still have its own documented price.
      const rsp = row.kind === 'bundle' && !findRecipe(book, row.ref) ? row.rsp : planPrice(book, row)
      const reason = planPriceIssue(rsp)
      const inputNso = {}
      const qtyMigration = {}
      for (const [month, qty] of Object.entries(row.qty)) {
        needsRun = true
        const amount = qty * rsp / yuanPerThousand
        if (!reason && Number.isFinite(amount)) inputNso[month] = amount
        else qtyMigration[month] = { qty, reason: reason || '金额超出范围' }
      }
      return {
        ...next,
        ...(row.inputNso && Object.keys(row.inputNso).length && { legacyNso: row.inputNso }),
        inputNso,
        ...(Object.keys(qtyMigration).length && { qtyMigration }),
      }
    })
  }
  if (!changed) return book
  const updated = { ...book, nsoInputUnit, plans }
  if (needsRun && book.planRun && !book.planRun.dirty)
    updated.planRun = pendingRun(book)
  return updated
}

export function publishedBook(book) {
  const run = book.planRun
  return run ? { ...book, ...run.catalog, plans: run.plans } : book
}

export function pendingRun(book) {
  return { plans: book.plans, at: null, ...book.planRun, dirty: true }
}

// Keep the last published prices, eligibility and recipe definitions across a pending run.
export function catalogChange(book, key, entries) {
  const next = { ...book, [key]: entries }
  if (!book.planRun && !hasPlanInputs(book)) return next
  const run = pendingRun(book)
  if (!run.catalog)
    run.catalog = { products: book.products, recipes: book.recipes }
  return { ...next, planRun: run }
}

export function catalogDeleteIssue(book, key, id, editingRecipes = []) {
  const published = publishedBook(book)
  const kind = key === 'recipes' ? 'bundle' : 'single'
  for (const channel of channels) {
    const row = [...(book.plans[channel] || []), ...(published.plans[channel] || [])]
      .find(r => r.kind === kind && r.ref === id)
    if (row) return channel + ' 计划「' + (row.name || row.id) + '」正在引用'
  }
  if (key === 'recipes' && (book.kolSessions || []).some(s=>s.allocations.some(a=>a.ref===id) || s.published?.blocks.some(b=>b.ref===id)))
    return 'KOL 达人场次正在引用该机制'
  for (const activity of book.activityPlans || []) {
    if (activity.waves.some(wave => wave.allocations.some(a => a.kind === kind && a.ref === id)))
      return '活动「' + (activity.name || '草稿') + '」正在引用'
  }
  if (key === 'products') {
    const publishedRecipes = channels.flatMap(c => (published.plans[c] || [])
      .filter(r => r.kind === 'bundle').map(r => findRecipe(published, r.ref)))
    const recipes = [...book.recipes, ...(book.recipeArchive?.recipes || []),
      ...publishedRecipes, ...editingRecipes]
    const recipe = recipes.find(r => r && [...r.lines, ...(r.referenceLines || [])].some(l => l.sku === id))
    if (recipe) return '机制「' + (recipe.name || '编辑中') + '」正在引用'
  }
  return ''
}

export function hasPlanInputs(book) {
  return channels.some((c) => book.plans[c]?.some((r) =>
    Object.keys((giftPlan(r) ? r.qty : r.inputNso) || {}).length ||
    (!book.planRun && Object.keys(r.qtyMigration || {}).length),
  ) || book.planRun?.plans[c]?.some((r) => Object.keys(r.qty).length))
}

export function runPlan(book, at) {
  return calculatePlan(book, at, false)
}

export function publishPlan(book, at) {
  return calculatePlan(book, at, true)
}

function calculatePlan(book, at, publishing) {
  const plans = {}
  const drafts = { ...book.plans }
  const warnings = []
  for (const channel of channels) {
    if (!book.plans[channel]) continue
    plans[channel] = book.plans[channel].map((row, index) => {
      const gift = giftPlan(row)
      if (gift && !publishing) return row
      const qty = {}
      const rsp = planPrice(book, row)
      const priceError = planPriceIssue(rsp)
      const skipped = []
      for (const [month, value] of Object.entries((gift ? row.qty : row.inputNso) || {})) {
        const issue = message => Object.assign(
          Error(channel + ' · ' + (row.name || '计划行') + ' · ' + month + '：' + message),
          { channel, rowId: row.id, month },
        )
        if (gift && (!validNumber(value) || !Number.isSafeInteger(value))) throw issue('赠送件数须为非负整件')
        if (!validNumber(value)) throw issue('NSO 须为非负数')
        if (publishing) {
          const [reason] = monthlyRow(book, channel, row, month).reasons
          if (reason) throw issue(reason)
        }
        if (gift) continue
        if (row.kind === 'bundle' ? !findRecipe(book, row.ref) : !book.products.some((p) => p.id === row.ref))
          throw issue('有计划已填数字，请选择' + (row.kind === 'bundle' ? '机制' : '单品'))
        if (priceError) {
          if (publishing) throw issue(priceError)
          skipped.push(month)
          continue
        }
        qty[month] = unitsFromNso(value * yuanPerThousand, rsp)
        if (!Number.isFinite(qty[month])) throw issue('计算结果超出范围')
      }
      if (gift) return row
      if (skipped.length)
        warnings.push(channel + ' · ' + (row.name || '计划行') + ' · ' + skipped.join('/') + ' ' + priceError)
      if (row.reviewNsoUnit && !skipped.length) {
        const { reviewNsoUnit, ...reviewed } = row
        if (drafts[channel] === book.plans[channel]) drafts[channel] = [...book.plans[channel]]
        drafts[channel][index] = reviewed
        row = reviewed
      }
      return { ...row, qty }
    })
  }
  return { ...book, plans: drafts, planRun: { plans, at, dirty: false, ...(publishing && { mobByChannel:book.mobByChannel || {} }), ...(warnings.length && { warnings }) } }
}

export function readBackup(text, onMigration, seed) {
  const b = JSON.parse(text)
  const listed = (xs) =>
    Array.isArray(xs) &&
    xs.every((x) => typeof x?.id === 'string' && x.id) &&
    new Set(xs.map((x) => x.id)).size === xs.length
  const recipes = (rs) =>
    listed(rs) &&
    rs.every(
      (r) =>
        Array.isArray(r.lines) &&
        r.lines.every((l) => l && typeof l.sku === 'string') &&
        listed(r.variants) &&
        typeof r.name === 'string' &&
        r.shares &&
        typeof r.shares === 'object' &&
        (r.shareOverrides === undefined ||
          (r.monthlySharesOnly &&
            r.shareOverrides &&
            typeof r.shareOverrides === 'object' &&
            !Array.isArray(r.shareOverrides) &&
            Object.entries(r.shareOverrides).every(
              ([month, entry]) =>
                months.includes(month) &&
                typeof entry?.savedAt === 'string' &&
                Number.isFinite(Date.parse(entry.savedAt)) &&
                entry.values &&
                Object.keys(entry.values).length === r.variants.length &&
                acceptableMonth(r.variants.map((v) => entry.values[v.id])),
            ))) &&
        (r.referenceLines == null ||
          (Array.isArray(r.referenceLines) &&
            r.referenceLines.every(
              (l) => l && typeof l.sku === 'string' && (l.qty === null || l.qty === 0),
            ))),
    )
  const pending = (ps) =>
    Array.isArray(ps) &&
    ps.every((p) => typeof p?.name === 'string' && typeof p.reason === 'string')
  const archive = a => a == null ||
    (typeof a.release === 'string' && recipes(a.recipes) && pending(a.pending))
  const values = (map) => map && typeof map === 'object' && !Array.isArray(map) &&
    Object.entries(map).every(([m, n]) => months.includes(m) && validNumber(n))
  const componentQuantities = changes => changes && typeof changes === 'object' && !Array.isArray(changes) &&
    Object.entries(changes).every(([period, entries]) => months.includes(period) && entries &&
      typeof entries === 'object' && !Array.isArray(entries) && Object.values(entries).every(validNumber))
  const plans = (rows) => channels.every((ch) => (ch === 'Makeup' && rows?.[ch] === undefined) || listed(rows?.[ch]) &&
    rows[ch].every((r) => ['bundle', 'single'].includes(r.kind) && values(r.qty) &&
      (r.scenario === undefined || ['base', 'extra'].includes(r.scenario)) &&
      (r.inputMode === undefined || ['nso', 'units'].includes(r.inputMode)) &&
      (r.inputNso === undefined || values(r.inputNso)) &&
      (r.componentQty === undefined || componentQuantities(r.componentQty)) &&
      (r.reviewNsoUnit === undefined || r.reviewNsoUnit === true) &&
      (r.giftDraft === undefined || values(r.giftDraft)) &&
      (r.qtyMigration === undefined || (r.qtyMigration && typeof r.qtyMigration === 'object' &&
        Object.entries(r.qtyMigration).every(([m, entry]) =>
          months.includes(m) && validNumber(entry?.qty) && typeof entry.reason === 'string')))))
  const products = (ps) => listed(ps) && ps.every(
    (p) => typeof p.shortName === 'string' && categories.includes(p.category),
  )
  if (
    b?.version !== 1 || !validForecastFields(b) || !validPlanningFields(b) ||
    (b.nsoInputUnit !== undefined && b.nsoInputUnit !== nsoInputUnit) ||
    !b.reference ||
    typeof b.reference !== 'object' ||
    (b.reference.sheet &&
      (!b.reference.targets ||
        !b.reference.nsoRow?.values ||
        !b.reference.promoLabels)) ||
    !pending(b.pending) ||
    !archive(b.recipeArchive) ||
    !products(b.products) || !recipes(b.recipes) || !plans(b.plans) ||
    (b.planRun !== undefined && (
      !b.planRun || typeof b.planRun.dirty !== 'boolean' || !plans(b.planRun.plans) ||
      (b.planRun.warnings !== undefined && (!Array.isArray(b.planRun.warnings) ||
        !b.planRun.warnings.every((w) => typeof w === 'string'))) ||
      !(b.planRun.at === null || (typeof b.planRun.at === 'string' && Number.isFinite(Date.parse(b.planRun.at)))) ||
      (b.planRun.catalog !== undefined && (!products(b.planRun.catalog?.products) || !recipes(b.planRun.catalog?.recipes) ||
        !archive(b.planRun.catalog?.recipeArchive)))
    ))
  )
    throw Error('备份结构无效，工作区未替换')
  const active = b.recipes.map(editableRecipe)
  const normalized = active.every((r, i) => r === b.recipes[i]) ? b : { ...b, recipes: active }
  const released = applyRecipeRelease(normalized, seed)
  const upgraded = migratePlanInputs(released)
  const compacted=compactActivitySnapshots(upgraded)
  if (compacted !== b) onMigration?.(compacted)
  return compacted
}

export function sharesFor(recipe, month) {
  const values =
    recipe.shareOverrides?.[month]?.values ?? recipe.shares?.[month]
  return recipe.variants.map((v) => {
    if (values && Object.hasOwn(values, v.id)) return values[v.id]
    return recipe.monthlySharesOnly ? null : v.share ?? null
  })
}

export const validShares = (values) =>
  values.length > 0 &&
  values.every((v) => finite(v) && v >= 0 && v <= 100) &&
  Math.abs(sum(values) - 100) < 1e-7

export const acceptableMonth = (values) =>
  validShares(values) || (values.length > 0 && values.every((value) => value === null))

function componentPrice(line, product, month) {
  return line.priceByMonth?.[month] ?? line.price ?? product.rrp
}

function pairingIssues(parts) {
  const samples = parts.filter((p) => p.role === 'POSM1').map((p) => p.product)
  const liquids = samples.filter((p) => ['水', '乳'].includes(p.pairType))
  const issues = []
  if (samples.some((p) => !p.pairType))
    issues.push('小样类型待确认，请在商品数据源选择水、乳或其他')
  for (const p of liquids) {
    if (!p.origin || !p.texture)
      issues.push(p.shortName + ' · 产地或规格待确认')
    const opposite = liquids.filter(
      (x) => x.pairType !== p.pairType && x.texture === p.texture,
    )
    if (opposite.some((x) => x.origin && p.origin && x.origin !== p.origin))
      issues.push(p.shortName + ' · 同规格水乳不可国产与进口混配')
    if (
      p.origin === '国产' &&
      p.texture === '滋润' &&
      p.pairType === '水' &&
      !opposite.some((x) => x.origin === '国产')
    )
      issues.push(p.shortName + ' · 缺同规格国产滋润乳')
  }
  return issues
}

export function recipeIssues(r, products, month, { allowBlankMonth = false, negotiatedPrice = false } = {}) {
  const issues = []
  if (!r.name?.trim()) issues.push('缺 Product')
  if (!validNumber(r.rsp)) issues.push('缺父行 RSP')
  if (r.coupon != null && !validNumber(r.coupon)) issues.push('coupon 无效')
  const shares = sharesFor(r, month)
  const blank = shares.every((n) => n === null)
  if (r.variants.length && !validShares(shares) && !(allowBlankMonth && blank))
    issues.push(
      blank
        ? '本月规格比例未经确认'
        : '规格比例合计须为 100%',
    )
  const parts = []
  for (const line of r.lines) {
    const p = products.find((s) => s.id === line.sku)
    if (!p) {
      issues.push('缺商品源组件')
      continue
    }
    if (!eligible(p).includes(line.role))
      issues.push(p.shortName + ' · 用途未核准')
    if (line.group && !r.variants.some((v) => v.id === line.group))
      issues.push('组件规格不存在')
    if (line.qty === 0) continue
    if (!p.gcode || !p.omsCode)
      issues.push(p.shortName + ' · 缺 Gcode 或商家编码')
    if (
      products.some(
        (x) => x.id !== p.id && x.omsCode && x.omsCode === p.omsCode,
      )
    )
      issues.push(p.shortName + ' · 商家编码重复，无法交付')
    if (!validNumber(line.qty) || !validNumber(componentPrice(line, p, month)))
      issues.push(p.shortName + ' · 件数或参考价待确认')
    parts.push({ ...line, product: p })
  }
  for (const group of r.variants.length ? r.variants : [{ id: '' }]) {
    const branch = parts.filter((l) => !l.group || l.group === group.id)
    const fg = branch.filter((l) => l.role === 'FG')
    if (
      !r.source &&
      branch.some(
        (l) =>
          !l.group &&
          branch.some(
            (other) =>
              other !== l && other.sku === l.sku && other.role === l.role,
          ),
      )
    )
      issues.push('公共组件重复，请在同一行填写实际每套件数')
    if (!fg.length) issues.push('缺 FG 卖品')
    else if (
      !negotiatedPrice && Math.abs(
        fg.reduce((a, l) => a + l.qty * componentPrice(l, l.product, month), 0) - r.rsp,
      ) > 1e-7
    )
      issues.push('该规格 FG 金额与父行 RSP 不一致，销售归属待核准')
    // Separate simultaneous pairs within the same sales variant; common components join each variant.
    for (const pair of new Set(branch.map((l) => l.pair || ''))) {
      issues.push(
        ...pairingIssues(branch.filter((l) => (l.pair || '') === pair)),
      )
    }
  }
  return [...new Set(issues)]
}

// Identify an occurrence by material and purpose so unrelated line reordering
// never transfers a saved monthly quantity to another component.
export function keyedRecipeLines(recipe) {
  const occurrences = new Map()
  return recipe.lines.map(line => {
    const material = [recipe.id, line.sku, line.role, line.group || '', line.pair || '']
    const key = JSON.stringify(material)
    const occurrence = occurrences.get(key) || 0
    occurrences.set(key, occurrence + 1)
    return { line, key: JSON.stringify([...material, occurrence]) }
  })
}

function effectiveRecipe(book, row, month) {
  const recipe = findRecipe(book, row.ref)
  const overrides = row.componentQty?.[month]
  if (!recipe || !overrides) return recipe
  return { ...recipe, lines: keyedRecipeLines(recipe).map(({ key, line }) =>
    Object.hasOwn(overrides, key) ? { ...line, qty: overrides[key] } : line) }
}

export function monthlyRow(book, channel, row, month, pricingOptions) {
  const single = row.kind === 'single'
  const p = single && book.products.find((x) => x.id === row.ref)
  const recipe = single
    ? p && {
        name: p.shortName,
        offer: p.shortName,
        rsp: row.rsp ?? p.rrp,
        coupon: row.coupon ?? null,
        ppi: validNumber(row.coupon),
        campaign: '',
        variants: [],
        shares: {},
        lines: [
          {
            sku: p.id,
            role: row.role,
            qty: 1,
            group: '',
            price: row.role === 'FG' ? (row.rsp ?? p.rrp) : p.rrp,
          },
        ],
      }
    : effectiveRecipe(book, row, month)
  const n = row.qty[month] ?? null
  const block = {
    id: row.id,
    ref: row.ref,
    name: row.name,
    channel,
    n,
    lines: [],
    reasons: [],
    month, scenario: row.scenario || 'base',
  }
  if (!recipe)
    return { ...block, reasons: ['待人工选择' + (single ? '单品' : '机制')] }
  const reasons = single
    ? [
        ...(!eligible(p).includes(row.role) ? ['用途未核准'] : []),
        ...(!p.omsCode || !p.gcode ? ['缺商家编码或 Gcode'] : []),
        ...(book.products.some((x) => x.id !== p.id && x.omsCode === p.omsCode)
          ? ['商家编码重复']
          : []),
        ...(!validNumber(recipe.lines[0].price) ? ['参考价待确认'] : []),
      ]
    : recipeIssues(recipe, book.products, month, pricingOptions)
  if (!single && !['通用', channel].includes(recipe.channel))
    reasons.push('机制渠道不符')
  if (reasons.length) return { ...block, reasons }
  const shares = sharesFor(recipe, month)
  // 分月明细按已发布机制的规格顺序分段：先滋润全段、再清爽全段，
  // 段内保持机制拼法原行顺序（共用件随首段原相对顺序列出，不复制、不计两次）。
  const segmentOf = (l) => {
    const i = recipe.variants.findIndex((v) => v.id === l.group)
    return i < 0 ? 0 : i
  }
  const lines = countedLines(recipe)
    .map((l) => {
      const product = book.products.find((x) => x.id === l.sku)
      const groupIndex = recipe.variants.findIndex((v) => v.id === l.group)
      const ratio = groupIndex < 0 ? 1 : shares[groupIndex] / 100
      const price = componentPrice(l, product, month)
      return {
        ...l,
        product,
        price,
        ratio,
        groupName: recipe.variants[groupIndex]?.name ?? '公共',
        value: l.qty * price,
        demand: n === null ? null : l.qty * n * ratio,
        inTotal: l.ttl ?? (!l.group || groupIndex === 0),
      }
    })
    .sort((a, b) => segmentOf(a) - segmentOf(b))
  const gift = single && row.role !== 'FG'
  const ttl = sum(lines.filter((l) => l.inTotal).map((l) => l.value))
  return {
    ...block,
    name: recipe.name,
    ...(recipe.source &&
      recipe.shareOverrides?.[month] && { localRatio: true }),
    offer: recipe.offer || recipe.name,
    campaign: recipe.campaignByMonth?.[month] ?? recipe.campaign,
    coupon: recipe.coupon,
    rsp: gift ? 0 : recipe.rsp,
    lines,
    ttl,
    shares,
    nso: gift || n === null ? null : n * recipe.rsp,
    ppi:
      !gift && ttl && recipe.ppi !== false
        ? (recipe.rsp - (recipe.coupon ?? 0)) / ttl
        : null,
    gift,
    cat: single ? 'SINGLE' : 'Bundle',
  }
}

export function planCalendar(workspace, {baseYear=workingYear(workspace), year=baseYear, includeMonthly=year===baseYear} = {}) {
  const book = publishedBook(workspace)
  const snapshots = refreshedSchedules(workspace,baseYear)
  const budgets = monthlyBudgets(workspace, year, baseYear)
  const blocks = {}, groups = {}, kolGroups = {}, errors = snapshots.flatMap(s=>s.calculationIssues||[])
  const sessions = publishedSessions(workspace)
  for (const month of months) {
    if(workspace.periodTypesByYear?.[year]?.[month]==='act'){
      blocks[month]=[];groups[month]=[];kolGroups[month]=[]
      continue
    }
    const normal = includeMonthly ? channels.flatMap(channel =>
      (book.plans[channel] || []).filter(row => row.qty[month] != null)
        .map(row => monthlyRow(book, channel, row, month))) : []
    const period = periodKey(year,month)
    const kol = kolCalendarGroups(sessions,period,normal,budgets?.[month])
    const campaignKol = new Set(snapshots.filter(s=>s.allocationMode==='campaign-share').flatMap(s=>s.stages.filter(w=>w.period.slice(0,4)===String(year)&&w.channel==='KOL').map(w=>w.scenario)))
    const managed = new Set(kol.filter(g=>g.sessions.length && !g.issue && !campaignKol.has(g.scenario)).map(g=>g.scenario))
    const replaced = item => item.channel==='KOL' && managed.has(item.scenario || 'base')
    const schedules = managed.size ? snapshots.map(s=>({...s,windows:s.windows.filter(w=>w.period!==period || !replaced(w))})) : snapshots
    const result = settleMonth(managed.size ? normal.filter(b=>!replaced(b)) : normal,schedules,period,budgets?.[month],workspace.planRun?.mobByChannel ?? workspace.mobByChannel)
    const sessionsInMonth = kol.filter(g=>managed.has(g.scenario)).flatMap(g=>g.sessions.flatMap(p=>p.blocks))
    blocks[month] = managed.size ? [...result.blocks,...sessionsInMonth].sort((a,b)=>(a.periodStart||period+'-01').localeCompare(b.periodStart||period+'-01')) : result.blocks
    for(const scenario of campaignKol) {
      const entries=sessions.filter(s=>s.date.slice(0,7)===period&&s.scenario===scenario)
      const stages=snapshots.filter(s=>s.allocationMode==='campaign-share').flatMap(s=>s.stages.filter(w=>w.period===period&&w.channel==='KOL'&&w.scenario===scenario))
      for(const stage of stages) {
        const matched=entries.filter(s=>s.date>=stage.start&&s.date<=stage.end)
        const used=matched.reduce((t,s)=>t+s.salesTarget,0)
        if(used>stage.target+1e-8) errors.push(period+' · 达播场次合作目标超过活动波段目标：'+stage.name)
        const ratio=stage.target>0?Math.max(0,(stage.target-used)/stage.target):0
        blocks[month]=blocks[month].map(b=>b.channel==='KOL'&&b.scenario===scenario&&b.waveId===stage.waveId&&b.activityId===stage.activityId&&b.period===period?{...b,n:b.n*ratio,nso:b.nso*ratio,lines:b.lines.map(l=>({...l,demand:l.demand*ratio,...(l.salesRevenue!=null&&{salesRevenue:l.salesRevenue*ratio})}))}:b)
      }
      for(const session of entries) {
        if(!stages.some(w=>session.date>=w.start&&session.date<=w.end)) errors.push(session.date+' · 达播场次尚未归属已发布的活动日期')
        blocks[month].push(...session.blocks)
      }
    }
    groups[month] = result.groups
    kolGroups[month] = kol
    errors.push(...result.errors,...kol.map(g=>g.issue).filter(Boolean))
  }
  return {blocks,groups,kolGroups,errors}
}

export function calendarErrors(workspace, baseYear=workingYear(workspace)) {
  const years = new Set(activeSchedules(workspace).flatMap(s=>s.windows.map(w=>Number(w.period.slice(0,4)))))
  for (const s of publishedSessions(workspace)) years.add(Number(s.date.slice(0,4)))
  return [...years].flatMap(year => planCalendar(workspace, {baseYear,year,
    includeMonthly:year===baseYear && Boolean(workspace.planRun?.at)}).errors)
}

export function projections(workspace, catalogue, options) {
  const book = publishedBook(workspace)
  const { blocks,groups,kolGroups,errors } = planCalendar(workspace,options)
  const items = new Map(), unresolved = new Set()
  for (const [i, month] of months.entries()) {
    for (const b of blocks[month]) {
        const channel = b.channel
        if (b.reasons.length) unresolved.add(b.id)
        for (const l of b.lines) {
          const p = l.product,
            key = JSON.stringify([l.role, p.omsCode])
          if (!items.has(key))
            items.set(key, {
              sku: p.omsCode,
              category: l.role,
              source: p,
              name: p.shortName,
              firstMonth: i,
              prices: new Set(),
              channels: new Map(),
              channelScenarioQuantities: new Map(),
              channelRevenue: new Map(),
              quantities: emptyMonths(),
              revenue: emptyMonths(),
            })
          const item = items.get(key)
          item.prices.add(l.price)
          if (!item.channels.has(channel)) {
            item.channels.set(channel, emptyMonths())
            item.channelRevenue.set(channel, emptyMonths())
          }
          const add = (series, value) => {
            series[i] = (series[i] ?? 0) + value
          }
          add(item.quantities, l.demand)
          add(item.channels.get(channel), l.demand)
          const quantityScope = channel + '/' + (b.scenario || 'base')
          if (!item.channelScenarioQuantities.has(quantityScope)) item.channelScenarioQuantities.set(quantityScope, emptyMonths())
          add(item.channelScenarioQuantities.get(quantityScope), l.demand)
          if (l.role === 'FG') {
            add(item.revenue, l.salesRevenue ?? (l.salesDemand ?? l.demand) * l.price)
            add(item.channelRevenue.get(channel), l.salesRevenue ?? (l.salesDemand ?? l.demand) * l.price)
          }
        }
      }
  }
  const stockPendingBlocks=Object.values(blocks).flat().filter(b=>b.stockPending)
  return {
    blocks, groups, kolGroups, errors,stockPendingBlocks,stockPendingCount:stockPendingBlocks.length,
    delivery: {...deliveryFromItems(
      items,
      book.workspaceMode === 'products-only' ? null : catalogue,
      new Map(),
      new Map(),
      unresolved.size,
    ),stockPendingBlocks},
  }
}
