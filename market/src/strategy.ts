import { fmt, pct, type Snapshot } from './data'
import { $, metric, table, text } from './ui'
import { backtest, type Study, type Signal } from './workflow'

function curve(root:HTMLElement, values:number[]) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg','svg')
  const min=Math.min(...values), max=Math.max(...values)
  const y=(v:number)=>max===min ? 40 : 73-66*(v-min)/(max-min)
  svg.setAttribute('viewBox','0 0 600 80')
  svg.setAttribute('preserveAspectRatio','none')
  svg.setAttribute('aria-label','每次出場時的資產淨值，虛線為起始資金')
  svg.setAttribute('role','img')
  const path=(d:string,stroke:string,dash:string)=>{
    const line=document.createElementNS(svg.namespaceURI,'path')
    line.setAttribute('d',d)
    line.setAttribute('stroke',stroke)
    line.setAttribute('fill','none')
    line.setAttribute('stroke-width',dash?'1':'2')
    line.setAttribute('stroke-dasharray',dash||'none')
    line.setAttribute('vector-effect','non-scaling-stroke')
    svg.append(line)
  }
  path('M0 '+y(1)+' H600','#637794','5 4')
  path('M'+values.map((v,i)=>[i*600/(values.length-1),y(v)].join(' ')).join(' L'),'#69d3fc','')
  root.append(svg)
}

export function initStrategy(snapshot:Snapshot) {
  // Keep a reference to the public arrays before a personal refresh replaces stock.bars.
  const original = new Map(Object.entries(snapshot.stocks).map(([id,s])=>[id,s.bars]))
  const panel = $('strategy')
  panel.innerHTML = `
    <div class="section-title"><h2>策略工作台</h2><small id="strategy-range"></small></div>
    <form id="flow" class="parameters">
      <fieldset><legend>01　訊號</legend>
        <label>收盤後判斷<select name="signal">
          <option value="breakout">收盤突破前高</option><option value="rebound">跌破前低後做多</option>
          <option value="cb">CB 發行決議</option><option value="buyback">庫藏股決議</option>
          <option value="dual">同日雙公告</option></select></label>
        <label>往前觀察<select name="lookback"><option value="5">5 日</option><option value="10" selected>10 日</option><option value="20">20 日</option></select></label>
      </fieldset>
      <fieldset><legend>02　量能過濾</legend>
        <label>當日量 / 前期均量<select name="volume"><option value="0">不限</option><option value="1">至少 1 倍</option><option value="1.5">至少 1.5 倍</option><option value="2">至少 2 倍</option></select></label>
        <small>均量與前高、前低都只用訊號日之前的交易日。</small>
      </fieldset>
      <fieldset><legend>03　出場與成本</legend>
        <label>次日開盤買入<select name="hold"><option value="1">當日收盤賣出</option><option value="5" selected>第 5 日收盤賣出</option><option value="10">第 10 日收盤賣出</option><option value="20">第 20 日收盤賣出</option></select></label>
        <label>來回成本（%）<input name="cost" type="number" value="0.6" min="0" max="5" step="0.01" required></label>
      </fieldset>
    </form>
    <div id="flow-results" aria-live="polite"></div>
    <details><summary>匯出至 Python 或 QuantFlow 節點</summary>
      <p>匯出單檔公開日 K、決議日期與參數，供本機重跑。僅含研究資料，不含帳號、金鑰或個人行情。資料來源為證交所、櫃買中心及公開資訊觀測站。</p>
      <button id="flow-export" class="primary">下載研究 JSON</button>
      <a href="https://github.com/chessmanbry/cb-radar-2.0/tree/codex/stock-research/quantflow" rel="noopener noreferrer" target="_blank">Python 節點及使用說明 ↗</a>
    </details>
    <p>每次使用全部模擬資金，只持有一筆。缺交易日或持有期不足的訊號略過。只配對交易日公告，原始股價未調整除權息，未模擬無法成交、停牌與當沖資格。結果為樣本內試算，無法推論未來報酬。</p>`
  const form=$('flow') as HTMLFormElement
  const download=$('flow-export') as HTMLButtonElement
  form.onsubmit=e=>e.preventDefault()
  let symbol=''
  function update() {
    const bars=original.get(symbol)??[]
    const calendar=snapshot.calendar
    $('strategy-range').textContent=symbol+' · 公開日 K 快照 '+(bars[0]?.[0]??'—')+' 至 '+(bars.at(-1)?.[0]??'—')
    const root=$('flow-results')
    root.replaceChildren()
    download.disabled=true
    download.onclick=null
    if (!bars.length || !form.checkValidity()) {
      text(root,'p',bars.length ? '來回成本請填寫 0 到 5 之間的數字，最多兩位小數。' : '這檔股票沒有公開日 K。')
      return
    }
    const data=new FormData(form)
    const plan={signal:data.get('signal') as Signal,lookback:Number(data.get('lookback')),
      volume:Number(data.get('volume')),hold:Number(data.get('hold')),cost:Number(data.get('cost'))}
    const study:Study={version:1,symbol,plan,calendar,bars,
      events:snapshot.events.filter(e=>e.code===symbol).map(e=>[e.date,e.kind])}
    const {trades,net,drawdown,skipped}=backtest(study)
    if (trades.length) {
      const cards=document.createElement('div')
      cards.className='cards'
      const wins=trades.filter(t=>t.net>0).length
      metric(cards,'累計模擬報酬',pct(net),'已扣來回成本',net)
      metric(cards,'獲利筆數',wins+' / '+trades.length,'已完成交易 '+trades.length+' 筆')
      metric(cards,'最大回撤',pct(drawdown),'只按每次出場淨值計算',drawdown)
      root.append(cards)
      const chart=document.createElement('div')
      chart.className='net-curve'
      text(chart,'small','每筆出場後的模擬淨值　·　起始 1.00')
      curve(chart,[1,...trades.map(t=>t.equity)])
      root.append(chart)
      table(root,['訊號日','進場日','買入價','出場日','賣出價','扣費後','淨值'],trades.map(t=>
        [t.signal,t.start,fmt(t.entry),t.end,fmt(t.exit),pct(t.net),fmt(t.equity,4)]),5)
    } else text(root,'p','這段期間無可完成的交易，可調整條件或切換個股。')
    if (skipped) text(root,'small','另有 '+skipped+' 筆訊號缺少完整持有期。')
    download.disabled=false
    download.onclick=()=>{
      const a=document.createElement('a')
      a.href=URL.createObjectURL(new Blob([JSON.stringify(study)],{type:'application/json'}))
      a.download='cb-radar-'+symbol+'-'+snapshot.day+'.json'
      a.click()
      setTimeout(()=>URL.revokeObjectURL(a.href),30000)
    }
  }
  form.oninput=update
  return (code:string)=>{symbol=code;update()}
}
