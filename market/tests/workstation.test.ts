import assert from 'node:assert/strict'
import test from 'node:test'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {backtest,type Study} from '../src/workflow.ts'
import {measure,readMarks} from '../src/marks.ts'
import {isLive,parseQuote,quoteBackup,quoteDay,subscriptions,watchList} from '../src/tape.ts'

const now=Date.parse('2026-12-21T10:15:00+08:00')
const raw={symbol:'6184',date:'2026-12-21',referencePrice:100,
  lastTrade:{price:105,time:now*1000},lastPrice:999,
  total:{tradeVolume:1000,tradeVolumeAtAsk:600,tradeVolumeAtBid:350}}
test('aggregates preserve unclassified trades, use actual trades and age out',()=>{
  const q=parseQuote(raw,now)!
  assert.equal(q.price,105)
  assert.deepEqual(parseQuote({...raw,openPrice:102,highPrice:106,lowPrice:101},now)?.dayBar,
    ['2026-12-21',102,106,101,105,1000000])
  assert.equal(parseQuote({...raw,openPrice:102,highPrice:104,lowPrice:101},now)?.dayBar,undefined)
  assert.deepEqual([q.bid,q.ask,q.unclassified],[350,600,50])
  assert.ok(isLive(q,now))
  assert.ok(!isLive(q,now+121000))
  assert.equal(parseQuote({...raw,isTrial:true},now),null)
  assert.equal(parseQuote(raw,now-1000),null)
  assert.equal(parseQuote(raw,now+86400000),null)
  assert.equal(parseQuote({...raw,total:{...raw.total,tradeVolume:5}},now)?.bid,null)
  assert.equal(parseQuote({...raw,total:undefined},now)?.ask,null)
})
test('after hours snapshots can show flow without updating the daily bar or triggering live signals',()=>{
  const evening=Date.parse('2026-12-21T18:00:00+08:00')
  assert.ok(quoteDay(evening))
  assert.ok(!quoteDay(Date.parse('2026-12-20T18:00:00+08:00')))
  const q=parseQuote({...raw,openPrice:102,highPrice:106,lowPrice:101},evening)!
  assert.equal(q.ask,600)
  assert.equal(q.dayBar,undefined)
  assert.ok(!isLive(q,evening))
})
test('one channel per symbol, wait for unsubscribe before swapping slots',()=>{
  const fav=['1101','1216','2330','3105','1815']
  assert.deepEqual(watchList('2330',fav),['2330','1101','1216','3105','1815'])
  const sent:[string,Record<string,string>][]=[]
  const sub=subscriptions((e,d)=>sent.push([e,d]))
  sub.follow('6184',fav)
  assert.equal(sent.length,5)
  sub.follow('1815',fav)
  sub.follow('2454',fav)
  assert.equal(sent.length,5)
  sub.event('subscribed',{symbol:'6184',channel:'aggregates',id:'x'})
  assert.deepEqual(sent.at(-1),['unsubscribe',{id:'x'}])
  assert.ok(!sub.accepts('6184'))
  sub.event('unsubscribed',{id:'x'})
  assert.deepEqual(sent.at(-1),['subscribe',{channel:'aggregates',symbol:'2454'}])
  assert.equal(sent.length,7)
})
test('read old chart lines and reject broken overlays',()=>{
  const mark={id:'r1',name:'segment',points:[{timestamp:now,value:50},{timestamp:now+1,value:51}]}
  const stored=JSON.stringify([mark,mark,{...mark,id:'y',name:'bad'},{...mark,id:'x',points:[null]}])
  assert.equal(readMarks(stored).length,1)
  assert.equal(measure(50,52),'+2.00  /  +4.00%')
  assert.equal(measure(0,5),'—')
})
const calendar=Array.from({length:12},(_,i)=>'2026-11-'+String(i+1).padStart(2,'0'))
function study():Study {
  return {version:1,symbol:'2330',calendar,plan:{signal:'dual',lookback:5,volume:0,hold:5,cost:.6},
    events:[[calendar[1],'cb'],[calendar[1],'buyback'],[calendar[2],'cb'],[calendar[2],'buyback'],[calendar[7],'cb']],
    bars:calendar.map((day,i)=>[day,100+i,102+i,99+i,101+i,1000+i])}
}
test('dual announcement, next open, non-overlap and no substitution of missing dates',()=>{
  const input=study()
  const result=backtest(input)
  assert.equal(result.trades.length,1)
  assert.equal(result.trades[0].start,calendar[2])
  assert.equal(result.trades[0].end,calendar[6])
  assert.ok(Math.abs(result.net-(107/102-1-.006))<1e-9)
  input.bars.splice(4,1)
  assert.equal(backtest(input).trades.length,0)
})
test('higher high today is not a breakout unless the close exceeds prior highs',()=>{
  const input=study()
  input.plan.signal='breakout'
  assert.equal(backtest(input).trades.length,0)
  input.bars[5][4]=107
  assert.equal(backtest(input).trades[0].signal,calendar[5])
  input.plan.volume=1.5
  assert.equal(backtest(input).trades.length,0)
})
const run=(s:unknown)=>spawnSync('python3',[fileURLToPath(new URL('../../quantflow/cb_radar.py',import.meta.url))],
  {input:JSON.stringify(s),encoding:'utf8'})
test('Python workflow reproduces browser trades and rejects arbitrary input',()=>{
  const input=study()
  for (const signal of ['cb','buyback','dual','breakout','rebound'] as const) {
    input.plan.signal=signal
    input.bars[5][4]=107
    const r=run(input)
    assert.equal(r.status,0,r.stderr)
    assert.deepEqual(JSON.parse(r.stdout),backtest(input))
  }
  assert.notEqual(run({...input,code:'arbitrary'}).status,0)
})

test('personal fallback limits calls, ages trades and never polls after close or disconnect',async t=>{
  t.mock.timers.enable({apis:['Date'],now})
  let count=0
  let last=parseQuote(raw,now)
  const backup=quoteBackup(async symbol=>{
    count++
    return {...raw,symbol,lastTrade:{time:Date.now()*1000,price:107}}
  },()=>last,q=>{last=q},assert.fail)
  backup.select('6184')
  await backup.check()
  assert.equal(count,0)
  t.mock.timers.tick(10000)
  await Promise.all([backup.check(),backup.check()])
  assert.equal(count,1)
  assert.equal(last?.price,107)
  assert.ok(last?.polled)
  last=null
  t.mock.timers.tick(9000)
  await backup.check()
  assert.equal(count,1)
  backup.select('')
  t.mock.timers.tick(2000)
  await backup.check()
  backup.select('6184')
  t.mock.timers.tick(4*3600000)
  await backup.check()
  assert.equal(count,1)
})
test('late HTTP responses cannot replace streaming quotes or follow another selection',async t=>{
  t.mock.timers.enable({apis:['Date'],now})
  let finish!:(q:unknown)=>void
  let last:ReturnType<typeof parseQuote>=null
  const backup=quoteBackup(()=>new Promise(resolve=>{finish=resolve}),()=>last,assert.fail,assert.fail)
  backup.select('6184')
  const pending=backup.check()
  backup.select('2330')
  backup.select('6184')
  finish(raw)
  await pending
  const current=backup.check()
  last=parseQuote(raw,now)
  finish({...raw,lastTrade:{time:now*1000,price:99}})
  await current
  last=null
  t.mock.timers.tick(11000)
  const other=backup.check()
  finish({...raw,symbol:'2330'})
  await other
})
