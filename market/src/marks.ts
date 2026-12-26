import type { Overlay } from 'klinecharts'

export const tools = {
  segment: ['趨勢線', 2], horizontalStraightLine: ['水平線', 1],
  cbBox: ['矩形', 2], cbMeasure: ['測幅', 2], cbNote: ['註記', 1],
  fibonacciLine: ['斐波那契回撤', 2], rayLine: ['射線', 2],
  verticalStraightLine: ['垂直線', 1], straightLine: ['延長線', 2],
  priceChannelLine: ['價格通道', 3], parallelStraightLine: ['平行線', 3],
} as const
export type Tool = keyof typeof tools
export type Mark = Pick<Overlay, 'id' | 'points'> & { name: Tool; color: string; note?: string }
export const colors = ['#72bcff','#ffbf5e','#fc6975','#1dc9a2','#ca8cff']
export function readMarks(raw: string): Mark[] {
  try {
    const saved = JSON.parse(raw)
    if (!Array.isArray(saved)) return []
    const seen = new Set<string>()
    const marks: Mark[] = []
    for (const item of saved) {
      if (!item || !Object.hasOwn(tools,item.name) || typeof item.id !== 'string' ||
          !item.id || seen.has(item.id) || !Array.isArray(item.points)) continue
      const name = item.name as Tool
      if (item.points.length !== tools[name][1] || !item.points.every((p: Mark['points'][number]) =>
          p && Number.isFinite(p.value) && (Number.isSafeInteger(p.timestamp) || Number.isSafeInteger(p.dataIndex)))) continue
      const note = typeof item.note === 'string' ? item.note.trim().slice(0,40) : undefined
      if (name === 'cbNote' && !note) continue
      seen.add(item.id)
      marks.push({id:item.id, name, points:item.points.map(({timestamp,value,dataIndex}:Mark['points'][number]) =>
        Number.isSafeInteger(timestamp) ? {timestamp,value} : {dataIndex,value}),
        color:colors.includes(item.color) ? item.color : colors[0], note})
    }
    return marks
  } catch { return [] }
}

export function measure(from:number, to:number) {
  if (!Number.isFinite(from) || !Number.isFinite(to) || from <= 0) return '—'
  const sign = to > from ? '+' : ''
  return sign+(to-from).toFixed(2)+'  /  '+sign+((to/from-1)*100).toFixed(2)+'%'
}
