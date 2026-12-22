import { Database } from 'bun:sqlite'
import { describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { parseEvent } from '../shared/wire'
import { mapAntigravity } from './antigravity'
import { mapCodex } from './codex'
import { antigravityTokens, branchIn, codexFacts, codexTitle, lastOf, logs, tailOf } from './logs'

const CANARY = 'CANARY-7f3a91'
const CONV = '11111111-0000-4000-8000-000000000001'
const SID = '22222222-0000-7000-8000-000000000001'
const tmp = () => mkdtempSync(join(tmpdir(), 'os-logs-'))
const lines = (...o: unknown[]) => `${o.map((x) => JSON.stringify(x)).join('\n')}\n`
const count = (over: Record<string, unknown> = {}) => ({
  timestamp: CANARY, type: 'event_msg',
  payload: { type: 'token_count', note: CANARY, info: { model_context_window: 258400, last_token_usage: { total_tokens: 9 }, text: CANARY }, rate_limits: { limit_name: CANARY, plan_type: CANARY, primary: { used_percent: 31, window_minutes: 300, resets_at: 1797972913 }, secondary: { used_percent: 36, window_minutes: 10080, resets_at: 1798455867 } }, ...over },
})
const context = (effort: unknown) => ({ type: 'turn_context', payload: { effort, cwd: `/${CANARY}`, user_instructions: CANARY } })

// a home folder with the logs of both tools, every other field full of marked text
function home(): string {
  const h = tmp()
  const sessions = join(h, '.codex', 'sessions')
  mkdirSync(sessions, { recursive: true })
  writeFileSync(join(h, '.codex', 'session_index.jsonl'), lines({ id: SID, thread_name: 'Old name' }, { id: 'other', thread_name: CANARY }, { id: SID, thread_name: 'Repair the lift', note: CANARY }))
  writeFileSync(join(sessions, 'r.jsonl'), lines({ type: 'response_item', payload: { text: `${CANARY} "token_count" "turn_context"` } }, context('medium'), count(), { type: 'response_item', payload: { content: CANARY } }))
  const gem = join(h, '.gemini', 'antigravity')
  const dir = join(gem, 'brain', CONV, '.system_generated', 'logs')
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'transcript.jsonl'), lines({ type: 'USER_INPUT', content: `${CANARY} "input_tokens"` }, { type: 'PLANNER_RESPONSE', content: CANARY, thinking: CANARY, input_tokens: 4410, cache_read_tokens: 204964, output_tokens: 302 }, { type: 'RUN_COMMAND', content: CANARY }))
  const db = new Database(join(gem, 'conversation_summaries.db'))
  db.run('CREATE TABLE conversation_summaries (conversation_id text primary key, title text, preview text)')
  db.run('INSERT INTO conversation_summaries VALUES (?, ?, ?)', [CONV, 'Paint the hall', CANARY])
  db.close()
  return h
}

describe('tailOf', () => {
  test('a short file whole, a long one from the first full line of its end', () => {
    const f = join(tmp(), 'a.jsonl')
    writeFileSync(f, 'one\ntwo\nthree\n')
    expect(tailOf(f)).toBe('one\ntwo\nthree\n')
    expect(tailOf(f, 8)).toBe('three\n')
  })
  test('nothing for a missing file, a folder, another extension or no path', () => {
    const d = join(tmp(), 'x.jsonl')
    mkdirSync(d)
    const txt = join(tmp(), 'secret.txt')
    writeFileSync(txt, 'x\n')
    for (const p of ['/nope/a.jsonl', d, txt, undefined]) expect(tailOf(p)).toBe('')
  })
})

describe('lastOf', () => {
  test('the last good line wins, broken lines and refused ones are skipped', () => {
    const text = '{"n":1}\n{"n":2}\n{"n":"x"}\n{"n":'
    expect(lastOf(text, '"n"', (o) => (typeof o.n === 'number' ? o.n : undefined))).toBe(2)
    expect(lastOf(text, '"n"', () => undefined)).toBeUndefined()
    expect(lastOf('', '"n"', () => 1)).toBeUndefined()
  })
})

describe('Codex', () => {
  test('window, effort and quota from the last records, resets in milliseconds', () => {
    expect(codexFacts(lines(context('high'), count(), context('medium')))).toEqual({
      effort: 'medium', ctxWindow: 258400,
      limits: [{ kind: 'five_hour', pct: 31, resetsAt: 1797972913000 }, { kind: 'seven_day', pct: 36, resetsAt: 1798455867000 }],
    })
  })
  test('unknown windows, efforts and shapes give no fact', () => {
    expect(codexFacts(lines(context(CANARY), count({ info: null })))).toEqual({})
    expect(codexFacts(lines(count({ info: { model_context_window: '9' }, rate_limits: { primary: { used_percent: 5, window_minutes: 60 }, secondary: null } })))).toEqual({})
  })
  test('the last name of the thread', () => {
    const index = lines({ id: SID, thread_name: 'a' }, { id: SID, thread_name: 'b' }, { id: 'other', thread_name: 'c', about: SID })
    expect(codexTitle(index, SID)).toBe('b')
    expect(codexTitle(index, 'missing-id')).toBeUndefined()
  })
})

describe('Antigravity', () => {
  test('the context is the prompt of the last call: new and cached tokens, no output', () => {
    expect(antigravityTokens(lines({ input_tokens: 1, cache_read_tokens: 1 }, { input_tokens: 4410, cache_read_tokens: 204964, output_tokens: 302 }, { type: 'TOOL' }))).toBe(209374)
    expect(antigravityTokens(lines({ input_tokens: 70 }))).toBe(70)
    expect(antigravityTokens(lines({ type: 'TOOL' }))).toBeUndefined()
  })
  test('an id that is not one never becomes a path', () => {
    expect(logs(home(), {}).antigravity('../../../etc/x', undefined)).toEqual({})
  })
})

describe('branchIn', () => {
  test('a clone, a folder inside it, a worktree, and no repo', () => {
    const h = tmp()
    const repo = join(h, 'repo')
    mkdirSync(join(repo, '.git', 'worktrees', 'w'), { recursive: true })
    mkdirSync(join(repo, 'src'))
    writeFileSync(join(repo, '.git', 'HEAD'), 'ref: refs/heads/main\n')
    writeFileSync(join(repo, '.git', 'worktrees', 'w', 'HEAD'), 'ref: refs/heads/feat/x\n')
    const w = join(h, 'w')
    mkdirSync(w)
    writeFileSync(join(w, '.git'), `gitdir: ${join(repo, '.git', 'worktrees', 'w')}\n`)
    expect(branchIn(repo, h)).toBe('main')
    expect(branchIn(join(repo, 'src'), h)).toBe('main')
    expect(branchIn(w, h)).toBe('feat/x')
    expect(branchIn(h, h)).toBeUndefined()
  })
})

describe('from a hook call to the wire', () => {
  const h = home()
  const reader = logs(h, {})
  const codex = (event: string, extra: Record<string, unknown> = {}) => mapCodex(event, { session_id: SID, cwd: '/w/app', model: 'm', transcript_path: join(h, '.codex', 'sessions', 'r.jsonl'), tool_name: 'Bash', tool_use_id: 'u', ...extra }, 1, () => 'app', reader)
  const anti = (event: string, extra: Record<string, unknown> = {}) => mapAntigravity(event, { conversationId: CONV, rootConversationId: CONV, workspacePaths: ['/w/app'], invocationNum: 1, toolCall: { id: 'i', name: 'x' }, ...extra }, 1, () => 'app', reader)

  test('Codex: name, effort, quota and window; every event passes the daemon parser unchanged', () => {
    const out = codex('PostModelRequest', { token_usage: { total_tokens: 20467 } })
    expect(out[0]).toMatchObject({ kind: 'session', title: 'Repair the lift', effort: 'medium', limits: [{ kind: 'five_hour', pct: 31 }, { kind: 'seven_day', pct: 36 }] })
    expect(out[1]).toMatchObject({ kind: 'step', ctxTokens: 20467, ctxWindow: 258400 })
    for (const e of out) expect(parseEvent(JSON.parse(JSON.stringify(e)))).toEqual(e)
  })
  test('Antigravity: name and tokens before a model call and at the end of a turn', () => {
    for (const event of ['PreInvocation', 'Stop']) {
      const out = anti(event)
      expect(out[0]).toMatchObject({ kind: 'session', title: 'Paint the hall' })
      expect(out[1]).toMatchObject({ kind: 'step', ctxTokens: 209374 })
      for (const e of out) expect(parseEvent(JSON.parse(JSON.stringify(e)))).toEqual(e)
    }
  })
  test('a tool event and a subagent never open a log', () => {
    const never = { branch: () => { throw new Error('read') }, codex: () => { throw new Error('read') }, antigravity: () => { throw new Error('read') } }
    const p = { session_id: SID, cwd: '/w/app', tool_name: 'Bash', tool_use_id: 'u', turn_id: 't' }
    for (const e of ['PreToolUse', 'PostToolUse', 'PermissionRequest', 'SessionEnd', 'UserPromptSubmit']) mapCodex(e, p, 1, () => 'app', never)
    for (const e of ['PostModelRequest', 'Stop', 'SessionStart']) mapCodex(e, { ...p, agent_id: 'a' }, 1, () => 'app', never)
    const q = { conversationId: CONV, rootConversationId: CONV, workspacePaths: ['/w/app'], toolCall: { id: 'i', name: 'x' } }
    for (const e of ['PreToolUse', 'PostToolUse', 'SessionStart']) mapAntigravity(e, q, 1, () => 'app', never)
    for (const e of ['PreInvocation', 'Stop']) mapAntigravity(e, { ...q, conversationId: 'child-0001' }, 1, () => 'app', never)
  })
  test('no text of the logs comes out, only the name', () => {
    const all = JSON.stringify([codex('SessionStart'), codex('PostModelRequest'), codex('Stop'), anti('PreInvocation'), anti('Stop')])
    expect(all).toContain('Repair')
    expect(all).not.toContain(CANARY)
    expect(all).not.toContain('jsonl')
  })
  test('no log at all: the events are those of the hook alone', () => {
    const none = logs(tmp(), {})
    expect(mapCodex('Stop', { session_id: SID, cwd: '/w/app' }, 1, () => 'app', none)).toEqual(mapCodex('Stop', { session_id: SID, cwd: '/w/app' }, 1, () => 'app'))
    const p = { conversationId: CONV, rootConversationId: CONV, workspacePaths: ['/w/app'] }
    expect(mapAntigravity('Stop', p, 1, () => 'app', none)).toEqual(mapAntigravity('Stop', p, 1, () => 'app'))
  })
})
