import test from 'node:test'
import assert from 'node:assert/strict'
import { aggregate, normalizedBars, eventReturn, type Bar } from '../src/data.ts'
import { parseCSV, summarize } from '../src/brokers.ts'

const bars: Bar[] = [
  ['2026-11-27', 10, 12, 8, 11, 50],
  ['2026-11-30', 11, 13, 10, 12, 100],
  ['2026-12-01', 12, 12, 9, 9, 200],
]

test('週 K 以週一為界，跨月保持首開、最高、最低、末收和總量', () => {
  assert.deepEqual(aggregate(bars, 'week'), [bars[0], ['2026-11-30',11,13,9,9,300]])
  assert.deepEqual(aggregate(bars, 'month'), [['2026-11-27',10,13,8,12,150], bars[2]])
  assert.equal(bars[1][4],12)
})

test('只接受所選股票、截止日以內、OHLC 合理的真實報價', () => {
  const row = {date:'2026-12-01',stock_id:'3033',open:12,max:12,min:9,close:9,Trading_Volume:200}
  const input = [row, {...row, max:10}, {...row,date:'2026-12-02'}, {...row,stock_id:'3416'},
    {...row,date:'2026-11-31'}, {...row, open:null}]
  assert.deepEqual(normalizedBars(input,'3033','2026-12-01'),[bars[2]])
})

test('發行日或完整觀察期缺漏時保留空值', () => {
  assert.equal(eventReturn(bars, '2026-11-30', 1), -0.25)
  assert.equal(eventReturn(bars, '2026-11-30', 2), null)
  assert.equal(eventReturn(bars, '2026-11-29', 1), null)
})

test('分點依代碼彙整多個價格，保留前導零並排除其他日期和股票', () => {
  const csv = '日期,股票代碼,分點代號,分點名稱,價格,買進股數,賣出股數\n' +
    '2026-12-11,3033,001A,北,10,"1,000",0\n2026-12-11,3033,001A,北,14,3000,0\n' +
    '2026-12-11,3033,001B,南,11,0,4000\n2026-12-10,3033,001B,南,11,0,50\n' +
    '2026-12-11,3416,001A,北,10,50,0'
  const rows = summarize(parseCSV(csv), '3033', '2026-12-11')
  assert.deepEqual(rows.map(r => [r.id, r.net, r.buyPrice, r.sellPrice]),
    [['001A',4000,13,null],['001B',-4000,null,11]])
})

test('拒絕欄位缺漏、價格異常或非整數股數', () => {
  assert.throws(() => parseCSV('代號,名稱\n001A,北'))
  const data = [{stock_id:'3033',date:'2026-12-11',securities_trader_id:'01',
    securities_trader:'北', price:10, buy:1.4, sell:0}]
  assert.throws(() => summarize(data,'3033','2026-12-11'))
  assert.throws(() => summarize([{...data[0],buy:100,price:0}],'3033','2026-12-11'))
})

import { analyze, changes, eventWindow, groupEvents, periodStats } from '../src/brokers.ts'

test('同公司同發言日才合併，重複或跨日的公告不算雙事件', () => {
  const cb = {code:'1234',date:'2026-11-28',time:'16:30',name:'測試',title:'發行',kind:'cb' as const}
  const buy = {...cb, title:'買回', kind:'buyback' as const}
  const diff = [{...buy,code:'1235'},{...buy,date:'2026-11-29'},cb,cb]
  assert.equal(groupEvents(diff).some(e => e.dual),false)
  assert.deepEqual(groupEvents(diff).filter(e => e.both).map(e => e.code),['1234','1234'])
  assert.equal(groupEvents([...diff,buy]).filter(e => e.dual).length,1)
  assert.deepEqual(eventWindow(bars.map(b => b[0]),cb.date,1),
    {before:['2026-11-27'],on:[],after:['2026-11-30']})
  assert.deepEqual(eventWindow(bars.map(b => b[0]),'2026-11-30',1),
    {before:['2026-11-27'],on:['2026-11-30'],after:['2026-12-01']})
})

test('逐日分開取兩側前 15，依成交股數加權，缺漏或不平衡不作比較', () => {
  const row = (date:string,id:string,buy:number,sell:number) => ({stock_id:'1234',
    securities_trader_id:id,securities_trader:id,price:10,buy,sell,date})
  const days = bars.map(b => b[0])
  const rows = [row(days[0],'AA',0,50),row(days[1],'AA',100,0),row(days[2],'AA',1,0)]
  for(let i=0;i<16;i++) {
    rows.push(row(days[0],String(i),i ? 3 : 5,0))
    rows.push(row(days[1],String(i),0,i ? 6 : 10))
  }
  const [a,b,c] = analyze(rows,'1234',bars,days)
  assert.equal(a.net,-3)
  assert.equal(b.net,6)
  assert.equal(periodStats([a,b],2).ratio,3/150)
  assert.equal(periodStats([b],2).ratio,null)
  assert.equal(periodStats([b,c],2).ratio,null)
  assert.equal(changes([a],[b])[0].delta,150)
  assert.equal(changes([a],[b])[0].positive,1)
})

import { breakout, swing, tick, weekly, share, levels } from '../src/quant.ts'
import type { Week } from '../src/data.ts'

test('集保排除公告當日，缺週不以舊資料代替',()=>{
  const w:Week[] = [['2026-11-06',60,30,100],['2026-11-13',60,40,100],['2026-11-20',75,40,110]]
  const pair = weekly(w,w[1][0])
  assert.equal(pair.prior,w[0])
  assert.equal(pair.next,w[2])
  assert.equal(share(pair.next!,2),40/110)
  assert.equal(weekly(w,'2026-12-10').prior,undefined)
})

test('事件後開盤進、固定期末收，缺資料不延後出場',()=>{
  const dates=bars.map(b=>b[0])
  const r=swing(bars,dates,'2026-11-27',2,.006)!
  assert.equal(r.entry,11)
  assert.equal(r.net,9/11-1-.006)
  assert.equal(r.adverse,9/11-1-.006)
  assert.equal(swing([bars[0],bars[2]],dates,dates[0],1,0),null)
  assert.equal(swing(bars,dates,dates[1],2,0),null)
})

test('突破價遵循股價級距，盤中先後不可知時列出兩種情境',()=>{
  assert.deepEqual([9,10,50,100,500,1000].map(tick),[.01,.05,.1,.5,1,5])
  assert.deepEqual(levels(99.9,2,.5),{trigger:100,stop:99})
  const daily:Bar[] = Array.from({length:21},(_,i)=>['2026-11-'+String(i+1).padStart(2,'0'),20,21,19,20,1000])
  daily[20]=['2026-11-21',20,22,18,22,500]
  const s=breakout(daily,daily.map(b=>b[0]),.5,.005)
  assert.equal(s.results.length,1)
  assert.equal(s.results[0].ambiguous,true)
  assert.ok(s.results[0].low<s.results[0].high)
})
