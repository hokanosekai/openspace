// The alerts of the page: tab title and icon, the order of the waiting sessions, and when to notify. No DOM: the browser calls are given.
import type { SessionView } from '../shared/wire'
import { asking } from '../shared/tools'
import { lasted } from './panel'

export const PERM_WAIT_MS = 10_000 // most permissions are answered in the terminal before that
export const LONG_TURN_MS = 60_000

const waits = (s: SessionView): boolean => s.status === 'waiting_perm'

// The sessions that wait for the user, the longest wait first.
export function waitingOrder(sessions: Iterable<SessionView>): SessionView[] {
  return [...sessions].filter(waits).sort((a, b) => (a.waitingSince ?? 0) - (b.waitingSince ?? 0) || a.id - b.id)
}

// The one a click on the chip opens: after the selected one, else the first.
export function nextWaiting(sessions: Iterable<SessionView>, selected: number | null): SessionView | undefined {
  const order = waitingOrder(sessions)
  return order[(order.findIndex((s) => s.id === selected) + 1) % order.length]
}

export const tabTitle = (waiting: number): string => (waiting > 0 ? `(${waiting}!) openspace` : 'openspace')

// The cube of the header, with an orange dot while a session waits.
export function tabIcon(alert: boolean): string {
  const dot = alert ? '<circle cx="10.5" cy="3.5" r="3" fill="#ff9a1f" stroke="#07080d"/>' : ''
  return `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 14 14"><path d="M7 1 13 4 13 10 7 13 1 10 1 4Z" fill="#f4c430" stroke="#07080d"/><path d="M7 1 7 7 13 4M7 7 1 4M7 7 7 13" fill="none" stroke="#07080d"/>${dot}</svg>`)}`
}

export type Alerts = 'on' | 'off' | 'blocked'
export const ALERTS_KEY = 'openspace.alerts'
// Only on or off is stored. Blocked is the browser's answer, read each time.
export function alertsState(stored: string | null, permission: NotificationPermission): Alerts {
  if (permission === 'denied') return 'blocked'
  return stored === 'on' && permission === 'granted' ? 'on' : 'off'
}

export type Note = { id: number; body: string }
export type Browser = {
  enabled: () => boolean
  looking: () => boolean // the page is on screen and has the focus
  now: () => number
  later: (f: () => void, ms: number) => () => void // the answer cancels it
  show: (n: Note) => () => void // the answer closes it
}

export class Notifier {
  private last = new Map<number, SessionView>()
  private timers = new Map<number, () => void>()
  private open = new Map<number, { perm: boolean; close: () => void }>()

  constructor(private readonly b: Browser) {}

  // A page load or a reconnect: what it holds is known, not news. A wait that started before it keeps its timer.
  snapshot(sessions: Iterable<SessionView>): void {
    const next = new Map([...sessions].map((s) => [s.id, s]))
    for (const id of [...this.last.keys()]) if (!next.has(id)) this.gone(id)
    for (const [id, s] of next) this.settle(id, s)
    this.last = next
  }

  patch(s: SessionView): void {
    const prev = this.last.get(s.id)
    this.settle(s.id, s)
    this.last.set(s.id, s)
    const since = s.waitingSince
    if (since !== null && since !== prev?.waitingSince) {
      this.timers.set(s.id, this.b.later(() => {
        this.timers.delete(s.id)
        const cur = this.last.get(s.id)
        if (cur && waits(cur) && cur.waitingSince === since) this.notify(cur, true, asking(cur.tool) ? 'waits for your answer' : 'waits for your permission')
      }, PERM_WAIT_MS))
    }
    // the start is only in the view before the patch: a turn that is over has none
    if (prev && prev.turnStartedAt !== null && s.turnStartedAt === null && s.status === 'idle' && s.agents.length === 0) {
      const ms = this.b.now() - prev.turnStartedAt
      if (ms >= LONG_TURN_MS) this.notify(s, false, `turn over after ${lasted(ms)}`)
    }
  }

  gone(id: number): void {
    this.cancel(id)
    this.open.get(id)?.close()
    this.open.delete(id)
    this.last.delete(id)
  }

  // The wait that was running is over, or another one took its place: its timer and its notification go.
  private settle(id: number, s: SessionView): void {
    if (s.waitingSince !== null && s.waitingSince === this.last.get(id)?.waitingSince) return
    this.cancel(id)
    if (!this.open.get(id)?.perm) return
    this.open.get(id)?.close()
    this.open.delete(id)
  }

  private cancel(id: number): void {
    this.timers.get(id)?.()
    this.timers.delete(id)
  }

  private notify(s: SessionView, perm: boolean, text: string): void {
    if (!this.b.enabled() || this.b.looking()) return
    this.open.get(s.id)?.close() // closed first: a browser replaces a notification of the same tag without a sound
    const repo = s.repo || s.cwdName
    this.open.set(s.id, { perm, close: this.b.show({ id: s.id, body: repo ? `${text} · ${repo}` : text }) })
  }
}
