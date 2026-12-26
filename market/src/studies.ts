import { type Stock, type Snapshot, fmt, pct } from './data'
import { $, metric, table, text } from './ui'
import { breakout, swing, weekly, share } from './quant'

const field = (id:string) => $(id) as HTMLInputElement
const points = (n:number) => (n > 0 ? '+' : '') + fmt(100*n,3) + ' 個百分點'
const mean = (xs:number[]) => xs.length ? xs.reduce((a,b)=>a+b,0)/xs.length : null

export function renderOwners(stock:Stock, date:string) {
  const root = $('owners')
  root.replaceChildren()
  const weeks = stock.owners ?? []
  const {prior,next} = weekly(weeks,date)
  text(root,'h2',date ? '公告前後的集保持股' : '大戶持股變化')
  if (!prior || !next || (!date && Date.parse(next[0])-Date.parse(prior[0])>10*86400000)) {
    text(root,'p','尚未取得完整的前後兩期週報，無法比較。')
  } else {
    const delta = share(next,1)-share(prior,1)
    const change = share(next,2)-share(prior,2)
    const summary = document.createElement('div')
    summary.className = 'cards'
    metric(summary,'超過 400 張',pct(share(next,1)),points(delta),delta)
    metric(summary,'超過 1,000 張',pct(share(next,2)),points(change),change)
    metric(summary,'逾 400 張級距股數變化',fmt((next[1]-prior[1])/1000,1)+' 張','含逾 1,000 張',next[1]-prior[1])
    root.append(summary)
    const shift = (n:number) => n>0 ? '上升' : n<0 ? '下降' : '持平'
    text(root,'p',prior[0]+' → '+next[0]+'　大戶持股占比'+shift(delta)+'，千張以上級距占比'+shift(change)+'。')
  }
  if (weeks.length) {
    const history = document.createElement('details')
    text(history,'summary','查看集保歷史 · '+weeks.length+' 期')
    table(history,['資料日','超過 400 張','超過 1,000 張','集保庫存（股）'],
      [...weeks].reverse().map(w=>[w[0],pct(share(w,1)),pct(share(w,2)),fmt(w[3],0)]))
    root.append(history)
  }
  text(root,'small','集保週報按持股級距彙總。公告比較取前後最近一期，排除同日。跨級距、增減資或庫存變動都會影響占比，無法辨識分點或確認特定主力進場。')
}

export function renderRisk(stock:Stock, data:Snapshot) {
  const last = stock.bars.at(-1)
  const meta = data.riskModel
  const eligibility = stock.eligibility
  $('eligible').textContent = eligibility ? eligibility[0] + ' ' + stock.market + '名單 · ' +
    (eligibility[1] === null ? '未列入' : eligibility[1] ? '暫停先賣後買' : '列入現股當沖') +
    '，僅適用該日，交易前請核對最新公告。' : '當沖資格未核對。'
  const risk = $('risk')
  risk.replaceChildren()
  if (meta && last && last[0] === meta.asOf && stock.risk != null) {
    const cards = document.createElement('div')
    cards.className = 'cards'
    metric(cards,'次日盤中下探 ≥ 2%',pct(stock.risk),'相對次日開盤 · 模型估計')
    metric(cards,'個股近 20 日實際比例',stock.bars.length>=20 ?
      pct(stock.bars.slice(-20).filter(b=>b[3]<=b[1]*.98).length/20):'—','日低相對開盤')
    metric(cards,'全市場測試期比例',pct(meta.rate),fmt(meta.n,0)+' 筆樣本')
    risk.append(cards)
    text(risk,'p','截至 '+meta.asOf+'，邏輯斯迴歸使用歷史報酬、振幅、量能與跳空等日 K 特徵。'+
      '測試期 '+meta.from+' 至 '+meta.asOf+'，AUC '+fmt(meta.auc,3)+'，Brier 誤差 '+fmt(meta.brier,4)+
      '（固定預測基準 '+fmt(meta.base,4)+'，越低越好）。估值不代表交易安全性或獲利率。')
  } else text(risk,'p','模型資料與最新行情不同步或歷史不足，暫不顯示估計。')
  function simulate() {
    const root = $('simulation')
    root.replaceChildren()
    const multiple = Number(field('atr').value)
    const cost = Number(field('drag').value)/100
    if (!field('drag').checkValidity()) return text(root,'p','請填入 0 到 5% 的來回成本。')
    const {setup, results, skipped} = breakout(stock.bars,data.calendar,multiple,cost)
    if (!setup) return text(root,'p','連續日 K 不足或價格無效。')
    const cards = document.createElement('div')
    cards.className = 'cards'
    metric(cards,'假設突破價',fmt(setup.trigger),'前高加一個跳動單位')
    metric(cards,'模擬停損價',fmt(setup.stop),'ATR(14) '+fmt(setup.range)+' × '+multiple)
    metric(cards,'每股假設損失',fmt(setup.trigger-setup.stop+cost*setup.trigger)+' 元','含成本，未計跳空')
    root.append(cards)
    const amb = results.filter(r=>r.ambiguous).length
    text(root,'h2','過去最多 60 日 · 當日進出模擬')
    text(root,'p','觸發 '+results.length+' 次，跳空略過 '+skipped+' 次，盤中順序不明 '+amb+' 次。'+
      (results.length ? '每次平均淨報酬區間 '+pct(mean(results.map(r=>r.low)))+' 至 '+pct(mean(results.map(r=>r.high)))+'。' : ''))
    if (results.length) table(root,['日期','保守情境','另一情境','盤中順序'],
      [...results].reverse().map(r=>[r.day,pct(r.low),pct(r.high),r.ambiguous?'不明':'結果一致']),1)
  }
  field('atr').onchange = field('drag').oninput = simulate
  simulate()
}

export function renderSwing(data:Snapshot, code:string, pick:(id:string)=>void) {
  const root = $('swings')
  function render() {
    root.replaceChildren()
    const scope = field('scope').value
    const kind = field('catalyst').value
    const cost = Number(field('cost').value)/100
    const hold = Number(field('hold').value)
    if (!field('cost').checkValidity()) return text(root,'p','請填入 0 到 5% 的來回成本。')
    const cases = kind === 'issued'
      ? Object.entries(data.stocks).flatMap(([id,s])=>s.bonds.flatMap(b =>
        b.issued && b.issued >= data.calendar[0] ? [{id,date:b.issued,label:b.name}] : []))
      : data.events.filter(e=>e.kind===kind).map(e=>({id:e.code,date:e.date,label:e.name}))
    const seen = new Set<string>()
    const selected = cases.filter(e=>{
      const k = e.id + e.date
      if ((scope==='stock' && e.id!==code) || seen.has(k)) return false
      seen.add(k)
      return true
    }).sort((a,b)=>b.date.localeCompare(a.date))
    const rows = selected.map(e=>({...e, stats:swing(data.stocks[e.id].bars,data.calendar,e.date,hold,cost)}))
    const rates = rows.flatMap(r=>r.stats?[r.stats.net]:[])
    const cards = document.createElement('div')
    cards.className='cards'
    metric(cards,'完整事件',rates.length+' / '+selected.length,'缺價或未到期不納入')
    metric(cards,'平均淨報酬',pct(mean(rates)),'每筆等權',mean(rates)??0)
    metric(cards,'正報酬比例',rates.length?pct(rates.filter(r=>r>0).length/rates.length):'—','已扣假設成本')
    root.append(cards)
    if (!rows.length) return text(root,'p','收錄期間內無符合事件，可切到全市場。')
    table(root,['股票／債券','事件日','次日開盤','出場日','收盤','淨報酬','期間最低報酬','期間最高報酬'],
      rows.map(({id,date,label,stats:s})=>[id+' '+label,date,fmt(s?.entry),s?.end??'—',fmt(s?.exit),pct(s?.net),pct(s?.adverse),pct(s?.favorable)]),5)
    root.querySelectorAll('tbody tr').forEach((tr,i)=>{
      const b = document.createElement('button')
      const td = tr.firstElementChild!
      b.textContent = td.textContent
      b.onclick = () => pick(rows[i].id)
      td.replaceChildren(b)
    })
  }
  for (const id of ['scope','catalyst','hold','cost']) field(id).oninput=render
  render()
}
