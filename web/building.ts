// The mini building on the right edge: one isometric slab per floor (the hall at the bottom), dark while its floor sleeps, a pixel "!" on a slab in alert. Text only through attributes: data-tip feeds the CSS hover label (no native title, it is slow).
import { slabTitle, type Slab } from './floors'

const NS = 'http://www.w3.org/2000/svg'
let last = ''

function node(tag: string, attrs: Record<string, string>): SVGElement {
  const e = document.createElementNS(NS, tag)
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v)
  return e as SVGElement
}

// Rebuilt only when the slabs change, so a hover tooltip is not torn down every frame.
export function renderBuilding(root: HTMLElement, slabs: readonly Slab[], pick: (n: number) => void): void {
  const key = JSON.stringify(slabs)
  if (key === last) return
  last = key
  root.replaceChildren()
  for (const s of slabs) {
    const b = document.createElement('button')
    b.className = `slab${s.asleep ? ' asleep' : ''}${s.current ? ' current' : ''}${s.alert ? ' alert' : ''}${s.building ? ' building' : ''}`
    b.setAttribute('data-tip', slabTitle(s))
    b.setAttribute('aria-label', `${slabTitle(s)}${s.current ? ', shown' : ''}${s.alert ? ', needs attention' : ''}`)
    b.addEventListener('click', () => pick(s.n))
    const svg = node('svg', { viewBox: '0 0 44 26', width: '66', height: '39' })
    svg.append(
      node('polygon', { class: 'l', points: '2,14 22,22 22,26 2,18' }),
      node('polygon', { class: 'r', points: '22,22 42,14 42,18 22,26' }),
      node('polygon', { class: 'top', points: '22,6 42,14 22,22 2,14' }),
    )
    if (s.building) {
      // a small crane on the new slab while its floor is built: a mast, a jib with its counterweight, a cable and a hook
      svg.append(
        node('rect', { class: 'crane', x: '20', y: '-8', width: '2', height: '17' }),
        node('rect', { class: 'crane', x: '11', y: '-10', width: '24', height: '2' }),
        node('rect', { class: 'crane', x: '31', y: '-8', width: '4', height: '3' }),
        node('rect', { class: 'crane hook', x: '13', y: '-8', width: '1', height: '8' }),
        node('rect', { class: 'crane hook', x: '12', y: '0', width: '3', height: '3' }),
      )
    }
    if (s.alert) {
      // a pixel "!" over the slab: the floor needs attention (a session waits on a permission, or a tool call just failed)
      svg.append(
        node('rect', { class: 'bang', x: '30', y: '-6', width: '3', height: '7' }),
        node('rect', { class: 'bang', x: '30', y: '3', width: '3', height: '3' }),
      )
    }
    b.append(svg)
    root.append(b)
  }
}
