import { ActionType, init, TooltipShowRule, LineType, type Overlay, type OverlayCreate } from 'klinecharts'
import { aggregate, fmt, color, type Bar, type Period } from './data'

type Drawing = Pick<Overlay, 'id' | 'name' | 'points'>
const upColor = '#fc6975'
const downColor = '#1dc9a2'
const noChangeColor = '#94a2b4'
const palette = { upColor, downColor, noChangeColor }
const axis = { tickText: {color: '#91a2b9', size: 11}, axisLine: {color: '#263449'}, tickLine: {show: false} }
const grid = { color: '#1e2a39', style: LineType.Solid }
const $ = (id: string) => document.getElementById(id)!

function loadDrawings(key: string): Drawing[] {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? '[]')
    return Array.isArray(saved) ? saved : []
  } catch {
    return []
  }
}

export function setupChart() {
  const view = init($('canvas'), {timezone: 'Asia/Taipei', styles: 'dark'})!
  view.setStyles({
    grid: {horizontal: grid, vertical: grid}, xAxis: axis, yAxis: axis,
    candle: {
      bar: {...palette, upBorderColor: upColor, downBorderColor: downColor,
            upWickColor: upColor, downWickColor: downColor},
      tooltip: {showRule: TooltipShowRule.None},
      priceMark: {last: palette, high: {color: '#c8d3e2'}, low: {color: '#c8d3e2'}},
    },
    indicator: {bars: [{...palette}], lines: ['#ffbf5e','#7498ff','#ca8cff','#23bbaa'].map(
      color => ({color, size: 1.4, style: LineType.Solid, smooth: false, dashedValue: []}))},
    separator: {color: '#293649'},
    overlay: {line: {color: '#72bcff', size: 2}},
  })
  view.setPriceVolumePrecision(2, 0)
  const sub = view.createIndicator('VOL', false, {height: 115})!
  const average = $('average') as HTMLSelectElement
  const indicator = $('indicator') as HTMLSelectElement
  const changeAverage = () => {
    view.removeIndicator('candle_pane')
    if (!average.value) return
    const config = average.value === 'BOLL' ? {name: 'BOLL'} : {name: average.value, calcParams: [5, 10, 20]}
    view.createIndicator(config, false, {id:'candle_pane'})
  }
  changeAverage()
  average.onchange = changeAverage
  indicator.onchange = () => view.createIndicator(indicator.value, false, {id: sub, height: 115})
  let redraw = false
  let lastWidth = $('canvas').clientWidth
  new ResizeObserver(() => {
    const width = $('canvas').clientWidth
    if (!width) return
    view.resize()
    if (redraw || width !== lastWidth) draw()
    lastWidth = width
  }).observe($('canvas'))

  let period: Period = 'day'
  let code = ''
  let bars: Bar[] = []
  let shown: Bar[] = []
  let drawings: Drawing[] = []
  let pending: string | null = null
  let restoring = false
  const storageKey = () => 'cb-radar:lines:' + code + ':' + period
  function save() {
    try {
      localStorage.setItem(storageKey(), JSON.stringify(drawings))
    } catch {
      $('hint').textContent = '裝置儲存空間不足，這次的畫線只保留在畫面上。'
    }
  }
  function idle() {
    pending = null
    $('hint').textContent = ''
    document.querySelectorAll('#draw .selected').forEach(b => b.classList.remove('selected'))
  }
  function cancel() {
    if (pending) view.removeOverlay(pending)
    idle()
  }
  function remember(overlay: Overlay) {
    const points = overlay.points.map(({timestamp, value, dataIndex}) =>
      timestamp ? {timestamp, value} : {dataIndex, value})
    const line = {id: overlay.id, name: overlay.name, points}
    const index = drawings.findIndex(d => d.id === line.id)
    if (index >= 0) drawings[index] = line
    else drawings.push(line)
    idle()
    save()
  }
  function create(config: OverlayCreate) {
    return view.createOverlay({
      ...config,
      onDrawEnd: ({overlay}) => { remember(overlay); return false },
      onPressedMoveEnd: ({overlay}) => { remember(overlay); return false },
      onRemoved: ({overlay}) => {
        if (!restoring) {
          drawings = drawings.filter(d => d.id !== overlay.id)
          save()
        }
        return false
      },
    }, 'candle_pane') as string | null
  }
  function showBar(bar?: Bar) {
    if (!bar) {
      $('ohlc').textContent = '尚無可核對的日 K，請點右上角更新。'
      return
    }
    const [day, open, high, low, close, volume] = bar
    $('ohlc').innerHTML = '<b>' + day + '</b>' + ['開','高','低','收','量'].map((label, i) => {
      const value = [open, high, low, close, volume][i]
      return '<span>' + label + ' <em class="' + (i === 3 ? color(close - open) : '') + '">' +
        fmt(value, i === 4 ? 0 : 2) + '</em></span>'
    }).join('')
  }
  view.subscribeAction(ActionType.OnCrosshairChange, data => showBar(shown[data.dataIndex] ?? shown.at(-1)))
  function draw() {
    redraw = !$('canvas').clientWidth
    if (redraw) return
    cancel()
    restoring = true
    view.removeOverlay()
    restoring = false
    shown = aggregate(bars, period)
    showBar(shown.at(-1))
    $('range').textContent = shown.length ? shown[0][0] + ' — ' + bars.at(-1)![0] + ' · ' + shown.length + ' 根' : ''
    view.setOffsetRightDistance(24)
    view.setBarSpace(Math.max(4, Math.min(22, ($('canvas').clientWidth - 94) / Math.min(80, shown.length || 1))))
    view.applyNewData(shown.map(([date, open, high, low, close, volume]) =>
      ({timestamp: Date.parse(date + 'T00:00:00+08:00'), open, high, low, close, volume})), false)
    drawings = loadDrawings(storageKey())
    if (shown.length) drawings.forEach(create)
    view.scrollToRealTime()
  }
  document.querySelectorAll<HTMLButtonElement>('[data-period]').forEach(button => {
    button.onclick = () => {
      period = button.dataset.period as Period
      $('periods').querySelector('.selected')?.classList.remove('selected')
      button.classList.add('selected')
      draw()
    }
  })
  document.querySelectorAll<HTMLButtonElement>('[data-tool]').forEach(button => {
    button.onclick = () => {
      const wasActive = button.classList.contains('selected')
      cancel()
      if (wasActive || !shown.length) return
      button.classList.add('selected')
      const name = button.dataset.tool!
      $('hint').textContent = (name === 'horizontalStraightLine' ? '點一下價格位置' : '依序點選起點與終點') + '，再按工具可取消。'
      pending = create({name})
    }
  })
  $('undo').onclick = () => {
    if (pending) return cancel()
    const line = drawings.at(-1)
    if (line) view.removeOverlay(line.id)
  }
  $('clear').onclick = () => {
    cancel()
    if (drawings.length && window.confirm('清除這檔股票在此週期的所有畫線？')) view.removeOverlay()
  }
  document.addEventListener('keydown', e => { if (e.key === 'Escape') cancel() })
  return (symbol: string, daily: Bar[]) => {
    cancel()
    code = symbol
    bars = daily
    draw()
  }
}
