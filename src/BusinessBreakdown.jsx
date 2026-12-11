import { formatUnits, sumSkuUnits } from './unit-count.js'
import React, { useState } from 'react'
import { months, unitsFromNso } from './model'
import {
  findRecipe, giftPlan, keyedRecipeLines, monthlyRow, planPrice, publishPlan, sharesFor,
} from './workbench-1125'
import { allocationTarget, channelBudget, channelNames } from './activity-planning'
import { applyMob, mobAmount, mobEligible, mobSummary, procurementRows } from './forecast-stock'
import { recipePreCoupon } from './pre-coupon'
import { PreCoupon } from './PreCoupon'
import './business-breakdown.css'

const numeric = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 })
const whole = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 0 })
const format = value => Number.isFinite(value) ? numeric.format(value) : '—'
const monthName = month => (months.indexOf(month) + 1) + ' 月'
const refValue = (map, month) => Number.isFinite(map?.[month]) ? map[month] : null
const periodSum = map => {
  const values = months.map(month => refValue(map, month)).filter(value => value != null)
  return { total: values.length ? values.reduce((sum, value) => sum + value, 0) : null, count: values.length }
}
function numericChange(map, key, text) {
  const updated = { ...map }
  if (text === '') delete updated[key]
  else updated[key] = Number(text)
  return updated
}

function AnnualOverview({ budgets, channel, month, selectMonth }) {
  const values = Object.fromEntries(months.map(m => [m, channelBudget(budgets?.[m]?.[channel])]))
  const annual = periodSum(values)
  return <section className="break-section">
    <div className="break-heading"><h2>渠道年度预算</h2><small>{annual.count ? '已填 ' + annual.count + ' 个月 · ' + format(annual.total) + ' 千元' : '金额单位 · 千元'}</small></div>
    <div className="break-periods" role="group" aria-label="机制分配月份">
      {months.map((period, i) => <button type="button" key={period} aria-pressed={period === month}
        title={monthName(period) + ' · ' + (values[period] == null ? '预算待填' : values[period] + ' 千元')}
        onClick={() => selectMonth(period)}><span>{i+1}月</span><b>{values[period] == null ? '—' : whole.format(values[period])}</b></button>)}
    </div></section>
}

export function BusinessBreakdown({ book, channel, account, month, setMonth, save, goStock, goPlan, conflict, settlements=[] }) {
  const [drafts, setDrafts] = useState({})
  const [feedback, notify] = useState('')
  const key = channel + ':' + month
  const draft = drafts[key] || {}
  const baseRows = book.plans[channel] ?? []
  const previousMix = book.mobByChannel?.[channel]?.[month]
  const { amount:target, legacy } = allocationTarget(book,channel,month)
  const mix = { ...previousMix, target, shares: draft.mix?.shares ?? previousMix?.shares ?? {} }
  const changedTarget = target != null && previousMix?.target !== target && Object.keys(mix.shares).length > 0
  const setDraft = next => {
    setDrafts({ ...drafts, [key]: next })
    notify('')
  }
  const selectMonth = m => { setMonth(m); notify('') }
  const { total, remaining, over } = mobSummary(mix)
  let working = book
  let problem = ''
  if (draft.mix || changedTarget) {
    try { working = { ...book, ...applyMob(book, channel, month, mix) } }
    catch (error) { problem = error.message }
  }
  const plans = (working.plans[channel] || []).map(row => {
    const entries = draft.components?.[row.id]
    return entries ? { ...row, componentQty: { ...row.componentQty, [month]: entries } } : row
  })
  const selected = plans.filter(row => row.inputNso?.[month] != null || row.qty?.[month] != null ||
    Object.hasOwn(mix.shares, row.id) || Object.hasOwn(previousMix?.shares || {}, row.id) || draft.added?.includes(row.id))
  const unused = plans.filter(row => mobEligible(row) && !selected.includes(row))
  const models = selected.map(row => {
    const gift = giftPlan(row)
    const price = planPrice(book, row)
    const recipe = row.kind === 'bundle' ? findRecipe(book, row.ref) : null
    const amount = gift ? null : (problem && Object.hasOwn(mix.shares, row.id)
      ? mobAmount(mix.target, mix.shares[row.id]) : row.inputNso?.[month])
    const quantity = gift ? row.qty?.[month] : amount != null && price > 0 ? unitsFromNso(amount * 1000, price) : null
    const block = monthlyRow(working, channel, { ...row, qty: { [month]: quantity } }, month)
    const parts = recipe ? keyedRecipeLines(recipe)
      .filter(({ key, line }) => line.qty || row.componentQty?.[month]?.[key])
      .map(({ key, line }) => {
        const qty = row.componentQty?.[month]?.[key] ?? line.qty
        const group = recipe.variants.findIndex(variant => variant.id === line.group)
        const share = group < 0 ? 100 : sharesFor(recipe, month)[group]
        const product = book.products.find(product => product.id === line.sku)
        return { key, name: product?.shortName || line.sku, sku: product?.omsCode, role: line.role, qty,
          group: recipe.variants[group]?.name, share,
          demand: block.reasons.length || quantity == null || share == null ? null : quantity * qty * share / 100 }
      }) : block.lines.map(line => ({
        key: line.sku, name: line.product.shortName, sku: line.product.omsCode, role: line.role,
        qty: line.qty, demand: line.demand,
      }))
    const pricingRecipe = recipe || (row.kind === 'single' && row.role === 'FG' && {
      id: row.id, variants: [], lines: [{ sku: row.ref, role: 'FG', qty: 1 }],
    })
    const pricing = pricingRecipe && recipePreCoupon(pricingRecipe, book.products, month, row.componentQty?.[month])
    return { row, recipe, price, gift, quantity, amount, parts, block, pricing }
  })
  const summary = procurementRows(models.map(model => model.block), {}, '')
  const totalDemand = sumSkuUnits(summary, row => row.sku, row => row.demand)
  const staged = Boolean(draft.mix || draft.components || changedTarget)
  const editQty = (row, key, value) => setDraft({ ...draft,
    components: { ...draft.components, [row.id]: numericChange(row.componentQty?.[month], key, value) },
  })
  function recalculate() {
    notify('')
    try {
      if (problem) throw Error(problem)
      const next = publishPlan({ ...working, plans: { ...working.plans, [channel]: plans } }, new Date().toISOString())
      if (save(next, false)) {
        setDrafts({ ...drafts, [key]: {} })
        notify('已发布，库存备货已同步。')
      } else notify('保存失败，请查看页面提示后重试。')
    } catch (error) { notify(error.message) }
  }
  return <div className="business-breakdown">
    <div className="break-toolbar"><div className="break-channel" role="group" aria-label="机制分配渠道">
      {['Store', 'Makeup', 'KOL'].map(c => <button type="button" key={c} aria-pressed={c === channel}
        onClick={() => { account(c); notify('') }}>{channelNames[c] || c}</button>)}</div>
      <div className="break-actions">
        <button type="button" className="primary" onClick={recalculate}
          disabled={Boolean(problem) || conflict || (!staged && !book.planRun?.dirty && Boolean(book.planRun?.at)) || !baseRows.length}>
          应用并重算</button></div>
    </div>
    {settlements.length>0 && <p className="break-note">{settlements.map(g=>(g.scenario==='extra'?'Extra':'Base')+' 活动占用 '+format(g.reserved)+' 千元、常规剩余 '+format(g.remaining)+' 千元').join('；')}。下方月机制金额用于分配常规权重，分段后的生效件数见月度需求。</p>}
    {feedback && <p className="break-notice" role="status">{feedback}</p>}
    <AnnualOverview budgets={book.budgetByMonth} {...{ channel, month, selectMonth }} />
    <section className="break-section">
      <div className="break-heading"><h2>{monthName(month)}目标与机制</h2>
        <small>{channelNames[channel] || channel} · 千元</small></div>
      <div className="break-targets">
        <div><span>{legacy ? '上次保存的分配目标' : '渠道月预算'}</span><b>{format(target)} 千元</b></div>
      </div>
      {target == null && <p className="break-note">在上方填写并保存此渠道的 Base 和 Extra 预算，无额外预算时可填 0。</p>}
      {models.length > 0 && <div className="break-table-scroll"><table className="break-table">
        <thead><tr><th>机制 / 计划</th><th>MOB %</th><th>销售额（千元）</th><th>售价（元）</th><th>预计套 / 件</th></tr></thead>
        <tbody>{models.map(({ row, gift, price, quantity, amount }) => <tr key={row.id}>
          <th>{row.name || row.id}{row.account && <small>{row.account}</small>}</th>
          <td>{mobEligible(row) ? <input type="number" min="0" step="any" aria-label={(row.name || row.id) + ' MOB'}
            placeholder="—" value={mix.shares[row.id] ?? ''} onChange={e => e.target.validity.valid && setDraft({
              ...draft, mix: { ...mix, shares: numericChange(mix.shares, row.id, e.target.value) },
            })} /> : '—'}</td>
          <td>{format(amount)}</td><td>{gift ? '—' : format(price)}</td><td>{formatUnits(quantity)}</td>
        </tr>)}</tbody></table></div>}
      <div className="break-allocation">
        <p role="status">已分配 MOB <b>{format(total)}%</b>　{over ? '超出目标' : '待分配目标'} <b>{format(remaining == null ? null : Math.abs(remaining))}</b> 千元</p>
        {unused.length > 0 && <select aria-label="加入本月计划行" value="" onChange={e => setDraft({
          ...draft, added: [...(draft.added || []), e.target.value],
        })}><option value="">加入本月机制…</option>{unused.map(row => <option key={row.id} value={row.id}>{row.name || row.id}</option>)}</select>}
      </div>
      {total < 100 - 1e-8 && <p className="break-note">当前拆解只覆盖已填的机制。剩余目标待分配。</p>}
      {problem && <p role="alert" className="break-alert">{problem}</p>}
    </section>
    <section className="break-section">
      <div className="break-heading"><h2>机制拆到 SKU</h2><small>{monthName(month)} · 每套用量与需求</small></div>
      {!models.length && <p className="break-note">本月尚无参与拆解的计划。可加入已有机制，或<button type="button" onClick={goPlan}>前往年度计划添加计划行</button>。</p>}
      {models.map(({ row, recipe, quantity, parts, block, pricing }) => <article className="break-offer" key={row.id}>
        <header><h3>{recipe?.name || row.name || row.id}</h3><span>{formatUnits(quantity)} {row.kind === 'bundle' ? '套' : '件'}</span></header>
        <PreCoupon value={pricing} label="本月每套" />
        {block.reasons.length > 0 && <p className="break-alert">{block.reasons.join(' · ')}</p>}
        <div className="break-offer-body">
        {parts.length > 0 && <div className="break-table-scroll"><table className="break-table break-components">
          <thead><tr><th>组件 / 商家编码</th><th>用途</th><th>每套件数</th><th>需求件数</th></tr></thead>
          <tbody>{parts.map(part => <tr key={part.key}>
            <th>{part.name}<small>{[part.sku, part.group && part.group + ' ' + format(part.share) + '%'].filter(Boolean).join(' · ')}</small></th>
            <td>{part.role}</td><td>{recipe ? <input type="number" min="0" step="1" aria-label={(row.name || row.id) + ' ' + part.name + ' 每套件数'}
              value={part.qty ?? ''} onFocus={e => e.target.select()} onChange={e => e.target.validity.valid && editQty(row, part.key, e.target.value)} />
              : formatUnits(part.qty)}</td><td>{formatUnits(part.demand)}</td>
          </tr>)}</tbody></table></div>}

        </div>
      </article>)}
      <div className="break-bottom">
        <div>当前渠道 <b>{summary.length}</b> 个已展开的 SKU · 合计 <b>{formatUnits(totalDemand)}</b> 件
          <small>含卖品和赠品，同一 OMS 编码合并。</small></div>
        <button type="button" onClick={goStock}>查看库存备货</button>
      </div>
      {staged && <p className="break-note">当前显示试算值。应用后发布到工作台，组件用量仅用于本计划行的当前月。</p>}
    </section>
  </div>
}
