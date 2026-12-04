import React, { useEffect, useRef, useState } from 'react'
import { parseBackup, serializeBackup } from './storage'
import { Archive } from 'lucide-react'
import { Dialog } from './controls'

function StorageDiagnostics({ storageKey, sourceKey, receipt }) {
  const [quota, setQuota] = useState(undefined)
  const [copyStatus, setCopyStatus] = useState('')
  const [manualCopy, setManualCopy] = useState('')
  useEffect(() => {
    let open = true
    async function readQuota() {
      let bytes = null
      try {
        const estimate = await navigator.storage?.estimate?.()
        if (Number.isFinite(estimate?.quota) && estimate.quota >= 0) bytes = estimate.quota
      } catch { /* The browser may withhold its origin-wide estimate. */ }
      if (open) setQuota(bytes)
    }
    readQuota()
    return () => { open = false }
  }, [])
  const quotaText = quota === undefined ? '读取中' : quota ?? '不可用'
  const result = error => !receipt ? '尚无记录'
    : error ? <>失败 <small>{error}</small></> : '成功'
  const code = error => !receipt ? 'unknown' : error ? 'fail ' + error : 'ok'

  async function copy() {
    const summary = [
      'origin=' + location.origin,
      'key=' + storageKey,
      'selectionKey=' + sourceKey,
      'mainWrite=' + code(receipt?.mainError),
      'selectionWrite=' + code(receipt?.selectionError),
      'bytes=' + (receipt?.bytes ?? '不可用'),
      'quota=' + (quota ?? '不可用'),
      'lastMainSuccess=' + (receipt?.lastSuccess ?? '无记录'),
    ].join('\n')
    try {
      await navigator.clipboard.writeText(summary)
      setManualCopy('')
      setCopyStatus('摘要已复制')
    } catch (err) {
      setManualCopy(summary)
      setCopyStatus(navigator.clipboard ? '复制失败 · ' + (err?.name || 'Error') : '剪贴板不可用')
    }
  }

  return (
    <section aria-label="本机保存状态">
      <dl className="save-details">
        <dt>origin</dt><dd>{location.origin}</dd>
        <dt>主数据键</dt><dd>{storageKey}</dd>
        <dt>来源选择键</dt><dd>{sourceKey}</dd>
        <dt>主数据写入</dt><dd>{result(receipt?.mainError)}</dd>
        <dt>来源选择写入</dt><dd>{result(receipt?.selectionError)}</dd>
        <dt title="本次尝试写入的主键值，不含键名">主数据体积（UTF-16）</dt><dd>{receipt?.bytes == null ? '不可用' : receipt.bytes + ' 字节'}</dd>
        <dt title="浏览器返回的整个 origin 配额估计值">浏览器配额（当前 origin）</dt><dd>{typeof quota === 'number' ? quota + ' 字节' : quotaText}</dd>
        <dt>最近成功写入时间</dt>
        <dd>{receipt?.lastSuccess
          ? <time dateTime={receipt.lastSuccess}>{receipt.lastSuccess}</time>
          : '本页尚无成功记录'}</dd>
      </dl>
      <div className="actions">
        <button onClick={copy}>复制诊断摘要</button>
        <small role="status">{copyStatus}</small>
      </div>
      {manualCopy && (
        <textarea aria-label="诊断摘要纯文本" readOnly rows={8} value={manualCopy}
          onFocus={event => event.target.select()} />
      )}
    </section>
  )
}

export function Backup({ profile, book, restore, storageKey, sourceKey, receipt }) {
  const fileRef = useRef(null)
  const [dialog, show] = useState(false),
    [pending, setPending] = useState(null),
    [error, fail] = useState('')
  function close() {
    show(false)
    setPending(null)
    fail('')
  }
  function download() {
    const url = URL.createObjectURL(
      new Blob([serializeBackup(profile, book)], { type: 'application/json' }),
    )
    const a = document.createElement('a')
    a.href = url
    a.download =
      'fcst-backup-' +
      profile +
      '-' +
      new Date().toISOString().replace(/:/g, '-') +
      '.json'
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  async function read(e) {
    const file = e.target.files[0]
    e.target.value = ''
    if (!file) return
    try {
      setPending(parseBackup(await file.text()))
      fail('')
    } catch (err) {
      setPending(null)
      fail('导入失败：' + err.message)
    }
  }
  return (
    <>
      <button className="backup-trigger" aria-label="本地备份" onClick={() => show(true)}><Archive size={15}/><span>本地备份</span></button>
      {dialog && (
        <Dialog title="本地备份" onClose={close}>
          <p>
            当前工作区为{profile === 'replication' ? '源表复算' : profile === 'local' ? '用户数据' : '脱敏示例'}
            。备份包含{book.kol ? ' Store BB、KOL BB、共享机制库' : ' Store BB、机制库'}、账号名称与顺序、运行快照和月表手改。
          </p>
          <StorageDiagnostics storageKey={storageKey} sourceKey={sourceKey} receipt={receipt} />
          <p>
            运行时间{' '}
            {book.runAt
              ? new Date(book.runAt).toLocaleString()
              : book.run
                ? '旧版未记录'
                : '尚未运行'}
          </p>
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
          <input
            ref={fileRef}
            aria-label="选择 JSON 备份"
            type="file"
            hidden
            accept=".json,application/json"
            onChange={read}
          />
          {pending ? (
            <>
              <p>
                将替换{pending.profile === 'replication' ? '源表复算' : pending.profile === 'local' ? '用户数据' : '示例数据'}
                工作区，恢复 {pending.book.rows.length} 行和{' '}
                {Object.keys(pending.book.edits).length} 处手改。
                {pending.book.kol
                  ? '同时恢复 KOL BB 的计划、运行结果与月表手改。'
                  : '备份仅含 Store BB。目标工作区如有 KOL BB 计划，恢复后会一并移除。'}
              </p>
              <div className="actions end">
                <button onClick={() => setPending(null)}>取消恢复</button>
                <button
                  onClick={() => {
                    try {
                      restore(pending)
                      close()
                    } catch (err) {
                      fail('恢复失败：' + err.message)
                    }
                  }}
                >
                  确认恢复
                </button>
              </div>
            </>
          ) : (
            <div className="actions end">
              <button onClick={download}>导出 JSON</button>
              <button onClick={() => fileRef.current.click()}>导入 JSON</button>
            </div>
          )}
        </Dialog>
      )}
    </>
  )
}
