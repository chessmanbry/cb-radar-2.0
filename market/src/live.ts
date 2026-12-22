import { isLive, parseQuote, quoteBackup, quoteDay, sessionOpen, subscriptions, watchList, type Tape } from './tape'
import { init, type Chart } from 'klinecharts'
import { Capacitor, CapacitorHttp } from '@capacitor/core'
import { drawingTools } from './drawings'
import { fmt, pct } from './data'
import { $, metric, text } from './ui'
import { aggregateMinutes, fitMinuteRisk, minuteSetup, normalizeMinutes, taipeiDay, type Minute } from './minute-model'

const endpoint = 'https://api.fugle.tw/marketdata/v1.0/stock/'
const socketEndpoint = 'wss://api.fugle.tw/marketdata/v1.0/stock/streaming'
const keyField = () => $('fugle-key') as HTMLInputElement
const intervalField = () => $('minute-interval') as HTMLSelectElement
const time = (ms: number) => new Date(ms).toLocaleString('zh-TW', {timeZone: 'Asia/Taipei', hour12: false})

async function candles(symbol: string, key: string, historical: boolean) {
  if (!/^\d{4}$/.test(symbol)) throw new Error('目前僅支援四碼上市櫃個股')
  const params = new URLSearchParams({timeframe: '1', sort: 'asc'})
  if (historical) {
    params.set('from', taipeiDay(Date.now() - 12 * 86400000))
    params.set('to', taipeiDay(Date.now() - 86400000))
  }
  const url = endpoint + (historical ? 'historical' : 'intraday') + '/candles/' + symbol + '?' + params
  return normalizeMinutes(await request(url,key), symbol)
}

class FeedError extends Error {
  constructor(readonly status:number) { super('個人行情查詢失敗') }
}

async function request(url:string,key:string):Promise<unknown> {
  const headers = {'X-API-KEY': key}
  if (Capacitor.isNativePlatform()) {
    const res = await CapacitorHttp.get({url, headers, disableRedirects: true,
      connectTimeout: 10000, readTimeout: 20000})
    if (res.status!==200) throw new FeedError(res.status)
    return res.data
  }
  const res = await fetch(url, {headers, credentials: 'omit', redirect: 'error',
    cache: 'no-store', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(20000)})
  if (!res.ok) throw new FeedError(res.status)
  return res.json()
}

export function createLivePanel(favorites:Set<string>,onPrices:(quotes:Map<string,Tape>)=>void) {
  const quotes=new Map<string,Tape>()
  let channels:ReturnType<typeof subscriptions>|undefined
  let heartbeat:ReturnType<typeof setInterval>|undefined
  let debounce:ReturnType<typeof setTimeout>|undefined
  let paintTimer:ReturnType<typeof setTimeout>|undefined
  const apiTimes:number[]=[]
  function requestBudget() {
    const now=Date.now()
    while (apiTimes.length && apiTimes[0]<=now-60000) apiTimes.shift()
    if (apiTimes.length>=48) throw new Error('Too many requests')
    apiTimes.push(now)
  }
  let symbol = ''
  let active = false
  let minuteReady = false
  let firstCheck:ReturnType<typeof setTimeout>|undefined
  let reconnect:ReturnType<typeof setTimeout>|undefined
  let retries=0
  const backup=quoteBackup(async stock=>{
    requestBudget()
    return request(endpoint+'intraday/quote/'+stock,key)
  },()=>quotes.get(symbol),q=>{
    quotes.set(q.symbol,q)
    if (!paintTimer) repaint()
  },error=>{
    if (!stopOnDenial(error)) status('本檔報價查詢暫時失敗，將自動重試。請留意最後成交時間。')
  })
  function stopOnDenial(error:unknown) {
    if (!(error instanceof FeedError) || ![401,403,429].includes(error.status)) return false
    reset()
    status(error.status===429?'已達查詢上限，已停止連線。':'無法驗證個人行情，請確認金鑰與權限。')
    return true
  }
  function scheduleCheck() {
    clearTimeout(firstCheck)
    backup.select(symbol)
    firstCheck=setTimeout(()=>void backup.check(),750)
  }
  let generation = 0
  let key = ''
  let socket: WebSocket | null = null
  let timer: ReturnType<typeof setTimeout> | undefined
  let bars: Minute[] = []
  let forest: ReturnType<typeof fitMinuteRisk> = null
  let view: Chart | null = null
  let drawing: ReturnType<typeof drawingTools> | undefined
  let series = ''
  let lastRequest = 0
  const status = (message: string) => { $('live-status').textContent = message }
  function reset() {
    clearInterval(heartbeat)
    heartbeat=undefined
    clearTimeout(reconnect)
    retries=0
    clearTimeout(firstCheck)
    backup.select('')
    clearTimeout(debounce)
    clearTimeout(paintTimer)
    paintTimer=undefined
    channels=undefined
    quotes.clear()
    generation++
    clearTimeout(timer)
    socket?.close()
    socket = null
    minuteReady = false
    key = ''
    keyField().value = ''
    bars = []
    forest = null
    $('live-cards').replaceChildren()
    drawing?.clearSession()
    series = ''
    view?.applyNewData([])
    $('minute-tools').hidden = $('live-stop').hidden = true
    $('live-chart').hidden = true
    onPrices(quotes)
    $('live-start').removeAttribute('disabled')
  }
  function draw() {
    if (!active || !bars.length) return
    const host = $('live-chart')
    host.hidden = $('minute-tools').hidden = false
    if (!view) {
      view = init(host, {timezone:'Asia/Taipei', styles:'dark'})!
      view.setStyles({candle: {bar: {upColor:'#fc6975', downColor:'#1dc9a2',
        upBorderColor:'#fc6975', downBorderColor:'#1dc9a2', upWickColor:'#fc6975', downWickColor:'#1dc9a2'}}})
      drawing = drawingTools(view,$('live-draw'),false)
      view.createIndicator('VOL', false, {height:72})
      new ResizeObserver(() => { if (host.clientWidth) view?.resize() }).observe(host)
    }
    view.resize()
    const next = aggregateMinutes(bars, Number(intervalField().value))
    const id = symbol+':'+taipeiDay(next[0].timestamp)+':'+intervalField().value
    const prior = view.getDataList()
    if (id !== series || prior.length > next.length || prior.some((bar,i)=>bar.timestamp!==next[i].timestamp)) {
      view.applyNewData(next)
      drawing?.show(id)
      series = id
    } else {
      for (const bar of next.slice(Math.max(0,prior.length-1))) view.updateData(bar)
    }
  }
  function render() {
    const root = $('live-cards')
    root.replaceChildren()
    const last = bars.at(-1)
    if (!last) return
    const quote=quotes.get(symbol)
    const now = Date.now()
    const fresh = channels && minuteReady && !!quote && !quote.polled && isLive(quote,now) &&
      taipeiDay(last.timestamp) === taipeiDay(now) && now - last.timestamp <= 180000
    const cards = document.createElement('div')
    cards.className = 'cards'
    metric(cards, fresh ? '最新實際成交' : '最近行情（非即時）', fmt(quote?.price ?? last.close),
      time(quote?.timestamp ?? last.timestamp))
    metric(cards, '最新 1 分 K 量', fmt(last.volume,0) + ' 張', time(last.timestamp))
    const closed = bars.filter(bar => bar.timestamp + 60000 <= now)
    const setup = minuteSetup(closed)
    const estimate = forest?.predict(closed)
    if (fresh && setup) {
      metric(cards,'多方假設突破價',fmt(setup.trigger),'最近 10 根完整 1 分 K 高點 + 一個跳動單位')
      metric(cards,'假設停損價',fmt(setup.stop),'距突破價 1 × ATR(14)')
      metric(cards,'假設價格風險',pct((setup.trigger - setup.stop) / setup.trigger),'未含滑價及費用')
      metric(cards,'未來 5 分鐘下探 ≥ 0.3%',estimate == null ? '資料不足' : pct(estimate),'隨機森林分類投票比例')
    } else {
      metric(cards,'盤中訊號','暫停','需當日新鮮成交與連續完整分 K')
    }
    root.append(cards)
    if (forest) text(root,'p','模型驗證：以過往資料訓練 '+forest.train+' 筆，獨立尾端兩個交易日 '+forest.test+
      ' 筆。Brier '+fmt(forest.brier,4)+'，固定比例基準 '+fmt(forest.baseline,4)+
      '。若高於基準，模型在該測試期未優於固定比例。')
    else text(root,'p','至少需要 5 個歷史交易日及足夠的正負樣本，才會顯示模型風險。')
  }
  function follow() {
    channels?.follow(symbol,favorites)
    const wanted=channels?watchList(symbol,favorites):[symbol]
    for (const id of quotes.keys()) if (!wanted.includes(id)) quotes.delete(id)
    onPrices(quotes)
    if (!channels) {
      status('串流未連線，盤中定時查詢 '+symbol+'。其他自選股與即時訊號暫停。')
      return
    }
    status((sessionOpen(Date.now())?'追蹤 ':'盤後快照 ')+wanted.join('、')+
      (sessionOpen(Date.now())?' · 以成交時間為準，分 K 每 30 秒更新。':' · 僅顯示當日可用的最後成交。'))
  }
  function repaint() {
    paintTimer=undefined
    onPrices(quotes)
    if (active) render()
  }
  // Only retry transport failures. Explicit service denials must stop the session.
  function reconnectLater() {
    if (retries>=2 || !sessionOpen(Date.now())) return
    const wait=[5000,20000][retries++]
    reconnect=setTimeout(()=>{
      if (!key || !heartbeat || socket || document.hidden || !sessionOpen(Date.now())) return
      try {startSocket()} catch {reconnectLater()}
    },wait)
  }
  function startSocket() {
    const ws=new WebSocket(socketEndpoint)
    socket=ws
    ws.onopen=()=>{
      if (socket!==ws || !key) return ws.close()
      ws.send(JSON.stringify({event:'auth',data:{apikey:key}}))
    }
    ws.onmessage=({data})=>{
      if (socket!==ws || typeof data!=='string' || data.length>65536) return
      try {
        const m=JSON.parse(data)
        if (m.event==='authenticated' && !channels) {
          channels=subscriptions((event,data)=>{
            if (ws.readyState===WebSocket.OPEN) ws.send(JSON.stringify({event,data}))
          })
          follow()
        } else if (m.event==='subscribed'||m.event==='unsubscribed') {
          channels?.event(m.event,m.data)
        } else if (m.event==='error') {
          reset()
          status('行情服務拒絕連線，請核對權限與使用額度。')
        } else if ((m.event==='data'||m.event==='snapshot') && m.channel==='aggregates') {
          const q=parseQuote(m.data)
          if (!q || !channels?.accepts(q.symbol) || (quotes.get(q.symbol)?.timestamp??0)>q.timestamp) return
          quotes.set(q.symbol,q)
          if (!paintTimer) paintTimer=setTimeout(repaint,200)
        }
      } catch { /* Invalid messages cannot change the display. */ }
    }
    ws.onclose=event=>{
      if (socket!==ws) return
      if (!sessionOpen(Date.now()) || ![1000,1006,1011].includes(event.code)) {
        reset()
        status('行情連線已結束，請確認權限與連線數。')
        return
      }
      socket=null
      channels=undefined
      const t=quotes.get(symbol)
      if (t) quotes.set(symbol,{...t,polled:true})
      follow()
      if (active) render()
      void backup.check()
      reconnectLater()
    }
  }
  function startQuotes() {
    const sessionDay=taipeiDay(Date.now())
    const openedDuringTrading=sessionOpen(Date.now())
    heartbeat=setInterval(()=>{
      if (taipeiDay(Date.now())!==sessionDay || (openedDuringTrading && !sessionOpen(Date.now()))) {
        reset()
        status('一般交易時段已結束，已中斷連線。')
      } else {
        if (openedDuringTrading) void backup.check()
        onPrices(quotes)
        if (active) render()
      }
    },5000)
    if (openedDuringTrading) scheduleCheck()
    try {startSocket()} catch {follow(); reconnectLater()}
  }
  async function update(id: number, stock: string) {
    if (id !== generation || !active || !key) return
    try {
      requestBudget()
      lastRequest = Date.now()
      const next = await candles(stock, key, false)
      if (id !== generation) return
      minuteReady=next.length>0
      if (!next.length && heartbeat && sessionOpen(Date.now())) {
        render()
        status('尚未收到這檔的分 K，等待成交。')
        timer=setTimeout(()=>void loadStock(),30000)
        return
      }
      if (!next.length && heartbeat) {
        status('此股尚無分 K，僅顯示可用報價。')
        return
      }
      if (!next.length) throw new Error('無有效分鐘 K')
      bars = next.filter(b => taipeiDay(b.timestamp) === taipeiDay(next.at(-1)!.timestamp))
      draw()
      render()
      if (!sessionOpen(Date.now())) {
        if (channels) follow()
        else status('目前非一般交易時段。顯示最近一個交易日分鐘 K。')
        if (!heartbeat) $('live-start').removeAttribute('disabled')
      } else if (channels || !socket) {
        follow()
      }
      if (key && sessionOpen(Date.now()) && active && !document.hidden) {
        timer = setTimeout(() => void update(id, stock), 30000)
      }
    } catch (error) {
      if (id !== generation || stopOnDenial(error)) return
      minuteReady=false
      if (heartbeat && sessionOpen(Date.now())) {
        status('分 K 暫時無法更新，30 秒後重試。個股報價繼續更新。')
        render()
        timer=setTimeout(()=>void loadStock(),30000)
      } else if (heartbeat) {
        status('無法載入分鐘 K，僅顯示可用報價。')
      } else {
        reset()
        status('行情查詢失敗，請確認權限後重新連線。')
      }
    }
  }
  async function loadStock() {
    const id=generation, stock=symbol
    if (!key || !active) return
    await update(id,stock)
    if (id!==generation || !minuteReady || !bars.length) return
    try {
      requestBudget()
      const history=await candles(stock,key,true)
      if (id!==generation) return
      forest=fitMinuteRisk(history,taipeiDay(Date.now()))
      render()
    } catch {
      if (id===generation) status('分鐘 K 已載入，但歷史訓練資料無法取得，風險模型暫停。')
    } finally {
      if (id===generation && !heartbeat) key=''
    }
  }
  $('live-start').onclick=()=>{
    const supplied=keyField().value.trim()
    if (!supplied || supplied.length>512 || /\s/.test(supplied)) return status('請輸入個人行情 API 金鑰。')
    if (Date.now()-lastRequest<3000) return status('請稍候再查詢。')
    reset()
    key=supplied
    $('live-stop').hidden=false
    onPrices(quotes)
    $('live-start').setAttribute('disabled','')
    status('載入分鐘 K 與最近歷史資料…')
    if (quoteDay(Date.now())) startQuotes()
    void loadStock()
  }
  $('live-stop').onclick=()=>{reset();status('已中斷連線並清除個人金鑰及行情。')}
  intervalField().onchange=draw
  document.addEventListener('visibilitychange',()=>{
    if (document.hidden && (key || keyField().value || bars.length || socket)) {
      reset()
      status('分頁轉入背景，已中斷連線並清除行情。')
    }
  })
  window.addEventListener('pagehide',reset)
  return (code:string,visible:boolean)=>{
    const changed=code!==symbol
    const entering=visible && !active
    if (changed || !visible) keyField().value=''
    if ((changed || !visible) && !heartbeat && (bars.length || key)) reset()
    symbol=code
    active=visible
    if (!heartbeat) {
      if (changed || !visible) status('未連線 · 仍可使用盤後日 K 研究。')
      return
    }
    if (changed || !visible) {
      generation++
      clearTimeout(timer)
      clearTimeout(debounce)
      drawing?.cancel()
      if (changed) {
        if (sessionOpen(Date.now())) scheduleCheck()
        minuteReady=false
        bars=[]
        forest=null
        series=''
        drawing?.clearSession()
        view?.applyNewData([])
        $('live-cards').replaceChildren()
        $('minute-tools').hidden=$('live-chart').hidden=true
      }
    }
    follow()
    if (visible && (changed || entering)) {
      if (bars.length) {draw();render()}
      clearTimeout(debounce)
      debounce=setTimeout(()=>void loadStock(),Math.max(500,2000-(Date.now()-lastRequest)))
    }
  }
}
