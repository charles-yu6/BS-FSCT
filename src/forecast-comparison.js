// Read-only comparisons. Historical values are CNY; current page budgets are K CNY.
import { months } from './model.js'
import { workingYear } from './monthly-budget.js'
import { overviewPeriodCell } from './monthly-overview.js'
const finite=value=>typeof value==='number'&&Number.isFinite(value)
const normalized=value=>String(value??'').replace(/\s+/g,'').toLowerCase()
export const compareValue=(a,b)=>({difference:finite(a)&&finite(b)?b-a:null,rate:finite(a)&&finite(b)&&a!==0?(b-a)/a:null})
export const forecastVersionKey=f=>JSON.stringify([f.workbookId,f.versionLabel])
const names={TTL:'全店 TTL',KOL:'达播',Store:'护肤直播（主号＋商品卡）',Makeup:'彩妆直播'}
function identity(row){
 const label=normalized(row.label),scenario=row.scenario||(/base\+extra|base＆extra|ttl|total/.test(label.replace(/^ttl/,''))?'total':/extra/.test(label)?'extra':/base/.test(label)?'base':'unknown')
 const channel=row.channel||(/^(ttl|全店)/.test(label)?'TTL':/达播|kol/.test(label)?'KOL':/彩妆|makeup/.test(label)?'Makeup':/主号|护肤|store/.test(label)?'Store':null)
 return {channel,scenario,key:(channel||'label:'+label)+'/'+scenario}
}
export function forecastVersions(forecasts,books){
 const groups=new Map()
 for(const f of forecasts||[]){const id=forecastVersionKey(f);if(!groups.has(id)){const b=books.find(b=>b.id===f.workbookId);groups.set(id,{id,month:f.month,year:Number(f.month?.slice(0,4)),label:[f.month,f.versionLabel||'原表版本',b?.category,b?.title].filter(Boolean).join(' · '),forecasts:[]})}groups.get(id).forecasts.push(f)}
 return [...groups.values()].sort((a,b)=>(b.month||'').localeCompare(a.month||''))
}
export function currentForecastVersion(book,year=workingYear(book)){
 const baseYear=workingYear(book),budgets=Number(year)===baseYear?book.budgetByMonth:book.budgetByYear?.[year]
 const rows=[]
 for(const channel of ['TTL','KOL','Store','Makeup'])for(const scenario of ['base','extra','total']){
  const values=months.map(month=>{
   const kind=book.periodTypesByYear?.[year]?.[month]
   const cell=overviewPeriodCell(budgets?.[month],[],channel,scenario==='total'?'ttl':scenario,'tgt',false,{
     periodType:kind,actuals:book.actualByYear?.[year]?.[month],reported:book.reportedByYear?.[year]?.[month],
   })
   return finite(cell.value)?cell.value*1000:null
  })
  rows.push({channel,scenario,label:names[channel]+' '+({base:'Base',extra:'Extra',total:'TTL'}[scenario]),values})
 }
 return {id:'current/'+year,month:'当前工作版本',year:Number(year),label:'当前工作版本 · '+year,forecasts:[{id:'current',month:year+'-01',rows,periodKinds:months.map(m=>book.periodTypesByYear?.[year]?.[m]||'')}]}
}
export function compareForecasts(a,b,{year,month=0}={}){
 const gather=version=>{
  const groups=new Map()
  for(const f of version?.forecasts||[]){const targetYear=Number(f.year||f.month?.slice(0,4)||version.year);if(targetYear!==Number(year))continue
   for(const row of f.rows||[]){const scope=identity(row),r={...scope,label:row.label,value:finite(row.values?.[month])?row.values[month]:null,kind:String(f.periodKinds?.[month]||'').toUpperCase(),source:{workbookId:f.workbookId,sheetId:f.sheetId,address:row.address},row}
    if(!groups.has(scope.key))groups.set(scope.key,[]);groups.get(scope.key).push(r)
   }
  }
  return groups
 }
 const left=gather(a),right=gather(b),order=['TTL','KOL','Store','Makeup']
 return [...new Set([...left.keys(),...right.keys()])].map(key=>{
  const la=left.get(key)||[],rb=right.get(key)||[],av=la.length===1?la[0]:null,bv=rb.length===1?rb[0]:null,entry=av||bv||la[0]||rb[0]
  return {key,channel:entry.channel,scenario:entry.scenario,label:(names[entry.channel]||entry.label)+' · '+({base:'Base',extra:'Extra',total:'TTL'}[entry.scenario]||entry.scenario),a:av,b:bv,aValue:av?.value??null,bValue:bv?.value??null,...compareValue(av?.value,bv?.value),ambiguous:la.length>1||rb.length>1,labelChanged:!!av&&!!bv&&normalized(av.label)!==normalized(bv.label),status:la.length>1||rb.length>1?'重复行待核对':!la.length?'仅 B 有此行':!rb.length?'仅 A 有此行':null}
 }).sort((a,b)=>(order.indexOf(a.channel)-order.indexOf(b.channel))||(['base','extra','total'].indexOf(a.scenario)-['base','extra','total'].indexOf(b.scenario)))
}
export function offerVersions(offers,books){
 const groups=new Map()
 for(const o of offers||[]){if(!groups.has(o.workbookId)){const book=books.find(b=>b.id===o.workbookId);groups.set(o.workbookId,{id:o.workbookId,month:o.month,label:[o.month,book?.title||o.workbookId].join(' · '),offers:[]})}groups.get(o.workbookId).offers.push(o)}
 return [...groups.values()].sort((a,b)=>(b.month||'').localeCompare(a.month||''))
}
function productIdentity(component,products,side,index){
 const rawCode=String(component.sku??component.code??'').trim()
 const code=['0','同款'].includes(rawCode)?'':rawCode
 if(/^P\d+$/i.test(code))return {key:code.toUpperCase(),code:code.toUpperCase(),unified:true}
 const matches=new Set(products.filter(p=>String(p.gcode??'').trim()===code&&/^P\d+$/i.test(p.omsCode||'')).map(p=>p.omsCode.toUpperCase()))
 if(code&&matches.size===1)return {key:[...matches][0],code:[...matches][0],sourceCode:code,unified:true}
 return {key:code?'source:'+code:side+'/'+(component.address||index),code:code||'源编码缺失',unified:false}
}
export function compareOfferComponents(a,b,products=[]){
 const gather=(offer,side)=>{
  const map=new Map()
  for(const [index,c]of (offer?.components||[]).entries()){
   const id=productIdentity(c,products,side,index),role=({'正装':'FG','正装赠品':'FOC','小样/赠品':'FOC','促销品':'FOC','赠品':'FOC','包材':'POSM'}[c.role]||c.role||'用途待核'),period=String(c.period||'').trim(),share=String(c.share??'').trim(),key=[id.key,role,period,share].join('/')
   if(!map.has(key))map.set(key,{...id,key,name:c.name,role,period,share,qty:0,known:true,sources:[]})
   const row=map.get(key);if(!finite(c.qty))row.known=false;else row.qty+=c.qty;row.sources.push(c.address)
  }
  return map
 }
 const left=gather(a,'A'),right=gather(b,'B')
 return [...new Set([...left.keys(),...right.keys()])].map(key=>{const av=left.get(key),bv=right.get(key),entry=av||bv,qa=av?.known?av.qty:null,qb=bv?.known?bv.qty:null
  return {...entry,a:av,b:bv,aQty:qa,bQty:qb,...compareValue(qa,qb),status:!av?'仅 B 见此组件':!bv?'仅 A 见此组件':qa==null||qb==null?'件数待核':qa===qb?'相同':'件数变化'}
 })
}
