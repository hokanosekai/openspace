// The state on disk, so a restarted daemon shows the same office. A cache of what the page shows: anything wrong in it is dropped, never repaired.
import { chmodSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'

import { isAgentKind } from '../shared/agents'
import { HALL_SEATS, MAX_SESSIONS, PID_MAX, SEATS, effortOf, limitsOf, modeOf, type AgentView } from '../shared/wire'
import { repoKey } from './floors'
import { busy, CAP, emptyState, keyOf, noEffects, RECENT, relayout, syncTool, waits, type Session, type State } from './reduce'

const VERSION = 1
export const MAX_FILE = 4 * 1024 * 1024
export const SHORT_STOP_MS = 60_000 // a quiet agent keeps its turn across a stop shorter than this
const TEXT_MAX = 600 // UTF-16 units: over the longest text the reducer makes

// What tells that a pid is still the same process: the boot, and the start time of the process in it. null when /proc does not say.
export type Sys = { boot: () => string | null; startOf: (pid: number) => number | null }

// Field 22 of /proc/<pid>/stat. The second field is the program name in brackets, which can hold spaces and brackets: the count starts after the last one.
export function startTimeOf(stat: string): number | null {
  const n = Number(stat.slice(stat.lastIndexOf(')') + 1).trim().split(/\s+/)[19])
  return Number.isSafeInteger(n) && n > 0 ? n : null
}

const read = (path: string): string | null => {
  try {
    return readFileSync(path, 'utf8')
  } catch {
    return null
  }
}
export const procSys: Sys = {
  boot: () => read('/proc/sys/kernel/random/boot_id')?.trim() || null,
  startOf: (pid) => {
    const stat = read(`/proc/${pid}/stat`)
    return stat === null ? null : startTimeOf(stat)
  },
}

// The place on the floors and the shown tool are worked out again at load. Only Claude Code has an epoch: NaN is not JSON.
function pack(s: Session, start: number): Record<string, unknown> {
  const { key: _key, floor: _floor, floorKey: _floorKey, tool: _tool, epoch, lastSeq, agents, tools, pendingPerms, ...rest } = s
  return { ...rest, ...(s.agent === 'claude-code' ? { epoch, lastSeq } : {}), agents: [...agents.values()], tools: [...tools], pendingPerms: [...pendingPerms], start }
}

// Throws when the disk refuses. false: this machine has no /proc, nothing is written.
export function save(file: string, state: State, now: number, sys: Sys = procSys): boolean {
  const boot = sys.boot()
  if (boot === null) return false
  const sessions = [...state.sessions.values()].flatMap((s) => {
    const start = sys.startOf(s.pid)
    return start === null ? [] : [pack(s, start)]
  })
  const tmp = `${file}.tmp`
  rmSync(tmp, { force: true }) // left by a crash
  try {
    writeFileSync(tmp, JSON.stringify({ v: VERSION, boot, savedAt: now, nextId: state.nextId, floorBorn: [...state.floorBorn], sessions }), { mode: 0o600, flag: 'wx' })
    chmodSync(tmp, 0o600)
    renameSync(tmp, file)
  } catch (err) {
    rmSync(tmp, { force: true })
    throw err
  }
  return true
}

class Bad extends Error {}
const need = <T>(v: T | undefined | false): T => {
  if (v === undefined || v === false) throw new Bad()
  return v
}
type Obj = Record<string, unknown>
const obj = (v: unknown): Obj => need(typeof v === 'object' && v !== null && !Array.isArray(v) && (v as Obj))
const str = (v: unknown): string => {
  if (typeof v !== 'string' || v.length > TEXT_MAX) throw new Bad()
  return v
}
const bool = (v: unknown): boolean => {
  if (typeof v !== 'boolean') throw new Bad()
  return v
}
const num = (v: unknown): number => {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) throw new Bad()
  return v
}
const int = (v: unknown): number => {
  if (!Number.isSafeInteger(v)) throw new Bad()
  return num(v)
}
const orNull = <T>(v: unknown, f: (v: unknown) => T): T | null => (v === null ? null : f(v))
const list = <T>(v: unknown, max: number, f: (v: unknown) => T): T[] => {
  if (!Array.isArray(v) || v.length > max) throw new Bad()
  return v.map(f)
}
const pair = <T>(v: unknown, f: (v: unknown) => T): [string, T] => {
  if (!Array.isArray(v) || v.length !== 2) throw new Bad()
  return [str(v[0]), f(v[1])]
}

function agentOf(v: unknown): AgentView {
  const o = obj(v)
  return { id: str(o.id), type: str(o.type), desc: str(o.desc), ...(o.tool === undefined ? {} : { tool: str(o.tool) }), ...(o.task === undefined ? {} : { task: str(o.task) }), startedAt: num(o.startedAt) }
}

// One saved session, every field checked. Throws Bad.
function unpack(v: unknown, sys: Sys): Session {
  const o = obj(v)
  const agent = need(isAgentKind(o.agent) ? o.agent : undefined)
  const claude = agent === 'claude-code'
  const id = int(o.id), pid = int(o.pid), sid = str(o.sid)
  if (pid === 0 || pid > PID_MAX || (claude ? id !== pid : id <= PID_MAX || sid === '')) throw new Bad()
  if (sys.startOf(pid) !== int(o.start)) throw new Bad() // gone, or another program has the pid now
  const limits = limitsOf(o.limits)
  if (!Array.isArray(o.limits) || limits.length !== o.limits.length) throw new Bad()
  const s: Session = {
    id, pid, agent, key: claude ? null : keyOf(agent, sid), sid,
    epoch: claude ? int(o.epoch) : Number.NaN, lastSeq: claude ? int(o.lastSeq) : -1,
    label: str(o.label), cwdName: str(o.cwdName), repo: str(o.repo), displayName: str(o.displayName), named: bool(o.named),
    model: str(o.model), seat: orNull(o.seat, int), floor: 0, floorKey: '', placed: bool(o.placed), arrivedAt: num(o.arrivedAt), idleSince: num(o.idleSince), failedAt: orNull(o.failedAt, num),
    agents: new Map(list(o.agents, CAP, agentOf).map((a) => [a.id, a])), tools: new Map(list(o.tools, CAP, (x) => pair(x, str))),
    ctxTokens: num(o.ctxTokens), ctxWindow: num(o.ctxWindow), cost: num(o.cost),
    pendingPerms: new Set(list(o.pendingPerms, CAP, str)), waitingSince: orNull(o.waitingSince, num), turnActive: bool(o.turnActive),
    stale: bool(o.stale), staleSince: orNull(o.staleSince, num), lastSeen: num(o.lastSeen),
    recent: list(o.recent, RECENT, (x) => { const r = obj(x); return { at: num(r.at), text: str(r.text) } }),
    limits, limitsAt: num(o.limitsAt), title: str(o.title), branch: str(o.branch),
    ...(o.effort === undefined ? {} : { effort: need(effortOf(o.effort)) }), ...(o.mode === undefined ? {} : { mode: need(modeOf(o.mode)) }),
    turnStartedAt: orNull(o.turnStartedAt, num), turns: int(o.turns), toolCalls: int(o.toolCalls),
  }
  if (s.stale !== (s.staleSince !== null)) throw new Bad()
  syncTool(s)
  // relayout takes the desk of a session whose floor key changed: it must find the one it had
  s.floorKey = repoKey(s)
  return s
}

// The daemon was not listening: the sessions were not silent. The quota reading did get older.
function skipDown(s: Session, down: number, now: number): void {
  s.lastSeen += down
  if (s.staleSince !== null) s.staleSince += down
  // Claude Code tells all of it again in its next heartbeat. The others have none, so after a long stop nobody knows.
  if (s.agent === 'claude-code' || down < SHORT_STOP_MS) return
  if (busy(s)) s.idleSince = now
  s.turnActive = false
  s.turnStartedAt = null
  s.failedAt = null
  s.waitingSince = null
  s.pendingPerms.clear()
  s.agents.clear()
  s.tools.clear()
  syncTool(s)
}

const attempt = <T>(f: () => T): T | null => {
  try {
    return f()
  } catch {
    return null
  }
}

// The saved office, less what is wrong or gone; empty when the file cannot be used.
export function load(file: string, now: number, sys: Sys = procSys): State {
  const state = emptyState()
  const root = attempt(() => (statSync(file).size > MAX_FILE ? null : obj(JSON.parse(readFileSync(file, 'utf8')))))
  const boot = sys.boot()
  if (root === null || root.v !== VERSION || boot === null || root.boot !== boot || !Array.isArray(root.sessions)) return state
  const savedAt = attempt(() => num(root.savedAt))
  if (savedAt === null) return state
  const down = Math.max(0, now - savedAt) // never back in time when the clock was changed
  const seats = new Set<string>()
  for (const x of root.sessions) {
    if (state.sessions.size >= MAX_SESSIONS) break
    const s = attempt(() => unpack(x, sys))
    if (s === null || state.sessions.has(s.id) || (s.key !== null && state.byKey.has(s.key))) continue
    if (s.seat !== null) {
      const desk = `${s.seat}:${s.floorKey}`
      if (s.seat >= (s.floorKey === '' ? HALL_SEATS : SEATS) || seats.has(desk)) s.seat = null
      else seats.add(desk)
    }
    s.waitingSince = waits(s) ? (s.waitingSince ?? now) : null // what counts as a wait can change with a version
    skipDown(s, down, now)
    state.sessions.set(s.id, s)
    if (s.key !== null) state.byKey.set(s.key, s.id)
    state.nextId = Math.max(state.nextId, s.id + 1)
  }
  state.nextId = Math.max(state.nextId, attempt(() => int(root.nextId)) ?? 0)
  for (const x of Array.isArray(root.floorBorn) ? root.floorBorn : []) {
    const b = attempt(() => pair(x, num))
    if (b) state.floorBorn.set(...b)
  }
  relayout(state, noEffects())
  return state
}
