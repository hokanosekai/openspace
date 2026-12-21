import { describe, expect, test } from 'bun:test'

import { floorInfos, floorFor, floorsOf, repoKey, type FloorSession } from './floors'

const s = (repo: string, arrivedAt: number, stale = false): FloorSession => ({ repo, cwdName: repo, arrivedAt, stale })

describe('floorsOf', () => {
  test('the hall alone while there is no session, and it is always there', () => {
    expect(floorsOf([])).toEqual([{ n: 0, repo: null }])
  })
  test('a repo gets a floor with its first live session', () => {
    expect(floorsOf([s('a', 1)])).toEqual([{ n: 0, repo: null }, { n: 1, repo: 'a' }])
    expect(floorsOf([s('a', 1), s('a', 2), s('b', 3)])).toEqual([{ n: 0, repo: null }, { n: 1, repo: 'a' }, { n: 2, repo: 'b' }])
  })
  test('floors are ordered by the arrival of the first session of the repo and numbered with no gap', () => {
    const fl = floorsOf([s('a', 1), s('b', 2), s('b', 5), s('a', 9)])
    expect(fl.map((f) => f.repo)).toEqual([null, 'a', 'b'])
    expect(fl.map((f) => f.n)).toEqual([0, 1, 2])
  })
  test('when a floor goes the ones above move down', () => {
    const all = [s('a', 1), s('b', 2), s('c', 5)]
    expect(floorsOf(all.filter((x) => x.repo !== 'a')).map((f) => f.repo)).toEqual([null, 'b', 'c'])
    expect(floorsOf(all.filter((x) => x.repo !== 'b')).map((f) => f.repo)).toEqual([null, 'a', 'c'])
  })
  test('a stale session keeps its floor: it counts like a live one', () => {
    expect(floorsOf([s('a', 1, true)])).toEqual([{ n: 0, repo: null }, { n: 1, repo: 'a' }])
    const fl = floorsOf([s('a', 1), s('a', 2, true)])
    expect(floorFor(fl, s('a', 2, true))).toBe(1)
  })
  test('the floor goes with the last session of the repo, stale or not', () => {
    const born = new Map<string, number>()
    floorsOf([s('a', 1), s('a', 2, true)], born)
    expect(floorsOf([s('a', 2, true)], born).map((f) => f.repo)).toEqual([null, 'a'])
    expect(floorsOf([], born)).toEqual([{ n: 0, repo: null }])
    expect(born.size).toBe(0)
  })
  test('a floor keeps its place while its repo lives, even when its oldest session leaves', () => {
    const born = new Map<string, number>()
    floorsOf([s('a', 1), s('b', 2), s('a', 3)], born)
    expect(floorsOf([s('b', 2), s('a', 3)], born).map((f) => f.repo)).toEqual([null, 'a', 'b'])
  })
  test('the repo key is the repo, else the folder name; a session with neither is in the hall', () => {
    expect(repoKey({ repo: 'mono', cwdName: 'app' })).toBe('mono')
    expect(repoKey({ repo: '', cwdName: 'app' })).toBe('app')
    const fl = floorsOf([{ repo: '', cwdName: 'x', arrivedAt: 1, stale: false }, { repo: '', cwdName: '', arrivedAt: 2, stale: false }])
    expect(fl.map((f) => f.repo)).toEqual([null, 'x'])
    expect(floorFor(fl, { repo: '', cwdName: '' })).toBe(0)
  })
  test('floorInfos counts every session on its floor, stale ones too, the hall included', () => {
    const all = [s('a', 1), s('a', 2), s('a', 3, true), s('b', 4), { repo: '', cwdName: '', arrivedAt: 5, stale: false }]
    expect(floorInfos(floorsOf(all), all)).toEqual([{ n: 0, repo: null, count: 1, asleep: false }, { n: 1, repo: 'a', count: 3, asleep: false }, { n: 2, repo: 'b', count: 1, asleep: false }])
  })
})

describe('asleep floors', () => {
  const z = (repo: string, stale: boolean): FloorSession => ({ repo, cwdName: repo, arrivedAt: 1, stale })
  const asleep = (all: FloorSession[]) => floorInfos(floorsOf(all), all).map((f) => f.asleep)
  test('a repo floor sleeps when every session on it is stale', () => {
    expect(asleep([z('a', true)])).toEqual([false, true])
    expect(asleep([z('a', true), z('a', true)])).toEqual([false, true])
  })
  test('one live session, idle or busy, keeps the floor lit', () => {
    expect(asleep([z('a', true), z('a', false)])).toEqual([false, false])
    expect(asleep([z('a', false)])).toEqual([false, false])
  })
  test('floors sleep one by one, and the hall never sleeps', () => {
    expect(asleep([z('a', true), z('b', false)])).toEqual([false, true, false])
    const hall: FloorSession = { repo: '', cwdName: '', arrivedAt: 1, stale: true }
    expect(floorInfos(floorsOf([hall]), [hall])).toEqual([{ n: 0, repo: null, count: 1, asleep: false }])
  })
  test('a floor with no session is not asleep', () => {
    expect(floorInfos(floorsOf([]), [])).toEqual([{ n: 0, repo: null, count: 0, asleep: false }])
  })
})
