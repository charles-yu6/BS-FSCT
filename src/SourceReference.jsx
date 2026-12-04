import React from 'react'
import { Dialog } from './controls'
import { format, isGiftSingle, missing, months, unitColumns } from './model'
import { cellOrigin, currentUnits, rowFigures } from './plan-view'

const display = (value) =>
  missing(value) ? '—' : typeof value === 'number' ? format(value) : value

export function SourceReference({ book, source, onClose }) {
  const rows = book.rows.filter((r) => r.source && (source==='kol' || r.source.channel!=='Risk'))
  const result = currentUnits(book)
  return (
    <Dialog title="对照源表（只读）" wide onClose={onClose}>
      <div className="reference-caption">
        {source === 'kol' ? 'KOL' : 'Store'} Product BB · {rows.length} 行
      </div>
      <div className="reference-scroll" tabIndex={0} aria-label="只读源表">
        <table className="reference-table">
          <thead>
            <tr>
              <th rowSpan={2}>行</th>
              {['账号', '分组', '产品 / 套组', 'RSP', '备注'].map((h) => (
                <th key={h} rowSpan={2}>
                  {h}
                </th>
              ))}
              <th colSpan={12}>NSO</th>
              <th rowSpan={2}>S</th>
              <th colSpan={12}>UNITS</th>
            </tr>
            <tr>
              {[...months, ...months].map((m, i) => (
                <th key={i}>{m}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const s = row.source
              const bundle = book.library.find(b => b.id === row.bundleId)
              const gift = isGiftSingle(bundle)
              const derived =
                gift || row.inputMode === 'units'
                  ? rowFigures(row, result.get(row.id), bundle)
                  : null
              return (
                <tr key={row.id} data-bb-row={s.number}>
                  <th scope="row">{s.number}</th>
                  {s.spans.B > 0 && <td rowSpan={s.spans.B}>{row.account}</td>}
                  {s.spans.C > 0 && <td rowSpan={s.spans.C}>{row.kind}</td>}
                  <td>{s.name}</td>
                  <td title={cellOrigin(row, 'E')}>{display(gift ? null : row.rsp)}</td>
                  <td>{row.memo}</td>
                  {row.nso.map((v, i) => {
                    const col = String.fromCharCode(71 + i)
                    const note = !gift && s.notes?.[col]
                    const value = derived ? derived.nso[i] : v
                    return (
                      <td
                        key={i}
                        data-month={i}
                        title={note || cellOrigin(row, col)}
                      >
                        {display(missing(value) && note ? note : value)}
                      </td>
                    )
                  })}
                  <td></td>
                  {months.map((m, i) => {
                    const note = !gift && s.notes?.[unitColumns[i]]
                    const value =
                      gift ? derived.units[i] : row.inputMode === 'units'
                        ? row.inputUnits[i]
                        : (s.referenceUnits?.[i] ?? result.get(row.id)?.[i])
                    const v = missing(value) && note ? note : value
                    return (
                      <td
                        className="result"
                        key={m}
                        title={note || (v == null ? '' : String(v))}
                      >
                        {display(v)}
                      </td>
                    )
                  })}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      {!rows.length && <p>当前工作区尚未导入源表。</p>}
    </Dialog>
  )
}
