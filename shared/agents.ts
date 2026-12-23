// One row per agent: its name, its colour (badge, monitor, title bar of the panel), its badge, how its cost reads, and whether it sends a heartbeat. A new agent is a row here, an adapter and an installer option.
export type AgentKind = string // an id: well formed, known or not
export type AgentRow = { name: string; accent: string; rows: readonly [string, string, string]; cost: 'dollars' | 'plan' | ''; beats: boolean }

// 4 by 3 glyphs, '#' in the accent colour on cream. Original shapes, no brand logo.
// Claude Code: a letter C. Codex: a prompt and a cursor line. Antigravity: an arch with a base. OpenCode: two upright bars.
const AGENTS: Readonly<Record<string, AgentRow>> = {
  'claude-code': { name: 'Claude Code', accent: '#d96a36', rows: ['.##.', '#...', '.##.'], cost: 'dollars', beats: true },
  codex: { name: 'Codex', accent: '#1fb5a3', rows: ['#...', '.#..', '#.##'], cost: 'plan', beats: false },
  antigravity: { name: 'Antigravity', accent: '#8a5cf0', rows: ['.##.', '#..#', '####'], cost: 'plan', beats: false },
  opencode: { name: 'OpenCode', accent: '#e2559b', rows: ['#..#', '#..#', '#..#'], cost: 'dollars', beats: true },
}

export const AGENT_KINDS: readonly AgentKind[] = Object.keys(AGENTS)
export const isAgentKind = (v: unknown): v is AgentKind => typeof v === 'string' && /^[a-z][a-z0-9-]{0,23}$/.test(v)

// An agent without a row is grey, with a question mark, under its own id.
export const agentRow = (id: AgentKind): AgentRow => (Object.hasOwn(AGENTS, id) ? (AGENTS[id] as AgentRow) : { name: id, accent: '#8d8a80', rows: ['.##.', '..#.', '.#..'], cost: '', beats: false })
