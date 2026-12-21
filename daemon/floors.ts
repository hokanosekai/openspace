// Floors: floor 0 is the hall (sessions without a repo); every repo with at least one live session, stale ones included, has its own floor above it. Sessions in, floors out; the only side effect is the `born` map it is given.
import type { FloorInfo } from '../shared/wire'

// sleepSince: since when the session is idle or stale (ms epoch), null while it is busy; only floorInfos reads it
export type FloorSession = { repo: string; cwdName: string; arrivedAt: number; stale: boolean; sleepSince?: number | null }
export type Floor = { n: number; repo: string | null }

export const ASLEEP_MS = 5 * 60_000 // a repo floor sleeps once every session on it has been idle or stale this long

export const repoKey = (s: Pick<FloorSession, 'repo' | 'cwdName'>): string => s.repo || s.cwdName

// Repo floors are ordered by their birth (the arrival of the first session of the repo) and numbered 1..N with no gap.
// `born` is the daemon's memory of births: filled when a repo gets its first session, dropped when its last one is gone, so a floor keeps its place while its repo lives.
export function floorsOf(sessions: Iterable<FloorSession>, born: Map<string, number> = new Map()): Floor[] {
  const first = new Map<string, number>()
  for (const s of sessions) {
    const k = repoKey(s)
    if (k === '') continue
    const at = first.get(k)
    if (at === undefined || s.arrivedAt < at) first.set(k, s.arrivedAt)
  }
  for (const repo of [...born.keys()]) if (!first.has(repo)) born.delete(repo)
  for (const [repo, at] of first) if (!born.has(repo)) born.set(repo, at)
  const repos = [...born].sort((a, b) => a[1] - b[1] || (a[0] < b[0] ? -1 : 1))
  return [{ n: 0, repo: null }, ...repos.map(([repo], i) => ({ n: i + 1, repo }))]
}

// A session sits on the floor of its repo; one with no repo and no folder is in the hall.
export function floorFor(floors: readonly Floor[], s: Pick<FloorSession, 'repo' | 'cwdName'>): number {
  const k = repoKey(s)
  return k === '' ? 0 : (floors.find((f) => f.repo === k)?.n ?? 0)
}

// asleep: a repo floor whose sessions have all been idle or stale for ASLEEP_MS. It wakes with the first turn start (sleepSince goes back to null). The hall never sleeps.
export function floorInfos(floors: readonly Floor[], sessions: Iterable<FloorSession>, now: number): FloorInfo[] {
  const count = new Map<number, number>()
  const awake = new Set<number>()
  for (const s of sessions) {
    const n = floorFor(floors, s)
    count.set(n, (count.get(n) ?? 0) + 1)
    if (s.sleepSince == null || now - s.sleepSince < ASLEEP_MS) awake.add(n)
  }
  return floors.map((f) => ({ n: f.n, repo: f.repo, count: count.get(f.n) ?? 0, asleep: f.n !== 0 && !awake.has(f.n) }))
}
