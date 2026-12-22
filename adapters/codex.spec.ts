import { describe, expect, test } from 'bun:test'

import { parseEvent, type WireEvent } from '../shared/wire'
import { emptyState, reduce, statusOf, type State } from '../daemon/reduce'
import { mapCodex } from './codex'
import { find, load, type Rec } from './testkit'

const recs = load('codex')
const PPID = 4321
const repoOf = (d: string) => d.split('/').pop() as string
const run = (r: Rec, over: Record<string, unknown> = {}) => mapCodex(r.event, { ...r.payload, ...over }, PPID, repoOf)
const stamped = (sid: unknown) => ({ agent: 'codex', pid: PPID, sid, epoch: 0, seq: 0 })
const SESSION = { kind: 'session', cwdName: 'openspace', repo: 'openspace', model: 'gpt-6-luna' }
const MODE = { mode: 'default' } // PostModelRequest is the one event with no permission_mode
const sidOf = (r: Rec) => r.payload.session_id as string
const noAgent = (p: Record<string, unknown>) => p.agent_id === undefined
const withAgent = (p: Record<string, unknown>) => typeof p.agent_id === 'string'

describe('mapCodex, one test per row', () => {
  test('SessionStart gives the session body', () => {
    const r = find(recs, 'SessionStart')
    expect(run(r)).toEqual([{ ...SESSION, ...MODE, ...stamped(sidOf(r)) }])
  })
  test('UserPromptSubmit gives session then turn start', () => {
    const r = find(recs, 'UserPromptSubmit')
    expect(run(r)).toEqual([{ ...SESSION, ...MODE, ...stamped(sidOf(r)) }, { kind: 'turn', phase: 'start', ...stamped(sidOf(r)) }])
  })
  test('a failed PostModelRequest ends the turn with reason failed', () => {
    const r = find(recs, 'PostModelRequest', (p) => p.status === 'failed')
    expect(run(r)).toEqual([{ ...SESSION, ...stamped(sidOf(r)) }, { kind: 'turn', phase: 'end', reason: 'failed', ...stamped(sidOf(r)) }])
  })
  test('a failed PostModelRequest of a subagent does not end the main turn', () => {
    const r = find(recs, 'PostModelRequest', withAgent)
    expect(run(r, { status: 'failed' })).toEqual([])
  })
  test('a completed PostModelRequest refreshes the session and its context', () => {
    const r = find(recs, 'PostModelRequest', (p) => p.status === 'completed' && noAgent(p))
    expect(run(r)).toEqual([{ ...SESSION, ...stamped(sidOf(r)) }, { kind: 'step', ctxTokens: (r.payload.token_usage as { total_tokens: number }).total_tokens, ...stamped(sidOf(r)) }])
  })
  test('Stop gives session then turn end', () => {
    const r = find(recs, 'Stop')
    expect(run(r)).toEqual([{ ...SESSION, ...MODE, ...stamped(sidOf(r)) }, { kind: 'turn', phase: 'end', ...stamped(sidOf(r)) }])
  })
  test('PreToolUse of the main thread gives a tool start without agentId', () => {
    const r = find(recs, 'PreToolUse', noAgent)
    expect(run(r)).toEqual([{ kind: 'tool', phase: 'start', id: r.payload.tool_use_id, tool: r.payload.tool_name, ...stamped(sidOf(r)) }])
  })
  test('PreToolUse of a subagent carries its agentId', () => {
    const r = find(recs, 'PreToolUse', withAgent)
    expect(run(r)).toEqual([{ kind: 'tool', phase: 'start', id: r.payload.tool_use_id, tool: r.payload.tool_name, agentId: r.payload.agent_id, ...stamped(sidOf(r)) }])
  })
  test('PostToolUse settles the permission of the turn and the tool, then ends the tool', () => {
    const r = find(recs, 'PostToolUse', noAgent)
    expect(run(r)).toEqual([
      { kind: 'perm', phase: 'settled', id: `${r.payload.turn_id}:${r.payload.tool_name}`, denied: false, ...stamped(sidOf(r)) },
      { kind: 'tool', phase: 'end', id: r.payload.tool_use_id, tool: r.payload.tool_name, ...stamped(sidOf(r)) },
    ])
  })
  test('PostToolUse of a subagent ends its tool and settles nothing: the ask is the main thread\'s', () => {
    const out = mapCodex('PostToolUse', { session_id: 's', cwd: '/w/app', turn_id: 't1', tool_name: 'Bash', tool_use_id: 'u1', agent_id: 'a1' }, PPID, repoOf)
    expect(out.map((e) => e.kind)).toEqual(['tool'])
    expect(out[0]).toMatchObject({ kind: 'tool', phase: 'end', id: 'u1', agentId: 'a1' })
  })
  test('PermissionRequest asks with the turn id and the tool name', () => {
    const r = find(recs, 'PermissionRequest')
    expect(run(r)).toEqual([{ kind: 'perm', phase: 'ask', id: `${r.payload.turn_id}:${r.payload.tool_name}`, tool: r.payload.tool_name, ...stamped(sidOf(r)) }])
  })
  test('SubagentStart and SubagentStop give agent start and end', () => {
    const a = find(recs, 'SubagentStart')
    expect(run(a)).toEqual([{ kind: 'agent', phase: 'start', agentId: a.payload.agent_id, type: a.payload.agent_type, desc: '', ...stamped(sidOf(a)) }])
    const b = find(recs, 'SubagentStop')
    expect(run(b)).toEqual([{ kind: 'agent', phase: 'end', agentId: b.payload.agent_id, ...stamped(sidOf(b)) }])
  })
  test('SessionEnd gives a bye and no session body (an unknown key must not be created by it)', () => {
    const r = find(recs, 'SessionEnd')
    expect(run(r)).toEqual([{ kind: 'bye', reason: 'end', ...stamped(sidOf(r)) }])
  })
})

describe('mapCodex, edges', () => {
  test('events the plugin never registers, and unknown ones, give nothing', () => {
    expect(run(find(recs, 'PreModelRequest'))).toEqual([])
    expect(mapCodex('Nope', { session_id: 's', cwd: '/w/app' }, PPID, repoOf)).toEqual([])
  })
  test('malformed payloads give nothing and never throw', () => {
    for (const p of [null, undefined, 'x', 7, [], {}, { session_id: 7 }, { session_id: '' }, { cwd: '/w/app' }]) expect(mapCodex('Stop', p, PPID, repoOf)).toEqual([])
  })
  test('a tool event without a tool name or id gives nothing', () => {
    expect(mapCodex('PreToolUse', { session_id: 's', cwd: '/w/app' }, PPID, repoOf)).toEqual([])
  })
  test('a call without cwd sends no session body', () => {
    expect(mapCodex('Stop', { session_id: 's' }, PPID, repoOf)).toEqual([{ kind: 'turn', phase: 'end', ...stamped('s') }])
  })
  test('a subagent type is redacted and cut to 40 characters, a missing one is "subagent"', () => {
    const long = mapCodex('SubagentStart', { session_id: 's', agent_id: 'a1', agent_type: 'x'.repeat(100) }, PPID, repoOf)
    expect((long[0] as { type: string }).type.length).toBe(40)
    const none = mapCodex('SubagentStart', { session_id: 's', agent_id: 'a1' }, PPID, repoOf)
    expect((none[0] as { type: string }).type).toBe('subagent')
  })
  test('the repo comes from the injected resolver, the folder name from the last segment', () => {
    const out = mapCodex('SessionStart', { session_id: 's', cwd: '/w/mono/pkg/app' }, PPID, () => 'mono')
    expect(out[0]).toMatchObject({ kind: 'session', cwdName: 'app', repo: 'mono' })
  })
})

describe('mapCodex into the daemon', () => {
  const feed = (st: State, rs: Rec[]) => {
    for (const r of rs) for (const e of mapCodex(r.event, r.payload, PPID, repoOf)) {
      const parsed = parseEvent(e)
      expect(parsed).not.toBeNull()
      reduce(st, parsed as WireEvent, 1000)
    }
  }
  const mine = (sid: string) => recs.filter((r) => r.payload.session_id === sid)
  const sessionOf = (st: State) => [...st.sessions.values()][0]!

  test('a tool or a subagent that works in another folder does not move the session', () => {
    const st = emptyState()
    const at = (event: string, cwd: string, more: object = {}): void => {
      for (const e of mapCodex(event, { session_id: 's', cwd, turn_id: 't', ...more }, PPID, repoOf)) reduce(st, parseEvent(e) as WireEvent, 1000)
      expect([sessionOf(st).repo, sessionOf(st).floor]).toEqual(['bot', 1])
    }
    at('SessionStart', '/w/bot')
    const tool = { tool_name: 'Bash', tool_use_id: 'u1' }
    for (const event of ['PreToolUse', 'PermissionRequest', 'PostToolUse']) at(event, '/w/bot/.claude/worktrees/v3', tool)
    for (const event of ['SubagentStart', 'PostModelRequest', 'SubagentStop']) at(event, '/w/other', { agent_id: 'a1' })
  })
  test('a permission ask is cleared by the next PostToolUse, and the turn ends idle', () => {
    const sid = sidOf(find(recs, 'PermissionRequest'))
    const rs = mine(sid)
    const ask = rs.findIndex((r) => r.event === 'PermissionRequest')
    const settle = rs.findIndex((r, i) => i > ask && r.event === 'PostToolUse')
    const stop = rs.findIndex((r, i) => i > settle && r.event === 'Stop')
    const st = emptyState()
    feed(st, rs.slice(0, ask + 1))
    expect(statusOf(sessionOf(st))).toBe('waiting_perm')
    feed(st, rs.slice(ask + 1, settle + 1))
    expect(statusOf(sessionOf(st))).toBe('working')
    feed(st, rs.slice(settle + 1, stop + 1))
    expect(statusOf(sessionOf(st))).toBe('idle')
  })
  test('a subagent shows from SubagentStart to SubagentStop and its tool is its own', () => {
    const sid = sidOf(find(recs, 'SubagentStart'))
    const rs = mine(sid)
    const start = rs.findIndex((r) => r.event === 'SubagentStart')
    const tool = rs.findIndex((r, i) => i > start && r.event === 'PreToolUse' && withAgent(r.payload))
    const stop = rs.findIndex((r) => r.event === 'SubagentStop')
    const st = emptyState()
    feed(st, rs.slice(0, start + 1))
    expect(sessionOf(st).agents.size).toBe(1)
    feed(st, rs.slice(start + 1, tool + 1))
    expect([...sessionOf(st).agents.values()][0]!.tool).toBe(find(recs, 'PreToolUse', withAgent).payload.tool_name as string)
    feed(st, rs.slice(tool + 1, stop + 1))
    expect(sessionOf(st).agents.size).toBe(0)
  })
  test('a failed model request ends the turn: the avatar does not stay busy', () => {
    const sid = sidOf(find(recs, 'PostModelRequest', (p) => p.status === 'failed'))
    const rs = mine(sid)
    const failed = rs.findIndex((r) => r.event === 'PostModelRequest' && r.payload.status === 'failed')
    const st = emptyState()
    feed(st, rs.slice(0, failed))
    expect(statusOf(sessionOf(st))).toBe('working')
    feed(st, rs.slice(failed, failed + 1))
    expect(statusOf(sessionOf(st))).toBe('idle')
  })
  test('SessionEnd removes the session, and one for an unseen session creates nothing', () => {
    const st = emptyState()
    feed(st, [find(recs, 'SessionStart')])
    expect(st.sessions.size).toBe(1)
    feed(st, [find(recs, 'SessionEnd', (p) => p.session_id === sidOf(find(recs, 'SessionStart')))])
    expect(st.sessions.size).toBe(0)
    feed(st, [find(recs, 'SessionEnd')])
    expect(st.sessions.size).toBe(0)
  })
})
