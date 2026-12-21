import { describe, expect, test } from 'bun:test'
import { mkdtempSync, statSync, writeFileSync } from 'node:fs'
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
