// The daemon's state and the deterministic fold of wire events into it (no I/O, the clock is an argument).
import { MAX_SESSIONS, HALL_SEATS, PID_MAX, SEATS, type AgentKind, type AgentView, type Details, type Effort, type Flight, type Limit, type Mode, type Patch, type RecentEvent, type SessionView, type Status, type WireEvent } from '../shared/wire'
import { agentRow } from '../shared/agents'
import { asking } from '../shared/tools'
import { floorFor, floorsOf, repoKey, type FloorSession } from './floors'

export type Session = {
  id: number // the daemon's identity: the pid for Claude Code, a number above PID_MAX for the other agents
  pid: number // the process the last hook saw: the session's own for Claude Code, the tool's host process for the others
  agent: AgentKind
  key: string | null // agent:sid for the other agents, null for Claude Code
  sid: string; epoch: number; lastSeq: number
  label: string; cwdName: string; repo: string; displayName: string; named: boolean
  model: string; seat: number | null; floor: number; floorKey: string; placed: boolean; arrivedAt: number; idleSince: number; failedAt: number | null
  agents: Map<string, AgentView>; tools: Map<string, string>; tool?: string
  ctxTokens: number; ctxWindow: number; cost: number
  pendingPerms: Set<string>; waitingSince: number | null // since when it waits for the user
  turnActive: boolean
  stale: boolean; staleSince: number | null; lastSeen: number
  recent: RecentEvent[]
  limits: Limit[]
  limitsAt: number
  title: string; branch: string; effort?: Effort; mode?: Mode
  turnStartedAt: number | null; turns: number; toolCalls: number
}
export type Outbound = { from: number; to: string; at: number }
export type State = { sessions: Map<number, Session>; byKey: Map<string, number>; nextId: number; outbound: Outbound[]; floorBorn: Map<string, number> }
export type Effects = { changed: Set<number>; removed: number[]; flights: Flight[] }

export const RECENT = 20
export const CAP = 50
export { MAX_SESSIONS }
export const PAIR_MS = 5000

export const emptyState = (): State => ({ sessions: new Map(), byKey: new Map(), nextId: PID_MAX + 1, outbound: [], floorBorn: new Map() })
export const noEffects = (): Effects => ({ changed: new Set(), removed: [], flights: [] })

// The session waits for the user: a permission is pending, or a tool that asks something runs (a question, a plan to approve).
export const waits = (s: Session): boolean => s.pendingPerms.size > 0 || [...s.tools.values()].some(asking)

export function statusOf(s: Session): Status {
  if (s.stale) return 'stale'
  if (waits(s)) return 'waiting_perm'
  if (s.turnActive) return 'working'
  return 'idle'
}

export function view(s: Session): SessionView {
  const status = statusOf(s)
  return {
    id: s.id, agent: s.agent, sid: s.sid, displayName: s.displayName, cwdName: s.cwdName, repo: s.repo, model: s.model, status, seat: s.seat, floor: s.floor,
    agents: [...s.agents.values()].map((a) => ({ ...a })), ...(s.tool ? { tool: s.tool } : {}),
    ctxTokens: s.ctxTokens, ctxWindow: s.ctxWindow, cost: s.cost, arrivedAt: s.arrivedAt,
    idleSince: status === 'idle' ? s.idleSince : null, lastToolFailedAt: s.failedAt, recent: [...s.recent],
    title: s.title, branch: s.branch, ...(s.effort ? { effort: s.effort } : {}), ...(s.mode ? { mode: s.mode } : {}), limits: s.limits.map((l) => ({ ...l })),
    turnStartedAt: s.turnActive ? s.turnStartedAt : null, turns: s.turns, toolCalls: s.toolCalls, waitingSince: s.waitingSince,
  }
}

export const busy = (s: Session): boolean => s.turnActive || waits(s)

// What the floors need of a session.
export const floorSession = (s: Session): FloorSession => ({ repo: s.repo, cwdName: s.cwdName, arrivedAt: s.arrivedAt, stale: s.stale })

// A new session takes the lowest free seat of its floor, so the islands fill in order; null when the floor is full. A leaving session leaves a gap: nobody moves to fill it.
export function seatFor(state: State, floor: number): number | null {
  const used = new Set<number>()
  for (const s of state.sessions.values()) if (s.seat !== null && s.floor === floor) used.add(s.seat)
  for (let i = 0; i < (floor === 0 ? HALL_SEATS : SEATS); i++) if (!used.has(i)) return i
  return null
}

function nameFor(state: State, base: string, self: number): string {
  const taken = new Set([...state.sessions.values()].filter((s) => s.id !== self).map((s) => s.displayName))
  if (!taken.has(base)) return base
  for (let n = 2; ; n++) if (!taken.has(`${base} #${n}`)) return `${base} #${n}`
}

export const keyOf = (agent: AgentKind, sid: string): string => `${agent}:${sid}`

function create(state: State, e: WireEvent, now: number): Session {
  const agent = e.agent ?? 'claude-code'
  const id = agent === 'claude-code' ? e.pid : state.nextId++
  const s: Session = {
    id, pid: e.pid, agent, key: agent === 'claude-code' ? null : keyOf(agent, e.sid), sid: '', epoch: Number.NaN, lastSeq: -1, label: '', cwdName: '', repo: '', displayName: '', named: false,
    model: '', seat: null, floor: 0, floorKey: '', placed: false, arrivedAt: now, idleSince: now, failedAt: null, agents: new Map(), tools: new Map(), ctxTokens: 0, ctxWindow: 0, cost: 0,
    pendingPerms: new Set(), waitingSince: null, turnActive: false, stale: false, staleSince: null, lastSeen: now, recent: [], limits: [], limitsAt: 0,
    title: '', branch: '', turnStartedAt: null, turns: 0, toolCalls: 0,
  }
  s.displayName = nameFor(state, agent === 'claude-code' ? `pid ${e.pid}` : agent, id)
  state.sessions.set(id, s)
  if (s.key !== null) state.byKey.set(s.key, id)
  return s
}

// Only a session or hb body comes here: the session is then placed, even with an empty identity (started from the home folder, it belongs to the hall).
// Before that it waits, so a repo session never takes a hall seat first. The display name is set once, from the first label or folder seen, and never recomputed. The repo is the mod's, else the folder.
function identify(state: State, s: Session, cwdName: string, label: string | undefined, repo?: string): void {
  s.placed = true
  // both sent, both empty: the session says it is in the home folder, so it leaves the floor it was on. A missing repo says nothing.
  if (cwdName === '' && repo === '') {
    s.cwdName = ''
    s.repo = ''
  }
  if (cwdName) s.cwdName = cwdName
  if (label !== undefined) s.label = label
  if (repo) s.repo = repo
  else if (!s.repo && cwdName) s.repo = cwdName
  if (!s.named && (s.label || s.cwdName)) {
    s.displayName = nameFor(state, s.label || s.cwdName, s.id)
    s.named = true
  }
}

// A missing field keeps the last value: a log read that found nothing must not blank the panel.
function describe(s: Session, e: Details & { limits?: Limit[] }, now: number): void {
  if (e.title !== undefined) s.title = e.title
  if (e.branch !== undefined) s.branch = e.branch
  if (e.effort !== undefined) s.effort = e.effort || undefined
  if (e.mode) s.mode = e.mode
  if (e.limits) {
    s.limits = e.limits
    s.limitsAt = now
  }
}

function note(s: Session, now: number, text: string): void {
  s.recent.unshift({ at: now, text })
  if (s.recent.length > RECENT) s.recent.length = RECENT
}

// The shown tool is the most recently started main-session call still running, a question first: the page tells it from a permission by this name.
export function syncTool(s: Session): void {
  let last: string | undefined
  for (const name of s.tools.values()) if (!asking(last) || asking(name)) last = name
  s.tool = last
}

function clearTools(s: Session): void {
  s.tools.clear()
  s.tool = undefined
}

function reseat(state: State, fx: Effects): void {
  const waiting = [...state.sessions.values()].filter((s) => s.placed && s.seat === null).sort((a, b) => a.arrivedAt - b.arrivedAt)
  for (const s of waiting) {
    const seat = seatFor(state, s.floor)
    if (seat === null) continue
    s.seat = seat
    fx.changed.add(s.id)
  }
}

// The floors follow the live session count at every change. A session whose repo changes drops its seat and takes one on its new floor; one whose floor only changes number (a lower floor dissolved) keeps its desk.
export function relayout(state: State, fx: Effects): void {
  const floors = floorsOf(state.sessions.values(), state.floorBorn)
  for (const s of state.sessions.values()) {
    const n = floorFor(floors, s)
    const key = repoKey(s)
    if (n === s.floor && key === s.floorKey) continue
    if (key !== s.floorKey) s.seat = null
    s.floor = n
    s.floorKey = key
    fx.changed.add(s.id)
  }
  reseat(state, fx)
}

export function remove(state: State, id: number, fx: Effects): void {
  const s = state.sessions.get(id)
  if (!s) return
  state.sessions.delete(id)
  if (s.key !== null) state.byKey.delete(s.key)
  state.outbound = state.outbound.filter((o) => o.from !== id)
  fx.removed.push(id)
  fx.changed.delete(id)
  relayout(state, fx)
}

export function resolveTo(state: State, from: number, to: string): number | null {
  const t = to.trim().toLowerCase()
  const others = [...state.sessions.values()].filter((s) => s.id !== from)
  for (const key of ['title', 'displayName', 'label', 'cwdName'] as const) {
    const hit = others.find((s) => s[key] !== '' && s[key].toLowerCase() === t)
    if (hit) return hit.id
  }
  return null
}

export function reduce(state: State, e: WireEvent, now: number, fx: Effects = noEffects()): Effects {
  const agent = e.agent ?? 'claude-code'
  if (agent !== 'claude-code' && e.sid === '') return fx
  const known = agent === 'claude-code' ? e.pid : state.byKey.get(keyOf(agent, e.sid))
  let s = known === undefined ? undefined : state.sessions.get(known)
  if (!s) {
    if (e.kind === 'bye' || state.sessions.size >= MAX_SESSIONS) return fx
    s = create(state, e, now)
  }
  // Claude Code stamps epoch and seq from its own outbox. The adapters of the other agents post synchronously and send 0 and 0: arrival order is the event order.
  if (s.agent === 'claude-code') {
    if (e.epoch < s.epoch) return fx
    if (e.epoch !== s.epoch) {
      s.epoch = e.epoch
      s.lastSeq = -1
    }
    if (e.seq <= s.lastSeq) return fx
    s.lastSeq = e.seq
  }
  s.pid = e.pid
  s.sid = e.sid
  s.lastSeen = now
  const wasStale = s.stale
  s.stale = false
  s.staleSince = null
  fx.changed.add(s.id)
  const wasBusy = busy(s)
  switch (e.kind) {
    case 'session':
      identify(state, s, e.cwdName, e.label, e.repo)
      if (e.model) s.model = e.model
      describe(s, e, now)
      break
    case 'turn':
      if (e.phase === 'start') {
        s.turnActive = true
        s.turnStartedAt = now
        s.turns++
        s.failedAt = null
        note(s, now, 'turn started')
      } else {
        s.turnActive = false
        s.turnStartedAt = null
        s.failedAt = null
        // a background subagent can still ask after the main turn ends; without a heartbeat to repair a lost settle, nothing may stay
        if (!agentRow(s.agent).beats) s.pendingPerms.clear()
        clearTools(s)
        if (e.cost !== undefined) s.cost = e.cost
        else if (e.costAdded) s.cost += e.costAdded
        note(s, now, e.costAdded ? `turn done · +$${e.costAdded.toFixed(2)}` : 'turn done')
      }
      break
    case 'step':
      if (!e.agentId) {
        if (e.ctxTokens !== undefined) s.ctxTokens = e.ctxTokens
        if (e.ctxWindow) s.ctxWindow = e.ctxWindow
        if (e.model) s.model = e.model
      }
      break
    case 'agent':
      if (e.phase === 'start') {
        if (s.agents.size < CAP || s.agents.has(e.agentId)) s.agents.set(e.agentId, { id: e.agentId, type: e.type, desc: e.desc, startedAt: now })
        note(s, now, `subagent ${e.type} started`)
      } else if (e.phase === 'task') {
        const a = s.agents.get(e.agentId)
        if (a) a.task = e.text
      } else {
        const a = s.agents.get(e.agentId)
        s.agents.delete(e.agentId)
        if (a) note(s, now, `subagent ${a.type} done`)
      }
      break
    case 'perm':
      if (e.phase === 'ask') {
        if (s.pendingPerms.size < CAP) s.pendingPerms.add(e.id)
        note(s, now, `permission asked · ${e.tool}`)
      } else s.pendingPerms.delete(e.id)
      break
    case 'tool': {
      const a = e.agentId ? s.agents.get(e.agentId) : undefined
      if (e.phase === 'start') {
        if (a) a.tool = e.tool
        else if (!e.agentId) {
          if (!s.tools.has(e.id)) s.toolCalls++
          s.turns ||= 1 // the daemon started in the middle of this turn
          s.tools.delete(e.id)
          if (s.tools.size < CAP) s.tools.set(e.id, e.tool)
          syncTool(s)
        }
        note(s, now, a ? `${e.tool} · ${a.type}` : e.tool)
        // The target is a session name the page cannot match: the receiving session pairs it (msg in), or the sweep gives up (lift or name match).
        if (e.tool === 'SendMessage' && e.to) {
          state.outbound.push({ from: s.id, to: e.to, at: now })
          if (state.outbound.length > CAP) state.outbound.splice(0, state.outbound.length - CAP)
        }
      } else if (a) {
        if (a.tool === e.tool) a.tool = undefined
      } else if (!e.agentId) {
        s.tools.delete(e.id)
        syncTool(s)
        if (e.ok === false) s.failedAt = now
      }
      break
    }
    case 'msg': {
      for (let i = state.outbound.length - 1; i >= 0; i--) {
        const o = state.outbound[i]
        if (o.from === s.id || now - o.at > PAIR_MS) continue
        state.outbound.splice(i, 1)
        fx.flights.push({ from: o.from, to: s.id, at: now })
        break
      }
      break
    }
    case 'bye':
      if (e.reason === 'clear') {
        s.agents.clear()
        s.pendingPerms.clear()
        s.turnActive = false
        s.turnStartedAt = null
        s.failedAt = null
        s.title = '' // the next heartbeat brings the new one
        s.turns = 0
        s.toolCalls = 0
        s.ctxTokens = 0
        clearTools(s)
        note(s, now, '/clear')
      } else remove(state, s.id, fx)
      break
    case 'hb': {
      identify(state, s, e.cwdName, e.label, e.repo)
      if (e.model) s.model = e.model
      s.turnActive = e.turnActive
      if (e.turnActive) s.turns ||= 1
      else {
        s.turnStartedAt = null
        clearTools(s)
      }
      if (e.tools) {
        s.tools = new Map(e.tools.slice(0, CAP).map((t) => [t.id, t.tool]))
        syncTool(s)
      }
      s.pendingPerms = new Set(e.pendingPerms.slice(0, CAP))
      s.ctxTokens = e.ctxTokens
      if (e.ctxWindow) s.ctxWindow = e.ctxWindow
      s.cost = e.cost
      describe(s, e, now)
      const prev = s.agents
      s.agents = new Map(e.agents.slice(0, CAP).map((a) => {
        const task = a.task ?? prev.get(a.agentId)?.task
        return [a.agentId, { id: a.agentId, type: a.type, desc: a.desc, ...(a.tool ? { tool: a.tool } : {}), ...(task ? { task } : {}), startedAt: prev.get(a.agentId)?.startedAt ?? now }] as [string, AgentView]
      }))
      break
    }
  }
  s.waitingSince = waits(s) ? (s.waitingSince ?? now) : null
  relayout(state, fx)
  if ((wasBusy || wasStale) && !busy(s)) s.idleSince = now
  return fx
}

export function patches(state: State, fx: Effects): Patch[] {
  const out: Patch[] = fx.removed.map((id) => ({ kind: 'removed', id }))
  for (const id of fx.changed) {
    const s = state.sessions.get(id)
    if (s) out.push({ kind: 'session', session: view(s) })
  }
  for (const flight of fx.flights) out.push({ kind: 'flight', flight })
  return out
}
