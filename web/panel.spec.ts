import { describe, expect, test } from 'bun:test'

import { sv } from './fixtures'
import { detailsOf, headingOf, lasted, panelKey, QUOTA_MS } from './panel'

const T = 1_800_000_000_000
const MIN = 60_000
const rowsOf = (over: Parameters<typeof sv>[2]) => Object.fromEntries(detailsOf(sv(1, 0, { arrivedAt: T, ...over }), 'Camille Moreau', T))

test('the panel key changes with the session, its avatar or a duration, not with a copy of the same data', () => {
  const s = sv(1, 0, { repo: 'a', arrivedAt: T })
  expect(panelKey(structuredClone(s), 'x', T)).toBe(panelKey(s, 'x', T))
  expect(panelKey(s, 'x', T + 1000)).toBe(panelKey(s, 'x', T))
  expect(panelKey(s, 'x', T + 5 * MIN)).not.toBe(panelKey(s, 'x', T))
  expect(panelKey({ ...s, cost: s.cost + 1 }, 'x', T)).not.toBe(panelKey(s, 'x', T))
  expect(panelKey(s, 'y', T)).not.toBe(panelKey(s, 'x', T))
})

test('lasted', () => {
  expect([0, -5, 59_999, MIN, 59 * MIN, 65 * MIN, 27 * 60 * MIN].map(lasted)).toEqual(['<1m', '<1m', '<1m', '1m', '59m', '1h 05m', '1d 3h'])
})

describe('headingOf', () => {
  test('the session name, else its label or folder, else the avatar', () => {
    expect(headingOf({ title: 'Fix the lift', cwdName: 'infra', displayName: 'lead' }, 'Camille Moreau')).toBe('Fix the lift')
    expect(headingOf({ title: '', cwdName: 'infra', displayName: 'lead' }, 'Camille Moreau')).toBe('lead')
    expect(headingOf({ title: '', cwdName: '', displayName: 'pid 42' }, 'Camille Moreau')).toBe('Camille Moreau')
  })
})

describe('detailsOf', () => {
  test('a full Codex session', () => {
    const rows = detailsOf(sv(1, 0, {
      agent: 'codex', cwdName: 'web', repo: 'mono', branch: 'main', model: 'gpt-6.3-astra', effort: 'medium', mode: 'default', status: 'working', tool: 'Bash',
      arrivedAt: T - 80 * MIN, turnStartedAt: T - 3 * MIN, turns: 4, toolCalls: 38, limits: [{ kind: 'five_hour', pct: 31.4, resetsAt: T + 1 }, { kind: 'seven_day', pct: 36 }],
    }), 'Camille Moreau', T)
    expect(rows).toEqual([
      ['Agent', 'Codex'], ['Avatar', 'Camille Moreau'], ['Model', 'gpt-6.3-astra · medium'], ['Repo', 'mono · main'], ['Folder', 'web'], ['Status', 'working · Bash · 3m'],
      ['Mode', 'default'], ['Cost', 'plan'], ['Quota', '5h 31% · 7d 36%'], ['Here', '1h 20m · 4 turns · 38 tools'],
    ])
  })
  test('what is not known has no row', () => {
    expect(Object.keys(rowsOf({}))).toEqual(['Agent', 'Avatar', 'Status', 'Cost', 'Here'])
    expect(rowsOf({ cwdName: 'app', repo: 'app' })).not.toHaveProperty('Folder')
    expect(rowsOf({ limits: [{ kind: 'five_hour', pct: 90, resetsAt: T - 1 }] })).not.toHaveProperty('Quota')
  })
  test('an old quota is not shown: idle for more than 10 minutes, or stale', () => {
    const limits = [{ kind: 'five_hour' as const, pct: 1 }]
    expect(rowsOf({ limits, idleSince: T - QUOTA_MS }).Quota).toBe('5h 1%')
    expect(rowsOf({ limits, idleSince: T - QUOTA_MS - 1 })).not.toHaveProperty('Quota')
    expect(rowsOf({ limits, status: 'stale' })).not.toHaveProperty('Quota')
  })
  test('dollars for Claude Code only: the other tools run on a plan', () => {
    expect(rowsOf({ cost: 1.5 }).Cost).toBe('$1.50')
    expect(rowsOf({ agent: 'antigravity' }).Cost).toBe('plan')
  })
  test('the time in the turn shows while the session is busy', () => {
    expect(rowsOf({ status: 'waiting_perm', turnStartedAt: T - 2 * MIN }).Status).toBe('waiting for permission · 2m')
    expect(rowsOf({ status: 'waiting_perm', tool: 'AskUserQuestion', turnStartedAt: T - 2 * MIN }).Status).toBe('waiting for your answer · 2m')
    expect(rowsOf({ status: 'idle', tool: 'Bash' }).Status).toBe('idle')
    expect(rowsOf({ turns: 1, toolCalls: 1 }).Here).toBe('<1m · 1 turn · 1 tool')
  })
})
