import { describe, expect, test } from 'bun:test'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { startServer } from '../daemon/server'
import { answerFor, eventsFor, main, MAX_STDIN, readCapped } from './hook'
import { find, load } from './testkit'

const TOKEN = 'a'.repeat(64)
const HOOK = join(import.meta.dir, 'hook.ts')
const tmp = () => mkdtempSync(join(tmpdir(), 'os-hook-'))
async function* once(s: string) { yield new TextEncoder().encode(s) }
const tokenFile = () => { const f = join(tmp(), 'token'); writeFileSync(f, `${TOKEN}\n`); return f }
const daemon = () => {
  const pub = tmp()
  writeFileSync(join(pub, 'index.html'), '<p>room</p>')
  return startServer({ port: 0, token: TOKEN, publicDir: pub, alive: () => true, sweepMs: 60_000, pingMs: 60_000 })
}
const run = async (argv: string[], stdin: AsyncIterable<Uint8Array>, env: Record<string, string>) => {
  const out: string[] = []
  const code = await main(argv, stdin, { env, ppid: 4321, write: (s) => { out.push(s) } })
  return { code, out: out.join('') }
}

describe('answers', () => {
  test('Antigravity must print {}, Codex prints nothing', () => {
    expect(answerFor('antigravity')).toBe('{}\n')
    expect(answerFor('codex')).toBe('')
    expect(answerFor('whatever')).toBe('')
  })
})

describe('readCapped', () => {
  test('returns the text, and null past the cap', async () => {
    expect(await readCapped(once('{"a":1}'))).toBe('{"a":1}')
    async function* big() { yield new Uint8Array(MAX_STDIN + 1) }
    expect(await readCapped(big())).toBeNull()
  })
})

describe('eventsFor', () => {
  test('routes to the mapper of the agent, nothing for an unknown agent or bad JSON', () => {
    const r = find(load('codex'), 'Stop')
    expect(eventsFor('codex', 'Stop', JSON.stringify(r.payload), 7).length).toBe(2)
    expect(eventsFor('nope', 'Stop', JSON.stringify(r.payload), 7)).toEqual([])
    expect(eventsFor('codex', 'Stop', 'not json', 7)).toEqual([])
    expect(eventsFor('codex', 'Stop', '', 7)).toEqual([])
  })
})

describe('main', () => {
  test('the answer is given and the code is 0 on garbage input, for every agent', async () => {
    for (const [agent, answer] of [['antigravity', '{}\n'], ['codex', ''], ['unknown', '']] as const) {
      const r = await run([agent, 'Stop'], once('not json'), { OPENSPACE_PORT: '9', OPENSPACE_TOKEN_FILE: tokenFile() })
      expect(r).toEqual({ code: 0, out: answer })
    }
  })
  test('oversized input is dropped without a post, the answer still given', async () => {
    let posts = 0
    async function* big() { yield new Uint8Array(MAX_STDIN + 1) }
    const out: string[] = []
    const code = await main(['antigravity', 'Stop'], big(), { env: {}, ppid: 1, write: (s) => { out.push(s) }, send: async () => { posts++; return true } })
    expect([code, out.join(''), posts]).toEqual([0, '{}\n', 0])
  })
  test('the answer is given when the daemon is down', async () => {
    const payload = JSON.stringify(find(load('antigravity'), 'Stop').payload)
    const r = await run(['antigravity', 'Stop'], once(payload), { OPENSPACE_PORT: '9', OPENSPACE_TOKEN_FILE: tokenFile() })
    expect(r).toEqual({ code: 0, out: '{}\n' })
  })
  test('the answer is given within the timeout when the daemon is slow', async () => {
    const slow = Bun.serve({ port: 0, hostname: '127.0.0.1', fetch: async () => { await Bun.sleep(2500); return new Response(null, { status: 204 }) } })
    try {
      const payload = JSON.stringify(find(load('antigravity'), 'Stop').payload)
      const t0 = Date.now()
      const r = await run(['antigravity', 'Stop'], once(payload), { OPENSPACE_PORT: String(slow.port), OPENSPACE_TOKEN_FILE: tokenFile() })
      expect(r).toEqual({ code: 0, out: '{}\n' })
      expect(Date.now() - t0).toBeLessThan(1500)
    } finally {
      slow.stop(true)
    }
  })
  test('a write that throws does not change the exit code', async () => {
    const code = await main(['antigravity', 'Stop'], once('{}'), { env: {}, ppid: 1, write: () => { throw new Error('EPIPE') } })
    expect(code).toBe(0)
  })
})

describe('the real entry point', () => {
  test('delivers an event to the daemon with the parent pid, and answers', async () => {
    const srv = daemon()
    try {
      const payload = JSON.stringify({ session_id: 'e2e-1', cwd: '/w/app', model: 'm' })
      const proc = Bun.spawn([process.execPath, HOOK, 'codex', 'SessionStart'], {
        stdin: new Blob([payload]), stdout: 'pipe', env: { ...process.env, OPENSPACE_PORT: String(srv.server.port), OPENSPACE_TOKEN_FILE: tokenFile() },
      })
      expect(await new Response(proc.stdout).text()).toBe('')
      expect(await proc.exited).toBe(0)
      expect([...srv.state.sessions.values()][0]).toMatchObject({ agent: 'codex', sid: 'e2e-1', pid: process.pid, cwdName: 'app', model: 'm' })
    } finally {
      srv.stop()
    }
  })
  test('prints {} for Antigravity and exits 0 even with the daemon down', async () => {
    const proc = Bun.spawn([process.execPath, HOOK, 'antigravity', 'Stop'], {
      stdin: new Blob(['{}']), stdout: 'pipe', env: { ...process.env, OPENSPACE_PORT: '9', OPENSPACE_TOKEN_FILE: tokenFile() },
    })
    expect(await new Response(proc.stdout).text()).toBe('{}\n')
    expect(await proc.exited).toBe(0)
  })
})
