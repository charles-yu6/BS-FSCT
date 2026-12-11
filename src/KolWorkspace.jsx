import React, {useEffect,useMemo,useState} from 'react'
import { amountText } from './BudgetAllocation'
import { keyedRecipeLines, planCalendar } from './workbench-1125'
import { formatUnits } from './unit-count'
import { months } from './model'
import { kolStatuses, monthOfDay } from './kol-calendar'
import { inspectSession, kolInventory, newKolAllocation, newKolSession, writeSession } from './kol-workspace'
import { read617Snapshots, validSnapshotDate } from './forecast-stock'
import './kol-workspace.css'

const scenarioName = s => s==='extra'?'Extra':'Base'
const numeric = v => v===''?null:Number(v)
const within = (date,from,to) => date>=from && date<=to
function localDate(clock=new Date()) {
  return [clock.getFullYear(),String(clock.getMonth()+1).padStart(2,'0'),String(clock.getDate()).padStart(2,'0')].join('-')
}
function plusDays(date,n) {
  const d=new Date(date+'T12:00:00')
  d.setDate(d.getDate()+n)
  return localDate(d)
}
function NumberField({label,value,change,units=false}) {
  return <label>{label}<input type="number" min="0" step={units?'1':'any'} value={value??''}
    onChange={e=>change(numeric(e.target.value))} placeholder="待填" /></label>
}
function BudgetNote({book,date,baseYear,scenario,id,target}) {
  const year=Number(date.slice(0,4)),month=monthOfDay(date)
  const calendar=useMemo(()=>planCalendar(book,{baseYear,year,includeMonthly:year===baseYear && Boolean(book.planRun?.at)}),[book,year,baseYear])
  if (!month || !validSnapshotDate(date)) return null
  const g=calendar.kolGroups[month].find(g=>g.scenario===scenario)
  const others=g.sessions.filter(p=>p.sessionId!==id).reduce((sum,p)=>sum+p.salesTarget,0)
  const remaining=g.budget==null || target==null ? null : g.budget-others-target
  return <p className="kol-note">{date.slice(0,7)} · KOL {scenarioName(scenario)} · {g.source} {amountText(g.budget)} 千元　
    其他已发布场次 {amountText(others)}　计入本场后待安排 <strong>{amountText(remaining)}</strong> 千元
    {remaining!=null && remaining<0 && <b className="kol-error"> · 超过预算</b>}</p>
}
function SessionEditor({book,baseYear,initial,creators,save,close,conflict}) {
  const [draft,setDraft]=useState(initial),[message,tell]=useState('')
  const [error,fail]=useState('')
  const check=inspectSession(book,draft)
  const stored=(book.kolSessions||[]).find(s=>s.id===draft.id)
  const recipes=book.recipes.filter(r=>r.channel==='通用'||r.channel==='KOL')
  const patch=fields=>{setDraft({...draft,...fields});tell('');fail('')}
  const line=(id,fields)=>patch({allocations:draft.allocations.map(a=>a.id===id?{...a,...fields}:a)})
  function persist(action) {
    try {
      const next=writeSession(book,draft,action,baseYear)
      if (!save(next,false)) return
      setDraft(next.kolSessions.find(s=>s.id===draft.id));fail('')
      tell(action==='draft'?'本场记录已保存':action==='publish'?'已发布，月度需求与备货已同步':'已撤回发布，本场记录保留')
    } catch(e) {fail(e.message)}
  }
  return <section className="planner-panel kol-editor" aria-label="场次编辑"><header><h2>{stored?'编辑场次':'新增场次'}</h2>
    <button type="button" onClick={close}>关闭编辑</button></header>
    <div className="planner-fields"><label>场次日期<input type="date" value={draft.date} onChange={e=>patch({date:e.target.value})}/></label>
      <label>达人名称<input list="kol-creator-names" placeholder="选择或输入达人" value={draft.creator} onChange={e=>patch({creator:e.target.value})}/></label>
      <datalist id="kol-creator-names">{creators.map(c=><option key={c} value={c}/>)}</datalist>
      <label>合作状态<select value={draft.status} onChange={e=>patch({status:e.target.value})}>{kolStatuses.map(s=><option key={s}>{s}</option>)}</select></label>
      <label>场景<select value={draft.scenario} onChange={e=>patch({scenario:e.target.value})}><option value="base">Base</option><option value="extra">Extra</option></select></label></div>
    <div className="planner-fields"><NumberField label="合作销售目标（千元）" value={draft.salesTarget} change={salesTarget=>patch({salesTarget})}/>
      <NumberField label="备货目标（千元）" value={draft.stockTarget} change={stockTarget=>patch({stockTarget})}/>
      <NumberField label="播后实际销售额（千元）" value={draft.actualSales} change={actualSales=>patch({actualSales})}/></div>
    <BudgetNote {...{book,baseYear}} date={draft.date} scenario={draft.scenario} id={draft.id} target={draft.salesTarget}/>
    <div className="kol-subhead"><h3>场次机制</h3><button onClick={()=>patch({allocations:[...draft.allocations,newKolAllocation()]})}>添加机制</button></div>
    {draft.allocations.map((a,i)=>{
      const row=check.rows[i],block=check.blocks.find(b=>b.kolAllocationId===a.id)
      return <article key={a.id} className="kol-allocation"><div className="planner-fields">
        <label>机制 {i+1}<select value={a.ref} onChange={e=>line(a.id,{ref:e.target.value,componentQty:{}})}>
          <option value="">选择机制</option>{recipes.map(r=><option key={r.id} value={r.id}>{r.name}</option>)}</select></label>
        <label>分配方式<select value={a.mode} onChange={e=>line(a.id,{mode:e.target.value,value:null})}><option value="mob">MOB %</option><option value="amount">合作金额（千元）</option></select></label>
        <NumberField label={a.mode==='mob'?'机制占比（%）':'机制合作金额（千元）'} value={a.value} change={value=>line(a.id,{value})}/>
        {draft.allocations.length>1 && <button onClick={()=>patch({allocations:draft.allocations.filter(l=>l.id!==a.id)})}>移除此行</button>}</div>
        <p className="kol-note">预计销售 {amountText(row.salesAmount)} 千元 · {formatUnits(row.salesSets)} 套　预计备货 {amountText(row.stockAmount)} 千元 · {formatUnits(row.sets)} 套</p>
        {row.recipe && <div className="planner-scroll"><table className="kol-component-table"><thead><tr><th>组件</th><th>用途 / 规格</th><th>本场件 / 套</th><th>备货需求（件）</th></tr></thead>
          <tbody>{keyedRecipeLines(row.recipe).map(({line:l,key})=>{
            const product=book.products.find(p=>p.id===l.sku)
            const part=block?.lines.find(p=>p.kolLineKey===key)
            return <tr key={key}><th>{product?.shortName||l.sku}<small>{product?.omsCode}</small></th><td>{l.role} · {row.recipe.variants.find(v=>v.id===l.group)?.name||'共用'}</td>
              <td><input type="number" step="1" min="0" aria-label={(product?.shortName||l.sku)+' 本场每套件数'} value={a.componentQty[key]??l.qty??''}
                onChange={e=>{const overrides={...a.componentQty};if(e.target.value==='')delete overrides[key];else overrides[key]=Number(e.target.value);line(a.id,{componentQty:overrides})}}/></td>
              <td>{formatUnits(part?.demand??((a.componentQty[key]??l.qty)===0?0:null))}</td></tr>})}</tbody></table></div>}
        <div className="planner-fields kol-actual"><NumberField units label="本场实备（套）" value={a.preparedSets} change={preparedSets=>line(a.id,{preparedSets})}/>
          <NumberField units label="实际售出（套）" value={a.soldSets} change={soldSets=>line(a.id,{soldSets})}/>
          <div><small>盘点剩余</small><b>{formatUnits(a.preparedSets!=null && a.soldSets!=null?a.preparedSets-a.soldSets:null)} 套</b></div></div>
      </article>
    })}
    <p className="kol-note">机制分配合计 {amountText(check.totalShare*100)}%。发布后，本月同场景的 KOL 月计划和活动需求由已发布场次接管。剩余销售预算留待安排，备货货值单独计算。</p>
    <div className="planner-buttons"><button disabled={conflict} onClick={()=>persist('draft')}>保存场次草稿与实绩</button>
      <button disabled={conflict} className="primary" onClick={()=>persist('publish')}>{stored?.published?'更新发布':'发布场次'}</button>
      {stored?.published && <button disabled={conflict} onClick={()=>persist('withdraw')}>撤回发布</button>}</div>
    {error && <p role="alert" className="kol-error">{error}</p>}{message && <p role="status">{message}</p>}
  </section>
}

function Inventory({book,from,to,creator,save,conflict,goStock,load617}) {
  const [date,setDate]=useState(from),[sku,setSku]=useState(''),[edits,edit]=useState({}),[message,tell]=useState('')
  const [references,setReferences]=useState([]),[referenceError,setReferenceError]=useState('')
  useEffect(()=>{
    if (!load617) return
    let active=true
    load617('oms-617.local.json').then(data=>{const snapshots=read617Snapshots(data);if(active)setReferences(snapshots)})
      .catch(e=>{if(active)setReferenceError(e.message)})
    return ()=>{active=false}
  },[load617])
  const reference=references.find(s=>s.date<=date)
  const rows=kolInventory(book,from,to,creator,date)
  const keys=new Set(rows.map(r=>r.sku))
  const stock=book.kolStockByDate?.[date]||{}, changes=edits[date]||{}
  const list=[...rows,...Object.keys(changes).filter(k=>!keys.has(k)).map(k=>({sku:k,name:book.products.find(p=>p.omsCode===k)?.shortName||k}))]
  const change=(code,fields)=>{edit({...edits,[date]:{...changes,[code]:{...stock[code],...changes[code],...fields}}});tell('')}
  function persist() {
    const invalid=Object.values(changes).some(row=>[row.allocated,row.used].some(n=>n!=null && (!Number.isSafeInteger(n)||n<0)) ||
      row.allocated!=null && row.used!=null && row.used>row.allocated)
    if (!validSnapshotDate(date) || invalid) {tell('请选择库存日期，填写非负整件数；实耗应不超过累计配额。');return}
    if(save({...book,kolStockByDate:{...book.kolStockByDate,[date]:{...stock,...changes}}},false)) {
      const next={...edits};delete next[date];edit(next);tell('达人库存已保存')
    }
  }
  return <section className="planner-panel" aria-label="达人库存"><header><div><h2>达人库存</h2><p>全 KOL 共用已分配的库存。按 P 码计算一次余额，达人筛选只影响所选需求。</p></div>
    <button onClick={goStock}>查看全店库存</button></header>
    <div className="planner-fields"><label>库存快照日期<input type="date" value={date} onChange={e=>{setDate(e.target.value);tell('')}}/></label>
      <label>商品 P 码<input list="kol-stock-skus" value={sku} onChange={e=>setSku(e.target.value)} placeholder="选择已收录商品"/></label>
      <datalist id="kol-stock-skus">{book.products.filter(p=>p.omsCode).map(p=><option key={p.id} value={p.omsCode}>{p.shortName}</option>)}</datalist>
      <button disabled={!validSnapshotDate(date)} onClick={()=>{const code=book.products.find(p=>p.omsCode?.toUpperCase()===sku.trim().toUpperCase())?.omsCode;
        if(!code){tell('请从商品库选择有效 P 码');return}change(code,{});setSku('')}}>添加库存行</button></div>
    <p className="kol-note">快照余量＝累计配额－累计实耗。快照当日已播场次的消耗应计入实耗。缺口按快照当日未播和之后的已发布场次计算，含筛选起始日前已被其他场次占用的数量。</p>
    <div className="planner-scroll"><table className="kol-stock-table"><thead><tr><th>商品 / P 码</th><th>所选需求</th><th>全 KOL 区间需求</th><th>快照后待备</th><th>累计配额</th><th>累计实耗</th><th>快照余量</th><th>全 KOL 缺口</th>{load617 && <th>617 共享可用<small>{reference ? [reference.warehouse,reference.date].filter(Boolean).join(' · ') : '截至该日暂无参考'}</small></th>}</tr></thead>
      <tbody>{list.map(r=>{
        const item=changes[r.sku]??stock[r.sku]??{},balance=item.allocated!=null && item.used!=null?item.allocated-item.used:null
        return <tr key={r.sku}><th>{r.name}<small>{r.sku}</small></th><td>{formatUnits(r.creatorDemand)}</td><td>{formatUnits(r.demand)}</td><td>{formatUnits(r.remainingDemand)}{r.priorReserved>0 && <small>区间前另占 {formatUnits(r.priorReserved)}</small>}</td>
          {['allocated','used'].map(k=><td key={k}><input aria-label={r.sku+(k==='allocated'?' 累计配额':' 累计实耗')} type="number" min="0" step="1" placeholder="待填" value={item[k]??''}
            onChange={e=>change(r.sku,{[k]:numeric(e.target.value)})}/></td>)}
          <td>{formatUnits(balance)}</td><td>{formatUnits(r.openDemand!=null && balance!=null ? Math.max(0,r.openDemand-balance):null)}</td>{load617 && <td>{formatUnits(reference?.available[r.sku])}</td>}</tr>
      })}</tbody></table></div>
    {referenceError && <p role="status">617 参考暂不可用 · {referenceError}</p>}
    {!list.length && <p className="kol-note">所选期间暂无已发布场次需求，可添加商品登记 KOL 库存。</p>}
    <button className="primary" disabled={conflict || !Object.keys(changes).length} onClick={persist}>保存达人库存</button>
    {message && <p role="status">{message}</p>}</section>
}

export function KolWorkspace({book,baseYear,save,conflict,goStock,load617}) {
  const today=localDate()
  const [tab,choose]=useState('场次预估'),[from,setFrom]=useState(today),[to,setTo]=useState(plusDays(today,6)),[creator,setCreator]=useState('')
  const [selected,select]=useState(null),[editorKey,nextEditor]=useState(0)
  const all=book.kolSessions||[], creators=[...new Set(all.flatMap(s=>[s.creator,s.published?.creator]).filter(Boolean))].sort()
  const filtered=all.filter(s=>within(s.date,from,to) && (!creator||s.creator===creator)).sort((a,b)=>a.date.localeCompare(b.date))
  const released=all.map(s=>s.published).filter(p=>p && within(p.date,from,to) && (!creator||creator===p.creator))
  const sumValue=(list,read)=>list.length && list.every(x=>read(x)!=null)?list.reduce((n,x)=>n+read(x),0):null
  const allocationRows=filtered.flatMap(s=>s.allocations)
  const counted = allocationRows.filter(a=>a.soldSets!=null && a.preparedSets!=null)
  const leftover = sumValue(counted,a=>a.preparedSets-a.soldSets)
  const legacy=useMemo(()=>{
    const previous=planCalendar(book,{baseYear,year:baseYear,includeMonthly:Boolean(book.planRun?.at)})
    return months.flatMap((m,i)=>previous.kolGroups[m].filter(g=>g.budget!=null && g.budget>0).map(g=>({
      period:baseYear+'-'+String(i+1).padStart(2,'0'),...g
    })))
  },[book,baseYear])
  const open=s=>{select(s);nextEditor(n=>n+1)}
  const dates=(start,end)=>{setFrom(start);setTo(end)}
  return <div className="kol-workspace">
    <div className="workflow-tabs" role="group" aria-label="KOL 工作台视图">{['场次预估','达人库存'].map(t=><button key={t} aria-pressed={tab===t} onClick={()=>choose(t)}>{t}</button>)}</div>
    <div className="kol-filters"><label>起始日<input type="date" value={from} onChange={e=>dates(e.target.value,to<e.target.value?e.target.value:to)}/></label>
      <label>结束日<input type="date" min={from} value={to} onChange={e=>setTo(e.target.value)}/></label>
      <label>筛选达人<select value={creator} onChange={e=>setCreator(e.target.value)}><option value="">全部达人</option>{creators.map(c=><option key={c}>{c}</option>)}</select></label>
      <button onClick={()=>dates(today,today)}>今日</button><button onClick={()=>dates(today,plusDays(today,6))}>未来七天</button>
      {!!all.length && <button onClick={()=>{const ds=all.map(s=>s.date).filter(validSnapshotDate).sort();if(ds.length)dates(ds.at(-1),ds.at(-1))}}>最近场次</button>}</div>
    {tab==='达人库存' ? <Inventory key={from} {...{book,from,to,creator,save,conflict,goStock,load617}}/> : <>
      <section className="planner-panel"><header><div><h2>场次预估</h2><p>{from} 至 {to} · {creator||'全部达人'}</p></div>
        <button className="primary" onClick={()=>open({...newKolSession(from||today),creator})}>新增场次</button></header>
        <div className="kol-totals"><span>已发合作目标 <b>{amountText(sumValue(released,p=>p.salesTarget))}</b> 千元</span>
          <span>已发备货货值 <b>{amountText(sumValue(released,p=>p.stockTarget))}</b> 千元</span><span>已盘点剩余 <b>{formatUnits(leftover)}</b> 套{allocationRows.length>0 && <small> · 已录 {counted.length}/{allocationRows.length} 行</small>}</span></div>
        {filtered.length ? <div className="planner-scroll"><table className="kol-session-table"><thead><tr><th>日期 / 达人</th><th>状态</th><th>场景</th><th>合作 / 备货（千元）</th><th>播后实绩（千元）</th><th>盘点剩余（套）</th><th></th></tr></thead>
          <tbody>{filtered.map(s=><tr key={s.id}><th>{s.creator||'达人待填'}<small>{s.date}</small></th><td>{s.status}<small>{s.published?(s.status==='已取消'?'仍占预算 · 待撤回':'已有发布'):'草稿'}</small></td><td>{scenarioName(s.scenario)}</td>
            <td>{amountText(s.salesTarget)} / {amountText(s.stockTarget)}</td><td>{amountText(s.actualSales)}</td>
            <td>{formatUnits(sumValue(s.allocations,a=>a.preparedSets!=null && a.soldSets!=null ? a.preparedSets-a.soldSets:null))}</td>
            <td><button onClick={()=>open(s)}>编辑场次</button></td></tr>)}</tbody></table></div> : <p className="kol-note">所选日期与达人暂无场次。</p>}
      </section>
      {selected && <SessionEditor key={editorKey} {...{book,baseYear,creators,save,conflict}} initial={selected} close={()=>select(null)}/>}
      {legacy.length>0 && <details open={!all.length} className="planner-panel kol-legacy"><summary>月预算归属与待排场次</summary>
        {legacy.map(g=><p key={g.period+g.scenario}>{g.period} · {scenarioName(g.scenario)} · {g.source} {amountText(g.budget)} 千元，已安排 {amountText(g.reserved)}，待安排 {amountText(g.remaining)}。</p>)}</details>}
    </>}
  </div>
}
