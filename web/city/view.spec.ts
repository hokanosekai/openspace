import { describe, expect, test } from 'bun:test'

import { lightAt } from '../daycycle'
import { SLIDE_MS } from '../floors'
import { skyColours } from '../sky'
import { rgb } from './brush'
import { anchored, cityArea, cityKey, cssTop, horizonArea, lookOf, offsets, Slide, viewOf, windowShare, windowStep } from './view'

const PAGE = viewOf(1500, 1000, 132, 92, 3)

describe('view', () => {
  test('the buffer covers the page on the grid of the room, half pixels included', () => {
    for (const [w, h, scale] of [[1500, 1000, 3], [1365, 767, 2], [5120, 2880, 4], [700, 500, 2]] as const) {
      const left = (w - 412 * scale) / 2, top = (h - 272 * scale) / 2
      const v = viewOf(w, h, left, top, scale)
      expect(Number.isInteger((left - v.left) / scale)).toBe(true)
      expect(Number.isInteger((top - v.top) / scale)).toBe(true)
      expect(v.left).toBeLessThanOrEqual(0)
      expect(v.left).toBeGreaterThan(-scale)
      expect(v.left + v.w * scale).toBeGreaterThanOrEqual(w)
      expect(v.top + v.h * scale).toBeGreaterThanOrEqual(h)
      expect(v.left + v.ox * scale).toBeCloseTo(left + 212 * scale)
      expect(v.top + v.oy * scale).toBeCloseTo(top + 60 * scale)
    }
  })
  test('the canvas of the city is never taller than the page plus 640 px, and starts that high', () => {
    const a = cityArea(PAGE)
    expect(a.h).toBeLessThanOrEqual(PAGE.h + 640)
    expect(cssTop(PAGE, a)).toBe(PAGE.top + (PAGE.oy - 640) * 3)
    expect(horizonArea(PAGE).h).toBeLessThan(a.h)
  })
  test('on the largest page the canvases stay under 60 MB', () => {
    const v = viewOf(5120, 2880, (5120 - 412 * 4) / 2, (2880 - 272 * 4) / 2, 4)
    const page = v.w * v.h * 4, city = cityArea(v), far = horizonArea(v)
    const facade = (v.w + 2) * (v.h - v.oy + 60 + 52 * 30) * 4 // a jump of thirty floors
    expect(3 * page + 2 * city.w * city.h * 4 + far.w * far.h * 4 + facade).toBeLessThan(60e6)
  })
})

describe('a drawing kept while the page is resized', () => {
  test('it stays on the grid of the room, at its new corner and scale, with the same buffer', () => {
    for (const [left, top, scale] of [[132, 92, 3], [382, 217, 3], [20, -4, 2], [600.5, 300, 4]] as const) {
      const v = anchored(PAGE, left, top, scale)
      expect(v.scale).toBe(scale)
      expect([v.w, v.h, v.ox, v.oy]).toEqual([PAGE.w, PAGE.h, PAGE.ox, PAGE.oy])
      expect(v.left + v.ox * scale).toBeCloseTo(left + 212 * scale)
      expect(v.top + v.oy * scale).toBeCloseTo(top + 60 * scale)
    }
  })
  test('on the page it was drawn for, it does not move', () => {
    expect(anchored(PAGE, 132, 92, 3)).toEqual(PAGE)
  })
})

describe('slide', () => {
  test('one floor is 52 px for the city, the room and the facade, and 26 for the horizon', () => {
    expect(offsets(1, 1)).toEqual({ city: 52, room: 0, horizon: 26 })
    expect(offsets(0, 1)).toEqual({ city: 0, room: -52, horizon: 0 }) // going up: the new floor comes from above
    expect(offsets(2, 1)).toEqual({ city: 104, room: 52, horizon: 52 }) // going down: from below
  })
  test('it goes to the new floor over SLIDE_MS and a jump of three floors moves everything by the same distance', () => {
    const s = new Slide()
    s.set(1, 0, false)
    expect(s.pos(0)).toBe(1)
    s.set(4, 1000, true)
    expect(s.pos(1000)).toBe(1)
    expect(s.moving(1000)).toBe(true)
    let last = 1
    for (let t = 0; t <= SLIDE_MS; t += 30) {
      const o = offsets(s.pos(1000 + t), 4)
      expect(o.city - o.room).toBe(4 * 52)
      expect(s.pos(1000 + t)).toBeGreaterThanOrEqual(last)
      last = s.pos(1000 + t)
    }
    expect(s.pos(1000 + SLIDE_MS)).toBe(4)
    expect(s.moving(1000 + SLIDE_MS)).toBe(false)
  })
  test('a change during a slide starts from where the picture is', () => {
    const s = new Slide()
    s.set(0, 0, false)
    s.set(3, 0, true)
    const mid = s.pos(SLIDE_MS / 3)
    s.set(1, SLIDE_MS / 3, true)
    expect(s.pos(SLIDE_MS / 3)).toBe(mid)
    expect(s.pos(SLIDE_MS / 3 + SLIDE_MS)).toBe(1)
  })
  test('a renumber jumps', () => {
    const s = new Slide()
    s.set(2, 0, false)
    s.set(5, 10, false)
    expect(s.pos(10)).toBe(5)
    expect(s.moving(10)).toBe(false)
  })
  test('the facade is drawn further down by the distance the building has to go up', () => {
    const s = new Slide()
    s.set(0, 0, false)
    s.set(3, 0, true)
    expect(s.reach(10)).toBe(156)
    expect(s.reach(SLIDE_MS)).toBe(0)
    s.set(0, 1000, true)
    expect(s.reach(1010)).toBe(0) // going down the facade only comes up from under the page
  })
})

describe('the light of the neighbours', () => {
  test('many windows in the evening, few at 3 am, by steps of half an hour', () => {
    const share = (h: number) => windowShare(windowStep(h * 60))
    expect(share(21)).toBeGreaterThan(share(3) * 5)
    expect(share(3)).toBeGreaterThan(0)
    expect(windowStep(29)).toBe(0)
    expect(windowStep(30)).toBe(1)
    expect(windowShare(1)).toBeCloseTo((windowShare(0) + windowShare(2)) / 2)
  })
  test('what glows is off by day, on at night, partly at dusk and barely at dawn', () => {
    const glow = (m: number) => lookOf(lightAt(m), 'clear', m).glow
    expect(glow(13 * 60)).toBe(0)
    expect(glow(23 * 60)).toBe(1)
    expect(glow(19 * 60)).toBeGreaterThan(0.6)
    expect(glow(7 * 60)).toBeGreaterThan(0)
    expect(glow(7 * 60)).toBeLessThan(0.4)
  })
  test('the haze is the foot of the sky, weather included, and the shutters come down at night only', () => {
    const l = lightAt(19 * 60)
    expect(lookOf(l, 'storm', 1140).haze).toEqual(rgb(skyColours(l, 'storm').bottom))
    expect(lookOf(l, 'storm', 1140).haze).not.toEqual(lookOf(l, 'clear', 1140).haze)
    expect([13, 19, 23].map((h) => lookOf(lightAt(h * 60), 'clear', h * 60).shutters)).toEqual([false, false, true])
  })
  test('the still layers are drawn again for the light step, the weather, the window step and the size, not for a minute', () => {
    const key = cityKey(PAGE, 'clear', 13 * 60)
    expect(cityKey(PAGE, 'clear', 13 * 60 + 1)).toBe(key)
    expect(cityKey(PAGE, 'clear', 13 * 60 + 30)).not.toBe(key) // the window step
    expect(cityKey(PAGE, 'clear', 18 * 60)).not.toBe(cityKey(PAGE, 'clear', 18 * 60 + 8)) // the light step
    expect(cityKey(PAGE, 'rain', 13 * 60)).not.toBe(key)
    expect(cityKey(viewOf(1400, 1000, 82, 92, 3), 'clear', 13 * 60)).not.toBe(key)
  })
})
