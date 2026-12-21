import { describe, expect, test } from 'claude-code/testing'

import { repoName } from '../hooks/repo'

const has = (...found: string[]) => async (p: string) => found.includes(p)

describe('repoName', () => {
  test('the nearest ancestor holding .git names the repo', async () => {
    expect(await repoName(has('/work/mono/.git'), '/work/mono/pkg/app')).toBe('mono')
  })
  test('the nearest wins over a farther one, and the cwd itself counts', async () => {
    expect(await repoName(has('/work/.git', '/work/mono/.git'), '/work/mono/pkg')).toBe('mono')
    expect(await repoName(has('/work/mono/pkg/.git'), '/work/mono/pkg')).toBe('pkg')
  })
  test('no .git anywhere: the base name of the cwd', async () => {
    expect(await repoName(has(), '/tmp/scratch')).toBe('scratch')
    expect(await repoName(has(), '/work/mono/')).toBe('mono')
  })
  test('a refused probe is a miss, never an error', async () => {
    expect(await repoName(async () => { throw new Error('refused') }, '/a/b')).toBe('b')
  })
  test('a .git at the filesystem root falls back to the cwd name', async () => {
    expect(await repoName(has('/.git'), '/work/app')).toBe('app')
  })
  test('windows separators and a drive root', async () => {
    expect(await repoName(has('C:\\code\\app/.git'), 'C:\\code\\app\\src')).toBe('app')
    expect(await repoName(has(), 'C:\\code')).toBe('code')
  })
  test('a very deep path is walked at most 64 levels', async () => {
    let probes = 0
    const deep = `/${Array.from({ length: 200 }, (_, i) => `d${i}`).join('/')}`
    await repoName(async () => (probes++, false), deep)
    expect(probes).toBeLessThanOrEqual(64)
  })
})

describe('repoName with a home folder', () => {
  const home = '/home/me'
  test('a .git at home is not the repo of a folder below it', async () => {
    expect(await repoName(has('/home/me/.git'), '/home/me/ghq/github.com/org', home)).toBe('org')
  })
  test('a real repo below home is still found', async () => {
    expect(await repoName(has('/home/me/.git', '/home/me/code/app/.git'), '/home/me/code/app/src', home)).toBe('app')
  })
  test('cwd at home (trailing slash or not) has no repo', async () => {
    expect(await repoName(has('/home/me/.git'), '/home/me', home)).toBe('')
    expect(await repoName(has('/home/me/.git'), '/home/me/', '/home/me/')).toBe('')
  })
  test('home without .git changes nothing', async () => {
    expect(await repoName(has(), '/home/me/code/app', home)).toBe('app')
    expect(await repoName(has('/home/me/code/.git'), '/home/me/code/app', home)).toBe('code')
  })
})
