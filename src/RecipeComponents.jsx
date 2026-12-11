import React, { useMemo, useRef } from 'react'
import { eligible, inventoryOrder } from './workbench-1125'
import { Picker } from './controls'

export function RecipeComponents({ recipe, products, change }) {
  const { lines, variants } = recipe
  const table = useRef(null)
  const choices = useMemo(
    () =>
      inventoryOrder(products).map((p) => ({
        id: p.id,
        name: p.shortName,
        source: [
          p.omsCode,
          p.fullName !== p.shortName && p.fullName,
          p.gcode,
          p.dmdUnit,
        ]
          .filter(Boolean)
          .join(' · '),
      })),
    [products],
  )
  function replace(index, ...items) {
    change([...lines.slice(0, index), ...items, ...lines.slice(index + 1)])
  }
  function add() {
    change([...lines, { sku: '', role: '', qty: 1, group: '' }])
    requestAnimationFrame(() =>
      table.current
        ?.querySelector('tr[data-line="' + lines.length + '"] .pick')
        ?.focus(),
    )
  }
  return (
    <section className="form-section">
      <h3>组件</h3>
      <div
        className="wb-scroll recipe-components"
        role="region"
        aria-label="组件拼法表"
        tabIndex={0}
      >
        <table ref={table}>
          <thead>
            <tr>
              {[
                '商品 / OMS',
                'Cat',
                '适用范围',
                '件 / 套',
                '源 RRP（元/件）',
                '配套组',
                '操作',
              ].map((label) => (
                <th key={label} scope="col">
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {lines.map((line, index) => {
              const p = products.find((item) => item.id === line.sku)
              const roles = eligible(p).filter(Boolean)
              const patch = (fields) => replace(index, { ...line, ...fields })
              return (
                <tr
                  className="component-row"
                  data-line={index}
                  data-sku={line.sku}
                  key={index}
                >
                  <td className="recipe-offer">
                    <Picker
                      productChoices
                      library={choices}
                      label="商品源 SKU"
                      value={line.sku}
                      displayName={
                        <span className="offer-identity">
                          <strong>{p?.shortName || '选择商品'}</strong>
                          <small>{p?.omsCode}</small>
                        </span>
                      }
                      onChange={(choice) => {
                        const roles = eligible(
                          products.find((p) => p.id === choice?.id),
                        ).filter(Boolean)
                        replace(index, {
                          sku: choice?.id || '',
                          role: roles.length === 1 ? roles[0] : '',
                          group: line.group,
                          qty: line.qty,
                        })
                      }}
                    />
                  </td>
                  <td>
                    <select
                      aria-label="组件用途"
                      required
                      value={line.role}
                      onChange={(e) => patch({ role: e.target.value, valueRole: undefined })}
                    >
                      <option value="">选择用途</option>
                      {roles.map((role) => (
                        <option key={role}>{role}</option>
                      ))}
                    </select>
                    {line.role === 'POSM1' && <select aria-label="券前价值用途"
                      value={line.valueRole === 'unknown' ? '' : line.valueRole || ''} onChange={e => patch({ valueRole: e.target.value || 'unknown' })}>
                      <option value="">价值用途待确认</option><option value="gift">计入赠品</option>
                      <option value="exclude">包材等 · 排除</option>
                    </select>}
                  </td>
                  <td>
                    <select
                      aria-label="适用范围"
                      value={line.group || ''}
                      onChange={(e) => {
                        if (e.target.value === '__split')
                          replace(
                            index,
                            ...variants.map((v, i) => ({
                              ...line,
                              group: v.id,
                              ...(line.ttl != null && {
                                ttl: i === 0 && line.ttl,
                              }),
                            })),
                          )
                        else patch({ group: e.target.value, ttl: undefined })
                      }}
                    >
                      <option value="">全部规格共用</option>
                      {variants.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.name}
                        </option>
                      ))}
                      {!line.group && variants.length > 1 && (
                        <option value="__split">拆为各规格专用</option>
                      )}
                    </select>
                  </td>
                  <td>
                    <input
                      aria-label="每套 qty"
                      type="number"
                      min="0"
                      step="1"
                      required
                      value={line.qty ?? ''}
                      onChange={(e) =>
                        patch({
                          qty:
                            e.target.value === ''
                              ? null
                              : e.target.valueAsNumber,
                        })
                      }
                    />
                  </td>
                  <td className="sku-rsp">{p?.rrp ?? ''}</td>
                  <td>
                    {line.role === 'POSM1' && (
                      <input
                        aria-label="配套组"
                        value={line.pair || ''}
                        onChange={(e) => patch({ pair: e.target.value })}
                      />
                    )}
                  </td>
                  <td>
                    <button
                      type="button"
                      aria-label={'移除组件 · ' + (p?.shortName || index + 1)}
                      onClick={() => replace(index)}
                    >
                      移除
                    </button>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <button type="button" className="line-action" onClick={add}>
        ＋ 添加组件
      </button>
    </section>
  )
}
