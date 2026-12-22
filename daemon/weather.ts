// The weather of the page: the most used quota window across the live Claude Code sessions (another tool runs on another plan: mixing them would say nothing true). Pure, the clock is an argument.
import type { AgentKind, Limit, Weather } from '../shared/wire'

export const READING_MS = 10 * 60_000 // a reading this old (or older) is ignored

export type Reading = { limits: readonly Limit[]; limitsAt: number; stale: boolean; agent: AgentKind }

export function weatherOf(sessions: Iterable<Reading>, now: number): Weather | null {
  let best: Weather | null = null
  for (const s of sessions) {
    if (s.agent !== 'claude-code' || s.stale || now - s.limitsAt > READING_MS) continue
    for (const l of s.limits) {
      const over = l.resetsAt !== undefined && l.resetsAt <= now
      const pct = over ? 0 : l.pct
      const better = best === null || pct > best.pct || (pct === best.pct && l.kind === 'five_hour' && best.kind !== 'five_hour')
      if (better) best = { kind: l.kind, pct, ...(over || l.resetsAt === undefined ? {} : { resetsAt: l.resetsAt }) }
    }
  }
  return best
}
