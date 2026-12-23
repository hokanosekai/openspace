import { describe, expect, test } from 'bun:test'
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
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
  test('moves the token and the office once, private, and leaves a link where a 0.11 plugin looks', () => {
    const { from, to, run } = setup({ token: 'T', 'state.json': 'S' })
    expect(run()).toBe(0)
    expect([readFileSync(join(to, 'token'), 'utf8'), readFileSync(join(to, 'state.json'), 'utf8')]).toEqual(['T', 'S'])
    expect([statSync(to).mode & 0o777, statSync(join(to, 'token')).mode & 0o777]).toEqual([0o700, 0o600])
    expect([readFileSync(join(from, 'token'), 'utf8'), readdirSync(from), lstatSync(join(from, 'token')).isSymbolicLink()]).toEqual(['T', ['token'], true])
    expect(run()).toBe(0) // nothing left to move
    expect(readFileSync(join(to, 'token'), 'utf8')).toBe('T')
    const other = join(to, '..', 'elsewhere') // the link is not the token: another state folder does not get it
    expect([Bun.spawnSync(['bash', MOVE, from, other]).exitCode, existsSync(other)]).toEqual([0, false])
    rmSync(join(to, 'token')) // renewed: a dead link is not a token to move
    expect([run(), existsSync(join(to, 'token'))]).toEqual([0, false])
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

describe('agents.sh', () => {
  const AGENTS = join(import.meta.dir, '..', 'scripts', 'agents.sh')
  // A home, the commands it has, the files it has. Only the commands named here and the system ones are on PATH.
  const look = (commands: string[], files: Record<string, string>, env: Record<string, string> = {}) => {
    const home = mkdtempSync(join(tmpdir(), 'os agents-'))
    mkdirSync(join(home, 'bin'))
    for (const c of ['bash', 'grep']) symlinkSync(Bun.which(c) as string, join(home, 'bin', c))
    for (const c of commands) writeFileSync(join(home, 'bin', c), '#!/bin/sh\necho started >> "$HOME/started"\n', { mode: 0o755 })
    for (const [f, text] of Object.entries(files)) { mkdirSync(join(home, f, '..'), { recursive: true }); writeFileSync(join(home, f), text) }
    const r = Bun.spawnSync([join(home, 'bin', 'bash'), AGENTS], { env: { HOME: home, PATH: join(home, 'bin'), ...Object.fromEntries(Object.entries(env).map(([k, v]) => [k, join(home, v)])) } })
    expect([r.exitCode, r.stderr.toString(), existsSync(join(home, 'started'))]).toEqual([0, '', false])
    return r.stdout.toString().trim().split('\n').filter(Boolean)
  }
  const ALL = ['claude', 'codex', 'antigravity', 'opencode']
  test('nothing on the machine, nothing said', () => expect(look([], {})).toEqual([]))
  test('found, none followed', () => {
    expect(look(ALL, { '.claude/settings.json': '{}', '.codex/config.toml': '[plugins."other@x"]' })).toEqual(['claude no Claude Code', 'codex no Codex', 'antigravity no Antigravity', 'opencode no OpenCode'])
  })
  test('found and followed, a plugin that is turned off included', () => {
    const files = { '.claude/settings.json': '{"enabledPlugins":{"openspace@openspace":false}}', '.codex/config.toml': '[plugins."openspace@openspace"]\nenabled = true\n', '.gemini/config/plugins/openspace': '', '.config/opencode/plugins/openspace': '' }
    expect(look(ALL, files).map((l) => l.split(' ')[1])).toEqual(['yes', 'yes', 'yes', 'yes'])
  })
  test('the folders the agents were moved to', () => {
    const files = { 'c/plugins/installed_plugins.json': '{"openspace@openspace":[]}', 'x/config.toml': '[plugins."openspace@openspace"]', 'conf/opencode/plugins/openspace': '' }
    expect(look(['claude', 'codex', 'opencode'], files, { CLAUDE_CONFIG_DIR: 'c', CODEX_HOME: 'x', XDG_CONFIG_HOME: 'conf' }).map((l) => l.split(' ')[1])).toEqual(['yes', 'yes', 'yes'])
  })
  test('Antigravity without its command: its folder is enough, the one of Gemini CLI is not', () => {
    expect(look([], { '.gemini/antigravity/x': '' })).toEqual(['antigravity no Antigravity'])
    expect(look([], { '.gemini/settings.json': '{}' })).toEqual([])
  })
})
