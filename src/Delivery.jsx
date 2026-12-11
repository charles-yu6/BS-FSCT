import { formatUnits } from './unit-count.js'
import { materialLabel } from './meeting-catalog'
import React, { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { layouts, sheetDisplayTotals, sheetDisplayValue, sum } from './delivery-model'

const integer = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 })
const cellWidth = (col) =>
  !col.label ? 16 : Math.max(64, Math.round(col.width * 7 + 8))
function cellText(value, col, sourceLabels) {
  if (value == null) return ''
  if (col.group?.metric === 'qty') return formatUnits(value, '')
  if (!sourceLabels && value === 0) return ''
  if (typeof value !== 'number') return sourceLabels ? value : materialLabel(value)
  const displayed =
    col.group?.metric === 'nso' && col.numberFormat?.includes('0,')
      ? value / 1000
      : value
  return Math.abs(displayed) < 0.5
    ? displayed.toLocaleString('en-US', { maximumSignificantDigits: 3 })
    : integer.format(displayed)
}
const quarterStart = (col) => col.indexes?.length === 1 && col.indexes[0] % 3 === 0
const rowHeight = 30,
  headerHeight = 82
export function Delivery({ name, model, target, sourceLabels = false, rawTitles = false }) {
  const spec = layouts[name],
    sheet = model.sheets[name]
  const side = useRef(null),
    view = useRef(null),
    posm2 = useRef(null)
  const [bounds, measure] = useState({ x: 0, y: 0, w: 1000, h: 600 })
  const [changes, setChanges] = useState(new Map())
  const [keyScroll, setKeyScroll] = useState(0)
  const totals = useMemo(() => sheetDisplayTotals(spec, sheet), [spec, sheet])
  const freeze = Number(spec.freeze.xSplit)
  const keys = spec.columns.slice(0, freeze)
  const keyWidth = keys.reduce((n, c) => n + cellWidth(c), 0)
  const frozenWidth = Math.min(
    keyWidth,
    Math.round(bounds.w * (bounds.w < 650 ? 0.48 : 0.6)),
  )
  const keyPixels = (col) =>
    bounds.w < 850 || col.i <= spec.skuIndex ? cellWidth(col)
      : cellWidth(col) * Math.max(0.78, frozenWidth / keyWidth)
  const isOpen = (id) => changes.get(id) ?? sheet.available.has(id)
  const allOpen = spec.bands.every((b) => isOpen(b.id))
  function toggle(id) {
    setChanges((prev) => new Map(prev).set(id, !isOpen(id)))
  }
  const columns = []
  let length = 0
  for (const c of spec.columns.slice(freeze)) {
    const collapsed = c.group && !isOpen(c.group.id)
    if (collapsed && c.i !== Math.max(freeze, c.group.id)) continue
    const width = collapsed ? 132 : cellWidth(c)
    columns.push({ ...c, start: length, width, collapsed })
    length += width
  }
  const win = columns.filter(
    (c) =>
      c.start + c.width >= bounds.x - 160 &&
      c.start <= bounds.x + bounds.w - frozenWidth + 160,
  )
  const bands = []
  for (const c of columns) {
    const last = bands.at(-1)
    if (last && last.group === c.group) last.width += c.width
    else bands.push({ group: c.group, start: c.start, width: c.width })
  }
  const totalRow = { row: spec.totalRow, keys: [], total: true }
  const rows = [totalRow, ...sheet.rows]
  const extras =
    name === 'POSM' ? model.items.filter((p) => p.category === 'POSM2') : []
  useLayoutEffect(() => {
    const el = view.current
    let frame
    function update() {
      frame = null
      measure({
        x: el.scrollLeft,
        y: el.scrollTop,
        w: el.clientWidth,
        h: el.clientHeight,
      })
    }
    function scroll() {
      if (!frame) frame = requestAnimationFrame(update)
    }
    const observer = new ResizeObserver(update)
    observer.observe(el)
    el.addEventListener('scroll', scroll, { passive: true })
    update()
    return () => {
      observer.disconnect()
      el.removeEventListener('scroll', scroll)
      cancelAnimationFrame(frame)
    }
  }, [])
  useLayoutEffect(() => {
    const scroller = side.current
    scroller.scrollLeft =
      (target || bounds.w < 650) && scroller.scrollWidth > scroller.clientWidth
        ? keys.slice(0, spec.skuIndex).reduce((n, c) => n + keyPixels(c), 0)
        : 0
    setKeyScroll(scroller.scrollLeft)
    if (!target) return
    if (target.category === 'POSM2') {
      posm2.current
        ?.querySelector('[data-highlight]')
        ?.scrollIntoView({ block: 'center' })
    } else {
      const i = rows.findIndex((r) => r.sku === target.sku)
      if (i >= 0) {
        view.current.scrollTop = Math.max(0, (i - 2) * rowHeight)
        view.current.scrollIntoView({ block: 'nearest' })
      }
    }
  }, [target, frozenWidth, sheet])
  const first = Math.max(
    0,
    Math.floor((bounds.y - headerHeight) / rowHeight) - 4,
  )
  const end = Math.min(
    rows.length,
    Math.ceil((bounds.y + bounds.h) / rowHeight) + 5,
  )
  const firstProduct = Math.max(1, first)
  function value(r, c) {
    return r.total
      ? c.i === spec.skuIndex
        ? 'TOTAL'
        : totals[c.i]
      : sheetDisplayValue(c, r)
  }
  function keyCells(r) {
    return keys.map((c) => {
      const v = r ? value(r, c) : c.label
      return (
        <span
          role={r ? 'gridcell' : 'columnheader'}
          key={c.i}
          className={
            'delivery-cell ' +
            (c.i <= spec.skuIndex ? 'code ' : '') +
            (typeof v === 'number' ? 'numeric' : '')
          }
          data-period={!r && c.indexes?.length === 1 || undefined}
          data-quarter-start={quarterStart(c) || undefined}
          data-raw={typeof v === 'number' ? String(v) : undefined}
          style={{ width: keyPixels(c) }}
          title={
            typeof v === 'number'
              // 件数悬停不重复单元格整数；rawTitles 仅供旧版把 title 当原始值通道。
              ? (rawTitles ? String(v) : undefined)
              : ((sourceLabels ? v : materialLabel(v)) ?? undefined)
          }
        >
          {r ? cellText(v, c, sourceLabels) : c.label}
        </span>
      )
    })
  }
  return (
    <>
      <div className="delivery-toolbar">
        <span>
          {spec.columns.length} 列 · 冻结前 {freeze} 列
        </span>
        <button
          onClick={() =>
            setChanges(new Map(spec.bands.map((b) => [b.id, !allOpen])))
          }
        >
          {allOpen ? '折叠全部' : '展开全部'}
        </button>
      </div>
      <div
        className="delivery-viewport"
        tabIndex={0}
        aria-label={name + ' 交付网格'}
        ref={view}
        role="grid"
        aria-rowcount={rows.length + 2}
        aria-colcount={spec.columns.length}
        data-product-count={sheet.rows.length}
      >
        <div
          className="delivery-canvas"
          style={{ width: frozenWidth + length, minWidth: '100%' }}
        >
          <div className="delivery-header" role="rowgroup">
            <div className="delivery-headrow" role="row">
              <div
                className="delivery-frozen band-key"
                style={{ width: frozenWidth }}
              >
                商品资料
              </div>
              {bands
                .filter(
                  (b) =>
                    b.start + b.width >= bounds.x - 180 &&
                    b.start < bounds.x + bounds.w,
                )
                .map(
                  (b) =>
                    b.group && (
                      <div
                        key={b.start}
                        className="band-label"
                        style={{
                          left: frozenWidth + b.start,
                          width: b.width,
                          paddingLeft: Math.max(0, bounds.x - b.start),
                        }}
                      >
                        <button
                          onClick={() => toggle(b.group.id)}
                          aria-expanded={isOpen(b.group.id)}
                          title={
                            b.group.title +
                            (b.group.supported ? '' : ' · 源表公式列 · 未接入')
                          }
                        >
                          {isOpen(b.group.id) ? (
                            <ChevronDown size={12} />
                          ) : (
                            <ChevronRight size={12} />
                          )}{' '}
                          {b.group.title}
                          {!b.group.supported && (
                            <small>源表公式列 · 未接入</small>
                          )}
                        </button>
                      </div>
                    ),
                )}
            </div>
            <div className="delivery-headrow metrics" role="row">
              <div
                className="delivery-frozen delivery-key-scroll"
                tabIndex={0}
                aria-label="左右滚动冻结列"
                ref={side}
                style={{ width: frozenWidth }}
                onScroll={(e) => setKeyScroll(e.currentTarget.scrollLeft)}
              >
                <div className="key-strip">{keyCells(null)}</div>
              </div>
              {win.map((c) => (
                <span
                  role="columnheader"
                  key={c.i}
                  data-period={!c.collapsed && c.indexes?.length === 1 || undefined}
                  data-quarter-start={!c.collapsed && quarterStart(c) || undefined}
                  className="delivery-cell abs"
                  style={{ left: frozenWidth + c.start, width: c.width }}
                >
                  {c.collapsed
                    ? !c.group.supported
                      ? '源表公式列 · 未接入'
                      : ''
                    : c.label}
                </span>
              ))}
            </div>
          </div>
          <div
            className="delivery-body"
            style={{ height: rows.length * rowHeight }}
          >
            {[totalRow, ...rows.slice(firstProduct, end)].map((r, j) => (
              <div
                className={'delivery-row' + (r.total ? ' total' : '')}
                key={r.row}
                role="row"
                data-source-row={r.row}
                data-highlight={
                  (target &&
                    target.sku === r.sku &&
                    target.category !== 'POSM2') ||
                  undefined
                }
                style={{ top: r.total ? 0 : (firstProduct + j - 1) * rowHeight }}
              >
                <div className="delivery-frozen" style={{ width: frozenWidth }}>
                  <div
                    className="key-strip"
                    style={{ transform: 'translateX(-' + keyScroll + 'px)' }}
                  >
                    {keyCells(r)}
                  </div>
                </div>
                {win.map((c) => {
                  const v = c.collapsed ? null : value(r, c)
                  return (
                    <span
                      key={c.i}
                      role="gridcell"
                      data-column={c.letter}
                      data-quarter-start={!c.collapsed && quarterStart(c) || undefined}
                      className="delivery-cell abs numeric"
                      data-raw={typeof v === 'number' ? String(v) : undefined}
                      style={{ left: frozenWidth + c.start, width: c.width }}
                      title={
                        typeof v === 'number'
                          ? (rawTitles ? String(v) : undefined)
                          : ((sourceLabels ? v : materialLabel(v)) ?? undefined)
                      }
                    >
                      {cellText(v, c, sourceLabels)}
                    </span>
                  )
                })}
              </div>
            ))}
          </div>
        </div>
      </div>
      {sheet.duplicates > 0 && (
        <p className="delivery-foot">
          {name === 'POSM' ? 'C64 / C65' : 'D24 / D29'}{' '}
          商家编码重复，按源表保留两行。计划合计按商家编码计一次。
        </p>
      )}
      {!!extras.length && (
        <section ref={posm2} className="delivery-extra">
          <h2>其他赠材 · 源表未交付</h2>
          <table>
            <thead>
              <tr>
                <th>商家编码</th>
                <th>品名</th>
                <th>FY27 件数</th>
              </tr>
            </thead>
            <tbody>
              {extras.map((p) => (
                <tr
                  key={p.sku}
                  data-highlight={
                    (target?.category === 'POSM2' && target.sku === p.sku) ||
                    undefined
                  }
                >
                  <td>{p.sku}</td>
                  <td>{p.name}</td>
                  <td>{formatUnits(sum(p.quantities),'')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </>
  )
}
