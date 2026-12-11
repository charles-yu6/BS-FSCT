import { ceilUnits } from './unit-count.js'
import React from 'react'
import { Search } from 'lucide-react'
import { productColumns } from './WorkbenchEditors'

export function ProductSourceTable({
  products = [],
  drafts,
  filter,
  search,
  details,
  create,
  update,
}) {
  if (update)
    return (
      <p className="delivery-state">
        商品编辑已更新。
        <button onClick={() => location.reload()}>刷新工作区</button>
      </p>
    )
  const query = filter.toLowerCase()
  const rows = products.filter((p) =>
    [p.shortName, p.fullName, p.omsCode, p.gcode, p.dmdUnit, p.cnCode].some(
      (s) =>
        String(s ?? '')
          .toLowerCase()
          .includes(query),
    ),
  )

  function openCard(product, row) {
    row.focus({ preventScroll: true })
    details(product, row)
  }

  return (
    <section className="catalog-surface">
      <div className="catalog-toolbar">
        <label className="wb-search">
          <Search size={16} aria-hidden="true" />
          <input
            aria-label="搜索商品"
            placeholder="搜索品名或编码"
            value={filter}
            onChange={(e) => search(e.target.value)}
          />
        </label>
        <button onClick={create}>
          {drafts?.has(null) ? '继续新增商品' : '＋ 新增商品'}
        </button>
      </div>
      <div
        className="wb-scroll product-source"
        role="region"
        aria-label="商品数据源表"
        tabIndex={0}
      >
        <table>
          <thead>
            <tr>
              {productColumns.map(([key, label]) => (
                <th key={key} scope="col">
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((product) => (
              <tr
                key={product.id}
                data-product-id={product.id}
                tabIndex={0}
                aria-haspopup="dialog"
                aria-label={[
                  product.shortName,
                  product.omsCode || product.gcode || product.id,
                ].join(' · ')}
                aria-description="按 Enter 打开产品卡"
                onClick={(event) => openCard(product, event.currentTarget)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && !event.repeat) {
                    event.preventDefault()
                    openCard(product, event.currentTarget)
                  }
                }}
              >
                {productColumns.map(([key]) => {
                  const isName = key === 'shortName'
                  const Cell = isName ? 'th' : 'td'
                  return (
                    <Cell
                      key={key}
                      scope={isName ? 'row' : undefined}
                      data-field={key}
                    >
                      <span className="source-value">{(key === 'sfdy' ? ceilUnits(product[key]) : product[key]) ?? ''}</span>
                      {isName && drafts?.has(product.id) && (
                        <small>未保存草稿</small>
                      )}
                    </Cell>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!rows.length && (
        <p className="catalog-empty" role="status">
          未找到匹配商品 <button onClick={() => search('')}>清除筛选</button>
        </p>
      )}
    </section>
  )
}

ProductSourceTable.usesProductCard = true
