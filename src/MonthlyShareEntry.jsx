import React, { useLayoutEffect, useRef, useState } from 'react'
import { months } from './model'
import { acceptableMonth } from './workbench-1125'
import './monthly-share-entry.css'

// Published versions have stable keys. Older hand-entered pairs can have UUIDs.
export function sharePair(variants) {
  if (variants.length !== 2) return null
  const keyed = ['light', 'rich'].map((id) => variants.find((v) => v.id === id))
  if (keyed.every(Boolean)) return keyed
  const named = ['清爽', '滋润'].map((name) =>
    variants.find((v) => v.name.trim() === name),
  )
  return named.every(Boolean) ? named : null
}

const names = months.map((_, i) => i + 1 + '月')
const year = months.map((_, i) => i)
const emptyPair = ['', '']

function monthList(indices) {
  const ranges = []
  for (const i of indices) {
    const previous = ranges.at(-1)
    if (previous?.[1] === i - 1) previous[1] = i
    else ranges.push([i, i])
  }
  return ranges
    .map(([a, b]) => (a === b ? names[a] : a + 1 + '–' + names[b]))
    .join('、')
}

function parsePercent(raw, name) {
  const text = raw.trim()
  if (!text) return null
  if (!/^(?:\d+(?:\.\d*)?|\.\d+)\s*[%％]?$/.test(text))
    throw Error(name + '须填写 0–100 的数字')
  const n = Number(text.replace(/[%％]$/, '').trim())
  if (n > 100) throw Error(name + '超出 0–100%')
  return n
}

export function MonthlyShareEntry({
  versions,
  values,
  edits,
  session,
  change,
  saveAttempt,
}) {
  const [selected, select] = useState(session?.selected || [])
  const [typed, type] = useState(session?.pair || emptyPair)
  const [error, setError] = useState('')
  const [invalidMonths, markInvalid] = useState([])
  const [feedback, setFeedback] = useState('')
  const [review, setReview] = useState(null)
  const table = useRef(null),
    dialog = useRef(null),
    opener = useRef(null),
    pairInput = useRef(null)
  const anchor = useRef(null)
  const scope = monthList(selected)
  function selectMonths(indices) {
    select(indices)
    setError('')
    markInvalid([])
    setFeedback('')
    if (session?.typed) change(edits, { ...session, selected: indices })
  }
  function choose(i, extend) {
    const from = anchor.current
    if (!extend || from === null) anchor.current = i
    if (extend && from !== null)
      selectMonths(year.slice(Math.min(i, from), Math.max(i, from) + 1))
    else
      selectMonths(
        selected.includes(i)
          ? selected.filter((m) => m !== i)
          : [...selected, i].sort((a, b) => a - b),
      )
  }
  function editPair(j, text) {
    const pair = typed.map((v, i) => (i === j ? text : v))
    type(pair)
    change(edits, { ...session, selected, pair, typed: true })
    setError('')
    markInvalid([])
    setFeedback('')
  }
  function commit(changes, target) {
    const nextEdits = { ...edits }
    for (const { i, next } of changes)
      nextEdits[months[i]] = Object.fromEntries(
        versions.map((v, j) => [v.id, next[j]]),
      )
    change(nextEdits, { selected: target, undo: edits })
    type(emptyPair)
    setFeedback(
      '已应用 ' + monthList(target) + '，' + changes.length + ' 个月有变化',
    )
    setError('')
    markInvalid([])
  }
  function propose(target, readPair) {
    setError('')
    markInvalid([])
    setFeedback('')
    const changes = [],
      problems = [],
      invalid = []
    for (const i of target) {
      try {
        const next = readPair(i).map((raw, j) =>
          parsePercent(raw, versions[j].name),
        )
        if (!acceptableMonth(next))
          throw Error(
            next.includes(null)
              ? '两项须同时填写或同时留空'
              : '两项合计须为 100%',
          )
        const old = versions.map((v) => values(months[i])[v.id] ?? null)
        if (next.some((n, j) => n !== old[j])) changes.push({ i, old, next })
      } catch (err) {
        invalid.push(i)
        problems.push(names[i] + ' · ' + err.message)
      }
    }
    if (problems.length) {
      markInvalid(invalid)
      setError(problems.join('。') + '。原值已保留。')
      return
    }
    if (!changes.length) {
      type(emptyPair)
      if (session?.typed)
        change(edits, {
          ...session,
          typed: false,
          pair: emptyPair,
          selected: target,
        })
      setFeedback(monthList(target) + '与当前值相同')
    } else if (changes.some((c) => c.old.some((v) => v !== null))) {
      opener.current = document.activeElement
      setReview({ changes, target })
    } else commit(changes, target)
  }
  function paste(event) {
    const raw = event.clipboardData
      .getData('text/plain')
      .replace(/\r\n?/g, '\n')
    markInvalid([])
    const cell = event.target.closest('[data-month-index]')
    const lines = raw.split('\n')
    if (
      lines.length === 1 &&
      !raw.includes('\t') &&
      cell?.tagName === 'INPUT' &&
      /^\d+(\.\d*)?$/.test(raw)
    )
      return
    event.preventDefault()
    setFeedback('')
    try {
      if (session?.typed) throw Error('批填内容尚未应用，请先应用或取消批填。')
      if (lines.length === 3 && lines[2] === '') lines.pop()
      if (lines.length !== 2)
        throw Error(
          '请从' +
            versions[0].name +
            '行开始粘贴两行，第二行为' +
            versions[1].name +
            '。',
        )
      if (cell?.dataset.version && cell.dataset.version !== versions[0].id)
        throw Error('请从' + versions[0].name + '行粘贴两行。')
      const rows = lines.map((l) => l.split('\t'))
      const start = cell ? Number(cell.dataset.monthIndex) : (selected[0] ?? 0)
      const useSelection =
        selected.length > 1 && (!cell || start === selected[0])
      const first = useSelection ? selected[0] : start
      const count = useSelection ? selected.length : rows[0].length
      if (useSelection && selected.at(-1) - first + 1 !== count)
        throw Error('Excel 矩形需要连续月份，请重选表头。')
      if (first + count > 12)
        throw Error('从' + names[first] + '开始的粘贴超出 12 月。')
      rows.forEach((row, j) => {
        if (row.length < count) {
          markInvalid(year.slice(first + row.length, first + count))
          throw Error(
            names[first + row.length] +
              '起缺少' +
              versions[j].name +
              '列，请保留空单元格。',
          )
        }
        if (row.length > count)
          throw Error(
            versions[j].name +
              '超出所选 ' +
              monthList(year.slice(first, first + count)) +
              '。',
          )
      })
      const target = year.slice(first, first + count)
      select(target)
      propose(target, (i) => rows.map((row) => row[i - first]))
    } catch (err) {
      setError(err.message + ' 原值已保留。')
    }
  }
  function closeReview() {
    dialog.current.close()
    setReview(null)
    opener.current?.focus({ preventScroll: true })
  }
  useLayoutEffect(() => {
    if (review) dialog.current.showModal()
  }, [review])
  useLayoutEffect(() => {
    if (!saveAttempt || !session?.typed) return
    table.current.closest('details').open = true
    pairInput.current?.focus()
    setError('批填内容尚未应用，请先应用或取消批填。')
  }, [saveAttempt])
  return (
    <div className="monthly-share-entry">
      <div className="share-toolbar">
        <span>点月份可多选，Excel 两行从{versions[0].name}格粘贴。</span>
        <div role="group" aria-label="快捷选月">
          {[
            ['全年', year],
            ['上半年', year.slice(0, 6)],
            ['下半年', year.slice(6)],
          ].map(([name, set]) => (
            <button
              type="button"
              key={name}
              onClick={() => {
                anchor.current = set[0]
                selectMonths(set)
              }}
            >
              {name}
            </button>
          ))}
          {selected.length > 0 && (
            <button
              type="button"
              onClick={() => {
                anchor.current = null
                selectMonths([])
              }}
            >
              取消选月
            </button>
          )}
        </div>
      </div>
      <div
        ref={table}
        className="recipe-ratio-scroll share-matrix"
        role="region"
        aria-label="全年月份明细"
        tabIndex={0}
        onPaste={paste}
      >
        <table aria-label="月份比例">
          <thead>
            <tr>
              <th scope="col">规格（%） / 月份</th>
              {months.map((m, i) => (
                <th key={m} scope="col">
                  <button
                    type="button"
                    aria-label={'选择' + names[i]}
                    aria-pressed={selected.includes(i)}
                    data-month-index={i}
                    onClick={(e) => choose(i, e.shiftKey)}
                  >
                    {names[i]}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {versions.map((v, j) => (
              <tr key={v.id}>
                <th scope="row">{v.name}</th>
                {months.map((m, i) => (
                  <td
                    key={m}
                    className={[
                      selected.includes(i) ? 'in-scope' : '',
                      invalidMonths.includes(i) ? 'share-error-month' : '',
                    ].join(' ')}
                  >
                    <input
                      type="number"
                      min="0"
                      max="100"
                      step="any"
                      aria-label={m + ' ' + v.name + ' 比例'}
                      name={m + '-' + v.id}
                      data-month-index={i}
                      data-version={v.id}
                      value={values(m)[v.id] ?? ''}
                      onKeyDown={(e) => {
                        if (e.key !== 'Enter') return
                        e.preventDefault()
                        const next = e.currentTarget.form.elements.namedItem(
                          months[Math.min(11, i + j)] +
                            '-' +
                            versions[1 - j].id,
                        )
                        next?.focus()
                        next?.select()
                      }}
                      onChange={(e) => {
                        const text = e.target.value
                        change(
                          {
                            ...edits,
                            [m]: {
                              ...values(m),
                              [v.id]: text === '' ? null : Number(text),
                            },
                          },
                          session?.typed ? { ...session, undo: null } : null,
                        )
                        setError('')
                        markInvalid([])
                        setFeedback('')
                      }}
                    />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {(selected.length > 0 || session?.typed) && (
        <div className="share-batch">
          <strong>批填 {scope || '请选择月份'}</strong>
          {versions.map((v, j) => (
            <label key={v.id}>
              {v.name}（%）
              <input
                aria-label={'批填' + v.name + '（%）'}
                ref={j === 0 ? pairInput : null}
                inputMode="decimal"
                value={typed[j]}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    if (selected.length) propose(selected, () => typed)
                  }
                }}
                onChange={(e) => editPair(j, e.target.value)}
              />
            </label>
          ))}
          <button
            type="button"
            disabled={!selected.length}
            onClick={() => propose(selected, () => typed)}
          >
            {typed.every((value) => !value.trim())
              ? '清空所选占比'
              : '应用到 ' + scope}
          </button>
          {session?.typed && (
            <button
              type="button"
              onClick={() => {
                type(emptyPair)
                change(edits, { ...session, pair: emptyPair, typed: false })
                setError('')
              }}
            >
              取消批填
            </button>
          )}
        </div>
      )}
      {error && (
        <p className="notice error" role="alert">
          {error}
        </p>
      )}
      {(session?.undo || feedback) && (
        <div className="share-actions">
          <span aria-live="polite">{feedback}</span>
          {session?.undo && (
            <button
              type="button"
              onClick={() => {
                change(session.undo, null)
                type(emptyPair)
                setError('')
                setFeedback('已撤销上次应用')
                table.current.focus()
              }}
            >
              撤销上次应用
            </button>
          )}
        </div>
      )}
      {review && (
        <dialog
          className="share-review"
          aria-label="确认覆盖月份"
          ref={dialog}
          onKeyDown={(e) => e.stopPropagation()}
          onCancel={(e) => {
            e.preventDefault()
            e.stopPropagation()
            closeReview()
          }}
        >
          <h3>确认覆盖月份</h3>
          <p>
            {monthList(review.target)} 将修改 {review.changes.length} 个月，其中{' '}
            {review.changes.filter((c) => c.old.some((v) => v !== null)).length}{' '}
            个月已有占比。
          </p>
          <div
            className="share-review-scroll"
            role="region"
            aria-label="核对修改前后"
            tabIndex={0}
          >
            <table>
              <thead>
                <tr>
                  {[
                    '月份',
                    ...['原', '新'].flatMap((prefix) =>
                      versions.map((v) => prefix + v.name + ' %'),
                    ),
                  ].map((h) => (
                    <th key={h} scope="col">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {review.changes.map((c) => (
                  <tr key={c.i}>
                    <th scope="row">{names[c.i]}</th>
                    {[...c.old, ...c.next].map((n, i) => (
                      <td key={i}>{n ?? '空'}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="share-actions">
            <button autoFocus type="button" onClick={closeReview}>
              返回编辑
            </button>
            <button
              type="button"
              className="primary"
              onClick={() => {
                commit(review.changes, review.target)
                closeReview()
              }}
            >
              确认并应用
            </button>
          </div>
        </dialog>
      )}
    </div>
  )
}
