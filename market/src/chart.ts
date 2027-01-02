import { ActionType, init, TooltipShowRule, LineType } from 'klinecharts'
import { aggregate, fmt, color, type Bar, type Period } from './data'

import { drawingTools } from './drawings'

const upColor = '#fc6975'
const downColor = '#1dc9a2'
const noChangeColor = '#94a2b4'
const palette = { upColor, downColor, noChangeColor }
const axis = { tickText: {color: '#91a2b9', size: 11}, axisLine: {color: '#263449'}, tickLine: {show: false} }
const grid = { color: '#1e2a39', style: LineType.Solid }
const $ = (id: string) => document.getElementById(id)!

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
  let preview: Bar|undefined
  let cursor = -1
  const current = () => preview ? [...bars.filter(b=>b[0]<preview![0]),preview] : bars
  function describe() {
    const latest = preview?.[0]??bars.at(-1)?.[0]
    $('range').textContent = shown.length ? shown[0][0] + ' — ' + latest + ' · ' + shown.length + ' 根' : ''
    $('units').textContent = preview?'盤中暫估 · 整股量按每張千股換算':'原始股價 · 單位為元、股'
  }
  const drawing = drawingTools(view,$('draw'),true)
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
  view.subscribeAction(ActionType.OnCrosshairChange, data => {cursor=data.dataIndex;showBar(shown[cursor] ?? shown.at(-1))})
  function draw() {
    redraw = !$('canvas').clientWidth
    shown = aggregate(current(),period)
    if (redraw) {
      view.applyNewData([])
      return
    }
    showBar(shown.at(-1))
    describe()
    view.setOffsetRightDistance(24)
    view.setBarSpace(Math.max(4, Math.min(22, ($('canvas').clientWidth - 94) / Math.min(80, shown.length || 1))))
    view.applyNewData(shown.map(([date, open, high, low, close, volume]) =>
      ({timestamp: Date.parse(date + 'T00:00:00+08:00'), open, high, low, close, volume})), false)
    drawing.show(shown.length ? 'cb-radar:lines:' + code + ':' + period : '')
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
  function expand(on:boolean) {
    document.body.classList.toggle('chart-expanded',on)
    $('expand').setAttribute('aria-pressed',String(on))
    $('expand').lastChild!.textContent=on?'縮小':'大圖'
  }
  $('expand').onclick = () => expand(!document.body.classList.contains('chart-expanded'))
  document.addEventListener('keydown',e=>{if(e.key==='Escape') expand(false)})
  return {
    load(symbol:string,daily:Bar[],live?:Bar) {
      drawing.cancel()
      code=symbol
      bars=daily
      preview=live
      draw()
    },
    tick(symbol:string,live?:Bar) {
      if (symbol!==code || preview===live) return
      preview=live
      if (!live || !shown.length || !$('canvas').clientWidth) return draw()
      shown=aggregate(current(),period)
      const [date,open,high,low,close,volume]=shown.at(-1)!
      view.updateData({timestamp:Date.parse(date+'T00:00:00+08:00'),open,high,low,close,volume})
      showBar(shown[cursor]??shown.at(-1))
      describe()
    },
  }
}
