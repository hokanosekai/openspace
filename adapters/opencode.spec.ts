import { describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, readFileSync, readlinkSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import plugin, { sender } from '../agents/opencode/tui'
import { emptyState, reduce, statusOf, type Session } from '../daemon/reduce'
import { parseEvent, type WireEvent } from '../shared/wire'
import { Terminal, type Host } from './opencode'

const ROOT = join(import.meta.dir, '..')
type Line = { rec: string; type: string; data: any }
const LINES: Line[] = readFileSync(join(ROOT, 'tests/fixtures/agents/opencode.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l))
const PID = 4242
const MODEL = { id: 'deepseek-v4-pro', providerID: 'deepseek', variant: 'high' }

// A terminal, the server behind it, and a real daemon state that gets all it sends.
function office(over: Partial<Host> = {}) {
  const sessions = new Map<string, any>()
  const busy = new Set<string>()
  const lists = { asks: new Map<string, any[]>(), forms: new Map<string, any[]>() }
  const at = { screen: undefined as string | undefined }
  const host: Host = {
    screen: () => at.screen, session: (id) => sessions.get(id), running: (id) => busy.has(id), family: (id) => [...sessions.keys()].filter((k) => k === id || sessions.get(k).parentID === id),
    asks: (id) => lists.asks.get(id), forms: (id) => lists.forms.get(id), branch: () => ({ provider: 'git', branch: { current: 'main', default: 'main' } }), models: () => [{ id: 'other', providerID: 'deepseek', limit: { context: 5 } }, { ...MODEL, limit: { context: 1_000_000 } }], ...over,
  }
  const t = new Terminal(host, PID, (d) => d.split('/')[2] as string)
  const state = emptyState()
  const sent: WireEvent[] = []
  let now = 1000
  const take = (events: WireEvent[]): WireEvent[] => {
    for (const e of events) {
      const ok = parseEvent(JSON.parse(JSON.stringify(e)))
      expect(ok).toEqual(e) // the wire takes it as it is
      reduce(state, ok as WireEvent, now++)
      sent.push(e)
    }
    return events
  }
  const add = (id: string, more: object = {}) => sessions.set(id, { id, model: MODEL, cost: 0.5, title: `Title ${id}`, location: { directory: '/w/app/sub' }, ...more })
  const open = (id: string) => { if (!sessions.has(id)) add(id); at.screen = id; return take(t.look()) }
  // what OpenCode does with the event before a plugin gets it
  const keep = (type: string, d: any) => {
    const put = (m: Map<string, any[]>, id: string, x: any) => m.set(id, [...(m.get(id) ?? []), x])
    const drop = (m: Map<string, any[]>, id: string, gone: string) => { if (m.has(id)) m.set(id, m.get(id)!.filter((x) => x.id !== gone)) }
    if (type === 'session.execution.started') busy.add(d.sessionID)
    else if (type.startsWith('session.execution.')) busy.delete(d.sessionID)
    else if (type === 'permission.asked') put(lists.asks, d.sessionID, d)
    else if (type === 'permission.replied') drop(lists.asks, d.sessionID, d.requestID)
    else if (type === 'form.created') put(lists.forms, d.form.sessionID, d.form)
    else if (type.startsWith('form.')) drop(lists.forms, d.sessionID, d.id)
  }
  const ev = (type: string, data: object) => { keep(type, data); return take(t.event({ type, data })) }
  const kinds = (l: WireEvent[]) => l.map((e) => ('phase' in e ? `${e.kind} ${e.phase}` : e.kind))
  const here = () => [...state.sessions.values()].map((s) => s.sid)
  const get = (id: string) => [...state.sessions.values()].find((s) => s.sid === id) as Session
  return { t, at, state, sessions, busy, lists, keep, sent, add, open, ev, take, kinds, here, get, look: () => take(t.look()), beat: () => take(t.beat()), close: () => take(t.close()) }
}
const turn = (o: ReturnType<typeof office>, id: string, how = 'succeeded') => { o.ev('session.execution.started', { sessionID: id }); if (how) o.ev(`session.execution.${how}`, { sessionID: id }) }

describe('the session on screen', () => {
  test('nobody on the home screen, then the whole identity', () => {
    const o = office()
    expect(o.look()).toEqual([])
    expect(o.beat()).toEqual([])
    expect(o.open('a')).toEqual([{ kind: 'session', cwdName: 'sub', repo: 'app', model: MODEL.id, effort: 'high', title: 'Title a', branch: 'main', agent: 'opencode', pid: PID, sid: 'a', epoch: 0, seq: 0 }])
    expect(o.look()).toEqual([]) // nothing new, nothing sent
    o.sessions.get('a').title = 'Renamed'
    o.look()
    expect(o.get('a').title).toBe('Renamed')
  })
  test('a new session takes the place of the old one', () => {
    const o = office()
    o.open('a')
    o.at.screen = undefined
    o.look()
    expect(o.here()).toEqual(['a']) // home: the terminal is still there
    o.open('b')
    expect(o.here()).toEqual(['b'])
  })
  test('the old one stays while it works', () => {
    const o = office()
    o.open('a')
    turn(o, 'a', '')
    o.open('b')
    expect(o.here()).toEqual(['a', 'b'])
    o.ev('session.execution.succeeded', { sessionID: 'a' })
    expect(o.here()).toEqual(['b'])
  })
  test('and while its subagents do; back on screen, it stays', () => {
    const o = office()
    o.open('a')
    turn(o, 'a', '')
    o.ev('session.created', { sessionID: 'k', parentID: 'a', agent: 'explore', title: 'Look around' })
    o.ev('session.execution.started', { sessionID: 'k' })
    o.ev('session.execution.succeeded', { sessionID: 'a' })
    o.open('b')
    expect(o.here()).toEqual(['a', 'b'])
    o.open('a')
    expect(o.here()).toEqual(['a']) // b had nothing to do
    o.ev('session.execution.succeeded', { sessionID: 'k' })
    expect(o.here()).toEqual(['a'])
  })
  test('a subagent on screen is its session', () => {
    const o = office()
    o.add('a')
    o.add('k', { parentID: 'a' })
    o.open('k')
    expect(o.here()).toEqual(['a'])
  })
  test('opened in the middle of its work: turn, subagents and permission are there', () => {
    const o = office()
    o.lists.asks.set('k', [{ id: 'p', action: 'shell' }])
    o.add('a')
    o.add('k', { parentID: 'a', agent: 'explore', title: 'Look' })
    o.add('old', { parentID: 'a' })
    for (const id of ['a', 'k']) o.busy.add(id)
    o.open('a')
    const s = o.get('a')
    expect([s.turnActive, [...s.agents.keys()], [...s.pendingPerms]]).toEqual([true, ['k'], ['p']])
  })
  test('opened on a question: the hand is up, as a question, until the answer', () => {
    const o = office()
    o.add('a')
    o.busy.add('a')
    o.open('a')
    expect(statusOf(o.get('a'))).toBe('working')
    o.lists.forms.set('a', [{ id: 'f', sessionID: 'a' }]) // OpenCode reads the list a moment later
    o.look()
    expect([statusOf(o.get('a')), o.get('a').tool]).toEqual(['waiting_perm', 'question'])
    expect(o.look()).toEqual([])
    o.ev('form.replied', { sessionID: 'a', id: 'f' })
    expect([statusOf(o.get('a')), o.get('a').tool]).toEqual(['working', undefined])
  })
  test('the main turn that follows a background subagent keeps the old session', () => {
    const o = office()
    o.open('a')
    turn(o, 'a', '')
    o.ev('session.created', { sessionID: 'k', parentID: 'a', agent: 'explore', title: 'Look' })
    o.ev('session.execution.started', { sessionID: 'k' })
    o.ev('session.execution.succeeded', { sessionID: 'a' })
    o.open('b')
    o.ev('session.execution.succeeded', { sessionID: 'k' })
    o.look()
    turn(o, 'a', '')
    o.ev('permission.asked', { sessionID: 'a', id: 'p', action: 'shell' })
    for (let i = 0; i < 20; i++) o.look()
    expect(statusOf(o.get('a'))).toBe('waiting_perm')
    o.ev('session.execution.succeeded', { sessionID: 'a' })
    expect(o.here()).toEqual(['b'])
  })
  test('without such a turn it leaves a few seconds later', () => {
    const o = office()
    o.open('a')
    turn(o, 'a', '')
    o.ev('session.created', { sessionID: 'k', parentID: 'a' })
    o.ev('session.execution.started', { sessionID: 'k' })
    o.ev('session.execution.succeeded', { sessionID: 'a' })
    o.open('b')
    o.ev('session.execution.succeeded', { sessionID: 'k' })
    expect(o.here()).toEqual(['a', 'b'])
    for (let i = 0; i < 6; i++) o.look()
    expect(o.here()).toEqual(['b'])
  })
  test('the terminal closes: everybody leaves, once', () => {
    const o = office()
    o.open('a')
    turn(o, 'a', '')
    o.open('b')
    expect(o.kinds(o.close())).toEqual(['bye', 'bye'])
    expect(o.close()).toEqual([])
    expect(o.here()).toEqual([])
  })
  test('a deleted session leaves', () => {
    const o = office()
    o.open('a')
    o.ev('session.deleted', { sessionID: 'a' })
    expect(o.here()).toEqual([])
  })
})

describe('what it does', () => {
  test('a permission of a subagent outlives the main turn', () => {
    const o = office()
    o.open('a')
    turn(o, 'a', '')
    o.ev('session.created', { sessionID: 'k', parentID: 'a', agent: 'explore', title: 'Look' })
    o.ev('session.tool.input.started', { sessionID: 'k', id: 'c', name: 'shell' })
    expect(o.get('a').agents.get('k')?.tool).toBe('shell')
    o.ev('permission.asked', { sessionID: 'k', id: 'p', action: 'shell' })
    o.ev('session.execution.succeeded', { sessionID: 'a' })
    expect(statusOf(o.get('a'))).toBe('waiting_perm')
    o.ev('permission.replied', { sessionID: 'k', requestID: 'p', reply: 'once' })
    expect(statusOf(o.get('a'))).toBe('idle')
  })
  test('and is not asked a second time when that turn ends', () => {
    const o = office()
    o.open('a')
    turn(o, 'a', '')
    o.ev('session.created', { sessionID: 'k', parentID: 'a' })
    o.ev('session.execution.started', { sessionID: 'k' })
    o.ev('permission.asked', { sessionID: 'k', id: 'p', action: 'shell' })
    const since = o.get('a').waitingSince
    o.ev('session.execution.succeeded', { sessionID: 'a' })
    o.look()
    expect(o.get('a').waitingSince).toBe(since)
    expect(o.get('a').recent.filter((r) => r.text.startsWith('permission asked')).length).toBe(1)
  })
  test('lost events: the next look ends what is over and shows what is there', () => {
    const o = office()
    o.open('a')
    turn(o, 'a', '')
    o.ev('session.created', { sessionID: 'k', parentID: 'a', agent: 'explore', title: 'Look' })
    o.ev('session.execution.started', { sessionID: 'k' })
    o.ev('permission.asked', { sessionID: 'a', id: 'p', action: 'shell' })
    o.keep('permission.replied', { sessionID: 'a', requestID: 'p' })
    o.look()
    expect(statusOf(o.get('a'))).toBe('working')
    o.keep('session.execution.succeeded', { sessionID: 'k' })
    o.look()
    expect(o.get('a').agents.size).toBe(0)
    o.ev('permission.asked', { sessionID: 'a', id: 'q', action: 'shell' })
    o.busy.delete('a') // the list keeps its line: OpenCode reads it again only when the session is opened
    o.look()
    expect(statusOf(o.get('a'))).toBe('idle')
    expect(o.look()).toEqual([])
    o.keep('session.execution.started', { sessionID: 'a' })
    o.lists.asks.delete('a')
    o.look()
    expect(statusOf(o.get('a'))).toBe('working')
  })
  test('a subagent that is there but has not started yet stays', () => {
    const o = office()
    o.open('a')
    turn(o, 'a', '')
    o.ev('session.created', { sessionID: 'k', parentID: 'a', agent: 'explore', title: 'Look' })
    expect(o.look()).toEqual([])
    expect(o.kinds(o.ev('session.execution.started', { sessionID: 'k' }))).toEqual([])
    expect([...o.get('a').agents.keys()]).toEqual(['k'])
  })
  test('and one that never starts goes with the main turn', () => {
    const o = office()
    o.open('a')
    turn(o, 'a', '')
    o.ev('session.created', { sessionID: 'k', parentID: 'a' })
    o.ev('session.execution.succeeded', { sessionID: 'a' })
    o.look()
    expect(o.get('a').agents.size).toBe(0)
  })
  test('a question answered during a cut: its call ends too', () => {
    const o = office()
    o.open('a')
    turn(o, 'a', '')
    o.ev('session.tool.input.started', { sessionID: 'a', id: 'call', name: 'question' })
    o.ev('form.created', { form: { id: 'f', sessionID: 'a' } })
    expect(o.look()).toEqual([])
    o.keep('form.replied', { sessionID: 'a', id: 'f' })
    o.look()
    expect([statusOf(o.get('a')), o.get('a').tool]).toEqual(['working', undefined])
  })
  test('a wait whose turn was never seen ends as well', () => {
    const o = office()
    o.open('a')
    o.keep('session.execution.started', { sessionID: 'a' })
    o.ev('permission.asked', { sessionID: 'a', id: 'p', action: 'shell' })
    o.keep('session.execution.succeeded', { sessionID: 'a' })
    o.look()
    expect(statusOf(o.get('a'))).toBe('idle')
    expect(o.look()).toEqual([])
  })
  test('a permission to ask a question is a permission: it does not come and go', () => {
    const o = office()
    o.open('a')
    turn(o, 'a', '')
    o.lists.forms.set('a', [])
    o.ev('permission.asked', { sessionID: 'a', id: 'p', action: 'question' })
    expect(o.look()).toEqual([])
    expect(o.look()).toEqual([])
    expect(statusOf(o.get('a'))).toBe('waiting_perm')
  })
  test('an OpenCode that does not tell the status: the events decide', () => {
    const o = office({ running: () => undefined, asks: () => undefined, forms: () => undefined })
    o.open('a')
    turn(o, 'a', '')
    o.ev('permission.asked', { sessionID: 'a', id: 'p', action: 'shell' })
    o.look()
    expect(statusOf(o.get('a'))).toBe('waiting_perm')
  })
  test('back to a model without an effort: the old one goes', () => {
    const o = office()
    o.open('a')
    o.sessions.get('a').model = { ...MODEL, variant: 'default' }
    o.look()
    expect(o.get('a').effort).toBeUndefined()
  })
  test('an interrupted turn leaves no tool, no wait', () => {
    const o = office()
    o.open('a')
    turn(o, 'a', '')
    o.ev('session.tool.input.started', { sessionID: 'a', id: 'c', name: 'question' })
    o.ev('form.created', { form: { id: 'f', sessionID: 'a' } })
    expect(statusOf(o.get('a'))).toBe('waiting_perm')
    o.ev('session.execution.interrupted', { sessionID: 'a' })
    const s = o.get('a')
    expect([statusOf(s), s.tool, s.pendingPerms.size]).toEqual(['idle', undefined, 0])
  })
  test('a failed tool raises the flag', () => {
    const o = office()
    o.open('a')
    turn(o, 'a', '')
    o.ev('session.tool.input.started', { sessionID: 'a', id: 'c', name: 'shell' })
    o.ev('session.tool.failed', { sessionID: 'a', id: 'c', error: {} })
    expect(o.get('a').failedAt).not.toBeNull()
  })
  test('a heartbeat alone gives a new daemon the state', () => {
    const o = office()
    o.open('a')
    turn(o, 'a', '')
    o.ev('session.step.ended', { sessionID: 'a', tokens: { input: 10, output: 5, reasoning: 1, cache: { read: 100, write: 4 } } })
    o.ev('session.created', { sessionID: 'k', parentID: 'a', agent: 'explore', title: 'Look' })
    o.ev('session.tool.input.started', { sessionID: 'k', id: 'c', name: 'read' })
    o.ev('session.tool.input.started', { sessionID: 'a', id: 'q', name: 'question' })
    o.ev('permission.asked', { sessionID: 'a', id: 'p', action: 'shell' })
    const fresh = emptyState()
    for (const e of o.beat()) reduce(fresh, e, 1)
    const s = [...fresh.sessions.values()][0] as Session
    expect({ tools: [...s.tools], shown: s.tool, t: s.turnActive, c: s.ctxTokens, w: s.ctxWindow, cost: s.cost, r: s.repo, m: s.model, p: [...s.pendingPerms], a: [...s.agents.values()].map((x) => [x.type, x.desc, x.tool]) })
      .toEqual({ tools: [['q', 'question']], shown: 'question', t: true, c: 120, w: 1_000_000, cost: 0.5, r: 'app', m: MODEL.id, p: ['p'], a: [['explore', 'Look', 'read']] })
  })
  test('odd shapes say nothing and throw nothing', () => {
    const o = office()
    o.open('a')
    for (const e of [null, 3, 'x', {}, { type: 'form.created' }, { type: 'form.created', data: { form: 3 } }, { type: 'permission.asked', data: { sessionID: 'a' } }, { type: 'session.tool.success', data: { sessionID: 'a', id: 'never' } }]) expect(o.t.event(e)).toEqual([])
    o.sessions.set('a', { model: 3, location: null })
    expect(o.t.look()).toEqual([])
    expect(o.t.beat()).toEqual([])
  })
  test('a session that is its own ancestor does not hang', () => {
    const o = office()
    o.add('x', { parentID: 'y' })
    o.add('y', { parentID: 'x' })
    o.at.screen = 'x'
    expect(() => o.t.look()).not.toThrow()
  })
})

describe('the recordings', () => {
  const ids = (rec: string) => [...new Set(LINES.filter((l) => l.rec === rec).map((l) => (l.data.sessionID ?? l.data.form.sessionID) as string))]
  const play = (rec: string, id: string, stop: (l: Line) => boolean = () => false) => {
    const o = office()
    for (const x of ids(rec)) o.add(x, LINES.find((l) => l.type === 'session.created' && l.data.sessionID === x && l.data.parentID) ? { parentID: id } : {})
    o.open(id)
    for (const l of LINES.filter((x) => x.rec === rec)) {
      o.ev(l.type, l.data)
      if (stop(l)) break
    }
    return o
  }
  test('two terminals on one server: each tells its own session only', () => {
    const [b, a] = ids('two terminals') as [string, string]
    for (const id of [a, b]) {
      const o = play('two terminals', id)
      expect(new Set(o.sent.map((e) => e.sid))).toEqual(new Set([id]))
      expect(statusOf(o.get(id))).toBe('idle')
    }
    expect(statusOf(play('two terminals', b, (l) => l.type === 'permission.asked').get(b))).toBe('waiting_perm')
    const asked = play('two terminals', a, (l) => l.type === 'form.created').get(a)
    expect([statusOf(asked), asked.tool]).toEqual(['waiting_perm', 'question'])
  })
  test('a subagent in the background', () => {
    const [root, child] = ids('background subagent') as [string, string]
    const mid = play('background subagent', root, (l) => l.type === 'session.execution.succeeded' && l.data.sessionID === root)
    expect([statusOf(mid.get(root)), [...mid.get(root).agents.keys()]]).toEqual(['idle', [child]])
    const o = play('background subagent', root)
    expect([o.get(root).agents.size, o.get(root).turns, o.get(root).ctxTokens > 5000]).toEqual([0, 2, true])
  })
  test('a refused permission', () => {
    const [id] = ids('refused permission') as [string]
    const o = play('refused permission', id)
    expect(o.sent).toContainEqual(expect.objectContaining({ kind: 'perm', phase: 'settled', denied: true }))
    expect(o.sent).toContainEqual(expect.objectContaining({ kind: 'tool', phase: 'end', ok: false }))
    expect(statusOf(o.get(id))).toBe('idle')
  })
})

test('privacy: nothing but the named fields gets out, and the texts are redacted', () => {
  const CANARY = 'CANARY-7f3a91'
  const SENT = new Set(['sessionID', 'id', 'parentID', 'agent', 'name', 'title', 'action', 'requestID', 'type'])
  const taint = (v: any): any => (v !== null && typeof v === 'object' && !Array.isArray(v) ? { ...Object.fromEntries(Object.entries(v).map(([k, x]) => [k, typeof x === 'string' && !SENT.has(k) ? CANARY : taint(x)])), text: CANARY, prompt: CANARY, input: typeof v.input === 'number' ? v.input : { command: CANARY }, content: [CANARY], error: { message: CANARY }, resources: [CANARY], answer: { q: CANARY } } : v)
  let n = 0
  for (const id of new Set(LINES.map((l) => l.data.sessionID as string).filter(Boolean))) {
    const o = office()
    o.add(id, { messages: [CANARY], summary: CANARY, title: 'key sk-abcdefghijklmnopqrstuv in /home/someone/x' })
    o.open(id)
    for (const l of LINES) o.ev(l.type, taint(l.data))
    o.beat()
    const text = JSON.stringify(o.sent)
    n += o.sent.length
    expect(text).not.toContain(CANARY)
    expect(text).not.toContain('sk-abc')
    expect(text).not.toContain('someone')
    expect(text).not.toContain('/w/app')
  }
  expect(n).toBeGreaterThan(50)
})

describe('the plugin', () => {
  test('one post at a time, in order, a failure drops its batch only', async () => {
    const got: number[][] = []
    let live = 0
    const push = sender(async (b) => {
      expect(++live).toBe(1)
      await Bun.sleep(5)
      live--
      got.push(b.map((e) => e.seq))
      if (got.length === 1) throw new Error('down')
    })
    const e = (seq: number) => ({ seq }) as WireEvent
    void push([e(1)])
    void push([e(2)])
    await push([e(3), e(4)])
    expect(got).toEqual([[1], [2, 3, 4]])
    await push([e(5)])
    expect(got.at(-1)).toEqual([5])
  })
  test('an OpenCode whose API is not the one we know: no throw', async () => {
    const stop = plugin.setup({ data: { listen: () => () => { throw new Error('gone') } } })
    await stop()
  })
  test('built and linked: one file that loads, the port and the token path, no token', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'os-oc-'))
    const out = join(dir, 'a b', 'opencode')
    const r = Bun.spawnSync(['bash', join(ROOT, 'scripts/opencode-plugin.sh'), process.execPath, ROOT, out, '7999', '/c "dir"/token'])
    expect(r.exitCode).toBe(0)
    expect(JSON.parse(readFileSync(join(out, 'config.json'), 'utf8'))).toEqual({ port: 7999, tokenFile: '/c "dir"/token' })
    const link = join(dir, 'conf', 'plugins', 'openspace')
    const run = (to: string, l: string) => Bun.spawnSync(['bash', join(ROOT, 'scripts/link-plugin.sh'), to, l]).exitCode
    expect(run(out, link)).toBe(0)
    expect(run(out, link)).toBe(0) // again: still the link, not one inside it
    expect(readlinkSync(link)).toBe(out)
    const m = await import(join(link, 'tui.js'))
    expect([m.default.id, typeof m.default.setup]).toEqual(['openspace', 'function'])
    symlinkSync('/nowhere', join(dir, 'dead'))
    expect(run(out, join(dir, 'dead'))).toBe(0)
    mkdirSync(join(dir, 'mine'))
    expect(run(out, join(dir, 'mine'))).toBe(1)
    expect(Bun.spawnSync(['ls', '-A', join(dir, 'mine')]).stdout.toString()).toBe('')
  })
})
