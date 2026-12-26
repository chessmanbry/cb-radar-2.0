import { RandomForestClassifier } from 'ml-random-forest'
import { ATR } from 'trading-signals'
import { levels } from './quant.ts'

export interface Minute {
  timestamp: number
  open: number
  high: number
  low: number
  close: number
  volume: number
}

export function taipeiDay(timestamp: number) {
  return new Date(timestamp + 8 * 3600000).toISOString().slice(0, 10)
}

export function sessionMinute(timestamp: number) {
  const local = new Date(timestamp + 8 * 3600000)
  return local.getUTCHours() * 60 + local.getUTCMinutes()
}

export function normalizeMinutes(payload: unknown, symbol: string, now = Date.now()): Minute[] {
  if (!payload || typeof payload !== 'object') throw new Error('行情格式無效')
  const response = payload as { symbol?: string; data?: unknown[] }
  if (response.symbol !== symbol || !Array.isArray(response.data) || response.data.length > 20000) {
    throw new Error('行情代號或資料範圍無效')
  }
  const valid = new Map<number, Minute>()
  for (const row of response.data) {
    if (!row || typeof row !== 'object') continue
    const r = row as Record<string, unknown>
    if (typeof r.date !== 'string' || !/T.*(?:Z|[+-]\d\d:\d\d)$/.test(r.date)) continue
    const timestamp = Date.parse(r.date)
    const values = [r.open, r.high, r.low, r.close, r.volume]
    if (!Number.isFinite(timestamp) || timestamp % 60000 || timestamp > now ||
        sessionMinute(timestamp) < 540 || sessionMinute(timestamp) > 810 ||
        !values.every(v => typeof v === 'number' && Number.isFinite(v))) continue
    const [open, high, low, close, volume] = values as number[]
    if (low <= 0 || low > Math.min(open, close) || high < Math.max(open, close) || volume < 0) continue
    valid.set(timestamp, { timestamp, open, high, low, close, volume })
  }
  return [...valid.values()].sort((a, b) => a.timestamp - b.timestamp)
}

export function aggregateMinutes(bars: Minute[], interval: number): Minute[] {
  const result: Minute[] = []
  for (const bar of bars) {
    const timestamp = Math.floor(bar.timestamp / (interval * 60000)) * interval * 60000
    const last = result.at(-1)
    if (last?.timestamp === timestamp) {
      last.high = Math.max(last.high, bar.high)
      last.low = Math.min(last.low, bar.low)
      last.close = bar.close
      last.volume += bar.volume
    } else result.push({ ...bar, timestamp })
  }
  return result
}

function contiguous(bars: Minute[]) {
  return bars.length > 0 && bars.every((bar, i) => i === 0 || bar.timestamp - bars[i - 1].timestamp === 60000)
    && taipeiDay(bars[0].timestamp) === taipeiDay(bars.at(-1)!.timestamp)
}

function features(window: Minute[]) {
  if (window.length !== 15 || !contiguous(window)) return null
  const last = window.at(-1)!
  const avgVolume = window.reduce((sum, b) => sum + b.volume, 0) / window.length
  const avgRange = window.reduce((sum, b) => sum + (b.high - b.low) / b.close, 0) / window.length
  return [
    last.close / window[0].close - 1,
    last.close / window[9].close - 1,
    (last.high - last.low) / last.close,
    avgRange,
    (last.close - last.low) / Math.max(last.high - last.low, .00001),
    avgVolume ? Math.min(10, last.volume / avgVolume) : 0,
    (sessionMinute(last.timestamp) - 540) / 270,
  ]
}

export function riskSamples(bars: Minute[]) {
  const rows: {day: string; x: number[]; y: number}[] = []
  for (let i = 14; i + 5 < bars.length; i++) {
    const x = features(bars.slice(i - 14, i + 1))
    const future = bars.slice(i, i + 6)
    if (!x || !contiguous(future)) continue
    const y = Number(future.slice(1).some(b => b.low <= bars[i].close * .997))
    rows.push({day: taipeiDay(bars[i].timestamp), x, y})
  }
  return rows
}

export function fitMinuteRisk(bars: Minute[], today: string) {
  const rows = riskSamples(bars.filter(b => taipeiDay(b.timestamp) < today))
  const days = [...new Set(rows.map(row => row.day))]
  if (days.length < 5) return null
  const cut = days.at(-2)!
  const train = rows.filter(r => r.day < cut)
  const test = rows.filter(r => r.day >= cut)
  if (train.length < 200 || test.length < 80 ||
      new Set(train.map(r => r.y)).size < 2 || new Set(test.map(r => r.y)).size < 2) return null
  const model = new RandomForestClassifier({seed: 42, nEstimators: 24, maxFeatures: .7,
    replacement: true, noOOB: true, treeOptions: {maxDepth: 7, minNumSamples: 12}})
  model.train(train.map(r => r.x), train.map(r => r.y))
  const predictions = model.predictProbability(test.map(r => r.x), 1)
  const base = train.reduce((sum, r) => sum + r.y, 0) / train.length
  const brier = test.reduce((sum, r, i) => sum + (predictions[i] - r.y) ** 2, 0) / test.length
  const baseline = test.reduce((sum, r) => sum + (base - r.y) ** 2, 0) / test.length
  return {
    train: train.length, test: test.length, from: cut, through: days.at(-1)!, brier, baseline,
    predict(recent: Minute[]) {
      const x = features(recent.slice(-15))
      return x ? model.predictProbability([x], 1)[0] : null
    },
  }
}

export function minuteSetup(bars: Minute[]) {
  const window = bars.slice(-15)
  if (window.length !== 15 || !contiguous(window)) return null
  const atr = new ATR(14)
  for (const b of window) atr.add(b)
  const range = atr.getResult()
  if (!range || range <= 0) return null
  const high = Math.max(...window.slice(-10).map(b => b.high))
  const setup = levels(high, range, 1)
  return setup.stop > 0 ? {...setup, range} : null
}
