import JSZip from 'jszip'
import { catalogChange, freshId, readBackup, recipeIssues } from './workbench-1125.js'
import { inspectActivity, updateActivity } from './activity-planning.js'
import { months } from './model.js'
import { workingYear } from './monthly-budget.js'
import { inspectSession, writeSession } from './kol-workspace.js'

export const importSchemas = {
  kol: {
    name: '达人场次',
    headers: ['场次ID','日期','达人','合作状态','场景','合作目标千元','备货目标千元','实际成交千元','分配ID','机制ID','分配方式','分配值','实备套数','实际售出套数'],
    note: '同一场次的机制分行填写。场次ID、分配ID识别已有数据；分配ID留空时仅对唯一的同机制行更新。日期用YYYY-MM-DD，场景填Base或Extra；分配方式填MOB或金额，MOB为0–100，金额单位千元。导入为草稿，在达人工作台核对后发布。更新已有同机制行保留网页组件调整。空白可选字段保留原值。',
  },
  targets:{ name:'月度目标',headers:['年月','渠道','Base目标（千元）','Extra目标（千元）'],note:'年月填 YYYY-MM，渠道填全店、护肤直播（主号＋商品卡）、彩妆直播或达播。目标单位千元。空白可选字段保留已有数据，0表示确认无预算。' },
  products:{ name:'商品',headers:['商家编码（P码）','产品代码','商品名称','用途','参考价值（元/件）','可用库存（件）'],note:'同一P码更新已有商品。产品代码请设为文本，保留前导0。用途填 FG、FOC、FG/FOC 或 POSM1。价格、库存空白保留原值。' },
  recipes:{ name:'机制明细',headers:['机制ID','机制名称','渠道','售价（元/套）','店铺券（元）','活动说明','组件P码','组件用途','每套件数','规格分组','规格占比（%）','价值用途','组件价值（元/件）'],note:'同一机制ID的组件分行填写。渠道填护肤直播（主号＋商品卡）、彩妆直播、达播或通用。规格空白表示公共件；规格占比合计100。价值用途填正装、赠品或不计入。组件P码须在商品库或本文件商品表中。' },
  activities:{ name:'活动波段',optional:['分配逻辑','年月','活动占月目标（%）'],headers:['活动ID','活动名称','活动开始','活动结束','波段ID','波段名称','波段开始','波段结束','渠道','场景','波段目标（千元）','机制ID','商品P码','分配方式','分配值','分配逻辑','年月','活动占月目标（%）'],note:'日期用YYYY-MM-DD。同一波段多机制分行。场景填Base或Extra，分配方式填MOB或金额，MOB用0–100，金额为千元。机制ID和商品P码二选一。分配逻辑填活动占比，年月填YYYY-MM，活动占月目标为0–100%；跨月逐月重复机制行，相同年月只记一次，活动内MOB须100%。波段目标可留空。旧版文件保留金额拆分。导入为草稿，在活动排期发布。' },
}
const channels={'护肤直播（主号+商品卡）':'Store','护肤直播（主号＋商品卡）':'Store',护肤直播:'Store',彩妆直播:'Makeup',护肤:'Store',自播:'Store',Store:'Store',彩妆:'Makeup',Makeup:'Makeup',KOL:'KOL',达人:'KOL',达播:'KOL',全店:'TTL',TTL:'TTL',通用:'通用'}
const text=v=>v==null?'':String(v).trim()
const blank=v=>text(v)===''
const pcodeOf=value=>text(value).toUpperCase()
const esc=v=>String(v).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const letter=n=>{let s='';for(let v=n;v>0;v=Math.floor((v-1)/26))s=String.fromCharCode(65+(v-1)%26)+s;return s}
function num(v,label,optional=false,integer=false){
  if(blank(v)&&optional)return undefined
  const n=Number(v)
  if(blank(v)||!Number.isFinite(n)||n<0||(integer&&!Number.isSafeInteger(n)))throw Error(label+'须为非负'+(integer?'整数':'数'))
  return n
}
function channel(v,total=false,shared=false){
  const c=channels[text(v)]
  if(!['Store','Makeup','KOL',...(total?['TTL']:[]),...(shared?['通用']:[])].includes(c))throw Error('渠道须为护肤、彩妆或KOL'+(total?'（可填全店）':''))
  return c
}
function date(v){
  const s=typeof v==='number'?new Date(Date.UTC(1899,11,30)+v*86400000).toISOString().slice(0,10):text(v).replaceAll('/','-')
  const m=/^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s)
  if(!m)throw Error('日期须为YYYY-MM-DD')
  const d=m[1]+'-'+m[2].padStart(2,'0')+'-'+m[3].padStart(2,'0')
  if(new Date(d+'T00:00:00Z').toISOString().slice(0,10)!==d)throw Error('日期无效')
  return d
}

// Native operational sheets carry typed yuan/fraction values; display formats
// must not turn an amount into a date or rescale a source percentage.
export function decodeImportNumber(value,format,{native=false,date1904=false}={}) {
  const numeric=Number(value)
  if(!Number.isFinite(numeric))throw Error('Excel数值无效')
  if(/^0{3,}$/.test(format))return String(value).padStart(format.length,'0')
  if(native)return numeric
  const tokens=String(format).replace(/"[^"]*"/g,'').replace(/\\./g,'').replace(/\[[^\]]*\]/g,'').replace(/[_*]./g,'')
  if(tokens.includes('%'))return numeric*100
  const dateTokens=/(?:y{2,4}|d{1,4})/i.test(tokens)&&!/[a-z]/i.test(tokens.replace(/AM\/PM|y+|m+|d+|h+|s+/gi,''))
  if(dateTokens){
    const epoch=date1904?Date.UTC(1904,0,1):Date.UTC(1899,11,30)
    const date=new Date(epoch+numeric*86400000)
    if(!Number.isFinite(date.getTime()))throw Error('Excel日期超出可读取范围，请核对日期单元格')
    return date.toISOString().slice(0,10)
  }
  return numeric
}

export async function readImportWorkbook(data){
  if((data.byteLength??data.size??0)>64*1024*1024)throw Error('Excel超过64MB浏览器读取上限。含大量图片的原始大表请先提供不含图片的数据副本或本机规范源文件；当前文件没有导入。')
  const zip=await JSZip.loadAsync(data)
  const load=async path=>{
    const file=zip.file(path);if(!file)throw Error('Excel缺少 '+path)
    const document=new DOMParser().parseFromString(await file.async('string'),'application/xml')
    if(document.querySelector('parsererror'))throw Error('Excel XML格式损坏')
    return document
  }
  const wb=await load('xl/workbook.xml'),rels=await load('xl/_rels/workbook.xml.rels')
  const parts=new Map([...rels.getElementsByTagName('Relationship')].map(r=>[r.getAttribute('Id'),r.getAttribute('Target')]))
  const strings=zip.file('xl/sharedStrings.xml')?[...(await load('xl/sharedStrings.xml')).getElementsByTagName('si')].map(s=>s.textContent):[]
  let formats=[]
  if(zip.file('xl/styles.xml')){
    const style=await load('xl/styles.xml'),custom=new Map([...style.getElementsByTagName('numFmt')].map(n=>[n.getAttribute('numFmtId'),n.getAttribute('formatCode')]))
    const builtIn={9:'0%',10:'0.00%',14:'mm-dd-yy',15:'d-mmm-yy',16:'d-mmm',17:'mmm-yy',22:'m/d/yy h:mm'}
    formats=[...(style.getElementsByTagName('cellXfs')[0]?.children||[])].map(x=>custom.get(x.getAttribute('numFmtId'))||builtIn[x.getAttribute('numFmtId')]||'')
  }
  const tables=[]
  for(const sheet of wb.getElementsByTagName('sheet')){
    const name=sheet.getAttribute('name');if(!Object.values(importSchemas).some(s=>s.name===name)&&!['FCST大数','mapping'].includes(name.trim())&&!/^自播offer\s*11月平销-12月$/i.test(name.trim()))continue
    const target=parts.get(sheet.getAttribute('r:id'))
    if(!target)throw Error('无法定位 '+name)
    const resolved=target.startsWith('/')?target.slice(1):'xl/'+target.replace(/^\.\//,'')
    const path=resolved.split('/').reduce((parts,part)=>{
      if(part==='..')parts.pop()
      else if(part&&part!=='.')parts.push(part)
      return parts
    },[]).join('/')
    const xml=await load(path),rows=[],cells={}
    for(const row of xml.getElementsByTagName('row')){
      const values=[]
      for(const cell of row.getElementsByTagName('c')){
        const address=cell.getAttribute('r'),m=/^([A-Z]+)(\d+)$/.exec(address||'');if(!m)continue
        const index=[...m[1]].reduce((n,ch)=>n*26+ch.charCodeAt(0)-64,0)-1
        const type=cell.getAttribute('t'),cached=cell.getElementsByTagName('v')[0]
        const formula=cell.getElementsByTagName('f')[0]?.textContent
        const native=!Object.values(importSchemas).some(s=>s.name===name)
        if(formula&&(!cached||cached.textContent==='')&&!native)throw Error(name+' '+address+' 公式未存计算值，请在Excel计算并保存')
        cells[address]={formula:formula||null,cached:cached?.textContent??null,type:type||'n'}
        let value=type==='inlineStr'?cell.getElementsByTagName('is')[0]?.textContent||'':cached?.textContent||''
        if(type==='s')value=strings[Number(value)]??''
        if(type==='e'&&!native)throw Error(name+' '+address+' 存在 '+value)
        if((!type||type==='n')&&value!==''){
          const fmt=formats[Number(cell.getAttribute('s')||0)] || ''
          const uses1904=['1','true'].includes(wb.getElementsByTagName('workbookPr')[0]?.getAttribute('date1904'))
          value=decodeImportNumber(value,fmt,{native,date1904:uses1904})
        }
        values[index]=value
      }
      rows.push({number:Number(row.getAttribute('r')),values})
    }
    tables.push({name,rows,cells,merges:[...xml.getElementsByTagName('mergeCell')].map(c=>c.getAttribute('ref'))})
  }
  if(!tables.length)throw Error('未找到标准工作表，请先下载当前页面的Excel模板')
  return tables
}

export async function createImportTemplate(scope){
  const selected=importSchemas[scope==='budgets'?'targets':scope];if(!selected)throw Error('未知导入类型')
  const zip=new JSZip(),ns='http://schemas.openxmlformats.org/spreadsheetml/2006/main'
  const sheets=[{name:selected.name,rows:[selected.headers]},{name:'填写说明',rows:[[selected.note],['仅导入填写的数据行。相同编码或ID更新已有数据。'],['可将标准工作表合放一个文件，一次预览与保存。']]}]
  zip.file('[Content_Types].xml','<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'+sheets.map((s,i)=>'<Override PartName="/xl/worksheets/sheet'+(i+1)+'.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>').join('')+'</Types>')
  zip.file('_rels/.rels','<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="book" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>')
  zip.file('xl/workbook.xml','<workbook xmlns="'+ns+'" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>'+sheets.map((s,i)=>'<sheet name="'+esc(s.name)+'" sheetId="'+(i+1)+'" r:id="sheet'+i+'"/>').join('')+'</sheets></workbook>')
  zip.file('xl/_rels/workbook.xml.rels','<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'+sheets.map((s,i)=>'<Relationship Id="sheet'+i+'" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet'+(i+1)+'.xml"/>').join('')+'</Relationships>')
  for(const [i,s]of sheets.entries())zip.file('xl/worksheets/sheet'+(i+1)+'.xml','<worksheet xmlns="'+ns+'"><cols>'+selected.headers.map((h,i)=>'<col min="'+(i+1)+'" max="'+(i+1)+'" width="24" customWidth="1"/>').join('')+'</cols><sheetData>'+s.rows.map((row,r)=>'<row r="'+(r+1)+'">'+row.map((v,c)=>'<c r="'+letter(c+1)+(r+1)+'" t="inlineStr"><is><t>'+esc(v)+'</t></is></c>').join('')+'</row>').join('')+'</sheetData></worksheet>')
  return zip.generateAsync({type:'blob'})
}

export function prepareSpreadsheetImport(book,tables,{year=workingYear(book)}={}){
  let next=structuredClone(book)
  const errors=[],changes=[],staged={}
  for(const [scope,schema]of Object.entries(importSchemas)){
    const table=tables.find(t=>t.name===schema.name);if(!table)continue
    const first=table.rows.find(r=>r.values.some(v=>!blank(v)));if(!first)continue
    const labels=first.values.map(text),missing=schema.headers.filter(h=>!schema.optional?.includes(h)&&!labels.includes(h))
    if(missing.length){errors.push(schema.name+' 缺少列 '+missing.join('、'));continue}
    if(new Set(labels.filter(Boolean)).size!==labels.filter(Boolean).length){errors.push(schema.name+' 有重复列名');continue}
    staged[scope]=table.rows.filter(r=>r.number>first.number&&r.values.some(v=>!blank(v))).map(r=>({number:r.number,values:Object.fromEntries(schema.headers.map(h=>[h,r.values[labels.indexOf(h)]]))}))
  }
  function rows(scope,apply){for(const r of staged[scope]||[])try{apply(r.values,r.number)}catch(e){errors.push(importSchemas[scope].name+' 第 '+r.number+' 行 · '+e.message)}}
  const change=(scope,key,before,summary)=>changes.push({sheet:importSchemas[scope].name,key,action:before?'更新':'新增',summary})
  const seenProducts=new Set()
  rows('products',r=>{
    const pcode=pcodeOf(r['商家编码（P码）']);if(!pcode)throw Error('请填写商家编码')
    if(seenProducts.has(pcode))throw Error('同一P码重复填写 '+pcode);seenProducts.add(pcode)
    const old=next.products.find(p=>pcodeOf(p.omsCode)===pcode),name=text(r['商品名称']),gcode=text(r['产品代码']),category=text(r['用途'])
    if(!name||!gcode)throw Error('商品名称和产品代码不能为空')
    if(!['FG','FOC','FG/FOC','POSM1'].includes(category))throw Error('用途须为FG、FOC、FG/FOC或POSM1')
    const rrp=num(r['参考价值（元/件）'],'参考价值',true),sfdy=num(r['可用库存（件）'],'可用库存',true,true)
    const item={...old,id:old?.id||freshId(),omsCode:pcode,gcode,shortName:name,fullName:name,category,pairType:old?.pairType||'其他',...(rrp!==undefined&&{rrp}),...(sfdy!==undefined&&{sfdy})}
    next=catalogChange(next,'products',old?next.products.map(p=>p.id===old.id?item:p):[...next.products,item]);change('products',pcode,old,name)
  })
  const recipes=new Map()
  rows('recipes',(r,n)=>{
    const id=text(r['机制ID']);if(!id)throw Error('机制ID不能为空')
    const name=text(r['机制名称']),ch=channel(r['渠道'],false,true),rsp=num(r['售价（元/套）'],'售价'),coupon=num(r['店铺券（元）'],'店铺券',true)
    if(!name)throw Error('机制名称不能为空')
    const signature=JSON.stringify([name,ch,rsp,coupon,text(r['活动说明'])]);let g=recipes.get(id)
    if(g&&g.signature!==signature)throw Error('同一机制ID的名称、渠道、售价、店铺券和活动说明须一致')
    if(!g){const old=next.recipes.find(x=>x.id===id);g={old,signature,row:n,item:{...old,id,name,channel:ch,rsp,coupon:coupon??old?.coupon??null,campaign:blank(r['活动说明'])?old?.campaign||'':text(r['活动说明']),offer:name,lines:[],variants:[],shares:{},monthlySharesOnly:undefined,shareOverrides:undefined,referenceLines:undefined}};recipes.set(id,g)}
    const product=next.products.find(p=>pcodeOf(p.omsCode)===pcodeOf(r['组件P码']));if(!product)throw Error('组件P码未找到 '+text(r['组件P码']))
    const role=text(r['组件用途']),qty=num(r['每套件数'],'每套件数',false,true),variant=text(r['规格分组']),share=num(r['规格占比（%）'],'规格占比',true)
    if(!['FG','FOC','POSM1'].includes(role))throw Error('组件用途须为FG、FOC或POSM1')
    if(variant){if(share===undefined||share>100)throw Error('规格分组须填0–100占比');const found=g.item.variants.find(v=>v.id===variant);if(found&&found.share!==share)throw Error('同一规格的占比不一致');if(!found)g.item.variants.push({id:variant,name:variant,share})}
    const valueRole={正装:'main',赠品:'gift',不计入:'exclude'}[text(r['价值用途'])],valueUnitPrice=num(r['组件价值（元/件）'],'组件价值',true)
    if(!blank(r['价值用途'])&&!valueRole)throw Error('价值用途须为正装、赠品或不计入')
    const oldLine=g.old?.lines.find(l=>l.sku===product.id&&l.role===role&&(l.group||'')===variant)
    g.item.lines.push({...(oldLine||{}),sku:product.id,role,qty,group:variant,...(valueRole&&{valueRole}),...(valueUnitPrice!==undefined&&{valueUnitPrice})})
  })
  for(const [id,g]of recipes)try{
    const issue=recipeIssues(g.item,next.products,'Jan')[0];if(issue)throw Error(issue)
    next=catalogChange(next,'recipes',g.old?next.recipes.map(r=>r.id===id?g.item:r):[...next.recipes,g.item]);change('recipes',id,g.old,g.item.name)
  }catch(e){errors.push('机制明细 第 '+g.row+' 行 · '+e.message)}
  const seenTargets=new Set()
  rows('targets',r=>{
    const rawPeriod=r['年月']
    const value=typeof rawPeriod==='number'?date(rawPeriod).slice(0,7):/^\d{4}-\d{2}-\d{2}$/.test(text(rawPeriod))?date(rawPeriod).slice(0,7):text(rawPeriod)
    if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(value))throw Error('年月须为YYYY-MM')
    const [y,m]=value.split('-'),month=months[Number(m)-1],ch=channel(r['渠道'],true),key=value+'/'+ch
    if(seenTargets.has(key))throw Error('同一月份渠道重复填写');seenTargets.add(key)
    const base=num(r['Base目标（千元）'],'Base目标',true),extra=num(r['Extra目标（千元）'],'Extra目标',true)
    if(base===undefined&&extra===undefined)throw Error('请至少填写一个目标')
    const annual=Number(y)===Number(year)?next.budgetByMonth||{}:next.budgetByYear?.[y]||{},old=annual[month]?.[ch]
    const updated={...annual,[month]:{...annual[month],[ch]:{...old,...(base!==undefined&&{base}),...(extra!==undefined&&{extra})}}}
    if(Number(y)===Number(year))next.budgetByMonth=updated;else next.budgetByYear={...next.budgetByYear,[y]:updated}
    change('targets',key,old,[base===undefined?'保留':base,extra===undefined?'保留':extra].join(' / ')+' 千元')
  })
  const activities=new Map()
  rows('activities',(r,n)=>{
    const id=text(r['活动ID']),waveId=text(r['波段ID']);if(!id||!waveId)throw Error('活动ID和波段ID不能为空')
    const name=text(r['活动名称']),start=date(r['活动开始']),end=date(r['活动结束']),waveName=text(r['波段名称']),waveStart=date(r['波段开始']),waveEnd=date(r['波段结束']),ch=channel(r['渠道'])
    const shareMode=text(r['分配逻辑'])==='活动占比'
    const scenario=text(r['场景']).toLowerCase(),target=shareMode?null:num(r['波段目标（千元）'],'波段目标'),mode={MOB:'mob',金额:'amount'}[text(r['分配方式'])],value=num(r['分配值'],'分配值')
    if(!name||!waveName)throw Error('活动名称和波段名称不能为空')
    if(!['base','extra'].includes(scenario)||!mode)throw Error('场景填Base或Extra，分配方式填MOB或金额')
    let g=activities.get(id);const signature=JSON.stringify([name,start,end,shareMode]);if(g&&g.signature!==signature)throw Error('同一活动ID的名称和日期须一致')
    if(!g){g={signature,row:n,old:next.activityPlans?.find(a=>a.id===id),item:{id,name,start,end,...(shareMode&&{allocationMode:'campaign-share'}),waves:[]}};activities.set(id,g)}
    const waveSignature=JSON.stringify([waveName,waveStart,waveEnd,ch,scenario,target]);let wave=g.item.waves.find(w=>w.id===waveId)
    if(wave&&wave._signature!==waveSignature)throw Error('同一波段ID的名称、日期、渠道、场景和目标须一致')
    if(!wave){wave={id:waveId,name:waveName,start:waveStart,end:waveEnd,channel:ch,scenario,target,...(shareMode&&{monthShares:{}}),allocations:[],_signature:waveSignature};g.item.waves.push(wave)}
    if(shareMode) {
      const period=text(r['年月']),share=num(r['活动占月目标（%）'],'活动占月目标')
      if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(period)||share>100)throw Error('活动占比须填有效年月和0–100比例')
      if(wave.monthShares[period]!=null&&wave.monthShares[period]!==share)throw Error('同波段同月活动占比不一致')
      wave.monthShares[period]=share
    }
    const recipeId=text(r['机制ID']),code=pcodeOf(r['商品P码']);if(Boolean(recipeId)===Boolean(code))throw Error('机制ID与商品P码二选一')
    const recipe=recipeId&&next.recipes.find(x=>x.id===recipeId),product=code&&next.products.find(p=>pcodeOf(p.omsCode)===code)
    if(!recipe&&!product)throw Error('商品或机制未在统一数据中找到')
    const ref=recipe?.id||product.id,kind=recipe?'bundle':'single'
    const prior=wave.allocations.find(a=>a.kind===kind&&a.ref===ref)
    if(shareMode&&prior) {if(prior.mode!==mode||prior.value!==value)throw Error('跨月同机制MOB不一致')} else wave.allocations.push({id:freshId(),kind,ref,mode,value})
  })
  for(const [id,g]of activities)try{
    g.item.waves=g.item.waves.map(({_signature,...w})=>w)
    const issues=inspectActivity(next,g.item,year).errors;if(issues.length)throw Error(issues.join('，'))
    next=updateActivity(next,g.item,'draft');change('activities',id,g.old,g.item.name)
  }catch(e){errors.push('活动波段 第 '+g.row+' 行 · '+e.message)}

  const sessions = new Map()
  rows('kol', (row, rowNumber) => {
    const id = text(row['场次ID'])
    const creator = text(row['达人'])
    if (!id || !creator) throw Error('场次ID和达人不能为空')
    const day = date(row['日期'])
    const status = text(row['合作状态'])
    const scenario = text(row['场景']).toLowerCase()
    if (!['洽谈中','已确认','已播','已取消'].includes(status)) throw Error('合作状态须为洽谈中、已确认、已播或已取消')
    if (!['base','extra'].includes(scenario)) throw Error('场景须为Base或Extra')
    const previous = next.kolSessions?.find(session => session.id === id)
    const optionalAmount = (label, previousValue) => {
      const value = num(row[label], label, true)
      return value === undefined ? previousValue ?? null : value
    }
    const salesTarget = optionalAmount('合作目标千元', previous?.salesTarget)
    const stockTarget = optionalAmount('备货目标千元', previous?.stockTarget)
    const actualSales = optionalAmount('实际成交千元', previous?.actualSales)
    const signature = JSON.stringify([day, creator, status, scenario, salesTarget, stockTarget, actualSales])
    let group = sessions.get(id)
    if (group && group.signature !== signature) throw Error('同一场次ID的日期、达人、状态、场景和目标须一致')
    if (!group) {
      group = {
        previous, signature, row: rowNumber, seenIds: new Set(), seenRefs: new Set(),
        item: {
          ...previous, id, date: day, creator, status, scenario, salesTarget, stockTarget, actualSales,
          allocations: structuredClone(previous?.allocations || []),
        },
      }
      sessions.set(id, group)
    }
    const ref = text(row['机制ID'])
    const recipe = next.recipes.find(item => item.id === ref)
    if (!recipe || !['KOL','通用'].includes(recipe.channel)) throw Error('机制ID须对应KOL或通用机制')
    const explicitId = text(row['分配ID'])
    const matches = group.previous?.allocations.filter(item => item.ref === ref) || []
    if (!explicitId && (matches.length > 1 || group.seenRefs.has(ref))) throw Error('同场次存在重复机制，请为每行填写不同分配ID')
    const oldAllocation = explicitId
      ? group.previous?.allocations.find(item => item.id === explicitId)
      : matches[0]
    const allocationId = explicitId || oldAllocation?.id || freshId()
    if (group.seenIds.has(allocationId)) throw Error('同场次分配ID重复 ' + allocationId)
    group.seenIds.add(allocationId)
    group.seenRefs.add(ref)
    const mode = { MOB:'mob', 金额:'amount' }[text(row['分配方式'])]
    if (!mode) throw Error('分配方式须为MOB或金额')
    const value = num(row['分配值'], '分配值')
    const units = (label, oldValue) => {
      const value = num(row[label], label, true, true)
      return value === undefined ? oldValue ?? null : value
    }
    const allocation = {
      ...oldAllocation, id: allocationId, ref, mode, value,
      componentQty: oldAllocation?.ref === ref ? oldAllocation.componentQty || {} : {},
      preparedSets: units('实备套数', oldAllocation?.preparedSets),
      soldSets: units('实际售出套数', oldAllocation?.soldSets),
    }
    const index = group.item.allocations.findIndex(item => item.id === allocationId)
    if (index < 0) group.item.allocations.push(allocation)
    else group.item.allocations[index] = allocation
  })
  for (const [id, group] of sessions) {
    try {
      const issues = inspectSession(next, group.item).errors.filter(issue =>
        !(group.item.status === '已取消' && issue === '已取消的场次请撤回发布'))
      if (issues.length) throw Error(issues.join('，'))
      next = writeSession(next, group.item, 'draft', year)
      change('kol', id, group.previous, group.item.creator + ' · ' + group.item.date)
    } catch (error) {
      errors.push('达人场次 第 ' + group.row + ' 行 · ' + error.message)
    }
  }
  if(!changes.length&&!errors.length)errors.push('模板中尚未填写数据')
  if(!errors.length)try{readBackup(JSON.stringify(next))}catch(e){errors.push(e.message)}
  return {next:errors.length?null:next,changes,errors}
}
