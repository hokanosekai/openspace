// The construction of a new floor, as the shown floor plays it from its birth: a bare slab with a scaffold and two workers, the walls rise, the furniture lands, the scaffold and the workers go.
// Pure: the age of the construction (ms since the birth) in, what to draw out.
import { BUILD_MS } from './births'
import { LIFT_IN, LIFT_POS, ORIGIN, CANVAS_H, CANVAS_W, RD, RW, WALL } from './layout'
import { at } from './proj'
import type { Painter } from './sprites'

export const PRE_MS = 700 // the bare slab, before the walls start to rise
export const RISE_END_MS = 1900
export const DROP_START_MS = 2000 // the first piece of furniture lands, the others follow every DROP_GAP_MS
export const DROP_GAP_MS = 450
export const DROP_MS = 350 // a fall
export const DROP_H = 46 // px above its place a piece starts to fall
export const LEAVE_MS = 3300 // the scaffold and the workers go from here to the end
export const GROUPS = 3 // the first island, the lounge, the bookshelf

export type Step = { rise: number; drops: (number | null)[]; leave: number }

const unit = (x: number): number => Math.max(0, Math.min(1, x))

// rise: the height of the walls, 0 to 1. drops[k]: how many px above its place the piece k is, null while it has not started to fall. leave: 0 while the scaffold and the workers stay, to 1 when they are gone.
export function stepAt(age: number): Step {
  const r = unit((age - PRE_MS) / (RISE_END_MS - PRE_MS))
  const drops = Array.from({ length: GROUPS }, (_, k) => {
    const t = (age - (DROP_START_MS + k * DROP_GAP_MS)) / DROP_MS
    return t < 0 ? null : t >= 1 ? 0 : Math.round(DROP_H * (1 - t * t))
  })
  return { rise: r * r * (3 - 2 * r), drops, leave: unit((age - LEAVE_MS) / (BUILD_MS - LEAVE_MS)) }
}

// A mover in overalls, and the table he carries (lifted a little, in front of him): items of the depth sort like the avatars.
// through: draws what is behind the wall of the lift, cut by its doors.
export function moverItems(p: Painter, m: { pos: { gx: number; gy: number }; path: { gx: number; gy: number }[]; carrying: boolean }, now: number, through: (draw: () => void) => void = (draw) => draw()): Item[] {
  const next = m.path[0]
  const front = next === undefined ? true : next.gx - m.pos.gx + (next.gy - m.pos.gy) > 0
  const out = [worker(p, m.pos.gx, m.pos.gy, front, next === undefined ? 0 : Math.floor(now / 220) % 2, null)].map((it) => (m.pos.gx < 0 ? { ...it, draw: () => through(it.draw) } : it))
  if (m.carrying) {
    out.push({
      depth: m.pos.gx + m.pos.gy - 0.3, // behind him: he holds it from the front end, his head and legs stay in view
      draw: () => {
        p.oy -= 4
        const x0 = m.pos.gx - 2.2, x1 = x0 + 2.8
        const board = (a: number, b: number): void => p.box(a, m.pos.gy - 1.3, b - a, 1.1, 8, 3, '#d9c7a0', '#b39e74', '#97835d')
        // near the lift a part of the table is still behind the wall
        if (x0 < 0) through(() => board(x0, x1))
        if (x1 > 0) board(Math.max(0, x0), x1)
        p.oy += 4
      },
    })
  }
  return out
}

// The walls only reach this high (px above the floor edge): the foundation strip is always there.
export const wallHeight = (rise: number): number => 3 + (WALL - 3) * rise

// The room is drawn once with its full walls; while they rise, what is above the height reached is cut away, along the line of each wall's foot.
export function clipWalls(p: Painter, rise: number): void {
  if (rise >= 1) return
  const h = wallHeight(rise)
  for (let y = 0; y < CANVAS_H; y++) {
    for (let x = 0; x < CANVAS_W; x++) {
      const edge = ORIGIN.y + Math.abs(x + 0.5 - ORIGIN.x) / 2
      if (y + 0.5 < edge - h) p.data[(y * CANVAS_W + x) * 4 + 3] = 0
    }
  }
  const top = [at(0, RD, h), at(0, 0, h), at(RW, 0, h)]
  p.line(...top[0]!, ...top[1]!, CUT)
  p.line(...top[1]!, ...top[2]!, CUT)
}

const CUT = '#1a1020'
const WOOD = ['#d9b27c', '#b98d58', '#8f6a3f'] as const // plank top, left, right
const STEEL = '#8a93a6'

// The scaffold stands against the back wall on the right: three planks high on four posts, with cross braces.
const SC = { gx: 6, gy: 0.3, w: 4.5, d: 1, levels: [11, 24] }

type Item = { depth: number; draw: () => void }

function scaffold(p: Painter): Item {
  return {
    depth: SC.gx + SC.w / 2 + SC.gy + 0.4,
    draw: () => {
      const posts = [SC.gx + 0.1, SC.gx + SC.w / 3, SC.gx + (2 * SC.w) / 3, SC.gx + SC.w - 0.2]
      for (const x of posts) for (const y of [SC.gy + 0.1, SC.gy + SC.d - 0.2]) p.box(x, y, 0.14, 0.14, 0, SC.levels[1]! + 8, STEEL, '#6d7588', '#565d70')
      for (let k = 0; k < posts.length - 1; k++) p.line(...at(posts[k]!, SC.gy + SC.d - 0.1, 0), ...at(posts[k + 1]!, SC.gy + SC.d - 0.1, SC.levels[1]!), '#6d7588')
      for (const z of SC.levels) p.box(SC.gx, SC.gy, SC.w, SC.d, z, 1.6, WOOD[0], WOOD[1], WOOD[2])
    },
  }
}

// Six columns, thirteen rows: y hard hat, s skin, t overalls, p trousers, b boots.
const FRONT = ['.yyyy.', 'yyyyyy', '.ssss.', '.sess.', '..ss..', '.tttt.', 'tttttt', '.tttt.', '.tttt.', '.tppt.']
const BACK = ['.yyyy.', 'yyyyyy', '.tttt.', '.tttt.', '..ss..', '.tttt.', 'tttttt', '.tttt.', '.tttt.', '.tppt.']
const LEGS = [['.p..p.', '.p..p.', '.b..b.'], ['..pp..', '..pp..', '..bb..']]
const PAL: Record<string, string> = { y: '#f4c430', s: '#f0c094', e: '#1a1020', t: '#e8892b', p: '#3b3b46', b: '#1a1020' }

export function worker(p: Painter, gx: number, gy: number, front: boolean, stride: number, hammer: 0 | 1 | null): Item {
  return {
    depth: gx + gy,
    draw: () => {
      const [x0, y0] = at(gx, gy)
      const rows = [...(front ? FRONT : BACK), ...(LEGS[stride] as string[])]
      // drawn at twice the size of its bitmap: as tall as the avatars
      const x = Math.round(x0) - 6, y = Math.round(y0) - rows.length * 2
      rows.forEach((r, j) => { for (let i = 0; i < r.length; i++) if (r[i] !== '.') p.rect(x + i * 2, y + j * 2, 2, 2, PAL[r[i] as string] as string) })
      if (hammer !== null) {
        // an arm raised over the head with a hammer, or swung down in front
        const hy = hammer === 0 ? y - 6 : y + 10
        p.rect(x + 12, hy, 2, 8, '#8f6a3f')
        p.rect(x + 10, hy, 6, 4, '#9aa3b5')
      }
    },
  }
}

// The two workers: one hammers on the scaffold, the other carries a plank across the floor and back. At the end they walk to the lift, and into it.
const DOORSTEP = 0.85 // the share of the way out that ends in front of the doors
export function workerItems(p: Painter, age: number, leave: number, through: (draw: () => void) => void = (draw) => draw()): Item[] {
  const lift = (a: { gx: number; gy: number }): { gx: number; gy: number } => {
    const t = Math.min(1, leave / DOORSTEP), u = Math.max(0, (leave - DOORSTEP) / (1 - DOORSTEP))
    return { gx: a.gx + (LIFT_POS.gx - a.gx) * t + (LIFT_IN.gx - LIFT_POS.gx) * u, gy: a.gy + (LIFT_POS.gy - a.gy) * t }
  }
  if (leave >= 1) return []
  const a = lift({ gx: 7.5, gy: 2.4 })
  const phase = (age / 1800) % 2
  const along = phase < 1 ? phase : 2 - phase
  const b = lift({ gx: 9 + along * 4.5, gy: 7 })
  const items = [worker(p, a.gx, a.gy, false, 0, leave > 0 ? null : (Math.floor(age / 250) % 2) as 0 | 1), worker(p, b.gx, b.gy, phase < 1, Math.floor(age / 220) % 2, null)]
  const plank = (): void => { const [px, py] = at(b.gx, b.gy); p.rect(Math.round(px) - 9, Math.round(py) - 14, 18, 3, WOOD[0]); p.rect(Math.round(px) - 9, Math.round(py) - 11, 18, 1, WOOD[2]) }
  items.push({ depth: b.gx + b.gy + 0.01, draw: plank })
  if (a.gx < 0) return items.map((it) => ({ ...it, draw: () => through(it.draw) }))
  return items
}

// What the bare floor shows besides the furniture: the scaffold, until the end of the construction, and the workers.
export function constructionItems(p: Painter, age: number, through?: (draw: () => void) => void): Item[] {
  const s = stepAt(age)
  const out: Item[] = workerItems(p, age, s.leave, through)
  if (s.leave < 1) {
    const sc = scaffold(p)
    out.push({ ...sc, draw: () => { p.alpha = 1 - s.leave; sc.draw(); p.alpha = 1 } })
  }
  return out
}
