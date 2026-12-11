import { formatUnits, sumSkuUnits } from './unit-count.js'
import { materialLabel } from './meeting-catalog'
import React, { useId, useLayoutEffect, useRef, useState } from 'react'
import { months } from './model'
import { sum } from './delivery-model'

const integers = new Intl.NumberFormat('en-US', {
  maximumFractionDigits: 0,
  signDisplay: 'negative',
})
export const formatNumber = (value) =>
  Number.isFinite(value) ? integers.format(value) : ''
export const chartColor = (key) =>
  'var(--chart-' + (key === '待映射' ? 'unmapped' : key) + ')'

// Each uninterrupted run gets its own path so missing months stay visibly missing.
function segments(points) {
  const runs = []
  let run
  for (const point of points) {
    if (!point) {
      run = null
      continue
    }
    if (!run) {
      run = []
      runs.push(run)
    }
    run.push(point)
  }
  return runs
}
const linePath = (run) =>
  run.map(([x, y], i) => (i ? 'L' : 'M') + x + ' ' + y).join(' ')

function Sparkline({ values }) {
  const present = values.filter(Number.isFinite)
  if (!present.length) return <svg width="120" height="28" aria-hidden="true" />
  const min = Math.min(...present),
    max = Math.max(...present)
  const points = values.map((v, i) =>
    v == null
      ? null
      : [
          3 + (i * 114) / 11,
          max === min ? 14 : 24 - (20 * (v - min)) / (max - min),
        ],
  )
  const runs = segments(points)
  const [cx, cy] = runs.at(-1).at(-1)
  return (
    <svg
      width="120"
      height="28"
      viewBox="0 0 120 28"
      aria-hidden="true"
      className="spark"
    >
      {runs.map((run) => (
        <path
          key={run[0][0]}
          d={linePath(run)}
          pathLength="1"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
        />
      ))}
      <circle cx={cx} cy={cy} r="2.2" fill="currentColor" />
    </svg>
  )
}
export function Kpis({ items, qty, nso, componentDescription = '当前计划四类已编码组件的全年可计算件数合计' }) {
  const components = months.map((_, i) =>
    sum(Object.values(qty).map((values) => values[i])),
  )
  const covered = items.filter((item) => item.quantities.some(Number.isFinite))
  const codes = months.map((_, i) => {
    const current = covered.filter((item) =>
      Number.isFinite(item.quantities[i]),
    )
    return current.length ? new Set(current.map((p) => p.sku)).size : null
  })
  const kpis = [
    {
      label: 'FY27 组件件数',
      description: componentDescription,
      unit: '件',
      value: sumSkuUnits(items, item=>item.sku, item=>sum(item.quantities)),
      values: components,
    },
    {
      label: '可核算 NSO',
      description: '仅计可核对 RSP 的 FG，金额由元折为千元',
      unit: '千元',
      value: sum(nso.FG),
      values: nso.FG,
    },
    {
      label: '覆盖商家编码',
      description: '本年度至少一个月有可计算件数的不同商家编码数',
      unit: '个',
      value: covered.length ? new Set(covered.map((p) => p.sku)).size : null,
      values: codes,
    },
  ]
  return (
    <div className="deck-kpis">
      {kpis.map((k) => (
        <div className="deck-kpi" key={k.label}>
          <div className="kpi-name" title={k.description}>
            {k.label}
          </div>
          <div className="kpi-reading">
            <strong>{k.unit === '件' ? formatUnits(k.value,'') : formatNumber(k.value)}</strong>
            {k.value != null && <span>{k.unit}</span>}
          </div>
          <Sparkline values={k.values} />
        </div>
      ))}
    </div>
  )
}

export function Plot({
  label = materialLabel,
  data,
  countData,
  series,
  unit,
  share = false,
  stack = false,
  axisLabel,
  onFilter,
  tips,
}) {
  const wrap = useRef(null),
    gradientId = useId()
  const [width, resize] = useState(360),
    [hover, mark] = useState(null)
  useLayoutEffect(() => {
    const ro = new ResizeObserver(([entry]) =>
      resize(Math.max(180, entry.contentRect.width)),
    )
    ro.observe(wrap.current)
    return () => ro.disconnect()
  }, [])
  const reading = (key,i) => unit === '件' ? formatUnits(countData?.[key]?.[i] ?? data[key]?.[i], '') : formatNumber(data[key]?.[i])
  const trend = !stack
  const height = trend ? (width < 490 ? 230 : 289) : 107
  const floor = height - 20,
    ceiling = 14
  const bounds = months.map((_, i) =>
    series.map((k) => data[k]?.[i]).filter(Number.isFinite),
  )
  const high = share
    ? 100
    : Math.max(
        0,
        ...bounds.map((v) =>
          stack ? v.reduce((s, n) => s + Math.max(n, 0), 0) : Math.max(0, ...v),
        ),
      )
  const low = share
    ? 0
    : Math.min(
        0,
        ...bounds.map((v) =>
          stack ? v.reduce((s, n) => s + Math.min(n, 0), 0) : Math.min(0, ...v),
        ),
      )
  const fractions = trend ? [0, 0.25, 0.5, 0.75, 1] : [0, 0.5, 1]
  const ticks = fractions.map((t) => ({
    t,
    text: formatNumber(low + (high - low) * t) + (share ? '%' : ''),
  }))
  const left = Math.max(28, ...ticks.map((t) => t.text.length * 7 + 9)),
    right = 8
  const step = (width - left - right) / months.length
  const x = (i) => left + (i + 0.5) * step
  const y = (v) => floor - ((v - low) / (high - low || 1)) * (floor - ceiling)
  function leave() {
    mark(null)
    tips.hide()
  }
  function show(e, i, cat) {
    const total = sum(series.map((k) => data[k]?.[i]))
    const keys = cat ? [cat] : series
    const readings = keys
      .filter((k) => Number.isFinite(data[k]?.[i]))
      .map((k) => {
        const value = data[k][i]
        return (
          label(k) +
          '  ' +
          reading(k,i) +
          ' ' +
          unit +
          (total ? ' · ' + formatNumber((value / total) * 100) + '%' : '')
        )
      })
    if (!readings.length) {
      leave()
      return
    }
    mark(i)
    tips.show(e, months[i] + ' · FY27\n' + readings.join('\n'))
  }
  return (
    <div
      className={'chart-plot ' + (trend ? 'trend-plot' : 'mix-plot')}
      ref={wrap}
    >
      <svg
        width="100%"
        height={height}
        viewBox={'0 0 ' + width + ' ' + height}
        aria-label={axisLabel}
        onPointerLeave={leave}
        onBlur={leave}
      >
        {ticks.map(({ t, text }, i) => (
          <g key={t}>
            <line
              className="chart-grid"
              x1={left}
              x2={width - right}
              y1={floor - (floor - ceiling) * t}
              y2={floor - (floor - ceiling) * t}
            />
            <text
              x={left - 6}
              y={floor - (floor - ceiling) * t + 3}
              textAnchor="end"
            >
              {ticks[i - 1]?.text !== text && text}
            </text>
          </g>
        ))}
        {months.map((m, i) => (
          <g key={m}>
            {trend && (
              <line
                className="chart-grid vertical"
                x1={x(i)}
                x2={x(i)}
                y1={ceiling}
                y2={floor}
              />
            )}
            {(width > 490 || i % 3 === 0 || i === 11) && (
              <text x={x(i)} y={height - 3} textAnchor="middle">
                {m}
              </text>
            )}
          </g>
        ))}
        {trend ? (
          <>
            <defs>
              {series.map((cat) => (
                <linearGradient
                  key={cat}
                  id={gradientId + cat}
                  x1="0"
                  y1="0"
                  x2="0"
                  y2="1"
                >
                  <stop
                    offset="0%"
                    stopColor={chartColor(cat)}
                    stopOpacity=".08"
                  />
                  <stop
                    offset="100%"
                    stopColor={chartColor(cat)}
                    stopOpacity="0"
                  />
                </linearGradient>
              ))}
            </defs>
            {series.map((cat) => {
              const values = data[cat] || []
              const points = values.map((v, i) =>
                Number.isFinite(v) ? [x(i), y(v)] : null,
              )
              const runs = segments(points)
              return (
                <g
                  key={cat}
                  data-trace={cat}
                  style={{ color: chartColor(cat) }}
                >
                  {runs.map((run) => {
                    const first = run[0],
                      last = run.at(-1)
                    return (
                      <g key={first[0]}>
                        <path
                          d={
                            linePath(run) +
                            ' L' +
                            last[0] +
                            ' ' +
                            y(0) +
                            ' L' +
                            first[0] +
                            ' ' +
                            y(0) +
                            ' Z'
                          }
                          fill={'url(#' + gradientId + cat + ')'}
                        />
                        <path
                          className="trace"
                          d={linePath(run)}
                          pathLength="1"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.5"
                        />
                      </g>
                    )
                  })}
                  {points.map(
                    (p, i) =>
                      p && (
                        <circle
                          key={i}
                          data-series={cat}
                          data-month={months[i]}
                          data-value={values[i]}
                          cx={p[0]}
                          cy={p[1]}
                          r={i === hover ? 3.3 : 2.1}
                          className={
                            p === runs.at(-1)?.at(-1) ? 'end-point' : ''
                          }
                          fill="currentColor"
                        />
                      ),
                  )}
                </g>
              )
            })}
          </>
        ) : (
          months.map((m, i) => {
            const total = sum(series.map((k) => data[k]?.[i]))
            let above = 0,
              below = 0
            return (
              <g key={m}>
                {series.map((cat) => {
                  const v = data[cat]?.[i]
                  if (!Number.isFinite(v) || (share && (!(total > 0) || v < 0)))
                    return null
                  const size = share ? (v / total) * 100 : v,
                    start = v < 0 ? below : above
                  if (v < 0) below += size
                  else above += size
                  return (
                    <rect
                      key={cat}
                      className="stack-mark"
                      data-series={cat}
                      data-month={m}
                      data-value={v}
                      x={x(i) - step * 0.28}
                      y={Math.min(y(start), y(start + size))}
                      width={step * 0.56}
                      height={Math.abs(y(start + size) - y(start))}
                      fill={chartColor(cat)}
                      tabIndex={0}
                      role={onFilter ? 'button' : 'img'}
                      aria-label={
                        m +
                        ' · ' +
                        label(cat) +
                        ' · ' +
                        reading(cat,i) +
                        ' ' +
                        unit +
                        (total
                          ? ' · ' + formatNumber((v / total) * 100) + '%'
                          : '')
                      }
                      onPointerEnter={(e) => show(e, i, cat)}
                      onPointerMove={(e) => show(e, i, cat)}
                      onPointerLeave={leave}
                      onFocus={(e) => show(e, i, cat)}
                      onClick={
                        onFilter
                          ? () => {
                              leave()
                              onFilter(cat, i)
                            }
                          : undefined
                      }
                      onKeyDown={(e) => {
                        if (onFilter && ['Enter', ' '].includes(e.key)) {
                          e.preventDefault()
                          leave()
                          onFilter(cat, i)
                        }
                      }}
                    />
                  )
                })}
              </g>
            )
          })
        )}
        {hover !== null && (
          <line
            className="crosshair"
            x1={x(hover)}
            x2={x(hover)}
            y1={ceiling}
            y2={floor}
          />
        )}
        {trend &&
          months.map((m, i) => (
            <rect
              className="trend-hit"
              key={m}
              data-month={m}
              x={left + i * step}
              width={step}
              y={ceiling}
              height={floor - ceiling}
              fill="transparent"
              tabIndex={bounds[i].length ? 0 : -1}
              role="img"
              aria-label={
                m +
                ' · ' +
                series
                  .filter((k) => Number.isFinite(data[k]?.[i]))
                  .map((k) => label(k) + ' ' + reading(k,i) + ' ' + unit)
                  .join(' · ')
              }
              onPointerEnter={(e) => show(e, i)}
              onPointerMove={(e) => show(e, i)}
              onFocus={(e) => show(e, i)}
            />
          ))}
      </svg>
    </div>
  )
}
