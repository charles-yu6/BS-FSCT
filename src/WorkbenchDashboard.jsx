import { sumSkuUnits } from './unit-count.js'
import React, { useMemo, useState } from 'react'
import { Dashboard } from './Dashboard'
import { months } from './model'
import { sum } from './delivery-model'
import { channels, formatQty } from './workbench-1125'

// The charts read the same resolved component quantities as the month and delivery views.
export function WorkbenchDashboard({ book, projected, onLocate, month }) {
  const model = useMemo(() => {
    const { delivery, blocks } = projected
    const distribution = new Map(
      channels.map((c) => [
        c,
        months.map((_, i) =>
          sum(delivery.items.map((p) => p.channels.get(c)?.[i])),
        ),
      ]),
    )
    const mechanisms = book.recipes
      .map((r) => ({
        name: r.name,
        wholeUnits: sumSkuUnits(months.flatMap(m => blocks[m].filter(b=>b.ref===r.id).flatMap(b=>b.lines)),
          line=>line.product.omsCode, line=>line.demand),
        values: months.map((m) =>
          sum(
            blocks[m]
              .filter((b) => b.ref === r.id)
              .flatMap((b) => b.lines.map((l) => l.demand)),
          ),
        ),
      }))
      .filter((r) => r.values.some(Number.isFinite))
    return { ...delivery, distribution, mechanisms }
  }, [book.recipes, projected])
  const selected = new Set(
    channels.flatMap((c) =>
      (book.plans[c] || [])
        .filter((r) => r.kind === 'bundle' && r.ref)
        .map((r) => r.ref),
    ),
  ).size
  const [advanced, setAdvanced] = useState(false)
  const monthIndex = months.indexOf(month)
  const roles = ['FG', 'FOC', 'POSM1']
  const blocks = projected.blocks[month]
  const quantity = (bs, role) =>
    sumSkuUnits(bs.flatMap(b=>b.lines.filter(l=>l.role===role)), l=>l.product.omsCode, l=>l.demand)
  function amount(bs) {
    const total = sum(bs.map((b) => b.nso))
    return total == null ? null : total / 1000
  }
  const money = (v) =>
    v == null ? '' : v.toLocaleString('en-US', { maximumFractionDigits: 6 })
  const trend = months.map((m) => amount(projected.blocks[m]))
  const max = Math.max(1, ...trend.filter(Number.isFinite))
  return (
    <div className="ledger-board">
      <div className="ledger-stats">
        {[
          ['NSO（千元）', money(amount(blocks))],
          ...roles.map((role) => [
            role + '（件）',
            formatQty(quantity(blocks, role)),
          ]),
        ].map(([name, v]) => (
          <div key={name}>
            <small>{name}</small>
            <strong>{v || '—'}</strong>
          </div>
        ))}
      </div>
      <section className="ledger-paper">
        <div className="ledger-bar">
          <h2>月度 NSO 趋势</h2>
          <span>全渠道 · 千元</span>
        </div>
        {trend.some(Number.isFinite) ? (
          <div className="ledger-bars">
            {trend.map((v, i) => (
              <div key={i} data-current={i === monthIndex || undefined}>
                <span>{money(v)}</span>
                <div>
                  <i style={{ height: ((v ?? 0) / max) * 100 + '%' }} />
                </div>
                <small>{i + 1}月</small>
              </div>
            ))}
          </div>
        ) : (
          <p className="catalog-empty">暂无全年 NSO 数据。</p>
        )}
      </section>
      <section className="ledger-paper">
        <div className="ledger-bar">
          <h2>分月渠道明细 · {monthIndex + 1}月</h2>
        </div>
        <div
          className="wb-scroll ledger-grid"
          tabIndex={0}
          aria-label="分月渠道明细"
        >
          <table>
            <thead>
              <tr>
                {[
                  '渠道',
                  'FG 件数',
                  'FOC 件数',
                  'POSM1 件数',
                  'NSO（千元）',
                  '待核准计划行',
                ].map((h) => (
                  <th key={h}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {channels.map((c) => {
                const active = blocks.filter((b) => b.channel === c)
                return (
                  <tr key={c}>
                    <th>{c}</th>
                    {roles.map((role) => (
                      <td key={role}>{formatQty(quantity(active, role))}</td>
                    ))}
                    <td>{money(amount(active))}</td>
                    <td>{active.filter((b) => b.reasons.length).length}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </section>
      <details
        className="ledger-paper ledger-more"
        open={advanced}
        onToggle={(e) => setAdvanced(e.currentTarget.open)}
      >
        <summary>全年分析与来源对照</summary>
        {advanced && (
          <div className="delivery-workspace deck-workspace">
            <Dashboard
              live
              model={model}
              selected={selected}
              onLocate={onLocate}
            />
          </div>
        )}
      </details>
    </div>
  )
}
