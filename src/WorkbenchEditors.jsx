import { ceilUnits } from './unit-count.js'
import React, { useState } from 'react'
import { componentValuePrice, componentValueRole, recipePreCoupon } from './pre-coupon'
import { PreCoupon } from './PreCoupon'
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
            {selected.rrp ?? '待确认'} 元/件 · 库存 {ceilUnits(selected.sfdy) ?? '待确认'}
          </p>
        </details>
      )}
    </fieldset>
  )
}

export function ProductEditor({
  initial,
  prefill,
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
        ...prefill,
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
                    value={key==='sfdy' ? ceilUnits(p[key]) : p[key]}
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
        ceilUnits(line.qty),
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

export function RecipeReadDetails({ recipe, products, channel = recipe.channel, valuationMonth = 'Jan' }) {
  const lines = recipe.referenceLines?.length
    ? [...recipe.lines, ...recipe.referenceLines]
    : recipe.lines
  return (
    <div className="recipe-reader">
      <p className="recipe-overview">
        {channel} · RSP {recipe.rsp ?? '未填写'} 元/套 ·{' '}
        {lines.length} 个组件
      </p>
      <PreCoupon value={recipePreCoupon(recipe, products, valuationMonth)}
        label={(months.indexOf(valuationMonth) + 1) + ' 月 · 每套'} />
      <div
        className="wb-scroll recipe-read-lines"
        role="region"
        aria-label="机制组件明细表"
        tabIndex={0}
      >
        <table aria-label="机制组件明细">
          <thead>
            <tr>
              {[
                '商品 / OMS',
                'Cat',
                '适用范围',
                '件 / 套',
                '源 RRP（元/件）',
                '券前价值（元/件）',
                '配套组',
              ].map((label) => (
                <th key={label} scope="col">
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {lines.map((line, i) => {
              const product = products.find(
                (p) => p.id === line.sku,
              )
              return (
                <tr key={i}>
                  <th scope="row">
                    {product?.shortName || line.offer || line.sku}
                    <small>{product?.omsCode}</small>
                  </th>
                  <td>{line.role}</td>
                  <td>
                    {recipe.variants.find((v) => v.id === line.group)
                      ?.name ||
                      line.group ||
                      '全部规格共用'}
                  </td>
                  <td>{ceilUnits(line.qty) ?? ''}</td>
                  <td>{product?.rrp ?? ''}</td>
                  <td>{componentValueRole(line) === 'exclude' ? '排除' : componentValueRole(line)
                    ? componentValuePrice(line, product, valuationMonth) ?? '待确认' : '用途待确认'}</td>
                  <td>{line.pair || ''}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <RecipeShares recipe={recipe} />
    </div>
  )
}

function RecipeShares({ recipe }) {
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
  valuationMonth,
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
        <RecipeReadDetails
          recipe={initial}
          valuationMonth={valuationMonth}
          products={products}
          channel={initial.channel === '通用' ? channel : initial.channel}
        />
        {related.map(({ channel: ch, row }) => (
          <button key={row.id} onClick={() => jump(ch, row, openMonth)}>
            {ch} · {row.name} · 查看分月
          </button>
        ))}
      </div>
    </Dialog>
  )
}
