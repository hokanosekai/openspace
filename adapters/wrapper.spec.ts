import { describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const SCRIPT = join(import.meta.dir, '..', 'scripts', 'hook-wrapper.sh')

describe('hook-wrapper.sh', () => {
  test('writes an executable wrapper that execs Bun on the hook with the port and the token file', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'os-wrap-'))
    const fakeBun = join(dir, 'fake bun') // a space in the path checks the quoting
    writeFileSync(fakeBun, '#!/usr/bin/env bash\nprintf "%s|%s|%s|%s\\n" "$$" "$OPENSPACE_PORT" "$OPENSPACE_TOKEN_FILE" "$*"\n', { mode: 0o755 })
    const out = join(dir, 'bin', 'openspace-hook')
    const w = Bun.spawnSync(['bash', SCRIPT, out, fakeBun, '/opt/os dir/adapters/hook.ts', '7999', '/c dir/openspace/token'])
    expect(w.exitCode).toBe(0)
    expect(statSync(out).mode & 0o777).toBe(0o755)

    const run = Bun.spawn([out, 'codex', 'Stop'], { stdout: 'pipe' })
    const text = await new Response(run.stdout).text()
    await run.exited
    const [pid, port, token, args] = text.trim().split('|')
    expect(Number(pid)).toBe(run.pid) // exec: the process Bun runs in is the one the host started, so its parent stays the host
    expect(port).toBe('7999')
    expect(token).toBe('/c dir/openspace/token')
    expect(args).toBe('/opt/os dir/adapters/hook.ts codex Stop')
  })
  test('refuses a call with missing arguments', () => {
    expect(Bun.spawnSync(['bash', SCRIPT, '/tmp/x']).exitCode).not.toBe(0)
  })
})

describe('move-state.sh', () => {
  const MOVE = join(import.meta.dir, '..', 'scripts', 'move-state.sh')
  const setup = (files: Record<string, string>) => {
    const dir = mkdtempSync(join(tmpdir(), 'os move-'))
    const from = join(dir, '.claude', 'openspace'), to = join(dir, 'state', 'openspace')
    mkdirSync(from, { recursive: true })
    for (const [f, text] of Object.entries(files)) writeFileSync(join(from, f), text, { mode: 0o600 })
    return { from, to, run: () => Bun.spawnSync(['bash', MOVE, from, to]).exitCode }
  }
  test('moves the token and the office once, private, and removes the empty folder', () => {
    const { from, to, run } = setup({ token: 'T', 'state.json': 'S' })
    expect(run()).toBe(0)
    expect([readFileSync(join(to, 'token'), 'utf8'), readFileSync(join(to, 'state.json'), 'utf8')]).toEqual(['T', 'S'])
    expect([statSync(to).mode & 0o777, statSync(join(to, 'token')).mode & 0o777]).toEqual([0o700, 0o600])
    expect(existsSync(from)).toBe(false)
    expect(run()).toBe(0) // nothing left to move
  })
  test('never replaces a token, never deletes a file it does not know', () => {
    const a = setup({ token: 'old', 'mine.txt': 'x' })
    mkdirSync(a.to, { recursive: true })
    writeFileSync(join(a.to, 'token'), 'new')
    expect(a.run()).toBe(0)
    expect([readFileSync(join(a.to, 'token'), 'utf8'), existsSync(join(a.from, 'token'))]).toEqual(['new', true])
    const b = setup({ token: 'T', 'mine.txt': 'x' })
    expect(b.run()).toBe(0)
    expect(existsSync(join(b.from, 'mine.txt'))).toBe(true)
  })
})
