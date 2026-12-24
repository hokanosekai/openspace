import { describe, expect, test } from 'bun:test'

import { HALL_SEATS, PID_MAX, TASK_MAX, islandOf, parseEvent, type Body, type WireEvent } from '../shared/wire'
import { MAX_SESSIONS, emptyState, floorSession, noEffects, patches, reduce, relayout, resolveTo, seatFor, statusOf, view, type Session, type State } from './reduce'

let seq = 0
const ev = (body: Body, over: Partial<WireEvent> = {}): WireEvent => ({ pid: 42, sid: 's1', epoch: 1, seq: seq++, ...body, ...over } as WireEvent)
const feed = (state: State, ...es: WireEvent[]) => { const fx = noEffects(); for (const e of es) reduce(state, e, 1000, fx); return fx }
const one = (state: State, pid = 42) => state.sessions.get(pid)!

test('waitingSince: from the first pending permission until none is left', () => {
  const st = emptyState()
  const at = (now: number, body: Body) => { reduce(st, ev(body), now); return view(one(st)).waitingSince }
  const hb = (pendingPerms: string[]): Body => ({ kind: 'hb', agents: [], turnActive: true, pendingPerms, ctxTokens: 0, ctxWindow: 0, cost: 0, cwdName: 'a', model: '' })
  expect(at(1000, { kind: 'session', cwdName: 'a' })).toBe(null)
  expect(at(2000, { kind: 'perm', phase: 'ask', id: 'p', tool: 'Bash' })).toBe(2000)
  expect(at(3000, { kind: 'perm', phase: 'ask', id: 'q', tool: 'Bash' })).toBe(2000)
  expect(at(4000, { kind: 'perm', phase: 'settled', id: 'p', denied: false })).toBe(2000)
  expect(at(5000, { kind: 'perm', phase: 'settled', id: 'q', denied: false })).toBe(null)
  expect(at(6000, hb(['r']))).toBe(6000)
  expect(at(7000, hb(['r', 's']))).toBe(6000)
  expect(at(8000, hb([]))).toBe(null)
  expect(at(9000, hb(['t']))).toBe(9000)
  expect(at(9500, { kind: 'bye', reason: 'clear' })).toBe(null)
})

test('a question or a plan to approve waits for the user, even while another tool runs', () => {
  for (const tool of ['AskUserQuestion', 'ExitPlanMode']) {
    const st = emptyState()
    feed(st, ev({ kind: 'session', cwdName: 'a' }), ev({ kind: 'turn', phase: 'start' }), ev({ kind: 'tool', phase: 'start', id: 'm', tool: 'mcp__x__install' }))
    expect(view(one(st))).toMatchObject({ status: 'working', waitingSince: null })
    feed(st, ev({ kind: 'tool', phase: 'start', id: 'q', tool }), ev({ kind: 'tool', phase: 'start', id: 'n', tool: 'Bash' }))
    expect(view(one(st))).toMatchObject({ status: 'waiting_perm', waitingSince: 1000, tool })
    feed(st, ev({ kind: 'tool', phase: 'end', id: 'q', tool }))
    expect(view(one(st))).toMatchObject({ status: 'working', waitingSince: null, tool: 'Bash' })
  }
})

describe('identity and order', () => {
  test('a session event creates a named session on seat 0', () => {
    const st = emptyState()
    feed(st, ev({ kind: 'session', cwdName: 'infra', model: 'opus' }))
    expect(one(st).displayName).toBe('infra')
    expect(one(st).seat).toBe(0)
    expect(statusOf(one(st))).toBe('idle')
  })
  test('the label wins over the folder, and a second session with the same name gets #2', () => {
    const st = emptyState()
    feed(st, ev({ kind: 'session', cwdName: 'repo', label: 'lead' }), ev({ kind: 'session', cwdName: 'lead' }, { pid: 43 }))
    expect(one(st).displayName).toBe('lead')
    expect(one(st, 43).displayName).toBe('lead #2')
  })
  test('the display name stays when the other session leaves', () => {
    const st = emptyState()
    feed(st, ev({ kind: 'session', cwdName: 'x' }), ev({ kind: 'session', cwdName: 'x' }, { pid: 43 }), ev({ kind: 'bye', reason: 'exit' }))
    expect(one(st, 43).displayName).toBe('x #2')
  })
  test('an unknown session is created as "pid N" and named by its first heartbeat', () => {
    const st = emptyState()
    feed(st, ev({ kind: 'turn', phase: 'start' }))
    expect(one(st).displayName).toBe('pid 42')
    feed(st, ev({ kind: 'hb', agents: [], turnActive: true, pendingPerms: [], ctxTokens: 0, ctxWindow: 0, cost: 0, cwdName: 'infra', model: 'opus' }))
    expect(one(st).displayName).toBe('infra')
  })
  test('a replayed seq is ignored, a new epoch starts over', () => {
    const st = emptyState()
    feed(st, ev({ kind: 'session', cwdName: 'a' }, { seq: 5 }), ev({ kind: 'turn', phase: 'start' }, { seq: 5 }))
    expect(one(st).turnActive).toBe(false)
    feed(st, ev({ kind: 'turn', phase: 'start' }, { seq: 0, epoch: 2 }))
    expect(one(st).turnActive).toBe(true)
  })
  test('a bye from an unknown session creates nothing', () => {
    const st = emptyState()
    feed(st, ev({ kind: 'bye', reason: 'exit' }))
    expect(st.sessions.size).toBe(0)
  })
})

describe('activity', () => {
  test('turn start then end; the end clears the tool, adds the cost', () => {
    const st = emptyState()
    feed(st, ev({ kind: 'turn', phase: 'start' }), ev({ kind: 'perm', phase: 'ask', id: 'p1', tool: 'Bash' }), ev({ kind: 'tool', phase: 'start', id: 't1', tool: 'Bash' }))
    expect(statusOf(one(st))).toBe('waiting_perm')
    expect(one(st).tool).toBe('Bash')
    feed(st, ev({ kind: 'perm', phase: 'settled', id: 'p1', denied: false }), ev({ kind: 'turn', phase: 'end', reason: 'answer', costAdded: 0.25 }))
    expect(statusOf(one(st))).toBe('idle')
    expect(one(st).tool).toBeUndefined()
    expect(one(st).cost).toBe(0.25)
  })
  test('a turn end with the absolute cost does not double count a heartbeat that landed mid-turn', () => {
    const st = emptyState()
    feed(st, ev({ kind: 'turn', phase: 'start' }), ev({ kind: 'hb', agents: [], turnActive: true, pendingPerms: [], ctxTokens: 0, ctxWindow: 0, cost: 1, cwdName: 'a', model: '' }))
    feed(st, ev({ kind: 'turn', phase: 'end', reason: 'answer', costAdded: 0.5, cost: 1.5 }))
    expect(one(st).cost).toBe(1.5)
  })
  test('a settled permission goes back to working', () => {
    const st = emptyState()
    feed(st, ev({ kind: 'turn', phase: 'start' }), ev({ kind: 'perm', phase: 'ask', id: 'p1', tool: 'Bash' }), ev({ kind: 'perm', phase: 'settled', id: 'p1', denied: false }))
    expect(statusOf(one(st))).toBe('working')
  })
  test('subagents start, use tools and end', () => {
    const st = emptyState()
    feed(st, ev({ kind: 'agent', phase: 'start', agentId: 'a1', type: 'Explore', desc: 'find walls' }), ev({ kind: 'tool', phase: 'start', id: 't1', tool: 'Grep', agentId: 'a1' }))
    expect(one(st).agents.get('a1')!.tool).toBe('Grep')
    expect(one(st).tool).toBeUndefined()
    feed(st, ev({ kind: 'tool', phase: 'end', id: 't1', tool: 'Grep', agentId: 'a1' }))
    expect(one(st).agents.get('a1')!.tool).toBeUndefined()
    feed(st, ev({ kind: 'agent', phase: 'end', agentId: 'a1', reason: 'answer' }))
    expect(one(st).agents.size).toBe(0)
    expect(one(st).recent[0].text).toBe('subagent Explore done')
  })
  test('a heartbeat replaces agents, permissions, turn and figures', () => {
    const st = emptyState()
    feed(st, ev({ kind: 'agent', phase: 'start', agentId: 'old', type: 'builder', desc: '' }))
    feed(st, ev({ kind: 'hb', agents: [{ agentId: 'a2', type: 'Explore', desc: 'x', tool: 'Read' }], turnActive: true, pendingPerms: ['p9'], ctxTokens: 120, ctxWindow: 200, cost: 3, cwdName: 'infra', model: 'opus' }))
    expect([...one(st).agents.keys()]).toEqual(['a2'])
    expect(statusOf(one(st))).toBe('waiting_perm')
    expect(one(st).cost).toBe(3)
    expect(one(st).ctxTokens).toBe(120)
  })
  test('recent keeps the last 20 events, newest first', () => {
    const st = emptyState()
    for (let i = 0; i < 25; i++) feed(st, ev({ kind: 'tool', phase: 'start', id: `t${i}`, tool: `T${i}` }))
    expect(one(st).recent.length).toBe(20)
    expect(one(st).recent[0].text).toBe('T24')
  })
})

describe('leaving, seats and messages', () => {
  test('bye clear keeps the session and its seat, empties agents', () => {
    const st = emptyState()
    feed(st, ev({ kind: 'session', cwdName: 'a' }), ev({ kind: 'agent', phase: 'start', agentId: 'a1', type: 'x', desc: '' }), ev({ kind: 'bye', reason: 'clear' }))
    expect(one(st).seat).toBe(0)
    expect(one(st).agents.size).toBe(0)
  })
  test('bye exit removes the session and reports it', () => {
    const st = emptyState()
    feed(st, ev({ kind: 'session', cwdName: 'a' }))
    const fx = feed(st, ev({ kind: 'bye', reason: 'exit' }))
    expect(st.sessions.size).toBe(0)
    expect(patches(st, fx)).toEqual([{ kind: 'removed', id: 42 }])
  })
  test('the 13th session of a floor waits in the corridor and takes the first seat freed', () => {
    const st = emptyState()
    for (let p = 1; p <= 13; p++) feed(st, ev({ kind: 'session', cwdName: 'mono', repo: 'mono' }, { pid: p }))
    expect(one(st, 13).seat).toBeNull()
    const fx = feed(st, ev({ kind: 'bye', reason: 'exit' }, { pid: 5 }))
    expect(one(st, 13).seat).toBe(4)
    expect(fx.changed.has(13)).toBe(true)
  })
  test('SendMessage records an outbound, no flight yet; resolveTo still matches names', () => {
    const st = emptyState()
    feed(st, ev({ kind: 'session', cwdName: 'infra' }, { pid: 1 }), ev({ kind: 'session', cwdName: 'tensai' }, { pid: 2 }))
    const fx = feed(st, ev({ kind: 'tool', phase: 'start', id: 'm1', tool: 'SendMessage', to: 'Tensai' }, { pid: 1 }))
    expect(fx.flights).toEqual([])
    expect(st.outbound).toEqual([{ from: 1, to: 'Tensai', at: 1000 }])
    expect(resolveTo(st, 1, 'Tensai')).toBe(2)
    expect(resolveTo(st, 1, 'nobody')).toBeNull()
  })
  test('a receive within 5 s pairs with the send: one flight S to R', () => {
    const st = emptyState()
    feed(st, ev({ kind: 'session', cwdName: 'a' }, { pid: 1 }), ev({ kind: 'session', cwdName: 'b' }, { pid: 2 }))
    feed(st, ev({ kind: 'tool', phase: 'start', id: 'm1', tool: 'SendMessage', to: 'session-name-17' }, { pid: 1 }))
    const fx = feed(st, ev({ kind: 'msg', phase: 'in' }, { pid: 2 }))
    expect(fx.flights).toEqual([{ from: 1, to: 2, at: 1000 }])
    expect(st.outbound).toEqual([])
  })
  test('a receive with no outbound makes no flight, nor does one from the sender itself', () => {
    const st = emptyState()
    expect(feed(st, ev({ kind: 'msg', phase: 'in' }, { pid: 2 })).flights).toEqual([])
    feed(st, ev({ kind: 'tool', phase: 'start', id: 'm1', tool: 'SendMessage', to: 'x' }, { pid: 1 }))
    expect(feed(st, ev({ kind: 'msg', phase: 'in' }, { pid: 1 })).flights).toEqual([])
    expect(st.outbound.length).toBe(1)
  })
  test('a receive pairs the most recent send from another pid', () => {
    const st = emptyState()
    feed(st, ev({ kind: 'tool', phase: 'start', id: 'm1', tool: 'SendMessage', to: 'x' }, { pid: 1 }), ev({ kind: 'tool', phase: 'start', id: 'm2', tool: 'SendMessage', to: 'y' }, { pid: 3 }))
    const fx = feed(st, ev({ kind: 'msg', phase: 'in' }, { pid: 2 }))
    expect(fx.flights).toEqual([{ from: 3, to: 2, at: 1000 }])
    expect(st.outbound.map((o) => o.from)).toEqual([1])
  })
  test('a removed session drops its outbound entries', () => {
    const st = emptyState()
    feed(st, ev({ kind: 'tool', phase: 'start', id: 'm1', tool: 'SendMessage', to: 'x' }, { pid: 1 }), ev({ kind: 'bye', reason: 'exit' }, { pid: 1 }))
    expect(st.outbound).toEqual([])
  })
})

describe('hardening', () => {
  test('a packet from an older epoch is ignored', () => {
    const st = emptyState()
    feed(st, ev({ kind: 'session', cwdName: 'a' }, { epoch: 2, seq: 0 }))
    feed(st, ev({ kind: 'turn', phase: 'start' }, { epoch: 1, seq: 9 }))
    expect(one(st).turnActive).toBe(false)
    expect(one(st).epoch).toBe(2)
  })
  test('parallel main tools are tracked by id', () => {
    const st = emptyState()
    feed(st, ev({ kind: 'tool', phase: 'start', id: 'b1', tool: 'Bash' }), ev({ kind: 'tool', phase: 'start', id: 'b2', tool: 'Bash' }))
    feed(st, ev({ kind: 'tool', phase: 'end', id: 'b1', tool: 'Bash' }))
    expect(one(st).tool).toBe('Bash')
    feed(st, ev({ kind: 'tool', phase: 'end', id: 'b2', tool: 'Bash' }))
    expect(one(st).tool).toBeUndefined()
  })
  test('the shown tool is the most recently started one still running', () => {
    const st = emptyState()
    feed(st, ev({ kind: 'tool', phase: 'start', id: 'r', tool: 'Read' }), ev({ kind: 'tool', phase: 'start', id: 'g', tool: 'Grep' }))
    expect(one(st).tool).toBe('Grep')
    feed(st, ev({ kind: 'tool', phase: 'end', id: 'g', tool: 'Grep' }))
    expect(one(st).tool).toBe('Read')
  })
  test('a heartbeat with no active turn clears the main tools', () => {
    const st = emptyState()
    feed(st, ev({ kind: 'tool', phase: 'start', id: 'b1', tool: 'Bash' }))
    feed(st, ev({ kind: 'hb', agents: [], turnActive: false, pendingPerms: [], ctxTokens: 0, ctxWindow: 0, cost: 0, cwdName: 'a', model: '' }))
    expect(one(st).tool).toBeUndefined()
  })
  test('bye clear puts the context at 0, and the next heartbeat still wins', () => {
    const st = emptyState()
    feed(st, ev({ kind: 'session', cwdName: 'a' }), ev({ kind: 'step', ctxTokens: 300_000, ctxWindow: 1_000_000 }), ev({ kind: 'bye', reason: 'clear' }))
    const s = one(st)
    expect([s.ctxTokens, s.ctxWindow]).toEqual([0, 1_000_000])
    feed(st, ev({ kind: 'step', ctxTokens: 21_000 }))
    expect(s.ctxTokens).toBe(21_000)
  })
  test('bye clear empties the tools', () => {
    const st = emptyState()
    feed(st, ev({ kind: 'tool', phase: 'start', id: 'b1', tool: 'Bash' }), ev({ kind: 'bye', reason: 'clear' }))
    expect(one(st).tool).toBeUndefined()
    feed(st, ev({ kind: 'tool', phase: 'end', id: 'b1', tool: 'Bash' }))
    expect(one(st).tool).toBeUndefined()
  })
  test('agents are capped at 50, extra ones dropped', () => {
    const st = emptyState()
    for (let i = 0; i < 55; i++) feed(st, ev({ kind: 'agent', phase: 'start', agentId: `a${i}`, type: 'x', desc: '' }))
    expect(one(st).agents.size).toBe(50)
    expect(one(st).agents.has('a54')).toBe(false)
  })
  test('pending permissions are capped at 50', () => {
    const st = emptyState()
    for (let i = 0; i < 55; i++) feed(st, ev({ kind: 'perm', phase: 'ask', id: `p${i}`, tool: 'Bash' }))
    expect(one(st).pendingPerms.size).toBe(50)
  })
  test('a heartbeat is capped too', () => {
    const st = emptyState()
    const agents = Array.from({ length: 60 }, (_, i) => ({ agentId: `a${i}`, type: 'x', desc: '' }))
    const pendingPerms = Array.from({ length: 60 }, (_, i) => `p${i}`)
    feed(st, ev({ kind: 'hb', agents, turnActive: true, pendingPerms, ctxTokens: 0, ctxWindow: 0, cost: 0, cwdName: 'a', model: '' }))
    expect(one(st).agents.size).toBe(50)
    expect(one(st).pendingPerms.size).toBe(50)
  })
})

describe('pending asks', () => {
  test('a turn end does not settle asks, only a settled event does', () => {
    const st = emptyState()
    feed(st, ev({ kind: 'turn', phase: 'start' }), ev({ kind: 'perm', phase: 'ask', id: 'p1', tool: 'Bash' }), ev({ kind: 'turn', phase: 'end' }))
    expect(statusOf(one(st))).toBe('waiting_perm')
    feed(st, ev({ kind: 'perm', phase: 'settled', id: 'p1', denied: false }))
    expect(statusOf(one(st))).toBe('idle')
  })
})

describe('seats', () => {
  // a session of floor `floor` sitting on `seat`, built apart (own maps) and put in the state by hand
  const put = (st: State, pid: number, floor: number, seat: number | null): void => {
    const other = emptyState()
    feed(other, ev({ kind: 'session', cwdName: `p${pid}`, repo: `p${pid}` }, { pid }))
    st.sessions.set(pid, { ...one(other, pid), floor, seat })
  }
  test('a new session takes the lowest free seat of its floor', () => {
    const st = emptyState()
    expect(seatFor(st, 0)).toBe(0)
    for (const [pid, seat] of [[1, 0], [2, 1], [3, 3]] as const) put(st, pid, 0, seat)
    expect(seatFor(st, 0)).toBe(2)
    expect(seatFor(st, 1)).toBe(0)
  })
  test('the islands fill in order 0, 1, 2', () => {
    const st = emptyState()
    const order: (number | null)[] = []
    for (let pid = 1; pid <= 13; pid++) {
      const seat = seatFor(st, 1)
      order.push(seat)
      put(st, pid, 1, seat)
    }
    expect(order).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, null])
    expect(order.map((x) => (x === null ? null : islandOf(x)))).toEqual([0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, null])
  })
  test('a leaving session frees its seat and nobody moves to fill the gap', () => {
    const st = emptyState()
    for (let p = 1; p <= 6; p++) feed(st, ev({ kind: 'session', cwdName: 'mono', repo: 'mono' }, { pid: p }))
    const before = [1, 2, 3, 4, 5, 6].map((p) => one(st, p).seat)
    feed(st, ev({ kind: 'bye', reason: 'exit' }, { pid: 2 }))
    expect([1, 3, 4, 5, 6].map((p) => one(st, p).seat)).toEqual(before.filter((_, i) => i !== 1))
    feed(st, ev({ kind: 'session', cwdName: 'mono', repo: 'mono' }, { pid: 7 }))
    expect(one(st, 7).seat).toBe(before[1] as number)
  })
  test('a full floor gives no seat', () => {
    const st = emptyState()
    for (let pid = 1; pid <= 12; pid++) put(st, pid, 1, pid - 1)
    expect(seatFor(st, 1)).toBeNull()
  })
  test('the hall has 8 seats, a repo floor keeps 12', () => {
    const st = emptyState()
    for (let pid = 1; pid <= 8; pid++) put(st, pid, 0, pid - 1)
    expect(seatFor(st, 0)).toBeNull()
    expect(seatFor(st, 1)).toBe(0)
    expect(HALL_SEATS).toBe(8)
  })
  test('a session keeps its seat while idle and stale', () => {
    const st = emptyState()
    feed(st, ev({ kind: 'session', cwdName: 'a', repo: 'a' }), ev({ kind: 'turn', phase: 'start' }), ev({ kind: 'turn', phase: 'end' }))
    expect(one(st).seat).toBe(0)
    one(st).stale = true
    relayout(st, noEffects())
    expect(one(st).seat).toBe(0)
  })
  test('the repo falls back to the folder name', () => {
    const st = emptyState()
    feed(st, ev({ kind: 'session', cwdName: 'infra' }))
    expect(one(st).repo).toBe('infra')
    expect(view(one(st)).repo).toBe('infra')
  })
  test('a session first seen through a turn event has no seat until a heartbeat names its repo', () => {
    const st = emptyState()
    feed(st, ev({ kind: 'turn', phase: 'start' }))
    expect(one(st).seat).toBeNull()
    feed(st, ev({ kind: 'hb', agents: [], turnActive: true, pendingPerms: [], ctxTokens: 0, ctxWindow: 0, cost: 0, cwdName: 'infra', model: '', repo: 'mono' }))
    expect(one(st).seat).toBe(0)
    expect(one(st).repo).toBe('mono')
  })
  test('an unplaced session does not take a freed seat before it is placed', () => {
    const st = emptyState()
    for (let p = 1; p <= 12; p++) feed(st, ev({ kind: 'session', cwdName: 'mono', repo: 'mono' }, { pid: p }))
    feed(st, ev({ kind: 'turn', phase: 'start' }, { pid: 99 }))
    feed(st, ev({ kind: 'bye', reason: 'exit' }, { pid: 1 }))
    expect(one(st, 99).seat).toBeNull()
    feed(st, ev({ kind: 'hb', agents: [], turnActive: true, pendingPerms: [], ctxTokens: 0, ctxWindow: 0, cost: 0, cwdName: 'z', model: '', repo: 'mono' }, { pid: 99 }))
    expect(one(st, 99).seat).toBe(0)
  })
  test('the view carries sid and repo', () => {
    const st = emptyState()
    feed(st, ev({ kind: 'session', cwdName: 'app', repo: 'mono' }))
    expect(view(one(st))).toMatchObject({ sid: 's1', repo: 'mono' })
  })
})

describe('idleSince', () => {
  test('arrival, then the end of the last turn, null while busy', () => {
    const st = emptyState()
    reduce(st, ev({ kind: 'session', cwdName: 'a' }), 1000)
    expect(view(one(st)).idleSince).toBe(1000)
    reduce(st, ev({ kind: 'turn', phase: 'start' }), 2000)
    expect(view(one(st)).idleSince).toBeNull()
    reduce(st, ev({ kind: 'turn', phase: 'end' }), 5000)
    expect(view(one(st)).idleSince).toBe(5000)
  })
  test('a pending ask keeps the session busy until it settles', () => {
    const st = emptyState()
    reduce(st, ev({ kind: 'session', cwdName: 'a' }), 1000)
    reduce(st, ev({ kind: 'turn', phase: 'start' }), 2000)
    reduce(st, ev({ kind: 'perm', phase: 'ask', id: 'p1', tool: 'Bash' }), 2500)
    reduce(st, ev({ kind: 'turn', phase: 'end' }), 3000)
    expect(view(one(st)).idleSince).toBeNull()
    reduce(st, ev({ kind: 'perm', phase: 'settled', id: 'p1', denied: true }), 4000)
    expect(view(one(st)).idleSince).toBe(4000)
  })
  test('a heartbeat that ends the turn, and /clear, also start the idle time', () => {
    const st = emptyState()
    reduce(st, ev({ kind: 'session', cwdName: 'a' }), 1000)
    reduce(st, ev({ kind: 'turn', phase: 'start' }), 2000)
    reduce(st, ev({ kind: 'hb', agents: [], turnActive: false, pendingPerms: [], ctxTokens: 0, ctxWindow: 0, cost: 0, cwdName: 'a', model: '' }), 6000)
    expect(view(one(st)).idleSince).toBe(6000)
    reduce(st, ev({ kind: 'turn', phase: 'start' }), 7000)
    reduce(st, ev({ kind: 'bye', reason: 'clear' }), 8000)
    expect(view(one(st)).idleSince).toBe(8000)
  })
  test('a stale session shows no idle time', () => {
    const st = emptyState()
    reduce(st, ev({ kind: 'session', cwdName: 'a' }), 1000)
    one(st).stale = true
    expect(view(one(st)).idleSince).toBeNull()
  })
})

describe('agent task', () => {
  test('a task body sets the text on that agent only, an unknown agent is ignored', () => {
    const st = emptyState()
    feed(st, ev({ kind: 'agent', phase: 'start', agentId: 'a1', type: 'Explore', desc: 'find walls' }), ev({ kind: 'agent', phase: 'task', agentId: 'a1', text: 'reading 3 files' }), ev({ kind: 'agent', phase: 'task', agentId: 'ghost', text: 'x' }))
    expect(view(one(st)).agents).toEqual([{ id: 'a1', type: 'Explore', desc: 'find walls', task: 'reading 3 files', startedAt: 1000 }])
  })
  test('a heartbeat takes the task it carries and keeps the one it omits', () => {
    const st = emptyState()
    const hb = (agents: object[]) => ev({ kind: 'hb', agents, turnActive: true, pendingPerms: [], ctxTokens: 0, ctxWindow: 0, cost: 0, cwdName: 'a', model: '' } as any)
    feed(st, ev({ kind: 'agent', phase: 'start', agentId: 'a1', type: 'Explore', desc: 'd' }), ev({ kind: 'agent', phase: 'task', agentId: 'a1', text: 'first' }))
    feed(st, hb([{ agentId: 'a1', type: 'Explore', desc: 'd' }]))
    expect(one(st).agents.get('a1')!.task).toBe('first')
    feed(st, hb([{ agentId: 'a1', type: 'Explore', desc: 'd', task: 'second' }]))
    expect(one(st).agents.get('a1')!.task).toBe('second')
  })
  test('a task change adds nothing to the recent events', () => {
    const st = emptyState()
    feed(st, ev({ kind: 'agent', phase: 'start', agentId: 'a1', type: 'x', desc: '' }))
    const before = one(st).recent.length
    feed(st, ev({ kind: 'agent', phase: 'task', agentId: 'a1', text: 'busy' }))
    expect(one(st).recent.length).toBe(before)
  })
})

describe('stale recovery and caps', () => {
  test('an idle session back from a stale window starts its idle time again', () => {
    const st = emptyState()
    reduce(st, ev({ kind: 'session', cwdName: 'a' }), 1000)
    one(st).stale = true
    reduce(st, ev({ kind: 'hb', agents: [], turnActive: false, pendingPerms: [], ctxTokens: 0, ctxWindow: 0, cost: 0, cwdName: 'a', model: '' }), 900000)
    expect(view(one(st)).idleSince).toBe(900000)
  })
  test('a busy session back from stale keeps no idle time', () => {
    const st = emptyState()
    reduce(st, ev({ kind: 'session', cwdName: 'a' }), 1000)
    one(st).stale = true
    reduce(st, ev({ kind: 'turn', phase: 'start' }), 5000)
    expect(view(one(st)).idleSince).toBeNull()
  })
  test('the hb repo and the hb agent task are cut', () => {
    const st = emptyState()
    const body: any = { kind: 'hb', agents: [{ agentId: 'a1', type: 'x', desc: '', task: 'y'.repeat(200) }], turnActive: true, pendingPerms: [], ctxTokens: 0, ctxWindow: 0, cost: 0, cwdName: 'a', model: '', repo: 'r'.repeat(90) }
    const parsed: any = parseEvent({ pid: 42, sid: 's1', epoch: 1, seq: 0, ...body })
    reduce(st, parsed, 1000)
    expect(Array.from(one(st).repo).length).toBe(60)
    expect(Array.from(one(st).agents.get('a1')!.task!).length).toBe(TASK_MAX)
  })
})

describe('placement and bounds', () => {
  test('a session whose repo changes moves to the floor of its new repo and takes a seat there', () => {
    const st = emptyState()
    for (const r of ['a', 'b', 'c']) feed(st, ev({ kind: 'session', cwdName: r, repo: r }, { pid: r.charCodeAt(0) - 96 }))
    expect([1, 2, 3].map((p) => one(st, p).floor)).toEqual([1, 2, 3])
    feed(st, ev({ kind: 'hb', agents: [], turnActive: false, pendingPerms: [], ctxTokens: 0, ctxWindow: 0, cost: 0, cwdName: 'c', model: '', repo: 'a' }, { pid: 3 }))
    expect(one(st, 3).repo).toBe('a')
    expect(one(st, 3).floor).toBe(1)
    expect(one(st, 3).seat).toBe(1)
    expect(one(st, 1).seat).toBe(0)
  })
  test('sessions are capped, a new pid past the cap is ignored', () => {
    const st = emptyState()
    for (let p = 1; p <= MAX_SESSIONS + 5; p++) feed(st, ev({ kind: 'session', cwdName: 'a' }, { pid: p }))
    expect(st.sessions.size).toBe(MAX_SESSIONS)
    expect(st.sessions.has(MAX_SESSIONS + 1)).toBe(false)
  })
})

describe('sessions started from the home folder', () => {
  const home: Body = { kind: 'session', cwdName: '', repo: '' }
  const hb: Body = { kind: 'hb', agents: [], turnActive: false, pendingPerms: [], ctxTokens: 0, ctxWindow: 0, cost: 0, cwdName: '', model: '' }
  test('a session body with no folder and no label takes a hall seat', () => {
    const st = emptyState()
    const fx = feed(st, ev(home))
    expect(one(st)).toMatchObject({ placed: true, floor: 0, seat: 0 })
    expect(patches(st, fx)).toMatchObject([{ kind: 'session', session: { floor: 0, seat: 0 } }])
  })
  test('a heartbeat alone places it too, as after a daemon restart', () => {
    const st = emptyState()
    feed(st, ev(hb))
    expect(one(st)).toMatchObject({ floor: 0, seat: 0 })
  })
  test('an event that carries no identity does not place a session', () => {
    const st = emptyState()
    feed(st, ev({ kind: 'tool', phase: 'start', id: 't1', tool: 'Bash' }))
    expect(one(st)).toMatchObject({ placed: false, seat: null })
  })
  test('two home sessions get seats 0 and 1', () => {
    const st = emptyState()
    feed(st, ev(home), ev(home, { pid: 43 }))
    expect([one(st).seat, one(st, 43).seat]).toEqual([0, 1])
  })
  test('one that gets a repo afterwards moves to its floor and frees the hall seat', () => {
    const st = emptyState()
    feed(st, ev(home), ev(hb))
    feed(st, ev({ kind: 'session', cwdName: 'app', repo: 'app' }))
    expect(one(st)).toMatchObject({ floor: 1, seat: 0, displayName: 'app' })
    feed(st, ev(home, { pid: 43 }))
    expect(one(st, 43)).toMatchObject({ floor: 0, seat: 0 })
  })
  test('the session past a full hall waits without a seat, then takes the first freed one', () => {
    const st = emptyState()
    for (let p = 1; p <= HALL_SEATS + 1; p++) feed(st, ev(home, { pid: p }))
    expect(one(st, HALL_SEATS + 1).seat).toBeNull()
    feed(st, ev({ kind: 'bye', reason: 'exit' }, { pid: 3 }))
    expect(one(st, HALL_SEATS + 1).seat).toBe(2)
  })
  test('a Codex session started from the home folder gets a hall seat', () => {
    const st = emptyState()
    feed(st, ev(home, { agent: 'codex', pid: 900, sid: 'c1' }))
    expect([...st.sessions.values()][0]).toMatchObject({ floor: 0, seat: 0 })
  })
})

describe('tool failures', () => {
  const failing = (st: State, over: Partial<WireEvent> = {}, now = 5000) => {
    reduce(st, ev({ kind: 'tool', phase: 'start', id: 'x', tool: 'Bash' }, over), now - 100)
    reduce(st, ev({ kind: 'tool', phase: 'end', id: 'x', tool: 'Bash', ok: false }, over), now)
  }
  test('a failed main-thread call is stamped on the view, and a good one leaves it alone', () => {
    const st = emptyState()
    feed(st, ev({ kind: 'session', cwdName: 'a' }), ev({ kind: 'turn', phase: 'start' }))
    expect(view(one(st)).lastToolFailedAt).toBeNull()
    reduce(st, ev({ kind: 'tool', phase: 'start', id: 'g', tool: 'Read' }), 2000)
    reduce(st, ev({ kind: 'tool', phase: 'end', id: 'g', tool: 'Read' }), 2100)
    expect(view(one(st)).lastToolFailedAt).toBeNull()
    failing(st)
    expect(view(one(st)).lastToolFailedAt).toBe(5000)
  })
  test('a failure shows in the patch of the session, never any text', () => {
    const st = emptyState()
    feed(st, ev({ kind: 'session', cwdName: 'a' }), ev({ kind: 'turn', phase: 'start' }))
    const fx = noEffects()
    reduce(st, ev({ kind: 'tool', phase: 'start', id: 'x', tool: 'Bash' }), 4000, fx)
    reduce(st, ev({ kind: 'tool', phase: 'end', id: 'x', tool: 'Bash', ok: false }), 5000, fx)
    const [p] = patches(st, fx)
    expect(p).toMatchObject({ kind: 'session', session: { lastToolFailedAt: 5000 } })
  })
  test('a subagent failure does not count: the smoke is for the session desk', () => {
    const st = emptyState()
    feed(st, ev({ kind: 'session', cwdName: 'a' }), ev({ kind: 'turn', phase: 'start' }), ev({ kind: 'agent', phase: 'start', agentId: 'g', type: 'Explore', desc: '' }))
    failing(st, { agentId: 'g' } as Partial<WireEvent>)
    expect(view(one(st)).lastToolFailedAt).toBeNull()
  })
  test('the stamp goes with the turn, and with /clear', () => {
    const st = emptyState()
    feed(st, ev({ kind: 'session', cwdName: 'a' }), ev({ kind: 'turn', phase: 'start' }))
    failing(st)
    reduce(st, ev({ kind: 'turn', phase: 'end', reason: 'answer' }), 6000)
    expect(view(one(st)).lastToolFailedAt).toBeNull()
    reduce(st, ev({ kind: 'turn', phase: 'start' }), 7000)
    failing(st, {}, 8000)
    reduce(st, ev({ kind: 'bye', reason: 'clear' }), 9000)
    expect(view(one(st)).lastToolFailedAt).toBeNull()
  })
  test('a new turn that starts without an end clears a stale stamp', () => {
    const st = emptyState()
    feed(st, ev({ kind: 'session', cwdName: 'a' }), ev({ kind: 'turn', phase: 'start' }))
    failing(st)
    expect(view(one(st)).lastToolFailedAt).toBe(5000)
    reduce(st, ev({ kind: 'turn', phase: 'start' }), 6000)
    expect(view(one(st)).lastToolFailedAt).toBeNull()
  })
})

describe('floors', () => {
  const join = (st: State, pid: number, repo: string, now: number) => reduce(st, ev({ kind: 'session', cwdName: repo, repo }, { pid }), now)
  test('two Antigravity conversations without a workspace both stay in the hall, named from the label', () => {
    const st = emptyState()
    const scratch = (sid: string) => ev({ kind: 'session', cwdName: '', label: 'antigravity' }, { agent: 'antigravity', pid: 901, sid })
    feed(st, scratch('g1'), scratch('g2'))
    const all = [...st.sessions.values()]
    expect(all.map((s) => s.repo)).toEqual(['', ''])
    expect(all.map((s) => view(s).floor)).toEqual([0, 0])
    expect(all.map((s) => s.displayName)).toEqual(['antigravity', 'antigravity #2'])
    expect(all.map((s) => s.placed)).toEqual([true, true])
    expect(all.map((s) => s.seat)).toEqual([0, 1])
  })
  test('a repo gets its floor with its first session, seated at seat 0', () => {
    const st = emptyState()
    join(st, 1, 'mono', 1000)
    expect(view(one(st, 1)).floor).toBe(1)
    expect(one(st, 1).seat).toBe(0)
  })
  test('a second session of the repo joins the floor and moves nobody', () => {
    const st = emptyState()
    join(st, 1, 'mono', 1000)
    join(st, 2, 'mono', 2000)
    expect([one(st, 1), one(st, 2)].map((x) => view(x).floor)).toEqual([1, 1])
    expect([one(st, 1).seat, one(st, 2).seat]).toEqual([0, 1])
  })
  test('another repo is another floor, with its own seats', () => {
    const st = emptyState()
    join(st, 1, 'mono', 1000)
    join(st, 2, 'mono', 2000)
    join(st, 3, 'solo', 3000)
    expect(view(one(st, 3)).floor).toBe(2)
    expect(one(st, 3).seat).toBe(0)
  })
  test('the floor goes with the last session of the repo', () => {
    const st = emptyState()
    join(st, 1, 'mono', 1000)
    join(st, 2, 'mono', 2000)
    reduce(st, ev({ kind: 'bye', reason: 'exit' }, { pid: 2 }), 3000)
    expect(view(one(st, 1)).floor).toBe(1)
    expect(one(st, 1).seat).toBe(0)
    expect(st.floorBorn.has('mono')).toBe(true)
    reduce(st, ev({ kind: 'bye', reason: 'exit' }, { pid: 1 }), 4000)
    expect(st.floorBorn.has('mono')).toBe(false)
  })
  test('a stale session keeps its floor and its seat', () => {
    const st = emptyState()
    join(st, 1, 'mono', 1000)
    join(st, 2, 'mono', 2000)
    one(st, 2).stale = true
    relayout(st, noEffects())
    expect([one(st, 1), one(st, 2)].map((x) => view(x).floor)).toEqual([1, 1])
    expect([one(st, 1).seat, one(st, 2).seat]).toEqual([0, 1])
  })
  test('a full floor leaves the session standing, as a full room does', () => {
    const st = emptyState()
    for (let p = 1; p <= 13; p++) join(st, p, 'mono', 1000 + p)
    expect(st.sessions.size).toBe(13)
    expect([...st.sessions.values()].every((x) => x.floor === 1)).toBe(true)
    expect([...st.sessions.values()].filter((x) => x.seat === null).length).toBe(1)
  })
  test('a floor change shows in the patch of every moved session', () => {
    const st = emptyState()
    join(st, 1, 'a', 1000)
    join(st, 2, 'b', 2000)
    expect([1, 2].map((p) => one(st, p).floor)).toEqual([1, 2])
    const fx = noEffects()
    reduce(st, ev({ kind: 'hb', agents: [], turnActive: false, pendingPerms: [], ctxTokens: 0, ctxWindow: 0, cost: 0, cwdName: 'a', model: '', repo: 'b' }, { pid: 1 }), 3000, fx)
    const out = patches(st, fx).flatMap((p) => (p.kind === 'session' ? [p.session.id + ':' + p.session.floor] : []))
    expect(out.sort()).toEqual(['1:1', '2:1'])
  })
})

describe('floor numbers stay while their repo lives', () => {
  const join = (st: State, pid: number, repo: string, now: number) => reduce(st, ev({ kind: 'session', cwdName: repo, repo }, { pid }), now)
  const floorOfPid = (st: State, pid: number) => one(st, pid).floor
  test('a floor that only changes number keeps every seat of its sessions', () => {
    const st = emptyState()
    join(st, 1, 'a', 1000)
    for (let p = 2; p <= 7; p++) join(st, p, 'b', 2000 + p)
    for (const p of [3, 4, 5, 6]) reduce(st, ev({ kind: 'bye', reason: 'exit' }, { pid: p }), 3000)
    expect([2, 7].map((p) => one(st, p).seat)).toEqual([0, 5])
    reduce(st, ev({ kind: 'bye', reason: 'exit' }, { pid: 1 }), 4000)
    expect([2, 7].map((p) => one(st, p).floor)).toEqual([1, 1])
    expect([2, 7].map((p) => one(st, p).seat)).toEqual([0, 5])
  })
  test('an older session leaving does not swap two floors', () => {
    const st = emptyState()
    join(st, 1, 'a', 1000)
    join(st, 2, 'a', 2000)
    join(st, 3, 'b', 3000)
    join(st, 4, 'b', 4000)
    join(st, 5, 'a', 5000)
    expect([2, 4].map((p) => floorOfPid(st, p))).toEqual([1, 2])
    reduce(st, ev({ kind: 'bye', reason: 'exit' }, { pid: 1 }), 6000)
    expect([2, 3, 4, 5].map((p) => floorOfPid(st, p))).toEqual([1, 2, 2, 1])
  })
  test('a repo that is gone and comes back gets a fresh birth, above the others', () => {
    const st = emptyState()
    join(st, 1, 'a', 1000)
    join(st, 2, 'b', 3000)
    reduce(st, ev({ kind: 'bye', reason: 'exit' }, { pid: 1 }), 5000)
    expect(floorOfPid(st, 2)).toBe(1)
    join(st, 5, 'a', 6000)
    expect([2, 5].map((p) => floorOfPid(st, p))).toEqual([1, 2])
  })
  test('a stale session does not move its floor: a repo of stale sessions keeps its place in birth order', () => {
    const st = emptyState()
    join(st, 1, 'a', 1000)
    join(st, 2, 'a', 2000)
    join(st, 3, 'b', 3000)
    join(st, 4, 'b', 4000)
    expect([1, 2, 3, 4].map((p) => floorOfPid(st, p))).toEqual([1, 1, 2, 2])
    one(st, 1).stale = true
    one(st, 2).stale = true
    relayout(st, noEffects())
    expect([1, 2, 3, 4].map((p) => floorOfPid(st, p))).toEqual([1, 1, 2, 2])
    join(st, 2, 'a', 5000)
    expect(one(st, 2).stale).toBe(false)
    expect([1, 2, 3, 4].map((p) => floorOfPid(st, p))).toEqual([1, 1, 2, 2])
  })
})

describe('floorSession', () => {
  test('it carries what the floors need, and the stale flag decides the sleep', () => {
    const st = emptyState()
    reduce(st, ev({ kind: 'session', cwdName: 'a', repo: 'a' }), 1000)
    expect(floorSession(one(st))).toEqual({ repo: 'a', cwdName: 'a', arrivedAt: one(st).arrivedAt, stale: false })
    one(st).stale = true
    expect(floorSession(one(st)).stale).toBe(true)
  })
})

describe('limits on the heartbeat', () => {
  const hb = (over: object = {}) => ev({ kind: 'hb', agents: [], turnActive: false, pendingPerms: [], ctxTokens: 0, ctxWindow: 0, cost: 0, cwdName: 'a', model: 'm', ...over } as Body)
  test('a heartbeat with limits stores them and when they came; one without leaves them alone', () => {
    const st = emptyState()
    reduce(st, hb({ limits: [{ kind: 'five_hour', pct: 40 }] }), 5000)
    expect(one(st).limits).toEqual([{ kind: 'five_hour', pct: 40 }])
    expect(one(st).limitsAt).toBe(5000)
    reduce(st, hb(), 6000)
    expect(one(st).limits).toEqual([{ kind: 'five_hour', pct: 40 }])
    expect(one(st).limitsAt).toBe(5000)
  })
})

describe('agents and ids', () => {
  // seq comes from the shared counter of ev(), so these tests do not depend on the dedup rule of Task 5
  const codex = (body: Body, over: Partial<WireEvent> = {}) => ev(body, { agent: 'codex', pid: 900, sid: 'c1', ...over })
  const byAgent = (st: State, agent: string, sid: string) => [...st.sessions.values()].find((s) => s.agent === agent && s.sid === sid)

  test('a Codex session gets the first id above PID_MAX and keeps it across events', () => {
    const st = emptyState()
    feed(st, codex({ kind: 'session', cwdName: 'repo' }))
    const s = byAgent(st, 'codex', 'c1')!
    expect(s.id).toBe(PID_MAX + 1)
    expect(s.pid).toBe(900)
    feed(st, codex({ kind: 'turn', phase: 'start' }))
    expect(st.sessions.size).toBe(1)
    expect(s.turnActive).toBe(true)
  })
  test('two sessions behind one host pid are two sessions, ids are never reused', () => {
    const st = emptyState()
    feed(st, codex({ kind: 'session', cwdName: 'a' }), codex({ kind: 'session', cwdName: 'b' }, { sid: 'c2' }))
    expect([...st.sessions.keys()]).toEqual([PID_MAX + 1, PID_MAX + 2])
    feed(st, codex({ kind: 'bye', reason: 'end' }))
    feed(st, codex({ kind: 'session', cwdName: 'c' }, { sid: 'c3' }))
    expect(byAgent(st, 'codex', 'c3')!.id).toBe(PID_MAX + 3)
  })
  test('the same sid under two agents, and under Claude Code, gives three sessions', () => {
    const st = emptyState()
    feed(st, ev({ kind: 'session', cwdName: 'a' }, { sid: 's' }), codex({ kind: 'session', cwdName: 'a' }, { sid: 's' }), ev({ kind: 'session', cwdName: 'a' }, { agent: 'antigravity', pid: 901, sid: 's' }))
    expect(st.sessions.size).toBe(3)
    expect([...st.sessions.values()].map((s) => s.agent).sort()).toEqual(['antigravity', 'claude-code', 'codex'])
  })
  test('a Claude Code pid is its own id and can never be an allocated one', () => {
    const st = emptyState()
    feed(st, ev({ kind: 'session', cwdName: 'a' }, { pid: PID_MAX }), codex({ kind: 'session', cwdName: 'b' }))
    expect(one(st, PID_MAX).agent).toBe('claude-code')
    expect(byAgent(st, 'codex', 'c1')!.id).toBe(PID_MAX + 1)
  })
  test('a bye for an unknown key creates nothing; a bye for a known key removes it and frees the key', () => {
    const st = emptyState()
    feed(st, codex({ kind: 'bye', reason: 'end' }))
    expect(st.sessions.size).toBe(0)
    expect(st.nextId).toBe(PID_MAX + 1)
    feed(st, codex({ kind: 'session', cwdName: 'r' }))
    expect(st.byKey.get('codex:c1')).toBe(PID_MAX + 1)
    const fx = feed(st, codex({ kind: 'bye', reason: 'end' }))
    expect(st.sessions.size).toBe(0)
    expect(st.byKey.size).toBe(0)
    expect(fx.removed).toEqual([PID_MAX + 1])
    feed(st, codex({ kind: 'session', cwdName: 'r' }))
    expect(byAgent(st, 'codex', 'c1')!.id).toBe(PID_MAX + 2)
  })
  test('an agent other than Claude Code with an empty sid is ignored', () => {
    const st = emptyState()
    feed(st, codex({ kind: 'session', cwdName: 'r' }, { sid: '' }))
    expect(st.sessions.size).toBe(0)
  })
  test('without a folder the default name is the agent name, then #2', () => {
    const st = emptyState()
    feed(st, codex({ kind: 'turn', phase: 'start' }), codex({ kind: 'turn', phase: 'start' }, { sid: 'c2' }), ev({ kind: 'turn', phase: 'start' }, { agent: 'antigravity', pid: 901, sid: 'g1' }))
    expect(byAgent(st, 'codex', 'c1')!.displayName).toBe('codex')
    expect(byAgent(st, 'codex', 'c2')!.displayName).toBe('codex #2')
    expect(byAgent(st, 'antigravity', 'g1')!.displayName).toBe('antigravity')
  })
  test('the view carries id and agent, and no pid', () => {
    const st = emptyState()
    feed(st, codex({ kind: 'session', cwdName: 'r' }))
    const v = view(byAgent(st, 'codex', 'c1')!)
    expect(v).toMatchObject({ id: PID_MAX + 1, agent: 'codex', sid: 'c1' })
    expect('pid' in v).toBe(false)
  })
  test('the host pid follows the latest event of the session', () => {
    const st = emptyState()
    feed(st, codex({ kind: 'session', cwdName: 'r' }), codex({ kind: 'turn', phase: 'start' }, { pid: 901 }))
    expect(st.sessions.size).toBe(1)
    expect(byAgent(st, 'codex', 'c1')!.pid).toBe(901)
  })
  test('for a non-Claude-Code session the patches carry the id, never the host pid', () => {
    const st = emptyState()
    feed(st, codex({ kind: 'session', cwdName: 'r' }, { pid: 777 }))
    const id = byAgent(st, 'codex', 'c1')!.id
    const s = patches(st, { ...noEffects(), changed: new Set([id]) })[0] as { kind: 'session'; session: { id: number } }
    expect(s.session.id).toBe(id)
    expect('pid' in s.session).toBe(false)
    expect(id).toBeGreaterThan(PID_MAX)
    const fx = feed(st, codex({ kind: 'bye', reason: 'end' }, { pid: 777 }))
    expect(patches(st, fx)).toEqual([{ kind: 'removed', id }])
  })
})

describe('order for the other agents', () => {
  const same = (body: Body, agent: 'codex' | 'antigravity' = 'codex') => ev(body, { agent, pid: 900, sid: 'x1', epoch: 0, seq: 0 })
  test('Codex events that all carry epoch 0 and seq 0 are all applied', () => {
    const st = emptyState()
    feed(st, same({ kind: 'session', cwdName: 'r' }), same({ kind: 'turn', phase: 'start' }), same({ kind: 'tool', phase: 'start', id: 't1', tool: 'Bash' }))
    const s = [...st.sessions.values()][0]!
    expect(s.turnActive).toBe(true)
    expect(s.tool).toBe('Bash')
  })
  test('the same holds for Antigravity', () => {
    const st = emptyState()
    feed(st, same({ kind: 'session', cwdName: 'r' }, 'antigravity'), same({ kind: 'turn', phase: 'start' }, 'antigravity'))
    expect([...st.sessions.values()][0]!.turnActive).toBe(true)
  })
  test('Claude Code still drops a replayed seq', () => {
    const st = emptyState()
    feed(st, ev({ kind: 'session', cwdName: 'a' }, { seq: 5 }), ev({ kind: 'turn', phase: 'start' }, { seq: 5 }))
    expect(one(st).turnActive).toBe(false)
  })
})

describe('turn end and permissions', () => {
  const ask = () => ev({ kind: 'perm', phase: 'ask', id: 't1:Bash', tool: 'Bash' })
  const viaCodex = (body: Body) => ev(body, { agent: 'codex', pid: 900, sid: 'c1' })
  test('a turn end clears every pending permission of a Codex session', () => {
    const st = emptyState()
    feed(st, viaCodex({ kind: 'session', cwdName: 'r' }), viaCodex({ kind: 'turn', phase: 'start' }), viaCodex({ kind: 'perm', phase: 'ask', id: 't1:Bash', tool: 'Bash' }), viaCodex({ kind: 'perm', phase: 'ask', id: 't1:Edit', tool: 'Edit' }))
    const s = [...st.sessions.values()][0]!
    expect(statusOf(s)).toBe('waiting_perm')
    feed(st, viaCodex({ kind: 'turn', phase: 'end', reason: 'failed' }))
    expect(s.pendingPerms.size).toBe(0)
    expect(statusOf(s)).toBe('idle')
  })
  test('a Claude Code turn end keeps the pending ask: a background agent may still be asking', () => {
    const st = emptyState()
    feed(st, ev({ kind: 'turn', phase: 'start' }), ask())
    expect(statusOf(one(st))).toBe('waiting_perm')
    feed(st, ev({ kind: 'turn', phase: 'end' }))
    expect(one(st).pendingPerms.size).toBe(1)
    expect(statusOf(one(st))).toBe('waiting_perm')
  })
  test('a settle for an unknown permission id is a no-op', () => {
    const st = emptyState()
    feed(st, ev({ kind: 'turn', phase: 'start' }), ask())
    feed(st, ev({ kind: 'perm', phase: 'settled', id: 'nope', denied: false }))
    expect(one(st).pendingPerms.size).toBe(1)
    feed(st, ev({ kind: 'perm', phase: 'settled', id: 't1:Bash', denied: false }))
    expect(one(st).pendingPerms.size).toBe(0)
  })
  test('a session is placed from a non-start event once a session body came with it', () => {
    const st = emptyState()
    feed(st, viaCodex({ kind: 'session', cwdName: 'app', repo: 'app' }), viaCodex({ kind: 'tool', phase: 'start', id: 'u1', tool: 'Bash' }))
    const s = [...st.sessions.values()][0]!
    expect(s.placed).toBe(true)
    expect(s.seat).toBe(0)
  })
})

describe('what the panel tells of a session', () => {
  const session = (over: Record<string, unknown> = {}) => ev({ kind: 'session', cwdName: 'app', repo: 'app', ...over } as Body)
  const hb = (over: Record<string, unknown> = {}) => ev({ kind: 'hb', agents: [], turnActive: false, pendingPerms: [], ctxTokens: 0, ctxWindow: 0, cost: 0, cwdName: 'app', model: '', ...over } as Body)

  test('name, branch, effort, mode and quota are kept until another value comes', () => {
    const st = emptyState()
    const limits = [{ kind: 'five_hour' as const, pct: 31 }]
    feed(st, session({ title: 'Fix the lift', branch: 'main', effort: 'high', mode: 'plan', limits }), session(), hb())
    expect(view(one(st))).toMatchObject({ title: 'Fix the lift', branch: 'main', effort: 'high', mode: 'plan', limits })
    feed(st, hb({ title: 'Renamed', branch: 'feat/x' }))
    expect(view(one(st))).toMatchObject({ title: 'Renamed', branch: 'feat/x', effort: 'high' })
  })
  test('turns, main-thread tools and the start of the running turn', () => {
    const st = emptyState()
    feed(st, session(), ev({ kind: 'turn', phase: 'start' }), ev({ kind: 'tool', phase: 'start', id: 'a', tool: 'Bash' }), ev({ kind: 'tool', phase: 'start', id: 'a', tool: 'Bash' }), ev({ kind: 'tool', phase: 'start', id: 'b', tool: 'Read', agentId: 'x' }))
    expect(view(one(st))).toMatchObject({ turns: 1, toolCalls: 1, turnStartedAt: 1000 })
    feed(st, ev({ kind: 'turn', phase: 'end' }))
    expect(view(one(st))).toMatchObject({ turns: 1, toolCalls: 1, turnStartedAt: null })
  })
  test('a turn the daemon did not see start has no start time', () => {
    const st = emptyState()
    feed(st, hb({ turnActive: true }))
    expect(view(one(st))).toMatchObject({ status: 'working', turnStartedAt: null, turns: 1 })
    feed(st, ev({ kind: 'tool', phase: 'start', id: 'a', tool: 'Bash' }), hb({ turnActive: true }), hb(), ev({ kind: 'turn', phase: 'start' }))
    expect(view(one(st))).toMatchObject({ turns: 2, toolCalls: 1 })
  })
  test('/clear forgets the name and the counters', () => {
    const st = emptyState()
    feed(st, session({ title: 'Fix the lift', branch: 'main' }), ev({ kind: 'turn', phase: 'start' }), ev({ kind: 'bye', reason: 'clear' }))
    expect(view(one(st))).toMatchObject({ title: '', branch: 'main', turns: 0, toolCalls: 0, turnStartedAt: null })
  })
  test('a session that says it is in the home folder goes back to the hall, a body with no repo moves nothing', () => {
    const st = emptyState()
    feed(st, session({ cwdName: 'dotfiles', repo: 'dotfiles' }))
    expect(view(one(st)).floor).toBe(1)
    feed(st, hb({ cwdName: '' }), session({ cwdName: '', repo: undefined }))
    expect(view(one(st)).floor).toBe(1)
    feed(st, session({ cwdName: '', repo: '' }))
    expect(view(one(st))).toMatchObject({ floor: 0, repo: '', cwdName: '', seat: 0 })
  })
  test('a message finds its target by session name first', () => {
    const st = emptyState()
    feed(st, session(), { ...session({ title: 'api' }), pid: 43 } as WireEvent, { ...session({ cwdName: 'api', repo: 'api' }), pid: 44 } as WireEvent)
    expect(resolveTo(st, 42, 'API')).toBe(43)
  })
})

test('the end of a turn drops the waits of an agent without a heartbeat only', () => {
  for (const [agent, left] of [['codex', 0], ['opencode', 1], ['someone-new', 0]] as const) {
    const st = emptyState()
    const e = (body: Body) => ({ agent, pid: 900, sid: 'x', epoch: 0, seq: 0, ...body }) as WireEvent
    for (const b of [{ kind: 'turn', phase: 'start' }, { kind: 'perm', phase: 'ask', id: 'p', tool: 'x' }, { kind: 'turn', phase: 'end' }] as Body[]) reduce(st, e(b), 1)
    expect([agent, [...st.sessions.values()][0]?.pendingPerms.size]).toEqual([agent, left])
  }
})
test('an empty effort takes the old one away', () => {
  const st = emptyState()
  const e = (effort: 'high' | '') => ({ agent: 'opencode', pid: 900, sid: 'x', epoch: 0, seq: 0, kind: 'session', cwdName: 'a', effort }) as WireEvent
  reduce(st, e('high'), 1)
  reduce(st, e(''), 2)
  expect(view([...st.sessions.values()][0]!)).not.toHaveProperty('effort')
})
