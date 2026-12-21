import { describe, expect, test } from 'bun:test'

import { AGENT_NAMES } from '../shared/wire'
import { drawMark, labelText, markOf, MARKS } from './agents'
import { Painter } from './sprites'

const opaque = (p: Painter) => { let n = 0; for (let i = 3; i < p.data.length; i += 4) if (p.data[i] > 0) n++; return n }

describe('marks', () => {
  test('Codex and Antigravity have a 4 by 3 glyph with lit cells and an accent colour; Claude Code has none', () => {
    expect(markOf('claude-code')).toBeNull()
    for (const a of ['codex', 'antigravity'] as const) {
      const m = markOf(a)!
      expect(m.rows.length).toBe(3)
      for (const r of m.rows) expect(r).toMatch(/^[#.]{4}$/)
      expect(m.rows.join('')).toContain('#')
      expect(m.accent).toMatch(/^#[0-9a-f]{6}$/)
    }
  })
  test('the two marks differ in glyph and in colour', () => {
    expect(MARKS.codex.rows).not.toEqual(MARKS.antigravity.rows)
    expect(MARKS.codex.accent).not.toBe(MARKS.antigravity.accent)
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
  test('Claude Code draws nothing', () => {
    const p = new Painter(30, 30)
    drawMark(p, 'claude-code', 3, 4)
    expect(opaque(p)).toBe(0)
  })
})

describe('labelText', () => {
  test('a session of another agent names it, Claude Code and subagents keep today\'s text', () => {
    expect(labelText('amber otter', 'session', 'codex')).toBe(`amber otter · ${AGENT_NAMES.codex}`)
    expect(labelText('lead', 'session', 'antigravity')).toBe(`lead · ${AGENT_NAMES.antigravity}`)
    expect(labelText('lead', 'session', 'claude-code')).toBe('lead')
    expect(labelText('lead', 'session', undefined)).toBe('lead')
    expect(labelText('Explore', 'agent', 'codex')).toBe('Explore')
  })
  test('a visitor says which floor it comes from, after the agent name when there is one', () => {
    expect(labelText('lead', 'session', 'claude-code', 'from floor 2')).toBe('lead · from floor 2')
    expect(labelText('lead', 'session', undefined, 'from the hall')).toBe('lead · from the hall')
    expect(labelText('amber otter', 'session', 'codex', 'from floor 3')).toBe(`amber otter · ${AGENT_NAMES.codex} · from floor 3`)
    expect(labelText('Explore', 'agent', 'claude-code', 'from floor 2')).toBe('Explore') // a subagent has no floor of its own
  })
})
