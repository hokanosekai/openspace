// What the page costs, against another version of it: made-up sessions, headless Chrome, both versions at the same time so that a busy machine slows them alike. Only compare the two columns of one line.
// Run it from the repo: git worktree add ../before v0.12.0 && bun scripts/perf.ts ../before [scene...] (CHROME=<path> for another browser).
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

// usage= is for the versions before 0.14.0, whose sky was the quota.
type Scene = { query: string; sessions: number; idle?: boolean; hidden?: boolean }
const SCENES: Record<string, Scene> = {
  work: { query: 'time=14:00&weather=clear&date=2026-06-21&usage=10', sessions: 8 },
  storm: { query: 'time=22:30&weather=storm&date=2026-06-21&usage=95', sessions: 8 },
  idle: { query: 'time=14:00&weather=clear&date=2026-06-21&usage=10', sessions: 8, idle: true },
  snow: { query: 'time=22:30&weather=heavy-snow&date=2026-01-15&usage=80', sessions: 8 },
  fog: { query: 'time=14:00&weather=fog&date=2026-10-20&usage=80', sessions: 8 },
  empty: { query: 'time=14:00&weather=clear&date=2026-06-21&usage=10', sessions: 0 },
  hidden: { query: 'time=14:00&weather=clear&date=2026-06-21&usage=10', sessions: 8, hidden: true },
}
const SECONDS = 12
type Cost = { script: number; tick: number } // % of a core, ms
const ROOT = join(import.meta.dir, '..')
const [cmd, ...rest] = process.argv.slice(2)

if (cmd === '--one') {
  const [root, scene] = rest as [string, string]
  console.log(JSON.stringify(await measure(root, SCENES[scene] as Scene)))
  process.exit(0)
}
if (!cmd) { console.error('usage: bun scripts/perf.ts <checkout of the other version> [scene...]'); process.exit(2) }
const names = rest.length > 0 ? rest : Object.keys(SCENES)
const wrong = names.find((n) => !(n in SCENES))
if (wrong) { console.error(`no scene "${wrong}": ${Object.keys(SCENES).join(', ')}`); process.exit(2) }
const one = async (root: string, scene: string): Promise<Cost> => {
  const p = Bun.spawn(['bun', import.meta.path, '--one', resolve(root), scene], { stdout: 'pipe', stderr: 'inherit' })
  const out = await new Response(p.stdout).text()
  if ((await p.exited) !== 0) throw new Error(`${scene} in ${root} failed`)
  return JSON.parse(out) as Cost
}
console.log('scene     script (% of a core)   a tick (ms)      script divided by')
for (const scene of names) {
  const [a, b] = await Promise.all([one(cmd, scene), one(ROOT, scene)])
  const pair = (k: keyof Cost, w: number): string => `${a[k].toFixed(1)} -> ${b[k].toFixed(1)}`.padEnd(w)
  console.log(`${scene.padEnd(10)}${pair('script', 23)}${pair('tick', 17)}${b.script > 0 ? (a.script / b.script).toFixed(1) : '-'}`)
}

async function measure(root: string, scene: Scene): Promise<Cost> {
  const free = Bun.serve({ port: 0, hostname: '127.0.0.1', fetch: () => new Response() })
  const port = String(free.port)
  await free.stop(true)
  const TMP = mkdtempSync(join(tmpdir(), 'openspace-perf-'))
  const BASE = `http://127.0.0.1:${port}`
  const env = { ...process.env, OPENSPACE_DIR: join(TMP, 'state'), OPENSPACE_PORT: port, OPENSPACE_PUBLIC: join(TMP, 'dist') }
  const started: Bun.Subprocess[] = []
  const start = (c: string[], stderr: 'ignore' | 'pipe' = 'ignore') => { const p = Bun.spawn(c, { env, stdout: 'ignore', stderr }); started.push(p); return p }
  const stop = async (): Promise<void> => {
    clearTimeout(giveUp)
    for (const p of started) p.kill()
    await Promise.all(started.map((p) => p.exited))
    rmSync(TMP, { recursive: true, force: true, maxRetries: 5 })
  }
  const giveUp = setTimeout(() => { console.error('too slow, giving up'); void stop().finally(() => process.exit(1)) }, 80_000)
  try {
    const built = await Bun.build({ entrypoints: [join(root, 'web', 'main.ts')], outdir: join(TMP, 'dist'), target: 'browser', minify: true })
    if (!built.success) throw new Error('the page does not build')
    for (const f of ['index.html', 'style.css']) await Bun.write(join(TMP, 'dist', f), Bun.file(join(root, 'web', f)))
    const daemon = join(ROOT, 'daemon', 'main.ts') // the same for both: only the page is measured
    start(['bun', daemon])
    const link = (await new Response(Bun.spawn(['bun', daemon, 'pair'], { env }).stdout).text()).trim()
    const token = (await Bun.file(join(TMP, 'state', 'token')).text()).trim()
    for (let i = 0; i < 50; i++) { try { await fetch(BASE); break } catch { await Bun.sleep(100) } }
    let seq = 0
    for (let i = 0; i < scene.sessions; i++) {
      const who = { agent: ['claude-code', 'codex', 'opencode', 'antigravity'][i % 4], pid: start(['sleep', '120']).pid, sid: `perf-${i}`, epoch: 1 }
      const events = [
        { kind: 'session', cwdName: 'lighthouse', repo: 'lighthouse', title: `Session ${i}`, branch: 'main' },
        { kind: 'step', ctxTokens: 100_000 * (i % 5), ctxWindow: 1_000_000 },
        ...(scene.idle ? [] : [{ kind: 'turn', phase: 'start' }, { kind: 'tool', phase: 'start', id: 't', tool: i % 2 ? 'Bash' : 'Edit' }]),
      ].map((e) => ({ ...who, seq: seq++, ...e }))
      const r = await fetch(`${BASE}/ingest`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Openspace-Token': token }, body: JSON.stringify(events) })
      if (r.status !== 204) throw new Error(`ingest answered ${r.status}`)
    }

    const chrome = start([process.env.CHROME ?? 'google-chrome-stable', '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${join(TMP, 'chrome')}`, '--window-size=1920,1080', '--hide-scrollbars', '--no-first-run', 'about:blank'], 'pipe')
    let log = '', debug = ''
    for await (const c of chrome.stderr as ReadableStream<Uint8Array>) {
      log += new TextDecoder().decode(c)
      debug = /127\.0\.0\.1:(\d+)\/devtools/.exec(log)?.[1] ?? ''
      if (debug) break
    }
    const newTab = async () => (await (await fetch(`http://127.0.0.1:${debug}/json/new?about:blank`, { method: 'PUT' })).json()) as { id: string; webSocketDebuggerUrl: string }
    const ws = new WebSocket((await newTab()).webSocketDebuggerUrl)
    await new Promise((r) => { ws.onopen = r })
    const waiting = new Map<number, (v: any) => void>()
    let id = 0
    ws.onmessage = (m) => { const j = JSON.parse(String(m.data)); waiting.get(j.id)?.(j.result) }
    const call = (method: string, params: object = {}) => new Promise<any>((r) => { waiting.set(++id, r); ws.send(JSON.stringify({ id, method, params })) })
    const js = async (expression: string) => (await call('Runtime.evaluate', { expression, returnByValue: true })).result?.value
    const script = async (): Promise<number> => (await call('Performance.getMetrics')).metrics.find((m: { name: string }) => m.name === 'ScriptDuration').value
    await call('Page.enable')
    await call('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false })
    // times the callback of the 100 ms interval, the loop of the page
    await call('Page.addScriptToEvaluateOnNewDocument', { source: `{ const real = setInterval; window.ticks = []; window.setInterval = (f, ms, ...a) => real(ms === 100 ? () => { const t = performance.now(); f(); ticks.push(performance.now() - t) } : f, ms, ...a) }` })
    await call('Page.navigate', { url: link })
    await Bun.sleep(1000)
    await call('Page.navigate', { url: `${BASE}/?${scene.query}` })
    await Bun.sleep(1500)
    await js(`[...document.querySelectorAll('.slab')].find((s) => s.outerHTML.includes('lighthouse'))?.click()`)
    if (scene.hidden) await fetch(`http://127.0.0.1:${debug}/json/activate/${(await newTab()).id}`)
    await Bun.sleep(11_000) // everybody walks to their place
    if (Boolean(await js('document.hidden')) !== Boolean(scene.hidden)) throw new Error('the tab is not hidden or shown as asked')
    await call('Performance.enable', { timeDomain: 'threadTicks' }) // CPU time, not time on the clock
    await js('ticks.length = 0')
    const before = await script(), t0 = performance.now()
    await Bun.sleep(SECONDS * 1000)
    const used = (await script()) - before, spent = (performance.now() - t0) / 1000
    if (Number(await js('ticks.length')) === 0) throw new Error('the page never drew')
    const ticks = (JSON.parse(await js('JSON.stringify(ticks)')) as number[]).sort((a, b) => a - b)
    return { script: (used / spent) * 100, tick: ticks[ticks.length >> 1] ?? 0 }
  } finally {
    await stop()
  }
}
