import React from 'react'
import { months } from './model'

export function FinanceHeader({ annual = ['全年 NSO', '全年套数'], rspLabel = 'RSP' }) {
  const headers = ['产品 / 套组', rspLabel, '指标', ...months, ...annual]
  return (
    <>
      <colgroup>
        <col className="col-product" />
        <col className="col-rsp" />
        <col className="col-metric" />
        {months.map((m) => (
          <col key={m} />
        ))}
        {annual.map((h) => (
          <col key={h} className="col-annual" />
        ))}
      </colgroup>
      <thead>
        <tr className="quarter-head">
          <td />
          <td colSpan={2} />
          {[1, 2, 3, 4].map((q) => (
            <th key={q} scope="colgroup" colSpan={3}>
              Q{q}
            </th>
          ))}
          <td colSpan={annual.length} />
        </tr>
        <tr className="column-labels">
          {headers.map((h, i) => (
            <th
              scope="col"
              key={h}
              data-quarter-start={
                (i >= 3 && i < 15 && i % 3 === 0) || undefined
              }
            >
              {h}
            </th>
          ))}
        </tr>
      </thead>
    </>
  )
}

export function navigate(event, frozenEnd) {
  const cell = event.target
  if (
    cell.dataset.col == null ||
    event.nativeEvent.isComposing ||
    event.ctrlKey ||
    event.metaKey ||
    event.altKey
  )
    return
  const key = event.key
  if (
    ![
      'Enter',
      'Tab',
      'ArrowLeft',
      'ArrowRight',
      'ArrowUp',
      'ArrowDown',
    ].includes(key)
  )
    return
  const grid = event.currentTarget
  const row = cell.closest('tr')
  let next
  if (key === 'Tab') {
    const cells = [...grid.querySelectorAll('tbody [data-col]')]
    next = cells[cells.indexOf(cell) + (event.shiftKey ? -1 : 1)]
    if (!next) return
  } else if (key === 'ArrowLeft' || key === 'ArrowRight') {
    const inputRow = row.matches('.unit-row') ? row.previousElementSibling : row
    const paired = inputRow.nextElementSibling
    const selector =
      '[data-col="' +
      (Number(cell.dataset.col) + (key === 'ArrowLeft' ? -1 : 1)) +
      '"]'
    next =
      inputRow.querySelector(selector) ||
      (paired?.matches('.unit-row') && paired.querySelector(selector))
  } else {
    const cells = [
      ...grid.querySelectorAll('tbody [data-col="' + cell.dataset.col + '"]'),
    ]
    next =
      cells[
        cells.indexOf(cell) +
          (key === 'ArrowUp' || (key === 'Enter' && event.shiftKey) ? -1 : 1)
      ]
  }
  event.preventDefault()
  if (!next) return
  next.focus({ preventScroll: true })
  // Native focus scrolling can leave the target underneath a frozen header or product column.
  const scroller = grid.closest('.sheet-scroll'),
    rect = next.getBoundingClientRect()
  const frame = scroller.getBoundingClientRect(),
    pin = (frozenEnd || grid.tHead.rows[1].cells[0]).getBoundingClientRect()
  const bottom = grid.tFoot.rows[0].cells[0].getBoundingClientRect().top
  if (rect.left < pin.right) scroller.scrollLeft += rect.left - pin.right
  else if (rect.right > frame.right - 1)
    scroller.scrollLeft += rect.right - frame.right + 1
  if (rect.top < pin.bottom) scroller.scrollTop += rect.top - pin.bottom
  else if (rect.bottom > bottom) scroller.scrollTop += rect.bottom - bottom
}
