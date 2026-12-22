// The life of the street: passers-by on the pavement, cars on the road. Everything is a pure function of the real time: who passes and where they are comes from seeds on slots of the real clock, never from a live random source,
// so two tabs show the same street, a page that loads finds everybody already on their way, and the specs are reproducible.
import { fnv1a } from '../shared/hash'
import { mixHex, type Light } from './daycycle'
import { EDGES, groundZ, lanePoint, laneLength, mulHex, streetFits } from './facade'
import { glow } from './light'
import { at } from './proj'
import { INK, type Painter } from './sprites'
import type { WeatherKind } from './weather'

export const PEOPLE_SLOT_MS = 3000 // a passer-by may start every slot
export const CAR_SLOT_MS = 6000
export const WALK_D = [EDGES[1] - 0.7, EDGES[1] - 0.3] as const // the two lines people walk on, one for each way, on the kerb side of the pavement: their heads stay clear of the slab of the hall
export const CAR_D = [EDGES[2] + 0.25 * (EDGES[3] - EDGES[2]), EDGES[2] + 0.75 * (EDGES[3] - EDGES[2])] as const // the two lanes of the road

// The share of slots that start somebody, by the hour: a passer-by every few seconds by day, almost nobody in the middle of the night. Linear between the hours.
const PEOPLE_BY_HOUR = [0.03, 0.02, 0.02, 0.02, 0.03, 0.08, 0.25, 0.6, 0.8, 0.85, 0.85, 0.85, 0.9, 0.85, 0.85, 0.85, 0.85, 0.85, 0.7, 0.5, 0.35, 0.25, 0.12, 0.06]
const CARS_BY_HOUR = [0.02, 0.01, 0.01, 0.01, 0.02, 0.06, 0.2, 0.5, 0.6, 0.45, 0.4, 0.4, 0.5, 0.4, 0.4, 0.45, 0.55, 0.6, 0.5, 0.35, 0.25, 0.15, 0.08, 0.04]
const byHour = (table: readonly number[], minutes: number): number => {
  const m = ((minutes % 1440) + 1440) % 1440
  const h = Math.floor(m / 60), k = (m % 60) / 60
  return (table[h] as number) * (1 - k) + (table[(h + 1) % 24] as number) * k
}
export const peopleRate = (minutes: number): number => byHour(PEOPLE_BY_HOUR, minutes)
export const carRate = (minutes: number): number => byHour(CARS_BY_HOUR, minutes)

const SKIN = ['#f3cfa6', '#d9a06e', '#9a6440', '#f0c094']
const HAIR = ['#2b1d14', '#e8c547', '#7a4bd1', '#c2452d', '#eeeeee', '#3b2a20', '#1f6fb2', '#e07bd1']
const SHIRT = ['#e64c3c', '#3d7be0', '#3cb371', '#f4c430', '#8a5cc4', '#ff8c2b', '#2ec4b6', '#e07bd1']
const PANTS = ['#2c3a5a', '#3b3b46', '#5a4a3a', '#27403a']
const UMBRELLA = ['#e64c3c', '#3d7be0', '#f4c430', '#2c3a5a', '#8a5cc4', '#3cb371']
const CARS = ['#e64c3c', '#3d7be0', '#f4c430', '#3cb371', '#eeeeee', '#2c3a5a', '#ff8c2b', '#8a5cc4']

export type Person = { id: number; d: number; s: number; dir: 1 | -1; skin: string; hair: string; shirt: string; pants: string; umbrella: string | null; stride: number }
export type Car = { id: number; d: number; s: number; dir: 1 | -1; color: string; model: 0 | 1 | 2 }
export type StreetState = { people: Person[]; cars: Car[] }

const unit = (h: number): number => (h % 10_000) / 10_000
const pick = <T>(list: readonly T[], h: number): T => list[h % list.length] as T

// Somebody born in a slot is there while their walk lasts: the slots before `t` that can still hold a walker are looked at, a walker is at its start plus its speed times its age.
// The hour of the start is the hour of the page minus the age, so the rate a walker was born under never changes while they walk.
// The slots before `t` that can still hold a walker: the slowest one (0.8 cells per second) takes this many to cross the longest lane, `far` being its distance from the building.
export const reachSlots = (far: number, slotMs: number): number => Math.ceil(laneLength(far) / 0.8 / (slotMs / 1000)) + 1
function along<T>(t: number, minutes: number, slotMs: number, rate: (m: number) => number, salt: string, length: (d: number) => number, far: number, make: (k: number, h: (n: string) => number) => { d: number; v: number; dir: 1 | -1; extra: T }): { k: number; d: number; s: number; dir: 1 | -1; extra: T }[] {
  const out: { k: number; d: number; s: number; dir: 1 | -1; extra: T }[] = []
  const last = Math.floor(t / slotMs)
  const reach = reachSlots(far, slotMs)
  for (let k = last; k > last - reach; k--) {
    const h = (n: string): number => fnv1a(`street:${salt}:${k}:${n}`)
    const born = k * slotMs
    if (unit(h('on')) >= rate(minutes - (t - born) / 60_000)) continue
    const m = make(k, h)
    const s0 = m.dir === 1 ? 0 : length(m.d)
    const s = s0 + (m.dir * m.v * (t - born)) / 1000
    if (s < 0 || s > length(m.d)) continue
    out.push({ k, d: m.d, s, dir: m.dir, extra: m.extra })
  }
  return out
}

export function streetAt(t: number, minutes: number, rainy: boolean): StreetState {
  const people = along(t, minutes, PEOPLE_SLOT_MS, peopleRate, 'p', laneLength, Math.max(...WALK_D), (k, h) => {
    const dir: 1 | -1 = h('dir') % 2 === 0 ? 1 : -1
    return { d: WALK_D[dir === 1 ? 0 : 1], v: 0.8 + unit(h('v')) * 0.7, dir, extra: { skin: pick(SKIN, h('skin')), hair: pick(HAIR, h('hair')), shirt: pick(SHIRT, h('shirt')), pants: pick(PANTS, h('pants')), umbrella: rainy ? pick(UMBRELLA, h('umb')) : null, phase: h('phase') % 4 } }
  }).map((w): Person => ({ id: w.k, d: w.d, s: w.s, dir: w.dir, skin: w.extra.skin, hair: w.extra.hair, shirt: w.extra.shirt, pants: w.extra.pants, umbrella: w.extra.umbrella, stride: Math.floor((w.s * 2 + w.extra.phase) % 2) }))
  const cars = along(t, minutes, CAR_SLOT_MS, carRate, 'c', laneLength, Math.max(...CAR_D), (k, h) => {
    const dir: 1 | -1 = h('dir') % 2 === 0 ? 1 : -1
    return { d: CAR_D[dir === 1 ? 0 : 1], v: 3 + unit(h('v')) * 1.5, dir, extra: { color: pick(CARS, h('color')), model: (h('model') % 3) as 0 | 1 | 2 } }
  }).map((w): Car => ({ id: w.k, d: w.d, s: w.s, dir: w.dir, color: w.extra.color, model: w.extra.model }))
  return { people, cars }
}

// ---------- drawing ----------
// Six columns by thirteen rows, h hair, s skin, e eyes, t shirt, p pants, b shoes; two frames of legs.
const FRONT = ['..hh..', '.hhhh.', '.ssss.', '.sess.', '..ss..', '.tttt.', 'tttttt', '.tttt.', '.tttt.', '.pppp.']
const BACK = ['..hh..', '.hhhh.', '.hhhh.', '.hhhh.', '..ss..', '.tttt.', 'tttttt', '.tttt.', '.tttt.', '.pppp.']
const LEGS = [['.p..p.', '.p..p.', '.b..b.'], ['..pp..', '..pp..', '..bb..']]

function person(p: Painter, who: Person, light: Light): { depth: number; draw: () => void } {
  const lane = lanePoint(who.d, who.s)
  const front = (lane.dx * who.dir > 0 || lane.dy * who.dir > 0) // walking towards the viewer: down on the screen
  const [x0, y0] = at(lane.gx, lane.gy, 0)
  const m = light.mul
  return {
    depth: lane.gx + lane.gy,
    draw: () => {
      const pal: Record<string, string> = { h: mulHex(who.hair, m), s: mulHex(who.skin, m), e: INK, t: mulHex(who.shirt, m), p: mulHex(who.pants, m), b: INK }
      const rows = [...(front ? FRONT : BACK), ...(LEGS[who.stride] as string[])]
      const x = Math.round(x0) - 3, y = Math.round(y0) - rows.length
      rows.forEach((r, j) => { for (let i = 0; i < r.length; i++) if (r[i] !== '.') p.px(x + i, y + j, pal[r[i] as string] as string) })
      if (who.umbrella !== null) {
        const c = mulHex(who.umbrella, m)
        p.rect(x - 1, y - 3, 9, 1, c)
        p.rect(x - 3, y - 2, 13, 1, c)
        p.rect(x - 4, y - 1, 15, 1, c)
        p.line(x + 6, y - 1, x + 6, y + 6, INK) // held in the hand, beside the head
      }
    },
  }
}

// Three models: a sedan, a hatchback and a van, drawn as boxes lying along the way, so the same drawing serves the two arms of the road.
const MODELS = [{ len: 1.8, cabin: [0.45, 0.8], h: 3.5, ch: 3 }, { len: 1.4, cabin: [0.15, 0.95], h: 3.5, ch: 3.5 }, { len: 2.1, cabin: [0.05, 1], h: 6, ch: 2 }] as const

function car(p: Painter, c: Car, light: Light): { depth: number; draw: () => void } {
  const lane = lanePoint(c.d, c.s)
  const md = MODELS[c.model]
  const along = lane.dx !== 0
  const w = 0.85
  const gx = lane.gx - (along ? md.len / 2 : w / 2), gy = lane.gy - (along ? w / 2 : md.len / 2)
  const bw = along ? md.len : w, bd = along ? w : md.len
  const m = light.mul
  const night = light.night
  const top = mulHex(c.color, m), left = mulHex(mixHex(c.color, '#000000', 0.2), m), right = mulHex(mixHex(c.color, '#000000', 0.35), m)
  const glass = [mulHex(mixHex('#bfe8f6', '#0e1a30', night), m), mulHex(mixHex('#8dc4da', '#0a1426', night), m)]
  return {
    depth: lane.gx + lane.gy,
    draw: () => {
      p.box(gx + 0.1, gy + 0.1, bw - 0.2, bd - 0.2, 0, 1.5, '#23252e', '#23252e', '#181a22') // the wheels and the floor of the car
      p.box(gx, gy, bw, bd, 1.5, md.h, top, left, right)
      const [a, b] = md.cabin
      const cx = along ? gx + md.len * a : gx + 0.1, cw = along ? md.len * (b - a) : w - 0.2
      const cy = along ? gy + 0.1 : gy + md.len * a, cd = along ? w - 0.2 : md.len * (b - a)
      p.box(cx, cy, cw, cd, 1.5 + md.h, md.ch, top, glass[0] as string, glass[1] as string)
      if (night > 0.3) {
        // the visible end is the front when the car comes towards the viewer: head lights, or the red lights of its back
        const forward = (lane.dx > 0 || lane.dy > 0 ? 1 : -1) * c.dir > 0
        const ex = along ? gx + bw : gx, ey = along ? gy : gy + bd
        for (const k of [0.2, 0.65]) {
          const [x, y] = along ? at(ex, ey + k, 3.5) : at(ex + k, ey, 3.5)
          p.rect(Math.round(x), Math.round(y), 2, 1, forward ? '#fff3a0' : '#ff3b30')
          if (forward) glow(p, x + 1, y + 2, 9, 5, '#fff3a0', 0.3 * night)
        }
      }
    },
  }
}

export type LifeIn = { shown: number; light: Light; ox: number; t: number; minutes: number; weather: WeatherKind }

// Draws the passers-by and the cars of the street at the foot of the building into a layer that is cleared by the caller. Returns how many it drew.
export function drawLife(p: Painter, o: LifeIn): number {
  const st = streetAt(o.t, o.minutes, o.weather === 'rain' || o.weather === 'storm')
  const items = [...st.people.map((w) => person(p, w, o.light)), ...st.cars.map((c) => car(p, c, o.light))]
  const keepX = p.ox, keepY = p.oy
  p.ox = o.ox
  p.oy = -groundZ(o.shown)
  items.sort((a, b) => a.depth - b.depth).forEach((i) => i.draw())
  p.ox = keepX
  p.oy = keepY
  return items.length
}

// The layer is on while the street is on the page and the user wants motion; a still street (reduced motion) is only the fixed part, drawn with the facade.
export const streetActive = (shown: number, bottom: number, reduced: boolean): boolean => !reduced && streetFits(shown, bottom)

// What the page does at a tick: draw while the street is on the page, clear once when it leaves, do nothing at all in between.
export class StreetTick {
  private on = false

  next(active: boolean): 'draw' | 'clear' | 'idle' {
    if (active) {
      this.on = true
      return 'draw'
    }
    if (!this.on) return 'idle'
    this.on = false
    return 'clear'
  }
}
