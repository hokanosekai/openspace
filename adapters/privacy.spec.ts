import { describe, expect, test } from 'bun:test'

import { mapAntigravity } from './antigravity'
import { mapCodex } from './codex'
import { load, type Rec } from './testkit'

const FORBIDDEN_KEYS = new Set(['prompt', 'lastUserInput', 'last_assistant_message', 'tool_input', 'tool_response', 'args', 'result', 'error', 'transcript_path', 'transcriptPath', 'artifactDirectoryPath'])
const CANARY = 'CANARY-7f3a91'
const repoOf = (d: string) => d.split('/').pop() as string

// every string found under a forbidden key
function secretsOf(v: unknown, under = false, out: string[] = []): string[] {
  if (typeof v === 'string') {
    if (under && v.length >= 4) out.push(v)
  } else if (Array.isArray(v)) v.forEach((x) => secretsOf(x, under, out))
  else if (v !== null && typeof v === 'object') for (const [k, x] of Object.entries(v)) secretsOf(x, under || FORBIDDEN_KEYS.has(k), out)
  return out
}

const codexOut = (r: Rec) => mapCodex(r.event, r.payload, 1, repoOf)
const antigravityOut = (r: Rec) => mapAntigravity(r.event, r.payload, 1, repoOf)

describe('privacy over the recordings', () => {
  for (const [name, map] of [['codex', codexOut], ['antigravity', antigravityOut]] as const) {
    test(`${name}: no output string holds a forbidden value, a path or a transcript`, () => {
      const recs = load(name)
      let events = 0
      for (const r of recs) {
        const out = map(r)
        const text = JSON.stringify(out)
        events += out.length
        for (const s of secretsOf(r.payload)) expect(text).not.toContain(s)
        expect(text).not.toContain('/fixture')
        expect(text).not.toContain('.gemini')
        expect(text).not.toContain('brain')
        expect(text).not.toContain('transcript')
      }
      expect(events).toBeGreaterThan(20)
    })
  }
})

describe('privacy with canary values in every forbidden field', () => {
  const codexPayload = (extra: Record<string, unknown> = {}) => ({
    session_id: 's1', turn_id: 't1', cwd: '/w/app', model: 'm', tool_name: 'Bash', tool_use_id: 'u1', status: 'failed',
    prompt: `${CANARY}-prompt`, last_assistant_message: `${CANARY}-reply`, tool_input: { command: `${CANARY}-cmd` }, tool_response: { output: `${CANARY}-out` },
    error: `${CANARY}-err`, transcript_path: `/t/${CANARY}-tp`, ...extra,
  })
  const antigravityPayload = (extra: Record<string, unknown> = {}) => ({
    conversationId: 'c1', rootConversationId: 'c1', modelName: 'm', cwd: '/w/app', workspacePaths: ['/w/app'], invocationNum: 0, stepIdx: 1,
    toolCall: { id: 'i1', name: 'write_file', args: { path: `${CANARY}-arg` } }, result: `${CANARY}-result`, error: `${CANARY}-err`,
    lastUserInput: `${CANARY}-prompt`, transcriptPath: `/t/${CANARY}-tp`, artifactDirectoryPath: `/a/${CANARY}-art`, continuationActive: false, ...extra,
  })

  test('Codex: ten events, with and without a subagent, carry no canary', () => {
    const events = ['SessionStart', 'UserPromptSubmit', 'PostModelRequest', 'Stop', 'PreToolUse', 'PostToolUse', 'PermissionRequest', 'SubagentStart', 'SubagentStop', 'SessionEnd']
    let produced = 0
    for (const extra of [{}, { agent_id: 'a1', agent_type: 'default' }]) {
      for (const e of events) {
        const out = mapCodex(e, codexPayload(extra), 1, repoOf)
        produced += out.length
        expect(JSON.stringify(out)).not.toContain(CANARY)
      }
    }
    expect(produced).toBeGreaterThan(20)
  })
  test('Antigravity: five events, root and child, carry no canary', () => {
    const events = ['SessionStart', 'PreInvocation', 'PreToolUse', 'PostToolUse', 'Stop']
    let produced = 0
    for (const extra of [{}, { conversationId: 'c2', cwd: '/h/.gemini/antigravity/brain/c2/scratch', workspacePaths: [] }]) {
      for (const e of events) {
        const out = mapAntigravity(e, antigravityPayload(extra), 1, repoOf)
        produced += out.length
        expect(JSON.stringify(out)).not.toContain(CANARY)
      }
    }
    expect(produced).toBeGreaterThan(8)
  })
  test('an error value never reaches the event, only the ok flag', () => {
    const out = mapAntigravity('PostToolUse', antigravityPayload(), 1, repoOf)
    expect(out.some((e) => (e as { ok?: boolean }).ok === false)).toBe(true)
    expect(JSON.stringify(out)).not.toContain('err')
  })
})

describe('Antigravity recordings: a successful tool is not marked failed', () => {
  test('every PostToolUse fixture has an empty error and maps to a tool end without ok: false', () => {
    const posts = load('antigravity').filter((r) => r.event === 'PostToolUse')
    expect(posts.length).toBeGreaterThan(0)
    for (const r of posts) {
      expect(r.payload.error).toBe('')
      const ends = antigravityOut(r).filter((e) => (e as { kind?: string; phase?: string }).kind === 'tool' && (e as { phase?: string }).phase === 'end')
      expect(ends.length).toBeGreaterThan(0)
      for (const e of ends) expect((e as { ok?: boolean }).ok).not.toBe(false)
    }
  })
})
