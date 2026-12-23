import { describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { startServer } from '../daemon/server'
import type { WireEvent } from '../shared/wire'
import { portOf, post, tokenOf } from './send'

const TOKEN = 'a'.repeat(64)
const ev = (over: object = {}): WireEvent => ({ agent: 'codex', pid: 900, sid: 'c1', epoch: 0, seq: 0, kind: 'session', cwdName: 'repo', repo: 'repo', ...over }) as WireEvent
const tmp = () => mkdtempSync(join(tmpdir(), 'os-send-'))

describe('portOf', () => {
  test('OPENSPACE_PORT, else 7477, and 7477 again for a bad value', () => {
    expect(portOf({ OPENSPACE_PORT: '8123' })).toBe(8123)
    expect(portOf({})).toBe(7477)
    expect(portOf({ OPENSPACE_PORT: 'x' })).toBe(7477)
    expect(portOf({ OPENSPACE_PORT: '70000' })).toBe(7477)
    expect(portOf({ OPENSPACE_PORT: '0' })).toBe(7477)
  })
})

describe('tokenOf', () => {
  test('reads OPENSPACE_TOKEN_FILE, trimmed', () => {
    const file = join(tmp(), 'tok')
    writeFileSync(file, `${TOKEN}\n`)
    expect(tokenOf({ OPENSPACE_TOKEN_FILE: file })).toBe(TOKEN)
  })
  test('falls back to the token of the state folder', () => {
    const dir = tmp()
    mkdirSync(join(dir, 'openspace'))
    writeFileSync(join(dir, 'openspace', 'token'), `${TOKEN}\n`)
    expect(tokenOf({ OPENSPACE_DIR: join(dir, 'openspace') })).toBe(TOKEN)
  })
  test('an unreadable file gives an empty token, never a throw', () => {
    expect(tokenOf({ OPENSPACE_TOKEN_FILE: join(tmp(), 'missing') })).toBe('')
  })
})

describe('post', () => {
  test('sends the batch as JSON with the token header to 127.0.0.1', async () => {
    const seen: { url: string; init: any }[] = []
    const fake = (async (url: string, init: any) => { seen.push({ url, init }); return new Response(null, { status: 204 }) }) as unknown as typeof fetch
    expect(await post([ev()], { port: 7777, token: TOKEN, fetch: fake })).toBe(true)
    expect(seen[0]?.url).toBe('http://127.0.0.1:7777/ingest')
    expect(seen[0]?.init.method).toBe('POST')
    expect(seen[0]?.init.headers).toEqual({ 'Content-Type': 'application/json', 'X-Openspace-Token': TOKEN })
    expect(JSON.parse(seen[0]?.init.body)[0].kind).toBe('session')
  })
  test('false, no throw, when fetch rejects', async () => {
    const fake = (async () => { throw new Error('refused') }) as unknown as typeof fetch
    expect(await post([ev()], { port: 7777, token: TOKEN, fetch: fake })).toBe(false)
  })
  test('false when the daemon does not answer 204', async () => {
    const fake = (async () => new Response(null, { status: 401 })) as unknown as typeof fetch
    expect(await post([ev()], { port: 7777, token: TOKEN, fetch: fake })).toBe(false)
  })
  test('nothing is sent without events or without a token', async () => {
    let calls = 0
    const fake = (async () => { calls++; return new Response(null, { status: 204 }) }) as unknown as typeof fetch
    expect(await post([], { port: 7777, token: TOKEN, fetch: fake })).toBe(false)
    expect(await post([ev()], { port: 7777, token: '', fetch: fake })).toBe(false)
    expect(calls).toBe(0)
  })
  test('reaches a real daemon', async () => {
    const pub = tmp()
    writeFileSync(join(pub, 'index.html'), '<p>room</p>')
    const srv = startServer({ port: 0, token: TOKEN, publicDir: pub, alive: () => true, sweepMs: 60_000, pingMs: 60_000 })
    try {
      expect(await post([ev()], { port: srv.server.port, token: TOKEN })).toBe(true)
      expect(srv.state.sessions.size).toBe(1)
      expect([...srv.state.sessions.values()][0]).toMatchObject({ agent: 'codex', pid: 900, sid: 'c1' })
    } finally {
      srv.stop()
    }
  })
})
