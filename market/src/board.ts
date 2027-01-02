import { $, text } from './ui'
import { color, fmt, pct, type Stock } from './data'
import { boards, rule, type Board, type Signal, type screen, type Tag } from './signals'

type Results=ReturnType<typeof screen>
type View='strong'|Board|'activity'|'tags'
function button(label:string,click:()=>void) {
  const item=document.createElement('button')
  item.type='button'
  item.textContent=label
  item.onclick=click
  return item
}

export function miniTags(signal:Signal) {
  const row=document.createElement('div')
  row.className='mini-tags'
  for (const tag of signal.tags.slice(0,2)) {
    const item=document.createElement('span')
    item.className='badge '+tag.tone
    item.textContent=tag.label
    row.append(item)
  }
  return row
}

export function createBoard(stocks:Record<string,Stock>,select:(code:string)=>void) {
  const dialog=$('market-dialog') as HTMLDialogElement
  const panel=$('market-panel')
  const tabs=Array.from(dialog.querySelectorAll<HTMLButtonElement>('[data-view]'))
  let data:Results
  let selected=''
  let view:View='strong'
  const jump=(id:string)=>{dialog.close();select(id)}
  function open(next:View,tag?:Tag) {
    view=next
    if (!dialog.open) dialog.showModal()
    draw(tag)
    dialog.scrollTop=0
  }
  tabs.forEach(tab=>tab.onclick=()=>open(tab.dataset.view as View))
  $('market-close').onclick=()=>dialog.close()
  $('show-leaders').onclick=()=>open('strong')
  $('board-title').onclick=()=>open('strong')

  function showTags(code:string) {
    selected=code
    const row=$('stock-signals')
    const s=data.signals.get(code)!
    row.replaceChildren()
    const date=button('盤後標籤 · '+(s.day?s.day.slice(5).replace('-','/'):'—'),()=>open('tags'))
    date.className='tag-label'
    row.append(date)
    for (const tag of s.tags) {
      const item=button(tag.label,()=>open('tags',tag))
      item.title=tag.date+'　'+tag.detail
      item.className='badge '+tag.tone
      row.append(item)
    }
    if (dialog.open) draw()
  }

  function boardRow(id:string,rank:number,value:string,desc:string,tone='') {
    const stock=stocks[id]
    const row=button('',()=>jump(id))
    row.className='board-row'
    row.disabled=!stock
    text(row,'small',String(rank).padStart(2,'0'))
    const company=document.createElement('div')
    text(company,'strong',stock?.name??'未收錄')
    text(company,'small',id+' · '+(stock?.market??'上櫃'))
    row.append(company)
    text(row,'span',desc)
    text(row,'b',value)
    row.lastElementChild!.className=tone
    panel.append(row)
  }
  function draw(tag?:Tag) {
    panel.replaceChildren()
    for (const tab of tabs) tab.setAttribute('aria-pressed',String(tab.dataset.view===view))
    const title=$('market-title')
    const stamp=$('market-date')
    stamp.textContent=data.day+' · 盤後'
    if (view==='tags') {
      const s=data.signals.get(selected)!
      title.textContent=stocks[selected].name+' · '+selected
      stamp.textContent='個股標籤'
      text(panel,'p','依各項資料日期計算。點選標籤可核對條件，亦可在選股搜尋同名標籤。')
      const ordered=tag?[tag,...s.tags.filter(t=>t!==tag)]:s.tags
      for (const t of ordered) {
        const block=document.createElement('div')
        block.className='evidence'+(t===tag?' picked':'')
        text(block,'span',t.label)
        block.firstElementChild!.className='badge '+t.tone
        text(block,'small',t.date)
        text(block,'div',t.detail)
        panel.append(block)
      }
    } else if (view==='strong') {
      title.textContent='強勢股 · '+data.strong.length+' 檔'
      text(panel,'p',rule+' 依漲幅、量比排序。只計入有連續 20 日行情與當日漲跌幅的股票。')
      const markets=data.coverage
      if (markets.length<2) text(panel,'small',markets.length?'同日資料僅涵蓋'+markets[0]+'，另一市場待更新。':'尚未取得可比對的日報，暫停篩選。')
      if (markets.length && !data.strong.length) text(panel,'small','目前沒有符合全部條件的股票。')
      data.strong.forEach((s,i)=>boardRow(s.code,i+1,pct(s.change),
        fmt(s.volume/1000,0)+' 張 · '+fmt(s.ratio)+' 倍','up'))
    } else if (view==='activity') {
      title.textContent='上市市場成交分布'
      const item=data.focus.activity
      stamp.textContent=item?item.day+' · 盤後':'待更新'
      if (!item) return text(panel,'p','尚無完整的全市場日報。')
      const total=item.millions.reduce((sum,n)=>sum+n,0)
      const peak=Math.max(...item.millions)
      text(panel,'p','全日成交 '+fmt(total/100,2)+' 億元。由證交所每 5 秒累計成交金額計算各半小時增量，僅代表上市整體市場，無個股內外盤資訊。')
      const time=(i:number)=>String(9+Math.floor(i/2)).padStart(2,'0')+(i%2?':30':':00')
      item.millions.forEach((value,i)=>{
        const line=document.createElement('div')
        line.className='activity-line'
        text(line,'span',time(i)+'–'+time(i+1))
        const meter=document.createElement('div')
        const bar=document.createElement('div')
        bar.style.width=value/peak*100+'%'
        meter.append(bar)
        line.append(meter)
        text(line,'span',fmt(value/100,2)+' 億')
        text(line,'strong',fmt(value/total*100,1)+'%')
        panel.append(line)
      })
    } else {
      const key=view
      const list=data.focus[key]
      title.textContent=boards[key]+'排行'
      stamp.textContent=list?list.day+' · 盤後':'待更新'
      if (!list) return text(panel,'p','尚未取得此榜單。')
      text(panel,'p','櫃買中心每日公布，按'+(key==='amount'?'成交金額由高到低':key==='up'?'漲幅由大到小':'跌幅由大到小')+'排列。'+(list.day!==data.day?'榜單日期與最新日 K 不同，不併入當日標籤。':''))
      list.rows.forEach(([id,n],i)=>{
        const s=data.signals.get(id)
        const aligned=s?.day===list.day
        const value=key==='amount'?'第 '+(i+1)+' 名':pct(n/100)
        const detail=aligned?'收 '+fmt(s.close)+' 元':'—'
        boardRow(id,i+1,value,detail,key==='amount'?'':color(n))
      })
    }
  }

  function render(results:Results,code:string) {
    data=results
    $('strength').hidden=false
    $('strength-date').textContent=results.day.slice(5).replace('-','/')+' 盤後'
    const rail=$('leaders')
    rail.replaceChildren()
    for (const item of data.strong.slice(0,6)) {
      const pick=button(stocks[item.code].name,()=>select(item.code))
      text(pick,'strong',pct(item.change))
      pick.title=item.code+' · 量比 '+fmt(item.ratio)+' 倍'
      rail.append(pick)
    }
    if (!data.strong.length) text(rail,'small',data.coverage.length?'本期無符合個股':'盤後資料待更新')
    $('show-leaders').textContent='看榜單 ›'
    if (code) showTags(code)
  }
  return {render,showTags}
}
