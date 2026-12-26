import { fmt, pct, validDate, type Bar, type Snapshot, type Stock } from './data.ts'

export const boards = {up:'上櫃漲幅', down:'上櫃跌幅', amount:'上櫃成交額'}
export type Board = keyof typeof boards
export type Focus = Partial<Record<Board,{day:string,rows:[string,number][]}>> & {
  activity?:{day:string,millions:number[]}
}
export interface Reports {
  markets:Record<string,{day:string,bars:Record<string,number[]>,moves?:Record<string,number>}>
  focus?:Focus
}
export type Tag = {label:string, detail:string, date:string, tone:'up'|'down'|'info'|'quiet'}
export type Signal = {code:string, day:string, close:number, change?:number, volume:number,
  ratio?:number, tags:Tag[], strong:boolean}
export const rule='當日漲幅 ≥ 3%、收盤高於 20 日均線、成交量 ≥ 1,000 張，且達前 5 日均量的 1.5 倍。'
export const boardKeys=Object.keys(boards) as Board[]

export function readChange(report:Reports, market:string, code:string, bar?:Bar) {
  const source=report.markets[market]
  if (!bar || !source || source.day!==bar[0] || source.bars[code]?.[3]!==bar[4]) return undefined
  const n=source.moves?.[code]
  return n!=null && Number.isFinite(n) && n > -1 && n<=100 ? n : undefined
}

export function screen(snapshot:Snapshot, report:Reports, series:(code:string,s:Stock)=>Bar[]) {
  const signals=new Map<string,Signal>()
  const strong:Signal[]=[]
  const dates=new Set(snapshot.calendar)
  for (const source of Object.values(report.markets)) if (validDate(source.day)) dates.add(source.day)
  const calendar=[...dates].sort()
  const day=calendar.at(-1)??snapshot.day
  const last20=calendar.slice(-20)
  const focus=report.focus??{}
  const events=new Map<string,Map<string,Snapshot['events'][number]>>()
  for (const e of snapshot.events) {
    if (e.date>day || !last20.length || e.date<last20[0]) continue
    const map=events.get(e.code)??new Map<string,Snapshot['events'][number]>()
    const prev=map.get(e.kind)
    if (!prev || e.date+e.time>prev.date+prev.time) map.set(e.kind,e)
    events.set(e.code,map)
  }
  const ranks=new Map<string,Tag[]>()
  for (const key of boardKeys) {
    const board=focus[key]
    if (!board || board.day!==day) continue
    board.rows.forEach(([id,val],i)=>{
      const list=ranks.get(id)??[]
      const detail=boards[key]+'排行第 '+(i+1)+' 名'+(key==='amount'?'':'，漲跌幅 '+pct(val/100))
      list.push({label:boards[key]+'榜',detail,date:day,tone:key==='amount'?'info':key})
      ranks.set(id,list)
    })
  }
  for (const [code,stock] of Object.entries(snapshot.stocks)) {
    const bars=series(code,stock)
    const last=bars.at(-1)
    const tags:Tag[]=[]
    const tag=(label:string,detail:string,tone:Tag['tone']='info',date=day)=>tags.push({label,detail,tone,date})
    const change=readChange(report,stock.market,code,last)
    const s:Signal={code,day:last?.[0]??'',close:last?.[4]??0,volume:last?.[5]??0,change,tags,strong:false}
    signals.set(code,s)
    if (!last || last[0]!==day) {
      tag(last?'日 K 較早':'缺日 K',last?'最近收盤 '+fmt(s.close)+' 元，未納入 '+day+' 強勢股。':'尚無可用的日 K。','quiet',last?.[0]??'無資料')
      continue
    }
    const recent=bars.slice(-20)
    const continuous=(n:number)=>recent.length>=n && last20.length>=n &&
      recent.slice(-n).every((bar,i)=>bar[0]===last20[last20.length-n+i])
    const ma=continuous(20)?recent.reduce((sum,b)=>sum+b[4],0)/20:undefined
    const prior=continuous(6)?recent.slice(-6,-1).reduce((sum,b)=>sum+b[5],0)/5:0
    const ratio=prior>0?s.volume/prior:undefined
    s.ratio=ratio
    const volumeInfo='成交 '+fmt(s.volume/1000,1)+' 張，前 5 日均量 '+fmt(prior/1000,1)+' 張，量比 '+fmt(ratio)+' 倍。'
    if (ma!=null && s.close>ma && change!=null && change>=0.03 && s.volume>=1e6 && ratio!=null && ratio>=1.5) {
      s.strong=true
      strong.push(s)
      tag('強勢股',rule+' 本檔 '+pct(change)+'，收盤 '+fmt(s.close)+' 元，均線 '+fmt(ma)+' 元。'+volumeInfo,'up')
    }
    if (stock.market==='上櫃') tags.push(...(ranks.get(code)??[]))
    if (ma!=null) {
      const prices=recent.slice(0,-1).map(b=>b[4])
      if (s.close>Math.max(...prices)) tag('20 日新高','收盤 '+fmt(s.close)+' 元，高於前 19 日最高收盤 '+fmt(Math.max(...prices))+' 元。','up')
      if (s.close<Math.min(...prices)) tag('20 日新低','收盤 '+fmt(s.close)+' 元，低於前 19 日最低收盤 '+fmt(Math.min(...prices))+' 元。','down')
    }
    if (ratio!=null && (ratio>=1.5 || ratio<=0.6)) tag(ratio>=1.5?'放量':'量縮',volumeInfo+(ratio>=1.5?'門檻為 1.5 倍以上。':'門檻為 0.6 倍以下。'))
    for (const [kind,event] of events.get(code)??[]) {
      const cb=kind==='cb'
      tag(cb?'CB 決議':'庫藏股決議','近 20 個交易日內公告「'+event.title+'」。實際執行進度請核對公告。','info',event.date)
    }
    const priorWeek=stock.owners?.at(-2), week=stock.owners?.at(-1)
    if (priorWeek && week && week[0]<=day && priorWeek[0]<week[0] && priorWeek[3]>0 && week[3]>0 &&
        Date.parse(day)-Date.parse(week[0])<=14*86400000 && Date.parse(week[0])-Date.parse(priorWeek[0])<=10*86400000) {
      const start=priorWeek[1]/priorWeek[3],end=week[1]/week[3]
      if (Math.abs(end-start)>=0.005) tag(end>start?'大戶占比升':'大戶占比降',
        '集保逾 400 張持股占比由 '+priorWeek[0]+' 的 '+pct(start).replace('+','')+' 變為 '+pct(end).replace('+','')+'，變動達 0.5 個百分點。','info',week[0])
    }
    if (ma!=null) tag(s.close>ma?'月線上':s.close<ma?'月線下':'月線持平','收盤 '+fmt(s.close)+' 元，含當日的 20 日收盤均價 '+fmt(ma,3)+' 元。',s.close>ma?'up':s.close<ma?'down':'quiet')
    else tag('歷史不足','收盤 '+fmt(s.close)+' 元。缺少連續 20 個交易日的日 K，未計算月線。','quiet')
    if (change==null) tag('缺漲跌幅','缺少同日、同收盤價的有效漲跌資料，未納入強勢股。','quiet')
    else tag(change>0?'收漲':change<0?'收跌':'平盤','收盤 '+fmt(s.close)+' 元，依交易所日報的漲跌價差回推參考價，漲跌幅 '+pct(change)+'。',change>0?'up':change<0?'down':'quiet')
  }
  strong.sort((a,b)=>b.change!-a.change! || b.ratio!-a.ratio! || a.code.localeCompare(b.code))
  const coverage=['上市','上櫃'].filter(m=>report.markets[m]?.day===day && Object.keys(report.markets[m].moves??{}).length)
  return {signals,strong,day,coverage,focus}
}
