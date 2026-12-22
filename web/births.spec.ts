import { describe, expect, test } from 'bun:test'

import { Births, BUILD_MS } from './births'

describe('Births', () => {
  test('a repo the page did not know is born on a live patch, once, and its floor is built for BUILD_MS', () => {
    const b = new Births()
    b.load(['a'])
    expect(b.see(['a', 'b'], 1000)).toEqual(['b'])
    expect(b.see(['a', 'b'], 1100)).toEqual([])
    expect(b.active(1000 + BUILD_MS - 1)).toEqual([{ repo: 'b', end: 1000 + BUILD_MS }])
    expect(b.active(1000 + BUILD_MS)).toEqual([])
  })
  test('a snapshot builds nothing, and forgets what was under construction', () => {
    const b = new Births()
    b.load([])
    b.see(['x'], 0)
    b.load(['x', 'y'])
    expect(b.active(10)).toEqual([])
    expect(b.see(['x', 'y'], 20)).toEqual([])
  })
  test('a repo that only changes number is already known: the page sees the same repos again', () => {
    const b = new Births()
    b.load(['a', 'b'])
    expect(b.see(['b'], 5)).toEqual([])
  })
  test('a session without a repo name is no floor', () => {
    const b = new Births()
    b.load([])
    expect(b.see([''], 5)).toEqual([])
  })
  test('two repos in one patch are both born, and each ends BUILD_MS after the page saw it', () => {
    const b = new Births()
    b.load([])
    expect(b.see(['a', 'b'], 0)).toEqual(['a', 'b'])
    b.see(['c'], 1500)
    expect(b.active(BUILD_MS - 1).map((x) => x.repo)).toEqual(['a', 'b', 'c'])
    expect(b.active(BUILD_MS + 1).map((x) => x.repo)).toEqual(['c'])
  })
  test('a repo whose floor was dropped and that comes back is born again, one that stays is not', () => {
    const b = new Births()
    b.load(['a', 'b'])
    b.keep(['a'])
    expect(b.see(['a'], 10)).toEqual([])
    expect(b.see(['a', 'b'], 20)).toEqual(['b'])
    expect(b.active(21).map((x) => x.repo)).toEqual(['b'])
  })
  test('a repo under construction is kept known whatever the floors say', () => {
    const b = new Births()
    b.load([])
    b.see(['n'], 0)
    b.keep([])
    expect(b.see(['n'], 100)).toEqual([])
    expect(b.active(BUILD_MS + 50)).toEqual([])
    b.keep([])
    expect(b.see(['n'], BUILD_MS + 100)).toEqual(['n'])
  })
})
