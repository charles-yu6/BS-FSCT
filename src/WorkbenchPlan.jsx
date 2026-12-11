import { ceilUnits, formatUnits } from './unit-count.js'
import React, { useEffect, useMemo, useRef, useState } from 'react'
import { months, format } from './model'
import { sum } from './delivery-model'
import {
  findRecipe,
  giftPlan,
  monthlyRow,
  planPrice,
  publishedBook,
} from './workbench-1125'
import { navigate } from './FinanceGrid'
import { Dialog } from './controls'

const number = (v) => (v == null ? '' : format(v))
// 已发布 Unit 只在显示时取千分位整数；合计先加原始值再向上取整。
const integer = (v) => (v == null ? '' : formatUnits(v))
const totalMetrics = [
  [
    'NSO Total',
    '千元',
    '当前渠道草稿中已选品、价格有效且本月通过校验的销售 NSO。',
  ],
  [
    'Unit Total',
    '套＋件',
    '当前渠道最近发布且仍匹配选品的销售量。套组按套、FG 单品按件，独立仅赠及套内组件不计入；先合计原数再向上取整。',
  ],
]
const totalsLabels = totalMetrics.map(
  ([label, unit]) => label + '（' + unit + '）',
)
const legacyMetrics = new Map([
  ['已核准 NSO 合计（千元）', totalsLabels[0]],
  ['草稿有效 NSO（千元）', totalsLabels[0]],
  ['正装 QTY 合计', totalsLabels[1]],
  ['已发布销售量（套＋件）', totalsLabels[1]],
  ['草稿仅赠单品（件）', '单品赠送件数合计'],
  ['Unit（已运行）', 'Unit'],
  ['已运行赠送件数', '赠送需求（件）'],
])
// 整表复制 / 回贴的列结构（与 Excel 往返一致）。
const sheetHeader = [
  '渠道',
  '计划编号',
  '账号',
  '计划 / 商品',
  '指标',
  'RSP（元）',
  ...months,
  '全年合计',
]
const tsv = (rows) =>
  rows.map((r) => r.map((v) => v ?? '').join('\t')).join('\r\n') + '\r\n'
const normalized = (value) => {
  const trimmed = value.trim()
  return /^\d{1,3}(,\d{3})+(\.\d+)?$/.test(trimmed)
    ? trimmed.replaceAll(',', '')
    : trimmed
}
const pasteError = (line, col, reason) =>
  new Error('粘贴第 ' + line + ' 行、第 ' + col + ' 列：' + reason)

function InputCell({
  m,
  i,
  field,
  label,
  row,
  plan,
  changedCell,
  invalid,
  onEdit,
}) {
  const v = row[field]?.[m]
  return (
    <td
      className={
        'editable' +
        (v != null ? ' filled-number' : '') +
        (changedCell ? ' changed' : '')
      }
      data-quarter-start={i % 3 === 0 || undefined}
    >
      <span aria-hidden="true" className="cell-value">
        {number(v)}
      </span>
      <input
        type="number"
        step={field === 'qty' ? 1 : 'any'}
        min="0"
        data-col={i + 1}
        data-row={row.id}
        data-month={m}
        aria-label={m + ' ' + label}
        aria-invalid={invalid || undefined}
        value={v ?? ''}
        onFocus={(e) => e.target.select()}
        onChange={(e) => {
          const raw = e.target.value
          if (!e.target.validity.valid) {
            e.target.reportValidity()
            return
          }
          const values = { ...row[field] }
          if (raw === '') delete values[m]
          else values[m] = Number(raw)
          const next = { ...row, [field]: values }
          if (field === 'inputNso' && raw !== '' && row.qtyMigration?.[m]) {
            next.qtyMigration = { ...row.qtyMigration }
            delete next.qtyMigration[m]
            if (!Object.keys(next.qtyMigration).length) delete next.qtyMigration
          }
          onEdit?.(row.id, m)
          plan(next)
        }}
      />
    </td>
  )
}

export function WorkbenchPlan({
  book,
  channel,
  projected,
  plan,
  applyRows,
  assign,
  addRow,
  openMob,
  accountTabs,
  inspect,
  jump,
  reference,
  runError,
  dataStamp,
  undoLog,
}) {
  const rows = book.plans[channel] ?? []
  const [pendingOnly, filter] = useState(false)
  const [expanded, expand] = useState(null)
  const [selection, setSelection] = useState(null)
  const [hint, setHint] = useState('')
  const [pasteStatus, setPasteStatus] = useState('')
  const [planError, setPlanError] = useState('')
  const [invalidCell, setInvalidCell] = useState(null)
  const [confirmUndo, setConfirmUndo] = useState(null)
  const [showHelp, setShowHelp] = useState(false)
  const [, bumpUndo] = useState(0)
  const drag = useRef(null)
  const scroller = useRef(null)
  const resolved = useMemo(
    () =>
      new Map(
        months.map((m) => [
          m,
          projected.blocks[m].filter(b=>b.channel===channel && !b.activityId).reduce((result,b)=>{
            const id=b.sourceRowId||b.id, previous=result.get(id)
            result.set(id,previous ? {...previous,n:previous.n+b.n} : b)
            return result
          },new Map()),
        ]),
      ),
    [projected, channel],
  )
  const pendingRows = useMemo(
    () =>
      new Set(
        rows
          .filter(
            (row) =>
              !row.ref ||
              (!row.inputNso || !Object.keys(row.inputNso).length
                ? monthlyRow(book, channel, row, months[0]).reasons.some(
                    (reason) => reason !== '本月规格比例未经确认',
                  )
                : Object.keys(row.inputNso).some(
                    (m) => monthlyRow(book, channel, row, m).reasons.length,
                  )) ||
              months.some((m) => resolved.get(m).get(row.id)?.reasons.length),
          )
          .map((row) => row.id),
      ),
    [book, channel, rows, resolved],
  )
  const pending = (row) => pendingRows.has(row.id)
  const qty = (r, m) => {
    if (!book.planRun?.at) return null
    const last = resolved.get(m).get(r.id)
    return last && last.ref === r.ref && !!last.gift === giftPlan(r)
      ? last.n
      : null
  }
  const collect = (fn) => months.map((m) => sum(rows.map((r) => fn(r, m))))
  const totals = [
    collect((r, m) => {
      const value = r.inputNso?.[m]
      if (giftPlan(r) || value == null || !(planPrice(book, r) > 0)) return null
      return monthlyRow(book, channel, r, m).reasons.length ? null : value
    }),
    collect((r, m) =>
      r.kind === 'bundle' || r.role === 'FG' ? qty(r, m) : null,
    ),
  ]
  const visible = pendingOnly ? rows.filter(pending) : rows
  const rowIndex = useMemo(() => new Map(rows.map((r, i) => [r.id, i])), [rows])
  const publishedRows = useMemo(
    () => new Map((publishedBook(book).plans[channel] ?? []).map((r) => [r.id, r])),
    [book, channel],
  )
  const amount = (r, m) => (giftPlan(r) ? r.qty?.[m] : r.inputNso?.[m]) ?? null
  const changedCell = (r, m) => {
    const pub = publishedRows.get(r.id)
    return amount(r, m) !== (pub ? amount(pub, m) : null)
  }
  function bounds() {
    if (!selection) return null
    const a = rowIndex.get(selection.anchor.id),
      b = rowIndex.get(selection.head.id)
    if (a == null || b == null) return null
    const l = months.indexOf(selection.anchor.m),
      r = months.indexOf(selection.head.m)
    if (l < 0 || r < 0) return null
    return {
      top: Math.min(a, b),
      bottom: Math.max(a, b),
      left: Math.min(l, r),
      right: Math.max(l, r),
    }
  }
  function rangeName(b) {
    return (
      channel +
      ' · ' +
      (rows[b.top].name || '待选品') +
      (b.bottom > b.top ? ' 至 ' + (rows[b.bottom].name || '待选品') : '') +
      ' · ' +
      months[b.left] +
      (b.right > b.left ? ' 至 ' + months[b.right] : '')
    )
  }
  const sel = bounds()
  // 选区高亮直接刷 DOM，避免拖拽时整表重渲染。
  useEffect(() => {
    const node = scroller.current
    if (!node) return
    for (const el of node.querySelectorAll('.inrange'))
      el.classList.remove('inrange')
    if (!sel) return
    for (let ri = sel.top; ri <= sel.bottom; ri++) {
      const id = rows[ri]?.id
      if (!id) continue
      for (let mi = sel.left; mi <= sel.right; mi++)
        node
          .querySelector(
            'input[data-row="' +
              CSS.escape(id) +
              '"][data-month="' +
              months[mi] +
              '"]',
          )
          ?.closest('td')
          ?.classList.add('inrange')
    }
  })
  useEffect(() => {
    setPlanError('')
    setInvalidCell(null)
    setSelection(null)
    setPasteStatus('')
    setHint('')
  }, [book.planRun?.at, dataStamp])
  // 运行失败后定位到出错单元格。
  useEffect(() => {
    if (!runError || runError.channel !== channel) return
    setPlanError(runError.message || '')
    if (!runError.rowId) return
    setInvalidCell({ id: runError.rowId, m: runError.month })
    const input = scroller.current?.querySelector(
      'input[data-row="' +
        CSS.escape(runError.rowId) +
        '"][data-month="' +
        runError.month +
        '"]',
    )
    input?.focus()
    input?.select()
  }, [runError, channel])
  useEffect(() => {
    function end() {
      drag.current = null
    }
    window.addEventListener('pointerup', end)
    window.addEventListener('pointercancel', end)
    return () => {
      window.removeEventListener('pointerup', end)
      window.removeEventListener('pointercancel', end)
    }
  }, [])
  useEffect(() => {
    if (pendingOnly) setSelection(null)
  }, [pendingOnly])

  const coordOf = (input) => ({ id: input.dataset.row, m: input.dataset.month })
  function onKeyDown(e) {
    if (e.nativeEvent.isComposing) return
    const input = e.target.closest?.('input[data-row]')
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'a') {
      if (!input) return
      e.preventDefault()
      if (pendingOnly) return
      const editable = rows.filter((r) => r.ref)
      if (!editable.length) return
      setSelection({
        anchor: { id: editable[0].id, m: months[0] },
        head: { id: editable[editable.length - 1].id, m: months[11] },
      })
      setHint('')
      return
    }
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
      if (!input) return
      e.preventDefault()
      undoPaste()
      return
    }
    if (e.key === 'Escape') {
      if (selection) {
        e.preventDefault()
        setSelection(null)
        scroller.current?.focus()
      }
      return
    }
    if (!input) return
    const shift =
      e.shiftKey &&
      ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Enter'].includes(
        e.key,
      )
    const before = document.activeElement
    navigate(e, scroller.current.querySelector('.annual-head .metric-name'))
    const after = document.activeElement
    if (!pendingOnly && after !== before && after?.dataset?.row) {
      const p = { id: after.dataset.row, m: after.dataset.month }
      setSelection((s) =>
        shift && s ? { ...s, head: p } : { anchor: p, head: p },
      )
      setHint('')
    }
  }
  function onPointerDown(e) {
    if (pendingOnly) return
    const input = e.target.closest?.('input[data-row]')
    if (input) {
      e.preventDefault()
      const p = coordOf(input)
      setSelection((s) =>
        e.shiftKey && s ? { ...s, head: p } : { anchor: p, head: p },
      )
      setHint('')
      input.focus({ preventScroll: true })
      input.select()
      drag.current = e.pointerId
      return
    }
    const cellEl = e.target.closest?.('[data-ro]')
    if (cellEl && scroller.current?.contains(cellEl)) {
      e.preventDefault()
      setSelection(null)
      setHint(cellEl.dataset.ro + '（只读）')
      scroller.current?.focus()
    }
  }
  function onPointerMove(e) {
    if (drag.current == null) return
    const el = document.elementFromPoint(e.clientX, e.clientY)
    const input = el?.closest?.('input[data-row]')
    if (!input || !scroller.current?.contains(input)) return
    const p = coordOf(input)
    setSelection((s) => (s ? { ...s, head: p } : { anchor: p, head: p }))
    input.focus({ preventScroll: true })
  }
  function endDrag() {
    drag.current = null
  }

  function selectionTSV() {
    const b = bounds()
    if (!b) return ''
    return tsv(
      rows
        .slice(b.top, b.bottom + 1)
        .map((r) => months.slice(b.left, b.right + 1).map((m) => amount(r, m))),
    )
  }
  function rowRsp(r) {
    if (giftPlan(r))
      return book.products.find((p) => p.id === r.ref)?.rrp ?? null
    const recipe = r.kind === 'bundle' ? findRecipe(book, r.ref) : null
    return r.kind === 'bundle' && !recipe ? r.rsp : planPrice(book, r)
  }
  function wholeRows() {
    const output = [sheetHeader]
    for (const r of rows) {
      const prefix = [channel, r.id, r.account || '', r.name || '待选品']
      const raw = months.map((m) => amount(r, m))
      const live = months.map((m) => qty(r, m))
      const rsp = rowRsp(r)
      output.push([
        ...prefix,
        giftPlan(r) ? '赠送件数（件）' : 'NSO（千元）',
        rsp,
        ...(giftPlan(r) ? raw.map(ceilUnits) : raw),
        giftPlan(r) ? ceilUnits(sum(raw)) : sum(raw),
      ])
      output.push([
        ...prefix,
        giftPlan(r) ? '赠送需求（件）' : 'Unit',
        rsp,
        ...live.map(ceilUnits),
        ceilUnits(sum(live)),
      ])
    }
    totalsLabels.forEach((label, i) => {
      const values = totals[i]
      output.push([channel, '', '', '', label, '', ...(i ? values.map(ceilUnits) : values), i ? ceilUnits(sum(values)) : sum(values)])
    })
    return output
  }
  function onCopy(e) {
    if (pendingOnly || !bounds() || !e.target.closest?.('input[data-row]'))
      return
    e.clipboardData.setData('text/plain', selectionTSV())
    e.preventDefault()
    setPlanError('')
    setPasteStatus('已复制输入选区 · ' + rangeName(bounds()))
  }
  async function copyTable(whole) {
    const data = whole ? tsv(wholeRows()) : selectionTSV()
    if (!data) return
    try {
      await navigator.clipboard.writeText(data)
      setPlanError('')
      setPasteStatus(
        whole
          ? '已复制 ' + channel + ' 整表，含表头、Unit 和合计。'
          : '已复制输入选区 · ' + rangeName(bounds()),
      )
    } catch {
      setPasteStatus('')
      setPlanError('浏览器未允许复制。可选中输入区后按系统复制快捷键。')
    }
  }

  function stagedChange(r, m, raw, line, col) {
    const value = normalized(raw),
      gift = giftPlan(r)
    let err = ''
    if (value !== '') {
      const num = Number(value)
      if (
        !/^\d+(?:\.\d+)?$/.test(value) ||
        !Number.isFinite(num) ||
        (gift && !Number.isSafeInteger(num))
      )
        err = gift ? '请输入 0 或正整件数。' : '请输入 0 或正数，单位为千元。'
    }
    if (err)
      throw Object.assign(
        pasteError(line, col, (r.name || '待选品') + ' / ' + m + '，' + err),
        { id: r.id, m },
      )
    if (!r.ref) {
      if (value !== '')
        throw pasteError(
          line,
          col,
          (r.name || '待选品') + ' / ' + m + ' 尚未选品。',
        )
      return null
    }
    return {
      id: r.id,
      m,
      before: amount(r, m),
      migration: r.qtyMigration?.[m],
      after: value === '' ? null : Number(value),
    }
  }
  function inputPaste(matrix, origin) {
    const width = matrix[0].length,
      changes = []
    for (const [i, row] of matrix.entries()) {
      const r = rows[origin.row + i]
      if (!r) throw pasteError(i + 1, 1, '超出 ' + channel + ' 最后一行计划。')
      if (row.length !== width)
        throw pasteError(
          i + 1,
          Math.min(row.length, width) + 1,
          (r.name || '待选品') + ' 的列数与首行不一致。',
        )
      if (!r.ref)
        throw pasteError(i + 1, 1, (r.name || '待选品') + ' 尚未选品。')
      row.forEach((v, j) => {
        const mi = origin.m + j
        if (mi > 11)
          throw pasteError(i + 1, j + 1, (r.name || '待选品') + ' 超出 12 月。')
        changes.push(stagedChange(r, months[mi], v, i + 1, j + 1))
      })
    }
    return {
      changes,
      area: {
        top: origin.row,
        bottom: origin.row + matrix.length - 1,
        left: origin.m,
        right: origin.m + width - 1,
      },
    }
  }
  function fullPaste(matrix) {
    const expected = wholeRows(),
      width = sheetHeader.length,
      keys = new Map(expected.slice(1).map((r) => [r[1] + '|' + r[4], r]))
    const changes = [],
      seen = new Set()
    for (let j = 0; j < Math.max(width, matrix[0].length); j++)
      if (matrix[0][j] !== sheetHeader[j])
        throw pasteError(
          1,
          j + 1,
          '应为 ' + (sheetHeader[j] ?? '表格结束') + '，请保留整表表头。',
        )
    for (let i = 1; i < matrix.length; i++) {
      const row = matrix[i],
        line = i + 1
      if (row.length !== width)
        throw pasteError(
          line,
          Math.min(row.length, width) + 1,
          '整表每行须保留 ' + width + ' 列。',
        )
      if (row[0] !== channel)
        throw pasteError(
          line,
          1,
          '当前为 ' + channel + '，表内渠道为 ' + row[0] + '。',
        )
      const metric = legacyMetrics.get(row[4]) ?? row[4]
      const key = row[1] + '|' + metric
      // Old copies have a third, read-only gift subtotal with no plan identity.
      const ref =
        key === '|单品赠送件数合计'
          ? [channel, '', '', '', metric, '']
          : keys.get(key)
      if (!ref)
        throw pasteError(
          line,
          rows.some((x) => x.id === row[1]) || !row[1] ? 5 : 2,
          '未识别的计划编号或指标 ' + row[1] + ' / ' + row[4] + '。',
        )
      if (seen.has(key))
        throw pasteError(line, 2, '重复的 ' + row[1] + ' / ' + row[4] + '。')
      seen.add(key)
      for (const j of [2, 3, 5]) {
        const matches =
          j === 5 && ref[j] != null && ref[j] !== ''
            ? normalized(row[j]) !== '' && Number(normalized(row[j])) === ref[j]
            : row[j] === String(ref[j] ?? '')
        if (!matches)
          throw pasteError(
            line,
            j + 1,
            sheetHeader[j] + ' 与 ' + (ref[1] || ref[4]) + ' 不匹配。',
          )
      }
      if (!['NSO（千元）', '赠送件数（件）'].includes(row[4])) continue
      const r = rows.find((x) => x.id === row[1])
      for (const [mi, m] of months.entries()) {
        const change = stagedChange(r, m, row[6 + mi], line, 7 + mi)
        if (change) changes.push(change)
      }
    }
    for (const [, ref] of keys)
      if (!seen.has(ref[1] + '|' + ref[4]))
        throw pasteError(
          matrix.length + 1,
          2,
          '缺少 ' + (ref[1] || channel) + ' / ' + ref[4] + ' 行。',
        )
    return {
      changes,
      area: { top: 0, bottom: rows.length - 1, left: 0, right: 11 },
    }
  }
  // 先把整次修改落到行数据，再一次保存；任一校验失败整次不写入。
  function writeChanges(changes, field) {
    const byRow = new Map()
    for (const c of changes) {
      if (!byRow.has(c.id)) byRow.set(c.id, [])
      byRow.get(c.id).push(c)
    }
    return rows.map((r) => {
      const cs = byRow.get(r.id)
      if (!cs) return r
      const gift = giftPlan(r),
        key = gift ? 'qty' : 'inputNso'
      const values = { ...r[key] }
      let migration = r.qtyMigration
      for (const c of cs) {
        const v = c[field]
        if (v == null) delete values[c.m]
        else values[c.m] = v
        if (!gift && field === 'before' && c.migration)
          migration = { ...migration, [c.m]: c.migration }
        if (
          !gift &&
          field === 'after' &&
          v != null &&
          migration?.[c.m] != null
        ) {
          migration = { ...migration }
          delete migration[c.m]
        }
      }
      const next = { ...r, [key]: values }
      if (migration !== r.qtyMigration) {
        if (migration && Object.keys(migration).length)
          next.qtyMigration = migration
        else delete next.qtyMigration
      }
      return next
    })
  }
  function focusCell(ri, mi) {
    const id = rows[ri]?.id
    if (!id) return
    const input = scroller.current?.querySelector(
      'input[data-row="' +
        CSS.escape(id) +
        '"][data-month="' +
        months[mi] +
        '"]',
    )
    input?.focus({ preventScroll: true })
    input?.select()
  }
  function pasteText(text, input) {
    const textLF = text
      .replace(/^\uFEFF/, '')
      .replace(/\r\n?/g, '\n')
      .replace(/\n$/, '')
    const matrix = textLF.split('\n').map((row) => row.split('\t')),
      whole = matrix[0][0] === '渠道'
    if (!whole && !input && !bounds())
      throw new Error(
        (hint.endsWith('（只读）') ? hint + '。' : '') +
          '请选择接收数据的可录入月份格。',
      )
    const b = bounds(),
      position = b
        ? { row: b.top, m: b.left }
        : input
          ? {
              row: rowIndex.get(input.dataset.row),
              m: months.indexOf(input.dataset.month),
            }
          : null
    if (!whole && (position.row == null || position.m < 0))
      throw new Error('请选择接收数据的可录入月份格。')
    const { changes, area } = whole
      ? fullPaste(matrix)
      : inputPaste(matrix, position)
    setInvalidCell(null)
    const diff = changes.filter(
      (c) => String(c.before ?? '') !== String(c.after ?? ''),
    )
    if (!diff.length) {
      setPlanError('')
      setPasteStatus('输入值无变化。')
      return
    }
    if (!applyRows(writeChanges(diff, 'after'))) return
    undoLog.current[channel].push({ changes: diff, area })
    bumpUndo((t) => t + 1)
    setSelection({
      anchor: { id: rows[area.top].id, m: months[area.left] },
      head: { id: rows[area.bottom].id, m: months[area.right] },
    })
    requestAnimationFrame(() => focusCell(area.top, area.left))
    setPlanError('')
    setPasteStatus(
      (whole ? '整表按计划编号与月份回填' : '粘贴选区') +
        ' · ' +
        diff.length +
        ' 格已改，其中 ' +
        diff.filter((c) => c.before != null).length +
        ' 格覆盖已有值。',
    )
  }
  function onPaste(e) {
    if (pendingOnly) {
      e.preventDefault()
      setPasteStatus('')
      setPlanError('关闭「待核准」筛选后再粘贴。')
      return
    }
    if (!e.clipboardData) return
    e.preventDefault()
    try {
      if (!Array.from(e.clipboardData.types).includes('text/plain'))
        throw new Error('剪贴板中没有可识别的表格文本。')
      pasteText(
        e.clipboardData.getData('text/plain'),
        e.target.closest?.('input[data-row]'),
      )
    } catch (err) {
      setPasteStatus('')
      setPlanError(err.message + ' 整次未写入。')
      if (err.id) {
        setInvalidCell({ id: err.id, m: err.m })
        const cell = scroller.current?.querySelector(
          'input[data-row="' +
            CSS.escape(err.id) +
            '"][data-month="' +
            err.m +
            '"]',
        )
        cell?.focus()
        cell?.select()
      }
    }
  }
  function undoPaste(overwrite = false) {
    const log = undoLog.current[channel],
      last = log[log.length - 1]
    if (!last) return
    const conflict = last.changes.find((c) => {
      const r = rows.find((x) => x.id === c.id)
      return !r || String(amount(r, c.m) ?? '') !== String(c.after ?? '')
    })
    if (conflict && !overwrite) {
      setConfirmUndo({ last, conflict })
      return
    }
    if (!applyRows(writeChanges(last.changes, 'before'))) return
    log.pop()
    bumpUndo((t) => t + 1)
    setConfirmUndo(null)
    setSelection({
      anchor: { id: rows[last.area.top].id, m: months[last.area.left] },
      head: { id: rows[last.area.bottom].id, m: months[last.area.right] },
    })
    requestAnimationFrame(() => focusCell(last.area.top, last.area.left))
    setPasteStatus('已撤销整次粘贴 · 恢复 ' + last.changes.length + ' 格。')
  }
  const undoCount = undoLog.current[channel].length
  return (
    <section
      className="account-sheet"
      id="account-sheet"
      role="tabpanel"
      aria-labelledby={'account-' + channel}
    >
      <div className="plan-toolbar">
        {accountTabs}
        <button type="button" onClick={openMob}>渠道 MOB 分配</button>
        <button
          className="add-plan"
          aria-label={'添加计划 · ' + channel}
          onClick={() => {
            filter(false)
            addRow()
          }}
        >
          ＋ 添加计划
        </button>
      </div>
      <div
        className="sheet-scroll"
        tabIndex={0}
        aria-label={channel + ' 计划表'}
        ref={scroller}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onCopy={onCopy}
        onPaste={onPaste}
      >
        <table className="finance-sheet" onKeyDown={onKeyDown}>
          <colgroup>
            <col className="col-product" />
            <col className="col-rsp" />
            <col className="col-metric" />
            {months.map((m) => (
              <col key={m} />
            ))}
            <col className="col-annual" />
          </colgroup>
          <thead>
            <tr className="annual-head">
              <th rowSpan={2} scope="col">
                计划 / 商品
              </th>
              <th rowSpan={2} className="rsp-cell" scope="col">
                RSP<small>元</small>
              </th>
              <th rowSpan={2} className="metric-name" scope="col">
                指标
              </th>
              {[1, 2, 3, 4].map((q) => (
                <th key={q} colSpan={3} scope="colgroup">
                  Q{q}
                </th>
              ))}
              <th rowSpan={2} scope="col">
                全年合计
              </th>
            </tr>
            <tr className="annual-months">
              {months.map((m, i) => (
                <th key={m} scope="col">
                  {i + 1}月
                </th>
              ))}
            </tr>
          </thead>
          {visible.map((r) => {
            const gift = giftPlan(r),
              bundle = r.kind === 'bundle'
            const field = gift ? 'qty' : 'inputNso'
            const raw = months.map((m) => amount(r, m))
            const quantities = months.map((m) => qty(r, m))
            const type = gift ? r.role + ' 仅赠' : bundle ? '套组' : '单品'
            return (
              <tbody key={r.id} data-plan={r.id}>
                <tr className="product-row nso-type">
                  <th rowSpan={2} scope="row" className="product-cell">
                    <button
                      className="plan-link"
                      aria-expanded={r.ref ? expanded === r.id : undefined}
                      aria-label={
                        r.ref
                          ? undefined
                          : '计划行选品 · ' + (r.name || '待选品')
                      }
                      onClick={() =>
                        r.ref
                          ? expand(expanded === r.id ? null : r.id)
                          : assign(r)
                      }
                    >
                      {r.name || '选择商品'}
                    </button>
                    <small>
                      {[r.account, type, pending(r) ? '待核准' : '']
                        .filter(Boolean)
                        .join(' · ')}
                    </small>
                  </th>
                  <td rowSpan={2} className="rsp-cell">
                    {gift && <small>RRP 参考</small>}
                    {number(rowRsp(r))}
                  </td>
                  <th scope="row" className="metric-name">
                    {gift ? '赠送件数' : 'NSO'}{' '}
                    <small>{gift ? '件' : '千元'}</small>
                  </th>
                  {months.map((m, i) => (
                    <InputCell
                      key={m}
                      {...{ m, i, field, row: r, plan }}
                      label={gift ? '赠送件数' : 'NSO（千元）'}
                      changedCell={changedCell(r, m)}
                      invalid={invalidCell?.id === r.id && invalidCell?.m === m}
                      onEdit={() => setInvalidCell(null)}
                    />
                  ))}
                  <td
                    className="year-cell"
                    data-ro={r.name + ' · 全年输入合计'}
                  >
                    {gift ? integer(sum(raw)) : number(sum(raw))}
                  </td>
                </tr>
                <tr className="unit-row unit-type">
                  <th scope="row" className="metric-name">
                    {gift ? '赠送需求' : 'Unit'}{' '}
                    <small>{bundle ? '套' : '件'}</small>
                  </th>
                  {months.map((m, i) => (
                    <td
                      key={m}
                      title={ceilUnits(quantities[i]) ?? ''}
                      data-ro={r.name + ' · ' + m + ' 结果'}
                      aria-label={
                        m + (gift ? ' 已运行赠送需求' : ' 已发布销售量')
                      }
                    >
                      {integer(quantities[i])}
                    </td>
                  ))}
                  <td
                    className="year-cell"
                    title={ceilUnits(sum(quantities)) ?? ''}
                    data-ro={r.name + ' · 全年已运行合计'}
                  >
                    {integer(sum(quantities))}
                  </td>
                </tr>
                {expanded === r.id && (
                  <tr className="ledger-inline">
                    <td colSpan={16}>
                      <div>
                        <span>预算场景 {r.scenario === 'extra' ? 'Extra' : 'Base'}</span>
                        {r.sourceAccount && (
                          <span>来源账号 {r.sourceAccount}</span>
                        )}
                        {r.row && (
                          <span>
                            框架 {r.row} · {r.label}
                          </span>
                        )}
                        <button onClick={() => inspect(r)}>
                          {bundle ? '查看机制' : '商品卡'}
                        </button>
                        <button
                          aria-label={'计划行选品 · ' + r.name}
                          onClick={() => assign(r)}
                        >
                          更换{bundle ? '机制' : '商品'}
                        </button>
                        <button onClick={() => jump(r)}>查看分月明细</button>
                      </div>
                    </td>
                  </tr>
                )}
              </tbody>
            )
          })}
          {!visible.length && (
            <tbody>
              <tr>
                <td colSpan={16}>
                  <div className="ledger-inline-empty">
                    {pendingOnly ? '没有待核准计划。' : '暂无计划。'}
                    {pendingOnly && (
                      <button onClick={() => filter(false)}>查看全部</button>
                    )}
                  </div>
                </td>
              </tr>
            </tbody>
          )}
          <tfoot>
            {totals.map((series, i) => (
              <tr key={i}>
                <th
                  scope="row"
                  colSpan={3}
                  className="total-caption"
                  title={totalMetrics[i][2]}
                >
                  <span>
                    {totalMetrics[i][0]} <small>{totalMetrics[i][1]}</small>
                  </span>
                </th>
                {[...series, sum(series)].map((value, j) => (
                  <td
                    key={j}
                    data-ro={
                      totalsLabels[i] + ' · ' + (months[j] || '全年合计')
                    }
                  >
                    {(i === 0 ? number : integer)(value)}
                  </td>
                ))}
              </tr>
            ))}
          </tfoot>
        </table>
      </div>
      <div className="sheet-pastebar">
        <div className="paste-statuses">
          <span className="range-info">
            {hint || (sel ? rangeName(sel) : '')}
          </span>
          <span className="paste-status" role="status">
            {pasteStatus}
          </span>
          {planError && (
            <span className="plan-error" role="alert">
              {planError}
            </span>
          )}
        </div>
        <div className="paste-tools">
          <button
            type="button"
            className="icon-btn grid-help"
            aria-label="粘贴格式帮助"
            title="Excel 粘贴格式"
            onClick={() => setShowHelp(true)}
          >
            ?
          </button>
          <button type="button" onClick={() => copyTable(true)}>
            复制整表
          </button>
          {sel && (sel.top !== sel.bottom || sel.left !== sel.right) && (
            <button type="button" onClick={() => copyTable(false)}>
              复制选区
            </button>
          )}
          {undoCount > 0 && (
            <button type="button" onClick={() => undoPaste()}>
              撤销粘贴
            </button>
          )}
        </div>
      </div>
      <details className="plan-options">
        <summary>计划工具 · FY27</summary>
        <div>
          <button
            aria-pressed={pendingOnly}
            onClick={() => filter(!pendingOnly)}
          >
            待核准 {pendingRows.size}
          </button>
          <details>
            <summary>合计口径</summary>
            {totalMetrics.map(([label, unit, desc]) => (
              <p key={label}>
                {label}（{unit}） · {desc}
              </p>
            ))}
          </details>
          {reference && <button onClick={reference}>框架源值与目标</button>}
        </div>
      </details>
      {showHelp && (
        <Dialog title="Excel 粘贴格式" onClose={() => setShowHelp(false)}>
          <div className="wb-editor">
            <p>
              <b>输入选区</b>
              　每行对应一个计划，每列对应一个月。空白会清空对应格，0 保留为零。
            </p>
            <p>
              <b>整表回贴</b>　保留表头、计划编号和指标；只回填月份输入格。
            </p>
          </div>
        </Dialog>
      )}
      {confirmUndo && (
        <Dialog title="撤销整次粘贴？" onClose={() => setConfirmUndo(null)}>
          <div className="wb-editor">
            <p>
              {rangeName(confirmUndo.last.area)}。其中{' '}
              {rows.find((x) => x.id === confirmUndo.conflict.id)?.name ||
                '计划行'}{' '}
              · {confirmUndo.conflict.m}{' '}
              在粘贴后又被编辑。整次撤销会将这批格子恢复到粘贴前。
            </p>
            <div className="actions">
              <button
                type="button"
                data-dialog-start
                onClick={() => setConfirmUndo(null)}
              >
                取消
              </button>
              <button
                type="button"
                className="danger"
                onClick={() => undoPaste(true)}
              >
                确认撤销整次粘贴
              </button>
            </div>
          </div>
        </Dialog>
      )}
    </section>
  )
}
