import React, { useEffect, useMemo, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  CalendarDays,
  Check,
  CircleAlert,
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
  newBook,
  newRow,
} from './model'
import { Dialog, IconButton } from './controls'
import { Plan } from './Plan'
import { Library } from './Library'
import { Monthly } from './Monthly'
import './style.css'

async function loadSeed() {
  const response = await fetch(
    import.meta.env.BASE_URL + 'data/seed.local.json',
    { cache: 'no-store', headers: { Accept: 'application/json' } },
  )
  if (
    response.status === 404 ||
    (response.ok && response.headers.get('content-type')?.includes('text/html'))
  )
    return { name: 'sample', data: sample }
  if (!response.ok)
    throw Error('本地机制文件读取失败（' + response.status + '）')
  const data = await response.json()
  if (!Array.isArray(data)) throw Error('本地机制文件必须是套装数组')
  return { name: 'local', data }
}
function Workspace({ initial, storageKey, seedName }) {
  const [book, setBook] = useState(initial),
    [page, setPage] = useState('plan'),
    [month, setMonth] = useState('Jan')
  const [prompt, confirm] = useState(null),
    [hint, inform] = useState(''),
    [saveError, setSaveError] = useState('')
  const [theme, setTheme] = useState(
    () =>
      localStorage.getItem('fcst-theme') ||
      (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'),
  )
  const { run, rows, library, edits, dirty } = book
  const [viewEdits, setViewEdits] = useState(false)
  const editCount = Object.keys(edits).length
  useEffect(() => {
    document.documentElement.dataset.theme = theme
    localStorage.setItem('fcst-theme', theme)
  }, [theme])
  useEffect(() => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(book))
      setSaveError('')
    } catch {
      setSaveError('本机存储空间不足，当前修改仅保留在本页。')
    }
  }, [storageKey, book])
  function changeRows(fn) {
    inform('')
    setBook((prev) => ({ ...prev, rows: fn(prev.rows), dirty: !!prev.run }))
  }
  function updateRow(id, patch) {
    changeRows((items) =>
      items.map((r) => (r.id === id ? { ...r, ...patch } : r)),
    )
  }
  function choose(id, b) {
    updateRow(id, { bundleId: b?.id || '', kind: b?.kind || '套组' })
  }
  function saveBundle(b) {
    setBook((prev) => ({
      ...prev,
      library: prev.library.some((x) => x.id === b.id)
        ? prev.library.map((x) => (x.id === b.id ? b : x))
        : [b, ...prev.library],
      dirty:
        prev.dirty ||
        (!!prev.run && prev.rows.some((r) => r.bundleId === b.id)),
    }))
    inform('已保存机制套装')
  }
  function generate(next, keep) {
    setBook((prev) => ({
      ...prev,
      run: next,
      dirty: false,
      edits: keep ? prev.edits : {},
    }))
    confirm(null)
    inform('')
  }
  function requestRun() {
    const incomplete = rows.findIndex(
      (r) => !r.bundleId && (r.rsp !== '' || r.nso.some((n) => n !== '')),
    )
    if (incomplete >= 0) {
      inform('第 ' + (incomplete + 1) + ' 行已填数字，请先选择机制套装。')
      return
    }
    if (!run && !rows.some((r) => r.bundleId)) {
      inform('请先在 D 列选择机制套装。')
      return
    }
    const next = calculate(rows, library)
    if (editCount) confirm(next)
    else generate(next, false)
  }
  const issues = Array.from(
    new Set((run || []).map((b) => b.issue).filter(Boolean)),
  )
    .map((issue) => run.filter((b) => b.issue === issue).length + ' 行' + issue)
    .join('，')
  const matching = useMemo(() => applicableKeys(run || []), [run])
  const dormant = Object.keys(edits).filter((key) => !matching.has(key)).length
  const activeRun = run && !dirty
  const status =
    hint ||
    (dirty
      ? '总表已修改，待重新运行'
      : run
        ? '已生成 Jan–Dec，12 页'
        : '待运行')
  return (
    <div className="workspace">
      <header className="topbar">
        <div className="top-inner">
          <div className="brand">
            <div className="brand-mark" aria-hidden="true">
              <i />
              <i />
              <i />
            </div>
            FCST
          </div>
          <span className="brand-divider"></span>
          <span className="brand-desc">预测工作台</span>
          <nav aria-label="工作表">
            <button
              className={page === 'plan' ? 'nav-active' : ''}
              onClick={() => setPage('plan')}
            >
              <Table2 size={16} />
              预测总表
            </button>
            <button
              disabled={!run}
              title={!run ? '运行后可查看 12 张月表' : undefined}
              className={page === 'month' ? 'nav-active' : ''}
              onClick={() => setPage('month')}
            >
              <CalendarDays size={16} />
              分月明细
            </button>
          </nav>
          <div className="top-right">
            <span
              className="local"
              title={
                seedName === 'local' ? '使用本机机制库' : '使用脱敏示例机制库'
              }
            >
              <HardDrive size={14} />
              本地工作区
            </span>
            <IconButton
              label={theme === 'dark' ? '切换亮色' : '切换暗色'}
              onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
            >
              {theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
            </IconButton>
          </div>
        </div>
      </header>
      <main>
        <div className="mast">
          <div className="mast-left">
            <div className="kicker">
              <span className="k-line" />
              {page === 'plan' ? 'STORE PRODUCT BB' : 'MONTHLY FORECAST'}
              <span className="k-slash">/</span>FY27
            </div>
            <h1>{page === 'plan' ? '销售预测总表' : '分月需求明细'}</h1>
            <p>
              {page === 'plan'
                ? '选择机制，填写 RSP 和月度 NSO，运行后生成 12 个月的组件需求。'
                : '按销售机制核对组件需求，调整套数或每套件数后即时更新。'}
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
              <button className="edit-link" onClick={() => setViewEdits(true)}>
                {editCount} 处月表手改
                {dormant ? ' · ' + dormant + ' 处暂未匹配' : ''} ›
              </button>
            )}
          </div>
        </div>
        {saveError && (
          <p role="alert" className="notice error">
            {saveError}
          </p>
        )}
        {activeRun && issues && (
          <p role="alert" className="notice error">
            <CircleAlert size={14} />
            {issues}，对应 UNITS 留空。
          </p>
        )}
        {dirty && page === 'month' && (
          <p className="notice">
            当前月表来自上次运行。返回预测总表可重新运行。
          </p>
        )}
        {page === 'plan' ? (
          <Plan
            book={book}
            updateRow={updateRow}
            addRow={() => changeRows((items) => [...items, newRow()])}
            removeRow={(id) =>
              changeRows((items) => items.filter((r) => r.id !== id))
            }
            choose={choose}
          >
            <Library
              library={library}
              rows={rows}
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
            {seedName === 'local' ? '本机机制库' : '示例机制库'}
            <span className="dot">/</span>FY27
          </span>
        </footer>
      </main>
      {viewEdits && (
        <Dialog title="月表手改明细" onClose={() => setViewEdits(false)}>
          <ul className="edit-list">
            {Object.entries(edits).map(([key, edit]) => (
              <li key={key}>
                {edit.label} = {format(edit.value)}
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
  const seed = await loadSeed()
  const key = 'fcst-workbench-v1-' + seed.name
  const saved = localStorage.getItem(key)
  root.render(
    <Workspace
      initial={saved ? JSON.parse(saved) : newBook(seed.data)}
      storageKey={key}
      seedName={seed.name}
    />,
  )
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
