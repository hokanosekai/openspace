// Helpers shared by the mappers. Nothing here reads a text field of a payload.
import { existsSync } from 'node:fs'

import { lastSegment } from '../shared/redact'
import type { AgentKind, Body, WireEvent } from '../shared/wire'

export type RepoOf = (dir: string) => string
export type Mapper = (event: string, payload: unknown, ppid: number, repoOf?: RepoOf) => WireEvent[]

const MAX_UP = 64

export const rec = (v: unknown): Record<string, unknown> | null => (v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null)
export const str = (v: unknown): string | undefined => (typeof v === 'string' && v !== '' ? v : undefined)

// An error field is tested for emptiness only: its value is never read into an event.
export function nonEmpty(v: unknown): boolean {
  if (typeof v === 'string') return v !== ''
  if (Array.isArray(v)) return v.length > 0
  if (v !== null && typeof v === 'object') return Object.keys(v).length > 0
  return v === true
}

// epoch and seq are 0 and 0: the daemon ignores them for every agent but Claude Code. pid is the tool's host process (the wrapper execs Bun, so the parent stays the host).
export function stamp(agent: AgentKind, sid: string, ppid: number, bodies: Body[]): WireEvent[] {
  return bodies.map((b) => ({ ...b, agent, pid: ppid, sid, epoch: 0, seq: 0 }) as WireEvent)
}

// The base name of the nearest ancestor of dir that holds a .git, else of dir itself. Same rule as the Claude Code mod, so one repo is one floor.
export function repoFromDir(dir: string, exists: (path: string) => boolean = existsSync): string {
  let cur = dir.length > 1 ? dir.replace(/[\\/]+$/, '') : dir
  for (let i = 0; i < MAX_UP && cur !== ''; i++) {
    let found = false
    try {
      found = exists(`${cur}/.git`)
    } catch {
      found = false
    }
    if (found) return lastSegment(cur) || lastSegment(dir)
    const cut = Math.max(cur.lastIndexOf('/'), cur.lastIndexOf('\\'))
    if (cut <= 0) break
    cur = cur.slice(0, cut)
  }
  return lastSegment(dir)
}
