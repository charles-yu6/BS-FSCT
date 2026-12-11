import { formatUnits, sumSkuUnits } from './unit-count.js'
import { materialLabel } from './meeting-catalog'
import React, { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { months, editKey, missing } from './model'
import {
  Plot,
  Kpis,
  formatNumber,
  chartColor as color,
} from './DashboardCharts'
import { transitionDashboard } from './dashboard-transition'
import './dashboard.css'
import { categoryOf, sheetNames, sum } from './delivery-model'

const categories = ['FG', 'POSM1', 'FOC', 'POSM2']
const channels = ['Store', 'KOL', '待映射']
function Frame({ index, section, title, annotation, children }) {
  return (
    <section className={'chart-section deck-' + section.toLowerCase()}>
      <header className="chart-title">
        <div>
          <span className="deck-index">
            {index} / {section}
          </span>
          <h2>{title}</h2>
        </div>
        <span>{annotation}</span>
      </header>
      {children}
    </section>
  )
}
function Legend({ series, hidden = [], onToggle, label = materialLabel }) {
  return (
    <div className="chart-legend">
      {series.map((k) => {
        const content = (
          <>
            <i style={{ background: color(k) }} />
            {label(k)}
          </>
        )
        return onToggle ? (
          <button
            key={k}
            aria-pressed={!hidden.includes(k)}
            onClick={() => onToggle(k)}
          >
            {content}
          </button>
        ) : (
          <span key={k}>{content}</span>
        )
      })}
    </div>
  )
}
function monthly(items, field) {
  return Object.fromEntries(
    categories.map((cat) => [
      cat,
      months.map((_, i) =>
        sum(
          items
            .filter((p) => p.category === cat)
            .map((p) =>
              field === 'nso'
                ? p.revenue[i] == null
                  ? null
                  : p.revenue[i] / 1000
                : p.quantities[i],
            ),
        ),
      ),
    ]),
  )
}
function Ranks({ rows, unit, onSelect, tips, empty, total }) {
  const max = Math.max(1, ...rows.map((r) => Math.abs(r.value ?? 0)))
  return (
    <div className="rank-table" role="table">
      {rows.map((r, index) => {
        const width = (Math.abs(r.value ?? 0) / max) * 100
        const end = onSelect ? 100 : width
        const desc =
          r.name +
          ' · FY27 · ' +
          (r.value == null
            ? '件数口径未接入'
            : formatUnits(r.wholeUnits ?? r.value,'') +
              ' ' +
              unit +
              (total
                ? ' · ' + formatNumber((r.value / total) * 100) + '%'
                : ''))
        const show = (e) => tips.show(e, desc)
        const label = (
          <>
            {onSelect && (
              <span className="rank-index">
                {String(index + 1).padStart(2, '0')}
              </span>
            )}
            <span className="rank-name" title={r.name}>
              {r.name}
            </span>
            <svg
              height="11"
              viewBox="0 0 100 11"
              preserveAspectRatio="none"
              aria-hidden="true"
            >
              <rect
                x={end - width}
                y="4"
                width={width}
                height="3"
                fill={color(r.category || 'neutral')}
              />
              {width > 0 && (
                <line
                  x1={end}
                  x2={end}
                  y1="4"
                  y2="7"
                  stroke="var(--end-cap)"
                  strokeWidth="1"
                  vectorEffect="non-scaling-stroke"
                />
              )}
            </svg>
            <span className="rank-value">
              {r.value == null ? '口径未接入' : formatUnits(r.wholeUnits ?? r.value,'')}
            </span>
          </>
        )
        return (
          <div role="row" key={r.id || r.name}>
            {onSelect ? (
              <button
                className="rank"
                onClick={() => {
                  tips.hide()
                  onSelect(r)
                }}
                onPointerEnter={show}
                onPointerLeave={tips.hide}
                onFocus={show}
                onBlur={tips.hide}
              >
                {label}
              </button>
            ) : (
              <div
                className="rank"
                tabIndex={0}
                onPointerEnter={show}
                onPointerLeave={tips.hide}
                onFocus={show}
                onBlur={tips.hide}
              >
                {label}
              </div>
            )}
          </div>
        )
      })}
      {!rows.length && (
        <div className="chart-empty">
          <svg width="32" height="10" aria-hidden="true">
            <path d="M0 5H32" className="chart-grid" />
          </svg>
          {empty}
        </div>
      )}
    </div>
  )
}
function Comparisons({ model, tips }) {
  const max = Math.max(
    1,
    ...sheetNames.flatMap((n) =>
      [model.sheets[n].total, model.sheets[n].sourceTotal]
        .filter(Number.isFinite)
        .map(Math.abs),
    ),
  )
  return (
    <div className="compare-table">
      <div className="compare-row compare-head">
        <span>交付表</span>
        <span className="scale-key">上 · 计划　下 · 源表</span>
        <span>当前计划</span>
        <span>源表</span>
        <span>差值</span>
        <span className="compare-why">口径说明</span>
      </div>
      {sheetNames.map((name) => {
        const s = model.sheets[name], planUnits = sumSkuUnits(s.products,p=>p.sku,p=>sum(p.quantities)),
          diff =
            s.total != null && s.sourceTotal != null
              ? planUnits - s.sourceTotal
              : null
        const desc =
          name +
          ' · FY27 件数 · ' +
          (diff == null
            ? '口径未接入'
            : '差值 ' +
              formatUnits(diff,'') +
              (s.sourceTotal
                ? ' 件 · ' + formatNumber((diff / s.sourceTotal) * 100) + '%'
                : ' 件'))
        return (
          <div key={name}>
            <div
              className="compare-row"
              tabIndex={0}
              onFocus={(e) => tips.show(e, desc)}
              onBlur={tips.hide}
              onPointerEnter={(e) => tips.show(e, desc)}
              onPointerLeave={tips.hide}
            >
              <strong>{name}</strong>
              <svg
                className="compare-plot"
                height="13"
                viewBox="0 0 100 13"
                preserveAspectRatio="none"
                role="img"
                aria-label={name + ' · 上条为计划，下条为源表'}
              >
                {s.total != null && (
                  <rect
                    y="1"
                    width={(Math.abs(s.total) / max) * 100}
                    height="4"
                    fill={color(categoryOf(name))}
                  />
                )}
                {s.sourceTotal != null && (
                  <rect
                    y="8"
                    width={(Math.abs(s.sourceTotal) / max) * 100}
                    height="3"
                    fill="var(--deck-muted)"
                  />
                )}
              </svg>
              {[planUnits, s.sourceTotal, diff].map((v, i) => (
                <span className="compare-num" key={i}>
                  {v == null ? '口径未接入' : i===1 ? formatNumber(v) : formatUnits(v,'')}
                </span>
              ))}
              <small className="compare-why">
                {s.total == null
                  ? '计划缺可算件数'
                  : s.sourceTotal == null
                    ? '缺源表合计'
                    : diff !== 0
                      ? '源表含 Store、KOL · 计划计已映射组件' +
                        (s.duplicates ? ' · 源行含重复编码' : '')
                      : '两者一致'}
              </small>
            </div>
          </div>
        )
      })}
    </div>
  )
}
// Completeness is measured on product-months in the last run, including manual N overrides.
function completeness(book) {
  const products = (book.run || []).filter(
    (block) => block.bundle || block.name,
  )
  if (!products.length) return null
  const rows = new Map(book.rows.map((r) => [r.id, r]))
  let present = 0
  for (const block of products) {
    if (!block.bundle || block.issue) continue
    const row = rows.get(block.rowId),
      inputs = row?.inputMode === 'units' ? row.inputUnits : row?.nso
    months.forEach((month, i) => {
      const value = block.units[i]
      if (
        book.edits[editKey(month, block)] ||
        (Number.isFinite(value) &&
          (value !== 0 || (block.inputPresent?.[i] ?? !missing(inputs?.[i]))))
      )
        present++
    })
  }
  return (present / (products.length * months.length)) * 100
}
function readoutPosition(x, y, text) {
  return {
    x: Math.max(8, Math.min(window.innerWidth - 267, x + 12)),
    y: Math.max(
      6,
      Math.min(
        window.innerHeight - (text.split('\n').length * 20 + 28),
        y + 12,
      ),
    ),
  }
}
export function Dashboard({
  model,
  book,
  source,
  selected,
  loading,
  sourceError,
  onLocate,
  live = false,
}) {
  const [field, setField] = useState('qty'),
    [hidden, setHidden] = useState([]),
    [filter, setFilter] = useState(null),
    [tip, setTip] = useState(null)
  const hide = () => setTip(null)
  const tips = {
    hide,
    show: (e, text) => {
      const rect = e.currentTarget.getBoundingClientRect()
      setTip({
        text,
        anchor: e.type === 'focus' ? e.currentTarget : null,
        ...readoutPosition(
          e.clientX ?? rect.left + rect.width / 2,
          e.clientY ?? rect.top,
          text,
        ),
      })
    },
  }
  useEffect(() => {
    function key(e) {
      if (e.key === 'Escape') {
        if (filter) transitionDashboard(() => setFilter(null))
        hide()
      }
    }
    function onScroll() {
      setTip((current) => {
        // Tab navigation may scroll the focused row into view after focusin.
        if (!current?.anchor || current.anchor !== document.activeElement)
          return null
        const rect = current.anchor.getBoundingClientRect()
        if (rect.bottom < 0 || rect.top > innerHeight) return null
        return {
          ...current,
          ...readoutPosition(
            rect.left + rect.width / 2,
            rect.top,
            current.text,
          ),
        }
      })
    }
    document.addEventListener('keydown', key)
    window.addEventListener('scroll', onScroll, true)
    return () => {
      document.removeEventListener('keydown', key)
      window.removeEventListener('scroll', onScroll, true)
    }
  }, [filter])
  const qty = useMemo(() => monthly(model.items, 'qty'), [model])
  const categoryUnits = useMemo(()=>Object.fromEntries(categories.map(cat=>[cat,months.map((_,i)=>
    sumSkuUnits(model.items.filter(p=>p.category===cat),p=>p.sku,p=>p.quantities[i]))])),[model])
  const channelUnits = useMemo(()=>Object.fromEntries([...model.distribution.keys()].map(ch=>[ch,months.map((_,i)=>
    sumSkuUnits(model.items,p=>p.sku,p=>p.channels.get(ch)?.[i]))])),[model])
  const nso = useMemo(() => monthly(model.items, 'nso'), [model])
  const dist = Object.fromEntries(model.distribution)
  const ranking = useMemo(() => {
    const bySku = new Map()
    for (const p of model.items) {
      if (
        filter &&
        (p.category !== filter.cat ||
          p.quantities[filter.month] == null ||
          p.quantities[filter.month] === 0)
      )
        continue
      const value = sum(p.quantities)
      if (value == null) continue
      const prev = bySku.get(p.sku)
      if (!prev)
        bySku.set(p.sku, {
          name: p.sku,
          sku: p.sku,
          category: p.category,
          value,
          largest: value,
        })
      else {
        prev.value += value
        if (value > prev.largest) {
          prev.largest = value
          prev.category = p.category
        }
      }
    }
    const sorted = [...bySku.values()].sort((a, b) => b.value - a.value)
    return { rows: sorted.slice(0, 12), total: sum(sorted.map((r) => r.value)) }
  }, [model, filter])
  const mechanisms = model.mechanisms
    .map((g, i) => ({ id: i + 1, name: g.name, value: sum(g.values), wholeUnits:g.wholeUnits }))
    .sort((a, b) => (b.value ?? -Infinity) - (a.value ?? -Infinity))
  if (model.unbound)
    mechanisms.push({
      name: '待映射 · ' + formatNumber(model.unbound) + ' 行',
      value: null,
    })
  const coverage = useMemo(
    () => live ? null : completeness(book),
    [live, book?.run, book?.rows, book?.edits],
  )
  const chartCategories = live ? ['FG','POSM1','FOC'] : categories
  const chartChannels = live ? ['Store','KOL'] : channels
  const label = live ? String : materialLabel
  const trend = field === 'qty' ? qty : nso,
    available = field === 'qty' ? chartCategories : ['FG']
  return (
    <div className="dashboard">
      <header className="deck-heading">
        <h1>预测看板</h1>
        <div className="deck-status">
          {live ? <><span>Store / KOL</span><span>FY27</span><span>已关联机制 {selected}</span><span>随 BB 更新</span></> : <>
          <span>{source === 'kol' ? 'KOL BB' : 'STORE BB'}</span>
          <span>FY27</span>
          <span>机制 {formatNumber(selected)}</span>
          <span>
            {book.runAt
              ? '上次运行 ' +
                new Date(book.runAt).toLocaleTimeString('zh-CN', {
                  hour: '2-digit',
                  minute: '2-digit',
                  hour12: false,
                })
              : '待运行'}
          </span>
          <span title="已关联机制且有可计算套数的产品月数 ÷ 本次运行的全部产品月数，含月表套数手改">
            数据完整度{' '}
            {coverage != null ? formatNumber(coverage) + '%' : '待核算'}
          </span>
          </>}
        </div>
        {filter && (
          <button
            className="active-filter"
            onClick={() => transitionDashboard(() => setFilter(null))}
          >
            已筛选：{months[filter.month]} · {label(filter.cat)}
            <X size={14} aria-label="清除筛选" />
          </button>
        )}
      </header>
      {sourceError && (
        <p className="delivery-state" role="alert">
          {sourceError}
        </p>
      )}
      {!live && (!book.run || book.dirty) && (
        <p className="delivery-state">
          {book.dirty ? '当前显示上次运行结果。' : '尚无运行结果。'}
          返回预测总表点击「运行」可更新。
        </p>
      )}
      {loading ? (
        <p className="delivery-state" role="status">
          正在读取交付源表…
        </p>
      ) : (
        <>
          <Kpis items={model.items} qty={qty} nso={nso} componentDescription={live ? "两份计划已核准组件的全年件数" : undefined} />
          <div className="deck-panels">
            <Frame
              index="01"
              section="TREND"
              title="月度 NSO / 件数趋势"
              annotation="FY27 · JAN—DEC"
            >
              <div className="plot-tools">
                <Legend label={label}
                  series={available}
                  hidden={hidden}
                  onToggle={(k) => {
                    hide()
                    setHidden(
                      hidden.includes(k)
                        ? hidden.filter((v) => v !== k)
                        : [...hidden, k],
                    )
                  }}
                />
                <div className="unit-toggle">
                  {[
                    ['qty', '件数'],
                    ['nso', '千元 NSO'],
                  ].map(([k, label]) => (
                    <button
                      key={k}
                      aria-pressed={field === k}
                      onClick={() => {
                        hide()
                        setField(k)
                      }}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
              <Plot label={label}
                data={trend} countData={field === 'qty' ? categoryUnits : undefined}
                series={available.filter((k) => !hidden.includes(k))}
                unit={field === 'qty' ? '件' : '千元 NSO'}
                axisLabel="月度趋势"
                tips={tips}
              />
              {field === 'nso' && (
                <p className="chart-note">
                  销售额仅计 FG。FOC 免费正装、POSM 小样只计赠送件数。
                </p>
              )}
            </Frame>
            <Frame
              index="02"
              section="MIX"
              title="类目构成"
              annotation="件数占比"
            >
              <Legend label={label} series={chartCategories} />
              <Plot label={label}
                data={qty} countData={categoryUnits}
                series={chartCategories}
                unit="件"
                axisLabel="按月类目构成"
                share
                stack
                tips={tips}
                onFilter={(cat, month) =>
                  transitionDashboard(() => setFilter({ cat, month }))
                }
              />
            </Frame>
            <Frame
              index="03"
              section="CHANNEL"
              title="渠道构成"
              annotation="组件需求 · 件"
            >
              <Legend series={chartChannels} />
              <Plot label={label}
                data={dist} countData={channelUnits}
                series={chartChannels}
                unit="件"
                axisLabel="按月渠道分布"
                stack
                tips={tips}
              />
              {!!model.unbound && (
                <p className="chart-note">
                  待映射 {formatNumber(model.unbound)} 行 ·
                  缺组件配方，件数未接入。
                </p>
              )}
            </Frame>
            <Frame
              index="04"
              section="SKU"
              title="Top 商家编码"
              annotation="FY27 件数 · 前 12"
            >
              <Ranks
                rows={ranking.rows}
                total={ranking.total}
                unit="件"
                onSelect={onLocate}
                tips={tips}
                empty="当前范围暂无可计算的商家编码。"
              />
            </Frame>
            <Frame
              index="05"
              section="MECHANISM"
              title="机制贡献"
              annotation="FY27 组件件数"
            >
              <Ranks
                rows={mechanisms}
                total={sum(mechanisms.map((m) => m.value))}
                unit="件"
                tips={tips}
                empty={live ? "当前计划尚无可核算的套组需求。" : "运行已选机制后可查看贡献。"}
              />
            </Frame>
            <Frame
              index="06"
              section="RECONCILIATION"
              title="交付口径差对照"
              annotation="FY27 件数 · 差值为当前计划减源表"
            >
              <Comparisons model={model} tips={tips} />
            </Frame>
          </div>
        </>
      )}
      {tip &&
        createPortal(
          <div
            className="chart-tooltip"
            role="tooltip"
            style={{ left: tip.x, top: tip.y }}
          >
            {tip.text}
          </div>,
          document.body,
        )}
    </div>
  )
}
