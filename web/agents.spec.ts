import { describe, expect, test } from 'bun:test'

import { AGENT_KINDS, agentRow } from '../shared/agents'
import { drawMark, labelText } from './agents'
import { Painter } from './sprites'

const opaque = (p: Painter) => { let n = 0; for (let i = 3; i < p.data.length; i += 4) if (p.data[i] > 0) n++; return n }

describe('marks', () => {
  test('each tool has a 4 by 3 glyph with lit cells and an accent colour', () => {
    for (const a of AGENT_KINDS) {
      const m = agentRow(a)
      expect(m.rows.length).toBe(3)
      for (const r of m.rows) expect(r).toMatch(/^[#.]{4}$/)
      expect(m.rows.join('')).toContain('#')
      expect(m.accent).toMatch(/^#[0-9a-f]{6}$/)
    }
  })
  test('the marks differ in glyph and in colour', () => {
    expect(new Set(AGENT_KINDS.map((a) => agentRow(a).rows.join('/'))).size).toBe(AGENT_KINDS.length)
    expect(new Set(AGENT_KINDS.map((a) => agentRow(a).accent)).size).toBe(AGENT_KINDS.length)
  })
  test('an unknown agent is neutral, under its own id, whatever the id', () => {
    for (const id of ['new-tool', 'constructor']) {
      const r = agentRow(id)
      expect(r.name).toBe(id)
      expect(AGENT_KINDS.map((k) => agentRow(k).accent)).not.toContain(r.accent)
      expect(r.rows.join('')).toMatch(/^[#.]{12}$/)
    }
  })
  test('a mark paints exactly its 6 by 5 patch, at the given corner', () => {
    const p = new Painter(30, 30)
    drawMark(p, 'codex', 3, 4)
    expect(opaque(p)).toBe(30)
    const px = (x: number, y: number) => p.data[(y * p.w + x) * 4 + 3] as number
    expect(px(3, 4)).toBe(255)
    expect(px(8, 8)).toBe(255)
    expect(px(2, 4)).toBe(0)
    expect(px(9, 4)).toBe(0)
    expect(px(3, 3)).toBe(0)
    expect(px(3, 9)).toBe(0)
  })
})

describe('labelText', () => {
  test('a session names its tool, a subagent keeps its text', () => {
    expect(labelText('amber otter', 'session', 'codex')).toBe(`amber otter · ${agentRow('codex').name}`)
    expect(labelText('lead', 'session', 'antigravity')).toBe(`lead · ${agentRow('antigravity').name}`)
    expect(labelText('lead', 'session', 'claude-code')).toBe('lead · Claude Code')
    expect(labelText('lead', 'session', undefined)).toBe('lead')
    expect(labelText('Explore', 'agent', 'codex')).toBe('Explore')
  })
  test('a visitor says which floor it comes from, after the agent name when there is one', () => {
    expect(labelText('lead', 'session', 'claude-code', 'from floor 2')).toBe('lead · Claude Code · from floor 2')
    expect(labelText('lead', 'session', undefined, 'from the hall')).toBe('lead · from the hall')
    expect(labelText('amber otter', 'session', 'codex', 'from floor 3')).toBe(`amber otter · ${agentRow('codex').name} · from floor 3`)
    expect(labelText('Explore', 'agent', 'claude-code', 'from floor 2')).toBe('Explore') // a subagent has no floor of its own
  })
})
