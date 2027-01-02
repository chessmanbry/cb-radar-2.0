import Papa from 'papaparse'
import { validDate, type Bar, type Disclosure } from './data.ts'

type Row = Record<string, unknown>
const columns = {
  date: '日期', stock_id: '股票代碼', securities_trader_id: '分點代號',
  securities_trader: '分點名稱', price: '價格', buy: '買進股數', sell: '賣出股數',
}

export function parseCSV(text: string) {
  const result = Papa.parse<Row>(text, {
    header: true, skipEmptyLines: 'greedy',
    transformHeader(header) {
      const name = header.trim()
      return Object.entries(columns).find(([, zh]) => zh === name)?.[0] ?? name
    },
  })
  if (result.errors.length || !Object.keys(columns).every(c => result.meta.fields?.includes(c))) {
    throw new Error('欄位或分隔符號不符，請查看 CSV 格式。')
  }
  return result.data
}

function numeric(raw: unknown) {
  const text = String(raw).trim()
  if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(text)) return NaN
  return Number(text.replaceAll(',', ''))
}

export function summarize(rows: Row[], code: string, day: string) {
  if (!validDate(day)) throw new Error('請選擇有效的分點日期。')
  const brokers = new Map<string, {
    id: string, name: string, buy: number, sell: number, bought: number, sold: number
  }>()
  for (const row of rows) {
    if (String(row.stock_id).trim() !== code || String(row.date).trim() !== day) continue
    const id = String(row.securities_trader_id ?? '').trim()
    const name = String(row.securities_trader ?? '').trim()
    const price = numeric(row.price)
    const buy = numeric(row.buy)
    const sell = numeric(row.sell)
    if (!id || !name || !Number.isFinite(price) || price <= 0 ||
        !Number.isSafeInteger(buy) || !Number.isSafeInteger(sell)) {
      throw new Error('該日分點資料缺少代號、名稱，或價格與股數格式錯誤。')
    }
    const item = brokers.get(id) ?? { id, name, buy: 0, sell: 0, bought: 0, sold: 0 }
    item.buy += buy
    item.sell += sell
    item.bought += price * buy
    item.sold += price * sell
    brokers.set(id, item)
  }
  return [...brokers.values()].map(b => ({
    ...b, net: b.buy - b.sell,
    buyPrice: b.buy ? b.bought / b.buy : null,
    sellPrice: b.sell ? b.sold / b.sell : null,
  })).sort((a, b) => b.net - a.net)
}

export function groupEvents(events: Disclosure[]) {
  const grouped = new Map<string, Disclosure[]>()
  const kinds = new Map<string, Set<string>>()
  for (const event of events) {
    if (!kinds.has(event.code)) kinds.set(event.code, new Set())
    kinds.get(event.code)!.add(event.kind)
    const key = event.code + '/' + event.date
    if (!grouped.has(key)) grouped.set(key, [])
    grouped.get(key)!.push(event)
  }
  return [...grouped].map(([key, items]) => {
    const dual = new Set(items.map(item => item.kind)).size === 2
    const {code, name, date, kind} = items[0]
    const label = dual ? 'CB ＋ 庫藏股' : kind === 'cb' ? 'CB 發行' : '庫藏股買回'
    const both = kinds.get(code)!.size === 2
    return {key, code, date, items, dual, both, caption: [date, code, name, label].join('  ')}
  }).sort((a,b) => Number(b.dual) - Number(a.dual) || b.date.localeCompare(a.date))
}

export function eventWindow(calendar: string[], date: string, size: number) {
  if (!validDate(date)) throw new Error('請選擇有效日期。')
  const days = [...new Set(calendar)].sort()
  return {
    before: size ? days.filter(d => d < date).slice(-size) : [],
    on: !size || days.includes(date) ? [date] : [],
    after: days.filter(d => d > date).slice(0, size),
  }
}

export function analyze(rows: Row[], code: string, bars: Bar[], dates: string[]) {
  const volume = new Map(bars.map(b => [b[0], b[5]]))
  const daily = dates.map(day => {
    const brokers = summarize(rows, code, day)
    const buy = brokers.reduce((sum,b) => sum + b.buy, 0)
    const sell = brokers.reduce((sum,b) => sum + b.sell, 0)
    const total = volume.get(day)
    const net = brokers.filter(b => b.net > 0).slice(0,15).reduce((sum,b) => sum + b.net,0)
      + brokers.filter(b => b.net < 0).slice(-15).reduce((sum,b) => sum + b.net,0)
    const verified = !!total && buy === total && sell === total
    return {day, brokers, net, buy, sell, total, verified}
  })
  return daily
}

export type Daily = ReturnType<typeof analyze>[number]

export function periodStats(days: Daily[], size: number) {
  const covered = days.filter(d => d.verified)
  const net = covered.reduce((sum,d) => sum + d.net,0)
  const volume = covered.reduce((sum,d) => sum + d.total!,0)
  return {count:covered.length, net:covered.length ? net : null,
    ratio:covered.length === size && volume ? net / volume : null}
}

export function changes(before: Daily[], after: Daily[]) {
  const ranks = new Map<string, {id:string, name:string, before:number, after:number, positive:number}>()
  for (const side of ['before','after'] as const) {
    for (const day of side === 'before' ? before : after) {
      if (!day.verified) continue
      for (const {id,name,net} of day.brokers) {
        const entry = ranks.get(id) ?? {id,name,before:0,after:0,positive:0}
        entry[side] += net
        if (side === 'after' && net > 0) entry.positive++
        ranks.set(id,entry)
      }
    }
  }
  return [...ranks.values()].map(r => ({...r, delta:r.after - r.before}))
    .sort((a,b) => b.delta - a.delta)
}
