// Where the layers of the city go on the page, how they move between floors, and when they are drawn again. Pure.
import type { WeatherKind } from '../../shared/sky'
import type { Season } from '../../shared/season'
import { FIXED_DAY, lightKey, type Day, type Light } from '../daycycle'
import { SLIDE_MS } from '../floors'
import { ORIGIN } from '../layout'
import { skyColours } from '../sky'
import { FLOOR, rgb, type Look } from './brush'
import { CITY_TOP } from './generate'
import { HORIZON_TOP, type Area } from './layers'

// The page in the pixels of the room: a buffer of w by h that covers it, the room's origin at (ox, oy) in it, its corner at (left, top) CSS px (0 or less).
export type View = { scale: number; w: number; h: number; ox: number; oy: number; left: number; top: number }

// The grid of the buffer is the grid of the room, half pixels included: the room's corner at (roomLeft, roomTop) is a whole number of pixels from the buffer's.
export function viewOf(pageW: number, pageH: number, roomLeft: number, roomTop: number, scale: number): View {
  const kx = Math.ceil(roomLeft / scale), ky = Math.ceil(roomTop / scale)
  return { scale, left: roomLeft - kx * scale, top: roomTop - ky * scale, ox: kx + ORIGIN.x, oy: ky + ORIGIN.y, w: kx + Math.ceil((pageW - roomLeft) / scale), h: ky + Math.ceil((pageH - roomTop) / scale) }
}

// A drawing kept while the page is resized: the same buffer, put back on the room at its new corner and scale. It may not reach the edges of a page that grew.
export const anchored = (v: View, roomLeft: number, roomTop: number, scale: number): View => ({ ...v, scale, left: roomLeft - (v.ox - ORIGIN.x) * scale, top: roomTop - (v.oy - ORIGIN.y) * scale })

// The buffer of a layer: as wide as the page, from `from` px above the room's origin (negative) down to the bottom of the page on the hall. Going up only moves it down.
const areaOf = (v: View, from: number): Area => ({ w: v.w, h: v.h - v.oy - from, ox: v.ox, oy: -from })
export const cityArea = (v: View): Area => areaOf(v, CITY_TOP)
export const horizonArea = (v: View): Area => areaOf(v, HORIZON_TOP)
// The CSS top of the canvas of a layer.
export const cssTop = (v: View, a: Area): number => v.top + (v.oy - a.oy) * v.scale

// ---------- the slide ----------
export const HORIZON_FLOOR = 26 // the horizon moves half as far as the city

// How far each thing is from its place, in whole pixels of the room, when the picture stands at floor `pos` while `shown` is the floor of the room.
export const offsets = (pos: number, shown: number): { city: number; room: number; horizon: number } => {
  const city = Math.round(pos * FLOOR)
  return { city, room: city - shown * FLOOR, horizon: Math.round(pos * HORIZON_FLOOR) }
}

// The floor the picture stands at: it goes to the shown floor over SLIDE_MS. One value drives every layer.
export class Slide {
  private from = 0
  private to = 0
  private t0 = Number.NEGATIVE_INFINITY

  set(floor: number, now: number, slide: boolean): void {
    this.from = slide ? this.pos(now) : floor
    this.to = floor
    this.t0 = now
  }

  pos(now: number): number {
    const t = Math.min(1, Math.max(0, (now - this.t0) / SLIDE_MS))
    return this.from + (this.to - this.from) * (1 - (1 - t) * (1 - t))
  }

  moving(now: number): boolean {
    return this.from !== this.to && now - this.t0 < SLIDE_MS
  }

  // How far up the room and the facade go from their place during this move, in pixels: the facade is drawn that much further down.
  reach(now: number): number {
    return this.moving(now) ? Math.ceil(Math.max(0, this.to - this.from) * FLOOR) : 0
  }
}

// ---------- the light of the neighbours ----------
export const windowStep = (minutes: number): number => Math.floor((((minutes % 1440) + 1440) % 1440) / 30)
// The share of the neighbour windows that are lit, at each hour: many in the evening, few at 3 am.
const SHARE = [0.22, 0.14, 0.09, 0.06, 0.06, 0.09, 0.16, 0.24, 0.3, 0.3, 0.3, 0.3, 0.3, 0.3, 0.3, 0.3, 0.3, 0.34, 0.4, 0.44, 0.44, 0.4, 0.36, 0.3]
export const windowShare = (step: number): number => {
  const h = Math.floor(step / 2), a = SHARE[h % 24] as number, b = SHARE[(h + 1) % 24] as number
  return step % 2 ? (a + b) / 2 : a
}

// What the time of the year does to the city.
export type Year = { season: Season; snow: boolean }
export const SUMMER: Year = { season: 'summer', snow: false }

export function lookOf(light: Light, weather: WeatherKind, minutes: number, year: Year = SUMMER): Look {
  return {
    mul: light.mul,
    glow: Math.min(1, Math.max(0, (light.night - 0.15) / 0.35)),
    haze: rgb(skyColours(light, weather).bottom),
    share: windowShare(windowStep(minutes)),
    shutters: light.night > 0.7,
    season: year.season,
    snow: year.snow,
    fog: weather === 'fog',
  }
}

// What the still layers show, as a string: they are drawn again when it changes. The shown floor is not in it.
export const cityKey = (v: View, weather: WeatherKind, minutes: number, year: Year = SUMMER, day: Day = FIXED_DAY): string => `${v.w}|${v.h}|${v.ox}|${v.oy}|${lightKey(minutes, day)}|${weather}|${windowStep(minutes)}|${year.season}|${year.snow}`
