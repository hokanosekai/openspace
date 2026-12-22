// openspace-hook <agent> <event>: one hook call in (JSON on stdin), events out to the local daemon, the tool answered.
// It never fails the tool: any error is swallowed, the answer is always given, the exit code is always 0.
import type { WireEvent } from '../shared/wire'
import { mapAntigravity } from './antigravity'
import { mapCodex } from './codex'
import { repoFromDir, type Reader } from './common'
import { logs } from './logs'
import { portOf, post, tokenOf } from './send'

export const MAX_STDIN = 1024 * 1024

export type Deps = { env: Record<string, string | undefined>; ppid: number; write: (s: string) => void; send?: typeof post }

// Antigravity wants {} on stdout, Codex wants nothing.
export const answerFor = (agent: string): string => (agent === 'antigravity' ? '{}\n' : '')

// Past the cap the input is dropped whole: a payload that big is not one of ours.
export async function readCapped(stream: AsyncIterable<Uint8Array>, max = MAX_STDIN): Promise<string | null> {
  const chunks: Uint8Array[] = []
  let total = 0
  for await (const c of stream) {
    total += c.byteLength
    if (total > max) return null
    chunks.push(c)
  }
  return Buffer.concat(chunks).toString('utf8')
}

export function eventsFor(agent: string, event: string, raw: string, ppid: number, reader: Reader = logs()): WireEvent[] {
  let payload: unknown
  try {
    payload = JSON.parse(raw)
  } catch {
    return []
  }
  if (agent === 'codex') return mapCodex(event, payload, ppid, repoFromDir, reader)
  if (agent === 'antigravity') return mapAntigravity(event, payload, ppid, repoFromDir, reader)
  return []
}

export async function main(argv: string[], stdin: AsyncIterable<Uint8Array>, d: Deps): Promise<number> {
  const [agent = '', event = ''] = argv
  try {
    const raw = await readCapped(stdin)
    const events = raw === null ? [] : eventsFor(agent, event, raw, d.ppid)
    if (events.length > 0) await (d.send ?? post)(events, { port: portOf(d.env), token: tokenOf(d.env) })
  } catch {
    // a hook must never fail the tool
  }
  try {
    d.write(answerFor(agent))
  } catch {
    // the pipe may be closed: nothing to do
  }
  return 0
}

if (import.meta.main) {
  const out: string[] = []
  const code = await main(process.argv.slice(2), Bun.stdin.stream(), { env: process.env, ppid: process.ppid, write: (s) => { out.push(s) } })
  await Bun.write(Bun.stdout, out.join(''))
  process.exit(code)
}
