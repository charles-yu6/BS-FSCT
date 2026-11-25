import React, { useEffect, useRef, useState } from 'react'
import {
  ArrowLeftRight,
  Columns3,
  Layers,
  ListChecks,
  Plus,
  Rows3,
  Table2,
  Trash2,
  Wallet,
} from 'lucide-react'
import { months, format, priceIssue } from './model'
import { Dialog, IconButton, Picker, StatStrip } from './controls'

const col = (n) =>
  n < 26 ? String.fromCharCode(65 + n) : 'A' + String.fromCharCode(65 + n - 26)
export function Plan({ book, updateRow, addRow, removeRow, choose, children }) {
  const { rows, library, run, dirty } = book
  const selected = rows.filter((r) => r.bundleId)
  const visible = run && !dirty
  const inputAmounts = selected.flatMap((r) =>
    r.nso.filter((v) => v !== '').map(Number),
  )
  const quantities = visible
    ? run.flatMap((b) => b.units).filter((v) => v != null)
    : []
  const [side, setSide] = useState('NSO'),
    [remove, setRemove] = useState(null)
  const scroll = useRef(null)
  function jump(to) {
    const el = scroll.current
    el.scrollLeft =
      to === 'NSO'
        ? 0
        : el.querySelector('.unit-start').offsetLeft -
          el.querySelector('.d-head').offsetWidth
    setSide(to)
  }
  const lastRun = useRef(run)
  useEffect(() => {
    if (run && run !== lastRun.current) jump('UNITS')
    lastRun.current = run
  }, [run])
  function onScroll() {
    const el = scroll.current
    setSide(
      el.scrollLeft + el.clientWidth / 2 >=
        el.querySelector('.unit-start').offsetLeft
        ? 'UNITS'
        : 'NSO',
    )
  }
  const stats = [
    { label: '已选计划行', value: selected.length, unit: '行', Icon: Rows3 },
    {
      label: '已填 NSO 合计',
      value: inputAmounts.length
        ? format(inputAmounts.reduce((a, b) => a + b, 0))
        : '—',
      unit: '元',
      Icon: Wallet,
    },
    {
      label: '全年预计套数',
      value: quantities.length
        ? format(quantities.reduce((a, b) => a + b, 0))
        : '—',
      unit: '套',
      Icon: Layers,
    },
    {
      label: '已生成月表',
      value: run ? 12 : 0,
      unit: '/ 12',
      Icon: ListChecks,
    },
  ]
  return (
    <>
      <StatStrip entries={stats} />
      <section className="plan">
        <div className="section-heading">
          <div className="section-name">
            <Table2 size={20} />
            <h2>年度预测总表</h2>
          </div>
          <div className="actions">
            <div className="jump" aria-label="定位月份列">
              <button aria-pressed={side === 'NSO'} onClick={() => jump('NSO')}>
                NSO
              </button>
              <button
                aria-pressed={side === 'UNITS'}
                onClick={() => jump('UNITS')}
              >
                UNITS
              </button>
            </div>
            <button onClick={addRow}>
              <Plus size={15} />
              添加计划行
            </button>
          </div>
        </div>
        <div
          className="grid-scroll"
          ref={scroll}
          onScroll={onScroll}
          tabIndex="0"
          aria-label="年度预测网格"
        >
          <table className="grid">
            <colgroup>
              {[
                42,
                98,
                68,
                226,
                102,
                68,
                ...months.map(() => 106),
                22,
                ...months.map(() => 122),
              ].map((w, i) => (
                <col key={i} style={{ width: w }} />
              ))}
            </colgroup>
            <thead>
              <tr>
                <th className="index-head" rowSpan="2">
                  #
                </th>
                <th colSpan="3" className="group">
                  计划维度
                </th>
                <th colSpan="2" className="group bordered">
                  价格与备注
                </th>
                <th colSpan="12" className="group bordered">
                  NSO <span>销售目标 · 元</span>
                </th>
                <th rowSpan="2" className="sep">
                  S
                </th>
                <th colSpan="12" className="group unit-start">
                  UNITS <span>预计套数 · 套</span>
                </th>
              </tr>
              <tr>
                {[
                  '账号',
                  '分组',
                  '机制套装',
                  'RSP',
                  '备注',
                  ...months,
                  ...months,
                ].map((name, i) => (
                  <th
                    key={i}
                    className={
                      (i === 2 ? 'd-head pin ' : '') +
                      (i >= 5 || i === 3 ? 'numeric ' : '') +
                      (i === 3 || i === 5 ? 'bordered' : '')
                    }
                  >
                    <small>{col(i + 1 + (i >= 17 ? 1 : 0))}</small>
                    {name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, i) => {
                const bundle = library.find((b) => b.id === row.bundleId)
                const result = visible
                  ? run.find((b) => b.rowId === row.id)
                  : null
                return (
                  <tr key={row.id}>
                    <td className="index">
                      <span>{String(i + 1).padStart(2, '0')}</span>
                      <IconButton
                        label={'移除计划行 ' + (i + 1)}
                        onClick={() => setRemove(row)}
                      >
                        <Trash2 size={13} />
                      </IconButton>
                    </td>
                    <td>
                      <select
                        className="account"
                        aria-label={'账号 ' + (i + 1)}
                        value={row.account}
                        onChange={(e) =>
                          updateRow(row.id, { account: e.target.value })
                        }
                      >
                        <option>主号</option>
                        <option>矩阵号</option>
                      </select>
                    </td>
                    <td className="kind">{bundle?.kind || row.kind}</td>
                    <td className="pin">
                      <Picker
                        library={library}
                        value={row.bundleId}
                        label={'选择机制 ' + (i + 1)}
                        onChange={(b) => choose(row.id, b)}
                      />
                    </td>
                    <td
                      className={
                        'bordered ' + (result?.issue ? 'bad-cell' : '')
                      }
                    >
                      <input
                        aria-label={'RSP ' + (i + 1)}
                        title={
                          result?.issue ||
                          (bundle
                            ? '参考 RSP ' + format(bundle.rsp)
                            : '人工填写 RSP')
                        }
                        type="number"
                        step="any"
                        min="0"
                        value={row.rsp}
                        onChange={(e) =>
                          updateRow(row.id, { rsp: e.target.value })
                        }
                        placeholder="—"
                      />
                      {result?.issue && (
                        <small className="cell-error">{priceIssue(row)}</small>
                      )}
                    </td>
                    <td>
                      <input
                        className="memo"
                        aria-label={'备注 ' + (i + 1)}
                        value={row.memo}
                        onChange={(e) =>
                          updateRow(row.id, { memo: e.target.value })
                        }
                        placeholder="—"
                      />
                    </td>
                    {months.map((m, j) => (
                      <td key={m} className={j === 0 ? 'bordered' : ''}>
                        <input
                          aria-label={m + ' NSO ' + (i + 1)}
                          type="number"
                          step="any"
                          value={row.nso[j]}
                          placeholder="—"
                          onChange={(e) =>
                            updateRow(row.id, {
                              nso: row.nso.map((v, k) =>
                                k === j ? e.target.value : v,
                              ),
                            })
                          }
                        />
                      </td>
                    ))}
                    <td className="sep"></td>
                    {months.map((m, j) => (
                      <td
                        key={m}
                        className="result"
                        aria-label={m + ' UNITS ' + (i + 1)}
                        title={
                          result?.issue ||
                          (result ? String(result.units[j]) : '运行后计算')
                        }
                      >
                        {result && result.units[j] != null
                          ? format(result.units[j])
                          : ''}
                      </td>
                    ))}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        <div className="grid-foot">
          <span>
            <Columns3 size={14} />D 列冻结<span className="dot">·</span>
            <ArrowLeftRight size={14} />
            横向滚动查看 12 个月
          </span>
          <span>UNITS = NSO ÷ RSP</span>
        </div>
      </section>
      {children}
      {remove && (
        <Dialog title="移除计划行？" onClose={() => setRemove(null)}>
          <p>这行的计划输入将从总表移除。已生成的月表在下次运行时更新。</p>
          <div className="actions end">
            <button onClick={() => setRemove(null)}>取消</button>
            <button
              className="danger"
              onClick={() => {
                removeRow(remove.id)
                setRemove(null)
              }}
            >
              移除计划行
            </button>
          </div>
        </Dialog>
      )}
    </>
  )
}
