import { describe, expect, test } from 'bun:test'

import { branchOf, gitDirOf } from './git'

describe('branchOf', () => {
  test('the branch of a HEAD, slashes kept', () => {
    expect(branchOf('ref: refs/heads/main\n')).toBe('main')
    expect(branchOf('ref: refs/heads/feat/harness-details\n')).toBe('feat/harness-details')
  })
  test('a detached HEAD gives the first 7 characters of the commit', () => {
    expect(branchOf(`${'1bf4011'}${'a'.repeat(33)}\n`)).toBe('1bf4011')
  })
  test('anything else gives nothing', () => {
    for (const s of ['', 'tok-123', 'ref: refs/remotes/origin/main', 'gitdir: /x']) expect(branchOf(s)).toBeUndefined()
  })
  test('a secret in a branch name is masked and a long one is cut', () => {
    expect(branchOf(`ref: refs/heads/fix/ghp_${'a'.repeat(30)}`)).toBe('fix/***')
    expect(Array.from(branchOf(`ref: refs/heads/${'z'.repeat(90)}`) as string).length).toBe(60)
  })
})

describe('gitDirOf', () => {
  test('an absolute folder, or one relative to the root', () => {
    expect(gitDirOf('gitdir: /r/.git/worktrees/x\n', '/w/x')).toBe('/r/.git/worktrees/x')
    expect(gitDirOf('gitdir: ../.git/modules/x\n', '/w/x/')).toBe('/w/x/../.git/modules/x')
    expect(gitDirOf('nothing here', '/w/x')).toBeUndefined()
  })
})
