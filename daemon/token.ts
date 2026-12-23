// The shared secret between the mods and the daemon: one file, 0600, in a 0700 folder.
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { chmodSync, linkSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

// The folder of openspace itself, whatever agents are installed: the token and the saved office. hooks/register.ts and install.sh follow the same rule.
export function stateDir(env: Record<string, string | undefined> = process.env): string {
  return env.OPENSPACE_DIR || join(env.HOME ?? '', '.local', 'state', 'openspace')
}

// The token in the file: null when there is no file, '' when it holds something else.
function readToken(file: string): string | null {
  let t: string
  try {
    t = readFileSync(file, 'utf8').trim()
  } catch (err) {
    if ((err as { code?: string }).code === 'ENOENT') return null
    throw err
  }
  if (!/^[0-9a-f]{64}$/.test(t)) return ''
  chmodSync(file, 0o600)
  return t
}

export function ensureToken(dir: string): string {
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  chmodSync(dir, 0o700)
  const file = join(dir, 'token')
  const found = readToken(file)
  if (found) return found
  const t = randomBytes(32).toString('hex')
  const tmp = join(dir, `token.${process.pid}.${randomBytes(4).toString('hex')}.tmp`)
  writeFileSync(tmp, `${t}\n`, { mode: 0o600, flag: 'wx' })
  chmodSync(tmp, 0o600)
  if (found === '') {
    renameSync(tmp, file)
    return t
  }
  // The daemon and `openspaced pair` start together at the first install: a link never replaces a file, so the first one wins and the other takes its token.
  try {
    linkSync(tmp, file)
    return t
  } catch (err) {
    const first = (err as { code?: string }).code === 'EEXIST' ? readToken(file) : null
    if (first) return first
    throw err
  } finally {
    rmSync(tmp, { force: true })
  }
}

// What the page's cookie holds: made from the token, never the token itself. The browser sends a cookie of 127.0.0.1 to every port there, so it must open the page's routes only, never /ingest. A new token makes a new one.
export const pageSecret = (token: string): string => createHmac('sha256', token).update('openspace page').digest('hex')

// The codes of the pairing links: each works once and not for long, since a link can stay in a terminal, a history or a process list.
export const PAIR_TTL_MS = 10 * 60_000
const PAIR_CODES = 16
export class PairCodes {
  private codes = new Map<string, number>() // code -> when it ends

  create(now: number): string {
    for (const [c, end] of this.codes) if (end <= now) this.codes.delete(c)
    if (this.codes.size >= PAIR_CODES) this.codes.delete(this.codes.keys().next().value as string)
    const code = randomBytes(16).toString('hex')
    this.codes.set(code, now + PAIR_TTL_MS)
    return code
  }

  use(code: string | null, now: number): boolean {
    const end = code === null ? undefined : this.codes.get(code)
    if (code === null || end === undefined) return false
    this.codes.delete(code)
    return now < end
  }
}

export function sameToken(given: string | null | undefined, token: string): boolean {
  if (typeof given !== 'string') return false
  const a = Buffer.from(given)
  const b = Buffer.from(token)
  return a.length === b.length && timingSafeEqual(a, b)
}
