import JSZip from 'jszip'
import schema from './delivery-sheets.json' with { type: 'json' }
import {
  layouts,
  sheetNames,
  sheetTotals,
  sheetValue,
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
  const totals = sheetTotals(spec, data)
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
      if (record) v = sheetValue(c, record)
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
export async function downloadSheets(model, now = new Date()) {
  const zip = new JSZip()
  const parts = sheetNames.map((name, i) => [
    'sheet' + i,
    'worksheet',
    'worksheets/sheet' + (i + 1) + '.xml',
  ])
  const stamp = now.toLocaleString('zh-CN', { hour12: false })
  for (const [i, name] of sheetNames.entries())
    zip.file(
      'xl/' + parts[i][2],
      worksheet(layouts[name], model.sheets[name], stamp),
    )
  zip.file(
    'xl/workbook.xml',
    '<workbook xmlns="' +
      ns +
      '" xmlns:r="' +
      rel +
      '"><bookViews><workbookView/></bookViews><sheets>' +
      sheetNames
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
