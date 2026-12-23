// The OpenCode plugin: its terminal part only, built into one tui.js by install.sh with a config.json (port, token file) next to it.
// It must never be felt: no message, no key, nothing waits for it, every error is swallowed.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { Terminal, type Host } from '../../adapters/opencode'
import { portOf, post, tokenOf } from '../../adapters/send'
import type { WireEvent } from '../../shared/wire'

const LOOK_MS = 500
const BEAT_MS = 15_000
const CAP = 500

const quiet = <T>(f: () => T): T | undefined => {
  try {
    return f()
  } catch {
    return undefined
  }
}

function envOf(dir: string): Record<string, string | undefined> {
  const c = quiet(() => JSON.parse(readFileSync(join(dir, 'config.json'), 'utf8')) as Record<string, unknown>)
  return { ...process.env, ...(c ? { OPENSPACE_PORT: String(c.port), OPENSPACE_TOKEN_FILE: String(c.tokenFile) } : {}) }
}

// One post at a time, so that the daemon gets the events in order. What cannot be sent is dropped: the next beat repairs it.
export function sender(send: (events: WireEvent[]) => Promise<unknown>): (events: WireEvent[]) => Promise<void> {
  let waiting: WireEvent[] = []
  let running: Promise<void> | null = null
  const drain = async (): Promise<void> => {
    while (waiting.length > 0) {
      const batch = waiting
      waiting = []
      await send(batch).catch(() => {})
    }
    running = null
  }
  return (events) => {
    waiting.push(...events)
    if (waiting.length > CAP) waiting.splice(0, waiting.length - CAP)
    return (running ??= drain())
  }
}

export function hostOf(c: any): Host {
  return {
    screen: () => quiet(() => { const r = c.ui.router.current(); return r?.type === 'session' && typeof r.sessionID === 'string' ? r.sessionID : undefined }),
    session: (id) => quiet(() => c.data.session.get(id)),
    running: (id) => { const s = quiet(() => c.data.session.status(id)); return typeof s === 'string' ? s === 'running' : undefined },
    family: (id) => quiet(() => c.data.session.family(id)),
    asks: (id) => quiet(() => c.data.session.permission.list(id)),
    forms: (id) => quiet(() => c.data.session.form.list(id)),
    branch: (location) => quiet(() => c.data.location.vcs.info(location)),
    models: (location) => quiet(() => c.data.location.model.list(location)),
  }
}

export default {
  id: 'openspace',
  setup(c: any) {
    const env = envOf(import.meta.dir)
    const push = sender((events) => post(events, { port: portOf(env), token: tokenOf(env) }))
    const terminal = new Terminal(hostOf(c), process.pid)
    const run = (f: () => WireEvent[]): void => void quiet(() => { const out = f(); if (out.length > 0) void push(out) })
    const stop = c.data.listen((e: any) => run(() => terminal.event(e?.details)))
    const look = setInterval(() => run(() => terminal.look()), LOOK_MS)
    const beat = setInterval(() => run(() => terminal.beat()), BEAT_MS)
    run(() => terminal.look())
    return () => {
      clearInterval(look)
      clearInterval(beat)
      quiet(() => stop())
      return push(quiet(() => terminal.close()) ?? [])
    }
  },
}
