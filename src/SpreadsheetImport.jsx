import React, { useRef, useState } from 'react'
import { Dialog } from './controls'
import { createImportTemplate, importSchemas, prepareSpreadsheetImport, readImportWorkbook } from './spreadsheet-import'
import { prepareNativeWorkbookImport } from './native-workbook-import'
import './spreadsheet-import.css'

export function SpreadsheetImport({ book, scope, save, year }) {
  const input = useRef(null)
  const [preview, setPreview] = useState(null)
  const [failure, fail] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, tell] = useState('')
  const schema = importSchemas[scope === 'budgets' ? 'targets' : scope]
  async function template() {
    fail('')
    try {
      const blob = await createImportTemplate(scope)
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = 'Forecast-' + schema.name + '-导入模板.xlsx'
      link.click()
      setTimeout(() => URL.revokeObjectURL(url), 30000)
    } catch (error) { fail(error.message) }
  }
  async function chooseFile(event) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setBusy(true)
    fail('')
    tell('')
    try {
      const tables = await readImportWorkbook(await file.arrayBuffer())
      const result = prepareNativeWorkbookImport(book, tables, { year, filename:file.name }) || prepareSpreadsheetImport(book, tables, { year })
      setPreview({ ...result, file: file.name, base: book, tables, nativeOptions:{} })
    } catch (error) { fail(error.message) }
    finally { setBusy(false) }
  }
  function changeNativeOption(key,value) {
    const nativeOptions={...preview.nativeOptions,[key]:value}
    const result=prepareNativeWorkbookImport(book,preview.tables,{year,filename:preview.file,...nativeOptions})
    setPreview({...preview,...result,nativeOptions})
  }
  function confirm() {
    if (preview.base !== book) {
      fail('数据在预览后已修改，请重新选择文件以核对最新数据。')
      setPreview(null)
      return
    }
    const next = { ...preview.next, importHistory: [...(preview.next.importHistory || []), {
      id: crypto.randomUUID(), at: new Date().toISOString(), filename: preview.file,
      added: preview.changes.filter(c => c.action === '新增').length,
      updated: preview.changes.filter(c => c.action === '更新').length,
      sheets: [...new Set(preview.changes.map(c => c.sheet))],
      ...(preview.sourceKinds&&{sourceKinds:preview.sourceKinds,pending:preview.pending?.length||0}),
    }] }
    if (save(next, false)) {
      tell('已导入 ' + preview.changes.length + ' 条数据'+(preview.pending?.length?'，另保留 '+preview.pending.length+' 个待核准机制':'')+'，可在当前工作台继续编辑。')
      setPreview(null)
    } else fail('导入未保存，请检查页面提示。')
  }
  return <div className="spreadsheet-import">
    <div className="spreadsheet-import-actions">
      <button type="button" disabled={busy} onClick={() => input.current.click()}>{busy ? '正在检查 Excel…' : '导入 Excel'}</button>
      <button type="button" onClick={template}>下载模板</button>
      <input hidden ref={input} type="file" accept=".xlsx,.xlsm" aria-label={schema.name + ' Excel 文件'} onChange={chooseFile} />
    </div>
    {failure && <p role="alert">{failure}</p>}
    {notice && <p role="status">{notice}</p>}
    {preview && <Dialog title="确认导入" wide onClose={() => setPreview(null)}>
      <div className="import-preview">
        <p>{preview.file}</p>
        {preview.nativeSources?.find(s=>s.kind==='v6-targets'&&s.versions?.length) && <div className="native-source-options"><label>原始目标版本 <select aria-label="原始目标版本" value={preview.nativeOptions.targetVersion||''} onChange={e=>changeNativeOption('targetVersion',e.target.value)}><option value="">请明确选择版本</option>{preview.nativeSources.find(s=>s.kind==='v6-targets').versions.map(v=><option key={v.id} value={v.id}>{v.name}</option>)}</select></label>
          {preview.nativeOptions.targetVersion && preview.nativeOptions.targetVersion!=='y27-fcst-oct'&&<label>原件未标预算场景 <select aria-label="原件目标场景" value={preview.nativeOptions.targetScenario||''} onChange={e=>changeNativeOption('targetScenario',e.target.value)}><option value="">请明确场景</option><option value="base">按Base导入</option><option value="extra">按Extra导入</option></select></label>}
        </div>}
        {preview.warnings?.length>0&&<div><strong>源表口径与待核准项</strong><ul>{preview.warnings.map((warning,i)=><li key={i}>{warning}</li>)}</ul></div>}
        {preview.pending?.length>0&&<details><summary>{preview.pending.length} 个待核准机制（不会作为可用机制）</summary>{preview.pending.map(p=><p key={p.id}>{p.name} · {p.reason}</p>)}</details>}
        <p>新增 {preview.changes.filter(c => c.action === '新增').length} 条，更新 {preview.changes.filter(c => c.action === '更新').length} 条。</p>
        {preview.errors.length > 0 && <div role="alert"><strong>请先修正文件中的问题</strong>
          <ul>{preview.errors.slice(0, 50).map((error, i) => <li key={i}>{error}</li>)}</ul>
          {preview.errors.length > 50 && <p>共 {preview.errors.length} 处问题，先显示前 50 处。</p>}</div>}
        {preview.changes.length > 0 && <div className="import-preview-table"><table><thead><tr>
          <th>数据类型</th><th>编码 / ID</th><th>操作</th><th>内容</th>
        </tr></thead><tbody>{preview.changes.slice(0, 100).map((change, i) => <tr key={i}>
          <td>{change.sheet}</td><td>{change.key}</td><td>{change.action}</td><td>{change.summary}</td>
        </tr>)}</tbody></table>{preview.changes.length > 100 && <p>共 {preview.changes.length} 条，先显示前 100 条。</p>}</div>}
        <p>标准模板按相同编码或 ID 更新。原始目标仅更新所选版本/场景；原始Offer保留已有商品和机制编辑，歧义项进入待核准记录。活动和达人场次保存为草稿。</p>
        <div className="import-preview-buttons"><button type="button" onClick={() => setPreview(null)}>取消</button>
          <button type="button" className="primary" disabled={preview.errors.length > 0 || (!preview.changes.length&&!preview.pending?.length)} onClick={confirm}>确认导入</button></div>
      </div>
    </Dialog>}
  </div>
}
