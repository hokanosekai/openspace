import { beforeEach, describe, expect, test } from 'bun:test'

import type { SessionView } from '../shared/wire'
import { sv } from './fixtures'
import { alertsState, nextWaiting, Notifier, tabIcon, tabTitle, waitingOrder } from './notify'

const T = 1_800_000_000_000
const S = 1000
const wait = (id: number, since = T, over: Partial<SessionView> = {}) => sv(id, 0, { status: 'waiting_perm', waitingSince: since, turnStartedAt: since, repo: 'app', ...over })
const work = (id: number, over: Partial<SessionView> = {}) => sv(id, 0, { status: 'working', turnStartedAt: T, repo: 'app', ...over })
const idle = (id: number, over: Partial<SessionView> = {}) => sv(id, 0, { idleSince: T, repo: 'app', ...over })

describe('the waiting sessions', () => {
  const all = [wait(1, T + 5), wait(2, T + 1), work(3), wait(4, T + 1), sv(5, 0, { status: 'stale', waitingSince: T })]
  test('the longest wait first, stale ones left out', () => {
    expect(waitingOrder(all).map((s) => s.id)).toEqual([2, 4, 1])
  })
  test('a click goes to the next one, then back to the first', () => {
    expect([null, 2, 4, 1, 3].map((sel) => nextWaiting(all, sel)?.id)).toEqual([2, 4, 1, 2, 2])
  })
  test('one that left between two clicks: back to the first', () => {
    expect(nextWaiting(all.filter((s) => s.id !== 4), 4)?.id).toBe(2)
  })
  test('nobody waits', () => expect(nextWaiting([work(1)], 1)).toBeUndefined())
})

test('title, icon and the state of the chip', () => {
  expect([tabTitle(0), tabTitle(2)]).toEqual(['openspace', '(2!) openspace'])
  expect(tabIcon(false)).toStartWith('data:image/svg+xml,')
  expect(tabIcon(false)).not.toContain('#')
  expect(tabIcon(true)).toContain('circle')
  expect(tabIcon(false)).not.toContain('circle')
  expect([alertsState(null, 'default'), alertsState('on', 'granted'), alertsState('off', 'granted'), alertsState('on', 'default'), alertsState('on', 'denied')]).toEqual(['off', 'on', 'off', 'off', 'blocked'])
})

describe('Notifier', () => {
  let now = T
  let looking = false
  let enabled = true
  let lateCancel = false // a timer that fires although it was cancelled
  let timers: { at: number; f: () => void; off: boolean }[] = []
  let shown: string[] = []
  let closed: number[] = []
  let n: Notifier
  const go = (ms: number) => {
    now += ms
    for (const t of timers.filter((x) => x.at <= now && (!x.off || lateCancel))) t.f()
    timers = timers.filter((x) => x.at > now)
  }
  beforeEach(() => {
    now = T
    looking = false
    enabled = true
    lateCancel = false
    timers = []
    shown = []
    closed = []
    n = new Notifier({
      enabled: () => enabled, looking: () => looking, now: () => now,
      later: (f, ms) => { const t = { at: now + ms, f, off: false }; timers.push(t); return () => { t.off = true } },
      show: (x) => { shown.push(`${x.id} ${x.body}`); return () => { closed.push(x.id) } },
    })
    n.snapshot([idle(1)])
  })

  test('answered at 9 s: nothing', () => {
    n.patch(wait(1))
    go(9 * S)
    n.patch(work(1))
    go(60 * S)
    expect(shown).toEqual([])
  })
  test('still waiting at 10 s: once, and closed by the answer', () => {
    n.patch(wait(1))
    go(9 * S)
    n.patch(wait(1, T, { ctxTokens: 5 }))
    expect(shown).toEqual([])
    go(1 * S)
    expect(shown).toEqual(['1 waits for your permission · app'])
    n.patch(wait(1, T, { ctxTokens: 6 }))
    go(60 * S)
    expect(shown.length).toBe(1)
    expect(closed).toEqual([])
    n.patch(work(1))
    expect(closed).toEqual([1])
  })
  test('a question says so', () => {
    n.patch(wait(1, T, { tool: 'AskUserQuestion' }))
    go(10 * S)
    expect(shown).toEqual(['1 waits for your answer · app'])
  })
  test('a second permission after the answer has its own 10 s', () => {
    n.patch(wait(1))
    go(8 * S)
    n.patch(wait(1, now))
    go(8 * S)
    expect(shown).toEqual([])
    go(2 * S)
    expect(shown.length).toBe(1)
  })
  test('the focus counts when the 10 s end, not when the permission arrives', () => {
    looking = true
    n.patch(wait(1))
    looking = false
    go(10 * S)
    expect(shown.length).toBe(1)
    n.patch(wait(1, now))
    looking = true
    go(10 * S)
    expect(shown.length).toBe(1)
  })
  test('a timer that fires after the answer says nothing', () => {
    lateCancel = true
    n.patch(wait(1))
    n.patch(work(1))
    go(10 * S)
    expect(shown).toEqual([])
  })
  test('a snapshot says nothing, and what it holds is not news later', () => {
    n.snapshot([wait(1), work(2)])
    n.patch(wait(1, T, { ctxTokens: 5 }))
    go(60 * S)
    n.snapshot([wait(1), idle(2)])
    expect(shown).toEqual([])
  })
  test('a reconnect in the middle of a wait keeps its timer, or ends it when it was answered', () => {
    n.patch(wait(1))
    n.patch(wait(2))
    n.snapshot([wait(1), work(2)])
    go(10 * S)
    expect(shown).toEqual(['1 waits for your permission · app'])
    n.snapshot([work(1), work(2)])
    expect(closed).toEqual([1])
  })
  test('a session that leaves takes its timer and its notification along', () => {
    n.patch(wait(1))
    go(10 * S)
    n.patch(wait(2))
    n.gone(1)
    n.gone(2)
    go(10 * S)
    expect(closed).toEqual([1])
    expect(shown.length).toBe(1)
  })
  test('stale while waiting: nothing, and nothing twice when it is back', () => {
    n.patch(wait(1))
    n.patch(wait(1, T, { status: 'stale' }))
    go(10 * S)
    n.patch(wait(1))
    go(10 * S)
    expect(shown).toEqual([])
  })
  test('a turn of a minute, not of 59 s', () => {
    n.patch(work(1))
    go(59 * S)
    n.patch(idle(1))
    expect(shown).toEqual([])
    n.patch(work(1, { turnStartedAt: now }))
    go(4 * 60 * S)
    n.patch(idle(1, { repo: '' }))
    expect(shown).toEqual(['1 turn over after 4m'])
  })
  test('no turn notification: subagents still run, stale, start not known, looking, or alerts off', () => {
    const end = (from: SessionView, to: SessionView) => { n.patch(from); go(5 * 60 * S); n.patch(to) }
    end(work(1), idle(1, { agents: [{ id: 'a', type: 't', desc: '', startedAt: T }] }))
    end(work(1), sv(1, 0, { status: 'stale' }))
    end(work(1, { turnStartedAt: null }), idle(1))
    looking = true
    end(work(1), idle(1))
    looking = false
    enabled = false
    end(work(1), idle(1))
    expect(shown).toEqual([])
  })
  test('a new notification of a session closes its old one', () => {
    n.patch(work(1))
    go(60 * S)
    n.patch(idle(1))
    n.patch(wait(1, now))
    go(10 * S)
    expect(shown.length).toBe(2)
    expect(closed).toEqual([1])
  })
})
