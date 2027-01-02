export type Bar = [string, number, number, number, number, number]
export type Period = 'day' | 'week' | 'month'
export interface Bond {
  id: string
  name: string
  issued: string | null
  amount: number | null
  active?: boolean
  conversion?: number
  close?: number
  volume?: number
  premium?: number
}
export type Week = [string, number, number, number]
export interface Stock {
  owners?: Week[]
  eligibility?: [string, boolean | null]
  risk?: number
  name: string
  market: string
  bars: Bar[]
  bonds: Bond[]
}
export interface Snapshot {
  riskModel?: {asOf:string, from:string, n:number, training:number, brier:number, base:number, auc:number, rate:number}
  calendar: string[]
  events: Disclosure[]
  stocks: Record<string, Stock>
  day: string
  research: null | {
    train: string[], test: string[], n: number, through: string
    scores: Record<string, { A: number, B: number }>
  }
}

function key(day: string, period: Period) {
  if (period === 'month') return day.slice(0, 7)
  const monday = new Date(day)
  monday.setUTCDate(monday.getUTCDate() - (monday.getUTCDay() + 6) % 7)
  return monday.toISOString().slice(0, 10)
}

export function aggregate(bars: Bar[], period: Period) {
  if (period === 'day') return bars
  const result: Bar[] = []
  let group = ''
  for (const bar of bars) {
    const id = key(bar[0], period)
    if (group !== id) {
      result.push([...bar])
      group = id
      continue
    }
    const last = result[result.length - 1]
    last[2] = Math.max(last[2], bar[2])
    last[3] = Math.min(last[3], bar[3])
    last[4] = bar[4]
    last[5] += bar[5]
  }
  return result
}

export function eventReturn(bars: Bar[], day: string | null, horizon: number) {
  const i = bars.findIndex(bar => bar[0] === day)
  if (i < 0 || !bars[i + horizon]) return null
  return bars[i + horizon][4] / bars[i][4] - 1
}

export function normalizedBars(rows: Record<string, unknown>[], code: string, end: string) {
  const days = new Map<string, Bar>()
  for (const row of rows) {
    const day = String(row.date)
    if (String(row.stock_id) !== code || !validDate(day) || day > end) continue
    const values = [row.open, row.max, row.min, row.close, row.Trading_Volume].map(Number)
    const [o, h, l, c, v] = values
    if (values.every(x => Number.isFinite(x) && x > 0) && l <= Math.min(o,c) && h >= Math.max(o,c)) {
      days.set(day, [day, o, h, l, c, v])
    }
  }
  return [...days.values()].sort((a, b) => a[0].localeCompare(b[0]))
}

export function validDate(day: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(day) && Number.isFinite(Date.parse(day))
    && new Date(day).toISOString().slice(0, 10) === day
}

export function fmt(n?: number | null, digits = 2) {
  return n == null || !Number.isFinite(n) ? '—' :
    n.toLocaleString('zh-TW', {minimumFractionDigits: digits, maximumFractionDigits: digits})
}

export function pct(n?: number | null) {
  if (n == null) return '—'
  return (n > 0 ? '+' : '') + fmt(n * 100) + '%'
}

export function color(n?: number | null) {
  if (!n) return ''
  return n > 0 ? 'up' : 'down'
}

export interface Disclosure {
  date: string
  time: string
  code: string
  name: string
  title: string
  kind: 'cb' | 'buyback'
}
