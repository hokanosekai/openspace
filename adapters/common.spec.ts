import { describe, expect, test } from 'bun:test'

import { nonEmpty, rec, repoFromDir, stamp, str } from './common'

describe('rec and str', () => {
  test('rec accepts plain objects only', () => {
    expect(rec({ a: 1 })).toEqual({ a: 1 })
    for (const v of [null, undefined, 'x', 3, [], [1]]) expect(rec(v)).toBeNull()
  })
  test('str accepts non-empty strings only', () => {
    expect(str('a')).toBe('a')
    for (const v of ['', null, undefined, 3, {}, ['a']]) expect(str(v)).toBeUndefined()
  })
})

describe('nonEmpty', () => {
  test('true for a filled string, array or object, and for true', () => {
    expect(nonEmpty('boom')).toBe(true)
    expect(nonEmpty(['x'])).toBe(true)
    expect(nonEmpty({ message: 'x' })).toBe(true)
    expect(nonEmpty(true)).toBe(true)
  })
  test('false for everything that says no error', () => {
    for (const v of ['', [], {}, null, undefined, false, 0]) expect(nonEmpty(v)).toBe(false)
  })
})

describe('stamp', () => {
  test('adds agent, host pid, session id and the two zero counters to every body', () => {
    expect(stamp('codex', 'c1', 900, [{ kind: 'turn', phase: 'start' }, { kind: 'bye', reason: 'end' }])).toEqual([
      { kind: 'turn', phase: 'start', agent: 'codex', pid: 900, sid: 'c1', epoch: 0, seq: 0 },
      { kind: 'bye', reason: 'end', agent: 'codex', pid: 900, sid: 'c1', epoch: 0, seq: 0 },
    ])
  })
})

describe('repoFromDir', () => {
  test('the base name of the nearest ancestor that holds a .git', () => {
    expect(repoFromDir('/w/app/src/lib', (p) => p === '/w/app/.git')).toBe('app')
    expect(repoFromDir('/w/app', (p) => p === '/w/app/.git')).toBe('app')
  })
  test('the folder itself when no ancestor holds one', () => {
    expect(repoFromDir('/w/app/src', () => false)).toBe('src')
    expect(repoFromDir('/w/app/', () => false)).toBe('app')
    expect(repoFromDir('/', () => false)).toBe('')
  })
  test('a probe that throws counts as a miss', () => {
    expect(repoFromDir('/w/app', () => { throw new Error('denied') })).toBe('app')
  })
})
