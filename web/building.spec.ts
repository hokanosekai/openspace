import { beforeAll, describe, expect, test } from 'bun:test'
import { renderBuilding } from './building'
import type { Slab } from './floors'

// A tiny stand-in for the DOM: just enough for renderBuilding.
class El {
  attrs: Record<string, string> = {}
  children: El[] = []
  className = ''
  title: string | undefined
  constructor(readonly tag: string) {}
  setAttribute(k: string, v: string) {
    this.attrs[k] = v
  }
  addEventListener() {}
  append(...c: El[]) {
    this.children.push(...c)
  }
  replaceChildren() {
    this.children = []
  }
}

beforeAll(() => {
  ;(globalThis as unknown as { document: unknown }).document = {
    createElement: (t: string) => new El(t),
    createElementNS: (_: string, t: string) => new El(t),
  }
})

const S = (n: number, repo: string | null, count: number, asleep = false): Slab => ({ n, repo, count, asleep, current: false, alert: false, building: false })

describe('renderBuilding', () => {
  test('a slab in alert carries a pixel "!", a stem over a dot, and no hand', () => {
    const root = new El('div')
    renderBuilding(root as never, [{ ...S(1, 'mono', 2), alert: true }, S(0, null, 1)], () => {})
    const [alert, calm] = root.children.map((b) => b.children[0]!.children.filter((e) => e.tag === 'rect'))
    expect(calm).toEqual([])
    expect(alert!.map((r) => r.attrs.class)).toEqual(['bang', 'bang'])
    const [stem, dot] = alert!.map((r) => ({ x: +r.attrs.x!, y: +r.attrs.y!, w: +r.attrs.width!, h: +r.attrs.height! }))
    expect(stem!.x).toBe(dot!.x)
    expect(stem!.w).toBe(dot!.w)
    expect(stem!.h).toBeGreaterThan(dot!.h) // a stem taller than the dot, and a gap between them
    expect(stem!.y + stem!.h).toBeLessThan(dot!.y)
    expect(stem!.w).toBeGreaterThanOrEqual(3)
  })
  test('a slab under construction carries a crane, a mast, a jib and a hook on a cable, and the others none', () => {
    const root = new El('div')
    renderBuilding(root as never, [{ ...S(2, 'new', 1), building: true }, S(0, null, 1)], () => {})
    const [built, calm] = root.children.map((b) => b.children[0]!.children.filter((e) => e.attrs.class?.startsWith('crane')))
    expect(calm).toEqual([])
    expect(built!.length).toBe(5)
    expect(root.children[0]!.className).toContain('building')
    expect(root.children[1]!.className).not.toContain('building')
  })
  test('a slab carries its label for the hover tip: repo, count, asleep', () => {
    const root = new El('div')
    renderBuilding(root as never, [S(1, 'mono', 2, true), S(0, null, 1)], () => {})
    const tips = root.children.map((b) => b.attrs['data-tip'])
    expect(tips).toEqual(['mono · 2 sessions · asleep', 'hall · 1 session'])
  })
  test('no native title is left to double the tip', () => {
    const root = new El('div')
    renderBuilding(root as never, [S(3, 'solo', 1)], () => {})
    expect(root.children[0]!.title).toBeUndefined()
  })
})
