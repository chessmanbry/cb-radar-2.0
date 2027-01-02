import { type Bar, type Stock, validDate, fmt } from './data.ts'
import { type Reports } from './signals'
import { $, table, text } from './ui'

interface Rankings {
  day:string
  stocks:Record<string,{name:string;rank:number;firms:[number,string,number,number][]}>
}
interface Report extends Reports {
  brokers?:Rankings
}

export function publicCloses(onChange:()=>void, select:(id:string)=>void) {
  const latest = new Map<string,Bar>()
  let rankings:Rankings|undefined
  const reports:Reports={markets:{},focus:{}}
  let checked=0, busy=false
  const picker=$('rank-stock') as HTMLSelectElement
  function show(code:string) {
    const block=$('rank-table')
    block.replaceChildren()
    if (!rankings) return
    const group=rankings.stocks[code]
    picker.value=group?code:''
    if (!group) {
      text(block,'small','目前個股不在當期榜單，請從上方選擇熱門上櫃股。')
      return
    }
    table(block,['排名','證券商','總買量','總賣量','買賣差額'],
      group.firms.map(([rank,name,buy,sell])=>[String(rank),name,fmt(buy,0),fmt(sell,0),fmt(buy-sell,0)]),4)
  }
  picker.onchange=()=>{if (picker.value) select(picker.value)}
  async function update(stocks:Record<string,Stock>) {
    if (busy || document.hidden || Date.now()-checked<60000) return
    busy=true
    try {
      const response=await fetch('./quotes.json',{cache:'no-cache',credentials:'omit',signal:AbortSignal.timeout(15000)})
      if (!response.ok) return
      const report:Report=await response.json()
      let changed=false
      const today=new Date(Date.now()+8*3600000).toISOString().slice(0,10)
      for (const [market,source] of Object.entries(report.markets)) {
        const {day,bars}=source
        if (!['上市','上櫃'].includes(market) || !validDate(day) || day>today ||
            day<(reports.markets[market]?.day??'') || !bars || Object.keys(bars).length<600) continue
        if (JSON.stringify(source)!==JSON.stringify(reports.markets[market])) {
          reports.markets[market]=source
          changed=true
        }
        for (const [id,v] of Object.entries(bars)) {
          const stock=stocks[id]
          if (!stock || stock.market!==market || day <= (stock.bars.at(-1)?.[0]??'') ||
              day < (latest.get(id)?.[0]??'') || !Array.isArray(v) || v.length!==5 ||
              !v.every(x=>Number.isFinite(x)&&x>0)) continue
          const [o,h,l,c,volume]=v
          if (l>Math.min(o,c)||h<Math.max(o,c)||!Number.isSafeInteger(volume)) continue
          const bar:Bar=[day,o,h,l,c,volume]
          if (String(latest.get(id))!==String(bar)) {latest.set(id,bar);changed=true}
        }
      }
      for (const key of ['up','down','amount','activity'] as const) {
        const item=report.focus?.[key]
        const prior=reports.focus?.[key]
        if (!item || !validDate(item.day) || item.day>today || item.day<(prior?.day??'') ||
            JSON.stringify(item)===JSON.stringify(prior)) continue
        reports.focus={...reports.focus,[key]:item}
        changed=true
      }
      if (report.brokers && validDate(report.brokers.day) && report.brokers.day>=(rankings?.day??'') &&
          JSON.stringify(rankings)!==JSON.stringify(report.brokers)) {
        rankings=report.brokers
        const options=Object.entries(rankings.stocks).filter(([id])=>Object.hasOwn(stocks,id)).sort((a,b)=>a[1].rank-b[1].rank)
        $('ranking').hidden=false
        $('rank-date').textContent=rankings.day
        picker.replaceChildren(new Option('切換至榜上個股',''),...options.map(([id,s])=>new Option(s.rank+'　'+id+' '+s.name,id)))
        changed=true
      }
      checked=Date.now()
      if (changed) onChange()
    } catch { /* A failed refresh leaves the visible source date unchanged. */ }
    finally {busy=false}
  }
  function series(id:string,stock:Stock):Bar[] {
    const last=latest.get(id)
    return last && last[0]>(stock.bars.at(-1)?.[0]??'') ? [...stock.bars,last] : stock.bars
  }
  return {show,update,series,reports}
}
