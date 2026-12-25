// openspaced: `openspaced` runs the daemon, `openspaced pair` prints a pairing link that works once, `openspaced weather` chooses the place outside the windows.
import { join } from 'node:path'

import { Meteo } from './meteo'
import { readJob, sessionsDir } from './parked'
import { machinePlace, readChoice } from './place'
import { startServer } from './server'
import { ensureToken, stateDir } from './token'
import { statusLines, weatherCommand } from './weathercmd'

const port = Number(process.env.OPENSPACE_PORT ?? 7477)
const dir = stateDir()
const token = ensureToken(dir)

if (process.argv[2] === 'pair') {
  const code = await pairCode()
  if (code === null) {
    console.error(`openspace: no pairing link, the daemon on 127.0.0.1:${port} did not answer as expected. Check "systemctl --user status openspaced".`)
    process.exit(1)
  }
  console.log(`http://127.0.0.1:${port}/pair?c=${code}`)
  process.exit(0)
}

if (process.argv[2] === 'weather') {
  const words = process.argv.slice(3)
  if (words.length > 0) {
    const r = await weatherCommand(words, dir)
    for (const l of r.lines) (r.ok ? console.log : console.error)(l)
    process.exit(r.ok ? 0 : 1)
  }
  try {
    const r = await fetch(`http://127.0.0.1:${port}/weather`, { method: 'POST', headers: { 'X-Openspace-Token': token }, signal: AbortSignal.timeout(2000) })
    if (r.status !== 200) throw new Error(`answered ${r.status}`)
    for (const l of statusLines((await r.json()) as Parameters<typeof statusLines>[0], Date.now())) console.log(l)
    process.exit(0)
  } catch {
    console.error(`openspace: the daemon on 127.0.0.1:${port} did not answer. Check "systemctl --user status openspaced".`)
    process.exit(1)
  }
}

// The code comes from the running daemon, which may still be starting (install.sh asks right after the restart).
async function pairCode(): Promise<string | null> {
  for (let i = 0; i < 20; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/pair-code`, { method: 'POST', headers: { 'X-Openspace-Token': token }, signal: AbortSignal.timeout(2000) })
      return r.status === 200 ? await r.text() : null
    } catch {
      await Bun.sleep(250)
    }
  }
  return null
}

const publicDir = process.env.OPENSPACE_PUBLIC ?? join(import.meta.dir, '..', 'dist')
const daemon = startServer({ port, token, publicDir, store: join(dir, 'state.json'), jobOf: readJob(sessionsDir()), meteo: new Meteo({ zone: machinePlace(), choice: () => readChoice(dir), now: Date.now }) })
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.on(signal, () => {
    daemon.stop()
    process.exit(0)
  })
}
console.log(`openspaced listening on http://127.0.0.1:${port} (run "openspaced pair" for the page link)`)
