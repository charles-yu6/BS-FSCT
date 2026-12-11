import { ceilUnits } from './unit-count.js'
import React, { Fragment, useRef, useState } from 'react'
import { Boxes, ChevronDown, Filter, Plus } from 'lucide-react'
import { Dialog, Picker } from './controls'
import { format, missing, months, priceIssue, unitColumns } from './model'
import {
  currentUnits,
  rowFigures,
  monthTotals,
  visibleInput,
  cellOrigin,
  inputPatch,
  sumInputs,
} from './plan-view'

import { FinanceHeader, navigate } from './FinanceGrid'
const pending = ({ row }) => !row.bundleId && row.source?.role !== 'slot'
const showNumber = (value) =>
  missing(value)
    ? ''
    : Number.isFinite(Number(value))
      ? format(Number(value))
      : value

function CellEditor({
  row,
  col,
  value,
  label,
  updateRow,
  promotion = false,
  unit = false,
}) {
  const rsp = col === 0
  const letter = rsp
    ? 'E'
    : unit
      ? unitColumns[col - 1]
      : String.fromCharCode(70 + col)
  const issue = rsp ? priceIssue(row) : ''
  const visible = promotion ? (value ?? '') : visibleInput(row, letter, value)
  const filled =
    !promotion && visible !== '' && Number.isFinite(Number(visible))
  const why = issue || cellOrigin(row, letter)
  const tooltip =
    visible === '' || issue
      ? why
      : (promotion ? visible : showNumber(visible)) + ' · ' + why
  const Input = promotion ? 'textarea' : 'input'
  function write(next) {
    const field = unit ? 'inputUnits' : 'nso'
    const patch = rsp
      ? { rsp: next }
      : { [field]: row[field].map((v, i) => (i === col - 1 ? next : v)) }
    updateRow(row.id, inputPatch(row, letter, patch))
  }
  return (
    <td
      rowSpan={rsp ? 2 : undefined}
      data-quarter-start={col > 0 && (col - 1) % 3 === 0 || undefined}
      className={
        'editable' +
        (filled ? ' filled-number' : '') +
        (issue ? ' needs-price' : '') +
        (promotion ? ' promotion-text' : '')
      }
      title={tooltip}
    >
      <span aria-hidden="true" className="cell-value">
        {promotion ? visible : showNumber(visible)}
      </span>
      <Input
        data-col={col}
        aria-label={label}
        title={tooltip}
        rows={promotion ? 1 : undefined}
        type={
          promotion
            ? undefined
            : !missing(value) && !Number.isFinite(Number(value))
              ? 'text'
              : 'number'
        }
        step={promotion ? undefined : 'any'}
        value={visible}
        onFocus={(e) => e.target.select()}
        onChange={(e) => write(e.target.value)}
      />
    </td>
  )
}

function ProductRow({ entry, index, options, updateRow, choose, edit }) {
  const { row, raw, figures, bundle } = entry
  const gift = figures.giftOnly
  const quantityInput = gift || row.inputMode === 'units'
  const inputRow = gift ? { ...row, inputUnits: figures.units } : row
  const catalogSelection = /^(offer-row-|catalog-)/.test(row.bundleId)
  const name = catalogSelection ? bundle?.name : row.source?.name || bundle?.name || ''
  const retainedPrice = !gift && catalogSelection && !missing(bundle?.rsp) &&
    visibleInput(row, 'E', row.rsp) !== '' && Number(row.rsp) !== Number(bundle.rsp)
  const binding = row.source?.replication
  const state = bundle
    ? '已选机制 · ' +
      bundle.name +
      (binding?.id === bundle.id ? ' · ' + binding.basis : '')
    : binding?.status === 'ambiguous'
      ? '待映射 · 多个候选机制'
      : binding?.status === 'missing'
        ? '待映射 · 无匹配机制'
        : binding?.status === 'changed'
          ? '待映射 · RSP 已更改'
          : '待选机制'
  return (
    <>
      <tr
        data-plan-row={row.id}
        data-index={index}
        className="product-row nso-type"
      >
        <th scope="row" rowSpan={2} className="product-cell">
          <div className="product-name">
            <i
              className={'map-dot' + (bundle ? ' is-mapped' : '')}
              title={state}
              aria-label={state}
            />
            <Picker
              catalogKind={entry.kind}
              onSettings={()=>edit(row.id)}
              value={catalogSelection ? row.bundleId.split('@')[0] : row.bundleId}
              library={entry.kind === '单品' ? options.singles : options.bundles}
              displayName={name}
              title={(name || '选择产品') + ' · ' + state}
              label={(entry.kind==='单品' ? '选择单品' : '选择套组') + ' · ' + (name || '新计划')}
              onChange={(b) => choose(row.id, b)}
            />

          </div>
          <small className="row-origin">{entry.origin}</small>
          {gift && <small className="row-origin">POSM 小样 · 仅赠</small>}
          {retainedPrice && (
            <small className="row-origin">目录价 {showNumber(bundle.rsp)}，已保留你的 {showNumber(row.rsp)}</small>
          )}
        </th>
        {gift ? (
          <td rowSpan={2} className="gift-label" title="商品参考价，仅赠">
            <small>RRP 参考</small><br />{showNumber(bundle.components[0].price)}
          </td>
        ) : <CellEditor
          row={row}
          col={0}
          value={row.rsp}
          label={name + ' · RSP'}
          updateRow={updateRow}
        />}
        <th scope="row" className="metric-name">
          NSO
        </th>
        {months.map((m, i) =>
          quantityInput ? (
            <td
              key={m}
              data-nso-result={i} data-quarter-start={i % 3 === 0 || undefined}
              aria-label={name + ' · ' + m + ' NSO'}
              title={showNumber(figures.nso[i])}
            >
              {showNumber(figures.nso[i])}
            </td>
          ) : (
            <CellEditor
              key={m}
              row={row}
              col={i + 1}
              value={row.nso[i]}
              label={name + ' · ' + m + ' NSO'}
              updateRow={updateRow}
            />
          ),
        )}
        <td className="year-cell" data-year="nso">
          {showNumber(sumInputs(figures.nso))}
        </td>
        <td></td>
      </tr>
      <tr className="unit-row unit-type" data-unit-row={row.id}>
        <th scope="row" className={gift ? 'metric-name gift-label' : 'metric-name'}>
          {gift ? '赠送件数' : 'Unit'}
        </th>
        {months.map((m, i) =>
          quantityInput ? (
            <CellEditor
              key={m}
              row={inputRow}
              col={i + 1}
              value={inputRow.inputUnits[i]}
              label={name + ' · ' + m + (gift ? ' 赠送件数' : ' Unit')}
              updateRow={updateRow}
              unit
            />
          ) : (
            <td
              key={m}
              data-month={i} data-quarter-start={i % 3 === 0 || undefined}
              aria-label={name + ' · ' + m + ' Unit'}
              title={figures.units[i] == null ? '' : String(ceilUnits(raw[i]) ?? '')}
            >
              {showNumber(figures.units[i])}
            </td>
          ),
        )}
        <td></td>
        <td className="year-cell" data-year="units">
          {showNumber(ceilUnits(sumInputs(figures.rawUnits ?? figures.units)))}
        </td>
      </tr>
      <tr className="product-gap" aria-hidden="true"><td colSpan={17} /></tr>
    </>
  )
}

export function Plan({
  book,
  layout,
  section, options, historyControl, materialError,
  updateRow,
  addRow,
  removeRow,
  choose,
  children,
}) {
  const [onlyPending, filter] = useState(false)
  const [adding,setAdding]=useState(false)
  const [editId, edit] = useState(''),
    [confirmDelete, confirm] = useState(false)
  const scroll = useRef(null)
  const pendingCount = section.rows.filter(pending).length
  const results = currentUnits(book)
  const visibleRows = onlyPending ? section.rows.filter(pending) : section.rows
  const entries = visibleRows.map((entry) => {
    const raw = results.get(entry.row.id)
    const bundle = book.library.find(b => b.id === entry.row.bundleId)
    return { ...entry, raw, bundle, figures: rowFigures(entry.row, raw, bundle) }
  })
  const indices = new Map(book.rows.map((r, i) => [r.id, i + 1]))
  const groups = new Map()
  for (const entry of entries) {
    const added = entry.row.source?.dataset !== 'kol' && entry.row.source?.number >= 108
    const kind = (added ? '追加' : '') + entry.kind
    if (!groups.has(kind)) groups.set(kind, [])
    groups.get(kind).push(entry)
  }
  const active = book.rows.find((r) => r.id === editId)
  const close = () => {
    edit('')
    confirm(false)
  }
  function newPlan(kind) {
    setAdding(false)
    const slot = section.rows.find(
      (entry) => entry.kind===kind &&
        entry.row.source?.role === 'slot' &&
        !entry.row.bundleId &&
        missing(entry.row.rsp) &&
        entry.row.nso.every(missing),
    )
    const owner=(section.id==='kol' ? layout.sections.find(s=>s.id==='Y27 KOL') : layout.sections.find(s=>!(/kol|risk/i.test(s.id)))) || layout.sections[0]
    const id = slot?.row.id || addRow(section.name, undefined, owner?.id,kind)
    filter(false)
    requestAnimationFrame(() =>
      scroll.current
        ?.querySelector('[data-plan-row="' + CSS.escape(id) + '"] .pick')
        ?.focus(),
    )
  }
  const figures = entries.map((entry) => entry.figures)
  const byMonth = months.map((_, i) => monthTotals(figures, i))
  const gifts = figures.filter(f => f.giftOnly)
  return (
    <>
      {materialError && <p className="notice" role="status">{materialError}</p>}
      {adding && <Dialog title="添加计划行" onClose={()=>setAdding(false)}><div className="actions">
        {['套组','单品'].map(kind=><button key={kind} onClick={()=>newPlan(kind)}>{kind}</button>)}
      </div></Dialog>}
      <section
        className="account-sheet"
        id="account-sheet"
        role="tabpanel"
        aria-labelledby={section.id ? 'account-' + encodeURIComponent(section.id) : undefined}
      >
        <div className="sheet-toolbar">
          <div className="sheet-filter">
            {historyControl}
            <button
              className="filter-chip"
              aria-pressed={onlyPending}
              onClick={() => {
                filter(!onlyPending)
                scroll.current?.scrollTo(0, 0)
              }}
            >
              <Filter size={13} />
              待映射 <small>{pendingCount}</small>
            </button>
            <button className="inline-add" onClick={()=>setAdding(true)} disabled={!section.id}>
              <Plus size={14} />
              添加计划行
            </button>
          </div>
          {section.inputMode === 'units' && (
            <span className="input-direction">输入套数 · 运行后计算 NSO</span>
          )}
        </div>
        <div
          className="sheet-scroll"
          ref={scroll}
          aria-label={section.name + ' 计划表'}
          tabIndex={0}
        >
          <table className="finance-sheet" onKeyDown={navigate}>
            <FinanceHeader />
            <tbody>
              {!onlyPending && section.promotions.map(({row:promotion,name}) => (
                <tr className="promotion-row" key={promotion.id}>
                  <th scope="row">主推<small className="row-origin">{name} · {promotion.source?.number} 行</small></th>
                  <td colSpan={2}></td>
                  {months.map((m, i) => (
                    <CellEditor
                      key={m}
                      row={promotion}
                      col={i + 1}
                      value={promotion.nso[i]}
                      label={m + ' 主推'}
                      promotion
                      updateRow={updateRow}
                    />
                  ))}
                  <td></td>
                  <td></td>
                </tr>
              ))}
              {[...groups].map(([kind, items]) => (
                <Fragment key={kind}>
                  <tr className="group-row">
                    <th scope="rowgroup" colSpan={17}>
                      <span>
                        {kind}
                        <small>（{items.length}）</small>
                      </span>
                    </th>
                  </tr>
                  {items.map((entry) => (
                    <ProductRow
                      key={entry.row.id}
                      entry={entry}
                      index={indices.get(entry.row.id)}
                      options={options}
                      updateRow={updateRow}
                      choose={choose}
                      edit={edit}
                    />
                  ))}
                </Fragment>
              ))}
              {!entries.length && (
                <tr>
                  <td className="sheet-message">
                    {!section.id ? '暂无账号' : onlyPending ? '没有待映射的计划' : '暂无计划'}
                  </td>
                  <td colSpan={16}></td>
                </tr>
              )}
            </tbody>
            <tfoot>
              {[
                ['NSO', byMonth.map((v) => v.nso)],
                ['Unit', byMonth.map((v) => v.units)],
                ['赠送件数', months.map((_, i) => sumInputs(gifts.map(f => f.units[i])))],
              ].map(([metric, totals]) => (
                <tr
                  key={metric}
                  data-total-row={metric}
                  className={metric === 'NSO' ? 'nso-type' : 'unit-type'}
                >
                  <th scope="row">{metric === '赠送件数' ? '赠送件数合计' : metric + ' 合计'}</th>
                  <td colSpan={2}></td>
                  {totals.map((v, i) => (
                    <td key={i} data-total={i} data-quarter-start={i % 3 === 0 || undefined}>
                      {showNumber(metric === 'NSO' ? v : ceilUnits(v))}
                    </td>
                  ))}
                  <td data-year="nso">
                    {metric === 'NSO' ? showNumber(sumInputs(totals)) : ''}
                  </td>
                  <td data-year="units">
                    {metric !== 'NSO' ? showNumber(ceilUnits(sumInputs(totals))) : ''}
                  </td>
                </tr>
              ))}
            </tfoot>
          </table>
        </div>
      </section>
      <details className="catalog-fold">
        <summary>
          <Boxes size={15} />
          机制套装库 <small>{book.library.length}</small>
          <ChevronDown size={14} />
        </summary>
        {children}
      </details>
      {active && (
        <Dialog
          title={confirmDelete ? '移除计划行？' : '计划设置'}
          onClose={close}
        >
          {confirmDelete ? (
            <>
              <p>这行的计划输入将从总表移除。</p>
              <div className="actions end">
                <button onClick={() => confirm(false)}>取消</button>
                <button
                  className="danger"
                  onClick={() => {
                    removeRow(active.id)
                    close()
                  }}
                >
                  移除计划行
                </button>
              </div>
            </>
          ) : (
            <>
              <p>
                {active.source?.name ||
                  book.library.find((b) => b.id === active.bundleId)?.name ||
                  '新计划'}
              </p>
              {!active.source && section.id==='store' && (
                <label className="row-setting">
                  原账号
                  <select
                    value={
                      layout.sections.find((a) => a.memberIds.includes(active.id))?.name || section.name
                    }
                    onChange={(e) => {
                      const target = layout.sections.find(
                        (s) => s.name === e.target.value,
                      )
                      updateRow(active.id, {
                        account: target.name,
                        accountId: target.id,
                        inputMode: target.inputMode,
                        ...(target.inputMode === 'units' && !active.inputUnits
                          ? { inputUnits: months.map(() => '') }
                          : {}),
                      })
                    }}
                  >
                    {layout.sections.filter(a=>!(/kol|risk/i.test(a.id))).map((a) => (
                      <option key={a.name}>{a.name}</option>
                    ))}
                  </select>
                </label>
              )}
              <label className="row-setting">
                备注
                <input
                  value={active.memo}
                  onChange={(e) =>
                    updateRow(active.id, { memo: e.target.value })
                  }
                />
              </label>
              {!active.source && (
                <button className="delete-custom" onClick={() => confirm(true)}>
                  移除计划行
                </button>
              )}
            </>
          )}
        </Dialog>
      )}
    </>
  )
}
