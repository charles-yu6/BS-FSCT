import React, { useState } from 'react'
import { Dialog } from './controls'
import { months } from './model'
import { channelNames } from './activity-planning'
import { saveActualMonth } from './monthly-overview'
import './actuals-editor.css'

const channels=['TTL','KOL','Store','Makeup']
const fields=['base','extra','total']
const label={base:'Base 实际',extra:'Extra 实际',total:'TTL 实际'}
const show=value=>Number.isFinite(value)?value.toLocaleString('zh-CN',{maximumFractionDigits:2}):'—'
const numeric=value=>value!==''&&Number.isFinite(Number(value))?Number(value):null
const initial=(book,year,month)=>Object.fromEntries(channels.map(c=>[c,Object.fromEntries(fields.map(f=>[f,Number.isFinite(book.actualByYear?.[year]?.[month]?.[c]?.[f])?String(book.actualByYear[year][month][c][f]):'']))]))
const derivedTotal=row=>numeric(row.base)!=null&&numeric(row.extra)!=null?numeric(row.base)+numeric(row.extra):numeric(row.total)

export function ActualsEditor({book,year:initialYear,month:initialMonth,save,conflict,close,onSaved}) {
  const [year,setYear]=useState(initialYear),[month,setMonth]=useState(initialMonth)
  const [drafts,setDrafts]=useState({}),[modes,setModes]=useState({}),[marks,setMarks]=useState({}),[error,tell]=useState(''),[message,note]=useState('')
  const key=year+'/'+month
  const rows=drafts[key]||initial(book,year,month)
  const alreadyAct=String(book.periodTypesByYear?.[year]?.[month]).toLowerCase()==='act'
  const markAct=alreadyAct||Boolean(marks[key])
  const totals=['KOL','Store','Makeup'].map(c=>derivedTotal(rows[c]))
  const channelSum=totals.every(Number.isFinite)?totals.reduce((a,b)=>a+b,0):null
  const whole=derivedTotal(rows.TTL)
  const difference=whole!=null&&channelSum!=null?whole-channelSum:null
  const years=[...new Set([initialYear-1,initialYear,initialYear+1,year,...Object.keys(book.actualByYear||{}).map(Number),...Object.keys(book.periodTypesByYear||{}).map(Number)])].sort((a,b)=>a-b)
  function write(channel,field,text) {
    const next={...rows[channel],[field]:text}
    if(field!=='total'&&(numeric(next.base)==null||numeric(next.extra)==null))next.total=''
    setDrafts({...drafts,[key]:{...rows,[channel]:next}})
    tell('');note('')
  }
  function sumChannels() {
    if(channelSum==null)return
    const full={base:'',extra:'',total:String(channelSum)}
    for(const field of ['base','extra']) {
      const amounts=['KOL','Store','Makeup'].map(c=>numeric(rows[c][field]))
      if(amounts.every(Number.isFinite))full[field]=String(amounts.reduce((a,b)=>a+b,0))
    }
    setDrafts({...drafts,[key]:{...rows,TTL:full}})
    setModes({...modes,[key]:{...modes[key],TTL:numeric(full.base)!=null&&numeric(full.extra)!=null?'split':'direct'}})
    note('已按三渠道填入全店实际；未齐的分项保持空白，请核对后保存。');tell('')
  }
  function submit(event) {
    event.preventDefault();tell('')
    try {
      const values=Object.fromEntries(channels.map(c=>[c,Object.fromEntries(fields.map(f=>{
        const raw=rows[c][f]
        if(raw==='')return [f,null]
        const value=Number(raw)
        if(!Number.isFinite(value))throw Error((c==='TTL'?'全店':channelNames[c])+' '+label[f]+' 请输入有效数字')
        return [f,value]
      }))]))
      const next=saveActualMonth(book,{year,month,values,markAsAct:markAct},new Date().toISOString())
      if(!save(next,false)){tell('保存未成功，输入内容已保留。请核对页面保存冲突或错误后重试。');return}
      onSaved?.({year,month});close()
    } catch(cause){tell(cause.message)}
  }
  return <Dialog title="录入 / 修改实际" onClose={close} wide>
    <form className="actuals-editor" onSubmit={submit}>
      <p>实际金额独立记录，单位为千元；可填负数。空白表示未知，0 表示已确认实际为零。</p>
      <div className="actuals-period"><label>实际年份<select data-dialog-start aria-label="实际年份" value={year} onChange={e=>{setYear(Number(e.target.value));tell('');note('')}}>{years.map(y=><option key={y}>{y}</option>)}</select></label>
        <label>实际月份<select aria-label="实际月份" value={month} onChange={e=>{setMonth(e.target.value);tell('');note('')}}>{months.map((m,i)=><option key={m} value={m}>{i+1}月</option>)}</select></label>
        <span>{alreadyAct?'Act 实际月':'Est／未标记月份，可先记录月中实际'}</span></div>
      <div className="actuals-scroll"><table><thead><tr><th>业务</th>{fields.map(f=><th key={f}>{label[f]}</th>)}</tr></thead><tbody>
        {channels.map(c=>{const complete=numeric(rows[c].base)!=null&&numeric(rows[c].extra)!=null;return <tr key={c}>
          <th scope="row">{c==='TTL'?'全店合计':channelNames[c]}<select aria-label={(c==='TTL'?'全店':channelNames[c])+' 实际录入方式'} value={modes[key]?.[c]||'split'} onChange={e=>{
            const mode=e.target.value
            setModes({...modes,[key]:{...modes[key],[c]:mode}})
            if(mode==='direct')setDrafts({...drafts,[key]:{...rows,[c]:{base:'',extra:'',total:derivedTotal(rows[c])==null?'':String(derivedTotal(rows[c]))}}})
            tell('');note(mode==='direct'?'直接录 TTL 时，本行 Base 与 Extra 留空，不倒补分项。':'')
          }}><option value="split">分项合计 / 独立 TTL</option><option value="direct">直接录 TTL（分项留空）</option></select></th>
          {fields.map(f=><td key={f}>{f==='total'&&complete?<><output aria-label={(c==='TTL'?'全店':channelNames[c])+' TTL 实际自动合计'}>{show(derivedTotal(rows[c]))}</output><small>Base ＋ Extra</small></>:<input type="number" step="any" aria-label={(c==='TTL'?'全店':channelNames[c])+' '+label[f]} placeholder="未知" value={rows[c][f]} disabled={f!=='total'&&modes[key]?.[c]==='direct'} onChange={e=>write(c,f,e.target.value)} />}</td>)}
        </tr>})}
      </tbody></table></div>
      <p className="actuals-note">Base 与 Extra 都已填写时，TTL 自动合计；分项不齐时，可单独填写 TTL，不倒补缺失分项。</p>
      <div className="actuals-reconcile"><div>三渠道 TTL 合计 <b>{show(channelSum)}</b> · 全店差额 <b>{show(difference)}</b><small>仅在全店与三渠道实际 TTL 均已知时对账；差额仅供核对。</small></div>
        <button type="button" onClick={sumChannels} disabled={channelSum==null}>按三渠道合计填全店</button></div>
      <p className="actuals-note">该按钮按已知三渠道填写全店；未齐的分项留空。全店实际也可独立手动填写。</p>
      <label className="actuals-close-month"><input type="checkbox" checked={markAct} disabled={alreadyAct} onChange={e=>setMarks({...marks,[key]:e.target.checked})}/>本月已结束，标记为 Act（停止按活动预估）</label>
      <p className="actuals-note">仅保存实际不会改变 Est 状态；现有 Act 状态保持不变。网页录入的来源和保存时间会一并记录。</p>
      {message&&<p role="status">{message}</p>}{error&&<p className="actuals-error" role="alert">{error}</p>}
      <footer><span>来源：网页录入 · 保存日期 {new Date().toLocaleDateString('zh-CN')}</span><div><button type="button" onClick={close}>取消</button><button type="submit" className="primary" disabled={conflict}>保存实际</button></div></footer>
      {conflict&&<p className="actuals-error" role="alert">当前存在保存冲突，输入内容已保留；请先处理页面冲突。</p>}
    </form>
  </Dialog>
}
