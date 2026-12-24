import { describe, expect, test } from 'bun:test'

import { DESK_ITEMS, DESK_SLOTS, deskItems, FULL_CONTEXT, mugColor, MUGS, PILE_SLOT, pileOf, screenMode } from './desk'
import { SEATS } from '../shared/wire'

describe('deskItems', () => {
  test('0 to 2 distinct known items, the same every time', () => {
    for (let seat = 0; seat < SEATS; seat++) {
      const a = deskItems(seat)
      expect(a).toEqual(deskItems(seat))
      expect(a.length).toBeLessThanOrEqual(2)
      expect(new Set(a).size).toBe(a.length)
      for (const it of a) expect(DESK_ITEMS).toContain(it)
    }
  })
  test('across the 12 desks every count and every item shows up', () => {
    const all = Array.from({ length: SEATS }, (_, i) => deskItems(i))
    expect(new Set(all.map((a) => a.length))).toEqual(new Set([0, 1, 2]))
    expect(new Set(all.flat())).toEqual(new Set(DESK_ITEMS))
  })
  test('a mug has one of the mug colours, stable per seat', () => {
    for (let seat = 0; seat < SEATS; seat++) expect(MUGS).toContain(mugColor(seat))
    expect(mugColor(3)).toBe(mugColor(3))
  })
})

describe('the pile of sheets', () => {
  const of = (ctxTokens: number, ctxWindow: number) => pileOf({ ctxTokens, ctxWindow })
  test('grows at 25, 50, 75 and 90 % of the window, or of 400k when the window is larger or not known', () => {
    for (const [window, full] of [[200_000, 200_000], [258_400, 258_400], [1_000_000, FULL_CONTEXT], [1_048_576, FULL_CONTEXT], [0, FULL_CONTEXT]] as const) {
      expect(of(0, window)).toBe(0)
      ;[0.25, 0.5, 0.75, 0.9].forEach((share, i) => {
        expect(of(share * full - 1, window)).toBe(i)
        expect(of(share * full, window)).toBe(i + 1)
      })
      expect(of(full * 3, window)).toBe(4)
    }
  })
  test('stands clear of every item but the sheet of paper, whose place it takes', () => {
    for (const it of DESK_ITEMS) {
      const q = DESK_SLOTS[it], p = PILE_SLOT
      const apart = p.gx + p.w <= q.gx || q.gx + q.w <= p.gx || p.gy + p.d <= q.gy || q.gy + q.d <= p.gy
      expect(apart).toBe(it !== 'paper')
    }
  })
})

describe('desk slots', () => {
  test('the floors of the five items never intersect, so any pair of one desk stays clear', () => {
    for (const a of DESK_ITEMS) for (const b of DESK_ITEMS) {
      if (a >= b) continue
      const p = DESK_SLOTS[a], q = DESK_SLOTS[b]
      const apart = p.gx + p.w <= q.gx || q.gx + q.w <= p.gx || p.gy + p.d <= q.gy || q.gy + q.d <= p.gy
      expect(apart).toBe(true)
    }
  })
})

describe('screenMode', () => {
  const m = (status: 'working' | 'idle' | 'waiting_perm' | 'stale', tool?: string) => screenMode({ status, ...(tool ? { tool } : {}) })
  test('code for edits, a terminal for shells, a page for web tools', () => {
    for (const t of ['Edit', 'Write', 'NotebookEdit', 'MultiEdit', 'edit', 'write', 'patch']) expect(m('working', t)).toBe('code')
    for (const t of ['Bash', 'BashOutput', 'PowerShell', 'shell']) expect(m('working', t)).toBe('term')
    for (const t of ['WebFetch', 'WebSearch', 'mcp__claude-in-chrome__navigate']) expect(m('working', t)).toBe('web')
  })
  test('any other work, or thinking, scrolls', () => {
    for (const t of ['Read', 'Grep', 'TodoWrite', 'mcp__x__y', 'Task']) expect(m('working', t)).toBe('scroll')
    expect(m('working')).toBe('scroll')
  })
  test('idle and waiting for permission show the screensaver, a stale session and an empty desk are off', () => {
    expect(m('idle')).toBe('saver')
    expect(m('idle', 'Edit')).toBe('saver')
    expect(m('waiting_perm', 'Bash')).toBe('saver')
    expect(m('stale', 'Bash')).toBe('off')
    expect(screenMode(undefined)).toBe('off')
  })
  test('on a sleeping floor every screen is off, whatever the session does', () => {
    expect(screenMode({ status: 'working', tool: 'Bash' }, true)).toBe('off')
    expect(screenMode({ status: 'idle' }, true)).toBe('off')
    expect(screenMode(undefined, true)).toBe('off')
  })
  test('the screen reads the session tool only: a subagent tool on the view changes nothing', () => {
    const view = { status: 'working' as const, tool: undefined, agents: [{ id: 'a', type: 'Explore', desc: '', tool: 'Edit', startedAt: 0 }] }
    expect(screenMode(view)).toBe('scroll')
  })
})
