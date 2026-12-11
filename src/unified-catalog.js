const readNumber = value => value == null || String(value).trim() === '' || !Number.isFinite(Number(value)) ? null : Number(value)
const normalized = v => String(v ?? '').trim().toUpperCase()
export const includesTerm = (query, fields) => fields.some(v=>normalized(v).includes(normalized(query)))

export function mergedProducts(products, history=[]) {
  const rows=products.map(product=>({product,archive:null}))
  const byCode=new Map()
  for (const row of rows) for (const code of [row.product.omsCode,row.product.catalogOriginSku]) {
    if (code) byCode.set(normalized(code),row)
  }
  for (const product of history) {
    if (!product) continue
    const code=normalized(product.omsCode)
    const row=code && byCode.get(code)
    if (row) { row.archive ??= product; continue }
    const next={product:null,archive:product}
    rows.push(next)
    if (code) byCode.set(code,next)
  }
  return rows
}

export function initialOfferRevision(offer) {
  return {title:offer.title || '', channel:offer.channel || '', price:readNumber(offer.price),
    origin:{month:offer.month,period:offer.period,workbookId:offer.workbookId,sheetId:offer.sheetId,address:offer.address},
    components:(offer.components || []).map(c=>({...c,selected:false,qty:readNumber(c.qty),code:String(c.sku || '')}))}
}

export function prepareOffer(offer, revision, products) {
  const errors=[], lines=[]
  if (!revision.title.trim()) errors.push('填写机制名称')
  if (!['Store','Makeup','KOL','通用'].includes(revision.channel)) errors.push('选择适用渠道')
  if (!Number.isFinite(revision.price) || revision.price<=0) errors.push('填写有效的套组售价')
  const included=revision.components.filter(c=>c.selected)
  if (!included.length) errors.push('选择本方案包含的组件')
  const stages=new Set(included.map(c=>String(c.period || '').trim()).filter(v=>v && !['通用','共用','公共'].includes(v)))
  if (stages.size>1) errors.push('所选组件含不同活动，请核对共用件并只选择本次活动的赠品')
  for (const c of included) {
    const name=c.name || c.code || '组件'
    const code=normalized(c.code)
    const matches=products.filter(p=>code && normalized(p.omsCode)===code)
    const p=matches.length===1 ? matches[0] : null
    if (!p) errors.push(name+' · 请选择商品库内唯一 P 码')
    if (!p?.category?.split('/').includes(c.role)) errors.push(name+' · 核对商品用途')
    if (!(Number.isSafeInteger(c.qty) && c.qty>0)) errors.push(name+' · 填写每套整件数')
    if (String(c.share ?? '').trim() && !/^100(?:\.0+)?[%％]?$/.test(String(c.share).trim())) errors.push(name+' · 含分支占比，请选择一个确定的组合并核准该组件在此组合中的适用比例')
    lines.push({sku:p?.id || '',role:c.role,qty:c.qty,group:''})
  }
  return {errors:[...new Set(errors)],recipe:{id:'catalog-'+offer.id,catalogOfferId:offer.id,
    name:revision.title.trim(),offer:revision.title.trim(),channel:revision.channel,campaign:[...stages][0] || '',
    rsp:revision.price,coupon:null,variants:[],shares:{},lines}}
}
