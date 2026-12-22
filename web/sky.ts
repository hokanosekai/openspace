// The backdrop of the page: a sky that follows the day cycle, with a flat pixel city along the bottom. Drawn into a buffer once per light change or resize, never per frame.
import { fnv1a } from '../shared/hash'
import { mixHex, moonT, sunT, type Light } from './daycycle'
import { ARM, FLOOR_H, groundZ } from './facade'
import { SLIDE_MS } from './floors'
import { RD, RW } from './layout'
import { at } from './proj'
import type { Painter } from './sprites'
import type { WeatherKind } from './weather'

const h32 = (a: number, b = 0): number => fnv1a(`sky:${a}:${b}`)

function disc(p: Painter, cx: number, cy: number, r: number, c: string): void {
  for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) if (x * x + y * y <= r * r + r / 2) p.px(cx + x, cy + y, c)
}

// By weather: how many clouds, how dark they are (and how grey the sky goes), how much of the sun is left.
const WX: Record<WeatherKind, { clouds: number; dark: number; sun: number }> = {
  clear: { clouds: 5, dark: 0, sun: 1 },
  cloudy: { clouds: 9, dark: 0.3, sun: 0.55 },
  rain: { clouds: 13, dark: 0.6, sun: 0.2 },
  storm: { clouds: 17, dark: 0.85, sun: 0 },
}
const OVERCAST = '#5d6475'
const CLOUD_DARK = '#4a5163'

// Where the two layers of the city stand, as an offset of their base from the bottom of the page (negative: above it).
// The city stands on the ground: while the line of the ground is on the page, both layers rise from it, so near the ground the neighbours of the building show beside and behind it.
// Once the ground is under the page the city sinks, the near layer faster than the far one (parallax): from DROP_FLOORS floors under the page on, only the tops of the far layer are left, a strip of horizon under a lot of sky.
export type Drop = { far: number; near: number }
export const DROP_FLOORS = 6
export const DROP_FAR = 7
export const DROP_NEAR = 9
export const cityDrop = (groundY: number, pageH: number): Drop => {
  const over = groundY - pageH // how far the ground is under the bottom of the page
  if (over <= 0) return { far: over, near: over }
  const f = Math.min(DROP_FLOORS, over / FLOOR_H)
  return { far: Math.round(f * DROP_FAR), near: Math.round(f * DROP_NEAR) }
}

// The line of the ground behind the building, in room pixels: the higher of the two ends of the street (the end of each arm, on the building's side), where the city stands.
export const groundLine = (shown: number): number => {
  const z = groundZ(shown)
  return Math.min(at(-ARM, RD, z)[1], at(RW, -ARM, z)[1])
}

// The drop the page shows: it moves from where it is to the drop of the new floor over SLIDE_MS (the slide of the building), or jumps.
export class CityDrop {
  private from: Drop = { far: 0, near: 0 }
  private to: Drop = { far: 0, near: 0 }
  private t0 = 0

  set(to: Drop, now: number, slide: boolean): void {
    this.from = slide ? this.at(now) : to
    this.to = to
    this.t0 = slide ? now : now - SLIDE_MS // no slide: the move is already over
  }

  at(now: number): Drop {
    const t = Math.min(1, Math.max(0, (now - this.t0) / SLIDE_MS))
    const k = 1 - (1 - t) * (1 - t) // the ease-out of the slide of the room
    return { far: Math.round(this.from.far + (this.to.far - this.from.far) * k), near: Math.round(this.from.near + (this.to.near - this.from.near) * k) }
  }

  moving(now: number): boolean {
    return now - this.t0 < SLIDE_MS
  }
}

// The buildings stand on the base line (the bottom of the page plus `drop`) and go down to the bottom of the page, so nothing shows under them when the base is above it.
function skyline(p: Painter, light: Light, near: boolean, drop: number): void {
  const dark = mixHex(near ? '#56658f' : '#8d9dc4', near ? '#0e1230' : '#1a2148', light.night)
  const c = near ? dark : mixHex(dark, light.bottom, 0.25 * (1 - light.night))
  const lamp = near && light.night > 0.3
  const base = p.h + drop
  let x = near ? 0 : -5
  for (let i = 0; x < p.w; i++) {
    const hh = h32(i, near ? 1 : 2)
    const w = 7 + (hh % 9)
    const h = (near ? 36 : 34) + ((hh >>> 8) % (near ? 30 : 36))
    const top = base - h
    if (top < p.h) {
      p.rect(x, top, w, p.h - top, c)
      if (near && (hh >>> 16) % 4 === 0) p.rect(x + (w >> 1), top - 3, 1, 3, c) // an antenna
      if (lamp) {
        for (let wy = top + 3; wy < Math.min(p.h, base - 3); wy += 4) {
          for (let wx = x + 2; wx < x + w - 2; wx += 3) if (h32(wx, wy) % 100 < 55 * light.night) p.px(wx, wy, '#ffd76a')
        }
      }
    }
    x += w + (near ? 1 : 0)
  }
}

// The colours of the sky at its top and at its foot, weather included. The foot is also the haze of the city.
export const skyColours = (light: Light, kind: WeatherKind): { top: string; bottom: string } => {
  const k = WX[kind].dark * 0.5
  return { top: mixHex(light.top, OVERCAST, k), bottom: mixHex(light.bottom, OVERCAST, k) }
}

export function drawSky(p: Painter, light: Light, kind: WeatherKind = 'clear', drop: Drop = { far: 0, near: 0 }): void {
  const keep = p.alpha // the caller's alpha is restored; the sky itself is drawn opaque
  p.alpha = 1
  const wx = WX[kind]
  const { top, bottom } = skyColours(light, kind)
  for (let y = 0; y < p.h; y++) p.rect(0, y, p.w, 1, mixHex(top, bottom, Math.min(1, (y / p.h) * 1.15)))
  if (light.night > 0.3) {
    const n = Math.floor(light.night * (1 - wx.dark) * (p.w * p.h) / 900) // a storm hides the stars
    for (let i = 0; i < n; i++) {
      const x = h32(i, 1) % p.w, y = h32(i, 2) % Math.floor(p.h * 0.65)
      p.px(x, y, h32(i, 3) % 5 === 0 ? '#ffffff' : '#b9c4ee')
    }
  }
  const sun = sunT(light.minutes), moon = moonT(light.minutes)
  const arc = (t: number) => ({ x: Math.round(p.w * (0.12 + 0.76 * t)), y: Math.round(p.h * 0.5 - Math.sin(Math.PI * t) * p.h * 0.3) })
  if (sun !== null && wx.sun > 0) {
    const { x, y } = arc(sun)
    p.alpha = 0.25 * wx.sun
    disc(p, x, y, 10, '#fff2a0')
    p.alpha = wx.sun
    disc(p, x, y, 6, '#fff2a0')
    p.alpha = 1
  }
  if (moon !== null) {
    const { x, y } = arc(moon)
    p.alpha = 1 - wx.dark // the moon fades behind the clouds
    // the crescent: a disc minus a shifted disc, so no sky colour is painted over the stars or the gradient
    for (let dy = -6; dy <= 6; dy++) {
      for (let dx = -6; dx <= 6; dx++) {
        if (dx * dx + dy * dy > 36 + 3) continue
        if ((dx - 3) ** 2 + (dy + 2) ** 2 <= 25 + 2) continue
        p.px(x + dx, y + dy, '#f4f1d0')
      }
    }
    p.alpha = 1
  }
  if (light.night < 0.6 || kind !== 'clear') {
    const c = mixHex(mixHex('#ffffff', light.bottom, Math.min(1, 0.45 * light.night * 2)), CLOUD_DARK, wx.dark)
    for (let i = 0; i < wx.clouds; i++) {
      const x = h32(i, 7) % p.w, y = Math.floor(p.h * (0.1 + 0.3 * ((h32(i, 8) % 100) / 100)))
      p.rect(x + 2, y, 14, 2, c)
      p.rect(x, y + 2, 20, 2, c)
      p.rect(x + 5, y - 2, 8, 2, c)
    }
  }
  skyline(p, light, false, drop.far)
  skyline(p, light, true, drop.near)
  p.alpha = keep
}
