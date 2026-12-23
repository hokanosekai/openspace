import { describe, expect, test } from 'bun:test'

import { asking, toolKind } from './tools'

describe('toolKind', () => {
  test('read tools', () => {
    for (const t of ['Read', 'Grep', 'Glob', 'LS', 'NotebookRead', 'read', 'grep', 'glob']) expect(toolKind(t)).toBe('read')
  })
  test('web tools, browser mcp included', () => {
    for (const t of ['WebFetch', 'WebSearch', 'webfetch', 'websearch', 'mcp__claude-in-chrome__navigate', 'mcp__playwright__browser_click', 'mcp__x__Browser_open']) expect(toolKind(t)).toBe('web')
  })
  test('the tools that wait for an answer', () => {
    for (const t of ['AskUserQuestion', 'ExitPlanMode', 'question']) expect(asking(t)).toBe(true)
    for (const t of ['Bash', 'shell', undefined]) expect(asking(t)).toBe(false)
  })
  test('planning tools', () => {
    for (const t of ['EnterPlanMode', 'ExitPlanMode', 'TaskCreate', 'TaskUpdate', 'TodoWrite']) expect(toolKind(t)).toBe('plan')
  })
  test('everything else, and no tool, is desk work', () => {
    for (const t of ['Bash', 'Edit', 'Write', 'MultiEdit', 'SendMessage', 'Agent', 'mcp__bambu__bambu_status', 'browser_like_but_not_mcp']) expect(toolKind(t)).toBe('desk')
    expect(toolKind(undefined)).toBe('desk')
    expect(toolKind('')).toBe('desk')
  })
})
