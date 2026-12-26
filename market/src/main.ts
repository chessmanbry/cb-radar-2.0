import './style.css'
import { renderSwing, renderRisk } from './studies'
import { initAccount, track } from './account'
import { createIcons, Radar, Search, X, Star, RefreshCw, ChartCandlestick, Landmark,
  Layers, FlaskConical, Maximize2, Upload, Activity, TrendingUp } from 'lucide'
import { initStrategy } from './strategy'
import { setupChart } from './chart'
import { screen, readChange } from './signals'
import { createBoard, miniTags } from './board'
import { publicCloses } from './closing'
import { isLive, sessionOpen, type Tape } from './tape'
import { createLivePanel } from './live'
import { color, fmt, pct, type Snapshot, type Stock } from './data'
import { prices } from './finmind'
import { brokerPanel, renderBonds, renderResearch } from './panels'

const $ = (id: string) => document.getElementById(id)!
const input = $('search') as HTMLInputElement
const chart = setupChart()
let strategy: ReturnType<typeof initStrategy>
let selectBroker: ReturnType<typeof brokerPanel>
const today = () => new Intl.DateTimeFormat('sv-SE', {timeZone: 'Asia/Taipei'}).format(new Date())
const embedded = window.parent !== window
let filter = 'cb'
let code = ''
let snapshot: Snapshot
let research: Snapshot
let board: ReturnType<typeof createBoard>
let analysis: ReturnType<typeof screen>
function rebuildSignals() {
  analysis=screen(research,closing.reports,closing.series)
  board.render(analysis,code)
}
let revision = 0
let tab = 'chart'
const favorites = new Set<string>()
try {
  for (const id of JSON.parse(localStorage.getItem('cb-radar:stars') ?? '[]')) favorites.add(id)
} catch { /* A private browser may block storage. */ }

createIcons({icons:{Radar, Search, X, Star, RefreshCw, ChartCandlestick, Landmark,
  Layers, FlaskConical, Maximize2, Upload, Activity, TrendingUp}})

let tapes = new Map<string,Tape>()
const clock = new Intl.DateTimeFormat('zh-TW',{timeZone:'Asia/Taipei',hourCycle:'h23',hour:'2-digit',minute:'2-digit',second:'2-digit'})
const closing = publicCloses(()=>{
  rebuildSignals()
  renderList()
  updateHeader()
  closing.show(code)
  chart.load(code,closing.series(code,snapshot.stocks[code]),tapes.get(code)?.dayBar)
},select)
function tapeBar(t:Tape) {
  const strip=document.createElement('div')
  strip.className='pressure'
  const values=[t.bid??0,t.unclassified??0,t.ask??0]
  const total=values.reduce((a,b)=>a+b,0)
  for (const size of values) {
    const segment=document.createElement('span')
    segment.style.width=(total?100*size/total:0)+'%'
    strip.append(segment)
  }
  strip.title='內盤 '+fmt(t.bid,0)+' / 未分類 '+fmt(t.unclassified,0)+' / 外盤 '+fmt(t.ask,0)+' 張'
  strip.setAttribute('aria-label',strip.title)
  return strip
}
function updateHeader() {
  const stock=snapshot.stocks[code]
  const bars=closing.series(code,stock)
  const t=tapes.get(code)
  const {last,change}=quote({...stock,bars})
  const delta=t?t.change:closingChange(code,bars,change)
  $('last').textContent=fmt(t?.price??last)
  $('last').className=$('change').className=color(delta)
  $('change').textContent=pct(delta)
  $('source').textContent=t ? (isLive(t)?(t.polled?'定時查價 ':'即時 '):sessionOpen(Date.now())?'最近成交 ':'盤後 ')+clock.format(t.timestamp) :
    (bars.length ? '收盤價 · '+bars.at(-1)![0].replaceAll('-', '‑') : '尚無收盤價')
  $('price-heading').textContent=tapes.size?'● 即時　◷ 定時　無時間為收盤':'收盤價 / 漲跌幅'
  const started=!$('live-stop').hidden
  $('quote-options').hidden=!!t
  $('quote-state').textContent=started?(sessionOpen(Date.now())?'等待本檔成交資料':'非一般交易時段'):'即時報價需個人授權'
  $('quote-connect').hidden=started
  const box=$('flow-quote')
  box.hidden=!t
  if (t) {
    $('inside').textContent='內盤 '+fmt(t.bid,0)
    $('outside').textContent='外盤 '+fmt(t.ask,0)
    $('neutral').textContent='未分類 '+fmt(t.unclassified,0)+' · 張'
    box.querySelector('.pressure')!.replaceWith(tapeBar(t))
  }
}
function setRow(row:HTMLElement,id:string) {
  const t=tapes.get(id)
  const stock=snapshot.stocks[id]
  const bars=closing.series(id,stock)
  const {last,change}=quote({...stock,bars})
  const value=row.children[2]
  const delta=t?t.change:closingChange(id,bars,change)
  const label=document.createElement('small')
  label.textContent=pct(delta)
  label.className=color(delta)
  value.replaceChildren(fmt(t?.price??last),label)
  const live=t && isLive(t)
  row.classList.toggle('streaming',!!live)
  row.querySelector('span small')!.textContent=id+(favorites.has(id)?' ★':'')+(t?(live?(t.polled?' ◷':' ●'):sessionOpen(Date.now())?' 舊':' 收'):'')
  if (t) {
    const middle=document.createElement('div')
    middle.className='tape-mini'
    middle.append(tapeBar(t))
    const time=document.createElement('small')
    time.textContent=clock.format(t.timestamp)
    middle.append(time)
    row.children[1].replaceWith(middle)
  } else if (row.children[1].classList.contains('tape-mini')) {
    row.children[1].replaceWith(sparkline({...stock,bars},color(closingChange(id,bars,change))))
  }
}
let painted = new Set<string>()
const live = createLivePanel(favorites,quotes=>{
  tapes=quotes
  if (!code || !snapshot) return
  updateHeader()
  chart.tick(code,tapes.get(code)?.dayBar)
  for (const id of new Set([...painted,...quotes.keys()])) {
    const row=$('list').querySelector<HTMLElement>('[data-code="'+id+'"]')
    if (row) setRow(row,id)
  }
  painted=new Set(quotes.keys())
})
function closingChange(id:string,bars:Stock['bars'],fallback:number|null) {
  const market=snapshot.stocks[id].market
  const report=closing.reports.markets[market]
  if (!report?.moves || report.day!==bars.at(-1)?.[0]) return fallback
  return readChange(closing.reports,market,id,bars.at(-1))??null
}
function quote(stock: Stock) {
  const last = stock.bars.at(-1)?.[4]
  const prev = stock.bars.at(-2)?.[4]
  const change = last && prev ? last / prev - 1 : null
  return {last, change}
}

function sparkline(stock: Stock, direction: string) {
  const el = document.createElement('canvas')
  el.width = 132
  el.height = 58
  const context = el.getContext('2d')!
  const values = stock.bars.slice(-20).map(b => b[4])
  const min = Math.min(...values)
  const range = Math.max(...values) - min
  context.strokeStyle = direction === 'up' ? '#fc6975' : direction === 'down' ? '#1dc9a2' : '#94a2b4'
  context.lineWidth = 2.6
  values.forEach((value,i) => context.lineTo(i * 130 / Math.max(1,values.length - 1) + 1,
    range ? 54 - (value - min) * 50 / range : 29))
  context.stroke()
  return el
}

function renderList() {
  const query = input.value.trim().toLowerCase()
  const entries = Object.entries(snapshot.stocks).filter(([id, stock]) => {
    if (query) return [id, stock.name, ...analysis.signals.get(id)!.tags.map(t=>t.label), ...stock.bonds.flatMap(b => [b.id,b.name])]
      .some(t => t.toLowerCase().includes(query))
    if (filter === 'strong') return analysis.signals.get(id)!.strong
    if (filter === 'star') return favorites.has(id)
    return filter === 'all' || stock.bonds.some(b => b.active)
  })
  if (!query && filter==='strong') {
    const order=new Map(analysis.strong.map((s,i)=>[s.code,i]))
    entries.sort(([a],[b])=>order.get(a)!-order.get(b)!)
  }
  $('count').textContent = entries.length + ' 檔股票'
  const list = $('list')
  list.replaceChildren()
  if (!entries.length) {
    list.textContent = filter==='strong' && !query ? '目前沒有可列出的強勢股。' : filter === 'star' && !query ? '按股票名稱旁的星號加入自選。' : '找不到符合的股票。'
    return
  }
  let offset = 0
  function next() {
    for (const [id, stock] of entries.slice(offset, offset + 50)) {
      const bars=closing.series(id,stock)
      const {change}=quote({...stock,bars})
      const row = document.createElement('button')
      row.className = 'stock' + (id === code ? ' active' : '')
      row.dataset.code = id
      const title = document.createElement('span')
      title.textContent = stock.name
      const symbol = document.createElement('small')
      symbol.textContent = id + (favorites.has(id) ? '  ★' : '')
      title.append(symbol)
      const value = document.createElement('span')
      row.append(title, sparkline({...stock,bars},color(closingChange(id,bars,change))), value, miniTags(analysis.signals.get(id)!))
      setRow(row,id)
      row.onclick = () => select(id)
      list.append(row)
    }
    offset += 50
    if (offset < entries.length) {
      const more = document.createElement('button')
      more.textContent = '顯示更多'
      more.onclick = () => { more.remove(); next() }
      list.append(more)
    }
  }
  next()
}

function renderQuote() {
  const stock = snapshot.stocks[code]
  board.showTags(code)
  $('name').textContent = stock.name
  $('symbol').textContent = code + '　' + stock.market
  updateHeader()
  closing.show(code)
  $('study-day').textContent=stock.bars.at(-1)?.[0]??'尚無資料'
  $('favorite').classList.toggle('starred',favorites.has(code))
  $('favorite').setAttribute('aria-label',favorites.has(code) ? '移除自選' : '加入自選')
  renderBonds(stock, snapshot.day)
  chart.load(code,closing.series(code,stock),tapes.get(code)?.dayBar)
  renderRisk(stock, snapshot)
  if (tab === 'research') strategy(code)
  if (tab === 'swing') renderSwing(snapshot,code,openStock)
}

function select(id: string) {
  revision++
  code = id
  live(code, tab === 'intraday')
  $('picker').classList.remove('open')
  $('notice').textContent = ''
  $('refresh').removeAttribute('disabled')
  const stock = snapshot.stocks[id]
  selectBroker(id, stock.bars.at(-1)?.[0] ?? snapshot.day)
  renderQuote()
  $('list').querySelector('.active')?.classList.remove('active')
  $('list').querySelector('[data-code="' + code + '"]')?.classList.add('active')

  if (!stock.bars.length) refresh()
}

async function refresh() {
  const request = ++revision
  const stock = snapshot.stocks[code]
  $('notice').textContent = '正在向 FinMind 查詢日 K…'
  $('refresh').setAttribute('disabled','')
  try {
    const bars = await prices(code, today())
    if (revision !== request) return
    const previous = closing.series(code, stock).at(-1)
    const latest = bars.at(-1)
    if (!latest || latest[0] < (previous?.[0] ?? '')) {
      throw new Error('未取得較新的有效行情，保留本機資料。')
    }
    const unchanged=previous && previous.every((v,i)=>v===latest[i])
    if (!unchanged || stock.bars.length<bars.length) {
      stock.bars = bars
      renderQuote()
      renderList()
      selectBroker(code, latest[0], true)
    }
    $('notice').textContent = unchanged ? latest[0]+' 的日 K 沒有變動。更新日 K 無法取得盤中報價。' :
      '日 K 已更新至 '+latest[0]+'。CB 與模型仍使用匯出時的快照。'
  } catch (error) {
    if (revision === request) $('notice').textContent = (error as Error).message
  } finally {
    if (revision === request) $('refresh').removeAttribute('disabled')
  }
}

function openStock(id:string) {
  switchTab('chart')
  select(id)
  window.scrollTo({top:0})
}

function switchTab(id: string) {
  if (id === 'research') strategy(code)
  if (id === 'swing') renderSwing(snapshot,code,openStock)
  if (id !== tab) track(id)
  tab = id
  live(code, tab === 'intraday')
  document.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach(button => {
    const selected = button.dataset.tab === id
    button.classList.toggle('selected',selected)
    $(button.dataset.tab!).hidden = !selected
  })
}

function ready(data: Snapshot) {
  snapshot = data
  // Individual refreshes replace stock.bars. Screen against the public series only.
  research = {...data,stocks:Object.fromEntries(Object.entries(data.stocks).map(([id,s])=>[id,{...s}]))}
  board=createBoard(data.stocks,openStock)
  rebuildSignals()
  initAccount()
  selectBroker = brokerPanel(snapshot, select)
  $('stamp').textContent = 'CB 快照　' + data.day
  input.oninput = renderList
  $('favorite').onclick = () => {
    if (favorites.has(code)) favorites.delete(code)
    else favorites.add(code)
    try { localStorage.setItem('cb-radar:stars',JSON.stringify([...favorites])) }
    catch { $('notice').textContent = '裝置無法儲存，自選只會保留至本次瀏覽結束。' }
    $('favorite').classList.toggle('starred',favorites.has(code))
    $('favorite').setAttribute('aria-label', favorites.has(code) ? '移除自選' : '加入自選')
    renderList()
    live(code,tab==='intraday')
  }
  $('refresh').onclick = refresh
  $('quote-connect').onclick = () => {
    switchTab('intraday')
    document.querySelector<HTMLDetailsElement>('.feed-settings')!.open=true
    $('fugle-key').focus()
  }
  $('find').onclick = () => { $('picker').classList.add('open'); input.focus() }
  $('close-picker').onclick = () => $('picker').classList.remove('open')
  document.querySelectorAll<HTMLButtonElement>('[data-filter]').forEach(button => {
    button.onclick = () => {
      $('filters').querySelector('.selected')?.classList.remove('selected')
      button.classList.add('selected')
      filter = button.dataset.filter!
      input.value = ''
      renderList()
    }
  })
  document.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach(button => {
    button.onclick = () => switchTab(button.dataset.tab!)
  })
  renderList()
  strategy = initStrategy(snapshot)
  renderResearch(snapshot.research)
  const id = new URLSearchParams(location.search).get('stock') ?? '6184'
  select(Object.hasOwn(snapshot.stocks,id) ? id : Object.keys(snapshot.stocks)[0])
  const update=()=>void closing.update(research.stocks)
  update()
  setInterval(update,300000)
  document.addEventListener('visibilitychange',update)
  window.addEventListener('online',update)
}

if (embedded) {
  const send = (type: string, params: object) =>
    window.parent.postMessage({isStreamlitMessage:true, type:'streamlit:' + type, ...params}, '*')
  send('componentReady',{apiVersion:1})
  send('setFrameHeight',{height:820})
}

fetch('./snapshot.json',{cache:'no-cache'}).then(response => {
  if (!response.ok) throw new Error()
  return response.json()
}).then(ready).catch(() => {
  $('error').hidden = false
  $('error').textContent = '行情快照無法載入。請在專案根目錄執行 python market_snapshot.py，重新建置後再開啟。'
})
