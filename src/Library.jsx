import { ceilUnits } from './unit-count.js'
import { materialLabel } from './meeting-catalog'
import React, { useState } from 'react'
import {
  Boxes,
  Eye,
  ChevronLeft,
  ChevronRight,
  Pencil,
  Plus,
  Search,
  Trash2,
} from 'lucide-react'
import { format, monthComponents, months, uid } from './model'
import { Dialog, IconButton } from './controls'
const variants = () => [
  { id: uid(), name: '滋润', ratio: 0.6 },
  { id: uid(), name: '清爽', ratio: 0.4 },
]
const component = (variant = '') => ({
  id: uid(),
  sku: '',
  name: '',
  category: '',
  qty: 1,
  price: '',
  variant,
})
function newBundle() {
  const split = variants()
  return {
    id: uid(),
    name: '',
    kind: '套组',
    channel: 'Store',
    rsp: '',
    coupon: '',
    campaign: '',
    variants: split,
    components: [component(split[0].id), component(split[1].id)],
  }
}
function componentRoles(c, offers) {
  const sku = c.sku.trim()
  const name = c.name.trim()
  const named = offers.filter(o => name && (o.shortName === name || o.fullName === name))
  const matches = sku
    ? offers.filter(o => o.omsCode === sku && (!named.length || named.includes(o)))
    : named
  if (matches.length !== 1) return []
  if (matches[0]['类别'] === '中小样') return ['POSM1']
  return matches[0]['类别'] === '产品' ? ['FG', 'FOC'] : []
}

function Editor({ initial, existing, offers, onSave, onClose, onDelete, used }) {
  const [draft, set] = useState(() => structuredClone(initial))
  const [error, fail] = useState(''),
    [deleting, confirmDelete] = useState(false)
  const [discard, confirmDiscard] = useState(false)
  const change = (k, v) => {
    set((d) => ({ ...d, [k]: v }))
    fail('')
  }
  const patch = (key, id, values) =>
    change(
      key,
      draft[key].map((item) =>
        item.id === id ? { ...item, ...values } : item,
      ),
    )
  function rolesFor(c) {
    const roles = componentRoles(c, offers)
    if (roles.length) return roles
    // An unchanged legacy component keeps its recorded role when editing other fields.
    const previous = existing && initial.components.find(item => item.id === c.id)
    return previous && c.sku === previous.sku && c.name === previous.name && previous.category
      ? [previous.category] : []
  }
  const roles = draft.components.map(rolesFor)
  function close() {
    if (JSON.stringify(draft) !== JSON.stringify(initial)) confirmDiscard(true)
    else onClose()
  }
  function save(e) {
    e.preventDefault()
    if (!draft.name.trim()) {
      fail('请填写套装名。')
      return
    }
    if (
      !draft.components.length ||
      draft.components.some((c) => !c.name.trim())
    ) {
      fail('每个套装至少要有一个具名组件。')
      return
    }
    if (
      draft.variants.length &&
      (draft.variants.some((v) => !v.name.trim() || v.ratio === '') ||
        Math.abs(
          draft.variants.reduce((sum, v) => sum + Number(v.ratio), 0) - 1,
        ) > 1e-8)
    ) {
      fail('请填写规格名，两项比例相加须为 1。')
      return
    }
    for (const [i, c] of draft.components.entries()) {
      if (!roles[i].includes(c.category)) {
        const reason = roles[i].length ? '请选择用途。' : '用途待核，请核对商品源编码或品名。'
        fail('第 ' + (i + 1) + ' 个组件' + reason)
        return
      }
    }
    const optional = (v) => (v === '' || v == null ? null : Number(v))
    onSave({
      ...draft,
      name: draft.name.trim(),
      rsp: optional(draft.rsp),
      coupon: optional(draft.coupon),
      variants: draft.variants.map((v) => ({
        ...v,
        name: v.name.trim(),
        ratio: Number(v.ratio),
      })),
      components: draft.components.map((c) => ({
        ...c,
        name: c.name.trim(),
        sku: c.sku.trim(),
        qty: optional(c.qty),
        price: optional(c.price),
      })),
    })
  }
  return (
    <Dialog
      title={existing ? '编辑机制套装' : '新建机制套装'}
      wide
      onClose={close}
    >
      <form onSubmit={save} className="editor-form">
        <div className="editor-fields">
          <div className="form-section">
            <h3>套装信息</h3>
            <div className="fields">
              <label className="span2">
                套装名
                <input
                  autoFocus
                  data-dialog-start
                  required
                  value={draft.name}
                  onChange={(e) => change('name', e.target.value)}
                  placeholder="输入套装或单品名称"
                />
              </label>
              <label>
                渠道
                <select
                  value={draft.channel}
                  onChange={(e) => change('channel', e.target.value)}
                >
                  <option>Store</option>
                  <option>KOL</option>
                </select>
              </label>
              <label>
                分组
                <select
                  value={draft.kind}
                  onChange={(e) => change('kind', e.target.value)}
                >
                  <option>套组</option>
                  <option>单品</option>
                </select>
              </label>
              <label>
                参考 RSP（元）
                <input
                  type="number"
                  step="any"
                  min="0"
                  value={draft.rsp ?? ''}
                  onChange={(e) => change('rsp', e.target.value)}
                />
              </label>
              <label>
                券额（元）
                <input
                  type="number"
                  step="any"
                  min="0"
                  value={draft.coupon ?? ''}
                  onChange={(e) => change('coupon', e.target.value)}
                />
              </label>
              <label className="span2">
                Campaign
                <input
                  value={draft.campaign ?? ''}
                  onChange={(e) => change('campaign', e.target.value)}
                  placeholder="选填"
                />
              </label>
            </div>
          </div>
          <div className="form-section">
            <div className="section-line">
              <h3>规格拆分</h3>
              <label className="check">
                <input
                  type="checkbox"
                  checked={!!draft.variants.length}
                  onChange={(e) => {
                    set((d) => ({
                      ...d,
                      variants: e.target.checked ? variants() : [],
                      components: d.components.map((c) => ({
                        ...c,
                        variant: '',
                      })),
                    }))
                    fail('')
                  }}
                />
                启用双规格
              </label>
            </div>
            {draft.variants.length ? (
              <div className="variants">
                {draft.variants.map((v, i) => (
                  <div key={v.id}>
                    <label>
                      规格 {i + 1}
                      <input
                        value={v.name}
                        required
                        onChange={(e) =>
                          patch('variants', v.id, { name: e.target.value })
                        }
                      />
                    </label>
                    <label>
                      比例
                      <input
                        type="number"
                        step="any"
                        required
                        min="0"
                        max="1"
                        value={v.ratio}
                        onChange={(e) =>
                          patch('variants', v.id, { ratio: e.target.value })
                        }
                      />
                    </label>
                  </div>
                ))}
              </div>
            ) : (
              <p className="hint">组件按整套用量计算，比例为 1。</p>
            )}
          </div>
          <div className="form-section">
            <div className="section-line">
              <h3>
                组件清单 <small>{draft.components.length}</small>
              </h3>
              <button
                type="button"
                className="quiet"
                onClick={() =>
                  change('components', [...draft.components, component()])
                }
              >
                <Plus size={14} />
                添加组件
              </button>
            </div>
            <div className="component-scroll">
              <table className="component-table">
                <thead>
                  <tr>
                    {[
                      'SKU 编码',
                      '品名',
                      '类别',
                      'L 件数',
                      '单价',
                      '所属规格',
                      '',
                    ].map((t, i) => (
                      <th key={i}>{t}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {draft.components.map((c, i) => (
                    <tr key={c.id}>
                      {['sku', 'name'].map((key, j) => (
                        <td key={key}>
                          <input
                            aria-label={(j ? '品名' : 'SKU') + ' ' + (i + 1)}
                            value={c[key]}
                            required={key === 'name'}
                            onChange={(e) =>
                              patch('components', c.id, {
                                [key]: e.target.value,
                                category: '',
                              })
                            }
                          />
                        </td>
                      ))}
                      <td>
                        <select
                          aria-label={'类别 ' + (i + 1)}
                          value={roles[i].includes(c.category) ? c.category : ''}
                          onChange={(e) =>
                            patch('components', c.id, {
                              category: e.target.value,
                            })
                          }
                        >
                          <option value="">{(c.sku || c.name) && !roles[i].length ? '用途待核' : '用途待选'}</option>
                          {roles[i].map((v) => (
                            <option key={v} value={v}>{materialLabel(v)}</option>
                          ))}
                        </select>
                      </td>
                      {['qty', 'price'].map((key, j) => (
                        <td key={key}>
                          <input
                            aria-label={
                              (j ? '单价' : '每套件数') + ' ' + (i + 1)
                            }
                            type="number"
                            step="any"
                            min="0"
                            value={c[key] ?? ''}
                            onChange={(e) =>
                              patch('components', c.id, {
                                [key]: e.target.value,
                              })
                            }
                          />
                        </td>
                      ))}
                      <td>
                        <select
                          aria-label={'所属规格 ' + (i + 1)}
                          value={c.variant}
                          onChange={(e) =>
                            patch('components', c.id, {
                              variant: e.target.value,
                            })
                          }
                        >
                          <option value="">整套 × 1</option>
                          {draft.variants.map((v) => (
                            <option key={v.id} value={v.id}>
                              {v.name}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td>
                        <IconButton
                          label={'移除组件 ' + (i + 1)}
                          onClick={() =>
                            change(
                              'components',
                              draft.components.filter(
                                (item) => item.id !== c.id,
                              ),
                            )
                          }
                        >
                          <Trash2 size={14} />
                        </IconButton>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
        <div className="editor-footer">
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
          {discard ? (
            <div className="actions">
              <span>放弃未保存的修改？</span>
              <button type="button" onClick={() => confirmDiscard(false)}>
                继续编辑
              </button>
              <button type="button" onClick={onClose}>
                放弃修改
              </button>
            </div>
          ) : deleting ? (
            <div className="actions">
              <span>
                {used
                  ? '计划正在使用这个套装，请先清除对应行的选择。'
                  : '从机制库中删除这个套装？'}
              </span>
              <button type="button" onClick={() => confirmDelete(false)}>
                返回
              </button>
              {!used && (
                <button type="button" className="danger" onClick={onDelete}>
                  确认删除
                </button>
              )}
            </div>
          ) : (
            <div className="actions">
              {existing && (
                <button
                  type="button"
                  className="quiet danger"
                  onClick={() => confirmDelete(true)}
                >
                  <Trash2 size={15} />
                  删除套装
                </button>
              )}
              <div className="spacer" />
              <button type="button" onClick={close}>
                取消
              </button>
              <button type="submit">保存套装</button>
            </div>
          )}
        </div>
      </form>
    </Dialog>
  )
}
function SourceRecipe({ bundle, onClose }) {
  const [month, select] = useState(Object.keys(bundle.monthly)[0])
  const recipe = bundle.monthly[month]
  const components = monthComponents(bundle, month)
  return (
    <Dialog title={bundle.name + ' · 月度源表参数'} onClose={onClose} wide>
      <label>
        月份{' '}
        <select value={month} onChange={(e) => select(e.target.value)}>
          {months.map((m) => (
            <option key={m}>{m}</option>
          ))}
        </select>
      </label>
      {recipe ? (
        <>
          <p>
            {bundle.channel} · RSP {recipe.rsp ?? ''} · 源表 {month} 第{' '}
            {recipe.headers.join('、')} 行
          </p>
          {!!recipe.conflicts.length && (
            <p>
              同月原表配方存在差异，{recipe.conflicts.length} 个组件待核准。
            </p>
          )}
          <div className="lib-scroll">
            <table className="lib-table">
              <thead>
                <tr>
                  {['类目', '商家编码', '品名', '每套件数', '比例'].map(
                    (key) => (
                      <th key={key}>{key}</th>
                    ),
                  )}
                </tr>
              </thead>
              <tbody>
                {components.map((c) => (
                  <tr key={c.id}>
                    <td>{materialLabel(c.category)}</td>
                    <td>{c.sku}</td>
                    <td>{c.name}</td>
                    <td>{ceilUnits(c.qty) ?? ''}</td>
                    <td>{c.ratio == null ? '' : format(c.ratio)}</td>
                  </tr>
                ))}
                {recipe.conflicts.map((index) => {
                  const c = bundle.components[index]
                  return <tr key={'pending-' + index}>
                    <td>{materialLabel(c.category)}</td><td>{c.sku}</td><td>{c.name}</td>
                    <td colSpan={2}>同月配方待核准</td>
                  </tr>
                })}
              </tbody>
            </table>
          </div>
        </>
      ) : (
        <p>当月无源表机制。</p>
      )}
    </Dialog>
  )
}
export function Library({ library, rows, offers = [], onSave, onDelete }) {
  const [q, query] = useState(''),
    [page, paginate] = useState(0),
    [edit, setEdit] = useState(null)
  const filtered = library.filter((b) =>
    b.name.toLowerCase().includes(q.trim().toLowerCase()),
  )
  const pages = Math.max(1, Math.ceil(filtered.length / 5)),
    current = Math.min(pages - 1, page)
  const existing = edit && library.some((b) => b.id === edit.id)
  return (
    <section className="library">
      <div className="section-heading">
        <div className="section-name">
          <Boxes size={20} />
          <h2>定制机制套装</h2>
          <span className="count">{library.length}</span>
        </div>
        <div className="actions">
          <label className="search library-search">
            <Search size={14} />
            <input
              aria-label="搜索机制库"
              placeholder="搜索套装"
              value={q}
              onChange={(e) => {
                query(e.target.value)
                paginate(0)
              }}
            />
          </label>
          <button onClick={() => setEdit(newBundle())}>
            <Plus size={15} />
            新建套装
          </button>
        </div>
      </div>
      <div className="lib-scroll">
        <table className="lib-table">
          <thead>
            <tr>
              <th>套装 / 单品名称</th>
              <th>渠道</th>
              <th>组件数</th>
              <th>规格比例</th>
              <th>参考 RSP</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {filtered.slice(current * 5, current * 5 + 5).map((b) => (
              <tr key={b.id}>
                <td>
                  <strong>{b.name}</strong>
                  {b.source && <small>{b.source}</small>}
                </td>
                <td>{b.channel}</td>
                <td>{b.components.length}</td>
                <td>
                  {b.monthly ? '按月' : b.variants.length
                    ? b.variants
                        .map((v) => format(v.ratio * 100) + '%')
                        .join(' / ')
                    : '整套'}
                </td>
                <td>{format(b.rsp)}</td>
                <td>
                  <IconButton
                    label={(b.monthly ? '查看月度参数 ' : '编辑 ') + b.name + ' ' + (b.source || '')}
                    onClick={() => setEdit(b)}
                  >
                    {b.monthly ? <Eye size={15} /> : <Pencil size={15} />}
                  </IconButton>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!filtered.length && <p className="empty">没有匹配的套装</p>}
      <div className="lib-foot">
        {filtered.length} 个机制
        <div className="actions">
          <IconButton
            label="机制库上一页"
            disabled={!current}
            onClick={() => paginate(current - 1)}
          >
            <ChevronLeft size={15} />
          </IconButton>
          {current + 1} / {pages}
          <IconButton
            label="机制库下一页"
            disabled={current + 1 >= pages}
            onClick={() => paginate(current + 1)}
          >
            <ChevronRight size={15} />
          </IconButton>
        </div>
      </div>
      {edit?.monthly && <SourceRecipe bundle={edit} onClose={() => setEdit(null)} />}
      {edit && !edit.monthly && (
        <Editor
          initial={edit}
          existing={existing}
          offers={offers}
          used={rows.some((r) => r.bundleId === edit.id)}
          onClose={() => setEdit(null)}
          onSave={(b) => {
            onSave(b)
            setEdit(null)
          }}
          onDelete={() => {
            onDelete(edit.id)
            setEdit(null)
          }}
        />
      )}
    </section>
  )
}
