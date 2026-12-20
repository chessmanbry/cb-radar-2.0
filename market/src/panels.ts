import { color, eventReturn, fmt, pct, type Snapshot, type Stock } from './data'
import { parseCSV, groupEvents, eventWindow, analyze, changes, periodStats, type Daily } from './brokers'
import { branches } from './finmind'

const $ = (id: string) => document.getElementById(id)!

function table(target: HTMLElement, headers: string[], rows: string[][], signColumn = -1) {
  const wrap = document.createElement('div')
  wrap.className = 'table-scroll'
  const grid = document.createElement('table')
  const heading = grid.createTHead().insertRow()
  headers.forEach(title => {
    const th = document.createElement('th')
    th.textContent = title
    heading.append(th)
  })
  const body = grid.createTBody()
  for (const row of rows) {
    const tr = body.insertRow()
    row.forEach((value, i) => {
      const cell = tr.insertCell()
      cell.textContent = value
      if (i === signColumn) cell.className = color(parseFloat(value.replaceAll(',', '')))
    })
  }
  wrap.append(grid)
  target.append(wrap)
}

function text(target: HTMLElement, tag: string, content: string) {
  const item = document.createElement(tag)
  item.textContent = content
  target.append(item)
}

export function renderBonds(stock: Stock, day: string) {
  const root = $('bonds')
  root.replaceChildren()
  const bonds = [...stock.bonds].sort((a,b) => (b.issued ?? '').localeCompare(a.issued ?? ''))
  text(root, 'h2', stock.name + ' · 可轉債行情')
  text(root, 'p', day + ' 收盤，債券價格以每百元面額表示。')
  const active = bonds.filter(b => b.active)
  if (active.length) {
    table(root, ['債券', '收盤價', '轉換價', '成交張數', '溢價率'], active.map(b =>
      [b.name + ' ' + b.id, fmt(b.close), fmt(b.conversion), fmt(b.volume, 0), pct(b.premium)]), 4)
  } else text(root, 'p', '這個日期沒有對應的存續 CB 行情。')
  text(root, 'h2', '發行履歷與現股報酬')
  text(root, 'p', '以發行日收盤為基準，計算第 5、20 筆後續日 K 的價格報酬。快照僅涵蓋已收錄債券，日期或行情不足時顯示 —。')
  const issued = bonds.filter(b => b.issued)
  if (issued.length) {
    table(root, ['債券', '發行日', '發行額（億）', '+5 筆', '+20 筆'], issued.map(b =>
      [b.name, b.issued!, fmt(b.amount == null ? null : b.amount / 1e8),
        pct(eventReturn(stock.bars,b.issued,5)), pct(eventReturn(stock.bars,b.issued,20))]))
  } else text(root, 'p', '目前未收錄這家公司的發行紀錄。')
}

export function renderResearch(research: Snapshot['research']) {
  const root = $('research')
  root.replaceChildren()
  text(root, 'h2', '可轉債資訊有助於分析股價嗎？')
  text(root, 'p', '全市場共同樣本 · A 使用股票近 1、5 期報酬，B 另加同公司 CB 均價和總量。預測下一份日報的收盤報酬，平均絕對誤差越低越好。')
  if (!research) {
    text(root, 'p', '這份快照尚未產生比較結果。請在研究端備妥至少 60 個訓練日與 20 個測試日，再匯出模型結果。')
    return
  }
  text(root, 'p', '訓練 ' + research.train.join(' 至 ') + '　測試 ' + research.test.join(' 至 ') + '　共 ' + fmt(research.n,0) + ' 筆測試樣本')
  table(root, ['模型', 'A 純現股', 'B 現股＋CB', '差異 B − A'], Object.entries(research.scores).map(
    ([name, {A, B}]) => [name,fmt(A,4),fmt(B,4),fmt(B-A,4)]))
  text(root, 'p', '單位為百分點。負差值表示這段測試期內加入 CB 後誤差較小。原始價格受除權息影響。')
}

function showComparison(root: HTMLElement, daily: Daily[], day: string, size: number) {
  const before = daily.filter(d => d.day < day)
  const after = daily.filter(d => d.day > day)
  const a = periodStats(before, size)
  const b = periodStats(after, size)
  const summary = (name: string, stats: typeof a) => [
    name, stats.count + '/' + size, fmt(stats.net,0), pct(stats.ratio),
  ]
  table(root, ['區間','核對天數','已核對淨額（股）','集中度'], [
    summary('基準日前', a), summary('基準日後', b),
  ], 2)
  if (a.ratio === null || b.ratio === null) {
    text(root, 'strong', '資料不足，暫不比較集中度。請確認觀察期已結束，且每天買賣兩側的總股數都與日 K 成交量相符。')
  } else {
    const delta = (b.ratio - a.ratio) * 100
    text(root, 'strong', '後期集中度' + (delta > 0 ? '上升 ' : delta < 0 ? '下降 ' : '變動 ') +
      fmt(Math.abs(delta)) + ' 個百分點，後期' + (b.net! > 0 ? '偏買超' : b.net! < 0 ? '偏賣超' : '買賣平衡') + '。')
    text(root, 'p', '分點可能同時代理多名投資人。集中度與連續買超只能作為觀察線索，無法證實主力或公司買回。')
    const ranked = changes(before, after)
    table(root, ['淨額增加前 15 分點','前期（股）','後期（股）','增量（股）','後期買超天數'],
      ranked.filter(r => r.delta > 0).slice(0,15).map(r =>
        [r.name + ' ' + r.id,fmt(r.before,0),fmt(r.after,0),fmt(r.delta,0),String(r.positive)]), 3)
  }
  table(root, ['日期','集中度','前 15 淨額（股）','買進','賣出','日 K 成交股數'],
    daily.map(d => [d.day + (d.day === day ? ' · 基準日' : ''),
      d.verified ? pct(d.net / d.total!) : d.brokers.length ? '量不符' : '缺明細',
      d.verified ? fmt(d.net,0) : '—',d.brokers.length ? fmt(d.buy,0) : '—',
      d.brokers.length ? fmt(d.sell,0) : '—',fmt(d.total,0)]), 1)
}

function showRanks(root: HTMLElement, daily: Daily[], day: string) {
  const available = daily.filter(d => d.brokers.length)
  if (!available.length) return text(root,'p','查無符合這檔股票及日期的分點明細。')
  const choose = document.createElement('select')
  choose.setAttribute('aria-label','查看每日分點')
  for (const d of available) choose.add(new Option(d.day + ' · ' + d.brokers.length + ' 分點',d.day))
  if (available.some(d => d.day === day)) choose.value = day
  const toggle = document.createElement('button')
  toggle.className = 'sort'
  const grid = document.createElement('div')
  root.append(toggle, choose, grid)
  function render(sellFirst: boolean) {
    toggle.textContent = sellFirst ? '賣超優先 ⇅' : '買超優先 ⇅'
    toggle.onclick = () => render(!sellFirst)
    choose.onchange = () => render(sellFirst)
    grid.replaceChildren()
    const data = available.find(d => d.day === choose.value)!
    if (!data.verified) text(grid,'p','明細與日 K 成交量未能核對，以下只列已載入的資料。')
    const sorted = sellFirst ? [...data.brokers].reverse() : data.brokers
    table(grid, ['分點','買賣超（股）','買進股數','賣出股數','買均價','賣均價'],
      sorted.map(b => [b.name + ' ' + b.id,fmt(b.net,0),fmt(b.buy,0),fmt(b.sell,0),
        fmt(b.buyPrice),fmt(b.sellPrice)]), 1)
  }
  render(false)
}

export function brokerPanel(snapshot: Snapshot, selectStock: (code: string) => void) {
  const date = $('broker-date') as HTMLInputElement
  const token = $('token') as HTMLInputElement
  const file = $('csv') as HTMLInputElement
  const windowSize = $('window') as HTMLSelectElement
  const picker = $('event') as HTMLSelectElement
  const filter = $('event-kind') as HTMLSelectElement
  const result = $('broker-result')
  const events = groupEvents(snapshot.events)
  const eventDays = snapshot.events.map(e => e.date).sort()
  if (eventDays.length) {
    $('coverage').textContent = '收錄事件 ' + eventDays[0] + ' 至 ' + eventDays.at(-1) +
      ' · 兩類皆有 ' + new Set(events.filter(e => e.both).map(e => e.code)).size + ' 家（含不同日）'
  }
  $('dual-count').textContent = '同日雙公告 ' + events.filter(e => e.dual).length + ' 組'
  let code = ''
  let requestID = 0
  function dates() {
    const calendar = snapshot.calendar.concat(snapshot.stocks[code].bars.map(b => b[0]))
    const {before,on,after} = eventWindow(calendar,date.value,Number(windowSize.value))
    return [...before,...on,...after]
  }
  function reset() {
    requestID++
    const key = code + '/' + date.value
    const event = events.find(e => e.key === key)
    picker.value = [...picker.options].some(o => o.value === key) ? key : ''
    const box = $('disclosure')
    box.replaceChildren()
    if (event) {
      text(box,'strong',event.caption)
      for (const item of event.items) text(box,'p',item.time + '　' + item.title)
      text(box,'small','公開資訊觀測站 · 董事會決議，實際發行與買回進度須另核對。')
    } else text(box,'p','可選擇公告切換股票與日期，或自行指定基準日。')
    const days = date.value ? dates() : []
    const size = Number(windowSize.value)
    const reaction = $('reaction')
    reaction.replaceChildren()
    if (size) {
      const prices = new Map(snapshot.stocks[code].bars.map(bar => [bar[0],bar]))
      const prior = days.filter(d => d < date.value).map(d => prices.get(d))
      const later = days.filter(d => d > date.value).map(d => prices.get(d))
      const base = prior.at(-1)?.[4]
      const complete = prior.length === size && later.length === size &&
        [...prior,...later].every(Boolean)
      const sum = (rows: typeof prior) => rows.reduce((v,b) => v + (b?.[5] ?? 0),0)
      const metrics = [
        ['前一交易日收盤', fmt(base)],
        ['後第 ' + size + ' 日收盤',fmt(later[size - 1]?.[4])],
        ['相對前收漲跌',pct(base && later[size-1] ? later[size-1]![4] / base - 1 : null)],
        ['後期量 / 前期量',complete ? fmt(sum(later) / sum(prior)) + ' 倍' : '—'],
      ]
      for (const [label,value] of metrics) {
        const item = document.createElement('div')
        text(item,'small',label)
        item.append(value)
        reaction.append(item)
      }
    }
    $('query').textContent = windowSize.value === '0' ? '查詢當日' : '查詢 ' + days.length + ' 日'
    result.textContent = days.length ? '觀察日期 ' + days[0] + ' 至 ' + days.at(-1) +
      ' · 每日一次 API 查詢，也可匯入 CSV。' : '沒有對應的交易日，請調整日期。'
  }
  function options() {
    const mode = filter.value
    const list = events.filter(e => mode === 'all' || (mode === 'dual' && e.dual) ||
      (mode === 'both' && e.both) || (mode === 'stock' && e.code === code) || e.items.some(i => i.kind === mode))
    picker.replaceChildren(new Option(list.length ? '選擇公告 · ' + list.length + ' 組' : '收錄期間無符合公告',''))
    for (const e of list) picker.add(new Option(e.caption,e.key))
    reset()
  }
  filter.onchange = options
  picker.onchange = () => choose(picker.value)
  function choose(key:string) {
    const event = events.find(e => e.key === key)
    if (!event) return
    if (code !== event.code) selectStock(event.code)
    date.value = event.date
    windowSize.value = '5'
    reset()
  }
  date.onchange = windowSize.onchange = reset
  async function display(source: string, load: (days:string[],request:number) => Promise<Record<string,unknown>[]>) {
    const request = ++requestID
    const selected = date.value
    const size = Number(windowSize.value)
    result.textContent = '正在讀取…'
    try {
      const days = dates()
      if (!days.length) throw new Error('沒有對應的交易日。')
      const records = await load(days, request)
      if (request !== requestID) return
      const daily = analyze(records,code,snapshot.stocks[code].bars,days)
      result.replaceChildren()
      text(result, 'h2', code + ' · ' + selected + ' · ' + source)
      if (size) showComparison(result,daily,selected,size)
      showRanks(result,daily,selected)
    } catch (error) {
      if (request === requestID) result.textContent = (error as Error).message
    }
  }
  $('query').onclick = () => {
    const secret = token.value.trim()
    token.value = ''
    if (!secret || !date.value) {
      reset()
      result.textContent = '請先填入個人 Sponsor Token 和查詢日期。'
      return
    }
    display('FinMind', async (days,request) => {
      const records: Record<string,unknown>[] = []
      for (const day of days) {
        if (request !== requestID) break
        result.textContent = '查詢分點 ' + day + '…'
        for (const row of await branches(code,day,secret)) {
          if (row.date === day && String(row.stock_id) === code) records.push(row)
        }
      }
      return records
    })
  }
  file.onchange = () => {
    const selected = file.files?.[0]
    file.value = ''
    if (!selected) return
    display('本機 CSV', async () => {
      const buffer = await selected.arrayBuffer()
      let contents
      try {
        contents = new TextDecoder('utf-8', {fatal:true}).decode(buffer)
      } catch {
        contents = new TextDecoder('big5').decode(buffer)
      }
      return parseCSV(contents)
    })
  }
  return (symbol: string, day: string, refresh = false) => {
    code = symbol
    if (!refresh) {
      date.value = day
      windowSize.value = '0'
    }
    token.value = ''
    const timeline = $('timeline')
    timeline.replaceChildren()
    for (const e of events.filter(e => e.code === code)) {
      const button = document.createElement('button')
      button.textContent = e.caption + '　查看分點 →'
      button.onclick = () => {
        filter.value = 'stock'
        options()
        choose(e.key)
        document.querySelector<HTMLButtonElement>('[data-tab="brokers"]')!.click()
      }
      timeline.append(button)
    }
    options()
  }
}
