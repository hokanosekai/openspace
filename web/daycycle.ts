// The day, from the browser's local time and the sun of the place. Pure: minutes since midnight and the boundaries of the day in, a phase blend and the colours that go with it out.
export type Phase = 'night' | 'dawn' | 'day' | 'dusk'
export type Blend = { a: Phase; b: Phase; k: number } // k 0 is all a, 1 is all b

export const HALF_WINDOW = 15 // minutes either side of a boundary: the blend lasts 30 minutes
const DAY_MIN = 1440
const wrap = (m: number): number => ((m % DAY_MIN) + DAY_MIN) % DAY_MIN
// Where minute m is in the turn that starts at minute `from`.
const since = (from: number, m: number): number => wrap(m - from)

// The boundaries of a day, in minutes of the page's clock. They follow each other round the clock and can cross midnight (a place in another time zone).
// `all`: the sun does not set, or does not rise, that day.
export type Day = { dawn: number; day: number; dusk: number; night: number; rise: number; set: number; all?: 'day' | 'night' }
// The day when no place is known.
export const FIXED_DAY: Day = { dawn: 6 * 60, day: 8 * 60, dusk: 18 * 60, night: 21 * 60, rise: 6 * 60, set: 18 * 60 }

// Dawn from 30 min before sunrise to 60 after, dusk from 60 min before sunset to 30 after. A very short day or night keeps a phase of each, 30 minutes apart so that no two blends meet.
export function dayOf(rise: number, set: number): Day {
  const light = since(rise, set), noon = rise + light / 2, midnight = noon + DAY_MIN / 2
  const day = Math.min(rise + 60, noon - HALF_WINDOW), dusk = Math.max(rise + light - 60, noon + HALF_WINDOW)
  const dawn = Math.min(Math.max(rise - 30, midnight - DAY_MIN + HALF_WINDOW), day - 2 * HALF_WINDOW)
  const night = Math.max(Math.min(rise + light + 30, midnight - HALF_WINDOW), dusk + 2 * HALF_WINDOW)
  return { dawn: wrap(dawn), day: wrap(day), dusk: wrap(dusk), night: wrap(night), rise: wrap(rise), set: wrap(set) }
}
export const allDay = (all: 'day' | 'night'): Day => ({ ...FIXED_DAY, all })

export function phaseOfMinute(m: number, d: Day = FIXED_DAY): Phase {
  if (d.all) return d.all
  const t = since(d.dawn, m)
  if (t < since(d.dawn, d.day)) return 'dawn'
  if (t < since(d.dawn, d.dusk)) return 'day'
  return t < since(d.dawn, d.night) ? 'dusk' : 'night'
}

export function blendAt(minutes: number, d: Day = FIXED_DAY): Blend {
  if (!d.all) {
    for (const [at, a, b] of [[d.dawn, 'night', 'dawn'], [d.day, 'dawn', 'day'], [d.dusk, 'day', 'dusk'], [d.night, 'dusk', 'night']] as const) {
      const t = since(at - HALF_WINDOW, minutes)
      if (t < 2 * HALF_WINDOW) return { a, b, k: t / (2 * HALF_WINDOW) }
    }
  }
  const p = phaseOfMinute(minutes, d)
  return { a: p, b: p, k: 0 }
}

// The phase the HUD shows: the one the blend is closer to.
export const phaseNow = (minutes: number, d: Day = FIXED_DAY): Phase => {
  const { a, b, k } = blendAt(minutes, d)
  return k < 0.5 ? a : b
}

export type Light = {
  top: string // sky colour at the top and at the horizon
  bottom: string
  mul: readonly [number, number, number] // the room tint: every pixel of the frame is multiplied by it
  night: number // 0 by day, 1 at night: stars, lamps and screens glow from about 0.35
  minutes: number
  sun: number | null // where the sun and the moon are along their arcs: 0 rises, 1 sets, null while below the horizon
  moon: number | null
}

const IDX: Record<Phase, number> = { night: 0, dawn: 1, day: 2, dusk: 3 }
const STEPS = 6 // the blend is rebuilt in 6 steps, not every frame
// Changes only when the picture has to change: a new phase or the next step of a blend.
export const lightKey = (minutes: number, d: Day = FIXED_DAY): number => {
  const { a, b, k } = blendAt(minutes, d)
  return IDX[a] * 100 + IDX[b] * 10 + Math.round(k * STEPS)
}

const PAL: Record<Phase, { top: string; bottom: string; mul: [number, number, number]; night: number }> = {
  night: { top: '#0b1030', bottom: '#26356b', mul: [0.56, 0.62, 0.86], night: 1 },
  dawn: { top: '#7a86d8', bottom: '#ffb98a', mul: [1, 0.93, 0.88], night: 0.25 },
  day: { top: '#6cc4f2', bottom: '#bfe9ff', mul: [1, 1, 1], night: 0 },
  dusk: { top: '#5a4a9c', bottom: '#ff8a5c', mul: [1, 0.82, 0.7], night: 0.4 },
}

const hexv = (h: string, i: number): number => parseInt(h.slice(1 + i * 2, 3 + i * 2), 16)
export const mixHex = (x: string, y: string, k: number): string => {
  const c = (i: number) => Math.round(hexv(x, i) + (hexv(y, i) - hexv(x, i)) * k).toString(16).padStart(2, '0')
  return `#${c(0)}${c(1)}${c(2)}`
}

// The light of a minute, the blend rounded to its step so that the same key always gives the same picture.
export function lightAt(minutes: number, d: Day = FIXED_DAY): Light {
  const { a, b, k: raw } = blendAt(minutes, d)
  const k = Math.round(raw * STEPS) / STEPS
  const A = PAL[a], B = PAL[b]
  const lerp = (x: number, y: number) => x + (y - x) * k
  return {
    top: mixHex(A.top, B.top, k), bottom: mixHex(A.bottom, B.bottom, k),
    mul: [lerp(A.mul[0], B.mul[0]), lerp(A.mul[1], B.mul[1]), lerp(A.mul[2], B.mul[2])],
    night: lerp(A.night, B.night), minutes: wrap(minutes), sun: sunT(minutes, d), moon: moonT(minutes, d),
  }
}

// Where the sun or the moon is along its arc. The moon is up from sunset to sunrise.
const along = (from: number, to: number, m: number): number | null => {
  const t = since(from, m), span = since(from, to)
  return t <= span ? t / span : null
}
export const sunT = (minutes: number, d: Day = FIXED_DAY): number | null => (d.all === 'night' ? null : d.all === 'day' ? wrap(minutes) / DAY_MIN : along(d.rise, d.set, minutes))
export const moonT = (minutes: number, d: Day = FIXED_DAY): number | null => (d.all === 'day' ? null : d.all === 'night' ? wrap(minutes) / DAY_MIN : along(d.set, d.rise, minutes))

export const DAY_LIGHT: Light = lightAt(12 * 60)

// Colour divided by the room tint, so that a pixel baked into the room background comes out as the colour itself once the frame is tinted (sky in the windows glows).
export function lit(c: string, mul: readonly [number, number, number]): string {
  const f = (i: number) => Math.min(255, Math.round(hexv(c, i) / (mul[i] as number))).toString(16).padStart(2, '0')
  return `#${f(0)}${f(1)}${f(2)}`
}
