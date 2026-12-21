import type { Bar, Disclosure } from './data.ts'

export type Signal = 'breakout' | 'rebound' | 'cb' | 'buyback' | 'dual'
export interface Plan { signal:Signal; lookback:number; volume:number; hold:number; cost:number }
export interface Study {
  version:1
  symbol:string
  plan:Plan
  calendar:string[]
  bars:Bar[]
  events:[string, Disclosure['kind']][]
}

export function backtest({calendar,bars,events,plan}:Study) {
  const {signal,lookback,volume,hold,cost} = plan
  const byDay = new Map(bars.map(b=>[b[0],b]))
  const cb = new Set(events.filter(e=>e[1]==='cb').map(e=>e[0]))
  const buyback = new Set(events.filter(e=>e[1]==='buyback').map(e=>e[0]))
  const trades:{signal:string;start:string;end:string;entry:number;exit:number;net:number;equity:number}[] = []
  let equity = 1, peak = 1, drawdown = 0, skipped = 0
  let available = 0
  for (let i=0;i<calendar.length;i++) {
    const day = calendar[i]
    const bar = byDay.get(day)
    if (!bar || i<available) continue
    const technical = signal==='breakout' || signal==='rebound'
    if (!technical && !(signal==='cb' ? cb.has(day) : signal==='buyback' ? buyback.has(day) :
        cb.has(day) && buyback.has(day))) continue
    if (technical || volume>0) {
      if (i<lookback) continue
      const prior = calendar.slice(i-lookback,i).map(d=>byDay.get(d)).filter((b):b is Bar=>!!b)
      if (prior.length!==lookback) continue
      if (volume && bar[5]*lookback < volume*prior.reduce((sum,b)=>sum+b[5],0)) continue
      if (signal==='breakout' && bar[4]<=Math.max(...prior.map(b=>b[2]))) continue
      if (signal==='rebound' && !(bar[4]<Math.min(...prior.map(b=>b[3])))) continue
    }
    const window = calendar.slice(i+1,i+1+hold).map(d=>byDay.get(d))
    if (window.length!==hold || window.some(b=>!b)) { skipped++; continue }
    const first = window[0]!, last = window.at(-1)!
    const net = last[4]/first[1]-1-cost/100
    equity *= 1+net
    peak = Math.max(peak,equity)
    drawdown = Math.min(drawdown,equity/peak-1)
    trades.push({signal:day,start:first[0],end:last[0],entry:first[1],exit:last[4],net,equity})
    available = i+hold
  }
  return {trades,skipped,net:equity-1,drawdown}
}
