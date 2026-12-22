import { describe, expect, test } from 'bun:test'

import { sv } from './fixtures'
import { detailsOf, headingOf, panelKey } from './panel'

test('the panel key changes with the session or its pseudo, not with a copy of the same data', () => {
  const s = sv(1, 0, { repo: 'a' })
  expect(panelKey(structuredClone(s), 'x')).toBe(panelKey(s, 'x'))
  expect(panelKey({ ...s, cost: s.cost + 1 }, 'x')).not.toBe(panelKey(s, 'x'))
  expect(panelKey(s, 'y')).not.toBe(panelKey(s, 'x'))
})

describe('headingOf', () => {
  test('the session name when it has a folder or a label, else the pseudo', () => {
    expect(headingOf({ cwdName: 'infra', displayName: 'lead' }, 'amber otter')).toBe('lead')
    expect(headingOf({ cwdName: '', displayName: 'pid 42' }, 'amber otter')).toBe('amber otter')
  })
})

describe('detailsOf', () => {
  test('the first row names the agent', () => {
    expect(detailsOf(sv(1, 0), 'amber otter')[0]).toEqual(['Agent', 'Claude Code'])
    expect(detailsOf(sv(1, 0, { agent: 'codex' }), 'amber otter')[0]).toEqual(['Agent', 'Codex'])
    expect(detailsOf(sv(1, 0, { agent: 'antigravity' }), 'amber otter')[0]).toEqual(['Agent', 'Antigravity'])
  })
  test('the other rows keep their order and their text', () => {
    const rows = detailsOf(sv(1, 0, { cwdName: 'app', repo: 'mono', model: 'm', cost: 1.5, status: 'working', tool: 'Bash' }), 'amber otter')
    expect(rows.slice(1)).toEqual([['Pseudo', 'amber otter'], ['Folder', 'app'], ['Repo', 'mono'], ['Model', 'm'], ['Status', 'working · Bash'], ['Cost', '$1.50']])
  })
})
