import { months } from './model.js'
import { monthlyBudgets, workingYear } from './monthly-budget.js'
import { formatUnits } from './unit-count.js'
import React, { useState } from 'react'
import { channels, eligible, planPrice } from './workbench-1125'
import { campaignCoverage, channelNames, refreshedSchedules, inspectActivity, newActivity, newAllocation, newWave, scenarios, splitPeriods, updateActivity } from './activity-planning'
import { amountText } from './BudgetAllocation'
import { overviewPeriodCell } from './monthly-overview'
import './monthly-overview-layout.css'
import { ActivityScheduleOverview } from './ActivityScheduleOverview'
import './activity-schedule.css'

const readNumber = text => text === '' ? null : Number(text)
function allocationChoices(book, channel) {
  return [
    ['机制', 'bundle', book.recipes.filter(r => r.channel === channel || r.channel === '通用')],
    ['单品', 'single', book.products.filter(p => eligible(p).includes('FG'))],
  ]
}

function WaveMonthlyMechanisms({ book, wave, preview }) {
  return <div className="campaign-month-results" aria-label="当前活动机制逐月拆解">
    <header><div><h4>机制销售按月展开</h4><p>活动内 MOB 由人填写；月度 MOB 为活动占比 × 活动内 MOB，占本渠道、该场景月目标的比例。</p></div></header>
    {preview.periods.map(p=><section key={p.period} className="campaign-month-result">
      <div className="campaign-month-caption"><strong>{p.period}</strong><span>{channelNames[wave.channel]} · {scenarios[wave.scenario]}</span><span>本活动该月目标 {amountText(p.target)} 千元</span></div>
      <div className="planner-scroll"><table className="campaign-month-mechanisms" aria-label={p.period+' 机制销售拆解'}><thead><tr><th>商品或机制</th><th>活动内 MOB</th><th>月度 MOB</th><th>该月销售额（千元）</th><th>该月销售件／套</th></tr></thead>
        <tbody>{wave.allocations.map((a,i)=>{
          const share=a.mode==='mob' && Number.isFinite(a.value)?a.value:null
          const monthlyMob=Number.isFinite(p.monthShare)&&share!=null?p.monthShare*share/100:null
          const amount=p.target!=null&&share!=null?p.target*share/100:null
          const price=planPrice(book,a)
          const units=amount!=null&&price>0?amount*1000/price:null
          return <tr key={a.id}><th>{preview.items[i].name}</th><td>{share==null?'—':amountText(share)+'%'}</td><td>{monthlyMob==null?'—':amountText(monthlyMob)+'%'}</td><td>{amountText(amount)}</td><td>{formatUnits(units)}</td></tr>
        })}</tbody></table></div>
    </section>)}
  </div>
}

export function ActivityPlanning(props) {
  const [editing,setEditing]=useState(null)
  return editing?<ActivityEditor {...props} initialActivity={editing} onBack={()=>setEditing(null)} />:<ActivityScheduleOverview {...props} editActivity={setEditing} />
}

function ActivityEditor({ book, year, baseYear=workingYear(book), month, save, conflict, goMonthly, initialActivity, onBack }) {
  const saved = book.activityPlans || []
  const [draft, setDraft] = useState(() => {
    if(initialActivity)return initialActivity
    const period=year+'-'+String(months.indexOf(month)+1).padStart(2,'0')
    const inMonth=a=>a.allocationMode==='campaign-share'&&a.start.slice(0,7)<=period&&a.end.slice(0,7)>=period
    return saved.find(a=>inMonth(a)&&a.published&&a.waves.some(w=>w.scenario==='base')) ??
      saved.find(inMonth) ?? saved.find(a=>a.allocationMode==='campaign-share'&&a.start.slice(0,4)===String(year)) ??
      saved.find(a=>a.allocationMode==='campaign-share') ?? newActivity(year, month)
  })
  const [message, tell] = useState('')
  const [scenarioFilter,setScenarioFilter]=useState('all')
  const visibleSaved=saved.filter(a=>scenarioFilter==='all'||a.waves.some(w=>w.scenario===scenarioFilter))
  const check = inspectActivity(book, draft,baseYear)
  const byShare=draft.allocationMode==='campaign-share'
  const coverage=campaignCoverage(book,year,baseYear)
  const annualCoverage=channels.flatMap(channel=>Object.keys(scenarios).map(scenario=>{
    const groups=Object.values(coverage).flat().filter(g=>g.channel===channel&&g.scenario===scenario)
    const uncovered=[]
    for(const span of groups.flatMap(g=>g.uncovered)) {
      const previous=uncovered.at(-1)
      if(previous && Date.parse(span.start)-Date.parse(previous.end)===86400000) previous.end=span.end
      else uncovered.push({...span})
    }
    return {channel,scenario,days:groups.reduce((t,g)=>t+g.coverageDays,0),yearDays:groups.reduce((t,g)=>t+g.monthDays,0),uncovered,overlaps:groups.reduce((t,g)=>t+g.overlaps,0)}
  }))
  const entry = saved.find(item => item.id === draft.id)
  const publishedFirstBlock=entry?.published?.allocationMode==='campaign-share'?refreshedSchedules({...book,activityPlans:[entry]},baseYear)[0]?.blocks[0]:entry?.published?.blocks?.[0]
  const edit = change => { setDraft({ ...draft, ...change }); tell('') }
  function updateWave(id, change) {
    edit({ waves: draft.waves.map(w => {if(w.id!==id)return w; const next={...w,...change}; if(change.start!=null||change.end!=null) next.monthShares=Object.fromEntries(Object.entries(next.monthShares||{}).filter(([p])=>splitPeriods(next.start,next.end).some(x=>x.period===p))); return next}) })
  }
  function changeDate(field, next) {
    edit({ [field]: next, waves: draft.waves.map(w => w[field] === draft[field] ?
      { ...w, [field]: next, splits: undefined,monthShares:Object.fromEntries(Object.entries(w.monthShares||{}).filter(([p])=>splitPeriods(field==='start'?next:w.start,field==='end'?next:w.end).some(x=>x.period===p))) } : w) })
  }
  function select(activity) { setDraft(activity); tell('') }
  function persist(action) {
    try {
      const next = updateActivity(book, draft, action, new Date().toISOString(),baseYear)
      if (!save(next, false)) return
      setDraft(next.activityPlans.find(item => item.id === draft.id))
      tell(action === 'publish' ? byShare ? '已按月目标 × 活动占比 × 活动内 MOB 更新月度需求' : '旧版活动已按原口径更新' :
        action === 'withdraw' ? '已撤回计入，活动草稿保留' : '已保存活动草稿')
    } catch (e) { tell(e.message) }
  }
  return <section className="planner-panel activity-editor-panel" aria-label="编辑活动与主推MOB">
    <div className="activity-edit-return"><button type="button" onClick={onBack}>← 返回活动总览</button><span>修改后需保存草稿或发布；返回不会自动保存。</span></div>
    <header><div><h2>编辑活动</h2><p>承接上方月度最终 TGT，填写活动占比和活动内机制 MOB，查看每个机制在各月的销售额、件／套和月度 MOB。活动分配不会增加月度 TGT。</p></div>
      <div className="planner-buttons">{saved.length > 0 && <select aria-label="选择已保存活动" value={entry?.id || ''}
        onChange={e => select(saved.find(a => a.id === e.target.value))}>
        {!entry && <option value="">新活动</option>}{visibleSaved.map((a,i) => <option key={a.id} value={a.id}>{a.name || '活动草稿 ' + (i+1)}</option>)}</select>}
        <button onClick={() => select(newActivity(year, month))}>新增活动</button></div></header>
    <div className="campaign-scenario-switch" role="group" aria-label="活动预算场景">
      {['all','base','extra'].map(s=><button key={s} type="button" aria-pressed={scenarioFilter===s} onClick={()=>{
        setScenarioFilter(s)
        const candidates=saved.filter(a=>s==='all'||a.waves.some(w=>w.scenario===s))
        const candidate=candidates.find(a=>a.start.slice(5,7)===String(['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'].indexOf(month)+1).padStart(2,'0'))||candidates[0]
        if(candidate)select(candidate)
      }}>{s==='all'?'全部活动':s==='base'?'Base 拆解':'Extra 人工分配'}</button>)}
      <small>BB 仅用于 Base；Extra 保留独立活动和空白占比，由人填写。</small>
    </div>
    <details className="campaign-coverage"><summary>全年活动覆盖与分配检查（{year}）</summary>
      <p>各渠道和场景独立覆盖全年；缺日期或占比时可继续保存，缺口不会自动分配给旧机制。</p>
      <div className="campaign-annual-coverage" aria-label="全年渠道日期覆盖">
        {annualCoverage.map(g=><details key={g.channel+g.scenario}><summary>{channelNames[g.channel]} · {scenarios[g.scenario]}　已覆盖 {g.days}/{g.yearDays} 天{g.overlaps>0?' · 重叠 '+g.overlaps+' 天':''}</summary>
          {g.uncovered.length>0?<div><b>待补活动日期</b>{g.uncovered.map(p=><small key={p.start}>{p.start} 至 {p.end}</small>)}</div>:<small>全年日期已覆盖</small>}
        </details>)}
      </div>
      <div className="planner-scroll"><table><thead><tr><th>月份</th>{channels.map(c=><th key={c}>{channelNames[c]}</th>)}</tr></thead>
      <tbody>{Object.entries(coverage).map(([m,gs],i)=><tr key={m}><th>{i+1} 月</th>{channels.map(c=><td key={c}>{gs.filter(g=>g.channel===c).map(g=><small key={g.scenario} title={g.uncovered.length?'待补日期：'+g.uncovered.map(p=>p.start+' 至 '+p.end).join('；'):'全月日期已覆盖'}>{scenarios[g.scenario]}：{amountText(g.shareTotal)}% · {g.coverageDays}/{g.monthDays} 天{g.overlaps>0?' · 重叠 '+g.overlaps+' 天':''}</small>)}</td>)}</tr>)}</tbody></table></div></details>
    <div className="planner-fields">
      <label>分配逻辑<select aria-label="活动分配逻辑" value={byShare?'campaign-share':'legacy'} onChange={e=>edit({allocationMode:e.target.value==='campaign-share'?'campaign-share':undefined})}><option value="campaign-share">月目标 × 活动占比</option><option value="legacy">保留旧版金额拆分</option></select></label>
      <label>活动名称<input aria-label="活动名称" placeholder="填写活动名称" value={draft.name} onChange={e => edit({ name:e.target.value })}/></label>
      <label>活动开始<input aria-label="活动开始" type="date" value={draft.start} onChange={e => changeDate('start',e.target.value)}/></label>
      <label>活动结束<input aria-label="活动结束" type="date" value={draft.end} onChange={e => changeDate('end',e.target.value)}/></label>
      {!byShare && <label>活动总目标（千元）<input type="number" min="0" step="any" placeholder="选填" value={draft.target ?? ''}
        onChange={e => edit({ target:readNumber(e.target.value) })}/></label>}</div>
    {!byShare && <div className="planner-splits"><b>已分配给波段　{amountText(check.budget.assigned)} 千元</b>
      <span>剩余　{amountText(check.budget.remaining)} 千元</span>
      {check.budget.missing > 0 && <small>{check.budget.missing} 个波段待填目标</small>}
      {check.budget.over && <strong role="alert">波段目标超出活动总目标 {amountText(-check.budget.remaining)} 千元</strong>}</div>}
    {draft.waves.map((wave, wi) => {
      const preview = check.waves[wi]
      const set = change => updateWave(wave.id, change)
      const editAllocation = (id, change) => set({ allocations: wave.allocations.map(a => a.id === id ? {...a,...change} : a) })
      return <section key={wave.id} className="planner-wave"><header><h3>波段 {wi+1}</h3>
        {draft.waves.length > 1 && <button onClick={() => edit({ waves: draft.waves.filter(w => w.id !== wave.id) })}>移除此波段</button>}</header>
        <div className="planner-fields">
          <label>波段名称<input aria-label={'波段名称 '+(wi+1)} placeholder={'波段 '+(wi+1)} value={wave.name} onChange={e=>set({name:e.target.value})}/></label>
          <label>起始日<input type="date" value={wave.start} onChange={e=>set({start:e.target.value,splits:undefined})}/></label>
          <label>结束日<input type="date" value={wave.end} onChange={e=>set({end:e.target.value,splits:undefined})}/></label>
          <label>渠道<select value={wave.channel} onChange={e=>set({channel:e.target.value})}>{channels.map(c=><option key={c} value={c}>{channelNames[c]}</option>)}</select></label>
          <label>预算场景<select value={wave.scenario} onChange={e=>set({scenario:e.target.value})}>{Object.entries(scenarios).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
          {!byShare && <label>目标（千元）<input type="number" min="0" step="any" value={wave.target ?? ''} onChange={e=>set({target:readNumber(e.target.value)})}/></label>}</div>
        {byShare && <div className="campaign-month-target-block">
          <h4>从月度 TGT 分配到本活动</h4><p>{channelNames[wave.channel]} · {scenarios[wave.scenario]}　月度渠道 TGT × 本活动占比 = 本活动该月销售目标。跨月分别填写占比。</p>
          <div className="planner-scroll"><table className="campaign-month-targets" aria-label="本活动承接的月度目标"><thead><tr><th>月份</th><th>渠道月 TGT（千元）</th><th>本活动占比（人工）</th><th>本活动该月销售目标（千元）</th></tr></thead>
            <tbody>{preview.periods.map(p=>{
              const target=monthlyBudgets(book,Number(p.period.slice(0,4)),baseYear)?.[p.month]?.[wave.channel]?.[wave.scenario]
              return <tr key={p.period}><th>{p.period}</th><td>{amountText(target)}</td><td><div className="campaign-share-input"><input aria-label={p.period+' 活动占比 '+(wi+1)} type="number" min="0" max="100" step="any" placeholder="待填" value={wave.monthShares?.[p.period]??''} onChange={e=>set({monthShares:{...wave.monthShares,[p.period]:readNumber(e.target.value)}})}/><span>%</span></div></td><td><b>{amountText(p.target)}</b></td></tr>
            })}</tbody></table></div>
        </div>}
        <div className="planner-scroll"><table><thead><tr><th>主推品 / 绑定机制</th>{!byShare&&<th>分配方式</th>}<th>{byShare?'活动内 MOB（人工）':'分配值'}</th><th>{byShare?'活动合计销售额（千元）':'金额（千元）'}</th><th>{byShare?'活动合计件／套':'预计件／套'}</th><th></th></tr></thead><tbody>
          {wave.allocations.map((a,ai) => <tr key={a.id}><td><div className="campaign-editor-product"><strong>{a.kind==='source'?a.sourceName:preview.items[ai].name}</strong>{a.kind==='source'&&<small>{a.sourceChannel||'来源未标'} · 原件售价 {amountText(a.sourceRsp)} 元</small>}</div><span className="campaign-binding-label">{a.kind==='source'?'绑定赠品 / SKU 机制':'选品'}</span><select aria-label={'选择商品或机制 '+(wi+1)+'-'+(ai+1)} value={a.ref ? (a.kind==='source'?'bundle':a.kind) + '/' + a.ref : ''}
            onChange={e=>{const value=e.target.value, i=value.indexOf('/'); editAllocation(a.id,a.kind==='source'?{ref:value?value.slice(i+1):''}:value ? {kind:value.slice(0,i),ref:value.slice(i+1)} : {kind:'bundle',ref:''})}}>
            <option value="">{a.kind==='source'?'选择匹配机制（销售金额按源主推品计算）':'选择商品或机制'}</option>{allocationChoices(book,wave.channel).filter(([,kind])=>a.kind!=='source'||kind==='bundle').map(([name,kind,items])=><optgroup key={kind} label={name}>{items.map(item=><option key={item.id} value={kind+'/'+item.id}>{item.shortName || item.name}</option>)}</optgroup>)}</select>{a.kind==='source'&&<small title={a.sourceMobPercent!=null?'原表'+(a.sourceChannel||'来源')+'内 MOB '+a.sourceMobPercent+'%':undefined}>{!a.ref?'尚未绑定；销售预估不受影响，SKU需求待核':'已选择机制，发布前核对SKU适用性'}</small>}</td>
            {!byShare&&<td><select aria-label="分配方式" value={a.mode} onChange={e=>editAllocation(a.id,{mode:e.target.value, value:null})}><option value="mob">MOB %</option><option value="amount">金额（千元）</option></select></td>}
            <td><input aria-label="分配值" type="number" min="0" step="any" value={a.value ?? ''} onChange={e=>editAllocation(a.id,{value:readNumber(e.target.value)})}/></td>
            <td>{amountText(preview.items[ai].amount)}</td><td>{formatUnits(preview.items[ai].units)}</td>
            <td>{wave.allocations.length>1 && <button onClick={()=>set({allocations:wave.allocations.filter(v=>v.id!==a.id)})}>移除</button>}</td>
          </tr>)}</tbody></table></div>
        <div className="planner-footer"><button onClick={()=>set({allocations:[...wave.allocations,newAllocation()]})}>添加商品或机制</button>
          <b>{byShare?'活动合计待分配':'待分配'}　{amountText(preview.target == null ? null : preview.target-preview.allocated)} 千元</b></div>
        {byShare && <details className="campaign-editor-calculations"><summary>逐月计算核对</summary><WaveMonthlyMechanisms book={book} wave={wave} preview={preview} /></details>}
        {!byShare && preview.periods.length > 0 && <div className="planner-splits"><strong>归入自然月</strong>
          {preview.periods.map(p=><label key={p.period}>{p.period}（{p.days} 天）
            {wave.splits ? <input aria-label={p.period+' 归月比例'} type="number" min="0" max="100" step="any" value={wave.splits[p.period] ?? ''}
              onChange={e=>set({splits:{...wave.splits,[p.period]:readNumber(e.target.value)}})}/> : <b>{amountText(p.share)}</b>}%
            <small> · {amountText(p.share == null ? null : preview.allocated*p.share/100)} 千元</small></label>)}
          {preview.periods.length > 1 && <button onClick={()=>set({splits:wave.splits ? undefined : Object.fromEntries(preview.periods.map(p=>[p.period,p.share]))})}>
            {wave.splits ? '恢复按自然日' : '手动调整比例'}</button>}</div>}
      </section>
    })}
    <button onClick={()=>edit({waves:[...draft.waves,newWave(draft.start,draft.end)]})}>添加波段</button>
    <div className="planner-publish"><div><b>{entry?.published?.mode==='monthly-budget' ? '已占用月预算' : entry?.published ? '旧版活动待复核' : '仅草稿'}</b>
      <p>{byShare ? "每月活动占比合计应为 100%，每个波段内商品／机制 MOB 合计为 100%。未覆盖日期与剩余占比保留为缺口；保存草稿不会影响已发布结果。达播场次按日期承接所在活动目标。" : "此为旧版金额拆分；切换到活动占比后需填写每个相交月份的占比。"}</p></div>
      <div className="planner-buttons"><button disabled={conflict} onClick={()=>persist('draft')}>保存活动草稿</button>
        <button className="primary" disabled={conflict} onClick={()=>persist('publish')}>
          {entry?.published?.mode==='monthly-budget' ? '更新月内分配' : '计入月度需求'}</button>
        {entry?.published?.mode==='monthly-budget' && <><button disabled={!publishedFirstBlock} onClick={()=>goMonthly(publishedFirstBlock)}>查看分月明细</button>
          <button disabled={conflict} onClick={()=>persist('withdraw')}>撤回计入</button></>}</div></div>
    {check.errors.length>0 && <div className="planner-note"><b>待完成</b><ul>{check.errors.slice(0,8).map((error,i)=><li key={i}>{error}</li>)}</ul>{check.errors.length>8&&<small>另有 {check.errors.length-8} 项，可补齐输入后继续核对。</small>}</div>}
    {message && <p role="status">{message}</p>}
  </section>
}

export function MonthlyActivityRecords({ book, period, effective, groups }) {
  const timeline = new Map()
  for (const b of effective) {
    if (!b.periodStart) continue
    const key = [b.channel,b.scenario,b.periodStart,b.periodEnd,b.activityId,b.waveId,b.kolSessionId].join('/')
    const entry = timeline.get(key) || { ...b, amount:null }
    if (Number.isFinite(b.nso)) entry.amount=(entry.amount ?? 0)+b.nso/1000
    timeline.set(key,entry)
  }
  const drafts = (book.activityPlans || []).flatMap(a=>a.waves.flatMap((w,i)=>{
    const p=inspectActivity(book,{...a,waves:[w]}).waves[0].periods.find(p=>p.period===period)
    return p ? [{id:a.id+w.id,name:(a.name||'未命名活动')+' · '+(w.name||'波段 '+(i+1)),channel:w.channel,
      scenario:w.scenario,start:p.start,end:p.end,amount:a.allocationMode==='campaign-share'?p.target:w.target==null || p.share==null ? null : w.target*p.share/100}] : []
  })).sort((a,b)=>a.start.localeCompare(b.start))
  const year=Number(period.slice(0,4)),month=months[Number(period.slice(5))-1]
  const budget=monthlyBudgets(book,year,workingYear(book))?.[month]
  const periodType=book.periodTypesByYear?.[year]?.[month]
  const isActual=String(periodType).toLowerCase()==='act'
  const summaries=['Store','Makeup','KOL'].map(channel=>{
    const target=overviewPeriodCell(budget,[],channel,'ttl','tgt',false,{periodType,
      actuals:book.actualByYear?.[year]?.[month],reported:book.reportedByYear?.[year]?.[month]}).value
    const numbers=effective.filter(b=>b.channel===channel&&Number.isFinite(b.nso)).map(b=>b.nso/1000)
    const allocated=isActual?null:numbers.length?numbers.reduce((a,b)=>a+b,0):target===0?0:null
    const remaining=isActual||target==null?null:target-(allocated??0)
    return {channel,target,allocated,remaining}
  })
  const issues=groups.flatMap(g=>g.issues||[])
  return <section className="month-demand-overview" aria-label="当月需求概览">
    <div className="month-overview-heading"><strong>当月概览</strong><span>{period} · 千元{isActual?' · Act 实际月':''}</span></div>
    <div className="month-channel-overview">{summaries.map(item=><article key={item.channel}>
      <h3>{channelNames[item.channel]}</h3><dl>
        <div><dt>{isActual?'已发生实际':'月度目标'}</dt><dd>{amountText(item.target)}</dd></div>
        <div><dt>已分配</dt><dd>{amountText(item.allocated)}</dd></div>
        <div><dt>{isActual?'活动不适用':'待拆金额'}</dt><dd>{amountText(item.remaining)}</dd></div>
      </dl></article>)}</div>
    <div className="month-overview-secondary">
      {timeline.size>0&&<details className="month-timeline-details"><summary>活动波段明细 · {timeline.size} 段</summary>
        <div className="month-overview-scroll"><table aria-label="当月活动波段明细"><thead><tr><th>日期</th><th>活动 / 阶段</th><th>渠道 · 场景</th><th>已分配 · 千元</th></tr></thead>
          <tbody>{[...timeline].map(([id,b])=><tr key={id}><td>{b.periodStart} 至 {b.periodEnd}</td>
            <th scope="row">{b.kolSessionId ? b.creator+' · 达人场次' : b.activityId ? b.activityName+' · '+b.waveName : '常规'}</th>
            <td>{channelNames[b.channel]} · {scenarios[b.scenario]}</td><td>{amountText(b.amount)}</td></tr>)}</tbody>
        </table></div>
        {groups.length>0&&<div className="month-scenario-notes">{groups.map(g=><p key={g.channel+g.scenario}>
          {channelNames[g.channel]} · {scenarios[g.scenario]}：月目标 {amountText(g.budget)}，已占用 {amountText(g.reserved)}，待拆 {amountText(g.unassigned??g.remaining)}
          {g.mode==='campaign-share'&&' · 日期覆盖 '+g.coverageDays+'/'+g.monthDays+' 天'}
        </p>)}</div>}
      </details>}
      {drafts.length>0&&<details className="month-draft-details"><summary>活动草稿核对 · {drafts.length} 个波段{issues.length?' · '+issues.length+' 项待核对':''}</summary>
        <ul>{drafts.map(w=><li key={w.id}><strong>{w.name}</strong><span>{w.start} 至 {w.end} · {channelNames[w.channel]} {scenarios[w.scenario]} · {amountText(w.amount)} 千元</span></li>)}</ul>
        {issues.length>0&&<ul>{issues.map((issue,i)=><li key={i}>{issue}</li>)}</ul>}
      </details>}
    </div>
  </section>
}
