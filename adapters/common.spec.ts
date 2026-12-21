import { describe, expect, test } from 'bun:test'

import { isHome, nonEmpty, rec, repoFromDir, stamp, str } from './common'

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

describe('repoFromDir with a home folder', () => {
  const home = '/home/me'
  test('a .git at home is not the repo of a folder below it', () => {
    expect(repoFromDir('/home/me/ghq/org', (p) => p === '/home/me/.git', home)).toBe('org')
  })
  test('a real repo below home is still found', () => {
    expect(repoFromDir('/home/me/code/app/src', (p) => p === '/home/me/.git' || p === '/home/me/code/app/.git', home)).toBe('app')
  })
  test('dir at home has no repo', () => {
    expect(repoFromDir('/home/me', (p) => p === '/home/me/.git', home)).toBe('')
    expect(repoFromDir('/home/me/', () => false, home)).toBe('')
  })
  test('home without .git changes nothing', () => {
    expect(repoFromDir('/home/me/code/app', () => false, home)).toBe('app')
  })
})

describe('isHome', () => {
  test('compares without trailing slashes', () => {
    expect(isHome('/home/me/', '/home/me')).toBe(true)
    expect(isHome('/home/me/x', '/home/me')).toBe(false)
    expect(isHome('/home/me', '')).toBe(false)
  })
})
