import { describe, expect, test } from 'bun:test'

import { fnv1a } from './hash'
import { FIRST, LAST, Pseudos, pseudoOf } from './pseudo'

describe('fnv1a', () => {
  test('matches the reference vectors', () => {
    expect(fnv1a('')).toBe(2166136261)
    expect(fnv1a('a')).toBe(3826002220)
  })
})

describe('pseudoOf', () => {
  test('two lists of 80 distinct names, none shared', () => {
    for (const l of [FIRST, LAST]) {
      expect(new Set(l).size).toBe(80)
      expect(l.length).toBe(80)
      for (const n of l) expect(n).toMatch(/^[A-Z][a-z]+$/)
    }
    expect(FIRST.filter((w) => LAST.includes(w))).toEqual([])
  })
  test('same id, same name, a first name then a surname', () => {
    const a = pseudoOf('3f2c9d1e-0000-4000-8000-000000000001')
    expect(pseudoOf('3f2c9d1e-0000-4000-8000-000000000001')).toBe(a)
    const [first, last, ...rest] = a.split(' ')
    expect(rest).toEqual([])
    expect(FIRST).toContain(first as string)
    expect(LAST).toContain(last as string)
  })
  test('the next names of an id never repeat, and keep the first name while they can', () => {
    const all = Array.from({ length: 256 }, (_, n) => pseudoOf('x', n))
    expect(new Set(all).size).toBe(256)
    expect(new Set(all.slice(0, 80).map((n) => n.split(' ')[0])).size).toBe(1)
  })
  test('ids spread over the lists', () => {
    const seen = new Set(Array.from({ length: 400 }, (_, i) => pseudoOf(`sid-${i}`)))
    expect(seen.size).toBeGreaterThan(350)
  })
})

describe('Pseudos', () => {
  const s = (id: number, sid: string, arrivedAt: number) => ({ id, sid, arrivedAt })
  test('a session keeps its pseudo across calls', () => {
    const book = new Pseudos()
    const first = book.assign([s(1, 'x1', 10)]).get(1)
    expect(book.assign([s(1, 'x1', 10)]).get(1)).toBe(first as string)
    expect(first).toBe(pseudoOf('x1'))
  })
  test('two live sessions with the same pseudo: the older keeps it, the other takes another surname', () => {
    const book = new Pseudos()
    const names = book.assign([s(2, 'same', 20), s(1, 'same', 10)])
    expect(names.get(1)).toBe(pseudoOf('same'))
    expect(names.get(2)).toBe(pseudoOf('same', 1))
  })
  test('the second name stays when the older one leaves, and a third session takes a third name', () => {
    const book = new Pseudos()
    book.assign([s(1, 'same', 10), s(2, 'same', 20)])
    expect(book.assign([s(2, 'same', 20)]).get(2)).toBe(pseudoOf('same', 1))
    expect(book.assign([s(2, 'same', 20), s(3, 'same', 30)]).get(3)).toBe(pseudoOf('same'))
    expect(book.assign([s(2, 'same', 20), s(3, 'same', 30), s(4, 'same', 40)]).get(4)).toBe(pseudoOf('same', 2))
  })
  test('a name is free again once its holder is gone', () => {
    const book = new Pseudos()
    book.assign([s(1, 'same', 10)])
    book.assign([])
    expect(book.assign([s(5, 'same', 50)]).get(5)).toBe(pseudoOf('same'))
  })
  test('an empty session id falls back to the id, and a new id renames', () => {
    const book = new Pseudos()
    expect(book.assign([s(7, '', 1)]).get(7)).toBe(pseudoOf('7'))
    expect(book.assign([s(7, 'real-id', 1)]).get(7)).toBe(pseudoOf('real-id'))
  })
})
