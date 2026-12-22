// How far along its lane somebody is, with the lights. A lane is measured the way one goes: from -LANE_END to LANE_END.
// The way of somebody is the straight one, capped by their stops: at `p` until `r`, then on at their speed. So it never goes back, never jumps, and is a pure function of the time.
import { CURB, HALF } from './ground'
import { CAR_LEN } from './props'
import { AMBER, CLEAR, CYCLE, GREEN, greenStart, HALF_CYCLE, JUNCTIONS, type Axis } from './signals'

export const LANE_END = 90 // a lane goes from -LANE_END to LANE_END cells: longer than the largest page, and into the haze at the far end
export type Stop = readonly [number, number] // where, and until when, in seconds
export type Crossed = { c: number; j: number } // an intersection a lane goes through: its middle along the lane, and its index

export const lanes = (axis: Axis, at: number, dir: 1 | -1): Crossed[] =>
  JUNCTIONS.map((n, j) => ({ n, j })).filter(({ n }) => (axis === 'x' ? n.y : n.x) === at).map(({ n, j }) => ({ c: dir * (axis === 'x' ? n.x : n.y), j })).sort((a, b) => a.c - b.c)

export function position(born: number, v: number, stops: readonly Stop[], t: number): number {
  let s = v * (t - born) - LANE_END
  for (const [p, r] of stops) s = Math.min(s, p + v * Math.max(0, t - r))
  return s
}
export const waiting = (born: number, v: number, stops: readonly Stop[], t: number): boolean => {
  const s = position(born, v, stops, t)
  return stops.some(([p, r]) => t < r && p === s)
}
// When the way goes past `p`.
function passes(born: number, v: number, stops: readonly Stop[], p: number): number {
  let t = born + (p + LANE_END) / v
  for (const [q, r] of stops) if (q <= p) t = Math.max(t, r + (p - q) / v)
  return t
}

// ---------- cars ----------
const EDGE = HALF + CURB + 1.5 // the far edge of a crossing, from the middle of the intersection
export const STOP_AT = EDGE + 0.2 + CAR_LEN / 2 // the middle of a car that waits, before the middle of the intersection
const OUT_AT = EDGE + CAR_LEN / 2 // and past it once it has left the crossing on the far side
const LATE = 0.6 // of the amber: whoever is this close cannot stop any more
export const RAMP = 0.8 // seconds to brake or to get going: what is shown is the mean of the way over that long
const TAU = 0.7 // a driver goes this long after the one ahead
export const GAP = CAR_LEN + 0.9 // and stops this far behind it, middle to middle

// The stops of a car born at `born` on a lane, after the car ahead, whose stops are `ahead`: it does what that one did, a moment later and a length behind, where that holds it back.
// The lights clear a queue in one green, so what a car inherits ends there, and nothing of the past beyond a cycle or two matters.
export function carStops(born: number, v: number, axis: Axis, crossed: readonly Crossed[], ahead: readonly Stop[]): Stop[] {
  const stops: Stop[] = []
  for (const [p, r] of ahead) if (r + TAU > born + (p - GAP + LANE_END) / v) stops.push([p - GAP, r + TAU])
  for (const { c, j } of crossed) {
    const line = c - STOP_AT
    for (;;) {
      const t = passes(born, v, stops, line), green = greenStart(j, axis, t)
      // only in the green, or just after, and only if it is out before the other way goes
      if (t - green <= GREEN + LATE && passes(born, v, stops, c + OUT_AT) + RAMP <= green + HALF_CYCLE) break
      stops.push([line, green + CYCLE])
    }
  }
  return stops
}
const SAMPLES = 5
export function carAt(born: number, v: number, stops: readonly Stop[], t: number): number {
  let sum = 0
  for (let i = 0; i < SAMPLES; i++) sum += position(born, v, stops, t - (i * RAMP) / (SAMPLES - 1))
  return sum / SAMPLES
}

// ---------- walkers ----------
const KERB = HALF + CURB // from the middle of a road to the pavement
// Walkers wait at the kerb, `back` cells behind it, and cross with the cars of their way, if they are over before the others go.
export function walkStops(born: number, v: number, axis: Axis, crossed: readonly Crossed[], back: number): Stop[] {
  const stops: Stop[] = []
  for (const { c, j } of crossed) {
    const spot = c - KERB - 0.15 - back
    const t = passes(born, v, stops, spot), green = greenStart(j, axis, t)
    if (t - green > GREEN + AMBER + CLEAR - (c + KERB - spot) / v) stops.push([spot, green + CYCLE])
  }
  return stops
}
