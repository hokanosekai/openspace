// What a tool name says: where the call sends the actor, and whether it waits for the user. Shared by the daemon and the page.
// The lower case names are OpenCode's.
export type ToolKind = 'read' | 'web' | 'plan' | 'desk'

const READ = new Set(['Read', 'Grep', 'Glob', 'LS', 'NotebookRead', 'read', 'grep', 'glob'])
const PLAN = new Set(['EnterPlanMode', 'ExitPlanMode', 'TaskCreate', 'TaskUpdate', 'TodoWrite'])

// A tool that waits on the user's answer. A mod that asks something ($.ui.ask) shows up as AskUserQuestion too.
export const asking = (tool: string | undefined): boolean => tool === 'AskUserQuestion' || tool === 'ExitPlanMode' || tool === 'question'

export const editing = (tool: string): boolean => /^(Edit|MultiEdit|Write|NotebookEdit|edit|write|patch)$/.test(tool)
export const inShell = (tool: string): boolean => tool === 'Bash' || tool === 'BashOutput' || tool === 'PowerShell' || tool === 'shell'

export function toolKind(tool: string | undefined): ToolKind {
  if (!tool) return 'desk'
  if (READ.has(tool)) return 'read'
  if (PLAN.has(tool)) return 'plan'
  if (tool === 'WebFetch' || tool === 'WebSearch' || tool === 'webfetch' || tool === 'websearch' || tool.startsWith('mcp__claude-in-chrome__') || /^mcp__.*browser/i.test(tool)) return 'web'
  return 'desk'
}
