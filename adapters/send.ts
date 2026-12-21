// Posts adapter events to the local daemon. Port and token come from the wrapper's environment, else from the same place the daemon uses. No retry, no outbox: a lost batch is repaired by the next event.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { configDir } from '../daemon/token'
import type { WireEvent } from '../shared/wire'

export const TIMEOUT_MS = 500

type Env = Record<string, string | undefined>

export function portOf(env: Env = process.env): number {
  const n = Number(env.OPENSPACE_PORT ?? 7477)
  return Number.isInteger(n) && n > 0 && n < 65536 ? n : 7477
}

export function tokenOf(env: Env = process.env): string {
  const file = env.OPENSPACE_TOKEN_FILE || join(configDir(env), 'token')
  try {
    return readFileSync(file, 'utf8').trim()
  } catch {
    return ''
  }
}

export async function post(events: WireEvent[], o: { port: number; token: string; fetch?: typeof fetch }): Promise<boolean> {
  if (events.length === 0 || o.token === '') return false
  try {
    const r = await (o.fetch ?? fetch)(`http://127.0.0.1:${o.port}/ingest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Openspace-Token': o.token },
      body: JSON.stringify(events),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    return r.status === 204
  } catch {
    return false
  }
}
