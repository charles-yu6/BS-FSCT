import React, { useState } from 'react'
import { Dialog } from './controls'
import { months } from './model'
import {
  categories,
  freshId,
  inventoryOrder,
  sharesFor,
} from './workbench-1125'

export const productColumns = [
  ['类别', '类别'],
  ['category1', 'Category1'],
  ['channel', 'Channel'],
  ['gcode', 'Gcode'],
  ['dmdUnit', '*DmdUnit'],
  ['omsCode', 'OMS商家编码'],
  ['cnCode', '品牌CN码'],
  ['category', 'Category'],
  ['shortName', '产品短名称'],
  ['fullName', '产品名称'],
  ['rrp', 'RRP', 'number'],
  ['sfdy', 'SF DY仓', 'number'],
]
export function productFieldRules(key) {
  return {
    required: ['shortName', 'gcode', 'category'].includes(key),
    pattern: ['shortName', 'gcode'].includes(key) ? '.*\\S.*' : undefined,
    options: key === 'category' ? ['', ...categories] : undefined,
    min: key === 'rrp' ? 0 : undefined,
  }
}
export const asNumber = (s) => (s === '' ? null : Number(s))

export function Field({
  label,
  value,
  change,
  type = 'text',
  options,
  required = false,
  pattern,
  min,
  initialFocus = false,
  emptyLabel = '待确认',
  unit,
}) {
  return (
    <label className="wb-field">
      <span>
        {label}
        {unit && <small>（{unit}）</small>}
      </span>
      {options ? (
        <select
          aria-label={label}
          value={value ?? ''}
          onChange={(e) => change(e.target.value)}
          required={required}
        >
          {options.map((o) => (
            <option key={o} value={o}>
              {o || emptyLabel}
            </option>
          ))}
        </select>
      ) : (
        <input
          data-dialog-start={initialFocus || undefined}
          type={type}
          aria-label={unit ? label : undefined}
          aria-description={unit}
          step={type === 'number' ? 'any' : undefined}
          min={min}
          pattern={pattern}
          required={required}
          value={value ?? ''}
          onChange={(e) =>
            change(
              type === 'number' ? asNumber(e.target.value) : e.target.value,
            )
          }
        />
      )}
    </label>
  )
}

export function SkuSelect({
  products,
  value,
  select,
  compact = false,
  label = '商品源 SKU',
}) {
  const [filter, setFilter] = useState('')
  const query = filter.trim().toLowerCase()
  const candidates = inventoryOrder(products).filter((p) =>
    [p.shortName, p.fullName, p.omsCode, p.gcode, p.dmdUnit].some((v) =>
      String(v ?? '')
        .toLowerCase()
        .includes(query),
    ),
  )
  const selected = products.find((p) => p.id === value)
  return (
    <fieldset className="assignment-picker">
      <label>
        查找商品
        <input
          type="search"
          aria-label="按品名或 OMS 查找"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
      </label>
      <label>
        {label}
        <select
          aria-label={label}
          value={value || ''}
          onChange={(e) => select(e.target.value)}
        >
          <option value="">选择商品</option>
          {selected && !candidates.includes(selected) && (
            <option value={value}>
              {selected.shortName} · {selected.omsCode}
            </option>
          )}
          {candidates.map((p) => (
            <option key={p.id} value={p.id}>
              {p.shortName} · {p.omsCode || p.gcode}
            </option>
          ))}
        </select>
      </label>
      {!candidates.length && <p role="status">未找到匹配商品</p>}
      {selected && !compact && (
        <details>
          <summary>商品身份与源价</summary>
          <p>
            {selected.fullName} · {selected.omsCode} · {selected.gcode} ·{' '}
            {selected.dmdUnit} · {selected.category} · RRP{' '}
            {selected.rrp ?? '待确认'} 元/件 · 库存 {selected.sfdy ?? '待确认'}
          </p>
        </details>
      )}
    </fieldset>
  )
}

export function ProductEditor({
  initial,
  draft,
  onDraft,
  save,
  cancel,
  error,
  removal,
  onDelete,
}) {
  const [p, set] = useState(
    () =>
      draft ||
      initial || {
        id: freshId(),
        category: '',
        pairType: '',
        texture: '',
        origin: '',
      },
  )
  const update = (key) => (value) => {
    const next = { ...p, [key]: value }
    set(next)
    onDraft(next)
  }
  const groups = [
    [
      '商品身份',
      ['shortName', 'fullName', '类别', 'category1', 'channel', 'category'],
    ],
    ['商品编码', ['gcode', 'dmdUnit', 'omsCode', 'cnCode']],
    ['价格与库存', ['rrp', 'sfdy']],
  ]
  return (
    <form
      className="editor-form product-card-form"
      onSubmit={(event) => event.preventDefault()}
    >
      <div className="editor-fields">
        {groups.map(([title, keys]) => (
          <section className="form-section" key={title}>
            <h3>{title}</h3>
            <div className="fields">
              {keys.map((key) => {
                const [, label, type] = productColumns.find(([k]) => k === key)
                return (
                  <Field
                    key={key}
                    initialFocus={key === 'shortName'}
                    emptyLabel="请选择"
                    label={label}
                    unit={
                      key === 'rrp'
                        ? '元/件'
                        : key === 'sfdy'
                          ? '件'
                          : undefined
                    }
                    value={p[key]}
                    change={update(key)}
                    type={type}
                    {...productFieldRules(key)}
                  />
                )
              })}
            </div>
          </section>
        ))}
        {p.category === 'POSM1' && (
          <section className="form-section">
            <h3>小样配套</h3>
            <div className="fields">
              <Field
                label="小样类型"
                value={p.pairType}
                options={['', '水', '乳', '其他']}
                change={update('pairType')}
              />
              {['水', '乳'].includes(p.pairType) && (
                <>
                  <Field
                    label="产地"
                    value={p.origin}
                    options={['', '国产', '进口']}
                    change={update('origin')}
                  />
                  <Field
                    label="质地"
                    value={p.texture}
                    options={['', '清爽', '滋润']}
                    change={update('texture')}
                  />
                </>
              )}
            </div>
          </section>
        )}
      </div>
      <div className="editor-footer">
        {error && <p role="alert">{error}</p>}
        {removal && <p role="alert">{removal}</p>}
        <div className="spacer" />
        <div className="actions">
          <button type="button" onClick={cancel}>
            取消
          </button>
          <button
            type="button"
            className="primary"
            onClick={(event) => {
              if (event.currentTarget.form.reportValidity()) save(p)
            }}
          >
            保存商品
          </button>
        </div>
        {initial && onDelete && !removal && (
          <button
            type="button"
            className="danger delete-entry"
            onClick={onDelete}
          >
            删除商品
          </button>
        )}
      </div>
    </form>
  )
}

export const frontHeaders = [
  'Campaign',
  'Channel',
  'Product',
  'coupon',
  'Gcode',
  '*DmdUnit',
  '商家编码',
  'Cat',
  'Offer',
  'qty',
  'RSP',
]
export function FrontCells({ r, channel, line, p, single }) {
  const values = line
    ? [
        '',
        channel,
        '',
        '',
        p?.gcode,
        p?.dmdUnit,
        p?.omsCode,
        line.role,
        line.offer || p?.shortName,
        line.qty,
        line.price ?? p?.rrp,
      ]
    : [
        r.campaign,
        channel,
        r.name,
        r.coupon,
        '',
        '',
        '',
        single ? 'SINGLE' : 'Bundle',
        r.offer || r.name,
        '',
        r.rsp,
      ]
  return values.map((v, i) => <td key={i}>{v ?? '—'}</td>)
}

export function RecipeFrontTable({ r, products, channel }) {
  const lines = [...r.lines, ...(r.referenceLines || [])]
  const provenance = lines.filter(
    (l) =>
      l.sourceRows?.length ||
      l.priceByMonth ||
      l.ttl != null ||
      l.sourceRatio != null,
  )
  return (
    <>
      <div className="wb-scroll">
        <table>
          <thead>
            <tr>
              {frontHeaders.map((h) => (
                <th key={h}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr className="wb-parent">
              <FrontCells r={r} channel={channel} />
            </tr>
            {lines.map((l, i) => (
              <tr key={i}>
                <FrontCells
                  r={r}
                  channel={channel}
                  line={l}
                  p={products.find((p) => p.id === l.sku)}
                />
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {r.sourceParents?.length > 0 && (
        <details>
          <summary>父行与活动来源</summary>
          <div className="wb-scroll">
            <table>
              <thead>
                <tr>
                  {[
                    '源表行',
                    '名称',
                    'Campaign',
                    'coupon',
                    '源规格份额（%）',
                  ].map((h) => (
                    <th key={h}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {r.sourceParents.map((parent, i) => (
                  <tr key={i}>
                    <th>{parent.source}</th>
                    <td>{parent.name}</td>
                    <td>{parent.campaign}</td>
                    <td>{parent.coupon ?? ''}</td>
                    <td>
                      {Object.entries(parent.shares || {})
                        .map(([k, v]) => k + ' ' + (v ?? ''))
                        .join(' · ')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
      {provenance.length > 0 && (
        <details>
          <summary>来源行与分月参考价</summary>
          <div className="wb-scroll">
            <table>
              <thead>
                <tr>
                  {[
                    '组件',
                    '来源行',
                    '分月价（元/件）',
                    '源比例',
                    '计入 TTL',
                  ].map((h) => (
                    <th key={h}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {provenance.map((l, i) => (
                  <tr key={i}>
                    <th>
                      {products.find((p) => p.id === l.sku)?.shortName || l.sku}
                    </th>
                    <td>{l.sourceRows?.join('、')}</td>
                    <td>
                      {Object.entries(l.priceByMonth || {})
                        .map(([m, v]) => m + ' ' + v)
                        .join(' · ')}
                    </td>
                    <td>{l.sourceRatio ?? ''}</td>
                    <td>{l.ttl == null ? '' : l.ttl ? '是' : '否'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
    </>
  )
}

export function RecipeShares({ recipe }) {
  if (!recipe.variants?.length) return null
  return (
    <details>
      <summary>每月规格份额（%）</summary>
      <div className="recipe-ratio-scroll">
        <table>
          <thead>
            <tr>
              <th>规格 / 月份</th>
              {months.map((m, i) => (
                <th key={m}>{i + 1}月</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {recipe.variants.map((v, i) => (
              <tr key={v.id}>
                <th>{v.name}</th>
                {months.map((m) => (
                  <td key={m}>{sharesFor(recipe, m)[i] ?? ''}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  )
}

// The monthly sheet can inspect its linked mechanism, including an archived one.
export function RecipeEditor({
  initial,
  archived,
  channel,
  products,
  close,
  related = [],
  jump,
  openMonth,
}) {
  if (!initial)
    return (
      <Dialog title="机制明细" onClose={close}>
        <p>请刷新工作区后查看。</p>
      </Dialog>
    )
  return (
    <Dialog
      title={archived ? '已归档机制 · 只读' : '机制明细'}
      onClose={close}
      wide
    >
      <div className="editor-fields">
        <h3>{initial.name}</h3>
        <RecipeFrontTable
          r={initial}
          products={products}
          channel={initial.channel === '通用' ? channel : initial.channel}
        />
        <RecipeShares recipe={initial} />
        {related.map(({ channel: ch, row }) => (
          <button key={row.id} onClick={() => jump(ch, row, openMonth)}>
            {ch} · {row.name} · 查看分月
          </button>
        ))}
      </div>
    </Dialog>
  )
}
