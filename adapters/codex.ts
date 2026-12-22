// Codex hook payload to wire events. It reads only the fields named below and never a text field (prompt, tool_input, tool_response, last_assistant_message, error, transcript_path).
import { lastSegment, redact } from '../shared/redact'
import type { Body, WireEvent } from '../shared/wire'
import { isHome, rec, repoFromDir, stamp, str, type RepoOf } from './common'

function sessionBody(p: Record<string, unknown>, repoOf: RepoOf): Body[] {
  const cwd = str(p.cwd)
  if (!cwd) return []
  const model = str(p.model)
  return [{ kind: 'session', cwdName: isHome(cwd) ? '' : redact(lastSegment(cwd), 60), repo: redact(repoOf(cwd), 60), ...(model ? { model: redact(model, 60) } : {}) }]
}

// null: not an event of this adapter. [] : a known event with nothing to say beyond the session body.
function bodiesOf(event: string, p: Record<string, unknown>): Body[] | null {
  const tool = str(p.tool_name)
  const toolId = str(p.tool_use_id)
  const agentId = str(p.agent_id)
  const permId = `${str(p.turn_id) ?? ''}:${tool ?? ''}` // Codex gives the ask no tool_use_id: the turn and the tool name stand for it
  switch (event) {
    case 'SessionStart':
      return []
    case 'UserPromptSubmit':
      return [{ kind: 'turn', phase: 'start' }]
    case 'PostModelRequest':
      // a failed request ends the turn without a Stop; a subagent's failure is not the main turn's
      return p.status === 'failed' && !agentId ? [{ kind: 'turn', phase: 'end', reason: 'failed' }] : []
    case 'Stop':
      return [{ kind: 'turn', phase: 'end' }]
    case 'PreToolUse':
      return tool && toolId ? [{ kind: 'tool', phase: 'start', id: toolId, tool: redact(tool, 60), ...(agentId ? { agentId } : {}) }] : []
    case 'PostToolUse': {
      if (!tool || !toolId) return []
      const end: Body = { kind: 'tool', phase: 'end', id: toolId, tool: redact(tool, 60), ...(agentId ? { agentId } : {}) }
      // the ask belongs to the main thread: a subagent's tool end, same turn and same tool name, must not clear it
      return agentId ? [end] : [{ kind: 'perm', phase: 'settled', id: permId, denied: false }, end]
    }
    case 'PermissionRequest':
      return tool ? [{ kind: 'perm', phase: 'ask', id: permId, tool: redact(tool, 60) }] : []
    case 'SubagentStart':
      return agentId ? [{ kind: 'agent', phase: 'start', agentId, type: redact(str(p.agent_type) ?? 'subagent', 40), desc: '' }] : []
    case 'SubagentStop':
      return agentId ? [{ kind: 'agent', phase: 'end', agentId }] : []
    case 'SessionEnd':
      return [{ kind: 'bye', reason: 'end' }]
    default:
      return null
  }
}

// The events whose cwd is the session's. A tool event carries the folder its command runs in (a worktree, another repo) and a subagent may work elsewhere: neither moves the session to another floor.
const TOOL_EVENTS = new Set(['PreToolUse', 'PostToolUse', 'PermissionRequest'])
const placesSession = (event: string, p: Record<string, unknown>): boolean => event !== 'SessionEnd' && !TOOL_EVENTS.has(event) && !str(p.agent_id)

export function mapCodex(event: string, payload: unknown, ppid: number, repoOf: RepoOf = repoFromDir): WireEvent[] {
  const p = rec(payload)
  const sid = p ? str(p.session_id) : undefined
  if (!p || !sid) return []
  const bodies = bodiesOf(event, p)
  if (bodies === null) return []
  // A bye must not carry a session body: for a session the daemon never saw, it would create it just to remove it.
  const all = [...(placesSession(event, p) ? sessionBody(p, repoOf) : []), ...bodies]
  return all.length === 0 ? [] : stamp('codex', sid, ppid, all)
}
