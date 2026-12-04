import React from 'react'

export function AccountTabs({ sections, active, select, label = '预测账号' }) {
  function navigate(event, index) {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    event.preventDefault()
    const step = event.key === 'ArrowLeft' ? -1 : 1
    const next = sections[(index + step + sections.length) % sections.length]
    select(next.id)
    document.getElementById('account-' + encodeURIComponent(next.id)).focus()
  }

  return (
    <div className="account-tabs" role="tablist" aria-label={label}>
      {sections.map((section, index) => (
        <button
          key={section.id}
          type="button"
          role="tab"
          id={'account-' + encodeURIComponent(section.id)}
          aria-controls="account-sheet"
          tabIndex={section.id===active ? 0 : -1}
          aria-label={section.name + ' ' + section.rows.length}
          aria-selected={section.id === active}
          onClick={() => select(section.id)}
          onKeyDown={(event) => navigate(event, index)}
        >
          <span>{section.name}</span><small>{section.rows.length}</small>
        </button>
      ))}
    </div>
  )
}
