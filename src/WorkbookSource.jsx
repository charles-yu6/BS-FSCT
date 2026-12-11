import React, { useEffect, useRef, useState } from 'react'

const rowsPerPage = 25
const columnsPerPage = 8
const nonnegativeInt = n => Number.isSafeInteger(n) && n >= 0

export function validSource(source) {
  return typeof source?.title === 'string' && Array.isArray(source.sheets) &&
    source.sheets.length > 0 && new Set(source.sheets.map(sheet => sheet?.id)).size === source.sheets.length &&
    source.sheets.every(sheet => typeof sheet?.id === 'string' && typeof sheet.name === 'string' &&
      nonnegativeInt(sheet.rows) && nonnegativeInt(sheet.columns) &&
      typeof sheet.file === 'string' && sheet.file.length > 0)
}

function columnLabel(number) {
  let result = ''
  for (let n = number; n > 0; n = Math.floor((n - 1) / 26)) {
    result = String.fromCharCode(65 + (n - 1) % 26) + result
  }
  return result
}

function loadSheet(cache, localFile, file) {
  if (!cache.has(file)) {
    const promise = localFile(file).then(payload => {
      if (!Array.isArray(payload?.rows)) throw Error('缺少原表行数据')
      return new Map(payload.rows.map(([row, cells]) =>
        [row, new Map(cells.map(([col, display, formula]) => [col, { display, formula }]))]))
    }).catch(error => {
      cache.delete(file)
      throw error
    })
    cache.set(file, promise)
  }
  return cache.get(file)
}

function Pager({ axis, page, pages, range, change }) {
  return (
    <div className="source-pager">
      <button type="button" aria-label={'上一页' + axis} disabled={!page} onClick={() => change(page - 1)}>‹</button>
      <span>{axis} {range}</span>
      <button type="button" aria-label={'下一页' + axis} disabled={page + 1 >= pages} onClick={() => change(page + 1)}>›</button>
    </div>
  )
}

function addressOf(text, sheet) {
  const match = /^([a-z]+)([1-9][0-9]*)$/i.exec(text.trim().replaceAll('$', ''))
  if (!match) return null
  const row = Number(match[2])
  const col = Array.from(match[1].toUpperCase()).reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0)
  return row <= sheet.rows && col <= sheet.columns ? { row, col } : null
}

function SourceGrid({ sheet, localFile, cache, initialAddress = '' }) {
  const initial = addressOf(initialAddress, sheet)
  const grid = useRef(null)
  const [data, setData] = useState(null)
  const [failure, fail] = useState('')
  const [attempt, retry] = useState(0)
  const [rowPage, setRowPage] = useState(() => initial ? Math.floor((initial.row - 1) / rowsPerPage) : 0)
  const [colPage, setColPage] = useState(() => initial ? Math.floor((initial.col - 1) / columnsPerPage) : 0)
  const [address, setAddress] = useState(initialAddress)
  const [locationError, locationFail] = useState(initialAddress && !initial ? '此坐标超出当前工作表范围。' : '')
  const [selected, select] = useState(initial)
  useEffect(() => {
    if (selected && data) grid.current?.querySelector('[data-selected]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [data, selected])
  useEffect(() => {
    let current = true
    fail('')
    loadSheet(cache, localFile, sheet.file).then(
      result => { if (current) setData(result) },
      error => { if (current) fail(error.message) },
    )
    return () => { current = false }
  }, [sheet.file, localFile, cache, attempt])
  const startRow = rowPage * rowsPerPage + 1
  const startCol = colPage * columnsPerPage + 1
  const endRow = Math.min(sheet.rows, startRow + rowsPerPage - 1)
  const endCol = Math.min(sheet.columns, startCol + columnsPerPage - 1)
  const visibleRows = Array.from({ length: endRow - startRow + 1 }, (_, i) => startRow + i)
  const visibleCols = Array.from({ length: endCol - startCol + 1 }, (_, i) => startCol + i)
  const cell = selected && data?.get(selected.row)?.get(selected.col)
  function jump(event) {
    event.preventDefault()
    const target = addressOf(address, sheet)
    if (!target) {
      locationFail('请输入本工作表范围内的单元格坐标。')
      return
    }
    const { row, col } = target
    setRowPage(Math.floor((row - 1) / rowsPerPage))
    setColPage(Math.floor((col - 1) / columnsPerPage))
    select({ row, col })
    locationFail('')
  }
  if (failure) return <p role="alert">原表读取失败 · {failure}　<button onClick={() => retry(n => n + 1)}>重试</button></p>
  if (!data) return <p role="status">正在读取「{sheet.name}」…</p>
  if (!sheet.rows || !sheet.columns) return <p>本工作表为空。</p>
  return (
    <>
      <div className="source-navigation">
        <Pager axis="行" page={rowPage} pages={Math.ceil(sheet.rows / rowsPerPage)}
          range={startRow + '–' + endRow + ' / ' + sheet.rows}
          change={page => { setRowPage(page); select(null) }} />
        <Pager axis="列" page={colPage} pages={Math.ceil(sheet.columns / columnsPerPage)}
          range={columnLabel(startCol) + '–' + columnLabel(endCol) + ' / ' + columnLabel(sheet.columns)}
          change={page => { setColPage(page); select(null) }} />
        <form onSubmit={jump}>
          <input aria-label="单元格坐标" placeholder="如 B12" value={address} onChange={e => setAddress(e.target.value)} />
          <button type="submit">定位</button>
        </form>
      </div>
      {locationError && <p role="alert">{locationError}</p>}
      {selected && <div className="source-cell-detail" aria-live="polite">
        <strong>{columnLabel(selected.col) + selected.row}</strong>
        <span>{cell?.display || (cell?.formula ? '原表未存计算值' : '空单元格')}</span>
        {cell?.formula && <code>{cell.formula}</code>}
      </div>}
      <div ref={grid} className="wb-scroll workbook-source-grid" tabIndex={0} role="region" aria-label={sheet.name + ' 原表网格'}>
        <table>
          <thead><tr><th scope="col">行</th>{visibleCols.map(col => <th key={col} scope="col">{columnLabel(col)}</th>)}</tr></thead>
          <tbody>{visibleRows.map(row => <tr key={row}>
            <th scope="row">{row}</th>
            {visibleCols.map(col => {
              const entry = data.get(row)?.get(col)
              return <td key={col} data-selected={selected?.row === row && selected?.col === col || undefined}>
                {entry && <button type="button" title={[entry.display, entry.formula].filter(Boolean).join('\n')}
                  onClick={() => select({ row, col })}>{entry.display || entry.formula}</button>}
              </td>
            })}
          </tr>)}</tbody>
        </table>
      </div>
    </>
  )
}

export function WorkbookSource({ source, localFile, cache, sheetId, address = '', selectSheet }) {
  const sheet = source.sheets.find(item => item.id === sheetId) ?? source.sheets.find(item => !item.hidden) ?? source.sheets[0]
  return (
    <section className="ledger-paper workbook-source">
      <div className="ledger-bar">
        <h2>{source.title}</h2>
        <label>工作表 <select value={sheet.id} onChange={e => selectSheet(e.target.value)}>
          {source.sheets.map(item => <option key={item.id} value={item.id}>{item.name}{item.hidden ? '（隐藏）' : ''}</option>)}
        </select></label>
      </div>
      <p>共 {source.sheets.length} 张工作表。行号、列标与单元格内容均对应原工作簿，点选单元格可查看完整值与公式。可运行的计划范围见「预测总表」样例说明。</p>
      <SourceGrid key={JSON.stringify([source.id, sheet.id, address])} {...{ sheet, localFile, cache }} initialAddress={address} />
    </section>
  )
}
