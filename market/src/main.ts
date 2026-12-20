import './style.css'
import { renderSwing, renderRisk } from './studies'
import { initAccount, track } from './account'
import { createIcons, Radar, Search, X, Star, RefreshCw, ChartCandlestick, Landmark,
  Layers, FlaskConical, Spline, Minus, ListFilter, Undo2, Trash2, Upload, Activity, TrendingUp } from 'lucide'
import { setupChart } from './chart'
import { createLivePanel } from './live'
import { color, fmt, pct, type Snapshot, type Stock } from './data'
import { prices } from './finmind'
import { brokerPanel, renderBonds, renderResearch } from './panels'

const $ = (id: string) => document.getElementById(id)!
const input = $('search') as HTMLInputElement
const chart = setupChart()
const live = createLivePanel()
let selectBroker: ReturnType<typeof brokerPanel>
const today = new Intl.DateTimeFormat('sv-SE', {timeZone: 'Asia/Taipei'}).format(new Date())
const embedded = window.parent !== window
let filter = 'cb'
let code = ''
let snapshot: Snapshot
let revision = 0
let tab = 'chart'
const refreshed = new Set<string>()
const favorites = new Set<string>()
try {
  for (const id of JSON.parse(localStorage.getItem('cb-radar:stars') ?? '[]')) favorites.add(id)
} catch { /* A private browser may block storage. */ }

createIcons({icons:{Radar, Search, X, Star, RefreshCw, ChartCandlestick, Landmark,
  Layers, FlaskConical, Spline, Minus, ListFilter, Undo2, Trash2, Upload, Activity, TrendingUp}})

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
    if (query) return [id, stock.name, ...stock.bonds.flatMap(b => [b.id,b.name])]
      .some(t => t.toLowerCase().includes(query))
    if (filter === 'star') return favorites.has(id)
    return filter === 'all' || stock.bonds.some(b => b.active)
  })
  $('count').textContent = entries.length + ' 檔股票'
  const list = $('list')
  list.replaceChildren()
  if (!entries.length) {
    list.textContent = filter === 'star' && !query ? '按股票名稱旁的星號加入自選。' : '找不到符合的股票。'
    return
  }
  let offset = 0
  function next() {
    for (const [id, stock] of entries.slice(offset, offset + 50)) {
      const {last, change} = quote(stock)
      const row = document.createElement('button')
      row.className = 'stock' + (id === code ? ' active' : '')
      row.dataset.code = id
      const title = document.createElement('span')
      title.textContent = stock.name
      const symbol = document.createElement('small')
      symbol.textContent = id + (favorites.has(id) ? '  ★' : '')
      title.append(symbol)
      const value = document.createElement('span')
      value.textContent = fmt(last)
      const delta = document.createElement('small')
      delta.textContent = pct(change)
      delta.className = color(change)
      value.append(delta)
      row.append(title, sparkline(stock, color(change)), value)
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
  const {last, change} = quote(stock)
  $('name').textContent = stock.name
  $('symbol').textContent = code + '　' + stock.market
  $('last').textContent = fmt(last)
  $('last').className = $('change').className = color(change)
  $('change').textContent = pct(change)
  $('source').textContent = (refreshed.has(code) ? 'FinMind' : '盤後') + ' · ' + (stock.bars.at(-1)?.[0] ?? '未載入').replaceAll('-', '‑')
  $('favorite').classList.toggle('starred',favorites.has(code))
  $('favorite').setAttribute('aria-label',favorites.has(code) ? '移除自選' : '加入自選')
  renderBonds(stock, snapshot.day)
  chart(code, stock.bars)
  renderRisk(stock, snapshot)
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
  if (tab === 'research') switchTab('chart')
  if (!stock.bars.length) refresh()
}

async function refresh() {
  const request = ++revision
  const stock = snapshot.stocks[code]
  $('notice').textContent = '正在向 FinMind 查詢日 K…'
  $('refresh').setAttribute('disabled','')
  try {
    const bars = await prices(code, today)
    if (revision !== request) return
    if (!bars.length || bars.at(-1)![0] < (stock.bars.at(-1)?.[0] ?? '')) {
      throw new Error('未取得較新的有效行情，保留本機資料。')
    }
    stock.bars = bars
    refreshed.add(code)
    renderQuote()
    renderList()
    selectBroker(code, bars.at(-1)![0], true)
    $('notice').textContent = '已更新本檔日 K。CB 與模型仍使用匯出時的快照。'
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
  }
  $('refresh').onclick = refresh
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
  renderResearch(snapshot.research)
  const id = new URLSearchParams(location.search).get('stock') ?? '6184'
  select(Object.hasOwn(snapshot.stocks,id) ? id : Object.keys(snapshot.stocks)[0])
}

if (embedded) {
  const send = (type: string, params: object) =>
    window.parent.postMessage({isStreamlitMessage:true, type:'streamlit:' + type, ...params}, '*')
  send('componentReady',{apiVersion:1})
  send('setFrameHeight',{height:820})
}

fetch('./snapshot.json').then(response => {
  if (!response.ok) throw new Error()
  return response.json()
}).then(ready).catch(() => {
  $('error').hidden = false
  $('error').textContent = '行情快照無法載入。請在專案根目錄執行 python market_snapshot.py，重新建置後再開啟。'
})
