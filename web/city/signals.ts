// The traffic lights of the four intersections around our building. A fixed cycle of the real clock: x green, amber, both red, then the same for y.

export type Axis = 'x' | 'y' // the way a street runs
export type Colour = 'green' | 'amber' | 'red'

export const GREEN = 10 // seconds
export const AMBER = 2
export const CLEAR = 3 // both ways are red: what is in the intersection leaves it
export const HALF_CYCLE = GREEN + AMBER + CLEAR
export const CYCLE = 2 * HALF_CYCLE

// The middle of the intersection, how far into the cycle it is when the clock is at zero, and where its post stands.
export type Junction = { x: number; y: number; off: number; post: readonly [number, number] }
// A post stands at the corner that shows best: the one nearest to our building, so it is on a small page too, but not where the building hides it.
const junction = (x: number, y: number, off: number, dx: number, dy: number): Junction => ({ x, y, off, post: [x + dx, y + dy] })
export const JUNCTIONS: readonly Junction[] = [
  junction(-5.175, -5.175, 0, 4.2, -2.95),
  junction(20.575, -5.175, 8, -3.5, 2.75),
  junction(-5.175, 21.575, 19, 2.75, -3.5),
  junction(20.575, 21.575, 26, 2.75, -3.5),
]

// The start, in seconds, of the latest green of `axis` at or before `t` seconds.
export function greenStart(j: number, axis: Axis, t: number): number {
  const first = (axis === 'x' ? 0 : HALF_CYCLE) - (JUNCTIONS[j] as Junction).off
  return Math.floor((t - first) / CYCLE) * CYCLE + first
}

export function signalAt(j: number, axis: Axis, t: number): Colour {
  const s = t / 1000, age = s - greenStart(j, axis, s)
  return age < GREEN ? 'green' : age < GREEN + AMBER ? 'amber' : 'red'
}
