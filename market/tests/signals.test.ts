import assert from 'node:assert/strict'
import test from 'node:test'
import type { Bar, Snapshot, Stock } from '../src/data.ts'
import { screen, readChange, type Reports } from '../src/signals.ts'

const calendar=Array.from({length:28},(_,i)=>new Date(Date.UTC(2026,10,i+2)))
  .filter(d=>d.getUTCDay()%6).map(d=>d.toISOString().slice(0,10))
const day=calendar.at(-1)!
function setup() {
  const bars:Bar[]=calendar.map(d=>[d,100,101,99,100,800000])
  bars[19]=[day,101,104,100,103,1200000]
  const stock:Stock={market:'上櫃',name:'測試',bars,bonds:[]}
  const data:Snapshot={day,calendar,stocks:{'1111':stock},research:null,events:[]}
  const report:Reports={markets:{上櫃:{day,bars:{'1111':[101,104,100,103,1200000]},moves:{'1111':0.03}}}}
  const run=()=>screen(data,report,(_,s)=>s.bars)
  return {run,report,data,stock,bars}
}
test('thresholds include exactly 3% and 1.5 times the preceding five sessions',()=>{
  const {bars,report,run}=setup()
  assert.equal(run().strong[0].ratio,1.5)
  bars[19][5]--
  assert.equal(run().strong.length,0)
  bars[19][5]++
  report.markets.上櫃.moves!['1111']=0.02999
  assert.equal(run().strong.length,0)
  report.markets.上櫃.moves!['1111']=0.03
  bars[1][4]=220
  assert.equal(run().strong.length,0)
})
test('no substitution for missing, mismatched or stale prices and no lookback through gaps',()=>{
  const {report,run,bars}=setup()
  report.markets.上櫃.bars['1111'][3]=102
  assert.equal(readChange(report,'上櫃','1111',bars.at(-1)),undefined)
  assert.equal(run().strong.length,0)
  report.markets.上櫃.bars['1111'][3]=103
  report.markets.上櫃.day=calendar[18]
  assert.equal(run().strong.length,0)
  report.markets.上櫃.day=day
  bars[4][0]=calendar[3]
  assert.equal(run().strong.length,0)
  bars.pop()
  assert.equal(run().signals.get('1111')!.tags[0].label,'日 K 較早')
  bars.length=0
  assert.equal(run().signals.get('1111')!.tags[0].label,'缺日 K')
})
test('dated ownership, announcements and same-day rankings only, never market totals as stock tags',()=>{
  const {data,report,stock,run}=setup()
  stock.owners=[[calendar[12],50,20,100],[calendar[17],52,20,100]]
  data.events=[{date:day,kind:'buyback',code:'1111',title:'決議',time:'',name:''},
    {date:'2027-01-10',kind:'cb',code:'1111',title:'決議',time:'',name:''}]
  report.focus={up:{day,rows:[['1111',3]]},down:{day:calendar[18],rows:[['1111',-3]]},
    activity:{day,millions:[1,2,3,4,5,6,7,8,9]}}
  const tags=run().signals.get('1111')!.tags
  assert.ok(tags.some(t=>t.label==='上櫃漲幅榜'))
  assert.ok(tags.some(t=>t.label==='庫藏股決議'))
  assert.ok(tags.some(t=>t.label==='大戶占比升' && t.date===calendar[17]))
  assert.ok(!tags.some(t=>/跌幅榜|CB|內盤|外盤/.test(t.label)))
  assert.ok(tags.every(t=>t.detail && t.date))
})
test('ranking includes both markets, compares changes before volume, and excludes sub-1000 lot trades',()=>{
  const {data,report,stock,run}=setup()
  const second=structuredClone(stock)
  second.market='上市'
  data.stocks['2222']=second
  report.markets.上市={day,bars:{'2222':[101,104,100,103,1200000]},moves:{'2222':0.04}}
  assert.deepEqual(run().strong.map(s=>s.code),['2222','1111'])
  for (const bar of second.bars) bar[5]=bar[0]===day?999999:150000
  assert.equal(run().strong.length,1)
})
