// What one OpenCode terminal shows, as wire events. Pure: the plugin (agents/opencode/tui.ts) hands it the server events and a Host to look things up.
// The server sends the events of every terminal: only the session on this screen and its subagents count.
// It reads the fields named here and no other. Never a prompt, an answer, a tool input or output, a question or the resource of a permission.
import { lastSegment, redact } from '../shared/redact'
import { BRANCH_MAX, effortOf, TITLE_MAX, type AgentSnap, type Body, type WireEvent } from '../shared/wire'
import { isHome, rec, repoFromDir, stamp, str, type RepoOf } from './common'

// Every answer is untyped: it comes from OpenCode and its shape is checked here.
export type Host = {
  screen: () => string | undefined // the id of the session on screen, undefined on the home screen
  session: (id: string) => unknown
  running: (id: string) => boolean | undefined // undefined: OpenCode does not say
  family: (id: string) => unknown // the ids of the session and all under it
  asks: (id: string) => unknown // its pending permissions
  forms: (id: string) => unknown // its open questions
  branch: (location: unknown) => unknown
  models: (location: unknown) => unknown
}

type Child = { type: string; desc: string; ran: boolean } // ran: its work was seen to start
type Followed = {
  turn: boolean
  leaving: boolean // another session took the screen: it goes when its work is done
  agents: Map<string, Child>
  tools: Map<string, { name: string; by: string }> // by: the session that made the call
  asks: Map<string, { tool: string; by: string; form: boolean }> // form: a question, else a permission
  linger: number // looks to wait before it may leave
  ctxTokens: number
  said: string // the last session body sent
}

const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0)
const MAX_UP = 16
const CAP = 50
const LINGER = 6 // looks, 3 s: after a background subagent OpenCode starts a main turn by itself
const QUESTION = 'question'

export class Terminal {
  private readonly followed = new Map<string, Followed>()
  private readonly parents = new Map<string, string>() // a new child session: OpenCode may not know it yet when it says it is there
  private readonly repos = new Map<string, string>()
  private out: WireEvent[] = []

  constructor(private readonly host: Host, private readonly pid: number, private readonly repoOf: RepoOf = repoFromDir) {}

  // What is on screen now. To call often: OpenCode says nothing when it changes.
  look(): WireEvent[] {
    const shown = this.host.screen()
    const root = shown === undefined ? undefined : this.rootOf(shown)
    if (root !== undefined && this.host.session(root) !== undefined) {
      for (const [id, f] of this.followed) f.leaving = id !== root
      if (!this.followed.has(root)) this.followed.set(root, { turn: false, leaving: false, agents: new Map(), tools: new Map(), asks: new Map(), linger: 0, ctxTokens: 0, said: '' })
    }
    for (const [id, f] of this.followed) {
      if (f.linger > 0) f.linger--
      if (this.done(id, f)) continue
      this.describe(id, f)
      this.check(id, f)
    }
    return this.take()
  }

  event(e: unknown): WireEvent[] {
    const type = str(rec(e)?.type)
    const d = rec(rec(e)?.data)
    if (!type || !d) return []
    const sid = str(d.sessionID) ?? str(rec(d.form)?.sessionID)
    if (!sid) return []
    const parent = type === 'session.created' ? str(d.parentID) : undefined
    if (parent && this.followed.has(this.rootOf(parent))) this.parents.set(sid, parent)
    const root = this.rootOf(sid)
    const f = this.followed.get(root)
    if (!f) return []
    this.apply(type, d, root, sid, f)
    this.done(root, f)
    return this.take()
  }

  // The whole state, so that a lost event or a new daemon is repaired.
  beat(): WireEvent[] {
    for (const [id, f] of this.followed) {
      const s = this.facts(id)
      if (!s) continue
      const agents: AgentSnap[] = [...f.agents].map(([agentId, a]) => {
        const tool = [...f.tools.values()].findLast((t) => t.by === agentId)?.name
        return { agentId, type: a.type, desc: a.desc, ...(tool ? { tool } : {}) }
      })
      const tools = [...f.tools].flatMap(([call, t]) => (t.by === id ? [{ id: call, tool: t.name }] : []))
      this.say(id, { ...s.body, model: s.body.model ?? '', repo: s.body.repo ?? '', kind: 'hb', agents, tools, turnActive: f.turn, pendingPerms: [...f.asks.keys()], ctxTokens: f.ctxTokens, ctxWindow: s.window, cost: s.cost })
    }
    return this.take()
  }

  close(): WireEvent[] {
    for (const id of [...this.followed.keys()]) this.leave(id)
    return this.take()
  }

  private apply(type: string, d: Record<string, unknown>, root: string, sid: string, f: Followed): void {
    const agentId = sid === root ? undefined : sid
    const by = agentId ? { agentId } : {}
    const id = str(d.id)
    switch (type) {
      case 'session.created':
        if (agentId) this.arrive(root, f, agentId, d, false)
        return
      case 'session.execution.started':
        if (agentId) this.arrive(root, f, agentId, this.host.session(agentId), true)
        else this.begin(root, f)
        return
      case 'session.execution.succeeded':
      case 'session.execution.failed':
      case 'session.execution.interrupted':
        this.finish(root, f, sid)
        return
      case 'session.deleted':
        if (agentId) this.finish(root, f, sid)
        else this.leave(root)
        return
      case 'session.step.ended': {
        if (agentId) return
        const t = rec(d.tokens), cache = rec(t?.cache)
        f.ctxTokens = num(t?.input) + num(t?.output) + num(t?.reasoning) + num(cache?.read) + num(cache?.write)
        const ctxWindow = this.facts(root)?.window ?? 0
        this.say(root, { kind: 'step', ctxTokens: f.ctxTokens, ...(ctxWindow > 0 ? { ctxWindow } : {}) })
        return
      }
      case 'session.tool.input.started': {
        const name = str(d.name)
        if (!id || !name || f.tools.size >= CAP) return
        const tool = redact(name, 60)
        f.tools.set(id, { name: tool, by: sid })
        this.say(root, { kind: 'tool', phase: 'start', id, tool, ...by })
        return
      }
      case 'session.tool.success':
      case 'session.tool.failed':
        if (id) this.endCall(root, f, id, type === 'session.tool.failed')
        return
      case 'permission.asked':
        if (id) this.ask(root, f, id, redact(str(d.action) ?? 'tool', 60), sid, false)
        return
      case 'permission.replied':
        this.settle(root, f, str(d.requestID), d.reply === 'reject')
        return
      case 'form.created':
        this.ask(root, f, str(rec(d.form)?.id), QUESTION, sid, true)
        return
      case 'form.replied':
        this.settle(root, f, id, false)
        return
      case 'form.cancelled':
        this.settle(root, f, id, true)
        return
    }
  }

  // What OpenCode holds now, against what its events said. It gives a session opened in the middle of its work its turn, subagents and waits,
  // and ends what a lost event left open: OpenCode reads its state again after a cut, without an event for each change.
  private check(root: string, f: Followed): void {
    const family = this.host.family(root)
    const ids = new Set([root, ...f.agents.keys(), ...(Array.isArray(family) ? family : []).flatMap((x) => str(x) ?? [])])
    for (const id of ids) {
      const runs = this.host.running(id)
      if (runs === undefined) continue
      if (!runs) {
        // a subagent that is there but has not started yet has until the end of the main turn
        if (!f.turn || f.agents.get(id)?.ran !== false) this.finish(root, f, id)
        continue
      }
      if (id === root) this.begin(root, f)
      else this.arrive(root, f, id, this.host.session(id), true)
      // the lists of a session that rests are not read: OpenCode can leave an old line there
      const asks = this.host.asks(id), forms = this.host.forms(id)
      for (const a of Array.isArray(asks) ? asks : []) this.ask(root, f, str(rec(a)?.id), redact(str(rec(a)?.action) ?? 'tool', 60), id, false)
      for (const q of Array.isArray(forms) ? forms : []) this.ask(root, f, str(rec(q)?.id), QUESTION, id, true)
      for (const [askId, a] of f.asks) {
        const open = a.form ? forms : asks
        if (a.by !== id || !Array.isArray(open) || open.some((x) => rec(x)?.id === askId)) continue
        this.settle(root, f, askId, false)
        // its answer was lost, so the end of its call was too
        if (a.form && open.length === 0) for (const [call, t] of f.tools) if (t.by === id && t.name === QUESTION) this.endCall(root, f, call)
      }
    }
  }

  private begin(root: string, f: Followed): void {
    if (f.turn) return
    f.turn = true
    this.say(root, { kind: 'turn', phase: 'start' })
  }

  private arrive(root: string, f: Followed, id: string, info: unknown, ran: boolean): void {
    const known = f.agents.get(id)
    if (known) known.ran ||= ran
    if (known || f.agents.size >= CAP) return
    const o = rec(info)
    const type = redact(str(o?.agent) ?? 'subagent', 40), desc = redact(str(o?.title) ?? '', 80)
    f.agents.set(id, { type, desc, ran })
    this.say(root, { kind: 'agent', phase: 'start', agentId: id, type, desc })
  }

  // The end of a turn, of the session or of one subagent. Their calls and asks end with it.
  private finish(root: string, f: Followed, sid: string): void {
    for (const [id, t] of f.tools) if (t.by === sid) f.tools.delete(id)
    for (const [id, a] of f.asks) if (a.by === sid) this.settle(root, f, id, false)
    if (sid !== root) {
      if (!f.agents.delete(sid)) return
      f.linger = LINGER
      this.say(root, { kind: 'agent', phase: 'end', agentId: sid })
      return
    }
    if (!f.turn) return
    f.turn = false
    this.say(root, { kind: 'turn', phase: 'end', cost: this.facts(root)?.cost ?? 0 })
  }

  private ask(root: string, f: Followed, id: string | undefined, tool: string, by: string, form: boolean): void {
    if (!id || f.asks.has(id) || f.asks.size >= CAP) return
    f.asks.set(id, { tool, by, form })
    // its call was not seen: the page tells a question from a permission by the running tool
    if (form && f.tools.size < CAP && ![...f.tools.values()].some((t) => t.by === by && t.name === QUESTION)) {
      f.tools.set(id, { name: QUESTION, by })
      this.say(root, { kind: 'tool', phase: 'start', id, tool, ...(by === root ? {} : { agentId: by }) })
    }
    this.say(root, { kind: 'perm', phase: 'ask', id, tool })
  }

  private settle(root: string, f: Followed, id: string | undefined, denied: boolean): void {
    if (!id || !f.asks.delete(id)) return
    this.say(root, { kind: 'perm', phase: 'settled', id, denied })
    this.endCall(root, f, id) // the call made up for a question
  }

  private endCall(root: string, f: Followed, id: string, failed = false): void {
    const t = f.tools.get(id)
    if (!t) return
    f.tools.delete(id)
    this.say(root, { kind: 'tool', phase: 'end', id, tool: t.name, ...(t.by === root ? {} : { agentId: t.by }), ...(failed ? { ok: false } : {}) })
  }

  private done(id: string, f: Followed): boolean {
    if (!this.followed.has(id)) return true
    if (!f.leaving || f.turn || f.agents.size > 0 || f.linger > 0) return false
    this.leave(id)
    return true
  }

  private leave(root: string): void {
    this.followed.delete(root)
    for (const id of [...this.parents.keys()]) if (this.rootOf(id) === root) this.parents.delete(id)
    this.say(root, { kind: 'bye', reason: 'end' })
  }

  // Who and where, sent again only when it changed: a new title, another model, another branch.
  private describe(id: string, f: Followed): void {
    const body = this.facts(id)?.body
    if (!body) return
    const said = JSON.stringify(body)
    if (said === f.said) return
    f.said = said
    this.say(id, body)
  }

  private facts(id: string): { body: Extract<Body, { kind: 'session' }>; window: number; cost: number } | undefined {
    const s = rec(this.host.session(id))
    const dir = str(rec(s?.location)?.directory)
    if (!s || !dir) return undefined
    const model = rec(s.model)
    const name = str(model?.id)
    const effort = effortOf(model?.variant) ?? '' // '' takes the old one away
    const title = str(s.title)
    const branch = str(rec(rec(this.host.branch(s.location))?.branch)?.current)
    const models = name ? this.host.models(s.location) : undefined
    const row = Array.isArray(models) ? models.map(rec).find((m) => m?.id === name && m?.providerID === model?.providerID) : undefined
    let repo = this.repos.get(dir)
    if (repo === undefined) this.repos.set(dir, (repo = redact(this.repoOf(dir), 60)))
    return {
      body: {
        kind: 'session', cwdName: isHome(dir) ? '' : redact(lastSegment(dir), 60), repo,
        ...(name ? { model: redact(name, 60) } : {}), effort, ...(title ? { title: redact(title, TITLE_MAX) } : {}), ...(branch ? { branch: redact(branch, BRANCH_MAX) } : {}),
      },
      window: num(rec(row?.limit)?.context),
      cost: num(s.cost),
    }
  }

  private rootOf(id: string): string {
    let cur = id
    for (let i = 0; i < MAX_UP; i++) {
      const up = this.parents.get(cur) ?? str(rec(this.host.session(cur))?.parentID)
      if (!up) break
      cur = up
    }
    return cur
  }

  private say(sid: string, body: Body): void {
    this.out.push(...stamp('opencode', sid, this.pid, [body]))
  }

  private take(): WireEvent[] {
    const out = this.out
    this.out = []
    return out
  }
}
