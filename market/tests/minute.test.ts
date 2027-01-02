import assert from 'node:assert/strict'
import test from 'node:test'
import { aggregateMinutes, fitMinuteRisk, minuteSetup, normalizeMinutes, riskSamples, taipeiDay, type Minute } from '../src/minute-model.ts'

const base = Date.parse('2026-12-14T09:00:00+08:00')
const make = (day: number, minute: number, price: number, low: number): Minute => ({
  timestamp: base + day * 86400000 + minute * 60000,
  open: price, high: price + .05, low, close: price, volume: 30 + minute % 12
})

test('minute parsing checks symbol, time, OHLCV and deduplicates while preserving chronological order', () => {
  const payload = {symbol:'2330', data:[
    {date:'2026-12-14T09:01:00+08:00', open:50, high:51, low:49, close:50, volume:8},
    {date:'2026-12-14T09:00:00+08:00', open:50, high:50, low:50, close:50, volume:1},
    {date:'2026-12-14T09:01:00+08:00', open:50, high:51, low:49, close:51, volume:10},
    {date:'2026-12-14T09:02:00', open:50, high:51, low:49, close:50, volume:8},
    {date:'2026-12-14T09:03:00+08:00', open:50, high:20, low:49, close:50, volume:8},
  ]}
  const bars = normalizeMinutes(payload,'2330',base+600000)
  assert.equal(bars.length,2)
  assert.equal(bars[1].close,51)
  assert.equal(aggregateMinutes(bars,5)[0].volume,11)
  assert.throws(()=>normalizeMinutes(payload,'2317',base+600000))
})
test('model labels require five subsequent contiguous minutes in the same session', () => {
  const series = Array.from({length:20}, (_,i)=>make(0,i,50,i===19?49:49.98))
  const sample = riskSamples(series)
  assert.equal(sample.length,1)
  assert.equal(sample[0].y,1)
  assert.equal(riskSamples(series.filter((_,i)=>i!==16)).length,0)
  assert.equal(minuteSetup(series.slice(0,14)),null)
  const setup = minuteSetup(series)
  assert.ok(setup && setup.trigger > 50 && setup.stop < setup.trigger)
})
test('random forest uses historical sessions only and disjoint chronological holdout', () => {
  const bars: Minute[] = []
  for (let day=0; day<6; day++) for(let minute=0; minute<120; minute++) {
    bars.push(make(day,minute,50+(minute%7)*.02,minute%12===0?49.6:49.99))
  }
  const model=fitMinuteRisk(bars,taipeiDay(base+5*86400000))
  assert.ok(model)
  assert.equal(model.from,'2026-12-17')
  assert.equal(model.through,'2026-12-18')
  const probability=model.predict(bars.slice(-15))
  assert.ok(probability!==null && probability>=0 && probability<=1)
  assert.equal(model.predict(bars.slice(-14)),null)
  assert.ok(Number.isFinite(model.brier) && Number.isFinite(model.baseline))
})
