import { ceilUnits, formatUnits, sumSkuUnits } from './unit-count.js'
import { materialLabel } from './meeting-catalog'
import React, { useState } from 'react'
import {
  CalendarDays,
  CircleHelp,
  Package,
  PackageOpen,
  Shapes,
  Tag,
  Table2,
} from 'lucide-react'
import { months, format, monthData } from './model'
import { StatStrip } from './controls'
const icons = [Package, PackageOpen, Tag, Shapes]
function EditNumber({ label, value, base, edited, disabled, change }) {
  const [typing, setTyping] = useState(null)
  return (
    <input
      aria-label={label}
      className={'month-number ' + (edited ? 'edited' : '')}
      title={
        edited
          ? '手改值，清空可恢复 ' + formatUnits(base)
          : '清空可恢复 ' + formatUnits(base)
      }
      type="number"
      min="0"
      step="any"
      disabled={disabled}
      value={typing ?? ceilUnits(value) ?? ''}
      onFocus={(e) => {
        setTyping(String(ceilUnits(value) ?? ''))
        e.target.select()
      }}
      onChange={(e) => {
        const v = e.target.value
        setTyping(v)
        if (v === '' || Number(v) >= 0) change(v)
      }}
      onBlur={() => setTyping(null)}
    />
  )
}
export function Monthly({ book, month, setMonth, onEdit }) {
  const { blocks, totals } = monthData(book.run, month, book.edits)
  const sourceRecipes = book.rows.some((r) => r.source?.replication)
  const observedCategories = new Set(
    blocks.flatMap((b) =>
      b.lines.filter((l) => l.demand != null).map((l) => l.component.category),
    ),
  )
  const quantity = v => formatUnits(v,sourceRecipes ? '' : '—')
  const sourced = (book.run || []).filter((b) => b.name)
  const unbound = sourced.filter((b) => !b.bundle).length
  const noQty = blocks.filter((b) => b.n == null).length
  const omitted = blocks.filter((b) => b.issue).length
  return (
    <>
      <div className="months" aria-label="选择月份">
        {months.map((m) => (
          <button
            aria-current={month === m ? 'page' : undefined}
            key={m}
            onClick={() => setMonth(m)}
          >
            {m}
          </button>
        ))}
      </div>
      <StatStrip
        entries={Object.keys(totals).map((cat, i) => ({
          label: materialLabel(cat) + ' 组件需求',
          value: sourceRecipes && !observedCategories.has(cat) ? '' :
            quantity(sumSkuUnits(blocks.flatMap(b=>b.lines.filter(l=>l.component.category===cat)),
              l=>l.component.sku || l.component.id,l=>l.demand)),
          unit: '件',
          Icon: icons[i],
        }))}
      />
      <section>
        <div className="section-heading">
          <div className="section-name">
            <Table2 size={20} />
            <h2>{month} 机制明细</h2>
            <span className="count">{blocks.length} 行计划</span>
          </div>
          <span className="inline-hint">
            <CircleHelp size={14} />
            点击 N 或 L 可修改用量
          </span>
        </div>
        {sourced.length > 0 && (
          <p className="bb-legend">
            当前机制库口径 · {blocks.length} 行已关联，{unbound}{' '}
            个源表产品行未映射，{noQty}{' '}
            个已关联行缺当月套数。四类合计仅覆盖有数量的关联行。
          </p>
        )}
        {omitted > 0 && (
          <p className="error">{omitted} 行 RSP 无效，未计入组件合计。</p>
        )}
        <div className="month-scroll" tabIndex="0" aria-label="分月需求网格">
          <table className="month-table">
            <thead>
              <tr>
                {[
                  '机制 / Offer',
                  '渠道',
                  'Campaign / SKU',
                  '分类',
                  '券额',
                  '规格 × 比例',
                  'M 单价',
                  'N 套数',
                  'L 每套件数',
                  'O 需求量',
                ].map((t) => (
                  <th key={t}>{t}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {blocks.map((b, idx) => (
                <React.Fragment key={b.rowId}>
                  <tr className="parent">
                    <td>
                      <span className="row-seq">
                        {String(idx + 1).padStart(2, '0')}
                      </span>
                      {b.bundle.name}
                      <small>
                        {b.account}
                        {b.sourceRow ? ' · BB ' + b.sourceRow : ''}
                        {b.bundle.monthly &&
                          !b.bundle.monthly[month] &&
                          ' · 当月无源表机制'}
                        {!!b.bundle.monthly?.[month]?.conflicts.length &&
                          ' · 同月配方冲突的组件未计入'}
                      </small>
                    </td>
                    <td>{b.bundle.channel}</td>
                    <td>{b.bundle.campaign || '—'}</td>
                    <td>{b.bundle.kind}</td>
                    <td>{format(b.bundle.coupon)}</td>
                    <td>—</td>
                    <td>
                      {format(
                        b.bundle.monthly
                          ? b.bundle.monthly[month]?.rsp
                          : b.bundle.rsp,
                      )}
                    </td>
                    <td>
                      {b.issue ? (
                        <span className="error">{b.issue}</span>
                      ) : (
                        <EditNumber
                          key={b.key}
                          label={'N ' + (idx + 1)}
                          base={b.base}
                          value={b.n}
                          edited={!!book.edits[b.key]}
                          change={(v) =>
                            onEdit(
                              b.key,
                              v,
                              b.base,
                              month +
                                ' · ' +
                                b.account +
                                ' · ' +
                                b.bundle.name +
                                ' · N',
                            )
                          }
                        />
                      )}
                    </td>
                    <td></td>
                    <td></td>
                  </tr>
                  {b.lines.map((line, j) => {
                    const c = line.component
                    return (
                      <tr key={c.id}>
                        <td className="child-name">{c.name}</td>
                        <td>{b.bundle.channel}</td>
                        <td className="sku">{c.sku || '缺编码'}</td>
                        <td>{materialLabel(c.category)}</td>
                        <td></td>
                        <td>
                          {b.bundle.monthly
                            ? line.ratio == null
                              ? '比例未核准'
                              : '源表 × ' + format(line.ratio)
                            : line.variant
                              ? line.variant.name + ' × ' + format(line.ratio)
                              : '整套 × 1'}
                        </td>
                        <td>{format(c.price)}</td>
                        <td title={String(ceilUnits(b.n) ?? '')}>{quantity(b.n)}</td>
                        <td>
                          <EditNumber
                            key={line.key}
                            label={'L ' + (idx + 1) + '-' + (j + 1)}
                            value={line.l}
                            base={c.qty}
                            disabled={!!b.issue}
                            edited={!!book.edits[line.key]}
                            change={(v) =>
                              onEdit(
                                line.key,
                                v,
                                c.qty,
                                month +
                                  ' · ' +
                                  b.account +
                                  ' · ' +
                                  b.bundle.name +
                                  ' · ' +
                                  c.name +
                                  ' · L',
                              )
                            }
                          />
                        </td>
                        <td
                          className="demand"
                          aria-label={'O ' + (idx + 1) + '-' + (j + 1)}
                          title={String(ceilUnits(line.demand) ?? '')}
                        >
                          {quantity(line.demand)}
                        </td>
                      </tr>
                    )
                  })}
                </React.Fragment>
              ))}
            </tbody>
          </table>
        </div>
        <div className="grid-foot">
          <span>
            <CalendarDays size={14} /> {month}
            <span className="dot">·</span>
            {blocks.reduce((sum, b) => sum + b.lines.length, 0)} 条组件明细
          </span>
          <span>O = L × N × 规格比例</span>
        </div>
      </section>
    </>
  )
}
