import { OverlayMode, registerOverlay, type Chart, type Overlay, type OverlayFigure } from 'klinecharts'
import { createIcons, TrendingUp, Minus, Square, Ruler, Type, Magnet, Lock, EyeOff, Undo2, Redo2, Trash2 } from 'lucide'
import { colors, measure, readMarks, tools, type Mark, type Tool } from './marks'

for (const name of ['cbBox','cbMeasure','cbNote']) {
  registerOverlay({
    name, totalStep: name === 'cbNote' ? 2 : 3, needDefaultPointFigure:true,
    createPointFigures({coordinates,overlay,bounding}) {
      const [a,b] = coordinates
      if (!a) return []
      const ink = overlay.styles?.line?.color ?? colors[0]
      const label = (x:number,y:number,text:string): OverlayFigure => ({
        type:'text', attrs:{x:Math.min(bounding.width-6,Math.max(6,x)), y:Math.max(5,y-30),
          align:x>bounding.width/2?'right':'left',baseline:'top',text},
        styles:{color:ink,backgroundColor:'#142233',size:13,paddingLeft:5,paddingRight:5,paddingTop:3,paddingBottom:3},
      })
      if (name === 'cbNote') return [label(a.x,a.y,overlay.extendData),
        {type:'line',attrs:{coordinates:[a,{x:a.x,y:a.y-9}]}}]
      if (!b) return []
      const figures: OverlayFigure[] = [{type:'rect',
        attrs:{x:Math.min(a.x,b.x),y:Math.min(a.y,b.y),width:Math.abs(a.x-b.x),height:Math.abs(a.y-b.y)},
        styles:{style:'stroke_fill',color:ink+'1a',borderColor:ink,borderSize:1.5}}]
      if (name === 'cbMeasure') {
        figures.push({type:'line',attrs:{coordinates:[a,b]}},
          label(b.x,Math.min(a.y,b.y),measure(overlay.points[0].value!,overlay.points[1].value!)))
      }
      return figures
    },
  })
}

export function drawingTools(view: Chart, root: HTMLElement, persistent: boolean) {
  root.innerHTML = `
    <div class="ink-row" role="group" aria-label="畫圖工具">
      <div class="group pens"></div>
      <select class="more-pen" aria-label="更多畫圖工具"><option value="">更多畫線</option></select>
      <input class="ink-note" hidden aria-label="圖上註記" placeholder="輸入註記後點圖" maxlength="40" autocomplete="off">
      <div class="group edits"></div>
      <small class="ink-count"></small>
    </div>
    <div class="ink-hint" role="status"></div>`
  const pens = root.querySelector<HTMLElement>('.pens')!
  const edits = root.querySelector<HTMLElement>('.edits')!
  const more = root.querySelector<HTMLSelectElement>('select')!
  const note = root.querySelector<HTMLInputElement>('input')!
  const hint = root.querySelector<HTMLElement>('.ink-hint')!
  const count = root.querySelector<HTMLElement>('.ink-count')!
  const history: Mark[][] = []
  const future: Mark[][] = []
  const transient = new Map<string,Mark[]>()
  let key = ''
  let marks: Mark[] = []
  let pending: string | null = null
  let tool: Tool | null = null
  let rendering = false
  let locked = false
  let hidden = false
  let magnet = false
  let ink = colors[0]
  function button(parent:HTMLElement,label:string,icon:string,action:()=>void,caption=false) {
    const b = document.createElement('button')
    b.type = 'button'
    b.title = label
    b.setAttribute('aria-label',label)
    const i = document.createElement('i')
    i.dataset.lucide = icon
    b.append(i)
    if (caption) {
      const span = document.createElement('span')
      span.textContent = label
      b.append(span)
    }
    b.onclick = action
    parent.append(b)
    return b
  }
  const icons = ['trending-up','minus','square','ruler','type']
  ;(Object.keys(tools) as Tool[]).forEach((name,index) => {
    const label = tools[name][0]
    if (icons[index]) button(pens,label,icons[index],()=>start(name),true).dataset.tool = name
    else more.add(new Option(label,name))
  })
  more.onchange = () => { if (more.value) start(more.value as Tool); else cancel() }
  const tone = document.createElement('select')
  tone.setAttribute('aria-label','新畫線顏色')
  tone.className = 'ink-color'
  colors.forEach((color,i)=>tone.add(new Option('● '+['藍','黃','紅','綠','紫'][i],color)))
  tone.onchange = () => { ink = tone.style.color = tone.value; cancel() }
  tone.style.color = ink
  edits.append(tone)
  const snap = button(edits,'吸附 K 棒價格','magnet',()=>{magnet=!magnet; options()})
  const lock = button(edits,'鎖定畫線','lock',()=>{locked=!locked; options()})
  const hide = button(edits,'隱藏畫線','eye-off',()=>{hidden=!hidden; options()})
  const undo = button(edits,'復原上一筆','undo-2',()=>travel(history,future))
  const redo = button(edits,'重做','redo-2',()=>travel(future,history))
  const clear = button(edits,'清除畫線','trash-2',()=>{
    cancel()
    if (marks.length && window.confirm('清除這檔股票在此週期的所有畫線？')) {
      change([])
      paint()
    }
  })
  createIcons({root,icons:{TrendingUp,Minus,Square,Ruler,Type,Magnet,Lock,EyeOff,Undo2,Redo2,Trash2}})
  function sync() {
    for (const [b,value] of [[snap,magnet],[lock,locked],[hide,hidden]] as const) {
      b.classList.toggle('selected',value)
      b.setAttribute('aria-pressed',String(value))
    }
    undo.disabled = !tool && !history.length
    redo.disabled = !future.length
    clear.disabled = !marks.length
    count.textContent = marks.length+' 筆 · '+(persistent?'本機':'本次連線')
    pens.querySelectorAll<HTMLElement>('button').forEach(b=>b.classList.toggle('selected',b.dataset.tool===tool))
    more.value = tool && !pens.querySelector('[data-tool="'+tool+'"]') ? tool : ''
    more.classList.toggle('selected',!!more.value)
  }
  function idle() {
    pending = tool = null
    note.hidden = true
    note.value = hint.textContent = ''
    sync()
  }
  function cancel() {
    if (pending) view.removeOverlay(pending)
    idle()
  }
  function save() {
    sync()
    if (!key) return
    if (!persistent) { transient.set(key,marks); return }
    try { localStorage.setItem(key,JSON.stringify(marks)) }
    catch { hint.textContent = '無法寫入本機，離開後可能遺失。' }
  }
  function change(next:Mark[]) {
    history.push(marks)
    if (history.length > 50) history.shift()
    future.length = 0
    marks = next
    save()
  }
  function travel(source:Mark[][],target:Mark[][]) {
    if (tool) return cancel()
    const previous = source.pop()
    if (!previous) return
    target.push(marks)
    marks = previous
    paint()
    save()
  }
  function record(overlay:Overlay) {
    const points = overlay.points.map(({timestamp,value,dataIndex})=>timestamp ? {timestamp,value} : {dataIndex,value})
    const next:Mark = {id:overlay.id,name:overlay.name as Tool,points,
      color:overlay.styles?.line?.color ?? ink,note:overlay.extendData ?? undefined}
    const before = marks.find(m=>m.id===next.id)
    idle()
    if (!before) change([...marks,next])
    else if (JSON.stringify(before.points)!==JSON.stringify(points)) change(marks.map(m=>m===before?next:m))
  }
  function options() {
    cancel()
    for (const m of marks) view.overrideOverlay({id:m.id,lock:locked,visible:!hidden,
      mode:magnet?OverlayMode.WeakMagnet:OverlayMode.Normal})
    sync()
  }
  function create(name:Tool,color:string,annotation?:string,saved?:Mark) {
    return view.createOverlay({
      name,id:saved?.id,points:saved?.points?.map(p=>({...p})),extendData:annotation,
      styles:{line:{color,size:1.6}},mode:magnet?OverlayMode.WeakMagnet:OverlayMode.Normal,
      lock:locked,visible:!hidden,
      onDrawEnd:({overlay})=>{record(overlay);return false},
      onPressedMoveEnd:({overlay})=>{record(overlay);return false},
      onRightClick:()=>locked,
      onRemoved:({overlay})=>{
        if (!rendering && marks.some(m=>m.id===overlay.id)) change(marks.filter(m=>m.id!==overlay.id))
        return false
      },
    },'candle_pane') as string|null
  }
  function paint() {
    rendering = true
    try {
      view.removeOverlay()
      for (const m of marks) create(m.name,m.color,m.note,m)
    } finally {rendering=false}
    sync()
  }
  function start(name:Tool) {
    const same = tool===name
    cancel()
    if (same || !key || !view.getDataList().length) return
    if (hidden || locked) { hidden = locked = false; options() }
    tool = name
    const [label,n] = tools[name]
    hint.textContent = label+' · '+['','點選位置','依序點起點與終點','先點兩點定方向，再點第三點定寬度'][n]+'，按 Esc 取消。'
    if (name==='cbNote') {
      note.hidden=false
      note.focus()
      hint.textContent='輸入文字，再點選圖上位置。'
    } else pending = create(name,ink)
    sync()
  }
  note.oninput = () => {
    if (pending) view.removeOverlay(pending)
    pending = note.value.trim()?create('cbNote',ink,note.value.trim()):null
  }
  note.onkeydown = e=>{if (e.key==='Enter' && !e.isComposing) note.blur()}
  document.addEventListener('keydown',e=>{if(e.key==='Escape' && tool) cancel()})
  return {
    show(id:string) {
      cancel()
      if (key === id) return
      key=id
      history.length=future.length=0
      marks=transient.get(id)??[]
      if (persistent && key) {
        try {marks=readMarks(localStorage.getItem(key)??'[]')} catch {marks=[]}
      }
      hidden=locked=false
      paint()
    },
    clearSession() {transient.clear(); this.show('')},
    cancel,
  }
}
