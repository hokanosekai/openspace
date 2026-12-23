// The floating detail panel. Text only through textContent.
import { agentRow, type AgentKind } from '../shared/agents'
import { type LimitKind, type SessionView } from '../shared/wire'
import { asking } from '../shared/tools'
import { drawMark, MARK_H, MARK_W } from './agents'
import { Painter } from './sprites'

const STATUS: Record<SessionView['status'], string> = { working: 'working', waiting_perm: 'waiting for permission', idle: 'idle', stale: 'no signal' }

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag)
  if (cls) e.className = cls
  if (text !== undefined) e.textContent = text
  return e
}

function time(at: number): string {
  return new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
}

// The name a session goes by: the one its tool gives it, else its label or folder, else the avatar's.
export function headingOf(s: Pick<SessionView, 'title' | 'cwdName' | 'displayName'>, pseudo: string): string {
  return s.title || (s.cwdName ? s.displayName : pseudo)
}

// "<1m", "12m", "1h 05m", "2d 3h"
export function lasted(ms: number): string {
  const m = Math.floor(Math.max(0, ms) / 60_000)
  if (m < 1) return '<1m'
  if (m < 60) return `${m}m`
  if (m < 24 * 60) return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`
  return `${Math.floor(m / (24 * 60))}d ${Math.floor(m / 60) % 24}h`
}

const counted = (n: number, what: string): string => `${n} ${what}${n === 1 ? '' : 's'}`
const WINDOW: Readonly<Record<LimitKind, string>> = { five_hour: '5h', seven_day: '7d' }

export const QUOTA_MS = 10 * 60_000

// "5h 31% · 7d 36%". The quota is the account's, but a session only reads it with its own answers: one that is stale, or idle for a while, would show an old number.
// A window whose reset has passed since the last reading is not known any more.
function quotaOf(s: SessionView, now: number): string {
  if (s.status === 'stale' || (s.idleSince !== null && now - s.idleSince > QUOTA_MS)) return ''
  return s.limits.filter((l) => l.resetsAt === undefined || l.resetsAt > now).map((l) => `${WINDOW[l.kind]} ${Math.round(l.pct)}%`).join(' · ')
}

function statusText(s: SessionView, now: number): string {
  const busy = s.status === 'working' || s.status === 'waiting_perm'
  const what = s.status === 'waiting_perm' && asking(s.tool) ? 'waiting for your answer' : STATUS[s.status]
  return [what, s.status === 'working' ? s.tool : undefined, busy && s.turnStartedAt !== null ? lasted(now - s.turnStartedAt) : undefined].filter(Boolean).join(' · ')
}

// The rows of the first block of the panel: who, where, what, how much. A row whose value is not known is left out.
export function detailsOf(s: SessionView, pseudo: string, now: number): [string, string][] {
  const rows: [string, string][] = [
    ['Agent', agentRow(s.agent).name], ['Avatar', pseudo], ['Model', [s.model, s.effort].filter(Boolean).join(' · ')],
    ['Repo', [s.repo, s.branch].filter(Boolean).join(' · ')], ['Folder', s.cwdName === s.repo ? '' : s.cwdName],
    ['Status', statusText(s, now)], ['Mode', s.mode ?? ''],
    ['Cost', agentRow(s.agent).cost === 'dollars' ? `$${s.cost.toFixed(2)}` : agentRow(s.agent).cost], ['Quota', quotaOf(s, now)],
    ['Here', `${lasted(now - s.arrivedAt)} · ${counted(s.turns, 'turn')} · ${counted(s.toolCalls, 'tool')}`],
  ]
  return rows.filter(([, v]) => v !== '')
}

// All the panel shows: drawn again only when this changes, so a patch about something else leaves a text selection alone.
export const panelKey = (s: SessionView, pseudo: string, now: number): string => JSON.stringify([detailsOf(s, pseudo, now), s])

const kilo = (n: number): string => `${Math.round(n / 1000)}k`

function badge(agent: AgentKind): HTMLCanvasElement {
  const c = el('canvas', 'badge')
  c.width = MARK_W
  c.height = MARK_H
  const p = new Painter(MARK_W, MARK_H)
  drawMark(p, agent, 0, 0)
  c.getContext('2d')?.putImageData(new ImageData(p.data, MARK_W, MARK_H), 0, 0)
  c.setAttribute('aria-hidden', 'true')
  return c
}

export function renderPanel(root: HTMLElement, s: SessionView | null, pseudo: string, now: number, onClose: () => void): void {
  root.replaceChildren()
  root.hidden = s === null
  if (!s) return
  const head = el('div', 'panel-head')
  const title = headingOf(s, pseudo)
  const h2 = el('h2', '', title)
  h2.title = title // a long name is cut on screen
  head.style.borderBottomColor = agentRow(s.agent).accent
  head.append(badge(s.agent), h2)
  const close = el('button', 'close', 'x')
  close.setAttribute('aria-label', 'Close the panel')
  close.addEventListener('click', onClose)
  head.append(close)

  const body = el('div', 'panel-body')
  const dl = el('dl')
  for (const [k, v] of detailsOf(s, pseudo, now)) {
    dl.append(el('dt', '', k), el('dd', '', v))
  }
  body.append(dl)

  if (s.ctxWindow > 0 || s.ctxTokens > 0) {
    const gauge = el('div', 'gauge')
    const top = el('div', 'gauge-top')
    top.append(el('span', '', 'Context'), el('span', '', s.ctxWindow > 0 ? `${kilo(s.ctxTokens)} / ${kilo(s.ctxWindow)}` : `${kilo(s.ctxTokens)} tokens`))
    gauge.append(top)
    if (s.ctxWindow > 0) {
      const bar = el('div', 'gauge-bar')
      const fill = el('div', 'gauge-fill')
      fill.style.width = `${Math.min(100, Math.round((s.ctxTokens / s.ctxWindow) * 100))}%`
      bar.append(fill)
      gauge.append(bar)
    }
    body.append(gauge)
  }

  body.append(el('h3', '', `Subagents (${s.agents.length})`))
  for (const a of s.agents) {
    const row = el('div', 'agent')
    row.append(el('span', 'agent-type', a.type), el('span', 'agent-desc', a.desc), el('span', 'agent-tool', a.tool ?? ''))
    if (a.task) row.append(el('div', 'agent-task', a.task))
    body.append(row)
  }

  body.append(el('h3', '', 'Recent events'))
  const ol = el('ol', 'recent')
  for (const r of s.recent) {
    const li = el('li')
    li.append(el('span', 'at', time(r.at)), el('span', '', r.text))
    ol.append(li)
  }
  body.append(s.recent.length > 0 ? ol : el('p', 'note', 'Nothing yet.'), el('p', 'note', 'Read only: this page drives no session.'))
  root.append(head, body)
}
