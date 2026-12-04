import React from 'react'

export function WorkspaceTopbar({ description, navigation, children }) {
  return (
    <header className="topbar">
      <div className="top-inner">
        <div className="brand">
          <div className="brand-mark" aria-hidden="true">
            <i />
            <i />
            <i />
          </div>
          FCST
        </div>
        <span className="brand-divider"></span>
        {description}
        {navigation}
        <div className="top-right">{children}</div>
      </div>
    </header>
  )
}
