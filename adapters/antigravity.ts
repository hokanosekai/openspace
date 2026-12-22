// Antigravity hook payload to wire events. It reads only the fields named below and never a text field (lastUserInput, toolCall.args, result, error, artifactDirectoryPath). The transcript path only goes to the reader, never into an event.
import { lastSegment, redact } from '../shared/redact'
import type { Body, WireEvent } from '../shared/wire'
import { isHome, nonEmpty, rec, repoFromDir, stamp, str, type LogFacts, type Reader, type RepoOf } from './common'

const SCRATCH = /[\\/]antigravity[\\/]brain[\\/]/ // the per-conversation folder Antigravity uses when no workspace is open

// workspacePaths[0] when there is one, else the cwd unless it is a scratch folder, else nothing.
function dirOf(p: Record<string, unknown>): string | undefined {
  const ws = Array.isArray(p.workspacePaths) ? str(p.workspacePaths[0]) : undefined
  if (ws) return ws
  const cwd = str(p.cwd)
  return cwd && !SCRATCH.test(cwd) ? cwd : undefined
}

function sessionBody(p: Record<string, unknown>, repoOf: RepoOf, facts: LogFacts, reader: Reader | undefined): Body[] {
  const found = dirOf(p)
  const dir = found && !isHome(found) ? found : undefined // the home folder is no workspace: the session is a scratch one
  const model = str(p.modelName)
  const branch = dir ? reader?.branch(dir) : undefined
  const { ctxTokens, ctxWindow: _, ...rest } = facts
  return [{
    kind: 'session',
    cwdName: dir ? redact(lastSegment(dir), 60) : '',
    ...(dir ? {} : { label: 'antigravity' }), // no folder: no repo floor, the name comes from the label
    ...(dir ? { repo: redact(repoOf(dir), 60) } : {}),
    ...(model ? { model: redact(model, 60) } : {}),
    ...(branch ? { branch } : {}),
    ...rest,
  }, ...(ctxTokens === undefined ? [] : [{ kind: 'step' as const, ctxTokens }])]
}

// Events are stamped with the root conversation id: a child conversation is a subagent of its root, never a session of its own.
export function mapAntigravity(event: string, payload: unknown, ppid: number, repoOf: RepoOf = repoFromDir, reader?: Reader): WireEvent[] {
  const p = rec(payload)
  const conv = p ? str(p.conversationId) : undefined
  if (!p || !conv) return []
  const root = str(p.rootConversationId) ?? conv
  const isRoot = conv === root
  const call = rec(p.toolCall)
  const toolId = call ? str(call.id) : undefined
  const toolName = call ? str(call.name) : undefined
  const who = isRoot ? {} : { agentId: conv }
  let bodies: Body[]
  switch (event) {
    case 'SessionStart':
      bodies = isRoot ? [] : [{ kind: 'agent', phase: 'start', agentId: conv, type: 'subagent', desc: '' }]
      break
    case 'PreInvocation':
      bodies = isRoot && p.invocationNum === 0 ? [{ kind: 'turn', phase: 'start' }] : []
      break
    case 'PreToolUse':
      bodies = toolId && toolName ? [{ kind: 'tool', phase: 'start', id: toolId, tool: redact(toolName, 60), ...who }] : []
      break
    case 'PostToolUse':
      bodies = toolId && toolName ? [{ kind: 'tool', phase: 'end', id: toolId, tool: redact(toolName, 60), ...who, ...(nonEmpty(p.error) ? { ok: false as const } : {}) }] : []
      break
    case 'Stop':
      bodies = isRoot ? (p.continuationActive === true ? [] : [{ kind: 'turn', phase: 'end' }]) : [{ kind: 'agent', phase: 'end', agentId: conv }]
      break
    default:
      return []
  }
  // PreInvocation comes before every model call: from the second one of a turn, the log holds the numbers of the call before
  const read = isRoot && (event === 'PreInvocation' || event === 'Stop') ? reader : undefined
  const all = [...(isRoot ? sessionBody(p, repoOf, read?.antigravity(root, str(p.transcriptPath)) ?? {}, read) : []), ...bodies]
  return all.length === 0 ? [] : stamp('antigravity', root, ppid, all)
}
