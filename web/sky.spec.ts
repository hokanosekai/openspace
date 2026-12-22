import { describe, expect, test } from 'bun:test'

import { lightAt } from './daycycle'
import { SLIDE_MS } from './floors'
import { FLOOR_H } from './facade'
import { cityDrop, CityDrop, drawSky, groundLine } from './sky'
import { Painter } from './sprites'

const sky = (h: number, m = 0) => {
  const p = new Painter(320, 180)
  drawSky(p, lightAt(h * 60 + m))
  return p
}
const count = (p: Painter, rgb: [number, number, number]) => {
  let n = 0
  for (let i = 0; i < p.data.length; i += 4) if (p.data[i] === rgb[0] && p.data[i + 1] === rgb[1] && p.data[i + 2] === rgb[2]) n++
  return n
}
const LAMP: [number, number, number] = [0xff, 0xd7, 0x6a]

describe('sky', () => {
  test('every pixel is painted, and the same light draws the same sky', () => {
    const a = sky(13)
    expect(a.data.filter((_, i) => i % 4 === 3).every((v) => v === 255)).toBe(true)
    expect(sky(13).data).toEqual(a.data)
  })
  test('the sky is a gradient: the top and the bottom of the page differ, and day differs from night', () => {
    const d = sky(13), n = sky(3)
    expect([...d.data.slice(0, 3)]).not.toEqual([...d.data.slice(((180 - 1) * 320) * 4, ((180 - 1) * 320) * 4 + 3)])
    expect([...d.data.slice(0, 3)]).not.toEqual([...n.data.slice(0, 3)])
  })
  test('the windows of the city are lit at night and dark by day', () => {
    expect(count(sky(13), LAMP)).toBe(0)
    expect(count(sky(3), LAMP)).toBeGreaterThan(50)
    expect(count(sky(19, 30), LAMP)).toBeGreaterThan(0)
    expect(count(sky(19, 30), LAMP)).toBeLessThan(count(sky(3), LAMP))
  })
  test('the skyline stands on the bottom row and leaves the top of the page to the sky', () => {
    const p = sky(13)
    const bottom = [...p.data.slice(((180 - 1) * 320) * 4, ((180 - 1) * 320) * 4 + 3)]
    const gradientBottom = lightAt(13 * 60).bottom
    expect(bottom).not.toEqual([parseInt(gradientBottom.slice(1, 3), 16), parseInt(gradientBottom.slice(3, 5), 16), parseInt(gradientBottom.slice(5, 7), 16)])
  })
  test('the painter alpha of the caller is restored, and the sky is opaque whatever it was', () => {
    const p = new Painter(320, 180)
    p.alpha = 0.3
    drawSky(p, lightAt(13 * 60))
    expect(p.alpha).toBe(0.3)
    expect(p.data.filter((_, i) => i % 4 === 3).every((v) => v === 255)).toBe(true)
    const q = new Painter(320, 180)
    drawSky(q, lightAt(13 * 60))
    expect(p.data).toEqual(q.data)
  })
})

describe('sky weather', () => {
  const noon = (kind?: 'clear' | 'cloudy' | 'rain' | 'storm') => {
    const p = new Painter(320, 180)
    drawSky(p, lightAt(12 * 60), kind)
    return p
  }
  const sum = (p: Painter) => { let n = 0; for (let i = 0; i < p.data.length; i += 4) n += p.data[i]! + p.data[i + 1]! + p.data[i + 2]!; return n }
  const SUN: [number, number, number] = [0xff, 0xf2, 0xa0]
  test('the default is the clear sky of before', () => expect(noon().data).toEqual(noon('clear').data))
  test('the worse the weather the darker the sky', () => {
    expect(sum(noon('cloudy'))).toBeLessThan(sum(noon('clear')))
    expect(sum(noon('rain'))).toBeLessThan(sum(noon('cloudy')))
    expect(sum(noon('storm'))).toBeLessThan(sum(noon('rain')))
  })
  test('the sun is there when clear and gone in a storm', () => {
    expect(count(noon('clear'), SUN)).toBeGreaterThan(0)
    expect(count(noon('storm'), SUN)).toBe(0)
  })
  test('clouds show at night when it is not clear, and the same light gives the same sky', () => {
    const night = (k: 'clear' | 'storm') => { const p = new Painter(320, 180); drawSky(p, lightAt(2 * 60), k); return p }
    expect(night('storm').data).not.toEqual(night('clear').data)
    const CLOUD: [number, number, number] = [0x4a, 0x51, 0x63] // CLOUD_DARK at its full strength is never reached, so look at the darkest cloud tone family below
    const cloudy = (p: Painter) => { let n = 0; for (let i = 0; i < p.data.length; i += 4) if (Math.abs(p.data[i]! - CLOUD[0]) < 14 && Math.abs(p.data[i + 1]! - CLOUD[1]) < 14 && Math.abs(p.data[i + 2]! - CLOUD[2]) < 14) n++; return n }
    expect(cloudy(night('storm'))).toBeGreaterThan(0)
    expect(cloudy(night('clear'))).toBe(0)
    expect(noon('rain').data).toEqual(noon('rain').data)
  })
})

describe('sky weather at night', () => {
  const at = (m: number, k: 'clear' | 'rain' | 'storm') => { const p = new Painter(320, 180); drawSky(p, lightAt(m), k); return p }
  const STAR = [[0xff, 0xff, 0xff], [0xb9, 0xc4, 0xee]] as const
  const stars = (p: Painter) => STAR.reduce((n, c) => n + count(p, c as unknown as [number, number, number]), 0)
  test('a storm hides the stars', () => {
    expect(stars(at(2 * 60, 'storm'))).toBeLessThan(stars(at(2 * 60, 'clear')) * 0.4)
    expect(stars(at(2 * 60, 'rain'))).toBeLessThan(stars(at(2 * 60, 'clear')))
  })
  test('a storm dims the moon and the caller alpha is kept', () => {
    const moon = (p: Painter) => { let m = 0; for (let i = 0; i < p.data.length; i += 4) { const s = p.data[i]! + p.data[i + 1]! + p.data[i + 2]!; if (s < 765) m = Math.max(m, s) } return m }
    // find a minute where the moon is up
    let t = 0
    for (let m = 0; m < 1440 && !t; m += 30) if (lightAt(m).night > 0.9 && count(at(m, 'clear'), [0xf4, 0xf1, 0xd0]) > 0) t = m
    expect(t).toBeGreaterThan(0)
    expect(count(at(t, 'storm'), [0xf4, 0xf1, 0xd0])).toBe(0)
    const clear = at(t, 'clear'), storm = at(t, 'storm')
    expect(moon(storm)).toBeLessThan(moon(clear))
    const p = new Painter(320, 180)
    p.alpha = 0.5
    drawSky(p, lightAt(t), 'storm')
    expect(p.alpha).toBe(0.5)
  })
})

// A page of 300 room pixels, the room starting 20 pixels under its top: the ground of the hall is on it, the ground of floor 3 is just under it.
const PAGE_H = 300
const TOP = 20
const drop = (floor: number) => cityDrop(TOP + groundLine(floor), PAGE_H)

describe('the city stands on the ground', () => {
  const NONE = { far: 400, near: 400 }
  const city = (d: { far: number; near: number }, lamps = false): number => {
    const p = new Painter(320, 180)
    drawSky(p, lightAt(lamps ? 3 * 60 : 13 * 60), 'clear', d)
    const q = new Painter(320, 180)
    drawSky(q, lightAt(lamps ? 3 * 60 : 13 * 60), 'clear', NONE)
    let n = 0
    for (let i = 0; i < p.data.length; i += 4) if (p.data[i] !== q.data[i] || p.data[i + 1] !== q.data[i + 1] || p.data[i + 2] !== q.data[i + 2]) n++
    return n
  }
  test('no drop is the sky of before', () => {
    const a = new Painter(320, 180)
    drawSky(a, lightAt(13 * 60))
    const b = new Painter(320, 180)
    drawSky(b, lightAt(13 * 60), 'clear', { far: 0, near: 0 })
    expect(b.data).toEqual(a.data)
  })
  test('while the ground is on the page the base of both layers is the ground line', () => {
    for (const f of [0, 1, 2]) {
      const ground = TOP + groundLine(f)
      expect(ground).toBeLessThan(PAGE_H)
      expect(drop(f)).toEqual({ far: ground - PAGE_H, near: ground - PAGE_H })
    }
  })
  test('one floor up lowers the ground line by one floor', () => {
    expect(groundLine(1) - groundLine(0)).toBe(FLOOR_H)
  })
  test('once the ground is under the page the city sinks, the near layer more than the far one', () => {
    const g = (over: number) => cityDrop(PAGE_H + over, PAGE_H)
    expect(g(0)).toEqual({ far: 0, near: 0 })
    for (const o of [10, FLOOR_H, 3 * FLOOR_H]) expect(g(o).near).toBeGreaterThan(g(o).far)
    expect(g(2 * FLOOR_H).far).toBeGreaterThan(g(FLOOR_H).far)
    expect(g(FLOOR_H).far).toBeGreaterThan(0)
  })
  test('it stops sinking after DROP_FLOORS floors under the page', () => {
    expect(cityDrop(PAGE_H + 20 * FLOOR_H, PAGE_H)).toEqual(cityDrop(PAGE_H + 6 * FLOOR_H, PAGE_H))
  })
  test('the move is continuous from floor to floor, on the page, across its bottom and under it', () => {
    let last = drop(0)
    for (let f = 1; f < 14; f++) {
      const d = drop(f)
      expect(d.far).toBeGreaterThanOrEqual(last.far)
      expect(d.near).toBeGreaterThanOrEqual(last.near)
      expect(d.far - last.far).toBeLessThanOrEqual(FLOOR_H)
      expect(d.near - last.near).toBeLessThanOrEqual(FLOOR_H)
      last = d
    }
    for (let o = -60; o < 400; o++) {
      const a = cityDrop(PAGE_H + o, PAGE_H), b = cityDrop(PAGE_H + o + 1, PAGE_H)
      expect(Math.abs(b.far - a.far)).toBeLessThanOrEqual(1)
      expect(Math.abs(b.near - a.near)).toBeLessThanOrEqual(1)
    }
  })
  test('the city shows more on the hall than higher up, down to a strip of horizon', () => {
    expect(city(drop(0))).toBeGreaterThan(city(drop(3)))
    expect(city(drop(3))).toBeGreaterThan(city(drop(6)))
    expect(city(drop(12))).toBeGreaterThan(0)
    expect(city(drop(12))).toBeLessThan(city(drop(0)) / 3)
  })
  test('the buildings go down to the bottom of the page: nothing but them under the base line', () => {
    const p = new Painter(320, 180)
    drawSky(p, lightAt(13 * 60), 'clear', { far: -100, near: -100 })
    const px = (x: number, y: number) => [p.data[(y * 320 + x) * 4], p.data[(y * 320 + x) * 4 + 1], p.data[(y * 320 + x) * 4 + 2]].join()
    for (let x = 0; x < 320; x += 7) expect(px(x, 179)).not.toBe(px(x, 2)) // the sky at the top is not the city
    const row = new Set<string>()
    for (let x = 0; x < 320; x++) row.add(px(x, 179))
    expect(row.size).toBeLessThanOrEqual(2) // far layer, near layer
  })
  test('the lit windows go down with the city', () => {
    expect(city(drop(0), true)).toBeGreaterThan(city(drop(6), true))
  })
  test('the far layer and the near layer move on their own', () => {
    const far = city({ far: 0, near: 400 })
    const near = city({ far: 400, near: 0 })
    expect(far).toBeGreaterThan(0)
    expect(near).toBeGreaterThan(0)
    expect(city({ far: 0, near: 0 })).toBeGreaterThan(far)
  })
})

describe('CityDrop', () => {
  const hall = { far: -120, near: -120 }
  const high = { far: 30, near: 40 }
  test('it starts at no drop', () => {
    expect(new CityDrop().at(0)).toEqual({ far: 0, near: 0 })
  })
  test('a slide moves the city from the old drop to the new one over SLIDE_MS', () => {
    const c = new CityDrop()
    c.set(hall, 0, false)
    c.set(high, 1000, true)
    expect(c.at(1000)).toEqual(hall)
    expect(c.moving(1000)).toBe(true)
    const mid = c.at(1000 + SLIDE_MS / 2)
    expect(mid.near).toBeGreaterThan(hall.near)
    expect(mid.near).toBeLessThan(high.near)
    expect(c.at(1000 + SLIDE_MS)).toEqual(high)
    expect(c.moving(1000 + SLIDE_MS)).toBe(false)
    expect(c.at(1000 + 10 * SLIDE_MS)).toEqual(high)
  })
  test('the drop only grows on the way up and only shrinks on the way down', () => {
    const c = new CityDrop()
    c.set(hall, 0, false)
    c.set(high, 0, true)
    let last = -Infinity
    for (let t = 0; t <= SLIDE_MS; t += 30) {
      const n = c.at(t).near
      expect(n).toBeGreaterThanOrEqual(last)
      last = n
    }
    c.set(hall, SLIDE_MS, true)
    last = Infinity
    for (let t = SLIDE_MS; t <= 2 * SLIDE_MS; t += 30) {
      const n = c.at(t).near
      expect(n).toBeLessThanOrEqual(last)
      last = n
    }
    expect(c.at(2 * SLIDE_MS)).toEqual(hall)
  })
  test('a change of floor without a slide jumps at once', () => {
    const c = new CityDrop()
    c.set(high, 1000, false)
    expect(c.at(1000)).toEqual(high)
    expect(c.moving(1000)).toBe(false)
  })
  test('a new floor in the middle of a slide starts from where the city is', () => {
    const c = new CityDrop()
    c.set(hall, 0, false)
    c.set(high, 0, true)
    const mid = c.at(SLIDE_MS / 2)
    c.set(hall, SLIDE_MS / 2, true)
    expect(c.at(SLIDE_MS / 2)).toEqual(mid)
    expect(c.at(SLIDE_MS / 2 + SLIDE_MS)).toEqual(hall)
  })
})
