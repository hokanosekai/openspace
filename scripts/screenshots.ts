// Takes the pictures of the README: a scratch daemon, made-up sessions, headless Chrome. Nothing of the real sessions of this machine is read.
// Run it from the repo: bun scripts/screenshots.ts (CHROME=<path> for another browser).
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const ROOT = join(import.meta.dir, '..')
const OUT = join(ROOT, 'docs', 'images')
const TMP = mkdtempSync(join(tmpdir(), 'openspace-shots-'))
const PORT = '17493'
const BASE = `http://127.0.0.1:${PORT}`
const env = { ...process.env, OPENSPACE_DIR: join(TMP, 'conf', 'openspace'), OPENSPACE_PORT: PORT, OPENSPACE_PUBLIC: join(TMP, 'dist') }
const started: Bun.Subprocess[] = []
const start = (cmd: string[], o: { err?: boolean } = {}) => {
  const p = Bun.spawn(cmd, { env, stdout: 'ignore', stderr: o.err ? 'pipe' : 'ignore' })
  started.push(p)
  return p
}
const giveUp = setTimeout(() => { console.error('too slow, giving up'); stop(); process.exit(1) }, 90_000)
function stop(): void {
  clearTimeout(giveUp)
  for (const p of started) p.kill()
  rmSync(TMP, { recursive: true, force: true })
}

type Fake = { agent?: string; repo: string; title: string; branch: string; model: string; effort?: string; mode?: string; cost?: number; ctx: [number, number]; quota?: [number, number]; tool?: string; perm?: boolean; idle?: boolean; subagents?: [string, string][] }
const CLAUDE = 'claude-opus-5-6', SONNET = 'claude-sonnet-5-6'
const FAKES: Fake[] = [
  { repo: 'lighthouse', title: 'Rework the login flow', branch: 'feat/login', model: CLAUDE, effort: 'high', cost: 4.2, ctx: [312_000, 1_000_000], tool: 'Edit' },
  { repo: 'lighthouse', title: 'Fix the flaky upload test', branch: 'main', model: SONNET, effort: 'medium', cost: 0.86, ctx: [88_000, 1_000_000], tool: 'Bash' },
  { agent: 'codex', repo: 'lighthouse', title: 'Speed up the image pipeline', branch: 'perf/images', model: 'gpt-6.3-astra', effort: 'medium', mode: 'default', ctx: [141_000, 258_400], quota: [31, 36], tool: 'Bash' },
  { agent: 'antigravity', repo: 'lighthouse', title: 'Sketch the new settings page', branch: 'main', model: 'gemini-4-neon-medium', ctx: [64_000, 0], tool: 'view_file' },
  { repo: 'lighthouse', title: 'Release checklist', branch: 'main', model: SONNET, effort: 'low', cost: 0.31, ctx: [41_000, 1_000_000], tool: 'Bash', perm: true },
  { repo: 'lighthouse', title: 'Review the payment module', branch: 'review/pay', model: CLAUDE, effort: 'high', cost: 6.05, ctx: [402_000, 1_000_000], subagents: [['Explore', 'Map the module'], ['reviewer', 'Check the edge cases'], ['general-purpose', 'Run the test suite']] },
  { agent: 'opencode', repo: 'lighthouse', title: 'Tidy up the CSS', branch: 'style/tidy', model: 'deepseek-v4-pro', effort: 'high', cost: 0.42, ctx: [120_000, 1_048_576], tool: 'edit' },
  { repo: 'tidepool', title: 'Port the parser to Rust', branch: 'rust', model: CLAUDE, effort: 'xhigh', cost: 9.4, ctx: [530_000, 1_000_000], tool: 'Edit' },
  { agent: 'codex', repo: 'tidepool', title: 'Write the benchmarks', branch: 'bench', model: 'gpt-6.3-astra', effort: 'high', ctx: [99_000, 258_400], tool: 'Bash' },
  { repo: 'postcards', title: 'Translate the emails', branch: 'main', model: 'claude-haiku-5-5', cost: 0.12, ctx: [22_000, 200_000], idle: true },
]

let seq = 0
async function send(f: Fake, i: number, pid: number, bodies: object[]): Promise<void> {
  const token = (await Bun.file(join(TMP, 'conf', 'openspace', 'token')).text()).trim()
  const agent = f.agent ?? 'claude-code'
  const events = bodies.map((b) => ({ agent, pid, sid: `demo-session-${i}`, epoch: 1, seq: seq++, ...b }))
  const r = await fetch(`${BASE}/ingest`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Openspace-Token': token }, body: JSON.stringify(events) })
  if (r.status !== 204) throw new Error(`ingest answered ${r.status}`)
}

async function fill(): Promise<void> {
  for (const [i, f] of FAKES.entries()) {
    const claude = f.agent === undefined
    const limits = claude ? [42, 18] : f.quota
    await send(f, i, start(['sleep', '120']).pid, [
      { kind: 'session', cwdName: f.repo, repo: f.repo, title: f.title, branch: f.branch, model: f.model, effort: f.effort, mode: f.mode, ...(limits ? { limits: [{ kind: 'five_hour', pct: limits[0] }, { kind: 'seven_day', pct: limits[1] }] } : {}) },
      ...(f.idle ? [] : [{ kind: 'turn', phase: 'start' }]),
      ...(f.cost !== undefined ? [{ kind: 'hb', agents: [], turnActive: !f.idle, pendingPerms: [], ctxTokens: f.ctx[0], ctxWindow: f.ctx[1], cost: f.cost, cwdName: f.repo, model: f.model }] : [{ kind: 'step', ctxTokens: f.ctx[0], ctxWindow: f.ctx[1] }]),
      ...['Read', 'Grep'].flatMap((tool, k) => [{ kind: 'tool', phase: 'start', id: `r${k}`, tool }, { kind: 'tool', phase: 'end', id: `r${k}`, tool }]),
      ...(f.tool ? [{ kind: 'tool', phase: 'start', id: 't', tool: f.tool }] : []),
      ...(f.perm ? [{ kind: 'perm', phase: 'ask', id: 't', tool: f.tool }] : []),
      ...(f.subagents ?? []).map(([type, desc], k) => ({ kind: 'agent', phase: 'start', agentId: `a${k}`, type, desc })),
    ])
  }
}

async function browser() {
  const chrome = start([process.env.CHROME ?? 'google-chrome-stable', '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${join(TMP, 'chrome')}`, '--window-size=1600,1000', '--hide-scrollbars', '--no-first-run', 'about:blank'], { err: true })
  let log = '', port = ''
  for await (const c of chrome.stderr as ReadableStream<Uint8Array>) {
    log += new TextDecoder().decode(c)
    port = /127\.0\.0\.1:(\d+)\/devtools/.exec(log)?.[1] ?? ''
    if (port) break
  }
  const tab = (await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json()) as { webSocketDebuggerUrl: string }
  const ws = new WebSocket(tab.webSocketDebuggerUrl)
  await new Promise((r) => { ws.onopen = r })
  const waiting = new Map<number, (v: any) => void>()
  let id = 0
  ws.onmessage = (m) => { const j = JSON.parse(String(m.data)); waiting.get(j.id)?.(j.result) }
  const call = (method: string, params: object = {}) => new Promise<any>((r) => { waiting.set(++id, r); ws.send(JSON.stringify({ id, method, params })) })
  const js = async (expression: string) => (await call('Runtime.evaluate', { expression })).result?.value
  await call('Page.enable')
  return {
    js,
    open: async (url: string) => { await call('Page.navigate', { url }); await Bun.sleep(1500) },
    shot: async (name: string, clip?: object) => {
      const { data } = await call('Page.captureScreenshot', { format: 'png', ...(clip ? { clip } : {}) })
      await Bun.write(join(OUT, `${name}.png`), Buffer.from(data, 'base64'))
    },
  }
}

// Clicks through the room until the panel of that session is open.
const pick = (title: string) => `(() => { const c = document.getElementById('room'), b = c.getBoundingClientRect(), p = document.getElementById('panel')
  for (let y = b.top; y < b.bottom; y += 6) for (let x = b.left; x < b.right; x += 6) { c.dispatchEvent(new MouseEvent('click', { clientX: x, clientY: y, bubbles: true })); if (!p.hidden && p.querySelector('h2').textContent === ${JSON.stringify(title)}) return true }
  return false })()`
const PANEL = `(() => { const r = document.getElementById('panel').getBoundingClientRect(); return JSON.stringify({ x: r.x - 6, y: r.y - 6, width: r.width + 12, height: r.height + 14, scale: 1 }) })()`

try {
  const built = await Bun.build({ entrypoints: [join(ROOT, 'web', 'main.ts')], outdir: join(TMP, 'dist'), target: 'browser', minify: true })
  if (!built.success) throw new Error('the page does not build')
  for (const f of ['index.html', 'style.css']) await Bun.write(join(TMP, 'dist', f), Bun.file(join(ROOT, 'web', f)))
  start(['bun', join(ROOT, 'daemon', 'main.ts')])
  const link = (await new Response(Bun.spawn(['bun', join(ROOT, 'daemon', 'main.ts'), 'pair'], { env }).stdout).text()).trim()
  await fill()
  const b = await browser()
  await b.open(link)
  const floor = (n: number) => b.js(`document.querySelectorAll('.slab')[${n}].click()`)
  const slabs = Number(await b.js(`document.querySelectorAll('.slab').length`))
  for (const [name, query, repo] of [['office-day', 'time=14:00&weather=clear&date=2026-06-21', 'lighthouse'], ['office-night', 'time=22:30&weather=rain&date=2026-10-20', 'tidepool']] as const) {
    await b.open(`${BASE}/?${query}`)
    for (let i = 0; i < slabs; i++) {
      await floor(i)
      await Bun.sleep(150)
      if (String(await b.js(`document.querySelectorAll('.slab')[${i}].outerHTML`)).includes(repo)) break
    }
    await Bun.sleep(9000) // everybody walks to their place
    await b.shot(name)
    if (name !== 'office-day') continue
    for (const [file, title] of [['panel-claude', 'Rework the login flow'], ['panel-codex', 'Speed up the image pipeline'], ['panel-antigravity', 'Sketch the new settings page'], ['panel-opencode', 'Tidy up the CSS']] as const) {
      let found = false
      for (let i = 0; i < 20 && !(found = Boolean(await b.js(pick(title)))); i++) await Bun.sleep(500) // a busy machine draws slowly
      if (!found) throw new Error(`no avatar for "${title}"`)
      await Bun.sleep(200)
      await b.shot(file, JSON.parse(await b.js(PANEL)))
    }
  }
  console.log(`pictures written to ${OUT}`)
} finally {
  stop()
}
process.exit(0)
