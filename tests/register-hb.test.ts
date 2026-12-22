import type { Register } from 'claude-code'
import { expect, test } from 'claude-code/testing'

import { register } from '../hooks/register'

const wait = (ms: number) => new Promise<void>((r) => (globalThis as any).setTimeout(r, ms))

// Own file: register.ts keeps its context at module level, and this test drives its heartbeat timer.
function hooks(): Map<string, Function> {
  const m = new Map<string, Function>()
  const on = ((event: string, ...args: unknown[]) => {
    const cb = args.at(-1)
    if (typeof cb === 'function' && !m.has(event)) m.set(event, cb)
    return { catch: () => {} }
  }) as unknown as Parameters<Register>[0]
  register(on, {} as Parameters<Register>[1])
  return m
}

test('no heartbeat leaves before the folder of the session is known: the daemon would take it for a home session', async () => {
  const posts: any[] = []
  const timers: (() => void)[] = []
  const $: any = {
    process: { hookEnv: async () => ({ CLAUDE_PID: '4310', CLAUDE_CODE_SESSION_ID: 's31' }) },
    env: { get: async () => undefined },
    fs: { read: async () => 't', exists: async () => false },
    clock: { now: async () => 1, every: (_ms: number, cb: () => void) => void timers.push(cb) },
    command: { register: async () => {} },
    session: { id: async () => 's31', cwd: () => new Promise<string>(() => {}), usage: async () => ({}) },
    agent: { list: async () => [] },
    http: { fetch: async (_u: string, init: any) => (posts.push(JSON.parse(init.body)), { status: 204 }) },
    store: { get: async () => 0, set: async () => {} },
  }
  const m = hooks()
  const hbs = () => posts.flat().filter((b: any) => b.kind === 'hb')
  const beat = async () => {
    timers[1]?.() // timers: 0 is the flush, 1 the heartbeat
    await wait(20)
    timers[0]?.()
    await wait(20)
  }
  await m.get('session.start')!($, {}, async () => ({})) // the cwd never comes
  await wait(10)
  await beat()
  expect(timers.length).toBe(2)
  expect(hbs()).toEqual([])
  await m.get('session.start')!($, { cwd: '/work/infra' }, async () => ({}))
  await wait(10)
  await beat()
  expect(hbs().at(-1)).toMatchObject({ cwdName: 'infra' })
})
