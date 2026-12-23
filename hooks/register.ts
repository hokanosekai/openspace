// openspace: report this session's activity to the local openspaced daemon. Observes only: every event goes on untouched.
import type { Register } from 'claude-code'

import { branchOf, gitDirOf } from '../shared/git'
import { redact } from '../shared/redact'
import { effortOf, type Body, type Limit } from '../shared/wire'
import { commandText } from './command'
import { limitsOf } from './limits'
import { flush, Outbox, type Ctx } from './send'
import { nameOfRoot, repoRoot } from './repo'
import { Tracker } from './tracker'

const FLUSH_MS = 250
const HB_MS = 15_000
const REPO_BUDGET_MS = 300 // how long the .git walk may take before the session is announced with the folder name
export const ASK_GRACE_MS = 1200 // how long a checked ask may stay silent before it counts as a dialog

let ctx: Ctx | null = null
let gitRoot: string | null = null // the folder that holds the .git of this session
let commandRegistered = false
const graceTimers = new Map<string, { cancel: () => void }>()
const looked = new Set<string>() // agent ids already looked up in $.agent.list(), once each

function portOf(options: any): number {
  const n = Number(options?.port ?? 7477)
  return Number.isInteger(n) && n > 0 && n < 65536 ? n : 7477
}

async function guard(f: () => Promise<void>): Promise<void> {
  try {
    await f()
  } catch {
    // reporting must never disturb the session
  }
}

const configDir = async ($: any): Promise<string> => (await $.env.get('CLAUDE_CONFIG_DIR')) || `${await $.env.get('HOME')}/.claude`

// The second place is where the daemon kept it until 0.11: the mod can be updated before install.sh runs again.
async function readToken($: any): Promise<string> {
  const dir = (await $.env.get('OPENSPACE_DIR')) || `${await $.env.get('HOME')}/.local/state/openspace`
  for (const file of [`${dir}/token`, `${await configDir($)}/openspace/token`]) {
    try {
      const token = String(await $.fs.read(file)).trim()
      if (token) return token
    } catch {
      // not there
    }
  }
  return ''
}

// The name Claude Code keeps for the session (given with /rename, or made from the conversation). Only that field is taken from its file.
async function readName($: any, pid: number): Promise<string | undefined> {
  try {
    const name = JSON.parse(String(await $.fs.read(`${await configDir($)}/sessions/${pid}.json`)))?.name
    return typeof name === 'string' ? name : undefined
  } catch {
    return undefined
  }
}

async function readBranch($: any, root: string | null): Promise<string | undefined> {
  if (root === null) return undefined
  const git = `${root.replace(/[\\/]+$/, '')}/.git`
  try {
    return branchOf(String(await $.fs.read(`${git}/HEAD`)))
  } catch {
    // a worktree: .git is a file
  }
  try {
    const real = gitDirOf(String(await $.fs.read(git)), root)
    return real ? branchOf(String(await $.fs.read(`${real}/HEAD`))) : undefined
  } catch {
    return undefined
  }
}

async function describe($: any, c: Ctx): Promise<void> {
  const sid = c.sid
  const [name, branch] = await Promise.all([readName($, c.outbox.pid), readBranch($, gitRoot)])
  if (name !== undefined && c.sid === sid) c.tracker.named(name)
  if (branch) c.tracker.branch = branch
  else if (gitRoot === null) c.tracker.branch = '' // no repo: a branch read for another folder goes, in the daemon too
  if (c.tracker.model) return
  // a reloaded mod starts empty, and the next model call may be far away
  try {
    const model = await $.session.model()
    if (model && !c.tracker.model) c.tracker.model = redact(String(model), 60)
  } catch {
    // the next step gives it
  }
}

async function sidOf($: any): Promise<string> {
  try {
    const id = await $.session.id()
    if (id) return String(id)
  } catch {
    // fall through to the hook env
  }
  try {
    return String((await $.process.hookEnv())?.CLAUDE_CODE_SESSION_ID ?? '')
  } catch {
    return ''
  }
}

async function usageOf($: any): Promise<{ cost: number; ctxTokens?: number; ctxWindow?: number; limits: Limit[] }> {
  try {
    const u = await $.session.usage()
    return { cost: Number(u?.cost?.usd ?? 0) || 0, ctxTokens: u?.context?.tokens, ctxWindow: u?.context?.window, limits: limitsOf(u) }
  } catch {
    return { cost: 0, limits: [] }
  }
}

// Synchronous on purpose: the event and its push stay in order, with the session id cached at boot and refreshed by the heartbeat.
function emit(bodies: (Body | null)[]): void {
  if (!ctx) return
  for (const b of bodies) ctx.outbox.push(ctx.sid, b)
  // a candidate that went (ran, judged, ended, stepped, promoted) takes its grace timer with it
  for (const [id, t] of [...graceTimers]) {
    if (ctx.tracker.isCandidate(id)) continue
    graceTimers.delete(id)
    t.cancel()
  }
}

function graceOver(id: string): void {
  graceTimers.delete(id)
  try {
    if (ctx) emit([ctx.tracker.promote(id)])
  } catch {
    // reporting must never disturb the session
  }
}

function ranNow(e: any): void {
  if (!ctx) return
  emit(ctx.tracker.ran(String(e?.tool_use_id ?? '')))
}

async function heartbeat($: any): Promise<void> {
  if (!ctx) return
  const u = await usageOf($)
  ctx.tracker.cost = u.cost
  if (u.ctxTokens !== undefined) ctx.tracker.ctxTokens = u.ctxTokens
  if (u.ctxWindow) ctx.tracker.ctxWindow = u.ctxWindow
  ctx.tracker.limits = u.limits
  ctx.sid = (await sidOf($)) || ctx.sid
  ctx.token = (await readToken($)) || ctx.token // a renewed token reaches the open sessions
  try {
    emit(ctx.tracker.reconcile(await $.agent.list()))
  } catch {
    // the agent set stays as it was
  }
  await describe($, ctx)
  if (!ctx) return
  // before start() the empty folder would read as the home folder, and the daemon would seat the session in the hall
  if (ctx.tracker.started) emit([ctx.tracker.heartbeat()])
}

async function boot($: any, e: any, options: any): Promise<void> {
  const pid = Number(String((await $.process.hookEnv())?.CLAUDE_PID ?? ''))
  if (!Number.isInteger(pid) || pid <= 0) return
  if (!ctx) {
    const c: Ctx = { tracker: new Tracker(), outbox: new Outbox(pid, Math.floor(Number(await $.clock.now()))), port: portOf(options), token: await readToken($), lastOk: null, flushing: false, sid: await sidOf($) }
    $.clock.every(FLUSH_MS, () => {
      void flush($, c)
    })
    $.clock.every(HB_MS, () => {
      void heartbeat($)
    })
    ctx = c
  }
  if (!commandRegistered) {
    commandRegistered = true
    $.command.register({ name: 'openspace', description: 'Status of the link to the openspace daemon', argumentHint: '' }).catch(() => {})
  }
  const label = (await $.env.get('CREW_SCOPE')) || (await $.env.get('OPENSPACE_LABEL')) || ''
  const cwd = await folderOf($, e)
  void announce($, cwd, label ? String(label) : undefined)
}

// The folder the session belongs to. A plugin reload fires session.start again with the folder of the last shell `cd` as e.cwd: that one must not move the session to another floor.
async function folderOf($: any, e: any): Promise<string> {
  try {
    const root = await $.session.root()
    if (root) return String(root)
  } catch {
    // an engine without it: the folder of the event stands in
  }
  return String(e?.cwd ?? (await $.session.cwd()) ?? '')
}

// The .git walk runs off the session.start path: the session body goes out when it resolves, or with the folder fallback after REPO_BUDGET_MS or on failure.
async function announce($: any, cwd: string, label: string | undefined): Promise<void> {
  const c = ctx
  if (!c) return
  let sent = false
  try {
    c.tracker.home = String((await $.env.get('HOME')) || (await $.env.get('USERPROFILE')) || '')
  } catch {
    // no home known: no folder is the home folder
  }
  const send = (repo?: string) => {
    if (sent || ctx !== c) return
    sent = true
    try {
      emit([c.tracker.start(cwd, label, repo), c.tracker.heartbeat()])
    } catch {
      // reporting must never disturb the session
    }
  }
  try {
    try {
      $.clock.after(REPO_BUDGET_MS, () => send())
    } catch {
      // no timer: the walk alone decides
    }
    const root = await repoRoot((p) => $.fs.exists(p), cwd, c.tracker.home)
    const repo = nameOfRoot(root, cwd, c.tracker.home)
    if (sent) {
      // late: the folder fallback went out, the real repo follows as a second session body
      if (ctx === c && repo && repo !== c.tracker.repo) emit([c.tracker.start(cwd, label, repo)])
    } else send(repo)
    gitRoot = root
    await describe($, c)
    if (ctx === c) emit([c.tracker.heartbeat()])
  } catch {
    send()
  }
}

let ending: { reason: string } | null = null // the main turn that completed and waits for its cost

// The turn start goes out at once with the last known cost; the fresh usage only recalibrates it.
// A turn that ended just before may still wait for its cost: its end goes out first, or it would end this one.
function turnStart(): void {
  if (!ctx) return
  if (ending) {
    const { reason } = ending
    ending = null
    emit(ctx.tracker.turnEnd(reason, ctx.tracker.cost))
  }
  emit([ctx.tracker.turnStart(ctx.tracker.cost)])
}

async function calibrate($: any): Promise<void> {
  const c = ctx
  if (!c) return
  c.tracker.calibrate((await usageOf($)).cost)
}

async function turnEnd($: any, e: any): Promise<void> {
  if (!ctx) return
  if (e.agentId) {
    emit(ctx.tracker.agentEnd(String(e.agentId), String(e.reason ?? '')))
    return
  }
  const mine = { reason: String(e.reason ?? '') }
  ending = mine
  const { cost } = await usageOf($)
  if (ending !== mine) return // the next turn started meanwhile and sent it
  ending = null
  emit(ctx.tracker.turnEnd(mine.reason, cost))
}

function stepStarted(e: any): void {
  if (!ctx) return
  emit(ctx.tracker.stepStart(e.agentId ? String(e.agentId) : undefined))
}

async function step($: any, e: any): Promise<void> {
  if (!ctx || e.agentId) return
  ctx.tracker.effort = effortOf(e.effort) ?? ctx.tracker.effort
  const u = await usageOf($)
  emit([ctx.tracker.step(undefined, e.model ? String(e.model) : undefined, u.ctxTokens, u.ctxWindow)])
}

async function spawned($: any, e: any, started: any): Promise<void> {
  if (!ctx || !started || started.deny !== undefined || !started.agentId) return
  emit([ctx.tracker.agentStart(String(started.agentId), String(e.subagentType ?? e.name ?? 'agent'), String(e.description ?? ''), started.model ? String(started.model) : undefined)])
}

async function checked($: any, e: any, verdict: any): Promise<void> {
  if (!ctx) return
  const id = String(e.tool_use_id ?? '')
  emit([ctx.tracker.check(id, String(e.tool ?? ''), verdict?.decision, e.agentId ? String(e.agentId) : undefined)])
  if (ctx.tracker.isCandidate(id) && !graceTimers.has(id)) graceTimers.set(id, $.clock.after(ASK_GRACE_MS, () => graceOver(id)))
}

function judged(e: any, verdict: any): void {
  if (!ctx) return
  emit(ctx.tracker.judged(String(e.tool_use_id ?? ''), verdict?.decision))
}

function toOf(e: any): string | undefined {
  const v = e?.to ?? e?.input?.to
  return typeof v === 'string' ? v : undefined
}

async function callStarted($: any, e: any): Promise<void> {
  if (!ctx) return
  emit(ctx.tracker.callStart(String(e.tool_use_id ?? ''), String(e.tool ?? ''), e.agentId ? String(e.agentId) : undefined, toOf(e)))
}

async function callEnded($: any, e: any, denied: boolean, failed: boolean): Promise<void> {
  if (!ctx) return
  emit(ctx.tracker.callEnd(String(e.tool_use_id ?? ''), denied, failed))
}

async function lookup($: any, agentId: string): Promise<void> {
  if (!ctx || !ctx.tracker.unseen(agentId) || looked.has(agentId)) return
  looked.add(agentId)
  if (looked.size > 500) looked.delete(looked.values().next().value as string)
  const list = await $.agent.list()
  if (ctx) emit(ctx.tracker.firstSight(agentId, list))
}

function received(e: any): void {
  if (!ctx) return
  const k = e?.origin?.kind
  if (k !== 'peer-send-message' && k !== 'peer') return
  emit([ctx.tracker.received(e.agentId ? String(e.agentId) : undefined)])
}

async function ended($: any, e: any): Promise<void> {
  if (!ctx) return
  emit([ctx.tracker.bye(String(e.reason ?? 'other'))])
  await flush($, ctx)
}

export const register: Register = (on, options) => {
  on('session.start', (async ($: any, e: any, next: any) => {
    void guard(() => boot($, e, options))
    return next(e)
  }) as any)
  on('turn.start', (async ($: any, e: any, next: any) => {
    if (e.agentId === undefined) {
      try {
        turnStart()
      } catch {
        // reporting must never disturb the session
      }
      void guard(() => calibrate($))
    } else void guard(() => lookup($, String(e.agentId)))
    return next(e)
  }) as any)
  on('turn.step', (async function* ($: any, e: any, next: any) {
    try {
      stepStarted(e)
    } catch {
      // reporting must never disturb the session
    }
    void guard(() => step($, e))
    return yield* next(e)
  }) as any)
  on('turn.complete', (async ($: any, e: any, next: any) => {
    void guard(() => turnEnd($, e))
    return next(e)
  }) as any)
  on('agent.spawn', (async ($: any, e: any, next: any) => {
    const started = await next(e)
    await guard(() => spawned($, e, started))
    return started
  }) as any)
  // Not WebFetch or WebSearch: a tool.run hook on them turns off their move to the background.
  on('tool.run', { tool: /^(?!WebFetch$|WebSearch$)/ }, (async (_$: any, e: any, next: any) => {
    try {
      ranNow(e)
    } catch {
      // reporting must never disturb the session
    }
    return next(e)
  }) as any)
  on('tool.judge', (async ($: any, e: any, next: any) => {
    const verdict = await next(e)
    try {
      judged(e, verdict)
    } catch {
      // reporting must never disturb the session
    }
    // The classifier could not settle it: a dialog may follow, so the call becomes a candidate with its grace timer.
    if (verdict?.decision === 'ask') await guard(() => checked($, e, verdict))
    return verdict
  }) as any)
  on('tool.call', (async ($: any, e: any, next: any) => {
    if (e.agentId) void guard(() => lookup($, String(e.agentId)))
    await guard(() => callStarted($, e))
    let denied = false
    let failed = false
    try {
      const ran = await next(e)
      denied = ran?.deny !== undefined
      failed = ran?.isError === true
      return ran
    } catch (err) {
      denied = true
      throw err
    } finally {
      await guard(() => callEnded($, e, denied, failed))
    }
  }) as any)
  on('session.receive', (async (_$: any, e: any, next: any) => {
    try {
      received(e)
    } catch {
      // reporting must never disturb the session
    }
    return next(e)
  }) as any)
  on('session.end', (async ($: any, e: any, next: any) => {
    void guard(() => ended($, e))
    return next(e)
  }) as any)
  on('command.run', { command: 'openspace' }, (async ($: any) => ({ text: await commandText($, ctx) })) as any)
}
