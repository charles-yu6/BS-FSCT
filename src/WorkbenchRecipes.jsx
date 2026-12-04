import React, { useLayoutEffect, useRef, useState } from 'react'
import { Plus } from 'lucide-react'
import { months } from './model'
import {
  freshId,
  selectionIssues,
  sharesFor,
  acceptableMonth,
  combinationKey,
} from './workbench-1125'
import { Dialog } from './controls'
import { Field, RecipeFrontTable, RecipeShares } from './WorkbenchEditors'
import { MonthlyShareEntry, sharePair } from './MonthlyShareEntry'
import { RecipeComponents } from './RecipeComponents'

function Composer({
  recipe: r,
  edits,
  entry,
  change,
  products,
  recipes,
  save,
  cancel,
  dirty,
  writeError,
  onDelete,
}) {
  const [problem, setProblem] = useState('')
  const [removal, setRemoval] = useState('')
  const [written, setWritten] = useState(null)
  const [saveAttempt, setSaveAttempt] = useState(0)
  const versions = sharePair(r.variants)
  function canChangeVersions(variants) {
    if (!entry?.typed) return true
    if (
      JSON.stringify(sharePair(variants)?.map((v) => v.id)) ===
      JSON.stringify(versions?.map((v) => v.id))
    )
      return true
    setProblem('请先应用或取消待填占比，再调整规格。')
    return false
  }
  const update = (patch) => {
    if (patch.variants && !canChangeVersions(patch.variants)) return
    setWritten(null)
    setRemoval('')
    change({ ...r, ...patch }, edits, entry)
    setProblem('')
  }
  function monthValues(month) {
    return edits[month]
      ? r.variants.map((v) => edits[month][v.id] ?? null)
      : sharesFor(r, month)
  }
  function percent(month, index, text) {
    const values = monthValues(month)
    const value = text === '' ? null : Number(text)
    // 只改当前格：输入、逐位删除、清空、失焦都不向其他比例格代填，
    // 不完整或合计不足 100 由保存校验拦截提示。
    values[index] = value
    const ratios = Object.fromEntries(
      r.variants.map((v, i) => [v.id, values[i]]),
    )
    change(r, { ...edits, [month]: ratios })
    setWritten(null)
    setProblem('')
  }
  function submit(event) {
    event.preventDefault()
    if (versions && entry?.typed) {
      setSaveAttempt((n) => n + 1)
      return
    }
    const next = { ...r }
    for (const [period, ratios] of Object.entries(edits)) {
      if (!acceptableMonth(r.variants.map((v) => ratios[v.id]))) {
        const bad =
          r.variants.find(
            (v) =>
              ratios[v.id] == null || ratios[v.id] < 0 || ratios[v.id] > 100,
          ) || r.variants[0]
        const input = event.currentTarget.elements.namedItem(
          period + '-' + bad.id,
        )
        if (input) {
          input.closest('details').open = true
          input.focus()
        }
        setProblem(period + ' 的比例须为 0–100，合计 100%。')
        return
      }
      if (r.monthlySharesOnly) {
        next.shareOverrides = {
          ...next.shareOverrides,
          [period]: { values: ratios, savedAt: new Date().toISOString() },
        }
      } else {
        next.shares = { ...next.shares, [period]: ratios }
      }
    }
    for (const [period, entry] of Object.entries(next.shareOverrides || {})) {
      if (
        Object.keys(entry.values).length !== r.variants.length ||
        !acceptableMonth(r.variants.map((v) => entry.values[v.id]))
      ) {
        setProblem('规格已更改，请重新填写 ' + period + ' 的比例。')
        return
      }
    }
    const original = recipes.find((item) => item.id === next.id)
    if (original && original.campaign !== next.campaign)
      delete next.campaignByMonth
    const names = next.variants.map((v) => v.name.trim())
    if (
      new Set(names).size !== names.length &&
      (!original ||
        JSON.stringify(names) !==
          JSON.stringify(original.variants.map((v) => v.name.trim())))
    ) {
      setProblem('规格名称重复，请为每种规格填写不同名称。')
      return
    }
    const key = combinationKey(next)
    const sameComposition = original && key === combinationKey(original)
    if (
      !sameComposition &&
      recipes.some(
        (item) => item.id !== next.id && combinationKey(item) === key,
      )
    ) {
      setProblem('同一渠道已有相同配方，请在已有套组中修改月份比例。')
      return
    }
    // A recipe can be maintained before a month's split is known.
    const [issue] = selectionIssues(
      sameComposition ? next : { ...next, source: undefined },
      products,
      { allowBlankMonth: true },
    )
    if (issue) {
      setProblem(issue)
      return
    }
    setProblem('')
    setWritten(save(next))
  }
  const keyboardGrid = !versions && (
    <div className="recipe-ratio-scroll">
      <table aria-label="月份比例">
        <thead>
          <tr>
            <th scope="col">规格 / 月份</th>
            {months.map((m, i) => (
              <th scope="col" key={m}>
                {i + 1}月
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {r.variants.map((v, i) => (
            <tr key={v.id}>
              <th scope="row">{v.name}</th>
              {months.map((month) => (
                <td key={month}>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    step="any"
                    name={month + '-' + v.id}
                    aria-label={month + ' ' + v.name + ' 比例'}
                    value={monthValues(month)[i] ?? ''}
                    onChange={(event) => percent(month, i, event.target.value)}
                  />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
  const settings = (
    <>
      <div className="fields recipe-main-fields">
        <Field
          initialFocus
          label="机制名称"
          value={r.name}
          change={(name) => update({ name })}
          required
        />
        <Field
          label="机制 Channel"
          value={r.channel}
          options={['Store', 'KOL', '通用']}
          change={(channel) => update({ channel })}
        />
        <Field
          label="父行 RSP（元/套）"
          type="number"
          min={0}
          value={r.rsp}
          change={(rsp) => update({ rsp })}
          required
        />
      </div>
      <details className="recipe-settings">
        <summary>Offer、活动与券</summary>
        <div className="fields">
          <Field
            label="Offer"
            value={r.offer}
            change={(offer) => update({ offer })}
          />
          <Field
            label="Campaign"
            value={r.campaign}
            change={(campaign) => update({ campaign })}
          />
          <Field
            label="coupon（元）"
            type="number"
            min={0}
            value={r.coupon}
            change={(coupon) => update({ coupon })}
          />
        </div>
      </details>
      <details>
        <summary>规格名称</summary>
        <div className="section-line">
          <h3>规格</h3>
          <button
            type="button"
            onClick={() =>
              update({
                variants: [
                  ...r.variants,
                  {
                    id: freshId(),
                    name: '规格 ' + (r.variants.length + 1),
                    share: null,
                  },
                ],
              })
            }
          >
            添加规格
          </button>
        </div>
        {r.variants.map((v, i) => (
          <div className="recipe-spec" key={v.id}>
            <Field
              label={'规格名 ' + (i + 1)}
              required
              value={v.name}
              change={(name) =>
                update({
                  variants: r.variants.map((s) =>
                    s === v ? { ...s, name } : s,
                  ),
                })
              }
            />
            <button
              type="button"
              aria-label={'移除规格 ' + (i + 1)}
              onClick={() => {
                if (r.lines.some((l) => l.group === v.id)) {
                  setProblem('请先调整使用此规格的组件。')
                  return
                }
                const variants = r.variants.filter((s) => s !== v)
                if (!canChangeVersions(variants)) return
                const remaining = Object.fromEntries(
                  Object.entries(edits).map(([m, ratios]) => [
                    m,
                    Object.fromEntries(
                      variants.map((s) => [s.id, ratios[s.id]]),
                    ),
                  ]),
                )
                change({ ...r, variants }, remaining)
                setProblem('')
              }}
            >
              移除
            </button>
          </div>
        ))}
      </details>
    </>
  )
  const percentages = r.variants.length > 0 && (
    <section className="form-section recipe-percentages">
      <details>
        <summary>
          {versions ? '每月 NSO 占比（%）' : '每月规格份额（%）'}
        </summary>
        {versions ? (
          <MonthlyShareEntry
            key={JSON.stringify(versions.map((v) => v.id))}
            versions={versions}
            values={(month) => {
              const resolved = monthValues(month)
              return Object.fromEntries(
                r.variants.map((v, i) => [v.id, resolved[i]]),
              )
            }}
            edits={edits}
            session={entry}
            change={(nextEdits, nextEntry) => {
              setProblem('')
              setWritten(null)
              change(r, nextEdits, nextEntry)
            }}
            saveAttempt={saveAttempt}
          />
        ) : (
          keyboardGrid
        )}
      </details>
    </section>
  )
  return (
    <section className="recipe-detail">
      <form className="wb-recipe-fields recipe-composer" onSubmit={submit}>
        <div className="recipe-edit-body">
          {settings}
          {versions && percentages}
          <RecipeComponents
            recipe={r}
            products={products}
            change={(lines) => update({ lines })}
          />
          {!versions && percentages}
          <details>
            <summary>来源编码与原始行</summary>
            <RecipeFrontTable r={r} products={products} channel={r.channel} />
          </details>
        </div>
        <div className="editor-footer">
          {problem && (
            <p role="alert" className="notice error">
              {problem}
            </p>
          )}
          {removal && (
            <p role="alert" className="notice error">
              {removal}
            </p>
          )}
          <div className="actions recipe-save">
            {recipes.some((s) => s.id === r.id) && onDelete && (
              <button
                type="button"
                className="danger"
                onClick={() => {
                  setProblem('')
                  setRemoval(onDelete(r) || '')
                }}
              >
                删除机制
              </button>
            )}
            {dirty && written !== false && (
              <span role="status">修改未保存</span>
            )}
            {written === false && writeError && (
              <span role="status">{writeError}</span>
            )}
            {written && !dirty && <span role="status">机制已保存</span>}
            <button
              type="button"
              onClick={() => {
                setProblem('')
                setWritten(null)
                cancel()
              }}
            >
              取消
            </button>
            <button className="primary" type="submit" disabled={!dirty}>
              保存机制
            </button>
          </div>
        </div>
      </form>
    </section>
  )
}

export function WorkbenchRecipes({
  book,
  channel,
  selected,
  select,
  recipeDrafts,
  setRecipeDraft,
  onSaveRecipe,
  onDeleteRecipe,
  writeError,
}) {
  const [query, setQuery] = useState('')
  const [view, setView] = useState('read')
  const opener = useRef(null)
  function openCard(id, element, editing = false) {
    element.focus({ preventScroll: true })
    const grid = element.closest('.recipe-directory')
    opener.current = {
      element,
      grid,
      x: grid?.scrollLeft,
      y: grid?.scrollTop,
      top: window.scrollY,
    }
    setView(editing || recipeDrafts[id] ? 'edit' : 'read')
    select(id)
  }
  function closeCard() {
    select('')
  }
  useLayoutEffect(() => {
    if (selected || !opener.current) return
    const { element, grid, x, y, top } = opener.current
    opener.current = null
    const target = element.isConnected
      ? element
      : document.querySelector('.recipe-switchbar input')
    target?.focus({ preventScroll: true })
    grid?.scrollTo(x, y)
    window.scrollTo({ top, behavior: 'instant' })
  }, [selected])
  if (!onSaveRecipe || !setRecipeDraft || !recipeDrafts)
    return (
      <p className="delivery-state">
        机制编辑已更新。
        <button onClick={() => location.reload()}>刷新机制页</button>
      </p>
    )
  const fresh = Object.values(recipeDrafts)
    .map((d) => d.recipe)
    .filter((r) => !book.recipes.some((s) => s.id === r.id))
  const list = [...book.recipes, ...fresh]
  const active = list.find((r) => r.id === selected)
  const draft = active && recipeDrafts[active.id]
  function create(button) {
    if (fresh.length) {
      openCard(fresh[0].id, button, true)
      return
    }
    const recipe = {
      id: freshId(),
      name: '',
      offer: '',
      campaign: '',
      channel,
      coupon: null,
      rsp: null,
      monthlySharesOnly: true,
      variants: [],
      shares: {},
      lines: [],
    }
    setRecipeDraft(recipe.id, { recipe, edits: {} })
    openCard(recipe.id, button, true)
  }
  return (
    <div className="recipe-page recipe-workspace">
      <div className="recipe-stack">
        <div className="recipe-switchbar">
          <label>
            筛选{' '}
            <input
              aria-label="筛选机制"
              type="search"
              value={query}
              placeholder="机制名称或渠道"
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          <button type="button" onClick={(e) => create(e.currentTarget)}>
            <Plus size={16} />
            {fresh.length ? '继续新增机制' : '新增机制'}
          </button>
        </div>
        {active && (
          <Dialog
            side
            wide
            view={view}
            title={
              view === 'read'
                ? active.name
                : view === 'delete'
                  ? '删除机制'
                  : book.recipes.some((r) => r.id === active.id)
                    ? '编辑机制'
                    : '新增机制'
            }
            headerAction={
              view === 'read' && (
                <button
                  className="product-edit-action"
                  onClick={() => setView('edit')}
                >
                  编辑机制
                </button>
              )
            }
            onClose={view === 'delete' ? () => setView('edit') : closeCard}
          >
            {view === 'read' ? (
              <div className="recipe-reader">
                <p className="recipe-overview">
                  {active.channel} · RSP {active.rsp ?? '未填写'} 元/套 ·{' '}
                  {active.lines.length} 个组件
                </p>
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
                          '配套组',
                        ].map((label) => (
                          <th key={label} scope="col">
                            {label}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {active.lines.map((line, i) => {
                        const product = book.products.find(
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
                              {active.variants.find((v) => v.id === line.group)
                                ?.name ||
                                line.group ||
                                '全部规格共用'}
                            </td>
                            <td>{line.qty ?? ''}</td>
                            <td>{product?.rrp ?? ''}</td>
                            <td>{line.pair || ''}</td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
                <RecipeShares recipe={active} />
                <details>
                  <summary>来源编码与原始行</summary>
                  <RecipeFrontTable
                    r={active}
                    products={book.products}
                    channel={active.channel}
                  />
                </details>
              </div>
            ) : view === 'delete' ? (
              <div className="wb-editor">
                <p>删除「{active.name}」？删除会立即写入本机工作区。</p>
                {writeError && <p role="alert">{writeError}</p>}
                <div className="actions">
                  <button
                    type="button"
                    data-dialog-start
                    onClick={() => setView('edit')}
                  >
                    取消
                  </button>
                  <button
                    type="button"
                    className="danger"
                    onClick={() => {
                      onDeleteRecipe(active, true)
                    }}
                  >
                    确认删除
                  </button>
                </div>
              </div>
            ) : (
              <Composer
                key={active.id}
                recipe={draft?.recipe || active}
                edits={draft?.edits || {}}
                entry={draft?.entry}
                products={book.products}
                recipes={book.recipes}
                dirty={!!draft}
                writeError={writeError}
                change={(recipe, edits, entry) => {
                  const pristine =
                    recipe ===
                      book.recipes.find((item) => item.id === active.id) &&
                    !Object.keys(edits).length &&
                    !entry?.typed
                  setRecipeDraft(
                    active.id,
                    pristine ? null : { recipe, edits, entry },
                  )
                }}
                cancel={() => {
                  setRecipeDraft(active.id, null)
                  closeCard()
                }}
                onDelete={
                  onDeleteRecipe
                    ? (recipe) => {
                        const reason = onDeleteRecipe(recipe, false)
                        if (!reason) setView('delete')
                        return reason
                      }
                    : undefined
                }
                save={(recipe) => {
                  if (!onSaveRecipe(recipe)) return false
                  setRecipeDraft(recipe.id, null)
                  closeCard()
                  return true
                }}
              />
            )}
          </Dialog>
        )}
        <div
          className="wb-scroll recipe-directory"
          tabIndex={0}
          aria-label="机制目录"
        >
          <table>
            <thead>
              <tr>
                {['机制名称', '渠道', 'RSP（元/套）', '组件数', '规格'].map(
                  (t) => (
                    <th key={t}>{t}</th>
                  ),
                )}
              </tr>
            </thead>
            <tbody>
              {list
                .filter((r) =>
                  [r.name, r.channel]
                    .join(' ')
                    .toLowerCase()
                    .includes(query.trim().toLowerCase()),
                )
                .map((r) => (
                  <tr
                    key={r.id}
                    tabIndex={0}
                    data-recipe-id={r.id}
                    aria-haspopup="dialog"
                    aria-description="按 Enter 打开机制详情"
                    onClick={(e) => openCard(r.id, e.currentTarget)}
                    onKeyDown={(e) => {
                      if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) {
                        e.preventDefault()
                        openCard(r.id, e.currentTarget)
                      }
                    }}
                  >
                    <th scope="row">
                      {r.name || '新机制'}
                      {recipeDrafts[r.id] && <small>未保存草稿</small>}
                    </th>
                    <td>{r.channel}</td>
                    <td>{r.rsp ?? ''}</td>
                    <td>{r.lines.length}</td>
                    <td>{r.variants.map((v) => v.name).join(' / ')}</td>
                  </tr>
                ))}
            </tbody>
          </table>
          {!list.length && <p className="catalog-empty">暂无机制</p>}
          {list.length > 0 &&
            !list.some((r) =>
              [r.name, r.channel]
                .join(' ')
                .toLowerCase()
                .includes(query.trim().toLowerCase()),
            ) && (
              <p className="catalog-empty">
                没有匹配的机制{' '}
                <button onClick={() => setQuery('')}>清除筛选</button>
              </p>
            )}
        </div>
      </div>
    </div>
  )
}

WorkbenchRecipes.savesWholeRecipe = true
