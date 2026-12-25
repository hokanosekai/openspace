// The life of the four streets around our building: passers-by on the pavements, cars on the roads. Everything is a pure function of the real time: who passes and where they are comes from seeds on slots of the real clock, never from a live random source,
// so two tabs show the same street, a page that loads finds everybody already on their way, whatever its size, and the specs are reproducible.
import { fnv1a } from '../../shared/hash'
import type { WeatherKind } from '../../shared/sky'
import { Brush, hazeAt, INK, type Look } from './brush'
import { CITY_END } from './ground'
import { sortIso, type Area } from './layers'
import { car, CAR_LEN, CAR_WID, signalArm, signalMast } from './props'
import { CYCLE, JUNCTIONS, LANE_OFF, signalAt } from './signals'
import { carAt, carStops, LANE_END, lanes, position, waiting, walkStops, type Stop } from './traffic'

export { LANE_END, LANE_OFF }

export const PEOPLE_SLOT_MS = 3000 // a passer-by may start every slot, on each street
export const CAR_SLOT_MS = 6000

// A street runs along `axis`, its road centred at `at` on the other axis. People walk on two lines, `walk`, of one of its pavements.
export type Street = { axis: 'x' | 'y'; at: number; walk: readonly [number, number] }
export const STREETS: readonly Street[] = [
  { axis: 'x', at: 21.575, walk: [18.7, 19.1] }, // before us, on the left: our pavement
  { axis: 'y', at: 20.575, walk: [17.7, 18.1] }, // before us, on the right: our pavement
  { axis: 'x', at: -5.175, walk: [-8.6, -7.7] }, // behind us: the far pavement, ours is hidden by the building
  { axis: 'y', at: -5.175, walk: [-8.6, -7.7] },
]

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

// On street `street`, `gx` and `gy` on the grid, going towards the growing (1) or falling (-1) end of its axis.
export type Mover = { id: string; street: number; gx: number; gy: number; dir: 1 | -1 }
export type Person = Mover & { skin: string; hair: string; shirt: string; pants: string; umbrella: string | null; stride: number; waiting: boolean }
export type Car = Mover & { color: string }
export type StreetState = { people: Person[]; cars: Car[] }

const unit = (h: number): number => (h % 10_000) / 10_000
const pick = <T>(list: readonly T[], h: number): T => list[h % list.length] as T

// The slots before now that can still hold somebody: the slowest one takes this many to go the whole lane, with a wait at both lights.
export const reachSlots = (slowest: number, slotMs: number): number => Math.ceil(((2 * LANE_END) / slowest + 2 * CYCLE) / (slotMs / 1000)) + 1
const WALK_SLOW = 0.8
const CAR_SLOW = 3.4 // a lane has one speed, so no car catches up with another but at a light
const carSpeed = (street: number, dir: 1 | -1): number => CAR_SLOW + 0.2 * ((street * 2 + (dir === 1 ? 0 : 3)) % 6)
// Cars are followed from this many slots before those that can still be there: the one they start from has no car ahead, and a few lights later that changes nothing any more.
const WARM = 30
// Waiting walkers each have their own spot behind the kerb.
const SPOTS = 8

type Born = { id: string; dir: 1 | -1; born: number; h: (n: string) => number }
// Who started in the last `back` slots. The hour of the start is the minute of the page less the whole minutes since, so it is the same at every look.
function births(t: number, minutes: number, slotMs: number, back: number, rate: (m: number) => number, salt: string, each: (b: Born) => void): void {
  const last = Math.floor(t / slotMs), minute = Math.floor(t / 60_000)
  for (let k = last - back + 1; k <= last; k++) {
    const h = (n: string): number => fnv1a(`street:${salt}:${k}:${n}`)
    const born = k * slotMs
    if (unit(h('on')) >= rate(minutes - (minute - Math.floor(born / 60_000)))) continue
    each({ id: `${salt}:${k}`, dir: h('dir') % 2 === 0 ? 1 : -1, born: born / 1000, h })
  }
}

// Who is on the way, how they look and where they stop. It only changes when a slot or a minute starts, so it is kept until then: a tick only works out where everybody is.
type Way = { born: number; v: number; stops: Stop[]; axis: 'x' | 'y'; across: number }
type Walk = Way & { who: Omit<Person, 'gx' | 'gy' | 'waiting' | 'stride'>; step: number }
type Drive = Way & { car: Omit<Car, 'gx' | 'gy'> }
type Plan = { walks: Walk[]; drives: Drive[] }[] // one per street
let plan: { key: string; streets: Plan } | null = null
function planOf(t: number, minutes: number, rainy: boolean, warm: number): Plan {
  const key = [Math.floor(t / PEOPLE_SLOT_MS), Math.floor(t / CAR_SLOT_MS), Math.floor(t / 60_000), minutes, rainy, warm].join()
  if (plan?.key !== key) plan = { key, streets: STREETS.map((st, n) => planStreet(st, n, t, minutes, rainy, warm)) }
  return plan.streets
}
function planStreet(st: Street, n: number, t: number, minutes: number, rainy: boolean, warm: number): Plan[number] {
  const walks: Walk[] = [], drives: Drive[] = []
  const since = (Math.floor(t / PEOPLE_SLOT_MS) * PEOPLE_SLOT_MS) / 1000
  const crossed = { 1: lanes(st.axis, st.at, 1), [-1]: lanes(st.axis, st.at, -1) }
  births(t, minutes, PEOPLE_SLOT_MS, reachSlots(WALK_SLOW, PEOPLE_SLOT_MS), peopleRate, `p${n}`, ({ id, dir, born, h }) => {
    const v = WALK_SLOW + unit(h('v')) * 0.7
    if (v * (since - born) - LANE_END > LANE_END + 2 * CYCLE * v) return // gone when the slot starts, even with a full wait at both lights
    const stops = walkStops(born, v, st.axis, crossed[dir], ((Number(id.slice(id.indexOf(':') + 1)) * 3) % SPOTS) * 0.5)
    const who = { id, street: n, dir, skin: pick(SKIN, h('skin')), hair: pick(HAIR, h('hair')), shirt: pick(SHIRT, h('shirt')), pants: pick(PANTS, h('pants')), umbrella: rainy ? pick(UMBRELLA, h('umb')) : null }
    walks.push({ who, born, v, stops, axis: st.axis, across: st.walk[dir === 1 ? 0 : 1], step: h('phase') % 4 })
  })
  const ahead: Record<number, Stop[]> = { 1: [], [-1]: [] }
  births(t, minutes, CAR_SLOT_MS, reachSlots(CAR_SLOW, CAR_SLOT_MS) + warm, carRate, `c${n}`, ({ id, dir, born, h }) => {
    const v = carSpeed(n, dir)
    const stops = carStops(born, v, st.axis, crossed[dir], ahead[dir] as Stop[])
    ahead[dir] = stops
    // each way keeps its side of the road
    drives.push({ car: { id, street: n, dir, color: pick(CARS, h('color')) }, born, v, stops, axis: st.axis, across: st.at + (st.axis === 'x' ? dir : -dir) * LANE_OFF })
  })
  return { walks, drives }
}

export function streetAt(t: number, minutes: number, rainy: boolean, warm = WARM): StreetState {
  const people: Person[] = [], cars: Car[] = []
  const now = t / 1000
  const place = (w: Way, s: number): { gx: number; gy: number } => (w.axis === 'x' ? { gx: s, gy: w.across } : { gx: w.across, gy: s })
  for (const { walks, drives } of planOf(t, minutes, rainy, warm)) {
    for (const w of walks) {
      const s = position(w.born, w.v, w.stops, now)
      if (s > LANE_END) continue
      const still = waiting(w.born, w.v, w.stops, now)
      people.push({ ...w.who, ...place(w, w.who.dir * s), waiting: still, stride: still ? 1 : Math.floor((s * 2 + w.step + 400) % 2) })
    }
    for (const d of drives) {
      const s = carAt(d.born, d.v, d.stops, now)
      if (s <= LANE_END && s >= -LANE_END) cars.push({ ...d.car, ...place(d, d.car.dir * s) })
    }
  }
  return { people, cars }
}

// ---------- drawing ----------
// Six columns by thirteen rows, h hair, s skin, e eyes, t shirt, p pants, b shoes; two frames of legs.
const FRONT = ['..hh..', '.hhhh.', '.ssss.', '.sess.', '..ss..', '.tttt.', 'tttttt', '.tttt.', '.tttt.', '.pppp.']
const BACK = ['..hh..', '.hhhh.', '.hhhh.', '.hhhh.', '..ss..', '.tttt.', 'tttttt', '.tttt.', '.tttt.', '.pppp.']
const LEGS = [['.p..p.', '.p..p.', '.b..b.'], ['..pp..', '..pp..', '..bb..']]

function walker(b: Brush, who: Person): void {
  const pal: Record<string, string> = { h: who.hair, s: who.skin, e: INK, t: who.shirt, p: who.pants, b: INK }
  const rows = [...(who.dir === 1 ? FRONT : BACK), ...(LEGS[who.stride] as string[])] // towards us when walking down the screen
  const x = b.X(who.gx, who.gy) - 3, y = b.Y(who.gx, who.gy, -6) - rows.length
  rows.forEach((r, j) => { for (let i = 0; i < r.length; i++) if (r[i] !== '.') b.put(x + i, y + j, pal[r[i] as string] as string) })
  if (who.umbrella === null) return
  for (const [dx, dy, w] of [[-1, -3, 9], [-3, -2, 13], [-4, -1, 15]] as const) for (let i = 0; i < w; i++) b.put(x + dx + i, y + dy, who.umbrella)
  for (let j = -1; j <= 6; j++) b.put(x + 6, y + j, INK) // held in the hand, beside the head
}

function driven(b: Brush, c: Car, axis: 'x' | 'y'): void {
  car(b, c.gx - (axis === 'x' ? CAR_LEN : CAR_WID) / 2, c.gy - (axis === 'x' ? CAR_WID : CAR_LEN) / 2, axis, c.color, c.dir)
  if (c.dir !== 1) return // the headlights show when it comes our way
  const beam = 0.25 * Math.max(0, (b.look.glow - 0.75) * 4) // only once it is dark: fainter, over a road still in the light of dusk, the pool reads as a stain
  if (beam === 0) return
  const x = b.X(c.gx + (axis === 'x' ? 2.1 : 0), c.gy + (axis === 'y' ? 2.1 : 0)), y = b.Y(c.gx + (axis === 'x' ? 2.1 : 0), c.gy + (axis === 'y' ? 2.1 : 0), -6)
  for (let dy = -5; dy <= 5; dy++) for (let dx = -9; dx <= 9; dx++) if ((dx / 9) ** 2 + (dy / 5) ** 2 <= 1) b.halo(x + dx, y + dy, '#fff3a0', beam)
}

// What the city drawing says covers each of its pixels: a walker or a car is not drawn where something in front of it stands.
export type Cover = { area: Area; cover: Uint16Array; corners: Float32Array }
export type LifeIn = { area: Area; city: Cover; look: Look; t: number; minutes: number; weather: WeatherKind; into?: Uint8ClampedArray }

// Draws the streets into a buffer as large as `area` (`into`, cleared first, or a new one), whose origin is the room's where the city stands now. Returns the buffer and how many it drew.
export function drawLife(o: LifeIn): { buf: Uint8ClampedArray; count: number } {
  const st = streetAt(o.t, o.minutes, o.weather === 'rain' || o.weather === 'snow' || o.weather === 'storm')
  const b = new Brush(o.area.w, o.area.h, o.area.ox, o.area.oy, o.look, o.into)
  const { area: c, cover, corners } = o.city
  const dx = c.ox - o.area.ox, dy = c.oy - o.area.oy
  let gx = 0, gy = 0
  b.hidden = (_, x, y) => {
    const cx = x + dx, cy = y + dy
    if (cx < 0 || cy < 0 || cx >= c.w || cy >= c.h) return false
    const k = cover[cy * c.w + cx] as number
    return k > 0 && (corners[k * 2] as number) > gx && (corners[k * 2 + 1] as number) > gy
  }
  // what stands on the ground is painted from the back by its footprint, so a post stands before the cars behind it, however long, and behind those before it
  type Standing = { x0: number; x1: number; y0: number; y1: number; gx: number; gy: number; paint: () => void }
  const standing = (gx: number, gy: number, lx: number, ly: number, paint: () => void): Standing => ({ x0: gx - lx / 2, x1: gx + lx / 2, y0: gy - ly / 2, y1: gy + ly / 2, gx, gy, paint })
  const seen = ({ gx, gy }: { gx: number; gy: number }): boolean => {
    const x = b.X(gx, gy), y = b.Y(gx, gy, -6)
    return gx + gy > CITY_END && x > -40 && x < b.w + 40 && y > -10 && y < b.h + 60
  }
  const arms = JUNCTIONS.flatMap((j, n) => j.arms.map((a) => ({ ...a, colour: signalAt(n, a.axis, o.t) })))
  const items = [
    ...arms.map((a) => standing(a.post[0], a.post[1], 0, 0, () => signalMast(b, a.post[0], a.post[1]))),
    ...st.people.map((w) => standing(w.gx, w.gy, 0, 0, () => walker(b, w))),
    ...st.cars.map((c) => {
      const axis = (STREETS[c.street] as Street).axis
      return standing(c.gx, c.gy, axis === 'x' ? CAR_LEN : CAR_WID, axis === 'x' ? CAR_WID : CAR_LEN, () => driven(b, c, axis))
    }),
  ].filter(seen).sort((p, q) => p.gx + p.gy - (q.gx + q.gy))
  // the arms and their heads are higher than any car or walker: they go over all of them
  const over = arms.map((a) => ({ gx: a.head[0], gy: a.head[1], paint: () => signalArm(b, a.post, a.head, a.colour) })).filter(seen).sort((p, q) => p.gx + p.gy - (q.gx + q.gy))
  for (const it of [...sortIso(items), ...over]) {
    gx = it.gx
    gy = it.gy
    b.hz = hazeAt(it.gx + it.gy)
    it.paint()
  }
  return { buf: b.buf, count: items.length + over.length }
}

// The layer is on while the ground of the city is on the page and the user wants motion. `bottom` is the bottom of the page under the room's origin, `shift` how far the city has moved down.
export const streetActive = (shift: number, bottom: number, reduced: boolean): boolean => !reduced && CITY_END * 6 - 24 + shift < bottom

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
