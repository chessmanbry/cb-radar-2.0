import { init, type Chart } from 'klinecharts'
import { Capacitor, CapacitorHttp } from '@capacitor/core'
import { fmt, pct } from './data'
import { $, metric, text } from './ui'
import { aggregateMinutes, fitMinuteRisk, minuteSetup, normalizeMinutes, sessionMinute, taipeiDay, type Minute } from './minute-model'

const endpoint = 'https://api.fugle.tw/marketdata/v1.0/stock/'
const socketEndpoint = 'wss://api.fugle.tw/marketdata/v1.0/stock/streaming'
const keyField = () => $('fugle-key') as HTMLInputElement
const intervalField = () => $('minute-interval') as HTMLSelectElement
const sessionOpen = (now: number) => {
  const day = new Date(now + 8 * 3600000).getUTCDay()
  return day > 0 && day < 6 && sessionMinute(now) >= 540 && sessionMinute(now) < 810
}
const time = (ms: number) => new Date(ms).toLocaleString('zh-TW', {timeZone: 'Asia/Taipei', hour12: false})

async function candles(symbol: string, key: string, historical: boolean) {
  if (!/^\d{4}$/.test(symbol)) throw new Error('目前僅支援四碼上市櫃個股')
  const params = new URLSearchParams({timeframe: '1', sort: 'asc'})
  if (historical) {
    params.set('from', taipeiDay(Date.now() - 12 * 86400000))
    params.set('to', taipeiDay(Date.now() - 86400000))
  }
  const url = endpoint + (historical ? 'historical' : 'intraday') + '/candles/' + symbol + '?' + params
  const headers = {'X-API-KEY': key}
  let code: number
  let payload: unknown
  if (Capacitor.isNativePlatform()) {
    const res = await CapacitorHttp.get({url, headers, disableRedirects: true,
      connectTimeout: 10000, readTimeout: 20000})
    code = res.status
    payload = res.data
  } else {
    const res = await fetch(url, {headers, credentials: 'omit', redirect: 'error',
      cache: 'no-store', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(20000)})
    code = res.status
    if (!res.ok) throw new Error(code === 429 ? '額度已達上限，已停止查詢' : '富果查詢失敗，請核對個人金鑰及資料權限')
    payload = await res.json()
  }
  if (code !== 200) throw new Error(code === 429 ? '額度已達上限，已停止查詢' : '富果查詢失敗，請核對個人金鑰及資料權限')
  return normalizeMinutes(payload, symbol)
}

export function createLivePanel() {
  let symbol = ''
  let active = false
  let connected = false
  let generation = 0
  let key = ''
  let socket: WebSocket | null = null
  let timer: ReturnType<typeof setTimeout> | undefined
  let quote: {price: number; timestamp: number} | null = null
  let bars: Minute[] = []
  let forest: ReturnType<typeof fitMinuteRisk> = null
  let view: Chart | null = null
  let lastRequest = 0
  let lastRender = 0
  const status = (message: string) => { $('live-status').textContent = message }
  function reset() {
    generation++
    clearTimeout(timer)
    socket?.close()
    socket = null
    connected = false
    key = ''
    keyField().value = ''
    quote = null
    bars = []
    forest = null
    $('live-cards').replaceChildren()
    view?.applyNewData([])
    $('live-chart').hidden = true
    $('live-start').removeAttribute('disabled')
  }
  function draw() {
    if (!active || !bars.length) return
    const host = $('live-chart')
    host.hidden = false
    if (!view) {
      view = init(host, {timezone:'Asia/Taipei', styles:'dark'})!
      view.setStyles({candle: {bar: {upColor:'#fc6975', downColor:'#1dc9a2',
        upBorderColor:'#fc6975', downBorderColor:'#1dc9a2', upWickColor:'#fc6975', downWickColor:'#1dc9a2'}}})
      view.createIndicator('VOL', false, {height:72})
      new ResizeObserver(() => { if (host.clientWidth) view?.resize() }).observe(host)
    }
    view.resize()
    view.applyNewData(aggregateMinutes(bars, Number(intervalField().value)))
  }
  function render() {
    const root = $('live-cards')
    root.replaceChildren()
    const last = bars.at(-1)
    if (!last) return
    const now = Date.now()
    const fresh = connected && sessionOpen(now) && !!quote &&
      quote.timestamp <= now && now - quote.timestamp <= 120000 &&
      taipeiDay(quote.timestamp) === taipeiDay(now) &&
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
  function startSocket(id: number, stock: string) {
    if (!sessionOpen(Date.now())) return
    const ws = new WebSocket(socketEndpoint)
    socket = ws
    ws.onopen = () => {
      if (generation !== id) return ws.close()
      ws.send(JSON.stringify({event:'auth', data:{apikey:key}}))
    }
    ws.onmessage = ({data}) => {
      if (generation !== id || typeof data !== 'string' || data.length > 65536) return
      try {
        const message = JSON.parse(data)
        if (message.event === 'authenticated') {
          ws.send(JSON.stringify({event:'subscribe', data:{channel:'trades', symbol:stock}}))
        } else if (message.event === 'subscribed') {
          connected = true
          status('富果即時成交串流已訂閱 · 1 分 K 每 30 秒更新')
        } else if (message.event === 'error') {
          status('即時串流被拒絕，請確認權限及其他裝置是否已連線。')
          connected = false
          ws.close()
        } else if (['data','snapshot'].includes(message.event) && message.channel === 'trades') {
          const trade = message.data
          const timestamp = trade?.time / 1000
          if (trade?.symbol === stock && !trade.isTrial && typeof trade.price === 'number' &&
              Number.isFinite(trade.price) && trade.price > 0 && Number.isFinite(timestamp) &&
              timestamp <= Date.now() && (!quote || timestamp >= quote.timestamp)) {
            quote = {price:trade.price, timestamp}
            if (Date.now() - lastRender >= 250) {
              lastRender = Date.now()
              render()
            }
          }
        }
      } catch { /* Malformed messages cannot change the display. */ }
    }
    ws.onclose = () => {
      if (generation !== id) return
      connected = false
      status('即時串流已中斷；保留帶時間的行情。請重新連線。')
      render()
    }
  }
  async function update(id: number, stock: string) {
    if (id !== generation || !active || !key) return
    try {
      lastRequest = Date.now()
      const next = await candles(stock, key, false)
      if (id !== generation) return
      if (!next.length) throw new Error('富果暫無有效分鐘 K')
      bars = next.filter(b => taipeiDay(b.timestamp) === taipeiDay(next.at(-1)!.timestamp))
      draw()
      render()
      if (!sessionOpen(Date.now())) {
        socket?.close()
        connected = false
        key = ''
        status('目前非一般交易時段。顯示最近一個交易日分鐘 K。')
        $('live-start').removeAttribute('disabled')
      } else if (!connected) {
        status('已載入富果分鐘 K，等待即時成交串流。')
      }
      if (sessionOpen(Date.now()) && active && !document.hidden) {
        timer = setTimeout(() => void update(id, stock), 30000)
      }
    } catch {
      if (id !== generation) return
      key = ''
      socket?.close()
      connected = false
      status('行情查詢失敗或額度已滿；已停止更新。請確認權限後重新連線。')
      render()
      $('live-start').removeAttribute('disabled')
    }
  }
  $('live-start').onclick = async () => {
    const supplied = keyField().value.trim()
    if (!supplied || supplied.length > 512 || /\s/.test(supplied)) return status('請輸入個人富果 API 金鑰。')
    if (Date.now() - lastRequest < 3000) return status('請稍候再查詢。')
    reset()
    key = supplied
    const id = generation
    const stock = symbol
    $('live-start').setAttribute('disabled','')
    status('載入分鐘 K 與最近歷史資料…')
    if (sessionOpen(Date.now())) startSocket(id, stock)
    await update(id, stock)
    if (id !== generation || !bars.length) return
    try {
      const history = await candles(stock, supplied, true)
      if (id !== generation) return
      forest = fitMinuteRisk(history, taipeiDay(Date.now()))
      render()
    } catch {
      if (id === generation) status('分鐘 K 已載入，但歷史訓練資料無法取得；風險模型暫停。')
    }
  }
  $('live-stop').onclick = () => { reset(); status('已中斷連線並清除個人金鑰及行情。') }
  intervalField().onchange = draw
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && key) { reset(); status('已因分頁切換至背景而中斷連線。') }
  })
  window.addEventListener('pagehide', reset)
  return (code: string, visible: boolean) => {
    if (code !== symbol || (active && !visible)) {
      reset()
      symbol = code
      status('選定 '+code+'，尚未連線。')
    }
    active = visible
  }
}
