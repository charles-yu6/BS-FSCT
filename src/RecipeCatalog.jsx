import React, { useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { format, monthData } from './model'
import {
  materialLabel,
  recipeIssues,
  withSavedShares,
  withShares,
} from './meeting-catalog'

function Mix({ base, saved, evidence, offers, save }) {
  const initial = withSavedShares(base, saved).variants.map(
    (v) => Math.round(v.ratio * 1000000) / 10000,
  )
  const [shares, setShares] = useState(initial)
  const [units, setUnits] = useState(100)
  const [notice, setNotice] = useState('')
  const sum = shares.reduce((s, p) => s + Number(p), 0)
  const valid =
    shares.every(
      (p) => p !== '' && Number.isFinite(Number(p)) && p >= 0 && p <= 100,
    ) && Math.abs(sum - 100) < 0.000001
  const bundle = withShares(base, shares.map(Number))
  const lines = monthData(
    [
      {
        rowId: 'preview',
        bundle,
        issue: '',
        units: [units === '' ? null : Number(units)],
      },
    ],
    'Jan',
    {},
  ).blocks[0].lines
  const original = new Map()
  for (const c of evidence.configurations)
    for (const v of c.variants)
      if (!original.has(v.recipeId)) original.set(v.recipeId, v.components)
  function change(i, text) {
    if (
      text !== '' &&
      (!Number.isFinite(Number(text)) || +text < 0 || +text > 100)
    )
      return
    const next = shares.slice()
    next[i] = text
    if (next.length === 2 && text !== '')
      next[1 - i] = +(100 - Number(text)).toFixed(4)
    setShares(next)
    setNotice('')
  }
  const hasUnits = units !== ''
  return (
    <>
      <div className="recipe-edit-bar">
        <label>
          测算套数
          <input
            aria-label="测算套数"
            type="number"
            min="0"
            value={units}
            onChange={(e) => {
              if (e.target.value === '' || Number(e.target.value) >= 0)
                setUnits(e.target.value)
            }}
          />
        </label>
        <button
          type="button"
          disabled={!valid || shares.every((p, i) => Number(p) === initial[i])}
          onClick={() => {
            save(bundle)
            setNotice('比例已更新')
          }}
        >
          保存比例
        </button>
      </div>
      <p className="recipe-note" role="status">
        {notice ||
          (!valid
            ? '各拼法比例之和须为 100%。'
            : '初始比例取首个可用月度配置。预计件数 = 套数 × 每套件数 × 比例。金额含 POSM 参考价，FOC 计零。')}
      </p>
      {bundle.variants.map((variant, i) => {
        const items = lines.filter((l) => l.variant?.id === variant.id)
        return (
          <section className="recipe-variant" key={variant.id}>
            <header>
              <div>
                <strong>拼法 {i + 1}</strong>
                <small>{variant.name}</small>
              </div>
              <label>
                比例{' '}
                <input
                  aria-label={'拼法 ' + (i + 1) + ' 比例'}
                  type="number"
                  step="any"
                  min="0"
                  max="100"
                  readOnly={shares.length === 1}
                  value={shares[i]}
                  onChange={(e) => change(i, e.target.value)}
                />{' '}
                %
              </label>
            </header>
            <div className="recipe-table-wrap" tabIndex="0">
              <table className="recipe-table">
                <thead>
                  <tr>
                    {[
                      '组件 / Gcode',
                      '类别',
                      '每套件数',
                      '单价',
                      '预计件数',
                      '金额',
                    ].map((t) => (
                      <th key={t}>{t}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {items.map((l, j) => {
                    const code = offers.get(
                      original.get(variant.id)[j].offerRow,
                    )?.gcode
                    return (
                      <tr key={l.component.id}>
                        <th>
                          {l.component.name}
                          <small>{code}</small>
                        </th>
                        <td>{materialLabel(l.component.category)}</td>
                        <td>{l.l}</td>
                        <td>{format(l.component.price)}</td>
                        <td data-demand>{hasUnits ? format(l.demand) : ''}</td>
                        <td data-amount>
                          {hasUnits ? format(l.demand * l.component.price) : ''}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </section>
        )
      })}
      <details className="recipe-review">
        <summary>查看商品源 D–J 列</summary>
        <div className="recipe-table-wrap" tabIndex="0">
          <table className="recipe-identifiers">
            <thead>
              <tr>
                {[
                  '渠道',
                  'Gcode',
                  'DmdUnit',
                  'OMS 商家编码',
                  '品牌 CN 码',
                  '类别',
                  '产品短名称',
                ].map((k) => (
                  <th key={k}>{k}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {[
                ...new Set(
                  bundle.variants.flatMap((v) =>
                    original.get(v.id).map((r) => r.offerRow),
                  ),
                ),
              ].map((n) => {
                const o = offers.get(n)
                return (
                  <tr key={n}>
                    {[
                      o.channel,
                      o.gcode,
                      o.dmdUnit,
                      o.omsCode,
                      o.cnCode,
                      o['类别'] === '中小样' ? 'POSM' : 'FG / FOC',
                      o.shortName,
                    ].map((value, i) => (
                      <td key={i}>{value ?? '未提供'}</td>
                    ))}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </details>
      <p className="recipe-sum">
        组件金额合计{' '}
        <strong>
          {hasUnits
            ? format(
                lines.reduce((s, l) => s + l.demand * l.component.price, 0),
              ) + ' 元'
            : '—'}
        </strong>
      </p>
    </>
  )
}

function Review({ bundle }) {
  const issues = recipeIssues(bundle)
  return (
    <>
      {issues.missing.length > 0 && (
        <p>
          <strong>缺少商品源 Gcode</strong>　{issues.missing.join('、')}
        </p>
      )}
      {issues.other.length > 0 && (
        <details className="recipe-review" open={!issues.missing.length}>
          <summary>待确认事项（{issues.other.length}）</summary>
          <ul>
            {issues.other.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ul>
        </details>
      )}
      <details className="recipe-review">
        <summary>月度拼法原始记录</summary>
        {bundle.reviewConfigurations.map((c) => (
          <details key={c.month + c.headerRow}>
            <summary>
              {c.month} · 表头 {c.headerRow} · {format(c.rsp)} 元
            </summary>
            {c.variants.map((v, i) => (
              <div key={i}>
                <strong>
                  拼法 {i + 1} · {v.ratio == null ? '比例待核' : v.ratio + '%'}
                </strong>
                <ul>
                  {[...v.components, ...v.unresolved].map((r) => (
                    <li key={r.row}>
                      第 {r.row} 行 · {r.name || r.sourceName} ·{' '}
                      {r.gcode || '缺 Gcode'} · {r.category || '用途待核'} ·{' '}
                      {r.qn ?? '待核'} 件 · 单价 {format(r.price)}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </details>
        ))}
      </details>
    </>
  )
}

export function RecipeCatalog({
  catalog,
  options,
  library,
  offers,
  save,
  error,
}) {
  const [selected, select] = useState('')
  const ready = new Map(options.map((b) => [b.id, b]))
  const all = [...(catalog?.bundles || [])].sort(
    (a, b) =>
      Number(ready.has('catalog-' + b.id)) -
      Number(ready.has('catalog-' + a.id)),
  )
  const item =
    all.find((b) => b.id === selected) ||
    all.find((b) => ready.get('catalog-' + b.id)?.variants.length > 1) ||
    all[0]
  const current = item && ready.get('catalog-' + item.id)
  return (
    <div className="recipe-page">
      <header className="mast">
        <div>
          <h1>机制拼法</h1>
          <p>
            {error ||
              (!catalog
                ? '正在读取本机目录…'
                : all.length +
                  ' 个套组 · ' +
                  options.length +
                  ' 个可选 · ' +
                  (all.length - options.length) +
                  ' 个待确认')}
          </p>
        </div>
      </header>
      {item && (
        <div className="recipe-grid">
          <section className="recipe-list">
            <h2>套组目录</h2>
            {all.map((b) => {
              const available = ready.has('catalog-' + b.id)
              const issues = available ? null : recipeIssues(b)
              const reason = issues?.missing.length
                ? '缺 ' + issues.missing.join('、')
                : issues?.other[0] || '配置未核准'
              return (
                <button
                  key={b.id}
                  className={b.id === item.id ? 'current' : ''}
                  aria-pressed={b.id === item.id}
                  onClick={() => select(b.id)}
                >
                  <span>
                    <strong>{b.name}</strong>
                    <small>
                      {b.channel} · {b.rsp ?? b.rspValues.join(' / ')} 元
                    </small>
                    {!available && (
                      <small className="recipe-reason">{reason}</small>
                    )}
                  </span>
                  <span>
                    {available ? '可选' : '不可选'} <ChevronRight size={13} />
                  </span>
                </button>
              )
            })}
          </section>
          <section className="recipe-detail">
            <header>
              <small>
                {item.channel} · {current ? '可选套组' : '不可选套组'}
              </small>
              <h2>{item.name}</h2>
            </header>
            {current ? (
              <>
                <Mix
                  key={current.id}
                  base={current}
                  saved={library.find((b) => b.id === current.id)}
                  offers={offers}
                  evidence={item}
                  save={save}
                />
                {item.reviewConfigurations.length > 0 && (
                  <details className="recipe-review">
                    <summary>
                      同套组待核的月度配置（{item.reviewConfigurations.length}）
                    </summary>
                    <Review bundle={item} />
                  </details>
                )}
              </>
            ) : (
              <Review bundle={item} />
            )}
          </section>
        </div>
      )}
    </div>
  )
}
