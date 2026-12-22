// The local logs of Codex and Antigravity, read for a short list of facts: the session name, the context, the quota, the effort.
// These files hold whole conversations. Nothing else than the fields named here is ever taken out, a line is parsed only when it holds the record looked for,
// and anything missing, locked or of an unknown shape is simply no fact: reading must never fail the hook.
import { Database } from 'bun:sqlite'
import { closeSync, fstatSync, openSync, readFileSync, readSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

import { branchOf, gitDirOf } from '../shared/git'
import { redact } from '../shared/redact'
import { effortOf, limitsOf, TITLE_MAX, type Limit } from '../shared/wire'
import { rec, rootOf, str, type LogFacts, type Reader } from './common'

export const TAIL = 512 * 1024

const quiet = <T>(f: () => T | undefined): T | undefined => {
  try {
    return f()
  } catch {
    return undefined
  }
}

const positive = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : undefined)

// The end of a .jsonl file in one read, without the line the cut went through. '' when it is not such a file.
export function tailOf(path: string | undefined, max = TAIL): string {
  if (!path?.endsWith('.jsonl')) return ''
  return quiet(() => {
    const fd = openSync(path, 'r')
    try {
      const st = fstatSync(fd)
      if (!st.isFile()) return ''
      const from = Math.max(0, st.size - max)
      const buf = Buffer.alloc(st.size - from)
      const text = buf.toString('utf8', 0, readSync(fd, buf, 0, buf.length, from))
      return from === 0 ? text : text.slice(text.indexOf('\n') + 1)
    } finally {
      closeSync(fd)
    }
  }) ?? ''
}

// The most recent line that holds `mark` and gives a value, from the end. The marks are cheap filters: `pick` checks the shape.
export function lastOf<T>(text: string, mark: string, pick: (o: Record<string, unknown>) => T | undefined): T | undefined {
  for (let hit = text.lastIndexOf(mark); hit >= 0; ) {
    const start = text.lastIndexOf('\n', hit) + 1
    const end = text.indexOf('\n', hit)
    const o = quiet(() => rec(JSON.parse(text.slice(start, end < 0 ? undefined : end))) ?? undefined)
    const v = o && quiet(() => pick(o))
    if (v !== undefined) return v
    if (start === 0) return undefined
    hit = text.lastIndexOf(mark, start - 1)
  }
  return undefined
}

const WINDOWS: Readonly<Record<number, Limit['kind']>> = { 300: 'five_hour', 10080: 'seven_day' }

// Codex counts its windows in minutes and its resets in seconds.
export function codexLimits(v: unknown): Limit[] {
  const r = rec(v)
  return limitsOf([r?.primary, r?.secondary].flatMap((x) => {
    const w = rec(x)
    const kind = typeof w?.window_minutes === 'number' ? WINDOWS[w.window_minutes] : undefined
    return w && kind ? [{ kind, pct: w.used_percent, ...(typeof w.resets_at === 'number' ? { resetsAt: w.resets_at * 1000 } : {}) }] : []
  }))
}

export function codexFacts(text: string): LogFacts {
  const count = lastOf(text, '"token_count"', (o) => {
    const p = rec(o.payload)
    return o.type === 'event_msg' && p?.type === 'token_count' && rec(p.info) ? p : undefined
  })
  const effort = lastOf(text, '"turn_context"', (o) => (o.type === 'turn_context' ? effortOf(rec(o.payload)?.effort) : undefined))
  const ctxWindow = positive(rec(count?.info)?.model_context_window)
  const limits = codexLimits(count?.rate_limits)
  return { ...(effort ? { effort } : {}), ...(ctxWindow ? { ctxWindow } : {}), ...(limits.length > 0 ? { limits } : {}) }
}

export function codexTitle(index: string, sid: string): string | undefined {
  const name = lastOf(index, sid, (o) => (o.id === sid ? str(o.thread_name) : undefined))
  return name && redact(name, TITLE_MAX)
}

// The prompt of the last model call: the cached part and the new one. The output is left out, its thinking is not sent back.
export function antigravityTokens(text: string): number | undefined {
  return lastOf(text, '"input_tokens"', (o) => {
    const input = positive(o.input_tokens)
    return input === undefined ? undefined : input + (positive(o.cache_read_tokens) ?? 0)
  })
}

// One row, read only. The app keeps the file open in WAL mode: a lock is waited for 50 ms, then there is no title this time.
export function antigravityTitle(file: string, conversation: string): string | undefined {
  return quiet(() => {
    const db = new Database(file, { readonly: true })
    try {
      db.run('PRAGMA busy_timeout = 50')
      const row = rec(db.query('SELECT title FROM conversation_summaries WHERE conversation_id = ?').get(conversation))
      const title = str(row?.title)
      return title && redact(title, TITLE_MAX)
    } finally {
      db.close()
    }
  })
}

export function branchIn(dir: string, home = homedir()): string | undefined {
  const root = rootOf(dir, undefined, home)
  if (root === null) return undefined
  const read = (p: string): string | undefined => quiet(() => readFileSync(p, 'utf8'))
  const head = read(join(root, '.git', 'HEAD'))
  if (head !== undefined) return branchOf(head)
  const real = gitDirOf(read(join(root, '.git')) ?? '', root)
  return real === undefined ? undefined : branchOf(read(join(real, 'HEAD')) ?? '')
}

const ID = /^[A-Za-z0-9-]{8,64}$/ // an id is part of a path below

export function logs(home = homedir(), env: Record<string, string | undefined> = process.env): Reader {
  const gemini = join(home, '.gemini', 'antigravity')
  return {
    branch: (dir) => branchIn(dir, home),
    codex: (sid, transcript) => {
      const title = codexTitle(tailOf(join(env.CODEX_HOME || join(home, '.codex'), 'session_index.jsonl')), sid)
      return { ...codexFacts(tailOf(transcript)), ...(title ? { title } : {}) }
    },
    antigravity: (conversation, transcript) => {
      if (!ID.test(conversation)) return {}
      // the short log has the same token lines as the full one, in half the size
      const short = tailOf(join(gemini, 'brain', conversation, '.system_generated', 'logs', 'transcript.jsonl'))
      const ctxTokens = antigravityTokens(short || tailOf(transcript))
      const title = antigravityTitle(join(gemini, 'conversation_summaries.db'), conversation)
      return { ...(title ? { title } : {}), ...(ctxTokens === undefined ? {} : { ctxTokens }) }
    },
  }
}
