import { describe, expect, test } from 'bun:test'

import { emptyState, reduce, statusOf, type State } from '../daemon/reduce'
import { parseEvent, type WireEvent } from '../shared/wire'
import { mapAntigravity } from './antigravity'
import { find, load, type Rec } from './testkit'

const recs = load('antigravity')
const PPID = 4321
const repoOf = (d: string) => d.split('/').pop() as string
const run = (r: Rec, over: Record<string, unknown> = {}) => mapAntigravity(r.event, { ...r.payload, ...over }, PPID, repoOf)
const stamped = (sid: unknown) => ({ agent: 'antigravity', pid: PPID, sid, epoch: 0, seq: 0 })
const MODEL = 'gemini-4-neon-medium'
const isRoot = (p: Record<string, unknown>) => p.conversationId === p.rootConversationId
const isChild = (p: Record<string, unknown>) => !isRoot(p)
const scratch = (p: Record<string, unknown>) => isRoot(p) && (p.workspacePaths as unknown[]).length === 0
const inWorkspace = (p: Record<string, unknown>) => isRoot(p) && (p.workspacePaths as unknown[]).length === 1
const rootOf = (r: Rec) => r.payload.rootConversationId as string
const SCRATCH_SESSION = { kind: 'session', cwdName: '', label: 'antigravity', model: MODEL }
const WS_SESSION = { kind: 'session', cwdName: 'openspace', repo: 'openspace', model: MODEL }

describe('mapAntigravity, one test per row', () => {
  test('SessionStart of a root conversation without a workspace: session named antigravity, no repo', () => {
    const r = find(recs, 'SessionStart', scratch)
    const out = run(r)
    expect(out).toEqual([{ ...SCRATCH_SESSION, ...stamped(rootOf(r)) }])
    expect('repo' in (out[0] as object)).toBe(false)
  })
  test('SessionStart of a root conversation in a workspace: repo from workspacePaths[0]', () => {
    const r = find(recs, 'SessionStart', inWorkspace)
    expect(run(r)).toEqual([{ ...WS_SESSION, ...stamped(rootOf(r)) }])
  })
  test('SessionStart of a child conversation: an agent start under the root, no session body', () => {
    const r = find(recs, 'SessionStart', isChild)
    expect(run(r)).toEqual([{ kind: 'agent', phase: 'start', agentId: r.payload.conversationId, type: 'subagent', desc: '', ...stamped(rootOf(r)) }])
  })
  test('PreInvocation 0 of the root starts the turn; later invocations only refresh the session', () => {
    const first = find(recs, 'PreInvocation', (p) => isRoot(p) && p.invocationNum === 0 && scratch(p))
    expect(run(first)).toEqual([{ ...SCRATCH_SESSION, ...stamped(rootOf(first)) }, { kind: 'turn', phase: 'start', ...stamped(rootOf(first)) }])
    const later = find(recs, 'PreInvocation', (p) => isRoot(p) && p.invocationNum === 1 && scratch(p))
    expect(run(later)).toEqual([{ ...SCRATCH_SESSION, ...stamped(rootOf(later)) }])
  })
  test('PreInvocation of a child gives nothing', () => {
    expect(run(find(recs, 'PreInvocation', (p) => isChild(p) && p.invocationNum === 0))).toEqual([])
  })
  test('PreToolUse of the root: session then tool start', () => {
    const r = find(recs, 'PreToolUse', scratch)
    const call = r.payload.toolCall as { id: string; name: string }
    expect(run(r)).toEqual([{ ...SCRATCH_SESSION, ...stamped(rootOf(r)) }, { kind: 'tool', phase: 'start', id: call.id, tool: call.name, ...stamped(rootOf(r)) }])
  })
  test('PreToolUse of a child: a tool start with agentId, no session body', () => {
    const r = find(recs, 'PreToolUse', isChild)
    const call = r.payload.toolCall as { id: string; name: string }
    expect(run(r)).toEqual([{ kind: 'tool', phase: 'start', id: call.id, tool: call.name, agentId: r.payload.conversationId, ...stamped(rootOf(r)) }])
  })
  test('PostToolUse: ok false only when error is non-empty, its value never read', () => {
    const r = find(recs, 'PostToolUse', scratch)
    const call = r.payload.toolCall as { id: string; name: string }
    const end = { kind: 'tool', phase: 'end', id: call.id, tool: call.name, ...stamped(rootOf(r)) }
    expect(run(r, { error: 'boom' })).toEqual([{ ...SCRATCH_SESSION, ...stamped(rootOf(r)) }, { ...end, ok: false }])
    for (const error of ['', null, [], {}]) expect(run(r, { error })).toEqual([{ ...SCRATCH_SESSION, ...stamped(rootOf(r)) }, end])
    const { error: _gone, ...without } = r.payload
    expect(mapAntigravity('PostToolUse', without, PPID, repoOf)).toEqual([{ ...SCRATCH_SESSION, ...stamped(rootOf(r)) }, end])
  })
  test('PostToolUse of a child carries agentId', () => {
    const r = find(recs, 'PostToolUse', isChild)
    expect(run(r, { error: '' })).toEqual([{ kind: 'tool', phase: 'end', id: (r.payload.toolCall as { id: string }).id, tool: (r.payload.toolCall as { name: string }).name, agentId: r.payload.conversationId, ...stamped(rootOf(r)) }])
  })
  test('Stop of the root ends the turn, unless continuationActive is true', () => {
    const r = find(recs, 'Stop', scratch)
    expect(run(r)).toEqual([{ ...SCRATCH_SESSION, ...stamped(rootOf(r)) }, { kind: 'turn', phase: 'end', ...stamped(rootOf(r)) }])
    expect(run(r, { continuationActive: true })).toEqual([{ ...SCRATCH_SESSION, ...stamped(rootOf(r)) }])
  })
  test('Stop of a child ends the agent', () => {
    const r = find(recs, 'Stop', isChild)
    expect(run(r)).toEqual([{ kind: 'agent', phase: 'end', agentId: r.payload.conversationId, ...stamped(rootOf(r)) }])
  })
})

describe('mapAntigravity, edges', () => {
  test('PostInvocation and unknown events give nothing', () => {
    expect(run(find(recs, 'PostInvocation'))).toEqual([])
    expect(mapAntigravity('Nope', { conversationId: 'c', rootConversationId: 'c' }, PPID, repoOf)).toEqual([])
  })
  test('malformed payloads give nothing and never throw', () => {
    for (const p of [null, undefined, 'x', 7, [], {}, { conversationId: 7 }, { conversationId: '' }]) expect(mapAntigravity('Stop', p, PPID, repoOf)).toEqual([])
  })
  test('a tool event without a tool call gives only the session body', () => {
    const out = mapAntigravity('PreToolUse', { conversationId: 'c', rootConversationId: 'c', workspacePaths: ['/w/app'] }, PPID, repoOf)
    expect(out).toEqual([{ kind: 'session', cwdName: 'app', repo: 'app', ...stamped('c') }])
  })
  test('a missing rootConversationId means the conversation is its own root', () => {
    expect(mapAntigravity('Stop', { conversationId: 'c' }, PPID, repoOf)).toEqual([{ kind: 'session', cwdName: '', label: 'antigravity', ...stamped('c') }, { kind: 'turn', phase: 'end', ...stamped('c') }])
  })
  test('with no workspace, a cwd outside the scratch tree is the repo source', () => {
    const out = mapAntigravity('SessionStart', { conversationId: 'c', rootConversationId: 'c', workspacePaths: [], cwd: '/w/app/src' }, PPID, repoOf)
    expect(out[0]).toMatchObject({ cwdName: 'src', repo: 'src' })
  })
  test('a scratch cwd is never the repo source, with either separator', () => {
    for (const cwd of ['/h/.gemini/antigravity/brain/abc/scratch', 'C:\\h\\.gemini\\antigravity\\brain\\abc\\scratch']) {
      const out = mapAntigravity('SessionStart', { conversationId: 'c', rootConversationId: 'c', workspacePaths: [], cwd }, PPID, repoOf)
      expect(out).toEqual([{ kind: 'session', cwdName: '', label: 'antigravity', ...stamped('c') }])
    }
  })
})

describe('mapAntigravity into the daemon', () => {
  const feed = (st: State, rs: Rec[]) => {
    for (const r of rs) for (const e of mapAntigravity(r.event, r.payload, PPID, repoOf)) {
      const parsed = parseEvent(e)
      expect(parsed).not.toBeNull()
      reduce(st, parsed as WireEvent, 1000)
    }
  }
  const childStart = recs.findIndex((r) => r.event === 'SessionStart' && isChild(r.payload))

  test('a subagent conversation is an agent of the root, never a second session', () => {
    const st = emptyState()
    feed(st, recs.slice(0, childStart + 1))
    expect(st.sessions.size).toBe(1)
    expect([...st.sessions.values()][0]!.agents.size).toBe(1)
  })
  test('the whole recording ends with two sessions, both idle, no agent left', () => {
    const st = emptyState()
    feed(st, recs)
    expect(st.sessions.size).toBe(2)
    for (const s of st.sessions.values()) {
      expect(s.agent).toBe('antigravity')
      expect(s.agents.size).toBe(0)
      expect(statusOf(s)).toBe('idle')
    }
  })
  test('the first conversation is placed on its first event even when SessionStart is skipped', () => {
    const st = emptyState()
    const rs = recs.filter((r) => rootOf(r) === rootOf(find(recs, 'SessionStart', scratch)) && r.event !== 'SessionStart')
    feed(st, rs)
    const s = [...st.sessions.values()][0]!
    expect(s.placed).toBe(true)
    expect(s.seat).not.toBeNull()
  })
})
