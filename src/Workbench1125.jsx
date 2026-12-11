import { ceilUnits } from './unit-count.js'
import React, {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { Dialog, IconButton } from './controls'
import {
  Archive, Boxes, CalendarDays, Layers, Menu,
  Moon, PackageCheck, RefreshCw, Sun, Table2,
} from 'lucide-react'
import { WorkbenchRecipes } from './WorkbenchRecipes'
import { SpreadsheetImport } from './SpreadsheetImport'
import { UnifiedProducts, UnifiedRecipes } from './UnifiedCatalog'
import { BudgetAllocation } from './BudgetAllocation'
import { ActivityPlanning, MonthlyActivityRecords } from './ActivityPlanning'
import { channelNames, savedActivityBlocks } from './activity-planning'
import './activity-planning.css'
import { WorkbenchPlan } from './WorkbenchPlan'
import { KolWorkspace } from './KolWorkspace'
import { publishedSessions } from './kol-calendar'
import { BusinessBreakdown } from './BusinessBreakdown'
import { CampaignMonthlySummary } from './CampaignMonthlySummary'
import { ArchiveBrowser, ForecastArchive, useForecastArchive } from './ForecastArchive'
import { validSource } from './WorkbookSource'
import { MobDialog, StockForecast } from './ForecastPlanning'
import { addSourceValueRoles } from './pre-coupon'
import { applyMob } from './forecast-stock'
import { MonthBar, WorkbenchMonthly } from './WorkbenchMonthly'
import { WorkbenchDashboard } from './WorkbenchDashboard'
import { AccountTabs } from './AccountTabs'
import { months } from './model'
import { sheetOf } from './delivery-model'
import { downloadSheets } from './delivery-export'
import { ProductFacts, WorkbenchDemand } from './WorkbenchDemand'
import {
  categories,
  channels,
  calendarErrors,
  catalogChange,
  hasPlanInputs,
  giftPlan,
  pendingRun,
  publishedBook,
  publishPlan,
  catalogDeleteIssue,
  eligible,
  findRecipe,
  freshId,
  initialBook,
  monthlyRow,
  projections,
  readBackup,
  selectionIssues,
  workspaceKey,
} from './workbench-1125'
import {
  Field,
  ProductEditor,
  RecipeEditor,
  SkuSelect,
} from './WorkbenchEditors'
import './workbench-1125.css'
import './catalog-recipe.css'
import './workbench-ledger.css'
import './workbench-editorial.css'

const format = (v) =>
  v == null
    ? '—'
    : Number(v).toLocaleString('en-US', { maximumFractionDigits: 6 })
const navGroups = [
  ['工作流程',['目标计划','活动排期','月度需求','库存备货']],
  ['达人合作',['KOL 工作台']],
  ['基础资料',['商品库','机制库']],
  ['版本记录',['历史版本']],
]
const navIcon = { 'KOL 工作台':CalendarDays, 目标计划:Table2, 活动排期:CalendarDays, 月度需求:Layers, 库存备货:PackageCheck,
  商品库:Boxes, 机制库:Layers, 历史版本:Archive }
const pageFor = {'预测总表':'目标计划','经营拆解':'目标计划','活动目标计划':'活动排期','分月明细':'月度需求',
  '交付':'月度需求','SKU 备货':'库存备货','看板':'库存备货','商品数据源':'商品库','机制拼法':'机制库','历史预估':'历史版本','原表数据':'历史版本'}
const pageEntry = {'目标计划':'经营拆解','活动排期':'活动目标计划','月度需求':'分月明细',
  '库存备货':'SKU 备货','商品库':'商品数据源','机制库':'机制拼法','历史版本':'历史预估'}
const detailTabs = {
  月度需求:[['分月明细','需求明细'],['交付','交付表']],库存备货:[['SKU 备货','SKU 备货'],['看板','经营概览']]}
const importScopes = {'KOL 工作台':'kol',目标计划:'targets',活动排期:'activities',商品库:'products',机制库:'recipes'}

const EmptyState = ({ title, hint, action, onAction }) => (
  <div className="wb-empty">
    <p className="wb-empty-title">{title}</p>
    {hint && <p className="wb-empty-hint">{hint}</p>}
    {action && (
      <button type="button" className="primary" onClick={onAction}>
        {action}
      </button>
    )}
  </div>
)
const deliveryTabs = ['FG', 'FOC', 'POSM']
async function refreshLocal617() {
  const response = await fetch('/__local/oms-617/refresh', {
    method: 'POST', credentials: 'same-origin', cache: 'no-store',
  })
  const result = await response.json().catch(() => null)
  if (!response.ok || result?.ok !== true)
    throw Error(typeof result?.error === 'string' && result.error || '617 本机刷新失败（HTTP ' + response.status + '）')
  return result
}
export async function open1125(localFile) {
  const preview = new URLSearchParams(location.search).get('case') === 'cpb-nov'
  const storageKey = preview ? workspaceKey + '-case-cpb-nov' : workspaceKey
  const theme = localStorage.getItem(workspaceKey + '-theme')
  if (theme === 'light' || theme === 'dark')
    document.documentElement.dataset.theme = theme
  else if (preview && !localStorage.getItem('fcst-theme'))
    document.documentElement.dataset.theme = 'light'
  const [seed, catalogue, manifest] = await Promise.all([
    preview ? null : localFile('workbench-1125.local.json'),
    preview ? null : localFile('delivery.local.json'),
    preview ? localFile('forecast-preview.local.json') : null,
  ])
  if (preview && !validSource(manifest?.source))
    throw Error('十一月样例清单缺失或格式有误，请核对本机预览文件。')
  let raw = localStorage.getItem(storageKey)
  let migrationError = ''
  const book = raw !== null
    ? readBackup(
        raw,
        (upgraded) => {
          try {
            if (localStorage.getItem(storageKey) !== raw)
              throw Error('其他页签已更改本地版本，请刷新后重试')
            const json = JSON.stringify(upgraded)
            localStorage.setItem(storageKey, json)
            raw = json
          } catch (e) {
            migrationError = '工作区迁移未写入 · ' + e.name + ' · ' + e.message
          }
        },
      )
    : preview
      ? readBackup(JSON.stringify(manifest.backup))
      : initialBook({ defaultWorkspace: 'products-only', products: seed?.products })
  return (
    <Workbench
      initial={preview && raw !== null ? {
        ...book,
        recipes: addSourceValueRoles(book.recipes, manifest.backup?.recipes),
        previewCase: manifest.backup?.previewCase,
        ...(manifest.backup?.budgetReference && { budgetReference: manifest.backup.budgetReference }),
        ...(manifest.backup?.planningReference && { planningReference: manifest.backup.planningReference }),
        ...(manifest.backup?.offerHistory && { offerHistory: manifest.backup.offerHistory }),
      } : book}
      storageKey={storageKey}
      source={manifest?.source}
      initialMonth={months.includes(new URLSearchParams(location.search).get('month')) ? new URLSearchParams(location.search).get('month') : months.includes(manifest?.initialMonth) ? manifest.initialMonth : 'Jan'}
      localFile={localFile}
      migrationError={migrationError}
      catalogue={catalogue}
      raw={raw}
    />
  )
}

function Assignment({ book, channel, initial, save, close, error }) {
  const [r, set] = useState(
    initial || {
      id: freshId(),
      kind: 'single',
      ref: '',
      role: '',
      name: '',
      qty: {},
      inputNso: {},
    },
  )
  const p = book.products.find((x) => x.id === r.ref)
  const recipe = findRecipe(book, r.ref)
  const available = book.recipes.filter(
    (x) =>
      ['通用', channel].includes(x.channel) &&
      !selectionIssues(x, book.products).length,
  )
  return (
    <Dialog
      title={(initial ? '计划行选品' : '添加计划') + ' · ' + channel}
      onClose={close}
    >
      <div className="wb-editor">
        {initial?.row && (
          <p>
            框架第 {initial.row} 行 · {initial.name} · 原 RSP{' '}
            {format(initial.rsp)} · {initial.bindingNote}
          </p>
        )}
        <label>
          计划类型{' '}
          <select
            data-dialog-start={!initial?.row || undefined}
            aria-label="计划类型"
            value={r.kind}
            disabled={!!initial?.row}
            onChange={(e) =>
              set({ ...r, kind: e.target.value, ref: '', role: '' })
            }
          >
            <option value="single">单品</option>
            <option value="bundle">套组</option>
          </select>
        </label>
        <label>预算场景 <select aria-label="计划行预算场景" value={r.scenario || 'base'}
          onChange={e => set({ ...r, scenario: e.target.value })}>
          <option value="base">Base</option><option value="extra">Extra</option></select></label>
        {r.kind === 'single' ? (
          <>
            <SkuSelect
              products={book.products}
              value={r.ref}
              select={(ref) => set({ ...r, ref, role: '' })}
            />
            <label>
              本行用途{' '}
              <select
                aria-label="本行用途"
                value={r.role}
                onChange={(e) => set({ ...r, role: e.target.value })}
              >
                <option value="">请选择</option>
                {eligible(p)
                  .filter(Boolean)
                  .map((c) => (
                    <option key={c}>{c}</option>
                  ))}
              </select>
            </label>
            {r.role === 'FG' && (
              <Field
                label="单品 coupon（未知留空）"
                type="number"
                min={0}
                value={r.coupon}
                change={(coupon) => set({ ...r, coupon })}
              />
            )}
          </>
        ) : (
          <label>
            可用机制{' '}
            <select
              data-dialog-start={initial?.row ? true : undefined}
              aria-label="可用机制"
              value={r.ref}
              onChange={(e) => set({ ...r, ref: e.target.value })}
            >
              <option value="">选择机制</option>
              {r.ref &&
                book.recipeArchive?.recipes.some((x) => x.id === r.ref) && (
                  <optgroup label="已归档">
                    <option value={r.ref} label={recipe.name} disabled>
                      {recipe.name}
                    </option>
                  </optgroup>
                )}
              {available.map((x) => (
                <option key={x.id} value={x.id} label={x.name}>
                  {x.name}
                </option>
              ))}
            </select>
          </label>
        )}
        {r.ref && (
          <p>
            {giftPlan(r) ? (
              '仅赠单品按月填写赠送件数。'
            ) : (
              <>
                运行时按{r.kind === 'single' ? '单品' : '机制'} RSP{' '}
                {format(
                  r.kind === 'single' ? (initial?.rsp ?? p?.rrp) : recipe?.rsp,
                )}{' '}
                将月度 NSO 换算为{r.kind === 'single' ? '销售件数' : '销售套数'}
                。
              </>
            )}
          </p>
        )}
        {error && <p role="alert">{error}</p>}
        <button
          className="primary"
          disabled={
            r.kind === 'single'
              ? !p || !eligible(p).includes(r.role)
              : !!r.ref && !available.some((x) => x.id === r.ref)
          }
          onClick={() =>
            save({
              ...r,
              name: initial?.row
                ? initial.name
                : p?.shortName || recipe?.name || '待选机制',
              ...(!giftPlan(r) && { inputNso: r.inputNso ?? {} }),
              ...(initial &&
                giftPlan(initial) &&
                !giftPlan(r) && { giftDraft: initial.qty, qty: {} }),
              ...(initial &&
                !giftPlan(initial) &&
                giftPlan(r) && { qty: r.giftDraft ?? {} }),
            })
          }
        >
          应用到计划
        </button>
      </div>
    </Dialog>
  )
}

function Reference({ reference, rows }) {
  if (!reference.sheet) return null
  return (
    <div className="wb-editor">
      <div className="wb-scroll">
        <table>
          <thead>
            <tr>
              <th>来源</th>
              {months.map((m) => (
                <th key={m}>{m}</th>
              ))}
              <th>FY</th>
            </tr>
          </thead>
          <tbody>
            {Object.entries({
              ...reference.targets,
              '第 7 行 NSO': reference.nsoRow.values,
              推广主题: reference.promoLabels,
              ...Object.fromEntries(
                rows
                  .filter((r) => r.row)
                  .map((r) => [r.row + ' · ' + r.name, r.sourceNSO]),
              ),
            }).map(([k, vs]) => (
              <tr key={k}>
                <th>{k}</th>
                {[...months, 'FY'].map((m) => (
                  <td key={m}>{vs?.[m] ?? '—'}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p>第 7 行按物理列展示；目标、推广标签和源 NSO 仅供核对。</p>
    </div>
  )
}

function Workbench({ initial, catalogue, raw, migrationError, storageKey, source, initialMonth, localFile }) {
  const [book, setBook] = useState(initial),
    previous = useRef(raw)
  const [tab, go] = useState(() => new URLSearchParams(location.search).get('view') === 'kol' ? 'KOL 工作台' : new URLSearchParams(location.search).get('view') === 'activities' ? '活动目标计划' : '经营拆解'),
    [channel, account] = useState('Store'),
    [month, setMonth] = useState(initialMonth),
    [sheet, chooseSheet] = useState('FG'),
    [navOpen, setNavOpen] = useState(false)
  const [modal, show] = useState(null),
    [filter, search] = useState(''),
    [target, setTarget] = useState(null)
  const sourceCache = useRef(new Map())
  const archive = useForecastArchive(source, localFile)
  const [archiveLocation, setArchiveLocation] = useState({})
  const [historyChoice, setHistoryChoice] = useState({})
  function openSource(target) {
    const workbook = archive.books.find(item => item.id === target.workbookId)
    if (!workbook) return
    setArchiveLocation({ month: workbook.month || '', category: workbook.category || '',
      returnTab:tab, ...target })
    changeTab('原表数据')
  }
  const [copied, setCopied] = useState('')
  const [message, notice] = useState(''),
    [error, fail] = useState(migrationError),
    [conflict, lock] = useState(false)
  const [recipeId, selectRecipe] = useState('')
  const [recipeDrafts, setRecipeDrafts] = useState({})
  const [productDrafts, setProductDrafts] = useState(new Map())
  function productDraft(key, value) {
    setProductDrafts((current) => {
      const next = new Map(current)
      if (value) next.set(key, value)
      else next.delete(key)
      return next
    })
  }
  const hasDrafts =
    productDrafts.size > 0 || Object.keys(recipeDrafts).length > 0
  const hasRecipeDrafts = Object.keys(recipeDrafts).length > 0
  useEffect(() => {
    if (!hasDrafts) return
    function warn(event) {
      event.preventDefault()
      event.returnValue = true
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [hasDrafts])
  function setRecipeDraft(id, draft) {
    setRecipeDrafts((current) => {
      const next = { ...current }
      if (draft) next[id] = draft
      else delete next[id]
      return next
    })
  }
  const [focusRow, focus] = useState(null),
    [quota, setQuota] = useState(null)
  const [dark, night] = useState(
    document.documentElement.dataset.theme === 'dark',
  )
  const file = useRef(null)
  const productOpener = useRef(null)
  function rememberProductOpener(element) {
    const grid = element.closest('.product-source')
    productOpener.current = {
      element,
      grid,
      x: grid?.scrollLeft,
      y: grid?.scrollTop,
      left: window.scrollX,
      top: window.scrollY,
    }
  }
  function openProduct(entry, button) {
    rememberProductOpener(button || document.activeElement)
    show({ type: 'product', entry })
  }
  function prefillProduct(candidate, button) {
    rememberProductOpener(button)
    const { fullName, shortName, gcode, omsCode, category } = candidate
    const prefill = { fullName, shortName, gcode, omsCode, catalogOriginSku:omsCode, category: categories.includes(category) ? category : '' }
    const draftKey = 'archive:' + JSON.stringify([candidate.workbookId, candidate.sheetId, candidate.address, omsCode])
    show({ type: 'product', prefill, draftKey })
  }
  const productDraftKey = modal?.draftKey ?? modal?.entry?.id ?? null
  function closeProduct() {
    show(null)
  }
  useLayoutEffect(() => {
    if (modal || !productOpener.current) return
    const { element, grid, x, y, left, top } = productOpener.current
    productOpener.current = null
    const target = element.isConnected
      ? element
      : document.querySelector('input[aria-label="搜索商品"]')
    target?.focus({ preventScroll: true })
    grid?.scrollTo(x, y)
    window.scrollTo({ left, top, behavior: 'instant' })
  }, [modal])
  const [runIssue, setRunIssue] = useState('')
  const [runError, setRunError] = useState(null)
  const [dataStamp, setDataStamp] = useState(0)
  const undoLog = useRef({ Store: [], Makeup: [], KOL: [] })
  const { plans, products, recipes, recipeArchive, workspaceMode } =
    publishedBook(book)
  const published = useMemo(
    () => ({ plans, products, recipes, recipeArchive, workspaceMode }),
    [plans, products, recipes, recipeArchive, workspaceMode],
  )
  const rows = book.plans[channel] || []
  const baseYear = Number(book.budgetReference?.year || Number.parseInt(source?.month, 10)) || new Date().getFullYear()
  const [resultYear, setResultYear] = useState(baseYear)
  const activityBlocks = useMemo(() => savedActivityBlocks(book), [book])
  const kolPublished = useMemo(()=>publishedSessions(book),[book.kolSessions])
  const yearsInDrafts = (book.activityPlans || []).flatMap(a => a.waves.flatMap(w => {
    const start = Number(w.start.slice(0,4)), end = Number(w.end.slice(0,4))
    return start > 0 && end >= start ? Array.from({ length:end-start+1 }, (_,i)=>start+i) : []
  }))
  const resultYears = [...new Set([baseYear, ...Object.keys(book.budgetByYear || {}).map(Number), ...yearsInDrafts, ...kolPublished.map(s=>Number(s.date.slice(0,4))), ...activityBlocks.map(b => Number(b.period.slice(0, 4)))])].sort()
  const inResults = ['分月明细','SKU 备货','交付','看板'].includes(tab)
  const activeYear = inResults && resultYears.includes(resultYear) ? resultYear : baseYear
  const projected = useMemo(() => projections(book,catalogue,{baseYear, year:activeYear,
    includeMonthly:activeYear === baseYear && Boolean(book.planRun?.at)}),
    [book, catalogue, baseYear, activeYear])
  const [budgetYear, setBudgetYear] = useState(baseYear)
  const legacyActivities = (book.activityPlans || []).filter(a=>a.published && !['monthly-budget','campaign-share'].includes(a.published.mode))
  const stockFields = ['stockByMonth','stockSnapshotByMonth','stockActualByMonth']
  const stockBook = activeYear === baseYear ? book : { ...book,
    ...Object.fromEntries(stockFields.map(k => [k, book.stockByYear?.[activeYear]?.[k]])) }
  function saveStock(next) {
    if (activeYear === baseYear) return save(next, false)
    return save({ ...book, stockByYear: { ...book.stockByYear,
      [activeYear]: Object.fromEntries(stockFields.filter(k => next[k] !== undefined).map(k => [k,next[k]])) } }, false)
  }
  function openActivityMonth(block) {
    setResultYear(block ? Number(block.period.slice(0, 4)) : baseYear)
    if (block) setMonth(block.month)
    changeTab('分月明细')
  }
  function useBudget(next, selected, amount) {
    const current = next.mobByChannel?.[selected]?.[month]
    const validRows = new Set((next.plans[selected] || []).map(row => row.id))
    const shares = Object.fromEntries(Object.entries(current?.shares || {}).filter(([id]) => validRows.has(id)))
    try {
      const mix = applyMob(next, selected, month, { target: amount, shares })
      if (!save({ ...next, ...mix, planRun: pendingRun(next) }, false)) return
      account(selected)
      changeTab('经营拆解')
    } catch (error) { fail(error.message) }
  }
  function save(next, keepUnsavedInBook = true) {
    if (next.budgetByMonth !== book.budgetByMonth || next.budgetByYear !== book.budgetByYear || next.planRun?.at !== book.planRun?.at) {
      const issues = calendarErrors(next,baseYear)
      if (issues.length) { fail(issues.join('；')); return false }
    }
    // Inline cells keep the uncommitted value in their own editor until the write succeeds.
    if (keepUnsavedInBook) setBook(next)
    if (conflict) return false
    try {
      if (localStorage.getItem(storageKey) !== previous.current) {
        lock(true)
        throw Error('其他页签已更改本地版本。请下载当前备份，再刷新核对')
      }
      const saved = { ...next, savedAt: new Date().toISOString() }
      const json = JSON.stringify(saved)
      localStorage.setItem(storageKey, json)
      previous.current = json
      setBook(saved)
      fail('')
      notice('已保存')
      return true
    } catch (e) {
      fail('未写入 · ' + e.name + ' · ' + e.message)
      return false
    }
  }
  // 机制草稿（含未保存的比例编辑）参与删除保护，避免误删被引用数据。
  const effectiveDrafts = useMemo(
    () =>
      Object.values(recipeDrafts).map(({ recipe: r, edits }) => {
        const next = { ...r }
        for (const [period, ratios] of Object.entries(edits || {})) {
          if (r.monthlySharesOnly)
            next.shareOverrides = {
              ...next.shareOverrides,
              [period]: { values: ratios, savedAt: new Date().toISOString() },
            }
          else next.shares = { ...next.shares, [period]: ratios }
        }
        return next
      }),
    [recipeDrafts],
  )
  function upsert(key, entry) {
    const list = book[key]
    const entries = list.some((x) => x.id === entry.id)
      ? list.map((x) => (x.id === entry.id ? entry : x))
      : [...list, entry]
    const ok = save(catalogChange(book, key, entries), false)
    if (ok) setRunIssue('')
    return ok
  }
  function applyRows(list) {
    setRunIssue('')
    return save(
      {
        ...book,
        plans: { ...book.plans, [channel]: list },
        planRun: pendingRun(book),
      },
      false,
    )
  }
  function removeRecipe(recipe, confirmed) {
    const reason = catalogDeleteIssue(
      book,
      'recipes',
      recipe.id,
      effectiveDrafts,
    )
    if (reason || !confirmed) return reason
    const entries = book.recipes.filter((x) => x.id !== recipe.id)
    if (!save(catalogChange(book, 'recipes', entries), false)) return false
    setRecipeDraft(recipe.id, null)
    selectRecipe('')
    notice('已删除机制')
    return true
  }
  function removeProduct(product) {
    show({
      type: 'deleteProduct',
      title: '删除商品',
      message:
        '删除「' +
        (product.shortName || product.fullName || product.id) +
        '」？删除会立即写入本机工作区。',
      back: { type: 'product', entry: product },
      onConfirm: () => {
        const entries = book.products.filter((x) => x.id !== product.id)
        if (save(catalogChange(book, 'products', entries), false)) {
          productDraft(product.id, null)
          notice('已删除商品')
          show(null)
        } else show({ type: 'product', entry: product })
      },
    })
  }
  function plan(entry, inline = true) {
    const list = rows.some((x) => x.id === entry.id)
      ? rows.map((x) => (x.id === entry.id ? entry : x))
      : [...rows, entry]
    setRunIssue('')
    return save(
      {
        ...book,
        plans: { ...book.plans, [channel]: list },
        planRun: pendingRun(book),
      },
      inline,
    )
  }
  function run() {
    setRunIssue('')
    setRunError(null)
    try {
      const next = publishPlan(book, new Date().toISOString())
      if (save(next, false)) {
        undoLog.current = { Store: [], Makeup: [], KOL: [] }
        notice('已运行并发布 · SKU 备货、交付、看板与分月明细已更新')
      }
    } catch (e) {
      setRunIssue(e.message)
      if (e.channel && channels.includes(e.channel)) {
        if (e.channel !== channel) account(e.channel)
        setRunError({
          channel: e.channel,
          rowId: e.rowId,
          month: e.month,
          message: e.message,
          stamp: Date.now(),
        })
      }
    }
  }
  // 分月明细 / 交付 / 看板的就近刷新：只读取最近成功发布的快照，
  // 不发布、不整页重载；保留当前月份 / 类别 / 筛选和本地未运行的修改。
  function refreshResults() {
    const raw = localStorage.getItem(storageKey)
    let stored = null
    try {
      stored = raw ? JSON.parse(raw) : null
    } catch {
      stored = null
    }
    const incoming = stored?.planRun
    if (incoming?.at && (!book.planRun?.at || incoming.at > book.planRun.at)) {
      // 本页签自上次运行以来没有改动（planRun.dirty 为假）时，整体快进到最新存储版本
      // 并同步写基线，避免下次保存被跨页签冲突保护误判；有未运行修改时只更新展示快照，
      // 写基线保持不动，后续保存仍走既有冲突保护。
      if (!book.planRun?.dirty && !error) {
        previous.current = raw
        setBook(stored)
      } else {
        setBook((current) => ({
          ...current,
          planRun: {
            ...incoming,
            dirty: true,
            catalog: incoming.catalog ?? {
              products: stored.products,
              recipes: stored.recipes,
              recipeArchive: stored.recipeArchive,
            },
          },
        }))
      }
      notice('已刷新 · 显示最新发布结果')
    } else {
      notice('已刷新')
    }
  }
  function scrollToActivity() {
    const section=document.getElementById('activity-planning')
    if(section) section.scrollIntoView({behavior:'smooth',block:'start'})
    else {
      changeTab('经营拆解')
      requestAnimationFrame(()=>document.getElementById('activity-planning')?.scrollIntoView({behavior:'smooth',block:'start'}))
    }
  }
  function changeTab(t) {
    window.scrollTo({top:0,left:0,behavior:'instant'})
    go(pageEntry[t] || t)
    setTarget(null)
    notice('')
    focus(null)
    search('')
  }
  function jump(r) {
    setResultYear(baseYear)
    focus(r.id)
    go('分月明细')
  }
  function backup() {
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(book)], { type: 'application/json' }),
    )
    const a = document.createElement('a')
    a.href = url
    a.download = 'FCST-1125-backup.json'
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 30000)
  }
  async function status() {
    setCopied('')
    show({ type: 'backup' })
    try {
      setQuota((await navigator.storage?.estimate())?.quota ?? null)
    } catch {
      setQuota(null)
    }
  }
  const diagnostics = {
    本机来源: location.origin,
    存储键: storageKey,
    最近写入结果: error || (book.savedAt ? '成功' : '尚未写入'),
    '当前数据字节（UTF-16）': JSON.stringify(book).length * 2,
    浏览器估算配额: quota ?? '不可用',
    最近成功写入: book.savedAt || '尚无',
  }
  const recipeLink = (ref) =>
    show({ type: 'recipe', entry: findRecipe(published, ref) })
  const results = projected.blocks[month]
  const visibleBlocks = focusRow
    ? results.some(b=>b.channel===channel && (b.sourceRowId || b.id)===focusRow) ||
        projected.groups[month].some(g=>g.channel===channel) || (channel==='KOL' && projected.kolGroups[month].some(g=>g.sessions.length))
      ? results.filter(b=>b.channel===channel && (b.sourceRowId || b.id)===focusRow)
      : (published.plans[channel] || []).filter(r=>r.id===focusRow).map(r=>monthlyRow(published,channel,r,month))
    : results
  const isStock = tab === 'SKU 备货'
  const isSheet = tab === '交付'
  const isPlan = tab === '预测总表',
    isMonth = tab === '分月明细'
  const ran = Boolean(book.planRun?.at) || activityBlocks.length > 0 || kolPublished.length > 0
  const goPlan = () => changeTab('经营拆解')
  const runnable = hasPlanInputs(book)
  const cleanRun = book.planRun?.at && !book.planRun.dirty
  const lastRun =
    book.planRun?.at &&
    new Date(book.planRun.at).toLocaleString('zh-CN', { hour12: false })
  const warnings = book.planRun?.warnings ?? []
  const reviewNsoRows = channels.flatMap((c) =>
    (book.plans[c] || [])
      .filter((r) => !giftPlan(r) && r.reviewNsoUnit)
      .map((r) => c + ' · ' + (r.name || '计划行')),
  )
  const reviewNsoChannels = channels.filter((c) =>
    (book.plans[c] || []).some((r) => !giftPlan(r) && r.reviewNsoUnit),
  )
  const runState = cleanRun
    ? '已运行 · ' + lastRun + (warnings.length ? ' · 部分月份未计算' : '')
    : !runnable
      ? '待运行 · 请先填写月度 NSO（千元）'
      : book.planRun?.dirty
        ? '总表已修改，待重新运行'
        : '待运行'
  const title = pageFor[tab] || tab
  const sections = navGroups
  const section = sections.find(([, items]) => items.includes(title))?.[0]
  const accountTabs = (
    <AccountTabs
      active={channel}
      sections={channels.map((id) => ({ id, name: channelNames[id] || id, rows: book.plans[id] || [] }))}
      select={(c) => {
        account(c)
        focus(null)
      }}
    />
  )
  async function download() {
    try {
      notice('已导出 ' + (await downloadSheets(projected.delivery)))
    } catch (e) {
      fail('导出失败 · ' + e.message)
    }
  }
  function toggleTheme() {
    const next = dark ? 'light' : 'dark'
    document.documentElement.dataset.theme = next
    night(!dark)
    try {
      localStorage.setItem(workspaceKey + '-theme', next)
    } catch (e) {
      notice('主题未保存 · ' + e.name)
    }
  }
  const sideNav = (close) => (
    <>
      <div className="side-brand">
        <strong>FCST</strong>
      </div>
      {sections.map(([group, items]) => (
        <nav className="side-group" aria-label={group} key={group}>
          <p className="side-label">{group}</p>
          {items.map((name) => {
            const NavIcon = navIcon[name]
            return (
              <button
                key={name}
                type="button"
                aria-current={title === name ? 'page' : undefined}
                onClick={() => {
                  changeTab(name)
                  close?.()
                }}
              >
                <NavIcon size={16} strokeWidth={1.5} aria-hidden="true" />
                {name}
              </button>
            )
          })}
        </nav>
      ))}
      <div className="side-foot">
        <div className="side-tools">
          <button
            type="button"
            className="side-backup"
            aria-label="备份与状态"
            onClick={() => {
              status()
              close?.()
            }}
          >
            备份
          </button>
          <IconButton
            label={dark ? '切换亮色' : '切换暗色'}
            onClick={toggleTheme}
          >
            {dark ? (
              <Sun size={17} aria-hidden="true" />
            ) : (
              <Moon size={17} aria-hidden="true" />
            )}
          </IconButton>
        </div>
      </div>
    </>
  )
  return (
    <div className="workspace wb1125">
      <aside className="wb-side">{sideNav()}</aside>
      <header className="wb-mobilebar">
        <IconButton label="打开导航" onClick={() => setNavOpen(true)}>
          <Menu size={19} aria-hidden="true" />
        </IconButton>
        <span className="mobile-brand">FCST</span>
        <span className="mobile-spacer" />
        <IconButton label="备份与状态" onClick={status}>
          <Archive size={17} aria-hidden="true" />
        </IconButton>
        <IconButton
          label={dark ? '切换亮色' : '切换暗色'}
          onClick={toggleTheme}
        >
          {dark ? (
            <Sun size={17} aria-hidden="true" />
          ) : (
            <Moon size={17} aria-hidden="true" />
          )}
        </IconButton>
      </header>
      {navOpen && (
        <Dialog title="页面导航" onClose={() => setNavOpen(false)}>
          <div className="ledger-nav-panel">
            {sideNav(() => setNavOpen(false))}
          </div>
        </Dialog>
      )}
      <main>
        {
          <div
            className={
              'mast ' + (isPlan ? 'sheet-mast' : isSheet ? 'delivery-mast' : '')
            }
          >
            <div className="mast-left">
              <span className="mast-section">{section}</span>
              <h1>{title}</h1>
            </div>
            <div className="run-area">
          {importScopes[title] && <SpreadsheetImport book={book} scope={importScopes[title]} year={baseYear} month={month}
            save={next=>save(next,false)} />}
              <span
                className="status"
                role="status"
                title={isPlan ? runState : undefined}
              >
                {error
                  ? ''
                  : isPlan
                    ? runIssue
                      ? '运行失败'
                      : cleanRun
                        ? '已运行'
                        : book.planRun?.at
                          ? '草稿待运行'
                          : '未运行'
                    : tab === '机制拼法'
                      ? hasRecipeDrafts
                        ? '机制草稿未保存'
                        : message
                      : isSheet || isMonth || isStock || tab === '看板'
                        ? message ||
                          (activityBlocks.length || kolPublished.length
                            ? '当前已发布活动与场次 · 按最新目标实时计算'
                            : book.planRun?.dirty
                            ? '历史月计划已修改 · 当前显示其上次运行结果'
                            : cleanRun
                              ? '上次运行 · ' + lastRun
                              : kolPublished.length ? '显示已发布 KOL 场次' : activityBlocks.length ? '显示已计入活动' : '待运行 · 请先在年度计划运行')
                        : message}
              </span>
              {(isMonth || isSheet || isStock || tab === '看板') && (
                <button
                  onClick={refreshResults}
                  title="读取最新发布结果，不改动未运行的修改"
                >
                  <RefreshCw size={15} />
                  刷新
                </button>
              )}
              {isPlan && (
                <div className="plan-run-actions">
                  <button
                    className={modal ? '' : 'primary'}
                    onClick={run}
                    disabled={!runnable || !!cleanRun || conflict}
                    title={cleanRun ? '已运行，暂无新的修改' : runState}
                  >
                    运行全部计划
                  </button>
                </div>
              )}
            </div>
          </div>
        }
        {(isPlan || tab==='经营拆解') && <BudgetAllocation key={budgetYear} {...{ book, month, setMonth, save, conflict, baseYear, budgetYear, setBudgetYear }}
          years={[...new Set([...resultYears,...Object.keys(book.budgetByYear || {}).map(Number),...Object.keys(book.actualByYear || {}).map(Number),...Object.keys(book.periodTypesByYear || {}).map(Number),budgetYear])].sort()}
          linkBudget={useBudget} goActivity={scrollToActivity} goHistory={()=>changeTab('历史预估')} />}
        {detailTabs[title] && <div className="workflow-tools">
          {detailTabs[title] && <div role="group" aria-label={title+'视图'} className="workflow-tabs">
            {detailTabs[title].map(([id,label])=><button key={id} aria-pressed={tab===id} onClick={()=>changeTab(id)}>{label}</button>)}</div>}

        </div>}
        {(isPlan || isStock || isMonth || tab==='活动目标计划' || tab==='交付' || tab==='看板') && legacyActivities.length>0 &&
          <p className="notice" role="status">旧版活动待复核，当前需求已排除这些活动：{legacyActivities.map(a=>a.name||'未命名活动').join('、')}。
            <button onClick={()=>changeTab('活动目标计划')}>核对月内预算</button></p>}
        {projected.errors.length>0 && <p className="notice error" role="alert">{projected.errors.join('；')}。请在活动排期核对占比、日期覆盖和机制配置。</p>}
        {error && modal?.type !== 'product' && (
          <p className="notice error" role="alert">
            {error}
          </p>
        )}
        {isPlan && reviewNsoRows.length > 0 && (
          <p className="notice review-nso" role="status">
            旧版 NSO 原数已保留。请核对 {reviewNsoChannels.join('／')}{' '}
            的月度输入，原来按元填写的值请换成千元，已经按千元填写的可直接运行。待核对：
            {reviewNsoRows.join('；')}
          </p>
        )}
        {isPlan &&
          channels.flatMap((c) =>
            (book.plans[c] || [])
              .filter((r) => !giftPlan(r) && r.qtyMigration)
              .map((r) => (
                <p className="notice" role="status" key={c + r.id}>
                  {c} · {r.name || '计划行'} · 旧件数迁移时
                  {Object.entries(r.qtyMigration)
                    .map(
                      ([m, item]) =>
                        m + ' ' + ceilUnits(item.qty) + ' 件（' + item.reason + '）',
                    )
                    .join('、')}
                  ，对应 NSO 留空，请核对后填写。
                </p>
              )),
          )}
        {isPlan && cleanRun && warnings.length > 0 && (
          <div className="notice" role="status">
            {warnings.map((warning, i) => (
              <p key={i}>{warning}，请核对价格后重新运行。</p>
            ))}
          </div>
        )}
        {conflict && (
          <p className="actions">
            <button onClick={backup}>下载本页备份</button>
            <button onClick={() => location.reload()}>重读本地版本</button>
          </p>
        )}

        {tab === 'KOL 工作台' && <KolWorkspace load617={source ? localFile : undefined} {...{book,baseYear,save,conflict}} goStock={() => changeTab('SKU 备货')} />}
        {(tab==='经营拆解'||tab==='活动目标计划') && <div id="activity-planning" className="monthly-activity-editor">
          <ActivityPlanning key={budgetYear} {...{book,month,save,conflict,setMonth}} year={budgetYear} baseYear={baseYear} goMonthly={openActivityMonth} />
        </div>}
        {tab === '经营拆解' && <>
          <CampaignMonthlySummary {...{book,baseYear,month,setMonth}} year={budgetYear}
            goActivity={scrollToActivity} goStock={() => {setResultYear(budgetYear);changeTab('SKU 备货')}} />
          <details className="legacy-plan-link"><summary>历史月度计划与兼容工具</summary>
            <p className="planner-note">保留已有月度计划供历史查看与复核。新预估请在上方设置全年目标，并到活动排期分配。</p>
            <button onClick={() => changeTab('预测总表')}>打开历史年度计划</button>
            {budgetYear===baseYear && <BusinessBreakdown {...{ book, channel, account, month, setMonth, save, conflict }} goPlan={() => changeTab('预测总表')}
              settlements={projected.groups[month].filter(g=>g.channel===channel)} goStock={() => changeTab('SKU 备货')} />}
          </details>
        </>}
        {isPlan && <p className="planner-note">历史年度计划兼容工具 · <button onClick={() => changeTab('经营拆解')}>返回全年目标与活动汇总</button></p>}
        {tab === '历史预估' && book.importHistory?.length > 0 && <section className="ledger-paper import-journal">
          <h2>Excel 导入记录</h2><div className="history-scroll"><table><thead><tr><th>导入时间</th><th>文件名</th><th>数据类型</th><th>新增 / 更新</th></tr></thead>
          <tbody>{[...book.importHistory].reverse().map(item=><tr key={item.id}><td>{new Date(item.at).toLocaleString('zh-CN')}</td><th>{item.filename}</th>
            <td>{item.sheets.join('、')}</td><td>{item.added} / {item.updated}</td></tr>)}</tbody></table></div></section>}
        {tab === '历史预估' && !source && <p className="catalog-empty">当前可查看工作版本；载入历史档案后，可选择其他版本对比。</p>}
        {tab === '历史预估' && (
          <ForecastArchive book={book} archive={source ? archive : {...archive,status:'ready',books:[],forecasts:[],offers:[],products:[]}} choice={historyChoice} setChoice={setHistoryChoice} openSource={openSource} />
        )}
        {source && tab === '原表数据' && (
          <ArchiveBrowser archive={archive} location={archiveLocation} setLocation={setArchiveLocation}
            localFile={localFile} cache={sourceCache.current} goBack={changeTab} />
        )}
        {isSheet && !ran && (
          <EmptyState
            title="交付表在运行后生成"
            hint="在目标计划填写月度大数，再到活动排期分配活动与机制并发布。"
            action="去目标计划"
            onAction={goPlan}
          />
        )}
        {isMonth && <div className="month-demand-period" aria-label="月度需求月份"><MonthBar month={month} set={setMonth} /></div>}
        {(isMonth || isStock || isSheet || tab === '看板') && resultYears.length > 1 &&
          <label className="planner-year">结果年份 <select aria-label="结果年份" value={activeYear} onChange={e => setResultYear(Number(e.target.value))}>
            {resultYears.map(y => <option key={y}>{y}</option>)}</select></label>}
        {isPlan && (
          <WorkbenchPlan
            key={channel}
            {...{
              book,
              channel,
              projected,
              plan,
              jump,
              runError,
              dataStamp,
              undoLog,
            }}
            accountTabs={accountTabs}
            openMob={() => show({ type: 'mob' })}
            addRow={() => show({ type: 'plan' })}
            inspect={(r) =>
              r.kind === 'bundle'
                ? show({ type: 'draftRecipe', entry: findRecipe(book, r.ref) })
                : show({
                    type: 'productFacts',
                    product: book.products.find((p) => p.id === r.ref),
                  })
            }
            applyRows={applyRows}
            assign={(entry) => show({ type: 'plan', entry })}
            reference={null}
          />
        )}
        {tab === '商品数据源' && <UnifiedProducts {...{book,archive,source}} create={openProduct} open={openProduct} choose={prefillProduct} />}
        {tab === '机制拼法' && (
          <WorkbenchRecipes
            directory={props=><UnifiedRecipes {...props} {...{book,archive,source,save,conflict}} valuationMonth={month} setValuationMonth={setMonth}
              activate={(recipe,revision)=>{
                const same = book.recipes.find(r=>r.id===recipe.id)
                if (same && same.catalogOfferId!==recipe.catalogOfferId) { fail('机制编号重复，请核对');return false }
                const recipes=same ? book.recipes.map(r=>r.id===recipe.id ? recipe:r) : [recipe,...book.recipes]
                return save({...catalogChange(book,'recipes',recipes),offerRevisions:{...book.offerRevisions,[recipe.catalogOfferId]:revision}},false)
              }} />}
            valuationMonth={month} setValuationMonth={setMonth}
            book={book}
            channel={channel}
            selected={recipeId}
            select={selectRecipe}
            recipeDrafts={recipeDrafts}
            setRecipeDraft={setRecipeDraft}
            writeError={error}
            activeDrafts={effectiveDrafts}
            onDeleteRecipe={removeRecipe}
            onSaveRecipe={(entry) => upsert('recipes', entry)}
          />
        )}
        {isMonth && <MonthlyActivityRecords book={book} effective={results} groups={projected.groups[month]} period={activeYear + '-' + String(months.indexOf(month)+1).padStart(2,'0')} />}
        {isMonth &&
          (!ran ? (
            <EmptyState
              title="分月明细在运行后生成"
              hint="在目标计划填写月度大数，再到活动排期分配活动与机制并发布。"
              action="去目标计划"
              onAction={goPlan}
            />
          ) : (
            <WorkbenchMonthly
              hideMonthBar
              {...{ month, recipeLink, focusRow }}
              recipes={[
                ...published.recipes,
                ...(published.recipeArchive?.recipes || []),
              ]}
              visible={visibleBlocks.map((b) => ({
                ...b,
                account: b.creator || (published.plans[b.channel] || []).find((r) => r.id === (b.sourceRowId || b.id))
                  ?.account,
              }))}
              selectMonth={setMonth}
              showAll={() => focus(null)}
            />
          ))}
        {isStock && (
          <StockForecast load617={source ? localFile : undefined}
            refresh617={source && ['127.0.0.1', 'localhost'].includes(location.hostname) ? refreshLocal617 : undefined}
            planYear={activeYear} book={stockBook} save={saveStock} {...{ projected, month, goPlan }} selectMonth={setMonth} />
        )}
        {isSheet && ran && (
          <WorkbenchDemand
            key={sheet + (target?.sku || '')}
            {...{ sheet, projected, target, download }}
            tabs={
              <AccountTabs
                label="交付表"
                active={sheet}
                sections={deliveryTabs.map((n) => ({
                  id: n,
                  name: n,
                  rows: projected.delivery.sheets[n].rows,
                }))}
                select={(s) => {
                  chooseSheet(s)
                  setTarget(null)
                }}
              />
            }
          />
        )}
        {tab === '看板' &&
          (!ran ? (
            <EmptyState
              title="看板在运行后生成"
              hint="在目标计划填写月度大数，再到活动排期分配活动与机制并发布。"
              action="去目标计划"
              onAction={goPlan}
            />
          ) : (
            <>
              <div className="board-tools">
                <MonthBar month={month} set={setMonth} />
              </div>
              <WorkbenchDashboard
                book={published}
                month={month}
                projected={projected}
                onLocate={(r) => {
                  changeTab('交付')
                  chooseSheet(sheetOf(r.category))
                  setTarget(r)
                }}
              />
            </>
          ))}
      </main>
      {modal?.type === 'mob' && (
        <MobDialog {...{ book, channel, month, setMonth }} close={() => show(null)}
          apply={(period, entry) => {
            const next = applyMob(book, channel, period, entry)
            const ok = save({ ...book, ...next, planRun: pendingRun(book) }, false)
            if (ok) setRunIssue('')
            return ok
          }} />
      )}
      {modal?.type === 'reference' && (
        <Dialog wide title="框架源值与目标" onClose={() => show(null)}>
          <Reference reference={book.reference} rows={rows} />
        </Dialog>
      )}
      {modal?.type === 'productFacts' && modal.product && (
        <Dialog title={modal.product.shortName} onClose={() => show(null)}>
          <div className="product-reader">
            <ProductFacts product={modal.product} />
          </div>
        </Dialog>
      )}
      {['masterFacts', 'product', 'deleteProduct'].includes(modal?.type) && (
        <Dialog
          side
          view={modal.type}
          title={
            modal.type === 'masterFacts'
              ? modal.product.shortName
              : modal.type === 'deleteProduct'
                ? '删除商品'
                : modal.entry
                  ? '编辑商品'
                  : '新增商品'
          }
          headerAction={
            modal.type === 'masterFacts' && (
              <button
                className="product-edit-action"
                onClick={() => show({ type: 'product', entry: modal.product })}
              >
                编辑商品
              </button>
            )
          }
          onClose={
            modal.type === 'deleteProduct'
              ? () => show(modal.back)
              : closeProduct
          }
        >
          {modal.type === 'masterFacts' ? (
            <div className="product-reader">
              <ProductFacts product={modal.product} />
            </div>
          ) : modal.type === 'deleteProduct' ? (
            <div className="wb-editor">
              <p>{modal.message}</p>
              <div className="actions">
                <button
                  type="button"
                  data-dialog-start
                  onClick={() => show(modal.back)}
                >
                  取消
                </button>
                <button
                  type="button"
                  className="danger"
                  onClick={modal.onConfirm}
                >
                  确认删除
                </button>
              </div>
            </div>
          ) : (
            <ProductEditor
              initial={modal.entry}
              prefill={modal.prefill}
              draft={productDrafts.get(productDraftKey)}
              onDraft={(value) => productDraft(productDraftKey, value)}
              cancel={() => {
                productDraft(productDraftKey, null)
                closeProduct()
              }}
              error={error}
              removal={
                modal.entry
                  ? catalogDeleteIssue(
                      book,
                      'products',
                      modal.entry.id,
                      effectiveDrafts,
                    )
                  : ''
              }
              onDelete={() => removeProduct(modal.entry)}
              save={(p) => {
                const code = String(p.omsCode || '').trim().toUpperCase()
                if (code && book.products.some(other => other.id !== p.id && [other.omsCode, other.catalogOriginSku]
                    .some(value => String(value || '').trim().toUpperCase() === code))) {
                  fail('该 P 码已在商品库中，请编辑对应的商品。')
                  return
                }
                if (upsert('products', p)) {
                  productDraft(productDraftKey, null)
                  closeProduct()
                }
              }}
            />
          )}
        </Dialog>
      )}
      {(modal?.type === 'recipe' || modal?.type === 'draftRecipe') && (
        <RecipeEditor
          valuationMonth={month}
          initial={modal.entry}
          archived={published.recipeArchive?.recipes.some(
            (r) => r.id === modal.entry?.id,
          )}
          products={
            modal.type === 'draftRecipe' ? book.products : published.products
          }
          channel={channel}
          openMonth={tab === '分月明细' ? month : ''}
          related={channels.flatMap((c) =>
            (published.plans[c] || [])
              .filter((row) => row.ref === modal.entry?.id)
              .map((row) => ({ channel: c, row })),
          )}
          jump={(c, r, m) => {
            show(null)
            account(c)
            setMonth(m || month)
            jump(r)
          }}
          close={() => show(null)}
        />
      )}
      {modal?.type === 'confirm' && (
        <Dialog title={modal.title} onClose={() => show(modal.back || null)}>
          <div className="wb-editor">
            <p>{modal.message}</p>
            <div className="actions">
              <button
                type="button"
                data-dialog-start
                onClick={() => show(modal.back || null)}
              >
                取消
              </button>
              <button
                type="button"
                className="danger"
                onClick={modal.onConfirm}
              >
                确认删除
              </button>
            </div>
          </div>
        </Dialog>
      )}
      {modal?.type === 'plan' && (
        <Assignment
          book={book}
          channel={channel}
          initial={modal.entry}
          close={() => show(null)}
          error={error}
          save={(r) => {
            if (!plan(r, false)) return
            show(null)
            requestAnimationFrame(() =>
              document
                .querySelector(
                  'input[data-row="' +
                    CSS.escape(r.id) +
                    '"][data-month="' +
                    month +
                    '"]',
                )
                ?.focus(),
            )
          }}
        />
      )}
      {modal?.type === 'backup' && (
        <Dialog title="备份与保存状态" onClose={() => show(null)}>
          <div className="wb-editor">
            <details>
              <summary>存储诊断</summary>
              <dl>
                {Object.entries(diagnostics).map(([k, v]) => (
                  <React.Fragment key={k}>
                    <dt>{k}</dt>
                    <dd>{v}</dd>
                  </React.Fragment>
                ))}
              </dl>
              <button
                onClick={async () => {
                  const text = Object.entries(diagnostics)
                    .map(([k, v]) => k + '=' + v)
                    .join('\n')
                  try {
                    await navigator.clipboard.writeText(text)
                    setCopied('已复制')
                  } catch {
                    setCopied(text)
                  }
                }}
              >
                复制诊断摘要
              </button>
              {copied && <output>{copied}</output>}
            </details>
            <button onClick={backup}>下载新版备份</button>
            <button onClick={() => file.current.click()}>读取新版备份</button>
            <input
              hidden
              type="file"
              accept=".json"
              ref={file}
              onChange={async (e) => {
                try {
                  const restored = readBackup(await e.target.files[0].text())
                  show({ type: 'restore', restored })
                } catch (err) {
                  fail(err.message)
                  show(null)
                }
              }}
            />
            <a href="?version=2">打开旧版工作区与备份</a>
          </div>
        </Dialog>
      )}
      {modal?.type === 'restore' && (
        <Dialog title="替换本机新版计划？" onClose={() => show(null)}>
          <div className="wb-editor">
            <p>
              所选备份包含 {modal.restored.products.length} 个 SKU、
              {modal.restored.plans.Store.length} 行 Store 和{' '}
              {modal.restored.plans.KOL.length} 行 KOL。
            </p>
            <button onClick={backup}>先备份当前版本</button>
            {hasDrafts && <p>确认恢复将放弃未保存的商品与机制草稿。</p>}
            <button data-dialog-start onClick={() => status()}>
              取消
            </button>
            <button
              onClick={() => {
                if (save({ ...modal.restored, savedAt: book.savedAt }, false)) {
                  setRunIssue('')
                  setRunError(null)
                  setRecipeDrafts({})
                  setProductDrafts(new Map())
                  undoLog.current = { Store: [], Makeup: [], KOL: [] }
                  setDataStamp((s) => s + 1)
                  show(null)
                }
              }}
            >
              确认恢复
            </button>
          </div>
        </Dialog>
      )}
    </div>
  )
}
