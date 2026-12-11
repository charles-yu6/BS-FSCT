import React from 'react'
import { percentOf } from './pre-coupon'

const money = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 })
const cash = value => Number.isFinite(value) ? money.format(value) : '—'

export function PreCoupon({ value, label }) {
  if (!value) return null
  return <div className="pre-coupon">
    <div className="pre-coupon-summary">
      {label && <span>{label}</span>}
      <span>正装价值（元）<b>{cash(value.mainValue)}</b></span>
      <span>赠品价值（元）<b>{cash(value.giftValue)}</b></span>
      <span title="正装价值 ÷（正装价值 + 赠品价值）">券前折扣<b>{percentOf(value.discount)}</b></span>
      <span title="1 − 券前折扣">券前 Off%<b>{percentOf(value.off)}</b></span>
    </div>
    {value.groups?.length > 0 && <div className="pre-coupon-groups">
      {value.groups.map((group, i) => <div key={i}>
        <strong>{group.label}</strong>{Number.isFinite(group.share) && ' · 占比 ' + money.format(group.share) + '%'}
        {'　正装 ' + cash(group.mainValue) + ' 元　赠品 ' + cash(group.giftValue) + ' 元　券前折扣 ' +
          percentOf(group.discount) + '　券前 Off% ' + percentOf(group.off)}
      </div>)}
    </div>}
    {value.discount == null && <small>待核对正装、赠品的用途与价值，或当月规格占比。</small>}
  </div>
}
