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
export function Dialog({ title, onClose, wide = false, children }) {
  const ref = useRef(null)
  const id = useId()
  useEffect(() => {
    const dialog = ref.current
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return (
    <dialog
      ref={ref}
      className={wide ? 'drawer' : 'confirm'}
      aria-labelledby={id}
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
    >
      <div className="dialog-title">
        <h2 id={id}>{title}</h2>
        <IconButton label="关闭" onClick={onClose}>
          <X size={18} />
        </IconButton>
      </div>
      {children}
    </dialog>
  )
}
export function Picker({ library, value, onChange, label }) {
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
    b.name.toLowerCase().includes(q.trim().toLowerCase()),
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
      place({
        left: Math.max(8, Math.min(r.left, window.innerWidth - width - 8)),
        width,
        ...(below < 270 && r.top > below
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
        className={'pick ' + (selected ? 'selected' : '')}
        ref={trigger}
        aria-label={label}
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
        <span>{selected?.name || '选择机制套装'}</span>
        <ChevronDown size={14} />
      </button>
      {open &&
        createPortal(
          <div ref={pop} className="picker-popup" style={pos}>
            <label className="search">
              <Search size={15} />
              <input
                aria-label="搜索可选套装"
                role="combobox"
                aria-controls={id}
                aria-expanded="true"
                aria-activedescendant={
                  filtered[active] ? id + active : undefined
                }
                ref={search}
                value={q}
                placeholder="搜索套装或单品名称"
                onKeyDown={keys}
                onChange={(e) => {
                  query(e.target.value)
                  highlight(0)
                }}
              />
            </label>
            <div
              role="listbox"
              id={id}
              aria-label="机制选项"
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
                  onClick={() => choose(b)}
                >
                  <span>
                    <strong>{b.name}</strong>
                    <small>
                      {[
                        b.channel,
                        b.kind,
                        b.source,
                        '参考 RSP ' + format(b.rsp),
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </small>
                  </span>
                  {b.id === value && <Check size={14} />}
                </button>
              ))}
              {!filtered.length && <p>没有匹配的套装</p>}
            </div>
            {value && (
              <button className="clear-choice" onClick={() => choose(null)}>
                清除本行选择
              </button>
            )}
          </div>,
          document.body,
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
            {Icon && <Icon size={15} />} {label}
          </div>
          <div className="stat-number">
            {value}
            <small>{unit}</small>
          </div>
        </div>
      ))}
    </div>
  )
}
