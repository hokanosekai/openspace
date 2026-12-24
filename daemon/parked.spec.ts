import { describe, expect, test } from 'bun:test'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import type { WireEvent } from '../shared/wire'
import { dropParked, goesOnIn, readJob, sessionsDir, type Job } from './parked'
import { emptyState, noEffects, reduce } from './reduce'

const office = (...names: [number, string][]) => {
  const st = emptyState()
  for (const [pid, cwdName] of names) reduce(st, { pid, sid: `s${pid}`, epoch: 1, seq: 0, kind: 'session', cwdName } as WireEvent, 0)
  return st
}
const jobs = (o: Record<number, Job>) => (pid: number) => o[pid] ?? {}
const drop = (st: ReturnType<typeof office>, o: Record<number, Job>) => {
  const fx = noEffects()
  dropParked(st, jobs(o), fx)
  return fx
}

describe('parked sessions', () => {
  test('the parked process leaves, the background one stays and takes the name back', () => {
    const st = office([1, 'infra'], [2, 'infra'])
    expect(st.sessions.get(2)!.displayName).toBe('infra #2')
    const fx = drop(st, { 1: { parkedOn: 'j' }, 2: { job: 'j' } })
    expect(fx.removed).toEqual([1])
    expect(fx.changed.has(2)).toBe(true)
    expect(st.sessions.get(2)!.displayName).toBe('infra')
  })
  test('another name is not taken', () => {
    const st = office([1, 'infra'], [2, 'site'])
    drop(st, { 1: { parkedOn: 'j' }, 2: { job: 'j' } })
    expect([...st.sessions.values()].map((s) => s.displayName)).toEqual(['site'])
  })
  test('a parked process keeps its desk when its job is not in the office', () => {
    const st = office([1, 'infra'], [2, 'infra'])
    expect(drop(st, { 1: { parkedOn: 'j' }, 2: { job: 'other' } }).removed).toEqual([])
    expect(goesOnIn(st, 1, jobs({ 1: { parkedOn: 'j' } }))).toBeNull()
  })
  test('two sessions of one repo with no parking both stay', () => {
    const st = office([1, 'infra'], [2, 'infra'])
    expect(drop(st, {}).removed).toEqual([])
  })
  test('a process parked on itself stays', () => {
    const st = office([1, 'infra'])
    expect(drop(st, { 1: { job: 'j', parkedOn: 'j' } }).removed).toEqual([])
  })
})

describe('the record of Claude Code', () => {
  const dir = mkdtempSync(join(tmpdir(), 'os-jobs-'))
  test('the two ids are read, anything else is nobody parked', () => {
    writeFileSync(join(dir, '1.json'), JSON.stringify({ pid: 1, parkedJobId: 'j', name: 'x' }))
    writeFileSync(join(dir, '2.json'), JSON.stringify({ jobId: 'j', parkedJobId: null }))
    writeFileSync(join(dir, '3.json'), '{"parkedJobId":')
    writeFileSync(join(dir, '4.json'), 'null')
    writeFileSync(join(dir, '5.json'), JSON.stringify({ jobId: 7, parkedJobId: '' }))
    const read = readJob(dir)
    expect(read(1)).toEqual({ parkedOn: 'j' })
    expect(read(2)).toEqual({ job: 'j' })
    for (const pid of [3, 4, 5, 6]) expect(read(pid)).toEqual({})
  })
  test('the folder follows CLAUDE_CONFIG_DIR, else the home folder', () => {
    expect(sessionsDir({ CLAUDE_CONFIG_DIR: '/c', HOME: '/h' })).toBe('/c/sessions')
    expect(sessionsDir({ HOME: '/h' })).toBe('/h/.claude/sessions')
  })
})
