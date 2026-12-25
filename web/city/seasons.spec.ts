import { describe, expect, test } from 'bun:test'

import { SEASONS, type Season } from '../../shared/season'
import { lightAt } from '../daycycle'
import { Brush } from './brush'
import { groundAt, snowed } from './ground'
import { drawCity } from './layers'
import { car, tree } from './props'
import { cityKey, lookOf, viewOf } from './view'

const NOON = lightAt(13 * 60)
const look = (season: Season, snow = false, weather: 'clear' | 'fog' = 'clear') => lookOf(NOON, weather, 780, { season, snow })
const drawn = (season: Season, kind: number, snow = false, gx = 0) => {
  const b = new Brush(60, 60, 30, 50, look(season, snow))
  tree(b, gx, -gx, undefined, kind, 3)
  return b.buf
}
const pixels = (buf: Uint8ClampedArray, yes: (r: number, g: number, b: number) => boolean): number => {
  let n = 0
  for (let i = 0; i < buf.length; i += 4) if (buf[i + 3] === 255 && yes(buf[i]!, buf[i + 1]!, buf[i + 2]!)) n++
  return n
}
const leafy = (buf: Uint8ClampedArray) => pixels(buf, () => true)

describe('trees', () => {
  test('each season has its own, a fir is the same all year', () => {
    expect(new Set(SEASONS.map((s) => drawn(s, 0).join())).size).toBe(4)
    expect(new Set(SEASONS.map((s) => drawn(s, 1).join())).size).toBe(1)
  })
  test('bare in winter, and one in three in blossom in spring', () => {
    expect(leafy(drawn('winter', 0))).toBeLessThan(leafy(drawn('summer', 0)) / 2)
    let pink = 0
    for (let i = 0; i < 90; i++) {
      const b = new Brush(60, 60, 30, 50, look('spring'))
      b.X = () => 30; b.Y = () => 50
      tree(b, i, 0, undefined, 0, 3)
      if (pixels(b.buf, (r, g, bl) => r > 200 && bl > g) > 20) pink++
    }
    expect(pink).toBeGreaterThan(18)
    expect(pink).toBeLessThan(42)
  })
  test('snow lies on a fir and on bare branches', () => {
    const white = (r: number, g: number, b: number) => r > 235 && g > 235 && b > 235
    for (const k of [0, 1]) {
      expect(pixels(drawn('winter', k), white)).toBe(0)
      expect(pixels(drawn('winter', k, true), white)).toBeGreaterThan(5)
    }
  })
})

describe('snow and fog', () => {
  test('the roads, their marks and the kerbs stay clear, the rest is white', () => {
    expect(snowed(groundAt(20.575, 8), 20.575, 8)).toMatch(/#4a4d5a|#e6dfb8/)
    for (const [x, y] of [[8, 17.5], [3.3, 29.5], [-12, 0]] as const) expect(parseInt(snowed(groundAt(x, y), x, y).slice(1, 3), 16)).toBeGreaterThan(0xc8)
  })
  test('a car has no snow on it', () => {
    const paint = (snow: boolean) => { const b = new Brush(80, 60, 30, 30, look('winter', snow)); car(b, 0, 0, 'x', '#d8493f', 1); return b.buf }
    expect(paint(true)).toEqual(paint(false))
  })
  test('the city is brighter under the snow and flatter in the fog', () => {
    const area = { w: 240, h: 300, ox: 120, oy: 220 }
    const spread = (l: ReturnType<typeof look>) => {
      const { buf } = drawCity(area, l)
      let n = 0, sum = 0, sq = 0
      for (let i = 0; i < buf.length; i += 4) if (buf[i + 3] === 255) { const v = buf[i + 1]!; n++; sum += v; sq += v * v }
      return { mean: sum / n, dev: Math.sqrt(sq / n - (sum / n) ** 2) }
    }
    const dry = spread(look('winter')), white = spread(look('winter', true)), fog = spread(look('winter', false, 'fog'))
    expect(white.mean).toBeGreaterThan(dry.mean + 5)
    expect(fog.dev).toBeLessThan(dry.dev * 0.8)
  })
  test('the still layers are drawn again for a new season or for snow on the ground', () => {
    const v = viewOf(1500, 1000, 132, 92, 3), key = (season: Season, snow: boolean) => cityKey(v, 'clear', 780, { season, snow })
    expect(new Set([key('summer', false), key('autumn', false), key('winter', false), key('winter', true)]).size).toBe(4)
  })
})
