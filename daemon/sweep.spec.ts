import { describe, expect, test } from 'bun:test'

import type { WireEvent } from '../shared/wire'
import { emptyState, PAIR_MS, reduce, statusOf, type State } from './reduce'
import { GONE_MS, isAlive, QUIET_GONE_MS, QUIET_STALE_MS, STALE_MS, sweep } from './sweep'

const start = (pid: number, at: number) => {
  const st = emptyState()
  reduce(st, { pid, sid: 's', epoch: 1, seq: 0, kind: 'session', cwdName: 'a' } as WireEvent, at)
  return st
}

describe('sweep', () => {
  test('a dead pid leaves at once', () => {
    const st = start(42, 0)
    const fx = sweep(st, 5000, 0, () => false)
    expect(st.sessions.size).toBe(0)
    expect(fx.removed).toEqual([42])
  })
  test('a live pid silent for 60 s turns stale, then leaves 10 min later', () => {
    const st = start(42, 0)
    let t = STALE_MS + 1
    sweep(st, t, t - 5000, () => true)
    expect(statusOf(st.sessions.get(42)!)).toBe('stale')
    t += GONE_MS + 1
    sweep(st, t, t - 5000, () => true)
    expect(st.sessions.size).toBe(0)
  })
  test('a late sweep (laptop asleep) only refreshes lastSeen', () => {
    const st = start(42, 0)
    const fx = sweep(st, 3_600_000, 0, () => false)
    expect(st.sessions.size).toBe(1)
    expect(st.sessions.get(42)!.lastSeen).toBe(3_600_000)
    expect(fx.removed).toEqual([])
  })
  test('isAlive is true for this process, false for an unused pid', () => {
    expect(isAlive(process.pid)).toBe(true)
    expect(isAlive(2 ** 22 + 12345)).toBe(false)
  })
})

describe('late sweep and stale', () => {
  test('a late sweep revives a stale session, then a normal sweep keeps it', () => {
    const st = start(42, 0)
    sweep(st, STALE_MS + 1, STALE_MS - 4000, () => true)
    expect(statusOf(st.sessions.get(42)!)).toBe('stale')
    const t = 3_600_000
    const fx = sweep(st, t, 0, () => true)
    expect(fx.changed.has(42)).toBe(true)
    sweep(st, t + 6000, t, () => true)
    expect(st.sessions.size).toBe(1)
    expect(statusOf(st.sessions.get(42)!)).toBe('idle')
  })
})

describe('sweep of unpaired sends', () => {
  const send = (st: any, pid: number, to: string, at: number) => reduce(st, { pid, sid: 's', epoch: 1, seq: 100 + at, kind: 'tool', phase: 'start', id: 'm' + at, tool: 'SendMessage', to } as WireEvent, at)
  test('no receive within 5 s: the sweep sends the flight to the lift', () => {
    const st = start(1, 0)
    send(st, 1, 'some-session-17', 1000)
    expect(sweep(st, 1000 + PAIR_MS - 1, 1000, () => true).flights).toEqual([])
    const fx = sweep(st, 1000 + PAIR_MS + 1, 1000 + PAIR_MS - 1, () => true)
    expect(fx.flights).toEqual([{ from: 1, to: null, at: 1000 + PAIR_MS + 1 }])
    expect(st.outbound).toEqual([])
  })
  test('no receive, but the name matches a display name: the flight goes to that session', () => {
    const st = start(1, 0)
    reduce(st, { pid: 2, sid: 's', epoch: 1, seq: 0, kind: 'session', cwdName: 'tensai' } as WireEvent, 0)
    send(st, 1, 'Tensai', 1000)
    const fx = sweep(st, 7000, 3000, () => true)
    expect(fx.flights).toEqual([{ from: 1, to: 2, at: 7000 }])
  })
  test('a late sweep drops stale sends without firing them', () => {
    const st = start(1, 0)
    send(st, 1, 'x', 1000)
    const fx = sweep(st, 100_000, 1000, () => true)
    expect(fx.flights).toEqual([])
    expect(st.outbound).toEqual([])
  })
})

describe('agents without a heartbeat', () => {
  const hosted = (st: State, agent: 'codex' | 'antigravity', sid: string, hostPid: number, at: number) =>
    reduce(st, { agent, pid: hostPid, sid, epoch: 0, seq: 0, kind: 'session', cwdName: 'r' } as WireEvent, at)
  const sessionOf = (st: State, sid: string) => [...st.sessions.values()].find((s) => s.sid === sid)!

  test('silence past the Claude Code window means nothing; 15 min makes it stale; 30 min later it leaves', () => {
    const st = emptyState()
    hosted(st, 'codex', 'c1', 900, 0)
    sweep(st, STALE_MS + 1, STALE_MS - 4000, () => true)
    expect(statusOf(sessionOf(st, 'c1'))).toBe('idle')
    let t = QUIET_STALE_MS + 1
    sweep(st, t, t - 5000, () => true)
    expect(statusOf(sessionOf(st, 'c1'))).toBe('stale')
    t += GONE_MS + 1
    sweep(st, t, t - 5000, () => true)
    expect(st.sessions.size).toBe(1)
    t += QUIET_GONE_MS
    sweep(st, t, t - 5000, () => true)
    expect(st.sessions.size).toBe(0)
  })
  test('the same quiet rule holds for Antigravity', () => {
    const st = emptyState()
    hosted(st, 'antigravity', 'g1', 901, 0)
    const t = QUIET_STALE_MS + 1
    sweep(st, t, t - 5000, () => true)
    expect(statusOf(sessionOf(st, 'g1'))).toBe('stale')
  })
  test('a dead host pid removes every session of that host, and only those', () => {
    const st = emptyState()
    hosted(st, 'codex', 'c1', 900, 0)
    hosted(st, 'codex', 'c2', 900, 0)
    hosted(st, 'antigravity', 'g1', 901, 0)
    reduce(st, { pid: 42, sid: 's', epoch: 1, seq: 0, kind: 'session', cwdName: 'a' } as WireEvent, 0)
    const fx = sweep(st, 5000, 0, (pid) => pid !== 900)
    expect(fx.removed.length).toBe(2)
    expect([...st.sessions.values()].map((s) => s.agent).sort()).toEqual(['antigravity', 'claude-code'])
    expect(st.byKey.size).toBe(1)
  })
  test('a live host keeps its sessions', () => {
    const st = emptyState()
    hosted(st, 'codex', 'c1', 900, 0)
    hosted(st, 'codex', 'c2', 900, 0)
    const fx = sweep(st, 5000, 0, () => true)
    expect(fx.removed).toEqual([])
    expect(st.sessions.size).toBe(2)
  })
  test('Claude Code keeps its 60 s and 10 min windows', () => {
    const st = start(42, 0)
    sweep(st, STALE_MS + 1, STALE_MS - 4000, () => true)
    expect(statusOf(st.sessions.get(42)!)).toBe('stale')
  })
})

test('an agent with a heartbeat has the short windows, Claude Code or not', () => {
  const st = emptyState()
  reduce(st, { agent: 'opencode', pid: 902, sid: 'o1', epoch: 0, seq: 0, kind: 'session', cwdName: 'r' } as WireEvent, 0)
  let t = STALE_MS + 1
  sweep(st, t, t - 5000, () => true)
  expect(statusOf([...st.sessions.values()][0]!)).toBe('stale')
  t += GONE_MS + 1
  sweep(st, t, t - 5000, () => true)
  expect(st.sessions.size).toBe(0)
})
