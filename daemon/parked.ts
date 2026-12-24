// A Claude Code session sent to the background goes on in a new process. The first one stays open in its terminal, parked: it still beats, but the conversation is not there any more, so it has no desk.
import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

import { remove, type Effects, type Session, type State } from './reduce'

// What Claude Code's own record of a process says: the background job it runs, the one it is parked on.
export type Job = { job?: string; parkedOn?: string }
export type JobOf = (pid: number) => Job

const id = (v: unknown): string | undefined => (typeof v === 'string' && v !== '' ? v : undefined)

// An internal file of Claude Code: when it is missing or has changed, nobody is parked.
export const readJob = (dir: string): JobOf => (pid) => {
  try {
    const o = JSON.parse(readFileSync(join(dir, `${pid}.json`), 'utf8'))
    return { job: id(o.jobId), parkedOn: id(o.parkedJobId) }
  } catch {
    return {}
  }
}

export const sessionsDir = (env: Record<string, string | undefined> = process.env): string => join(env.CLAUDE_CONFIG_DIR || join(env.HOME || homedir(), '.claude'), 'sessions')

// The session that goes on for a parked process. null: not parked, or its job has no desk, and the process keeps its own.
export function goesOnIn(state: State, pid: number, jobOf: JobOf): Session | null {
  const { parkedOn } = jobOf(pid)
  if (parkedOn === undefined) return null
  for (const s of state.sessions.values()) if (s.agent === 'claude-code' && s.pid !== pid && jobOf(s.pid).job === parkedOn) return s
  return null
}

const baseName = (s: Session): string => s.label || s.cwdName

// Parked sessions leave. The one that goes on takes the name back when it only had a number added to it.
export function dropParked(state: State, jobOf: JobOf, fx: Effects): void {
  for (const s of [...state.sessions.values()]) {
    if (s.agent !== 'claude-code') continue
    const next = goesOnIn(state, s.pid, jobOf)
    if (next === null) continue
    remove(state, s.id, fx)
    if (!s.named || !next.named || baseName(s) !== baseName(next)) continue
    next.displayName = s.displayName
    fx.changed.add(next.id)
  }
}
