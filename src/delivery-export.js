import JSZip from 'jszip'
import { ceilUnits } from './unit-count.js'
import schema from './delivery-sheets.json' with { type: 'json' }
import {
  layouts,
  currentDeliveryRows,
  sheetNames,
  sheetDisplayTotals,
  sheetDisplayValue,
} from './delivery-model.js'

const ns = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const rel =
  'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const esc = (v) =>
  String(v)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
const attrs = (obj) =>
  Object.entries(obj)
    .filter(([, v]) => v != null)
    .map(([k, v]) => ' ' + k + '="' + esc(v) + '"')
    .join('')
const relationships = (nodes) =>
  '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
  nodes
    .map(
      ([id, type, target]) =>
        '<Relationship' +
        attrs({ Id: id, Type: rel + '/' + type, Target: target }) +
        '/>',
    )
    .join('') +
  '</Relationships>'
function worksheet(spec, data, stamp) {
  const records = new Map(data.rows.map((r) => [r.row, r]))
  const totals = sheetDisplayTotals(spec, data)
  const last = Math.max(
    Number(Object.keys(spec.rowStyles).at(-1)),
    data.rows.at(-1)?.row ?? 0,
  )
  let xml =
    '<worksheet xmlns="' +
    ns +
    '"><sheetPr><tabColor' +
    attrs(spec.tabColor) +
    '/></sheetPr><dimension ref="A1:' +
    spec.columns.at(-1).letter +
    last +
    '"/><sheetViews><sheetView' +
    attrs(spec.view) +
    '><pane' +
    attrs(spec.freeze) +
    '/></sheetView></sheetViews><sheetFormatPr' +
    attrs(spec.defaultSize) +
    '/>' +
    '<cols>' +
    spec.dimensions.map((dim) => '<col' + attrs(dim) + '/>').join('') +
    '</cols><sheetData>'
  for (let r = 1; r <= last; r++) {
    const record = records.get(r)
    const geometry = spec.rowStyles[record?.appended ? spec.first : r]
    if (!geometry && !record) continue
    const [pattern, ht, hidden, s] = geometry || spec.rowStyles[spec.first]
    const styles = spec.patterns[pattern]
    let step = 0
    xml +=
      '<row' +
      attrs({
        r,
        ht,
        customHeight: ht ? 1 : null,
        hidden,
        s,
        customFormat: s != null ? 1 : null,
      }) +
      '>'
    for (const c of spec.columns) {
      if (c.i >= styles[step][0]) step++
      const style = styles[step][1]
      let v = null
      if (r === 1) v = c.note
      if (r === spec.header) v = c.label
      else if (r === 2 && spec.header === 3) v = c.band
      if (r === spec.totalRow) v = totals[c.i] ?? v
      if (
        r === spec.totalRow &&
        spec.totalRow !== 1 &&
        c.i === spec.keyCount - 1
      )
        v = 'TOTAL'
      if (record) v = sheetDisplayValue(c, record)
      if (r === 1 && c.i === 0)
        v = [c.note, '数值快照 · 由 FCST 看板导出 · ' + stamp]
          .filter(Boolean)
          .join(' · ')
      if (v == null && style == null) continue
      xml +=
        '<c' +
        attrs({
          r: c.letter + r,
          s: style,
          t: typeof v === 'string' ? 'inlineStr' : null,
        })
      if (v == null) xml += '/>'
      else if (typeof v === 'string')
        xml += '><is><t xml:space="preserve">' + esc(v) + '</t></is></c>'
      else xml += '><v>' + v + '</v></c>'
    }
    xml += '</row>'
  }
  const lastProduct = data.rows.at(-1)?.row ?? 0
  const afterData = spec.afterData.replace(
    /(<autoFilter ref="[A-Z]+\d+:[A-Z]+)(\d+)"/,
    (_, range, end) => range + Math.max(Number(end), lastProduct) + '"',
  )
  return xml + '</sheetData>' + afterData + '</worksheet>'
}
const currentSheetNames = ['TTL', 'FG', 'FOC', 'POSM']
const channelLabels = { TTL:'全渠道合计', KOL:'达播', Store:'护肤直播（主号＋商品卡）', Makeup:'彩妆直播' }
const excelColumn = index => {
  let result=''
  for (let value=index+1; value>0; value=Math.floor((value-1)/26)) result=String.fromCharCode(65+(value-1)%26)+result
  return result
}
function currentWorksheet(model, name, stamp) {
  const headers=['商品 / P码','产品代码','商品名称','用途','渠道','指标',...Array.from({length:12},(_,i)=>(i+1)+'月'),'全年合计']
  const partial=(model.stockPendingBlocks||[]).length
  const rows=[['FCST 三渠道'+(partial?'已知 SKU 需求':'月度需求')+' · '+name+' · '+stamp],
    ['件数向上取整；金额单位元。全渠道合计为三渠道之和，不与渠道行重复相加。'+(partial?'另有 '+partial+' 条主推计划的机制待核，本表仅含已匹配 SKU，不代表完整备货；销售金额与套数见待核主推清单。':'空白表示未发布需求。')], headers,
    ...currentDeliveryRows(model,name).map(row=>[row.sku,row.productCode,row.name,row.roles,channelLabels[row.channel],
      row.metric==='qty'?'需求件数':'销售金额（元）',...row.values,row.annual])]
  const cell=(value,column,row) => value==null ? '' : typeof value==='number' ?
    '<c r="'+excelColumn(column)+row+'"><v>'+value+'</v></c>' :
    '<c r="'+excelColumn(column)+row+'" t="inlineStr"><is><t xml:space="preserve">'+esc(value)+'</t></is></c>'
  return '<worksheet xmlns="'+ns+'"><sheetViews><sheetView workbookViewId="0"><pane xSplit="6" ySplit="3" topLeftCell="G4" activePane="bottomRight" state="frozen"/></sheetView></sheetViews><cols><col min="1" max="2" width="20" customWidth="1"/><col min="3" max="3" width="40" customWidth="1"/><col min="4" max="6" width="24" customWidth="1"/><col min="7" max="19" width="14" customWidth="1"/></cols><sheetData>'+
    rows.map((values,index)=>'<row r="'+(index+1)+'">'+values.map((v,c)=>cell(v,c,index+1)).join('')+'</row>').join('')+
    '</sheetData><autoFilter ref="A3:S'+rows.length+'"/></worksheet>'
}

function pendingWorksheet(model, stamp) {
  const rows=[['机制待核主推清单 · '+stamp],['销售已知，SKU 需求未知；这些行没有被当作零需求，不包含在四张已知 SKU 表内。'],
    ['月份 / 期间','主推品','渠道','场景','已知销售金额（元）','已知销售套数','SKU需求','待核原因','来源表','来源位置'],
    ...(model.stockPendingBlocks||[]).map(block=>{
      const source=block.sourceImport||block.source||block.sourceProvenance||block.provenance||{}
      return [block.period||block.month||'',block.name||block.sourceName||'',channelLabels[block.channel]||block.channel,
        block.scenario==='extra'?'Extra':'Base',block.nso,ceilUnits(block.salesSets??block.n),'待核',
        (block.stockPendingReasons||[]).join('；')||'尚未唯一匹配机制',source.sheet||'',source.cell||source.address||(source.row?'第'+source.row+'行':'')]
    })]
  const cell=(value,column,row)=>value==null?'':typeof value==='number'?'<c r="'+excelColumn(column)+row+'"><v>'+value+'</v></c>':
    '<c r="'+excelColumn(column)+row+'" t="inlineStr"><is><t xml:space="preserve">'+esc(value)+'</t></is></c>'
  return '<worksheet xmlns="'+ns+'"><sheetViews><sheetView workbookViewId="0"><pane ySplit="3" topLeftCell="A4" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols><col min="1" max="1" width="22" customWidth="1"/><col min="2" max="2" width="42" customWidth="1"/><col min="3" max="7" width="22" customWidth="1"/><col min="8" max="8" width="65" customWidth="1"/><col min="9" max="10" width="26" customWidth="1"/></cols><sheetData>'+
    rows.map((values,index)=>'<row r="'+(index+1)+'">'+values.map((v,c)=>cell(v,c,index+1)).join('')+'</row>').join('')+
    '</sheetData><autoFilter ref="A3:J'+rows.length+'"/></worksheet>'
}

export async function deliveryArchive(model, now = new Date(), { legacy = false } = {}) {
  const names = legacy ? sheetNames : [...currentSheetNames,...((model.stockPendingBlocks||[]).length?['待核主推清单']:[])]
  const zip = new JSZip()
  const parts = names.map((name, i) => [
    'sheet' + i,
    'worksheet',
    'worksheets/sheet' + (i + 1) + '.xml',
  ])
  const stamp = now.toLocaleString('zh-CN', { hour12: false })
  for (const [i, name] of names.entries())
    zip.file(
      'xl/' + parts[i][2],
      legacy ? worksheet(layouts[name], model.sheets[name], stamp) : name === '待核主推清单' ? pendingWorksheet(model,stamp) : currentWorksheet(model, name, stamp),
    )
  zip.file(
    'xl/workbook.xml',
    '<workbook xmlns="' +
      ns +
      '" xmlns:r="' +
      rel +
      '"><bookViews><workbookView/></bookViews><sheets>' +
      names
        .map(
          (name, i) =>
            '<sheet name="' +
            name +
            '" sheetId="' +
            (i + 1) +
            '" r:id="sheet' +
            i +
            '"/>',
        )
        .join('') +
      '</sheets></workbook>',
  )
  zip.file(
    '_rels/.rels',
    relationships([['book', 'officeDocument', 'xl/workbook.xml']]),
  )
  zip.file(
    'xl/_rels/workbook.xml.rels',
    relationships([
      ...parts,
      ['styles', 'styles', 'styles.xml'],
      ['theme', 'theme', 'theme/theme1.xml'],
    ]),
  )
  zip.file('xl/styles.xml', schema.styles)
  zip.file('xl/theme/theme1.xml', schema.theme)
  const types = [
    ['workbook.xml', 'spreadsheetml.sheet.main'],
    ['styles.xml', 'spreadsheetml.styles'],
    ['theme/theme1.xml', 'theme'],
    ...parts.map((p) => [p[2], 'spreadsheetml.worksheet']),
  ]
  zip.file(
    '[Content_Types].xml',
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      types
        .map(
          ([p, t]) =>
            '<Override PartName="/xl/' +
            p +
            '" ContentType="application/vnd.openxmlformats-officedocument.' +
            t +
            '+xml"/>',
        )
        .join('') +
      '</Types>',
  )
  return zip
}

export async function downloadSheets(model, now = new Date()) {
  const zip=await deliveryArchive(model,now)
  const blob = await zip.generateAsync({
    type: 'blob',
    compression: 'DEFLATE',
    mimeType:
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  })
  const pad = (n) => String(n).padStart(2, '0')
  const filename =
    'Y27 Rolling FCST-' +
    now.getFullYear() +
    pad(now.getMonth() + 1) +
    pad(now.getDate()) +
    '-' +
    pad(now.getHours()) +
    pad(now.getMinutes()) +
    '.xlsx'
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 60000)
  return filename
}
