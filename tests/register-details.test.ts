import type { Register } from 'claude-code'
import { expect, test } from 'claude-code/testing'

import { register } from '../hooks/register'

const wait = (ms: number) => new Promise<void>((r) => (globalThis as any).setTimeout(r, ms))

test('the heartbeat carries the session name, the branch of a worktree and the effort, for the folder it was started in, and nothing else of the session file', async () => {
  const sent: any[] = []
  let root = '/w/app/src'
  const every: { ms: number; fn: () => void }[] = []
  const files: Record<string, string> = {
    '/home/me/.local/state/openspace/token': 'tok',
    '/home/me/.claude/sessions/4401.json': JSON.stringify({ pid: 4401, name: 'Fix the lift token=abc123', cwd: '/CANARY', status: 'CANARY' }),
    '/w/app/.git': 'gitdir: /r/.git/worktrees/app\n',
    '/r/.git/worktrees/app/HEAD': 'ref: refs/heads/feat/x\n',
  }
  const $: any = {
    process: { hookEnv: async () => ({ CLAUDE_PID: '4401', CLAUDE_CODE_SESSION_ID: 'sd' }) },
    env: { get: async (k: string) => (k === 'HOME' ? '/home/me' : undefined) },
    fs: { read: async (p: string) => { if (files[p] === undefined) throw new Error('ENOENT'); return files[p] }, exists: async (p: string) => files[p] !== undefined },
    clock: { now: async () => 1, every: (ms: number, fn: () => void) => void every.push({ ms, fn }), after: () => ({ cancel: () => {} }) },
    command: { register: async () => {} },
    session: { id: async () => 'sd', cwd: async () => '/other/place', root: async () => root, model: async () => 'claude-opus-5-6', usage: async () => ({}) },
    agent: { list: async () => [] },
    http: { fetch: async (_u: string, init: any) => (sent.push(...JSON.parse(init.body)), { status: 204 }) },
    store: { get: async () => 0, set: async () => {} },
  }
  const m = new Map<string, Function>()
  register(((event: string, ...args: unknown[]) => {
    const cb = args.at(-1)
    if (typeof cb === 'function') m.set(event, cb)
    return { catch: () => {} }
  }) as unknown as Parameters<Register>[0], {} as Parameters<Register>[1])
  const next = async () => ({})
  await m.get('session.start')!($, { cwd: '/other/place' }, next)
  await wait(20)
  every.find((t) => t.ms === 250)!.fn()
  await wait(20)
  expect(sent.filter((e) => e.kind === 'hb').at(-1)).toMatchObject({ model: 'claude-opus-5-6', repo: 'app' })
  expect(JSON.stringify(sent).includes('place')).toBe(false)
  for await (const _ of m.get('turn.step')!($, { model: 'm', effort: 'high' }, async function* () { yield 1 })) { /* drain */ }
  for await (const _ of m.get('turn.step')!($, { model: 'm', effort: 'low', agentId: 'a1' }, async function* () { yield 1 })) { /* drain */ }
  every.find((t) => t.ms === 15_000)!.fn()
  await wait(20)
  every.find((t) => t.ms === 250)!.fn()
  await wait(20)
  const last = sent.filter((e) => e.kind === 'hb').at(-1)
  // the same process, reloaded for a folder that is in no repo
  root = '/plain'
  await m.get('session.start')!($, { cwd: '/w/app/src' }, next)
  await wait(20)
  await m.get('session.end')!($, { reason: 'exit' }, next)
  await wait(20)
  expect(sent.filter((e) => e.kind === 'hb').at(-1)).toMatchObject({ repo: 'plain', branch: '' })
  expect(last).toMatchObject({ title: 'Fix the lift ***', branch: 'feat/x', effort: 'high', repo: 'app', cwdName: 'src' })
  expect(JSON.stringify(sent).includes('CANARY')).toBe(false)
})
