import { color } from './data'
export const $ = (id: string) => document.getElementById(id)!

export function table(target: HTMLElement, headers: string[], rows: string[][], signColumn = -1) {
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

export function text(target: HTMLElement, tag: string, content: string) {
  const item = document.createElement(tag)
  item.textContent = content
  target.append(item)
}

export function metric(root: HTMLElement, label:string, value:string, note='', sign=0) {
  const card = document.createElement('div')
  card.className = 'metric'
  text(card,'small',label)
  text(card,'strong',value)
  card.lastElementChild!.className = color(sign)
  if (note) text(card,'small',note)
  root.append(card)
}
