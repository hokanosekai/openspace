// The traffic lights of the four intersections around our building. A fixed cycle of the real clock: x green, amber, both red, then the same for y.

export type Axis = 'x' | 'y' // the way a street runs
export type Colour = 'green' | 'amber' | 'red'

export const GREEN = 10 // seconds
export const AMBER = 2
export const CLEAR = 3 // both ways are red: what is in the intersection leaves it
export const HALF_CYCLE = GREEN + AMBER + CLEAR
export const CYCLE = 2 * HALF_CYCLE

export const LANE_OFF = 0.9 // a car drives this far from the middle of its road

type Point = readonly [number, number]
// A light: a post on the pavement and an arm straight across to its head, over the lane of the cars that go `dir` along the `axis` street, before the crossing.
export type Arm = { axis: Axis; dir: 1 | -1; post: Point; head: Point }
// The middle of the intersection, how far into the cycle it is when the clock is at zero, and its light for each street.
export type Junction = { x: number; y: number; off: number; arms: readonly Arm[] }
// `off`: how far the post stands from the middle of its road, on the side of its lane. `before`: how far from the middle of the intersection, towards where the cars come from.
type Placed = readonly [dir: 1 | -1, off: number, before: number]
function junction(x: number, y: number, clock: number, onX: Placed, onY: Placed): Junction {
  const arm = (axis: Axis, [dir, off, before]: Placed): Arm => {
    const side = axis === 'x' ? dir : -dir // the side of the road that way keeps
    const at = (across: number): Point => (axis === 'x' ? [x - dir * before, y + side * across] : [x + side * across, y - dir * before])
    return { axis, dir, post: at(off), head: at(LANE_OFF) }
  }
  return { x, y, off: clock, arms: [arm('x', onX), arm('y', onY)] }
}
// Which of the two lanes each light hangs over is what shows best: a post on the far side of a road from the walking lines, away from the trees and the lamps, and not behind our building.
export const JUNCTIONS: readonly Junction[] = [
  junction(-5.175, -5.175, 0, [-1, 2.95, 4.2], [-1, 2.45, 4.2]),
  junction(20.575, -5.175, 8, [1, 2.45, 4.2], [-1, 2.45, 4.2]),
  junction(-5.175, 21.575, 19, [-1, 3.5, 5], [1, 2.95, 3.5]),
  junction(20.575, 21.575, 26, [1, 2.45, 4.2], [-1, 2.45, 4.2]),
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
