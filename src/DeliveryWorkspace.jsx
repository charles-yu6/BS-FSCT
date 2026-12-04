import React, { useMemo, useState } from 'react'
import { Download } from 'lucide-react'
import { Delivery } from './Delivery'
import { Dashboard } from './Dashboard'
import { deliveryModel, sheetNames } from './delivery-model'

export function DeliveryWorkspace({
  page,
  book,
  source,
  reference,
  sourceError,
  selected,
  target,
  onLocate,
}) {
  const [receipt, setReceipt] = useState(''),
    [busy, setBusy] = useState(false)
  const model = useMemo(
    () => deliveryModel(book.run, book.edits, reference, book.rows),
    [book.run, book.edits, reference, book.rows],
  )
  const loading = reference === undefined && !sourceError
  const dashboard = page === 'dashboard'
  async function download() {
    setBusy(true)
    setReceipt('')
    try {
      const { downloadSheets } = await import('./delivery-export')
      const file = await downloadSheets(model)
      setReceipt(
        file +
          ' · ' +
          sheetNames
            .map((n) => n + ' ' + model.sheets[n].rows.length + ' 行')
            .join(' / '),
      )
    } catch {
      setReceipt('导出失败，请重试。')
    } finally {
      setBusy(false)
    }
  }
  if (dashboard)
    return (
      <div className="delivery-workspace deck-workspace">
        <Dashboard
          model={model}
          book={book}
          source={source}
          selected={selected}
          loading={loading}
          sourceError={sourceError}
          onLocate={onLocate}
        />
      </div>
    )
  return (
    <div className="delivery-workspace">
      <div className="mast delivery-mast">
        <div>
          <h1>{page}</h1>
          <p>
            {source === 'kol' ? 'KOL BB' : 'Store BB'} ·{' '}
            {loading ? '正在读取源表' : model.sheets[page].rows.length + ' 行'}
            {!loading && model.sheets[page].addedCount > 0 &&
              `（其中 ${model.sheets[page].addedCount} 行为计划新增编码）`}{' '}
            · {selected} 个已选机制 ·{' '}
            {book.runAt
              ? '上次运行 ' +
                new Date(book.runAt).toLocaleString('zh-CN', { hour12: false })
              : '待运行'}
          </p>
        </div>
        <button
          className="primary"
          disabled={busy || reference === undefined || !!sourceError}
          onClick={download}
        >
          <Download size={16} />
          {busy ? '正在导出' : '导出 3 张表'}
        </button>
      </div>
      {sourceError && (
        <p className="notice" role="alert">
          {sourceError}
        </p>
      )}
      {(!book.run || book.dirty) && (
        <p className="delivery-state">
          {book.dirty ? '当前显示上次运行结果。' : '尚无运行结果。'}
          返回预测总表点击「运行」可更新。
        </p>
      )}
      {receipt && (
        <p className="download-receipt" role="status">
          {receipt}
        </p>
      )}
      {/* 旧版保留 title 原始值通道（replication / dynamic-delivery 断言依赖）。 */}
      {loading ? (
        <p className="delivery-state" role="status">
          正在读取交付源表…
        </p>
      ) : (
        <Delivery key={page} name={page} model={model} target={target} rawTitles />
      )}
    </div>
  )
}
