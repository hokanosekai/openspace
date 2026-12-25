// openspaced's routes: ingest from the mods, pairing, state, SSE and the page.
import { realpathSync, statSync } from 'node:fs'
import { join, normalize, sep } from 'node:path'

import { parseEvent, type Patch } from '../shared/wire'
import { cookieToken, hostOk, MAX_BODY, MAX_EVENTS, SECURITY_HEADERS } from './guard'
import { floorInfos, floorsOf } from './floors'
import { Meteo } from './meteo'
import { dropParked, goesOnIn, type JobOf } from './parked'
import { emptyState, floorSession, noEffects, patches, reduce, view, type State } from './reduce'
import { Hub } from './sse'
import { load, save, type Sys } from './store'
import { isAlive, sweep, type Alive } from './sweep'
import { PairCodes, pageSecret, sameToken } from './token'

export type Options = { port: number; token: string; publicDir: string; now?: () => number; alive?: Alive; sweepMs?: number; pingMs?: number; store?: string; sys?: Sys; saveMs?: number; jobOf?: JobOf; meteo?: Pick<Meteo, 'tick' | 'view' | 'status'> } // meteo: without it no place is known and nothing is asked. jobOf: without it nobody is parked. store: the state file, nothing is read or written without it

const RESAVE_MS = 20_000 // a quiet office is written again, so the file says when the daemon was last up even after a crash

const HELP = '<!doctype html><meta charset="utf-8"><title>openspace</title><p>Run <code>openspaced pair</code> in a terminal and open the link it prints.</p>'

export function startServer(o: Options) {
  const now = o.now ?? Date.now
  const state: State = o.store === undefined ? emptyState() : load(o.store, now(), o.sys)
  const jobOf: JobOf = o.jobOf ?? (() => ({}))
  const meteo = o.meteo ?? new Meteo({ zone: null, choice: () => ({ mode: 'off' }), now })
  const hub = new Hub()
  const page = pageSecret(o.token)
  const codes = new PairCodes()
  const meta = () => ({ floors: floorInfos(floorsOf(state.sessions.values(), new Map(state.floorBorn)), [...state.sessions.values()].map(floorSession)), weather: meteo.view() })
  let lastMeta = JSON.stringify(meta())
  const root = normalize(o.publicDir)
  const headers = (extra: Record<string, string> = {}) => ({ ...SECURITY_HEADERS, ...extra })
  const text = (status: number, body = '') => new Response(body, { status, headers: headers({ 'Content-Type': 'text/plain; charset=utf-8' }) })
  let dirty = false
  const publish = (ps: Patch[]) => {
    if (ps.length > 0) dirty = true
    for (const p of ps) hub.send('patch', p)
    // floors change with the sessions, the weather by itself: sent only when they differ
    const m = meta()
    const text = JSON.stringify(m)
    if (text === lastMeta) return
    lastMeta = text
    hub.send('patch', { kind: 'meta', ...m } satisfies Patch)
  }

  let lastSweep = now()
  const sweeper = setInterval(() => {
    const t = now()
    const fx = sweep(state, t, lastSweep, o.alive ?? isAlive)
    dropParked(state, jobOf, fx)
    lastSweep = t
    publish(patches(state, fx))
    void meteo.tick(hub.size > 0).then((asked) => { if (asked) publish([]) })
  }, o.sweepMs ?? 5000)
  const pinger = setInterval(() => hub.send('ping', {}), o.pingMs ?? 20_000)

  async function readBody(req: Request): Promise<string | null> {
    if (!req.body) return ''
    const reader = req.body.getReader()
    const chunks: Uint8Array[] = []
    let total = 0
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      total += value.byteLength
      if (total > MAX_BODY) {
        await reader.cancel().catch(() => {})
        return null
      }
      chunks.push(value)
    }
    const all = new Uint8Array(total)
    let off = 0
    for (const c of chunks) {
      all.set(c, off)
      off += c.byteLength
    }
    return new TextDecoder().decode(all)
  }

  async function ingest(req: Request): Promise<Response> {
    if (req.method !== 'POST') return text(405)
    if (!sameToken(req.headers.get('x-openspace-token'), o.token)) return text(401)
    if (req.headers.get('content-type') !== 'application/json') return text(415)
    if (req.headers.get('origin') !== null) return text(403)
    if (Number(req.headers.get('content-length') ?? '0') > MAX_BODY) return text(413)
    const raw = await readBody(req)
    if (raw === null) return text(413)
    let list: unknown
    try {
      list = JSON.parse(raw)
    } catch {
      return text(400)
    }
    if (!Array.isArray(list) || list.length > MAX_EVENTS) return text(400)
    const fx = noEffects()
    const t = now()
    for (const x of list) {
      const e = parseEvent(x)
      if (!e) continue
      // a parked process still beats: it must not take a new desk
      if ((e.agent ?? 'claude-code') === 'claude-code' && !state.sessions.has(e.pid) && goesOnIn(state, e.pid, jobOf) !== null) continue
      reduce(state, e, t, fx)
    }
    publish(patches(state, fx))
    return new Response(null, { status: 204, headers: headers() })
  }

  async function serveStatic(path: string): Promise<Response> {
    let rel: string
    try {
      rel = decodeURIComponent(path === '/' ? 'index.html' : path.replace(/^\/+/, ''))
    } catch {
      return text(404)
    }
    try {
      const realRoot = realpathSync(root)
      const real = realpathSync(normalize(join(realRoot, rel)))
      if (!real.startsWith(realRoot + sep) || !statSync(real).isFile()) return text(404)
      return new Response(Bun.file(real), { headers: headers() })
    } catch {
      return text(404)
    }
  }

  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: o.port,
    idleTimeout: 0,
    async fetch(req) {
      if (!hostOk(req, server.port)) return text(421, 'misdirected request')
      const url = new URL(req.url)
      if (url.pathname === '/ingest') return ingest(req)
      if (url.pathname === '/pair-code') {
        // `openspaced pair` asks here for the code of a link
        if (req.method !== 'POST') return text(405)
        if (!sameToken(req.headers.get('x-openspace-token'), o.token)) return text(401)
        if (req.headers.get('origin') !== null) return text(403)
        return text(200, codes.create(now()))
      }
      if (url.pathname === '/weather') {
        // `openspaced weather` asks here what the page shows
        if (req.method !== 'POST') return text(405)
        if (!sameToken(req.headers.get('x-openspace-token'), o.token)) return text(401)
        if (req.headers.get('origin') !== null) return text(403)
        return Response.json(meteo.status(), { headers: headers() })
      }
      if (req.method !== 'GET') return text(405)
      const paired = sameToken(cookieToken(req), page)
      if (url.pathname === '/pair') {
        // a used link opened again in a paired browser just shows the page
        if (!paired && !codes.use(url.searchParams.get('c'), now())) return text(401, 'This pairing link was used or is too old. Run "openspaced pair" for a new one.')
        return new Response(null, { status: 303, headers: headers({ Location: '/', 'Set-Cookie': `openspace=${page}; HttpOnly; SameSite=Strict; Path=/` }) })
      }
      if (!paired) {
        return url.pathname === '/' ? new Response(HELP, { status: 401, headers: headers({ 'Content-Type': 'text/html; charset=utf-8' }) }) : text(401)
      }
      if (url.pathname === '/state') return Response.json({ sessions: [...state.sessions.values()].map(view), ...meta() }, { headers: headers() })
      if (url.pathname === '/events') return new Response(hub.stream(req.signal), { headers: headers({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' }) })
      return serveStatic(url.pathname)
    },
  })

  // After the port is open: a second daemon that fails to take it must not write over the file of the first.
  let savedAt = now()
  let failing = false
  const persist = () => {
    if (o.store === undefined) return
    dirty = false
    savedAt = now()
    try {
      save(o.store, state, savedAt, o.sys)
      failing = false
    } catch (err) {
      if (!failing) console.error(`openspace: the state could not be saved: ${err instanceof Error ? err.message : String(err)}`)
      failing = true
    }
  }
  const saver = setInterval(() => {
    if (dirty || Math.abs(now() - savedAt) >= RESAVE_MS) persist()
  }, o.saveMs ?? 5000)

  return {
    server,
    state,
    hub,
    stop: () => {
      clearInterval(sweeper)
      clearInterval(pinger)
      clearInterval(saver)
      persist()
      server.stop(true)
    },
  }
}
