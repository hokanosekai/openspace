import { describe, expect, test } from 'bun:test'

import { FloorWheel, WHEEL_GAP_MS, WHEEL_REST_MS, type WheelLike } from './wheel'

const W = (deltaY: number, over: Partial<WheelLike> = {}): WheelLike => ({ deltaX: 0, deltaY, deltaMode: 0, ctrlKey: false, shiftKey: false, altKey: false, metaKey: false, ...over })

describe('FloorWheel', () => {
  test('one notch of a mouse is one floor, up for the wheel up', () => {
    expect(new FloorWheel().read(W(-120), 0)).toBe(1)
    expect(new FloorWheel().read(W(120), 0)).toBe(-1)
    expect(new FloorWheel().read(W(3, { deltaMode: 1 }), 0)).toBe(-1) // Firefox counts in lines
  })
  test('the small moves of a trackpad add up to one floor', () => {
    const w = new FloorWheel()
    expect([0, 16, 32].map((t) => w.read(W(-20), t))).toEqual([0, 0, 1])
  })
  test('what follows a step at once is not read, a wheel that goes on steps again', () => {
    const w = new FloorWheel()
    expect(w.read(W(-120), 0)).toBe(1)
    expect(w.read(W(-120), WHEEL_REST_MS - 1)).toBe(0)
    expect(w.read(W(-120), WHEEL_REST_MS)).toBe(1)
  })
  test('a pause or a turn back forgets the scroll short of a step', () => {
    const w = new FloorWheel()
    expect(w.read(W(-40), 0)).toBe(0)
    expect(w.read(W(-40), WHEEL_GAP_MS + 1)).toBe(0)
    expect(w.read(W(40), WHEEL_GAP_MS + 2)).toBe(0)
    expect(w.read(W(20), WHEEL_GAP_MS + 3)).toBe(-1)
  })
  test('a zoom, a modifier or a sideways swipe is no step', () => {
    for (const over of [{ ctrlKey: true }, { shiftKey: true }, { altKey: true }, { metaKey: true }, { deltaX: 200 }]) expect(new FloorWheel().read(W(-120, over), 0)).toBe(0)
  })
})
