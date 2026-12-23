import { describe, expect, test } from 'bun:test'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { mapAntigravity } from './antigravity'
import { mapCodex } from './codex'

const root = join(import.meta.dir, '..')
const json = (p: string): any => JSON.parse(readFileSync(join(root, p), 'utf8'))

const CODEX_EVENTS = ['SessionStart', 'UserPromptSubmit', 'PostModelRequest', 'Stop', 'PreToolUse', 'PostToolUse', 'PermissionRequest', 'SubagentStart', 'SubagentStop', 'SessionEnd']
const ANTIGRAVITY_EVENTS = ['SessionStart', 'PreInvocation', 'PreToolUse', 'PostToolUse', 'Stop']
const ANTIGRAVITY_TOOL_EVENTS = ['PreToolUse', 'PostToolUse']

describe('agents folder', () => {
  test('no markdown file under agents/, Claude Code would load it as a subagent definition', () => {
    const files = readdirSync(join(root, 'agents'), { recursive: true }).map(String)
    expect(files.filter((f) => f.endsWith('.md'))).toEqual([])
  })
})

describe('Codex plugin', () => {
  test('the marketplace lists the plugin by a local path that holds its manifest', () => {
    const m = json('agents/codex/.agents/plugins/marketplace.json')
    expect(m.name).toBe('openspace')
    expect(m.plugins.length).toBe(1)
    expect(m.plugins[0].name).toBe('openspace')
    expect(m.plugins[0].source).toBe('./plugins/openspace')
    expect(existsSync(join(root, 'agents/codex', m.plugins[0].source, '.codex-plugin/plugin.json'))).toBe(true)
  })
  test('the manifest names the plugin', () => {
    const p = json('agents/codex/plugins/openspace/.codex-plugin/plugin.json')
    expect(p.name).toBe('openspace')
    expect(typeof p.version).toBe('string')
    expect(typeof p.description).toBe('string')
  })
  test('one synchronous command per event, timeout 2, exactly the ten events', () => {
    const h = json('agents/codex/plugins/openspace/hooks/hooks.json').hooks
    expect(Object.keys(h).sort()).toEqual([...CODEX_EVENTS].sort())
    const TOOL = ['PreToolUse', 'PostToolUse', 'PermissionRequest']
    for (const e of CODEX_EVENTS) {
      const group = { hooks: [{ type: 'command', command: `openspace-hook codex ${e}`, timeout: 2 }] }
      expect(h[e]).toEqual([TOOL.includes(e) ? { matcher: '.*', ...group } : group])
    }
  })
  test('the root Claude Code plugin is not inside the Codex marketplace', () => {
    expect(existsSync(join(root, 'agents/codex/.claude-plugin'))).toBe(false)
  })
  test('the mapper knows every registered event', () => {
    const payload = { session_id: 's', turn_id: 't', tool_name: 'Bash', tool_use_id: 'u', status: 'failed', cwd: '/w/app', model: 'm' }
    // only the subagent events carry an agent id: a subagent's other events may say nothing
    for (const e of CODEX_EVENTS) expect(mapCodex(e, e.startsWith('Subagent') ? { ...payload, agent_id: 'a', agent_type: 'default' } : payload, 1).length).toBeGreaterThan(0)
  })
})

describe('Antigravity plugin', () => {
  test('the manifest names the plugin', () => {
    const p = json('agents/antigravity/plugin.json')
    expect(p.name).toBe('openspace')
    expect(typeof p.version).toBe('string')
    expect(typeof p.description).toBe('string')
  })
  test('hooks sit under the plugin name, exactly the five events, timeout 2', () => {
    const all = json('agents/antigravity/hooks.json')
    expect(Object.keys(all)).toEqual(['openspace'])
    const h = all.openspace
    expect(Object.keys(h).sort()).toEqual([...ANTIGRAVITY_EVENTS].sort())
    for (const e of ANTIGRAVITY_EVENTS) {
      const handler = { type: 'command', command: `openspace-hook antigravity ${e}`, timeout: 2 }
      expect(h[e]).toEqual(ANTIGRAVITY_TOOL_EVENTS.includes(e) ? [{ matcher: '*', hooks: [handler] }] : [handler])
    }
  })
  test('the mapper knows every registered event', () => {
    const payload = { conversationId: 'c', rootConversationId: 'c', invocationNum: 0, toolCall: { id: 'i', name: 'n' }, workspacePaths: ['/w/app'], modelName: 'm' }
    for (const e of ANTIGRAVITY_EVENTS) expect(mapAntigravity(e, payload, 1).length).toBeGreaterThan(0)
  })
})

describe('versions', () => {
  test('the Claude Code plugin and both agent plugins share one version, 0.12.1', () => {
    const v = [json('.claude-plugin/plugin.json'), json('agents/codex/plugins/openspace/.codex-plugin/plugin.json'), json('agents/antigravity/plugin.json')].map((p) => p.version)
    expect(v).toEqual(['0.12.1', '0.12.1', '0.12.1'])
  })
})
