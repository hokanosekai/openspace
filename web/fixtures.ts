// A SessionView for the specs: idle at a seat, override what the test is about.
import type { SessionView } from '../shared/wire'

export const sv = (id: number, seat: number | null, over: Partial<SessionView> = {}): SessionView => ({
  id, agent: 'claude-code', sid: `sid-${id}`, displayName: `s${id}`, cwdName: '', repo: '', model: '', status: 'idle', seat, floor: 0, agents: [],
  ctxTokens: 0, ctxWindow: 0, cost: 0, arrivedAt: 0, idleSince: null, lastToolFailedAt: null, recent: [],
  title: '', branch: '', limits: [], turnStartedAt: null, turns: 0, toolCalls: 0, waitingSince: null, ...over,
})
