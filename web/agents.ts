// What tells the agents apart on the page: a name, and for the agents other than Claude Code a small original mark beside the avatar's head.
import { AGENT_NAMES, type AgentKind } from '../shared/wire'
import type { Painter } from './sprites'

export type Mark = { accent: string; rows: readonly [string, string, string] }

// 4 by 3 glyphs, '#' in the accent colour on cream, outlined: a 6 by 5 patch that shows on any background. Original shapes, no brand logo.
// Codex: a prompt and a cursor line. Antigravity: an arch with a base.
export const MARKS: Readonly<Record<Exclude<AgentKind, 'claude-code'>, Mark>> = {
  codex: { accent: '#1fb5a3', rows: ['#...', '.#..', '#.##'] },
  antigravity: { accent: '#8a5cf0', rows: ['.##.', '#..#', '####'] },
}

export const markOf = (agent: AgentKind): Mark | null => (agent === 'claude-code' ? null : MARKS[agent])

const INK = '#1c1a24'
const PAPER = '#f1e7cf'

// (x0, y0) is the top left corner of the patch.
export function drawMark(p: Painter, agent: AgentKind, x0: number, y0: number): void {
  const m = markOf(agent)
  if (!m) return
  for (let dy = 0; dy < 5; dy++) {
    for (let dx = 0; dx < 6; dx++) {
      const edge = dx === 0 || dx === 5 || dy === 0 || dy === 4
      const lit = !edge && (m.rows[dy - 1] as string)[dx - 1] === '#'
      p.px(x0 + dx, y0 + dy, edge ? INK : lit ? m.accent : PAPER)
    }
  }
}

// A session of another agent names it in its hover label; Claude Code sessions and subagents keep their text.
// A visitor, an avatar that is on another floor than its session, says where it comes from (home: "from floor 2").
export function labelText(name: string, kind: 'session' | 'agent', agent: AgentKind | undefined, home?: string): string {
  const base = kind === 'session' && agent !== undefined && agent !== 'claude-code' ? `${name} · ${AGENT_NAMES[agent]}` : name
  return kind === 'session' && home !== undefined ? `${base} · ${home}` : base
}
