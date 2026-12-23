import type { Register } from 'claude-code'
import { expect, test } from 'claude-code/testing'

import { register } from '../hooks/register'

const wait = (ms: number) => new Promise<void>((r) => (globalThis as any).setTimeout(r, ms))

// In its own file: the timers are set by the first session.start of the module.
test('a renewed token is read at the next heartbeat, in our folder first, then where it was until 0.11', async () => {
  let token = 'old'
  const read: string[] = []
  const sent: string[] = []
  const every: { ms: number; fn: () => void }[] = []
  const $: any = {
    process: { hookEnv: async () => ({ CLAUDE_PID: '4312', CLAUDE_CODE_SESSION_ID: 'st' }) },
    env: { get: async () => undefined },
    fs: { read: async (p: string) => { read.push(p); if (!p.includes('/.claude/')) throw new Error('ENOENT'); return token }, exists: async () => false },
    clock: { now: async () => 1, every: (ms: number, fn: () => void) => void every.push({ ms, fn }), after: () => ({ cancel: () => {} }) },
    command: { register: async () => {} },
    session: { id: async () => 'st', cwd: async () => '/w', usage: async () => ({}) },
    agent: { list: async () => [] },
    http: { fetch: async (_u: string, init: any) => (sent.push(init.headers['X-Openspace-Token']), { status: 204 }) },
    store: { get: async () => 0, set: async () => {} },
  }
  const m = new Map<string, Function>()
  register(((event: string, ...args: unknown[]) => {
    const cb = args.at(-1)
    if (typeof cb === 'function') m.set(event, cb)
    return { catch: () => {} }
  }) as unknown as Parameters<Register>[0], {} as Parameters<Register>[1])
  const next = async () => ({})
  await m.get('session.start')!($, { cwd: '/w' }, next)
  await wait(10)
  every.find((t) => t.ms === 250)!.fn()
  await wait(10)
  token = 'new'
  every.find((t) => t.ms === 15_000)!.fn()
  await wait(10)
  await m.get('session.end')!($, { reason: 'exit' }, next)
  await wait(20)
  expect([sent[0], sent.at(-1)]).toEqual(['old', 'new'])
  expect(read.slice(0, 2).map((p) => p.split('/').slice(-4).join('/'))).toEqual(['.local/state/openspace/token', 'undefined/.claude/openspace/token'])
})
