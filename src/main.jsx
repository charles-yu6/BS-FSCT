import { formatUnits } from './unit-count.js'
import { WorkspaceTopbar } from './WorkspaceTopbar'
import React, { useEffect, useLayoutEffect, useMemo, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  Boxes,
  Layers,
  ChartColumn,
  Gift,
  Package,
  CalendarDays,
  Check,
  Ellipsis,
  Grid2X2,
  HardDrive,
  Moon,
  Play,
  Sun,
  Table2,
} from 'lucide-react'
import sample from '../data/seed.sample.json'
import {
  altered,
  applicableKeys,
  calculate,
  format,
  isGiftSingle,
  isPlan,
  months,
  newRow,
} from './model'
import { Dialog, IconButton } from './controls'
import { Plan } from './Plan'
import { RecipeCatalog } from './RecipeCatalog'
import { catalogOptions, mergedSection, withSavedShares } from './meeting-catalog'
import { AccountTabs } from './AccountTabs'
import { SourceReference } from './SourceReference'
import { partitionRows, placement, invalidateRows, visibleInput } from './plan-view'
import { Library } from './Library'
import { Monthly } from './Monthly'
import {
  createKolPlan,
  openBook,
  sampleKolRows,
  sourceBook,
  storageKey as profileKey,
  updatePlan,
} from './storage'
import { Backup } from './Backup'
import './style.css'
import './plan.css'
import { transitionDashboard } from './dashboard-transition'
import { DeliveryWorkspace } from './DeliveryWorkspace'
import { sheetOf } from './delivery-model'
import './delivery.css'
import './meeting.css'

async function localFile(filename) {
  const response = await fetch(import.meta.env.BASE_URL + 'data/' + filename, {
    cache: 'no-store',
    headers: { Accept: 'application/json' },
  })
  if (
    response.status === 404 ||
    (response.ok && response.headers.get('content-type')?.includes('text/html'))
  )
    return null
  if (!response.ok)
    throw Error('本地机制文件读取失败（' + response.status + '）')
  return response.json()
}
function editRowId(key) {
  try { return JSON.parse(key)?.[1] } catch { return null }
}
// Receipts live only in this page. A book's savedAt marks an edit, not a successful setItem.
const lastMainSuccess = new Map()
function writeWorkspace(key, book) {
  let bytes = null, mainError = null
  try {
    const json = JSON.stringify(book)
    bytes = json.length * 2 // UTF-16 payload, excluding the key and browser overhead.
    localStorage.setItem(key, json)
    lastMainSuccess.set(key, new Date().toISOString())
  } catch (err) {
    mainError = err?.name || 'Error'
  }
  return { bytes, mainError, lastSuccess: lastMainSuccess.get(key) ?? null }
}

function Workspace({ initial, storageKey, seedName, restore, switchBook }) {
  const [workspace, storeWorkspace] = useState(initial)
  const sourceKey = storageKey + '-source'
  const [source, setSource] = useState(() => localStorage.getItem(sourceKey)==='kol' ? 'kol' : 'store')
  const [historyOn, showHistory] = useState(false)
  const [loadingSource, setLoadingSource] = useState(false)
  const emptyKol = useMemo(()=>createKolPlan([], initial.library),[initial])
  const fullBook = useMemo(()=>source==='kol' ? {...(workspace.kol || emptyKol), library:workspace.library} : workspace,[workspace,source,emptyKol])
  const hideHistorical = source==='kol' && !historyOn
  const book = useMemo(()=>{
    if (!hideHistorical) return fullBook
    const rows=fullBook.rows.filter(r=>!r.source)
    const ids=new Set(rows.map(r=>r.id))
    const run=fullBook.run?.filter(b=>ids.has(b.rowId))
    const edits=Object.fromEntries(Object.entries(fullBook.edits).filter(([key])=>ids.has(editRowId(key))))
    return {...fullBook,rows,edits,run:run?.length ? run : null,runAt:run?.length ? fullBook.runAt : null,
      dirty:fullBook.dirty && (fullBook.pendingRows || rows.map(r=>r.id)).some(id=>ids.has(id))}
  },[fullBook,hideHistorical])
  const setBook = update => storeWorkspace(previous => updatePlan(
    source==='kol' && !previous.kol ? {...previous,kol:emptyKol} : previous, source, update))
  const [materials,setMaterials]=useState(null)
  const [materialError,setMaterialError]=useState('')
  useEffect(()=>{
    let live=true
    Promise.allSettled([localFile('offer-source.local.json'),localFile('recipes.local.json')])
      .then(([offerFile,recipeFile])=>{
        if (!live) return
        const offers=offerFile.value?.rows || []
        const catalog=recipeFile.value || null
        setMaterials({offers,catalog})
        const missing=[!offers.length && '商品源',!catalog && '拼法目录'].filter(Boolean)
        setMaterialError(missing.length ? '本机'+missing.join('、')+'未能读取。' : '')
      })
    return ()=>{live=false}
  },[])
  const options=useMemo(()=>catalogOptions(materials?.offers,materials?.catalog),[materials])
  const offersByRow=useMemo(()=>new Map(materials?.offers.map(o=>[o.row,o])),[materials])
  const [page, setPage] = useState('plan'),
    [month, setMonth] = useState('Jan')
  const [catalogue, setCatalogue] = useState(
    seedName === 'sample' ? null : undefined,
  )
  const [deliveryError, setDeliveryError] = useState('')
  const [target, setTarget] = useState(null)
  const extraPage = page !== 'month' && page !== 'plan'
  const deliveryPage = extraPage && page !== 'recipes'
  useEffect(() => {
    if (!deliveryPage || catalogue !== undefined) return
    let active = true
    localFile('delivery.local.json')
      .then((data) => {
        if (active) {
          if (data) setCatalogue(data)
          setDeliveryError(
            data
              ? ''
              : '缺少本机交付源表。可查看计划组件，导出前请导入源工作簿。',
          )
        }
      })
      .catch(() => {
        if (active) setDeliveryError('交付源表读取失败，请重新打开此页。')
      })
    return () => {
      active = false
    }
  }, [deliveryPage, catalogue])
  const [reference, showReference] = useState(false)
  const [prompt, confirm] = useState(null),
    [hint, inform] = useState(''),
    [receipt, setReceipt] = useState(null)
  const [theme, setTheme] = useState(
    () =>
      localStorage.getItem('fcst-theme') ||
      (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'),
  )
  const { run, rows, library, edits, dirty } = book
  const layout = useMemo(() => partitionRows(rows, source, book.accounts), [rows, source, book.accounts])
  const section = mergedSection(layout,source,historyOn)
  const tabs=['store','kol'].map(id=>{
    if(id===source) return section
    const plan=id==='store'? workspace : workspace.kol || emptyKol
    return mergedSection(partitionRows(plan.rows,id,plan.accounts),id,historyOn)
  })
  const [viewEdits, setViewEdits] = useState(false)
  const editCount = Object.keys(edits).length
  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme
    // A rejected theme preference must not prevent the workspace write or its status.
    try { localStorage.setItem('fcst-theme', theme) } catch { /* The theme still applies to this page. */ }
  }, [theme])
  useLayoutEffect(() => {
    const main = writeWorkspace(storageKey, workspace)
    let selectionError = null
    try {
      localStorage.setItem(sourceKey, source)
    } catch (err) {
      selectionError = err?.name || 'Error'
    }
    setReceipt({ ...main, selectionError })
  }, [storageKey, workspace, sourceKey, source])

  function restoreBackup(data) {
    const key = profileKey(data.profile)
    const restored = { ...data.book, savedAt: new Date().toISOString() }
    const main = writeWorkspace(key, restored)
    if (key === storageKey) setReceipt(previous => ({ ...previous, ...main }))
    if (main.mainError) throw Error(key + ' 主数据未写入 · ' + main.mainError)
    restore(data.profile, restored)
  }
  async function selectSource(next) {
    if (next === source || loadingSource) return
    setLoadingSource(true)
    try {
      if (page === 'dashboard') await transitionDashboard(() => setSource(next))
      else {
        setSource(next)
        setPage('plan')
      }
      setMonth('Jan')
      confirm(null)
      setViewEdits(false)
      showReference(false)
      inform('')
    } catch (error) {
      inform(error.message)
    } finally {
      setLoadingSource(false)
    }
  }
  async function toggleHistory(enabled) {
    showHistory(enabled)
    if (!enabled) return
    setLoadingSource(true)
    try {
      if (!workspace.kol?.rows.some(r=>r.source?.dataset==='kol')) {
        const imported=seedName==='sample' ? sampleKolRows() : (await localFile('kol-bb.local.json'))?.rows
        if (!imported?.length) throw Error('本机缺少 KOL 历史源表。')
        storeWorkspace(prev=>{
          const plan=prev.kol || emptyKol
          const ids=new Set(plan.rows.map(r=>r.id))
          const fresh=createKolPlan(imported,prev.library).rows.filter(r=>!ids.has(r.id))
          return {...prev,kol:{...plan,rows:[...fresh,...plan.rows],...invalidateRows(plan,fresh.map(r=>r.id))}}
        })
      }
    } catch(e) {showHistory(false);inform(e.message)}
    finally {setLoadingSource(false)}
  }
  function changeRows(fn, ids) {
    inform('')
    setBook((prev) => ({
      ...prev,
      rows: fn(prev.rows),
      ...invalidateRows(prev, ids),
    }))
  }
  function updateRow(id, patch) {
    const row = rows.find((r) => r.id === id)
    if (
      row.source?.replication &&
      'rsp' in patch &&
      Number(patch.rsp) !== Number(row.rsp)
    ) {
      patch = {
        ...patch,
        bundleId: '',
        source: {
          ...row.source,
          ...patch.source,
          replication: { status: 'changed', id: '', basis: '', candidates: [] },
        },
      }
    }
    const affectsRun =
      placement(row)?.kind !== '主推' &&
      Object.keys(patch).some((key) => key !== 'memo')
    changeRows(
      (items) => items.map((r) => (r.id === id ? { ...r, ...patch } : r)),
      affectsRun ? [id] : [],
    )
  }
  function choose(id, b) {
    setBook(prev=>{
      const row = prev.rows.find((r) => r.id === id)
      const channel = source==='kol' ? 'KOL' : 'Store'
      // Existing delivery calculations read the channel from the bound mechanism.
      // A plan uses the shared recipe in the sheet's channel, preserving its catalog origin.
      const bindingId = b && (b.channel===channel ? b.id : b.id+'@'+channel)
      const existing = prev.library.find(item=>item.id===bindingId)
      const base = b && withSavedShares(b,prev.library.find(item=>item.id===b.id) || existing)
      const selected = base && {...base,id:bindingId,channel}
      let library=prev.library
      let affected=[id]
      if (selected && !existing) library=[...library,selected]
      else if (selected && JSON.stringify(existing)!==JSON.stringify(selected)) {
        library=library.map(item=>item===existing ? selected : item)
        affected=[id,...prev.rows.filter(r=>r.bundleId===bindingId).map(r=>r.id)]
      }
      const patch = {bundleId:selected?.id || ''}
      if(selected){
        patch.kind=selected.kind
        if (isGiftSingle(selected)) {
          if (!isGiftSingle(prev.library.find(item => item.id === row.bundleId)) && row.inputMode !== 'units')
            patch.inputUnits = months.map(() => '')
        } else if (visibleInput(row, 'E', row.rsp) === '' && selected.rsp != null) {
          patch.rsp = selected.rsp
        }
      }
      if (row.source?.replication)
        patch.source={...row.source,replication:{...row.source.replication,manual:true}}
      return {...prev, library,
        rows:prev.rows.map(r=>r.id===id ? {...r,...patch} : r),...invalidateRows(prev,affected)}
    })
  }

  function saveBundle(b) {
    setBook(prev=>{
      const matches = item => item.id===b.id || (b.id.startsWith('catalog-') && item.id.split('@')[0]===b.id)
      const linked = new Set(prev.library.filter(matches).map(item=>item.id))
      const next = prev.library.map(item=>item.id===b.id ? b :
        matches(item) ? {...b,id:item.id,channel:item.channel} : item)
      if (!linked.has(b.id)) next.unshift(b)
      return {...prev, library:next, ...invalidateRows(prev,prev.rows.filter(r=>linked.has(r.bundleId)).map(r=>r.id))}
    })
    inform('机制套装已更新')
  }
  function generate(next, keep) {
    setBook((prev) => ({
      ...prev,
      run: hideHistorical && prev.run
        ? [...prev.run.filter(block=>!book.rows.some(r=>r.id===block.rowId)), ...next] : next,
      runAt: new Date().toISOString(),
      dirty: hideHistorical && (prev.pendingRows || []).some(id=>!book.rows.some(r=>r.id===id)),
      pendingRows: hideHistorical ? (prev.pendingRows || []).filter(id=>!book.rows.some(r=>r.id===id)) : [],
      edits: keep ? prev.edits : hideHistorical ? Object.fromEntries(Object.entries(prev.edits)
        .filter(([key])=>!book.rows.some(r=>r.id===editRowId(key)))) : {},
    }))
    confirm(null)
    inform('')
  }
  function requestRun() {
    const incomplete = rows.findIndex(
      (r) =>
        !r.source &&
        !r.bundleId &&
        (r.rsp !== '' ||
          (r.inputMode === 'units' ? r.inputUnits : r.nso).some(
            (n) => n !== '',
          )),
    )
    if (incomplete >= 0) {
      inform(rows[incomplete].account + ' 有计划已填数字，请选择机制。')
      return
    }
    if (!run && !rows.some(isPlan)) {
      inform('尚无已选机制或源表产品计划。')
      return
    }
    const next = calculate(rows, library)
    if (editCount) confirm(next)
    else generate(next, false)
  }
  const matching = useMemo(() => applicableKeys(run || []), [run])
  const dormant = Object.keys(edits).filter((key) => !matching.has(key)).length
  const activeRun = run && !dirty
  const status =
    (loadingSource && '正在读取数据源') ||
    hint ||
    (dirty
      ? '总表已修改，待重新运行'
      : run
        ? '已生成 Jan–Dec，12 页'
        : '待运行')
  return (
    <div className="workspace">
      <WorkspaceTopbar description={<a className="brand-desc" href="?version=1125">打开 1125 新版</a>} navigation={
          <nav aria-label="工作表">
            <button
              aria-current={page === 'plan' ? 'page' : undefined}
              className={page === 'plan' ? 'nav-active' : ''}
              onClick={() => setPage('plan')}
            >
              <Table2 size={16} />
              预测总表
            </button>
            <button
              disabled={!run}
              title={!run ? '运行后可查看 12 张月表' : undefined}
              aria-current={page === 'month' ? 'page' : undefined}
              className={page === 'month' ? 'nav-active' : ''}
              onClick={() => setPage('month')}
            >
              <CalendarDays size={16} />
              分月明细
            </button>
            {[
              ['POSM', Boxes],
              ['FOC', Gift],
              ['FG', Package],
              ['dashboard', ChartColumn],
              ['recipes', Layers],
            ].map(([id, Icon]) => (
              <button
                key={id}
                aria-current={page === id ? 'page' : undefined}
                className={page === id ? 'nav-active' : ''}
                onClick={() => {
                  setTarget(null)
                  setPage(id)
                }}
              >
                <Icon size={16} />
                {id === 'dashboard' ? '看板' : id === 'recipes' ? '机制拼法' : id}
              </button>
            ))}
          </nav>
      }>
            <Backup profile={seedName} book={workspace} restore={restoreBackup}
              storageKey={storageKey} sourceKey={sourceKey} receipt={receipt} />
            <span
              className="local"
              title={
                seedName === 'replication'
                  ? '按源工作簿逐月复算'
                  : seedName === 'local'
                    ? '使用本机机制库'
                    : '使用脱敏示例机制库'
              }
            >
              <HardDrive size={14} />
              <span>{seedName === 'replication' ? '源表复算' : '本地工作区'}</span>
            </span>
            <IconButton
              label={theme === 'dark' ? '切换亮色' : '切换暗色'}
              onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
            >
              {theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
            </IconButton>
            <details
              className="workspace-menu"
              onBlur={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget))
                  e.currentTarget.open = false
              }}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.currentTarget.open = false
                  e.currentTarget.querySelector('summary').focus()
                }
              }}
            >
              <summary aria-label="更多" title="更多">
                <Ellipsis size={18} />
              </summary>
              <div>
                {page!=='plan' && <button disabled={loadingSource} onClick={e=>{
                  e.currentTarget.closest('details').open=false
                  selectSource(source==='store' ? 'kol' : 'store')
                }}>切换至 {source==='store' ? 'KOL' : 'Store'}</button>}
                <button
                  onClick={async (e) => {
                    e.currentTarget.closest('details').open = false
                    try {
                      await switchBook(seedName !== 'replication')
                    } catch (err) {
                      inform(err.message)
                    }
                  }}
                >
                  {seedName === 'replication' ? '返回工作草案' : '从源表复算'}
                </button>
                <button
                  onClick={(e) => {
                    e.currentTarget.closest('details').open = false
                    showReference(true)
                  }}
                >
                  对照源表（只读）
                </button>
              </div>
            </details>
      </WorkspaceTopbar>
      <main>
        {!extraPage && (
          <div className={page === 'plan' ? 'mast sheet-mast' : 'mast'}>
            <div className="mast-left">
              {page === 'month' && (
                <div className="kicker">
                  <span className="k-line" />
                  {page === 'plan' ? 'STORE PRODUCT BB' : 'MONTHLY FORECAST'}
                  <span className="k-slash">/</span>FY27
                </div>
              )}
              <h1>{page === 'plan' ? '销售预测总表' : '分月需求明细'}</h1>
              <p>
                {page === 'plan'
                  ? `${section.name} · ${section.rows.length} 个计划位`
                  : (source === 'kol' ? 'KOL BB · ' : '') +
                    '按销售机制核对组件需求，调整套数或每套件数后即时更新。'}
              </p>
            </div>
            <div className="run-area">
              {page === 'plan' && (
                <button className="primary" onClick={requestRun}>
                  <Play size={16} fill="currentColor" />
                  运行
                </button>
              )}
              <div
                className={'status ' + (activeRun && !hint ? 'done' : '')}
                role="status"
              >
                {activeRun && !hint ? <Check size={13} /> : <i />}
                {status}
              </div>
              {editCount > 0 && (
                <button
                  className="edit-link"
                  onClick={() => setViewEdits(true)}
                >
                  {editCount} 处月表手改
                  {dormant ? ' · ' + dormant + ' 处暂未匹配' : ''} ›
                </button>
              )}
            </div>
          </div>
        )}
        {(receipt?.mainError || receipt?.selectionError) && (
          <p role="alert" className="notice error">
            {receipt.mainError ? <span>主数据未保存 <small>{receipt.mainError}</small></span> : <span>主数据已保存</span>}
            {receipt.selectionError && <span>来源选择未保存 <small>{receipt.selectionError}</small></span>}
          </p>
        )}
        {dirty && page === 'month' && (
          <p className="notice">
            当前月表来自上次运行。返回预测总表可重新运行。
          </p>
        )}
        {page === 'plan' && <AccountTabs sections={tabs} active={source} select={selectSource} />}
        {page === 'plan' ? (
          <Plan
            key={source}
            book={book}
            layout={layout}
            section={section}
            options={options}
            materialError={materialError}
            historyControl={source==='kol' && <label className="kol-history">
              <input type="checkbox" checked={historyOn} disabled={loadingSource}
                onChange={e=>toggleHistory(e.target.checked)} />显示历史 KOL BB</label>}
            updateRow={updateRow}
            addRow={(account, inputMode, accountId, kind) => {
              const row = { ...newRow(account,kind), accountId, custom: true }
              if (inputMode === 'units') {
                row.inputMode = inputMode
                row.inputUnits = row.nso.slice()
              }
              changeRows((items) => [...items, row], [row.id])
              return row.id
            }}
            removeRow={(id) =>
              changeRows((items) => items.filter((r) => r.id !== id), [id])
            }
            choose={choose}
          >
            <Library
              offers={materials?.offers}
              library={library.filter(b=>!b.id.startsWith('catalog-') && !b.id.startsWith('offer-row-'))}
              rows={
                workspace.kol
                  ? [...workspace.rows, ...workspace.kol.rows]
                  : workspace.rows
              }
              onSave={saveBundle}
              onDelete={(id) => {
                setBook((prev) => ({
                  ...prev,
                  library: prev.library.filter((b) => b.id !== id),
                }))
                inform('已删除机制套装')
              }}
            />
          </Plan>
        ) : page==='recipes' ? (
          <RecipeCatalog catalog={materials?.catalog} offers={offersByRow} options={options.bundles}
            error={materialError} library={library} save={saveBundle} />
        ) : extraPage ? (
          <DeliveryWorkspace
            key={source}
            page={page}
            book={book}
            source={source}
            reference={catalogue}
            sourceError={deliveryError}
            selected={new Set(rows.map((r) => r.bundleId).filter(Boolean)).size}
            target={target}
            onLocate={(item) => {
              setTarget(item)
              setPage(sheetOf(item.category))
            }}
          />
        ) : (
          <Monthly
            book={book}
            month={month}
            setMonth={setMonth}
            onEdit={(key, value, base, label) =>
              setBook((prev) => ({
                ...prev,
                edits: altered(prev.edits, key, value, base, label),
              }))
            }
          />
        )}
        <footer>
          <span>
            <Grid2X2 size={13} />
            FCST 工作台
          </span>
          <span>
            {seedName === 'replication'
              ? '月度源表机制库'
              : seedName === 'local'
                ? '本机机制库'
                : '示例机制库'}
            <span className="dot">/</span>FY27
          </span>
        </footer>
      </main>
      {reference && (
        <SourceReference
          book={book}
          source={source}
          onClose={() => showReference(false)}
        />
      )}
      {viewEdits && (
        <Dialog title="月表手改明细" onClose={() => setViewEdits(false)}>
          <ul className="edit-list">
            {Object.entries(edits).map(([key, edit]) => (
              <li key={key}>
                {edit.label} = {formatUnits(edit.value)}
                {!matching.has(key) ? '（暂未匹配）' : ''}
              </li>
            ))}
          </ul>
        </Dialog>
      )}
      {prompt && (
        <Dialog title="重跑前确认月表手改" onClose={() => confirm(null)}>
          <p>
            月表有 <strong>{editCount}</strong> 处手改。保留后，仍匹配的 N、L
            继续生效，其余单元格更新为本次计算值。
          </p>
          {(() => {
            const keys = applicableKeys(prompt)
            const lost = Object.keys(edits).filter(
              (key) => !keys.has(key),
            ).length
            return lost > 0 ? (
              <p className="notice">
                {lost} 处手改暂时无法匹配，将保存在手改明细中。
              </p>
            ) : null
          })()}
          <div className="actions end">
            <button onClick={() => confirm(null)}>取消</button>
            <button className="danger" onClick={() => generate(prompt, false)}>
              覆盖手改
            </button>
            <button onClick={() => generate(prompt, true)}>保留手改</button>
          </div>
        </Dialog>
      )}
    </div>
  )
}

const root = createRoot(document.getElementById('root'))
try {
  async function loadBook(replication) {
    if (replication) {
      const saved = localStorage.getItem(profileKey('replication'))
      return {
        profile: 'replication',
        book: sourceBook(
          saved && JSON.parse(saved).mappingVersion >= 2 ? null :
            await localFile('mechanisms.local.json').catch((err) => {
              if (saved) return null
              throw err
            }),
          saved,
        ),
      }
    }
    const preferred = localStorage.getItem('fcst-active-profile')
    const profile = preferred === 'sample' ? 'sample' : 'local'
    const current = JSON.parse(localStorage.getItem(profileKey(profile)))
    if (
      current &&
      (profile === 'sample' ||
        current.bbInitialized ||
        current.rows?.some((r) => r.source))
    ) {
      return openBook(localStorage, profile, sample)
    } else {
      const [library, imported] = await Promise.all([
        localFile('seed.local.json'),
        localFile('bb.local.json'),
      ])
      return openBook(
        localStorage,
        library ? 'local' : 'sample',
        library || sample,
        library ? imported?.rows : null,
      )
    }
  }
  function selectMode(replication) {
    const url = new URL(location.href)
    if (replication) url.searchParams.set('source', 'workbook')
    else { url.searchParams.delete('source'); url.searchParams.set('version','2') }
    history.replaceState(null, '', url)
  }
  let session = 0
  function render({ profile, book }) {
    root.render(
      <Workspace
        key={++session}
        initial={book}
        seedName={profile}
        storageKey={profileKey(profile)}
        switchBook={async (replication) => {
          const next = await loadBook(replication)
          selectMode(replication)
          render(next)
        }}
        restore={(profile, restored) => {
          if (profile !== 'replication') {
            try {
              localStorage.setItem('fcst-active-profile', profile)
            } catch (err) {
              throw Error('主数据已写入，工作区选择未保存 · ' + err.name)
            }
          }
          selectMode(profile === 'replication')
          render({ profile, book: restored })
        }}
      />,
    )
  }
  const params = new URL(location.href).searchParams
  if (params.get('version') === '2' || params.get('source') === 'workbook') {
    render(await loadBook(params.get('source') === 'workbook'))
  } else {
    const { open1125 } = await import('./Workbench1125')
    root.render(await open1125(localFile))
  }
} catch (error) {
  root.render(
    <main>
      <h1>工作台未打开</h1>
      <p role="alert">
        请检查本机 seed 文件与浏览器存储权限，然后刷新。{error.message}
      </p>
    </main>,
  )
}
