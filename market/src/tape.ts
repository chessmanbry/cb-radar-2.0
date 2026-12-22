import type { Bar } from './data.ts'
import { sessionMinute, taipeiDay } from './minute-model.ts'

export type Tape = {
  polled?:boolean; dayBar?:Bar; symbol:string; price:number; timestamp:number; change:number|null
  bid:number|null; ask:number|null; unclassified:number|null
}
export function quoteDay(now:number) {
  const day = new Date(now + 8*3600000).getUTCDay()
  return day>0 && day<6 && sessionMinute(now)>=540
}
export function sessionOpen(now:number) {
  return quoteDay(now) && sessionMinute(now)<810
}
export function isLive(t:Tape,now=Date.now()) {
  return sessionOpen(now) && t.timestamp<=now && now-t.timestamp<=120000 && taipeiDay(t.timestamp)===taipeiDay(now)
}
export function watchList(symbol:string, favorites:Iterable<string>) {
  return [...new Set([symbol,...favorites])].filter(id=>/^\d{4}$/.test(id)).slice(0,5)
}
function positive(n:unknown):n is number {
  return typeof n==='number' && Number.isFinite(n) && n>0
}
function size(n:unknown) {
  return typeof n==='number' && Number.isSafeInteger(n) && n>=0 ? n : null
}
export function parseQuote(raw:unknown,now=Date.now()):Tape|null {
  if (!raw || typeof raw!=='object') return null
  const q=raw as {symbol?:string;date?:string;isTrial?:boolean;referencePrice?:number;previousClose?:number;
    openPrice?:number; highPrice?:number; lowPrice?:number; closePrice?:number;closeTime?:number;lastTrade?:{price?:number;time?:number};
    total?:{tradeVolume?:number;tradeVolumeAtBid?:number;tradeVolumeAtAsk?:number}}
  if (typeof q.symbol!=='string' || !/^\d{4}$/.test(q.symbol) || q.isTrial || q.date!==taipeiDay(now)) return null
  const price=q.lastTrade?.price??q.closePrice
  const micros=q.lastTrade?.time??q.closeTime
  if (!positive(price) || !positive(micros) || !Number.isSafeInteger(micros)) return null
  const timestamp=Math.floor(micros/1000)
  if (timestamp>now || taipeiDay(timestamp)!==q.date || sessionMinute(timestamp)<540 || sessionMinute(timestamp)>810) return null
  const ref=q.referencePrice??q.previousClose
  const total=size(q.total?.tradeVolume)
  let bid=size(q.total?.tradeVolumeAtBid),ask=size(q.total?.tradeVolumeAtAsk)
  if (total===null || bid===null || ask===null || bid+ask>total) bid=ask=null
  const {openPrice:o,highPrice:h,lowPrice:l}=q
  const dayBar:Bar|undefined = sessionOpen(now) && positive(o) && positive(h) && positive(l) && l<=Math.min(o,price) &&
    h>=Math.max(o,price) && total && Number.isSafeInteger(total*1000)
    ? [q.date,o,h,l,price,total*1000] : undefined
  return {symbol:q.symbol,dayBar,price,timestamp,change:positive(ref)?price/ref-1:null,bid,ask,
    unclassified:total!==null && bid!==null && ask!==null?total-bid-ask:null}
}

// Wait for server acknowledgements before reusing a slot, including during rapid changes.
export function subscriptions(send:(event:string,data:Record<string,string>)=>void) {
  let wanted:string[]=[]
  const requests=new Map<string,string|null>()
  const removing=new Set<string>()
  function sync() {
    for (const [symbol,id] of requests) {
      if (!wanted.includes(symbol) && id && !removing.has(id)) {
        removing.add(id)
        send('unsubscribe',{id})
      }
    }
    for (const symbol of wanted) {
      if (requests.size>=5 || requests.has(symbol)) continue
      requests.set(symbol,null)
      send('subscribe',{channel:'aggregates',symbol})
    }
  }
  return {
    follow(symbol:string,favorites:Iterable<string>) {wanted=watchList(symbol,favorites);sync()},
    accepts(symbol:string) {return wanted.includes(symbol) && !!requests.get(symbol)},
    event(event:string,data:{symbol?:string;id?:string;channel?:string}) {
      if (!data || typeof data.id!=='string' || !data.id) return
      if (event==='subscribed' && data.channel==='aggregates' && data.symbol && requests.get(data.symbol)===null) {
        requests.set(data.symbol,data.id)
      } else if (event==='unsubscribed' && removing.delete(data.id)) {
        for (const [symbol,id] of requests) if (id===data.id) requests.delete(symbol)
      }
      sync()
    },
  }
}

// Only the selected stock may use the HTTP fallback. A late response cannot
// revive a cleared session, replace a newer trade, or win a tie with streaming.
export function quoteBackup(fetchQuote:(symbol:string)=>Promise<unknown>,
  current:()=>Tape|undefined, accept:(t:Tape)=>void, failed:(error:unknown)=>void) {
  let symbol='', revision=0, pending=false, checked=0
  function select(next:string) {
    revision++
    symbol=next
    checked=0
    pending=false
  }
  async function check() {
    const now=Date.now()
    const previous=current()
    if (!sessionOpen(now) || !/^\d{4}$/.test(symbol) || pending || now-checked<10000 ||
        (previous && previous.symbol===symbol && now-previous.timestamp<10000)) return
    const id=revision
    checked=now
    pending=true
    try {
      const payload=await fetchQuote(symbol)
      if (revision!==id) return
      const q=parseQuote(payload,Date.now())
      const last=current()
      if (q?.symbol===symbol && (!last || last.timestamp<q.timestamp)) accept({...q,polled:true})
    } catch (error) {
      if (revision===id) failed(error)
    } finally {
      if (revision===id) pending=false
    }
  }
  return {select,check}
}
