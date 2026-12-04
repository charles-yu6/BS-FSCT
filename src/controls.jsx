import React, {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { createPortal } from 'react-dom'
import { Check, ChevronDown, Search, X } from 'lucide-react'
import { format } from './model'

export function IconButton({ label, children, ...props }) {
  return (
    <button
      type="button"
      className="icon-btn"
      aria-label={label}
      title={label}
      {...props}
    >
      {children}
    </button>
  )
}
export function Dialog({
  title,
  onClose,
  wide = false,
  side = false,
  headerAction,
  view,
  children,
}) {
  const ref = useRef(null)
  const id = useId()
  function keepTabInDialog(event) {
    if (event.key !== 'Tab' || event.defaultPrevented) return
    const dialog = event.currentTarget
    const controls = [
      ...dialog.querySelectorAll(
        'button,input,select,textarea,a[href],summary,[tabindex]',
      ),
    ].filter(
      (el) =>
        el.tabIndex >= 0 &&
        !el.matches(':disabled') &&
        !el.closest('[inert]') &&
        el.getClientRects().length &&
        el.checkVisibility?.() !== false,
    )
    const first = controls[0],
      last = controls.at(-1)
    const atStart =
      event.target === first ||
      event.target === dialog.querySelector('.dialog-title h2')
    const wrapTo = event.shiftKey
      ? atStart && last
      : event.target === last && first
    if (wrapTo) {
      event.preventDefault()
      wrapTo.focus()
    }
  }
  useLayoutEffect(() => {
    const dialog = ref.current
    const start =
      dialog.querySelector('[data-dialog-start]:not(:disabled)') ||
      dialog.querySelector('.dialog-title h2')
    if (dialog.open) start.focus({ preventScroll: true })
    else {
      start.setAttribute('autofocus', '')
      dialog.showModal()
      start.removeAttribute('autofocus')
    }
  }, [view])
  useLayoutEffect(() => {
    const dialog = ref.current
    return () => dialog.close()
  }, [])
  return (
    <dialog
      ref={ref}
      data-dialog-view={view}
      className={side ? 'drawer product-drawer' + (wide ? ' recipe-drawer' : '') : wide ? 'drawer' : 'confirm'}
      aria-labelledby={id}
      onKeyDown={keepTabInDialog}
      onClick={
        side
          ? (e) => {
              if (e.target !== e.currentTarget) return
              const { left, top, right, bottom } =
                e.currentTarget.getBoundingClientRect()
              if (
                e.clientX < left ||
                e.clientX > right ||
                e.clientY < top ||
                e.clientY > bottom
              ) {
                e.stopPropagation()
                onClose()
              }
            }
          : undefined
      }
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
    >
      <div className="dialog-title">
        <h2 id={id} tabIndex={-1}>
          {title}
        </h2>
        {headerAction}
        <IconButton label="关闭" onClick={onClose}>
          <X size={18} />
        </IconButton>
      </div>
      {children}
    </dialog>
  )
}
export function Picker({
  library,
  value,
  onChange,
  label,
  placeholder, onSettings, catalogKind,
  displayName,
  title,
  productChoices = false,
}) {
  const id = useId(),
    trigger = useRef(null),
    pop = useRef(null),
    search = useRef(null)
  const [open, show] = useState(false),
    [q, query] = useState(''),
    [active, highlight] = useState(0)
  const [pos, place] = useState({})
  const selected = library.find((b) => b.id === value)
  const filtered = library.filter((b) =>
    (b.name+' '+(b.source || '')).toLowerCase().includes(q.trim().toLowerCase()),
  )
  function close(focus = false) {
    show(false)
    if (focus) trigger.current?.focus()
  }
  function choose(b) {
    onChange(b)
    close(true)
  }
  function start() {
    query('')
    highlight(
      Math.max(
        0,
        library.findIndex((b) => b.id === value),
      ),
    )
    show(true)
  }
  useLayoutEffect(() => {
    if (!open) return
    const position = () => {
      const r = trigger.current.getBoundingClientRect()
      const width = Math.min(380, window.innerWidth - 24)
      const below = window.innerHeight - r.bottom
      const openAbove = below < 360 && r.top > below
      place({
        left: Math.max(8, Math.min(r.left, window.innerWidth - width - 8)),
        width,
        maxHeight: Math.max(44, (openAbove ? r.top : below) - 12),
        ...(openAbove
          ? { bottom: window.innerHeight - r.top + 4 }
          : { top: r.bottom + 4 }),
      })
    }
    position()
    search.current?.focus({ preventScroll: true })
    const outside = (e) => {
      if (
        !pop.current?.contains(e.target) &&
        !trigger.current?.contains(e.target)
      )
        close()
    }
    window.addEventListener('resize', position)
    document.addEventListener('scroll', position, true)
    document.addEventListener('pointerdown', outside)
    return () => {
      window.removeEventListener('resize', position)
      document.removeEventListener('scroll', position, true)
      document.removeEventListener('pointerdown', outside)
    }
  }, [open])
  useEffect(() => {
    pop.current
      ?.querySelector('[aria-selected="true"]')
      ?.scrollIntoView({ block: 'nearest' })
  }, [active, open])
  function keys(e) {
    if (e.key === 'Escape') {
      e.preventDefault()
      close(true)
    }
    if (e.key === 'Tab') close(true)
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      highlight(
        Math.max(
          0,
          Math.min(
            filtered.length - 1,
            active + (e.key === 'ArrowDown' ? 1 : -1),
          ),
        ),
      )
    }
    if (e.key === 'Enter') {
      e.preventDefault()
      if (filtered[active]) choose(filtered[active])
    }
  }
  return (
    <>
      <button
        type={productChoices ? 'button' : undefined}
        data-product-id={productChoices ? value : undefined}
        aria-description={productChoices && selected ? [selected.name, selected.source].join(' · ') : undefined}
        className={'pick ' + (selected ? 'selected' : '')}
        ref={trigger}
        aria-label={label}
        title={title}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => (open ? close() : start())}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault()
            start()
          }
        }}
      >
        <span>
          {displayName ?? (selected?.name || placeholder || '选择机制套装')}
        </span>
        <ChevronDown size={14} />
      </button>
      {open &&
        createPortal(
          <div ref={pop} className="picker-popup" style={pos}>
            <label className="search">
              <Search size={15} />
              <input
                aria-label="搜索商品或 Gcode"
                role="combobox"
                aria-controls={id}
                aria-expanded="true"
                aria-activedescendant={
                  filtered[active] ? id + active : undefined
                }
                ref={search}
                value={q}
                placeholder={productChoices ? "搜索品名或编码" : "搜索套装或单品名称"}
                onKeyDown={keys}
                onChange={(e) => {
                  query(e.target.value)
                  highlight(0)
                }}
              />
            </label>
            {catalogKind==='单品' && <p className="picker-note">{library.length} 行商品 · 商品源未收录包材及 Daily UV 7ml 小样。</p>}
            <div
              role="listbox"
              id={id}
              aria-label={productChoices ? "商品选项" : "机制选项"}
              className="options"
            >
              {filtered.map((b, i) => (
                <button
                  type="button"
                  tabIndex={-1}
                  role="option"
                  aria-selected={active === i}
                  id={id + i}
                  key={b.id}
                  data-product-id={productChoices ? b.id : undefined}
                  onClick={() => choose(b)}
                >
                  <span>
                    <strong>{b.name}</strong>
                    <small>
                      {productChoices ? b.source : [
                        b.kind==='单品' ? 'Store / KOL' : b.channel,
                        b.kind,
                        b.source,
                        b.kind === '单品' ? 'RRP ' + format(b.components[0].price) : 'RSP ' + format(b.rsp),
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </small>
                  </span>
                  {b.id === value && <Check size={14} />}
                </button>
              ))}
              {!filtered.length && <p>没有匹配的商品或套组</p>}
            </div>
            {onSettings && <button className="clear-choice" onClick={()=>{close();onSettings()}}>计划设置</button>}
            {value && (
              <button className="clear-choice" onClick={() => choose(null)}>
                清除本行选择
              </button>
            )}
          </div>,
          trigger.current?.closest('dialog') || document.body,
        )}
    </>
  )
}

export function StatStrip({ entries }) {
  return (
    <div className="stats">
      {entries.map(({ label, value, unit, Icon }) => (
        <div className="stat" key={label}>
          <div className="stat-label">
            {Icon && <Icon size={15} />} {label} <small>{unit}</small>
          </div>
          <div className="stat-number" data-long={String(value).length > 12 || undefined}>{value}</div>
        </div>
      ))}
    </div>
  )
}
