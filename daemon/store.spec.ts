import { afterAll, beforeEach, describe, expect, test } from 'bun:test'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { PID_MAX, type Body, type WireEvent } from '../shared/wire'
import { emptyState, reduce, view, type State } from './reduce'
import { startServer } from './server'
import { load, MAX_FILE, procSys, save, startTimeOf, type Sys, SHORT_STOP_MS } from './store'
import { pageSecret } from './token'

const T = 1_800_000_000_000
const dirs: string[] = []
const tmp = (): string => {
  const d = mkdtempSync(join(tmpdir(), 'os-store-'))
  dirs.push(d)
  return d
}
let file = ''
beforeEach(() => { file = join(tmp(), 'state.json') })
afterAll(() => { for (const d of dirs) rmSync(d, { recursive: true, force: true }) })

const sys: Sys = { boot: () => 'boot-1', startOf: (pid) => pid * 10 }
let seq = 0
const ev = (body: Body, over: Partial<WireEvent> = {}): WireEvent => ({ pid: 42, sid: 's1', epoch: 7, seq: seq++, ...body, ...over } as WireEvent)
const feed = (st: State, now: number, ...es: WireEvent[]) => { for (const e of es) reduce(st, e, now) }
const cx = (sid: string, body: Body, over: Partial<WireEvent> = {}) => ev(body, { agent: 'codex', pid: 900, sid, epoch: 0, seq: 0, ...over })
const views = (st: State) => [...st.sessions.values()].map(view)

// Two Claude Code sessions (one busy with everything on) and three Codex ones behind one process, two of them on one repo.
function office(): State {
  const st = emptyState()
  feed(st, T,
    ev({ kind: 'session', cwdName: 'app', repo: 'mono', model: 'opus', title: 'Fix the lift', branch: 'main', effort: 'high', mode: 'plan', limits: [{ kind: 'five_hour', pct: 40, resetsAt: T + 1000 }] }),
    ev({ kind: 'turn', phase: 'start' }),
    ev({ kind: 'step', ctxTokens: 1000, ctxWindow: 200_000 }),
    ev({ kind: 'agent', phase: 'start', agentId: 'a1', type: 'Explore', desc: 'find' }),
    ev({ kind: 'agent', phase: 'task', agentId: 'a1', text: 'reading' }),
    ev({ kind: 'tool', phase: 'start', id: 't1', tool: 'Read' }),
    ev({ kind: 'tool', phase: 'start', id: 't2', tool: 'Bash' }),
    ev({ kind: 'perm', phase: 'ask', id: 'p1', tool: 'Bash' }),
    ev({ kind: 'session', cwdName: '', repo: '' }, { pid: 43, sid: 's2' }),
    cx('c1', { kind: 'session', cwdName: 'web', repo: 'web' }),
    cx('c2', { kind: 'session', cwdName: 'mono', repo: 'mono' }),
    cx('c3', { kind: 'session', cwdName: 'web', repo: 'web' }),
    cx('c3', { kind: 'turn', phase: 'start' }),
    cx('c3', { kind: 'perm', phase: 'ask', id: 'p9', tool: 'Bash' }),
    cx('c3', { kind: 'agent', phase: 'start', agentId: 'b1', type: 'worker', desc: '' }),
  )
  return st
}
// Saves an office, lets the test change the file, loads it.
const edit = (st: State, f: (root: any) => void): void => {
  save(file, st, T, sys)
  const root = JSON.parse(readFileSync(file, 'utf8'))
  f(root)
  writeFileSync(file, JSON.stringify(root))
}

describe('save and load', () => {
  test('the same office comes back, view for view', () => {
    const st = office()
    expect(save(file, st, T, sys)).toBe(true)
    const back = load(file, T, sys)
    expect(views(back)).toEqual(views(st))
    expect(back.nextId).toBe(st.nextId)
    expect(back.byKey).toEqual(st.byKey)
    expect(back.floorBorn).toEqual(st.floorBorn)
  })
  test('the file is 0600 and no temporary file is left', () => {
    writeFileSync(`${file}.tmp`, 'left by a crash', { mode: 0o644 })
    save(file, office(), T, sys)
    expect(statSync(file).mode & 0o777).toBe(0o600)
    expect(readdirSync(join(file, '..'))).toEqual(['state.json'])
  })
  test('a gap between desks is kept', () => {
    const st = emptyState()
    for (const pid of [50, 51, 52]) feed(st, T, ev({ kind: 'session', cwdName: 'app', repo: 'app' }, { pid, sid: `s${pid}` }))
    feed(st, T, ev({ kind: 'bye', reason: 'exit' }, { pid: 51, sid: 's51' }))
    save(file, st, T, sys)
    expect(views(load(file, T, sys)).map((s) => s.seat)).toEqual([0, 2])
  })
  test('Codex sessions behind one process: their next event makes no double, a new one gets a new id', () => {
    const st = office()
    save(file, st, T, sys)
    const back = load(file, T, sys)
    const before = views(back)
    feed(back, T, cx('c1', { kind: 'turn', phase: 'start' }), cx('c2', { kind: 'turn', phase: 'start' }))
    expect(views(back).map((s) => [s.id, s.seat, s.floor])).toEqual(before.map((s) => [s.id, s.seat, s.floor]))
    feed(back, T, cx('c4', { kind: 'session', cwdName: 'web', repo: 'web' }))
    expect(back.sessions.size).toBe(before.length + 1)
    expect(back.byKey.get('codex:c4')).toBe(PID_MAX + 4)
  })
  test('a late event of the same load is still dropped, the next one is taken', () => {
    const st = emptyState()
    feed(st, T, ev({ kind: 'session', cwdName: 'a' }, { seq: 5 }))
    save(file, st, T, sys)
    const back = load(file, T, sys)
    feed(back, T, ev({ kind: 'turn', phase: 'start' }, { seq: 5 }), ev({ kind: 'turn', phase: 'start' }, { seq: 900, epoch: 6 }))
    expect(back.sessions.get(42)!.turnActive).toBe(false)
    feed(back, T, ev({ kind: 'turn', phase: 'start' }, { seq: 6 }))
    expect(back.sessions.get(42)!.turnActive).toBe(true)
  })
  test('without /proc nothing is written', () => {
    expect(save(file, office(), T, { ...sys, boot: () => null })).toBe(false)
    expect(existsSync(file)).toBe(false)
  })
})

describe('a file that cannot be used', () => {
  const empty = () => expect(load(file, T, sys).sessions.size).toBe(0)
  test('missing', empty)
  test('another version', () => { edit(office(), (r) => { r.v = 2 }); empty() })
  test('another boot', () => { edit(office(), (r) => { r.boot = 'boot-0' }); empty() })
  test('no time', () => { edit(office(), (r) => { delete r.savedAt }); empty() })
  test('cut in the middle', () => {
    save(file, office(), T, sys)
    const text = readFileSync(file, 'utf8')
    writeFileSync(file, text.slice(0, text.length / 2))
    empty()
  })
  test('not an object, or no list of sessions', () => {
    for (const t of ['null', '[]', '3', '{}']) { writeFileSync(file, t); empty() }
  })
  test('too big', () => { edit(office(), (r) => { r.pad = 'x'.repeat(MAX_FILE) }); empty() })
})

describe('a session that cannot be used is dropped alone', () => {
  const rest = (f: (root: any) => void, on: Sys = sys) => {
    edit(office(), f)
    return [...load(file, T, on).sessions.values()].map((s) => s.sid)
  }
  test('its process is gone', () => {
    expect(rest(() => {}, { ...sys, startOf: (p) => (p === 42 ? null : p * 10) })).toEqual(['s2', 'c1', 'c2', 'c3'])
  })
  test('its pid belongs to another process now', () => {
    expect(rest(() => {}, { ...sys, startOf: (p) => (p === 900 ? 1 : p * 10) })).toEqual(['s1', 's2'])
  })
  const bad: [string, (s: any) => void][] = [
    ['a text that is a number', (s) => { s.title = 3 }],
    ['a text without end', (s) => { s.title = 'x'.repeat(5000) }],
    ['a missing field', (s) => { delete s.turns }],
    ['a negative time', (s) => { s.lastSeen = -1 }],
    ['an agent id that is not one', (s) => { s.agent = 'Not one' }],
    ['an unknown effort', (s) => { s.effort = 'huge' }],
    ['an id that is not its pid', (s) => { s.id = 44 }],
    ['no epoch', (s) => { s.epoch = null }],
    ['a bad subagent', (s) => { s.agents = [{}] }],
    ['a bad quota', (s) => { s.limits = [{ kind: 'year', pct: 1 }] }],
  ]
  for (const [name, f] of bad) test(name, () => expect(rest((r) => f(r.sessions[0]))).toEqual(['s2', 'c1', 'c2', 'c3']))
  test('a second session with the same id, or the same key', () => {
    expect(rest((r) => { r.sessions[1] = { ...r.sessions[0], sid: 'twin' } })).toEqual(['s1', 'c1', 'c2', 'c3'])
    expect(rest((r) => { r.sessions[4].sid = 'c1' })).toEqual(['s1', 's2', 'c1', 'c2'])
  })
  test('a wait without its time starts now, a time without a wait goes', () => {
    edit(office(), (r) => { r.sessions[0].waitingSince = null; r.sessions[1].waitingSince = T })
    const back = load(file, T + 5, sys)
    expect([back.sessions.get(42)!.waitingSince, back.sessions.get(43)!.waitingSince]).toEqual([T + 5, null])
  })
  test('nextId is never under an id in use', () => {
    edit(office(), (r) => { r.nextId = 3 })
    expect(load(file, T, sys).nextId).toBe(PID_MAX + 4)
  })
  test('a taken desk, or one that does not exist: the session stays and gets a free one', () => {
    const st = office()
    edit(st, (r) => { r.sessions[4].seat = r.sessions[2].seat; r.sessions[1].seat = 99 })
    const back = load(file, T, sys)
    expect(back.sessions.size).toBe(5)
    expect(views(back).map((s) => s.seat)).toEqual(views(st).map((s) => s.seat))
  })
})

describe('time spent down', () => {
  const after = (down: number) => {
    save(file, office(), T, sys)
    const st = load(file, T + down, sys)
    return { claude: st.sessions.get(42)!, codex: st.sessions.get(PID_MAX + 3)!, quiet: st.sessions.get(PID_MAX + 1)! }
  }
  test('10 s: silence does not count, Codex stays busy, the quota reading got older', () => {
    const { claude, codex } = after(10_000)
    expect([claude.lastSeen, codex.lastSeen]).toEqual([T + 10_000, T + 10_000])
    expect(claude.limitsAt).toBe(T)
    expect([codex.turnActive, codex.pendingPerms.size, codex.agents.size, codex.waitingSince]).toEqual([true, 1, 1, T])
  })
  test('1 h: Codex comes back idle from now, Claude Code waits for its heartbeat', () => {
    const H = 3_600_000
    const { claude, codex, quiet } = after(H)
    expect([codex.turnActive, codex.turnStartedAt, codex.pendingPerms.size, codex.agents.size, codex.waitingSince, codex.idleSince]).toEqual([false, null, 0, 0, null, T + H])
    expect(quiet.idleSince).toBe(T) // it was idle already
    expect(claude.turnActive).toBe(true)
    expect(claude.tool).toBe('Bash')
  })
  test('a clock set back moves nothing', () => {
    const { claude } = after(-3_600_000)
    expect(claude.lastSeen).toBe(T)
  })
  test('a stale session does not get closer to the door', () => {
    const st = office()
    const s = st.sessions.get(43)!
    s.stale = true
    s.staleSince = T - 5000
    save(file, st, T, sys)
    expect(load(file, T + 20_000, sys).sessions.get(43)!.staleSince).toBe(T + 15_000)
  })
})

describe('process start time', () => {
  const tail = (start: string) => ['S', ...Array.from({ length: 18 }, (_, i) => String(i)), start, '1', '2'].join(' ')
  test('field 22, whatever the program name holds', () => {
    expect(startTimeOf(`42 (bun) ${tail('777')}`)).toBe(777)
    expect(startTimeOf(`42 (a b) c) ${tail('777')}\n`)).toBe(777)
    expect(startTimeOf('42 (bun) S 1')).toBe(null)
    expect(startTimeOf('')).toBe(null)
  })
  test.if(process.platform === 'linux')('of a real process', () => {
    expect(procSys.boot()).toMatch(/^[0-9a-f-]{36}$/)
    expect(procSys.startOf(process.pid)).toBeGreaterThan(0)
    expect(procSys.startOf(PID_MAX + 1)).toBe(null)
  })
})

describe('the server', () => {
  const token = 'b'.repeat(64)
  const start = (store?: string) => startServer({ port: 0, token, publicDir: tmp(), alive: () => true, sweepMs: 60_000, pingMs: 60_000, saveMs: 20, store, sys })
  const post = (srv: ReturnType<typeof startServer>, ...es: WireEvent[]) => fetch(`http://127.0.0.1:${srv.server.port}/ingest`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Openspace-Token': token }, body: JSON.stringify(es) })
  test('writes after a change, and not without one', async () => {
    const srv = start(file)
    try {
      await Bun.sleep(80)
      expect(existsSync(file)).toBe(false)
      await post(srv, ev({ kind: 'session', cwdName: 'app' }))
      for (let i = 0; i < 100 && !existsSync(file); i++) await Bun.sleep(10)
      expect(existsSync(file)).toBe(true)
    } finally {
      srv.stop()
    }
  })
  test('a failed write breaks nothing', async () => {
    const srv = start(join(file, 'no', 'such', 'folder'))
    const log = console.error
    const lines: unknown[] = []
    console.error = (x: unknown) => { lines.push(x) }
    try {
      await post(srv, ev({ kind: 'session', cwdName: 'app' }))
      await Bun.sleep(60)
      expect((await post(srv, ev({ kind: 'turn', phase: 'start' }))).status).toBe(204)
      await Bun.sleep(60)
      expect(lines.length).toBe(1)
    } finally {
      srv.stop()
      console.error = log
    }
  })
})

test.if(process.platform === 'linux')('a real daemon: events, SIGTERM, start again, same office', async () => {
  const conf = tmp()
  const probe = Bun.serve({ port: 0, hostname: '127.0.0.1', fetch: () => new Response() })
  const port = probe.port
  await probe.stop(true)
  const url = `http://127.0.0.1:${port}`
  const run = async () => {
    const p = Bun.spawn([process.execPath, join(import.meta.dir, 'main.ts')], { env: { ...process.env, OPENSPACE_DIR: join(conf, 'openspace'), OPENSPACE_PORT: String(port) }, stdout: 'ignore', stderr: 'inherit' })
    for (let i = 0; i < 200; i++) {
      if (await fetch(url).then(() => true, () => false)) return p
      await Bun.sleep(25)
    }
    p.kill('SIGKILL')
    throw new Error('the daemon did not start')
  }
  let p = await run()
  try {
    const token = readFileSync(join(conf, 'openspace', 'token'), 'utf8').trim()
    const state = async () => (await fetch(`${url}/state`, { headers: { Cookie: `openspace=${pageSecret(token)}` } })).json()
    const me = { pid: process.pid }
    const events = [
      ev({ kind: 'session', cwdName: 'app', repo: 'app' }, me), ev({ kind: 'turn', phase: 'start' }, me), ev({ kind: 'perm', phase: 'ask', id: 'p', tool: 'Bash' }, me),
      cx('c1', { kind: 'session', cwdName: 'app', repo: 'app' }, me), cx('c2', { kind: 'session', cwdName: 'web', repo: 'web' }, me),
    ]
    expect((await fetch(`${url}/ingest`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Openspace-Token': token }, body: JSON.stringify(events) })).status).toBe(204)
    const before: any = await state()
    expect(before.sessions.length).toBe(3)
    p.kill('SIGTERM')
    expect(await p.exited).toBe(0)
    p = await run()
    expect(await state()).toEqual(before)
  } finally {
    p.kill('SIGKILL')
    await p.exited
  }
}, 20_000)

test('a long stop: an agent with a heartbeat keeps its question and its turn, the heartbeat then says what is left', () => {
  const st = emptyState()
  const oc = (body: Body) => ev(body, { agent: 'opencode', pid: 902, sid: 'o1', epoch: 0, seq: 0 })
  feed(st, T, oc({ kind: 'session', cwdName: 'app' }), oc({ kind: 'turn', phase: 'start' }), oc({ kind: 'tool', phase: 'start', id: 't', tool: 'question' }), oc({ kind: 'perm', phase: 'ask', id: 'f', tool: 'question' }))
  save(file, st, T, sys)
  const back = load(file, T + 10 * SHORT_STOP_MS, sys)
  expect(views(back)[0]).toMatchObject({ status: 'waiting_perm', tool: 'question', turnStartedAt: T })
  const hb = { kind: 'hb', agents: [], turnActive: true, pendingPerms: [], ctxTokens: 0, ctxWindow: 0, cost: 0, cwdName: 'app', model: '' } as const
  feed(back, T + 11 * SHORT_STOP_MS, oc({ ...hb, tools: [{ id: 'u', tool: 'shell' }] })) // answered during the stop
  expect(views(back)[0]).toMatchObject({ status: 'working', tool: 'shell' })
  feed(back, T + 12 * SHORT_STOP_MS, oc(hb))
  expect(views(back)[0]?.tool).toBe('shell') // a heartbeat without the list says nothing of it
})
