// openspaced: `openspaced` runs the daemon, `openspaced pair` prints a pairing link that works once.
import { join } from 'node:path'

import { readJob, sessionsDir } from './parked'
import { startServer } from './server'
import { ensureToken, stateDir } from './token'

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
const daemon = startServer({ port, token, publicDir, store: join(dir, 'state.json'), jobOf: readJob(sessionsDir()) })
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.on(signal, () => {
    daemon.stop()
    process.exit(0)
  })
}
console.log(`openspaced listening on http://127.0.0.1:${port} (run "openspaced pair" for the page link)`)
