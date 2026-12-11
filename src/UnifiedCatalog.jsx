import React,{useMemo,useState} from 'react'
import { ArchiveStatus } from './ForecastArchive'
import { formatUnits } from './unit-count'
import { PreCoupon } from './PreCoupon'
import { historicalPreCoupon, recipePreCoupon } from './pre-coupon'
import { includesTerm,initialOfferRevision,mergedProducts,prepareOffer } from './unified-catalog'
import { selectionIssues } from './workbench-1125'
import './history-catalog.css'

const pageSize=15
function paging(list,n) {
  const pages=Math.max(1,Math.ceil(list.length/pageSize))
  const page=Math.min(n,pages-1)
  return {pages,page,visible:list.slice(page*pageSize,(page+1)*pageSize)}
}
function Pages({page,pages,count,setPage}) {
  return <div className="history-pager"><span>共 {count} 条 · 第 {page+1} / {pages} 页</span>{pages>1 &&
    <div><button disabled={!page} onClick={()=>setPage(page-1)}>上一页</button><button disabled={page+1>=pages} onClick={()=>setPage(page+1)}>下一页</button></div>}</div>
}
export function UnifiedProducts({book,archive,source,open,create,choose}) {
  const [query,setQuery]=useState(''),[n,setPage]=useState(0)
  const all=useMemo(()=>mergedProducts(book.products,archive.products),[book.products,archive.products])
  const matched=all.filter(row=>{const p=row.product||row.archive;return includesTerm(query,[p.shortName,p.fullName,p.omsCode,p.gcode])})
  const {visible,...pages}=paging(matched,n)
  return <section className="history-catalog ledger-paper"><header className="history-filters"><label>搜索商品<input aria-label="搜索商品" type="search" placeholder="商品名、P 码或 Gcode" value={query} onChange={e=>{setQuery(e.target.value);setPage(0)}}/></label>
    <button className="primary" onClick={e=>create(null,e.currentTarget)}>新增商品</button></header>
    {source && <ArchiveStatus archive={archive}/>}<Pages {...pages} setPage={setPage} count={matched.length}/>
    <div className="history-scroll product-source"><table aria-label="商品库列表"><thead><tr>{['商品名称','P 码','Gcode','用途','状态',''].map((v,i)=><th key={i}>{v}</th>)}</tr></thead>
      <tbody>{visible.map(({product,archive:a},i)=>{const p=product||a;return <tr key={product?.id||[a.workbookId,a.address,i].join('/')} data-product-id={product?.id}>
        <th>{p.shortName || p.fullName || '待补名称'}{p.fullName!==p.shortName && <small>{p.fullName}</small>}</th><td>{p.omsCode||'—'}</td><td>{p.gcode||'—'}</td><td>{p.category||'—'}</td>
        <td>{product ? '已维护' : '待完善'}</td><td><button onClick={e=>product ? open(product,e.currentTarget) : choose(a,e.currentTarget)}>编辑商品</button></td></tr>})}</tbody></table></div>
    {!matched.length && <p className="history-empty">暂无匹配商品。</p>}</section>
}

function OfferRevision({offer,initial,products,write,promote,conflict}) {
  const [draft,setDraft]=useState(()=>initial||initialOfferRevision(offer)),[message,tell]=useState('')
  const set=patch=>{setDraft({...draft,...patch});tell('')}
  const line=(i,patch)=>set({components:draft.components.map((c,j)=>j===i?{...c,...patch}:c)})
  const check=useMemo(()=>prepareOffer(offer,draft,products),[offer,draft,products])
  const extraIssues=check.errors.length ? [] : selectionIssues(check.recipe,products,{allowBlankMonth:true})
  const issues=[...check.errors,...extraIssues]
  return <section className="catalog-revision">
    <div className="planner-fields"><label>机制名称<input value={draft.title} onChange={e=>set({title:e.target.value})}/></label>
      <label>渠道<select value={draft.channel} onChange={e=>set({channel:e.target.value})}>{['','Store','Makeup','KOL','通用'].map(v=><option key={v} value={v}>{v||'请选择'}</option>)}</select></label>
      <label>售价（元/套）<input type="number" min="0" step="any" value={draft.price??''} onChange={e=>set({price:e.target.value===''?null:Number(e.target.value)})}/></label></div>
    <p>勾选同一活动组合的组件。共用件可将活动填为「共用」，含不同赠品或占比的分支应分别核对。</p>
    <datalist id="catalog-product-codes">{products.filter(p=>p.omsCode).map(p=><option value={p.omsCode} key={p.id}>{p.shortName}</option>)}</datalist>
    <div className="history-scroll"><table><thead><tr>{['选入','组件','商品 P 码','用途','活动','占比','件 / 套'].map(v=><th key={v}>{v}</th>)}</tr></thead><tbody>
      {draft.components.map((c,i)=><tr key={i}><td><input type="checkbox" aria-label={'选入 '+(c.name||i+1)} checked={!!c.selected} onChange={e=>line(i,{selected:e.target.checked})}/></td>
        <td><input aria-label={'组件名称 '+(i+1)} value={c.name||''} onChange={e=>line(i,{name:e.target.value})}/></td>
        <td><input aria-label={'组件 P 码 '+(i+1)} list="catalog-product-codes" value={c.code||''} onChange={e=>line(i,{code:e.target.value})}/></td>
        <td><select aria-label={'用途 '+(i+1)} value={c.role||''} onChange={e=>line(i,{role:e.target.value})}>{[...new Set(['','FG','FOC','POSM1',c.role].filter(v=>v!=null))].map(v=><option key={v} value={v}>{v||'请选择'}</option>)}</select></td>
        <td><input aria-label={'组件活动 '+(i+1)} value={c.period||''} onChange={e=>line(i,{period:e.target.value})}/></td>
        <td><input aria-label={'组件占比 '+(i+1)} value={c.share??''} onChange={e=>line(i,{share:e.target.value})}/></td>
        <td><input aria-label={'每套件数 '+(i+1)} type="number" min="1" step="1" value={c.qty??''} onChange={e=>line(i,{qty:e.target.value===''?null:Number(e.target.value)})}/></td></tr>)}</tbody></table></div>
    <div className="planner-buttons"><button onClick={()=>set({components:[...draft.components,{selected:true,name:'',code:'',role:'',qty:null}]})}>添加组件</button>
      <button disabled={conflict} onClick={()=>{if(write(draft))tell('修订已保存')}}>保存修订</button>
      <button disabled={conflict||!!issues.length} className="primary" onClick={()=>promote(check.recipe,draft)}>核准用于计划</button></div>
    {!!issues.length && <p className="planner-note">待完善 · {issues.slice(0,4).join('；')}{issues.length>4 && '…'}</p>}
    {message && <p role="status">{message}</p>}</section>
}

function NativePendingRecipes({book,query,channel}) {
  const [n,setPage]=useState(0)
  const pending=(book.nativeImportPending||[]).filter(p=>p.record?.components &&
    (!channel || p.record.channel===channel) && includesTerm(query,[p.name,p.reason,p.source?.sheet,p.record?.periodLabel,
      ...p.record.components.flatMap(c=>[c.name,c.omsCode,c.productCode])]))
  const {visible,...pages}=paging(pending,n)
  if (!pending.length) return null
  return <details className="native-pending-recipes" style={{margin:'12px 16px'}}>
    <summary>原始工作簿待核准机制 · {pending.length} 条</summary>
    <p className="planner-note">下列机制保留原件组件与缺口，尚未投入活动或月度需求。补齐映射、日期或渠道后再核准。</p>
    <Pages {...pages} count={pending.length} setPage={setPage}/>
    {visible.map(p=>{const record=p.record,source=p.source||record.source||{};return <details key={p.id} style={{padding:'8px 0',borderTop:'1px solid var(--line)'}}>
      <summary><strong>{p.name||record.title||'待核准机制'}</strong> · {record.periodLabel||'日期待核准'}</summary>
      <p>{source.sheet||'原始工作簿'} · {source.row ? '第 '+source.row+' 行' : source.address||'源位置待补'}　{record.rsp==null?'售价待核准':'原价 '+record.rsp+' 元'}</p>
      <p role="note">待核准原因：{p.reason}</p>
      <div className="history-scroll"><table aria-label={(p.name||record.title)+' 原件待核准组件'}><thead><tr>
        {['原件组件','P 码','产品代码','用途','件 / 套'].map(label=><th key={label}>{label}</th>)}
      </tr></thead><tbody>{record.components.map((c,i)=><tr key={c.id||i}><th>{c.name||'主装/组件待明确'}<small>{c.source?.sheet} · {c.source?.row ? '第 '+c.source.row+' 行' : c.source?.address}</small></th>
        <td>{c.omsCode||c.rawPcode||'待补映射'}</td><td>{c.productCode||'待补映射'}</td><td>{c.role||'待确认'}</td><td>{c.qty==null?'待确认':formatUnits(c.qty)}</td></tr>)}</tbody></table></div>
    </details>})}
  </details>
}

export function UnifiedRecipes({book,archive,source,create,open,list,valuationMonth,setValuationMonth,save,activate,conflict}) {
  const [query,setQuery]=useState(''),[channel,chooseChannel]=useState(''),[period,choosePeriod]=useState(''),[n,setPage]=useState(0)
  const [chosen,choose]=useState(''),[editing,edit]=useState(false)
  const all=useMemo(()=>{
    const offers=new Map((archive.offers||[]).map(a=>[a.id,a]))
    const revised=book.offerRevisions||{}
    for (const [id,revision] of Object.entries(revised)) if (!offers.has(id))
      offers.set(id,{...revision.origin,id,title:revision.title,channel:revision.channel,components:revision.components})
    const active=list.map(r=>{const a=offers.get(r.catalogOfferId);if(a)offers.delete(a.id)
      return {key:'r/'+r.id,recipe:r,offer:a,title:r.name||'未命名机制',channel:r.channel,month:a?.month}})
    const history=[...offers.values()].sort((a,b)=>(b.month||'').localeCompare(a.month||'')).map(a=>{
      const version=revised[a.id];return {key:'h/'+a.id,offer:a,revision:version,title:version?.title||a.title,channel:version?.channel||a.channel,month:a.month} })
    return [...active,...history]
  },[book.offerRevisions,archive.offers,list])
  const results=all.filter(r=>(!channel||r.channel===channel)&&(!period||r.month===period)&&includesTerm(query,[r.title,r.channel,r.recipe?.id,r.offer?.period,
    ...(r.revision?.components||r.offer?.components||[]).flatMap(c=>[c.name,c.code,c.sku])]))
  const {visible,...pages}=paging(results,n), current=visible.find(r=>r.key===chosen)||visible[0]
  const update=(set,value)=>{set(value);setPage(0);edit(false)}
  const recipe=current?.recipe,offer=current?.offer,rev=current?.revision
  const parts=recipe ? recipe.lines.map(l=>{const p=book.products.find(p=>p.id===l.sku);return {...l,name:p?.shortName,code:p?.omsCode,period:recipe.variants.find(v=>v.id===l.group)?.name||'共用'}}) : rev?.components||offer?.components||[]
  return <section className="ledger-paper history-catalog"><header className="history-filters">
    <label>搜索机制<input type="search" aria-label="筛选机制" placeholder="机制名、组件或编码" value={query} onChange={e=>update(setQuery,e.target.value)}/></label>
    <label>渠道<select value={channel} onChange={e=>update(chooseChannel,e.target.value)}>{['','Store','Makeup','KOL','通用'].map(c=><option key={c} value={c}>{c||'全部'}</option>)}</select></label>
    <label>归档月份<select value={period} onChange={e=>update(choosePeriod,e.target.value)}><option value="">全部</option>{[...new Set(all.map(r=>r.month).filter(Boolean))].sort().reverse().map(m=><option key={m}>{m}</option>)}</select></label>
    <button className="primary" onClick={e=>create(e.currentTarget)}>新增机制</button></header>
    {source && <ArchiveStatus archive={archive}/>}
    <NativePendingRecipes book={book} query={query} channel={channel}/>
    <div className="history-offer-layout"><div className="history-offer-menu"><Pages {...pages} count={results.length} setPage={page=>{setPage(page);edit(false)}}/>
      <div className="history-offer-list">{visible.map(r=><button key={r.key} aria-pressed={current?.key===r.key} onClick={()=>{choose(r.key);edit(false)}}>
        <strong>{r.title}</strong><small>{[r.channel,r.month,r.recipe?'工作区':r.revision?'已修订 · 待完善':'待完善'].filter(Boolean).join(' · ')}</small></button>)}</div></div>
      {current ? <article className="history-offer-detail"><header><h2>{current.title}</h2><p>{[current.channel,offer?.period,offer?.month].filter(Boolean).join(' · ')}</p>
        {recipe && <p>机制 ID　<code>{recipe.id}</code></p>}
        <button onClick={e=>recipe?open(recipe.id,e.currentTarget,true):edit(!editing)}>{editing&&!recipe?'查看组件':'编辑机制'}</button></header>
        {editing && !recipe ? <OfferRevision key={offer.id} offer={offer} initial={rev} products={book.products} conflict={conflict}
          write={draft=>save({...book,offerRevisions:{...book.offerRevisions,[offer.id]:draft}},false)} promote={(r,draft)=>{if(activate(r,draft)){edit(false);choose('r/'+r.id);setPage(0)}}}/> : <>
          {recipe && <label>计价月份 <select value={valuationMonth} onChange={e=>setValuationMonth(e.target.value)}>{['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'].map((m,i)=><option key={m} value={m}>{i+1} 月</option>)}</select></label>}
          {recipe ? <PreCoupon value={recipePreCoupon(recipe,book.products,valuationMonth)} label="每套"/> : offer?.preCoupon && <PreCoupon value={historicalPreCoupon(offer.preCoupon)} label="历史版本"/>}
          {!recipe && offer?.preCouponByGroup?.map((g,i)=><PreCoupon key={i} label={g.label} value={historicalPreCoupon(g)}/>)}
          <div className="history-scroll"><table aria-label="机制组件"><thead><tr>{['组件 / 编码','用途','活动 / 占比','件 / 套'].map(v=><th key={v}>{v}</th>)}</tr></thead><tbody>
            {parts.map((p,i)=><tr key={i}><th>{p.name||'待匹配'}<small>{p.code||p.sku}</small></th><td>{p.role||'待确认'}</td><td>{p.period||'—'}<small>{p.share}</small></td><td>{p.qty==null?'待确认':formatUnits(Number(p.qty))}</td></tr>)}</tbody></table></div></>}
        {offer && <small>{archive.books.find(b=>b.id===offer.workbookId)?.title} · {offer.address}</small>}</article> : <p>暂无匹配机制。</p>}
    </div></section>
}
