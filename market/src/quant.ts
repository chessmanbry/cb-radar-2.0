import { ATR } from 'trading-signals'
import type { Bar, Week } from './data.ts'

export const share = (w: Week, level: 1|2) => w[level]/w[3]

export function weekly(weeks: Week[], date = '') {
  if (!date) return { prior: weeks.at(-2), next: weeks.at(-1) }
  const prior = weeks.filter(w => w[0] < date).at(-1)
  const next = weeks.find(w => w[0] > date)
  const close = (w?: Week) => w && Math.abs(Date.parse(w[0])-Date.parse(date)) <= 9*86400000 ? w : undefined
  return {prior:close(prior), next:close(next)}
}

export function swing(bars:Bar[], calendar:string[], date:string, hold:number, cost:number) {
  if (date < calendar[0] || hold < 1) return null
  const start = calendar.findIndex(d => d > date)
  if (start < 0 || !calendar[start+hold-1]) return null
  const index = bars.findIndex(b => b[0] === calendar[start])
  if (index < 0) return null
  const period = bars.slice(index,index+hold)
  if (period.length !== hold || period.some((b,i) => b[0] !== calendar[start+i])) return null
  const entry = period[0][1]
  const last = period.at(-1)!
  return { day:period[0][0], entry, exit:last[4], end:last[0], net:last[4]/entry-1-cost,
    adverse: Math.min(...period.map(b => b[3]))/entry-1-cost,
    favorable: Math.max(...period.map(b => b[2]))/entry-1-cost }
}

export function tick(price:number) {
  return price < 10 ? .01 : price < 50 ? .05 : price < 100 ? .1 :
    price < 500 ? .5 : price < 1000 ? 1 : 5
}

export function levels(high:number, atr:number, multiple:number) {
  const trigger = Math.round((high+tick(high))*100)/100
  const raw = trigger - multiple*atr
  const stop = Math.round(Math.floor(raw/tick(raw)+1e-8)*tick(raw)*100)/100
  return {trigger,stop}
}

// New positions are modelled only if the open has not gapped past the trigger.
// A low at or below the stop may precede a breakout. Return both possible paths.
export function breakout(bars:Bar[], calendar:string[], multiple:number, cost:number) {
  const index = new Map(calendar.map((day,i) => [day,i]))
  let atr = new ATR(14)
  const results: {day:string, low:number, high:number, ambiguous:boolean}[] = []
  let setup = null
  let skipped = 0
  for (let i=0;i<bars.length;i++) {
    const [day,open,high,low,close] = bars[i]
    if (i && index.has(day) && index.get(bars[i-1][0]) !== index.get(day)!-1) {
      atr = new ATR(14)
      setup = null
    }
    if (setup && i >= bars.length-60) {
      const {trigger,stop} = setup
      if (open > trigger) skipped++
      else if (high >= trigger) {
        const ambiguous = open < trigger && low <= stop && close > stop
        const exit = low <= stop ? stop : close
        results.push({day, low:exit/trigger-1-cost,
          high:(ambiguous ? close : exit)/trigger-1-cost, ambiguous})
      }
    }
    const range = atr.add({high,low,close})
    setup = range && range > 0 ? {...levels(high, range, multiple), range} : null
    if (setup && setup.stop <= 0) setup = null
  }
  return {setup, results, skipped}
}
