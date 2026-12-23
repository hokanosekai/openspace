// The badge of an agent and the text of a hover label. The names, colours and glyphs are in shared/agents.ts.
import { agentRow, type AgentKind } from '../shared/agents'
import type { Painter } from './sprites'

export const MARK_W = 6
export const MARK_H = 5

const INK = '#1c1a24'
const PAPER = '#f1e7cf'

// A 6 by 5 outlined patch, so that it shows on any background.
// (x0, y0) is the top left corner of the patch.
export function drawMark(p: Painter, agent: AgentKind, x0: number, y0: number): void {
  const m = agentRow(agent)
  for (let dy = 0; dy < MARK_H; dy++) {
    for (let dx = 0; dx < MARK_W; dx++) {
      const edge = dx === 0 || dx === 5 || dy === 0 || dy === 4
      const lit = !edge && (m.rows[dy - 1] as string)[dx - 1] === '#'
      p.px(x0 + dx, y0 + dy, edge ? INK : lit ? m.accent : PAPER)
    }
  }
}

// A session names its tool in its hover label; subagents keep their text.
// A visitor, an avatar that is on another floor than its session, says where it comes from (home: "from floor 2").
export function labelText(name: string, kind: 'session' | 'agent', agent: AgentKind | undefined, home?: string): string {
  const base = kind === 'session' && agent !== undefined ? `${name} · ${agentRow(agent).name}` : name
  return kind === 'session' && home !== undefined ? `${base} · ${home}` : base
}
