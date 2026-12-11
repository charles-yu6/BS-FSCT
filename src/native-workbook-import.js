// Adapters for operational workbooks. No business data belongs in this module.
import { months } from './model.js'
import { catalogChange, readBackup, recipeIssues } from './workbench-1125.js'
import { workingYear } from './monthly-budget.js'
const text=v=>v==null?'':String(v).trim()
const number=v=>typeof v==='number'&&Number.isFinite(v)?v:null
const productCode=v=>!['','0','同款'].includes(text(v))?text(v):''
const pcode=v=>/^P\d+$/i.test(text(v))?text(v).toUpperCase():null
const columnIndex=s=>[...s].reduce((n,c)=>n*26+c.charCodeAt(0)-64,0)
const rowValue=(sheet,row,col)=>{
 const direct=sheet.rows.find(r=>r.number===row)?.values[col-1]
 if(text(direct)!=='')return direct
 for(const range of sheet.merges||[]){const m=/^([A-Z]+)(\d+):([A-Z]+)(\d+)$/.exec(range);if(m&&row>=Number(m[2])&&row<=Number(m[4])&&col>=columnIndex(m[1])&&col<=columnIndex(m[3]))return sheet.rows.find(r=>r.number===Number(m[2]))?.values[columnIndex(m[1])-1]}
 return direct
}
const code=(prefix,value)=>prefix+'-'+text(value).replace(/[^\p{L}\p{N}._-]+/gu,'-')
const sourceOf=(file,sheet,row,cell)=>({filename:file,sheet,row,...(cell&&{cell})})
export function detectNativeWorkbook(tables) {
  return tables.flatMap(s=>text(s.name)==='FCST大数'?['v6-targets']:/^自播offer\s*11月平销-12月$/i.test(text(s.name))?['v3-offers']:[])
}
export const nativeTargetVersions=[
  {id:'y26-le3',name:'Y26 LE3（未标 Base/Extra）',year:2026,headerRow:33,labelColumn:3,firstMonthColumn:4,rows:[{row:34,channel:'Store'},{row:35,channel:'Makeup'},{row:36,channel:'KOL'}]},
  {id:'y27-r2',name:'Y27 R2（未标 Base/Extra）',year:2027,headerRow:33,labelColumn:19,firstMonthColumn:20,rows:[{row:34,channel:'Store'},{row:35,channel:'Makeup'},{row:36,channel:'KOL'}]},
  {id:'y27-fcst-oct',name:'Y27 FCST Oct（仅 Base）',year:2027,headerRow:38,labelColumn:19,firstMonthColumn:20,scenario:'base',rows:[{row:39,channel:'KOL'},{row:42,channel:'Store'},{row:43,channel:'Makeup'},{row:44,channel:'TTL'}]},
]
export function parseV6Targets(tables,{filename='Excel',targetVersion,targetScenario}={}) {
  const current=tables.find(s=>text(s.name)==='FCST大数'&&/^Y26\s*FCST\s*Oct$/i.test(text(rowValue(s,84,3))))
  if(current&&!targetVersion)return parseV6CurrentTargets(current,{filename})
  const sheet=tables.find(s=>text(s.name)==='FCST大数')
  if(!sheet) return null
  const versions=nativeTargetVersions.filter(v=>{const label=text(rowValue(sheet,v.headerRow,v.labelColumn));return v.id==='y26-le3'?/^LE3$/i.test(label):v.id==='y27-r2'?/^Y27\s*R2$/i.test(label):/^Y27\s*FCST\s*Oct$/i.test(label)})
  const errors=[],warnings=['原表金额按元口径读取，换算为页面千元；缺少的 Extra 不自动补零。'],targets=[],previewTargets=[]
  const selected=versions.find(v=>v.id===targetVersion)
  if(!selected)return {kind:'v6-targets',targets,previewTargets,versions,errors:['请先选择FCST大数32–51行中要导入的目标版本；其他版本不会自动混入'],warnings}
  const {year}=selected,scenario=selected.scenario||targetScenario
  if(!months.every((m,i)=>text(rowValue(sheet,selected.headerRow,selected.firstMonthColumn+i)).toLowerCase()===m.toLowerCase()))errors.push(selected.name+' 的月份列不是完整 Jan–Dec')
  if(!['base','extra'].includes(scenario))errors.push(selected.name+'未标Base/Extra，请明确导入场景后再应用，不自动假定')
  for(const {row,channel} of selected.rows)for(let i=0;i<12;i++){
    const value=number(rowValue(sheet,row,selected.firstMonthColumn+i))
    if(value==null||value<0){errors.push(sheet.name+' 第'+row+'行 '+months[i]+'目标缺少有效数值');continue}
    const entry={year,month:months[i],channel,scenario,amount:value/1000,source:sourceOf(filename,sheet.name,row),sourceValue:value,sourceUnit:'CNY',version:selected.name}
    previewTargets.push(entry);if(scenario)targets.push(entry)
  }
  for(const month of months){const rows=targets.filter(r=>r.month===month),ttl=rows.find(r=>r.channel==='TTL')?.amount,sum=rows.filter(r=>r.channel!=='TTL').reduce((t,r)=>t+r.amount,0);if(ttl!=null&&Math.abs(ttl-sum)>1e-6*Math.max(1,ttl))errors.push(month+' TTL不等于三渠道Base合计')}
  return {kind:'v6-targets',year,version:selected.name,selectedVersion:selected.id,targets,previewTargets,versions,errors,warnings}
}

export function parseV6CurrentTargets(sheet,{filename='Excel'}={}) {
 const targets=[],reported=[],errors=[],warnings=['当前版读取FCST大数84–102行左侧Y26：ACT为已发生实际，EST为剩余月份预估；金额元换算千元。右侧Y27不当成Y26最初预算。'],periodTypes={}
 if(!months.every((m,i)=>text(rowValue(sheet,84,4+i)).toLowerCase()===m.toLowerCase()))errors.push('Y26当前版月份必须为Jan–Dec')
 const rows=[['base','KOL',85],['base','Store',88],['base','Makeup',89],['base','TTL',90],['extra','KOL',91],['extra','Store',94],['extra','Makeup',95],['extra','TTL',96],['total','KOL',97],['total','Store',100],['total','Makeup',101],['total','TTL',102]]
 for(let i=0;i<12;i++){
   const month=months[i],label=text(rowValue(sheet,83,4+i)).toLowerCase(),periodType=label==='act'?'act':label==='est'?'est':null
   if(!periodType){errors.push(month+'未识别ACT/EST，不能猜期间类型');continue}periodTypes[month]=periodType
   for(const [scenario,channel,row] of rows){
     const value=number(rowValue(sheet,row,4+i))
     if(value!=null&&value<0&&periodType!=='act'){errors.push(month+' '+channel+' '+scenario+' EST不能为负');continue}
     const entry={year:2026,month,channel,scenario,periodType,amount:value==null?null:value/1000,source:sourceOf(filename,sheet.name,row),sourceValue:value,sourceUnit:'CNY',version:'Y26 FCST Oct 当前更新版'}
     reported.push(entry);if(scenario!=='total')targets.push(entry)
   }
 }
 const annualReferences=rows.map(([scenario,channel,row])=>({year:2026,channel,scenario,amount:number(rowValue(sheet,row,17))==null?null:rowValue(sheet,row,17)/1000,source:sourceOf(filename,sheet.name,row),label:text(rowValue(sheet,84,17))||'年度参考'})).filter(r=>r.amount!=null)
 return {kind:'v6-targets',year:2026,version:'Y26 FCST Oct 当前更新版（84–102行）',selectedVersion:'y26-current-oct',targets,reported,periodTypes,annualReferences,errors,warnings}
}

export function parseV3Offers(tables,{filename='Excel'}={}) {
  const sheet=tables.find(s=>/^自播offer\s*11月平销-12月$/i.test(text(s.name)))
  if(!sheet)return null
  const mapping=tables.find(s=>/^mapping$/i.test(text(s.name)))
  const products=[],mechanisms=[],warnings=[],errors=[]
  if(!mapping)return {kind:'v3-offers',products,mechanisms,errors:['Offer原表缺少mapping，不能猜P码和产品代码'],warnings}
  const byP=new Map(),byCode=new Map()
  for(const r of mapping.rows.filter(r=>r.number>2)){
    const omsCode=pcode(r.values[0]);if(!omsCode)continue
    const product={omsCode,productCode:text(r.values[1]||r.values[2]),name:text(r.values[10]),sourceCategory:text(r.values[12]),sourceGiftType:text(r.values[13]),unitValue:number(r.values[18]),source:sourceOf(filename,mapping.name,r.number)}
    products.push(product)
    if(!byP.has(omsCode))byP.set(omsCode,[]);byP.get(omsCode).push(product)
    if(product.productCode&&!['0','同款'].includes(product.productCode)){if(!byCode.has(product.productCode))byCode.set(product.productCode,[]);byCode.get(product.productCode).push(product)}
  }
  let active=null
  for(const r of sheet.rows.filter(r=>r.number>4)) {
    const v=Array.from({length:20},(_,i)=>rowValue(sheet,r.number,i+1)),type=text(v[5]),name=text(v[8]),rawP=text(v[7])
    const channel=/^护肤$/.test(text(v[0]))?'Store':/^彩妆$/.test(text(v[0]))?'Makeup':null,periodLabel=text(v[4])
    if(type==='正装') {
      active={id:'v3-selfoffer-r'+r.number,title:text(v[3])||name,channel,periodLabel,source:sourceOf(filename,sheet.name,r.number),components:[],pending:[],rsp:number(v[12]),mainValue:number(v[12]),coupon:{amount:0},sourceJoinKeys:{productLabel:text(v[3]),channelLabel:text(v[0]),periodLabel,primaryOmsCode:pcode(rawP),primaryProductCode:text(v[6])}}
      mechanisms.push(active)
      if(/下线/.test(text(v[1]))||/抖音不上/.test(text(v[2]))||text(v[1])==='无')active.pending.push({message:'源表标记下线/无/抖音不上，不自动启用',source:active.source})
      if(!/11月平销|12月|12\/8/.test(periodLabel))active.pending.push({message:'活动标签尚不能直接归月，需BB排期对应',source:active.source})
    }
    if(!active||!type||type==='类型')continue
    if(type==='会员券'){const value=number(v[12]);if(value==null)active.pending.push({message:'优惠券金额缺少缓存，未按0处理',source:sourceOf(filename,sheet.name,r.number)});else active.coupon.amount+=value;continue}
    const role=type==='正装'?'FG':['正装赠品','促销品'].includes(type)?'FOC':['GWP','耗材'].includes(type)?'POSM1':null
    if(!role){active.pending.push({message:'未识别组件类型：'+type,source:sourceOf(filename,sheet.name,r.number)});continue}
    let omsCode=pcode(rawP),hits=omsCode?byP.get(omsCode)||[]:[]
    const sourceCode=text(v[6])
    if(!omsCode&&sourceCode&&!['0','同款'].includes(sourceCode)){
      const coded=byCode.get(sourceCode)||[],codes=[...new Set(coded.map(p=>p.omsCode))]
      if(codes.length===1){omsCode=codes[0];hits=byP.get(omsCode)||[]}
    }
    if(hits.length>1){const exact=hits.filter(p=>p.productCode===sourceCode);if(exact.length)hits=exact}
    const conflict=new Set(hits.map(p=>JSON.stringify([p.sourceCategory,p.unitValue]))).size>1
    const mapped=hits[0],qty=number(v[9])
    if(!productCode(v[6])&&!productCode(mapped?.productCode))active.pending.push({message:'组件缺少真实产品代码（0/同款不是有效代码）',source:sourceOf(filename,sheet.name,r.number)})
    if(!omsCode||!mapped||conflict||!(qty>=0)||!Number.isSafeInteger(qty)) active.pending.push({message:'组件P码/映射/整件数量待核准',source:sourceOf(filename,sheet.name,r.number)})
    active.components.push({omsCode,productCode:sourceCode||mapped?.productCode||'',name:name||mapped?.name||'',qty,role,unitValue:number(v[11])??mapped?.unitValue??null,sourceType:type,source:sourceOf(filename,sheet.name,r.number)})
  }
  for(const m of mechanisms){m.periods=/12\/8/.test(m.periodLabel)?[{month:'Dec',start:'2026-12-08',end:'2026-12-13'}]:['Nov','Dec'].filter((month)=>m.periodLabel.includes(month==='Nov'?'11月':'12月')).map(month=>({month,start:null,end:null}));if(!m.channel)m.pending.push({message:'缺少护肤/彩妆渠道',source:m.source});if(!(m.rsp>0))m.pending.push({message:'正装原价值/售价待核准，不能用到手价替代',source:m.source});m.ready=!m.pending.length&&m.components.some(c=>c.role==='FG')}
  if(!mechanisms.length)errors.push('没有识别到Offer主正装机制块')
  return {kind:'v3-offers',products,mechanisms,warnings,errors}
}


const exactLabel=value=>text(value).replace(/\s+/gu,'')
export function normalizeBbCampaignMixes(book,source,{year=workingYear(book),filename='BB辅助表'}={}) {
 return (source.periods||source.activities||[]).map(group=>{
   const input=group.leaves||group.allocations||[],startMonth=group.startMonth,endMonth=group.endMonth
   const allocations=input.filter(a=>!a.subtotal&&a.mobFraction!=null&&a.mobFraction!==0).map((a,index)=>{
      const sourceName=a.sourceName||a.productName||a.sourceNameB||'',sourceKey=a.sourceKey||a.auxiliaryNameAV||a.auxiliaryName||sourceName
      const groupYear=group.year||year,from=groupYear+'-'+String(startMonth).padStart(2,'0')+'-'+String(group.startDay).padStart(2,'0'),to=groupYear+'-'+String(endMonth).padStart(2,'0')+'-'+String(group.endDay).padStart(2,'0')
      const candidates=book.recipes.filter(r=>{
        if(r.channel!==group.channel||exactLabel(r.sourceJoinKeys?.productLabel||r.name)!==exactLabel(sourceKey))return false
        if(r.sourcePeriods?.length)return r.sourcePeriods.some(p=>p.start&&p.end?p.start<=to&&p.end>=from:months.indexOf(p.month)+1>=startMonth&&months.indexOf(p.month)+1<=endMonth)
        return !startMonth||new RegExp(startMonth+'月').test(r.sourceJoinKeys?.periodLabel||r.campaign||'')
      })
      return {id:group.id+'-r'+(a.sourceRow||index),ref:candidates.length===1?candidates[0].id:'',kind:'bundle',mode:'mob',value:a.mobFraction*100,sourceName,sourceKey,sourceRsp:a.price??a.rsp??null,sourceGMV:a.sourceGMV??null,provenance:a.provenance,pending:candidates.length===1?null:candidates.length?'同辅助键存在多个机制，需核准日期/拼法':'辅助键未唯一匹配可用机制，保留原商品名称/MOB',candidateIds:candidates.map(r=>r.id)}
   })
   const confirmedYear=group.year||year,start=group.startDay&&startMonth?confirmedYear+'-'+String(startMonth).padStart(2,'0')+'-'+String(group.startDay).padStart(2,'0'):null,end=group.endDay&&endMonth?confirmedYear+'-'+String(endMonth).padStart(2,'0')+'-'+String(group.endDay).padStart(2,'0'):null
   return {...group,id:group.id||code('bb-period',group.sourceColumn+'-'+group.periodLabel),year:confirmedYear,sourceYearContext:group.year?'explicit':'Y26原件上下文',start,end,allocations,scenario:group.scenario||null,channelMonthShare:group.channelCampaignShareFraction??null,source:{filename,sheet:'BB辅助表',column:group.sourceColumn},pending:['请确认Base/Extra适用范围',...(group.channelCampaignShareFraction==null?['原活动GMV不足，渠道内活动占比待分配']:[]),...(allocations.some(a=>!a.ref)?['部分原件商品机制待映射']:[])]}
 })
}

// Normalized adapters share the same transaction boundary as standard templates.
export function applyNativeSourceBundle(book,bundle,{year=workingYear(book),filename='Excel',at=new Date().toISOString()}={}) {
  let next=structuredClone(book)
  const sources=(Array.isArray(bundle)?bundle:[bundle]).filter(Boolean).map(s=>({...s,kind:s.kind||(s.mechanisms?'v3-offers':s.targets||s.entries?'v6-targets':s.periods?'bb-mix':'unknown'),targets:s.targets||s.entries?.filter(r=>r.scenario!=='total'),reported:s.reported||s.entries,periodTypes:s.periodTypes||s.periodTypesByYear?.[s.year||2026],year:s.year||s.entries?.[0]?.year})),errors=sources.flatMap(s=>s?.errors||[]),warnings=sources.flatMap(s=>s?.warnings||[]),changes=[],pending=[]
  const sourceKinds=[]
  for(const source of sources.filter(Boolean)) {
    const sourceFilename=source.source?.file||source.source?.path||source.source?.fileName||filename
    const trace=ref=>({...ref,filename:ref?.filename||sourceFilename})
    source.targets=source.targets?.map(r=>({...r,source:trace(r.source)}))
    source.reported=source.reported?.map(r=>({...r,source:trace(r.source)}))
    source.products=source.products?.map(r=>({...r,source:trace(r.source)}))
    source.mappingProducts=source.mappingProducts?.map(r=>({...r,source:trace(r.source)}))
    source.mechanisms=source.mechanisms?.map(r=>({...r,source:trace(r.source),components:r.components?.map(c=>({...c,source:trace(c.source)}))}))
    sourceKinds.push(source.kind)
    if(source.reported){
      const byYear={...next.reportedByYear}
      for(const r of source.reported){const annual=byYear[r.year]||{};byYear[r.year]={...annual,[r.month]:{...annual[r.month],[r.channel]:{...annual[r.month]?.[r.channel],[r.scenario]:{amount:r.amount,periodType:r.periodType,source:r.source}}}}}
      next.reportedByYear=byYear
      for(const r of source.reported.filter(r=>r.periodType==='act'&&r.scenario==='total')){const annual=next.actualByYear?.[r.year]||{};next.actualByYear={...next.actualByYear,[r.year]:{...annual,[r.month]:{...annual[r.month],[r.channel]:{...annual[r.month]?.[r.channel],total:r.amount}}}}}
      next.periodTypesByYear={...next.periodTypesByYear,[source.year]:source.periodTypes||Object.fromEntries(source.reported.map(r=>[r.month,r.periodType]))}
      if(source.initialForecastReference)next.initialForecastReference=source.initialForecastReference
      if(source.futureYearReferences)next.futureYearReferences=source.futureYearReferences
      if(source.annualSourceTotals)next.annualSourceTotals=source.annualSourceTotals
      next.annualBudgetReferences=[...(next.annualBudgetReferences||[]).filter(r=>r.year!==source.year),...(source.annualReferences||[])]
    }
    if(source.kind==='bb-mix'){
      const mixes=normalizeBbCampaignMixes(next,source,{year,filename})
      next.nativeCampaignMixes=[...(next.nativeCampaignMixes||[]).filter(m=>!mixes.some(n=>n.id===m.id)),...mixes]
      for(const mix of mixes)changes.push({sheet:'BB辅助表',key:mix.id,action:book.nativeCampaignMixes?.some(m=>m.id===mix.id)?'更新':'新增',summary:mix.sourceChannel+' · '+mix.periodLabel+' · '+mix.allocations.length+'个原件商品MOB；场景未确认前不计入预测',source:mix.source})
      warnings.push('BB活动按Y26原件归属保留；活动GMV仅辅助归一占比，不覆盖月度TGT。Base/Extra适用范围未确认前保留为待承接组合，不自动发布。')
    }
    for(const row of source.targets||[]) {
      if(!['Store','Makeup','KOL','TTL'].includes(row.channel)||!['base','extra'].includes(row.scenario)||!months.includes(row.month)||(row.amount!=null&&!Number.isFinite(row.amount))||(row.periodType!=='act'&&row.amount!=null&&row.amount<0)){errors.push('原始目标记录无效');continue}
      if(row.periodType==='act'){
        const annual=next.actualByYear?.[row.year]||{}
        next.actualByYear={...next.actualByYear,[row.year]:{...annual,[row.month]:{...annual[row.month],[row.channel]:{...annual[row.month]?.[row.channel],[row.scenario]:row.amount}}}}
        changes.push({sheet:row.source?.sheet||'原始实际',key:row.year+'/'+row.month+'/'+row.channel+'/'+row.scenario+'/act',action:book.actualByYear?.[row.year]?.[row.month]?.[row.channel]?.[row.scenario]!=null?'更新':'新增',summary:(row.amount==null?'未知':row.amount.toLocaleString('zh-CN')+' 千元')+' · ACT实际（独立保留，不作机制预估目标）',source:row.source})
        continue
      }
      const annual=Number(row.year)===Number(year)?next.budgetByMonth||{}:next.budgetByYear?.[row.year]||{},old=annual[row.month]?.[row.channel]
      const entry={...old};if(row.amount==null)delete entry[row.scenario];else entry[row.scenario]=row.amount
      const updated={...annual,[row.month]:{...annual[row.month],[row.channel]:entry}}
      if(Number(row.year)===Number(year))next.budgetByMonth=updated;else next.budgetByYear={...next.budgetByYear,[row.year]:updated}
      changes.push({sheet:row.source?.sheet||'原始月度目标',key:row.year+'/'+row.month+'/'+row.channel+'/'+row.scenario,action:old?.[row.scenario]!=null?'更新':'新增',summary:(row.amount==null?'原件未知（不补0）':row.amount.toLocaleString('zh-CN')+' 千元')+' · '+(row.version||'')+' · 仅更新'+row.scenario,source:row.source})
    }
    if(source.kind==='v3-offers') {
      const requiredRoles=new Map()
      for(const m of source.mechanisms||[])for(const c of m.components||[]){if(!c.omsCode)continue;if(!requiredRoles.has(c.omsCode))requiredRoles.set(c.omsCode,new Set());requiredRoles.get(c.omsCode).add(c.role?.startsWith('POSM')?'POSM1':c.role)}
      for(const record of source.products||source.mappingProducts||[]){
        if(!record.omsCode||!record.name||record.conflict)continue
        const old=next.products.find(p=>text(p.omsCode).toUpperCase()===record.omsCode)
        // Existing product roles, prices and manual names stay authoritative.
        if(old){
          const required=requiredRoles.get(record.omsCode)
          if(required&&[...required].every(r=>['FG','FOC','POSM1'].includes(r))&&[...required].some(r=>!old.category.split('/').includes(r))){
            const category=['FG','FOC','POSM1'].filter(r=>old.category.split('/').includes(r)||required.has(r)).join('/')
            const roleEvidence=(source.mechanisms||[]).flatMap(m=>(m.components||[]).filter(c=>c.omsCode===record.omsCode).map(c=>({role:c.role?.startsWith('POSM')?'POSM1':c.role,source:c.source,sourceType:c.sourceType})))
            const item={...old,category,sourceRoleEvidence:roleEvidence}
            next=catalogChange(next,'products',next.products.map(p=>p.id===old.id?item:p));changes.push({sheet:record.source?.sheet||'mapping',key:record.omsCode,action:'更新',summary:'保留商品编辑，按精确P码源组件增补允许用途 '+category,source:record.source})
          }
          continue
        }
        const required=requiredRoles.get(record.omsCode)
        const category=required?.size&&[...required].every(r=>['FG','FOC'].includes(r))?(required.has('FG')?'FG/FOC':'FOC'):required?.size===1&&required.has('POSM1')?'POSM1':/GWP|耗材/i.test(record.sourceCategory)?'POSM1':/^(FG)$/i.test(record.sourceCategory)?'FG/FOC':'FOC'
        const item={id:code('native-product',record.omsCode),omsCode:record.omsCode,gcode:productCode(record.productCode),shortName:record.name,fullName:record.name,category,pairType:'其他',...(record.unitValue!=null&&{rrp:record.unitValue}),sourceImport:record.source}
        next=catalogChange(next,'products',[...next.products,item]);changes.push({sheet:record.source?.sheet||'mapping',key:record.omsCode,action:'新增',summary:record.name,source:record.source})
      }
      for(const record of source.mechanisms||[]) {
        const old=next.recipes.find(r=>r.id===record.id),issues=(record.pending||[]).map(p=>p.message)
        const lines=[]
        for(const c of record.components||[]){const product=next.products.find(p=>p.omsCode===c.omsCode);const role=c.role?.startsWith('POSM')?'POSM1':c.role;if(!product||!product.category.split('/').includes(role)||!Number.isSafeInteger(c.qty)||c.qty<0)issues.push((c.name||'组件')+'映射或用途/数量待核准');else lines.push({sku:product.id,role,qty:c.qty,group:'',valueRole:role==='FG'?'main':role==='FOC'?'gift':'exclude',...(c.unitValue!=null&&{valueUnitPrice:c.unitValue}),sourceImport:c.source})}
        const uniqueLines=[]
        for(const line of lines){
          const duplicate=uniqueLines.find(l=>l.sku===line.sku&&l.role===line.role&&l.valueRole===line.valueRole&&l.valueUnitPrice===line.valueUnitPrice)
          if(duplicate){duplicate.qty+=line.qty;duplicate.sourceImportRows=[...(duplicate.sourceImportRows||[duplicate.sourceImport]),line.sourceImport]}
          else uniqueLines.push({...line})
        }
        const item={...(old||{}),id:record.id,name:record.title||'待核准机制',channel:record.channel,rsp:record.rsp,coupon:record.coupon?.amount??0,offer:record.title||'',campaign:record.periodLabel||'',variants:[],shares:{},lines:uniqueLines,sourceImport:record.source,sourceJoinKeys:record.sourceJoinKeys,sourcePeriods:record.periods||[]}
        if(!['Store','Makeup','KOL'].includes(item.channel))issues.push('渠道待核准')
        issues.push(...recipeIssues(item,next.products,'Nov'))
        if(issues.length){pending.push({id:record.id,name:item.name,reason:[...new Set(issues)].join('；'),source:record.source,record});continue}
        if(old){pending.push({id:record.id,name:item.name,reason:'已有同ID机制，保留网页编辑；原件修订等待核准',source:record.source,record});continue}
        next=catalogChange(next,'recipes',[...next.recipes,item]);changes.push({sheet:record.source?.sheet||'原始Offer',key:item.id,action:'新增',summary:item.name+' · '+lines.length+' 个组件',source:record.source})
      }
    }
  }
  if(pending.length)warnings.push(pending.length+' 个机制存在缺映射/用途/售价或已有修订，已保留为待核准记录，没有补造组件。')
  next.nativeImportPending=[...(next.nativeImportPending||[]).filter(p=>!pending.some(n=>n.id===p.id)),...pending]
  next.nativeImportSources=[...(next.nativeImportSources||[]),{filename,at,kinds:sourceKinds,records:changes.map(c=>({key:c.key,source:c.source})),pending:pending.length}]
  if(!changes.length&&!pending.length&&!errors.length)errors.push('原始工作簿没有可导入的数据')
  if(!errors.length)try{readBackup(JSON.stringify(next))}catch(e){errors.push(e.message)}
  return {next:errors.length?null:next,changes,errors,warnings,pending,sourceKinds,nativeSources:sources.map(({targets,products,mappingProducts,mechanisms,...meta})=>meta)}
}
export function prepareNativeWorkbookImport(book,tables,options={}) {
  const kinds=detectNativeWorkbook(tables)
  if(!kinds.length)return null
  const sources=[parseV6Targets(tables,options),parseV3Offers(tables,options)].filter(Boolean)
  return applyNativeSourceBundle(book,sources,options)
}

// Explicit scenario choice is required. Incomplete period weights remain drafts.
export function materializeBbActivities(book,{scenarios,year=workingYear(book),extraScaffold=false}={}) {
 if(!Array.isArray(scenarios)||!scenarios.length||scenarios.some(s=>!['base','extra'].includes(s)))throw Error('请明确BB组合适用Base、Extra或两者；未确认前不会生成活动')
 const existing=book.activityPlans||[],activities=[],groups=new Map()
 for(const g of book.nativeCampaignMixes||[]){if(g.year!==year||!g.start||!g.end||!['Store','Makeup','KOL'].includes(g.channel))continue;const key=[g.channel,g.start,g.end].join('/');if(!groups.has(key))groups.set(key,[]);groups.get(key).push(g)}
 for(const entries of groups.values()) {
   const first=entries[0],combined=entries.length>1,known=entries.every(g=>Number.isFinite(g.channelMonthShare))
   // Parallel Store sources without their relative GMV weights remain visible source mixes, not invented 50/50 mechanisms.
   const totalShare=known?entries.reduce((t,g)=>t+g.channelMonthShare,0):null
   const allocations=entries.flatMap(g=>g.allocations.map(a=>({...a,kind:'source',value:combined?known&&totalShare>0?a.value*g.channelMonthShare/totalShare:null:a.value,sourceMobPercent:a.value,sourceChannel:g.sourceChannel,sourceRsp:a.sourceRsp??a.sourcePrice,provenance:a.provenance||{source:g.source}})))
   for(const scenario of [...new Set([...scenarios,...(extraScaffold?['extra']:[])])]){
     const scaffold=!scenarios.includes(scenario),id='native-bb-'+first.channel+'-'+first.start+'-'+first.end+'-'+scenario
     if(existing.some(a=>a.id===id))continue
     const monthShares={};if(first.start.slice(0,7)===first.end.slice(0,7))monthShares[first.start.slice(0,7)]=scaffold||totalShare==null?null:totalShare*100
     activities.push({id,name:entries.map(g=>g.sourceChannel).join('＋')+' · '+first.periodLabel+' · '+(scenario==='base'?'Base':'Extra'),allocationMode:'campaign-share',start:first.start,end:first.end,sourceImport:entries.map(g=>g.source),sourceOnly:scaffold,waves:[{id:id+'-wave',name:entries.map(g=>g.sourceChannel).join('＋'),channel:first.channel,scenario,start:first.start,end:first.end,target:null,monthShares,allocations:allocations.map(a=>({...a,id:a.id+'-'+scenario,...(scaffold&&{value:null,ref:'',sourceMobPercent:null})}))}]})
   }
 }
 return {...book,activityPlans:[...existing,...activities]}
}
