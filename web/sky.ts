// The sky of the page: it follows the day cycle and the weather. Drawn into a buffer once per light change or resize, never per frame.
import { fnv1a } from '../shared/hash'
import { mixHex, type Light } from './daycycle'
import type { Painter } from './sprites'
import type { WeatherKind } from '../shared/sky'

const h32 = (a: number, b = 0): number => fnv1a(`sky:${a}:${b}`)

function disc(p: Painter, cx: number, cy: number, r: number, c: string): void {
  for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) if (x * x + y * y <= r * r + r / 2) p.px(cx + x, cy + y, c)
}

// By weather: how many clouds, how dark they are (and how grey the sky goes), how much of the sun is left.
const WX: Record<WeatherKind, { clouds: number; dark: number; sun: number }> = {
  clear: { clouds: 5, dark: 0, sun: 1 },
  cloudy: { clouds: 9, dark: 0.3, sun: 0.55 },
  overcast: { clouds: 15, dark: 0.45, sun: 0.1 },
  fog: { clouds: 0, dark: 0.8, sun: 0.12 },
  rain: { clouds: 13, dark: 0.6, sun: 0.2 },
  snow: { clouds: 13, dark: 0.4, sun: 0.1 },
  storm: { clouds: 17, dark: 0.85, sun: 0 },
}
const OVERCAST = '#5d6475'
const CLOUD_DARK = '#4a5163'
const MIST_DAY = '#c6ced6', MIST_NIGHT = '#2b3350' // fog and snow clouds are pale by day

// The colours of the sky at its top and at its foot, weather included. The foot is also the haze of the city.
export const skyColours = (light: Light, kind: WeatherKind): { top: string; bottom: string } => {
  if (kind === 'fog' || kind === 'snow') {
    const mist = mixHex(MIST_DAY, MIST_NIGHT, light.night), k = kind === 'fog' ? 0.8 : 0.5
    return { top: mixHex(light.top, mist, k), bottom: mixHex(light.bottom, mist, k) }
  }
  const k = WX[kind].dark * 0.5
  return { top: mixHex(light.top, OVERCAST, k), bottom: mixHex(light.bottom, OVERCAST, k) }
}

// The light as the room's windows see it: the sky of the weather, with no sun or moon behind thick clouds.
export const throughWindows = (light: Light, kind: WeatherKind): Light => ({ ...light, ...skyColours(light, kind), sun: WX[kind].sun < 0.5 ? null : light.sun, moon: WX[kind].dark > 0.35 ? null : light.moon })

export function drawSky(p: Painter, light: Light, kind: WeatherKind = 'clear'): void {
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
  const { sun, moon } = light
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
  p.alpha = keep
}
