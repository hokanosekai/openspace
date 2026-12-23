import { describe, expect, test } from 'bun:test'

import { assignRooms, destOf, inMeeting, pickRoom, roomKey } from './meeting'
import { SPOTS, meetingSpot } from './spots'

const ag = [{ id: 'a', type: 'Explore', desc: '', startedAt: 0 }]
const s = (over: object = {}) => ({ status: 'idle' as const, tool: undefined as string | undefined, agents: ag, ...over })

describe('inMeeting', () => {
  test('Claude Code: the turn ended and a background subagent still runs', () => {
    expect(inMeeting(s())).toBe(true)
  })
  test('the main thread waits on Agent or Task with a live subagent', () => {
    expect(inMeeting(s({ status: 'working', tool: 'Agent' }))).toBe(true)
    expect(inMeeting(s({ status: 'working', tool: 'Task' }))).toBe(true)
  })
  test('OpenCode: a session in its subagent call', () => {
    expect(inMeeting(s({ status: 'working', tool: 'subagent' }))).toBe(true)
  })
  test('Codex: a session in collaborationwait_agent with a live subagent', () => {
    expect(inMeeting(s({ status: 'working', tool: 'collaborationwait_agent' }))).toBe(true)
  })
  test('Antigravity: the root stopped and its child conversation still runs, which looks like Claude Code idle with an agent', () => {
    expect(inMeeting(s({ status: 'idle', tool: undefined }))).toBe(true)
  })
  test('a tool of its own, with subagents running, is no meeting', () => {
    for (const tool of ['Read', 'Bash', 'Edit', 'SendMessage', 'mcp__x__y']) expect(inMeeting(s({ status: 'working', tool }))).toBe(false)
  })
  test('no subagent, or a stale session: not a meeting', () => {
    expect(inMeeting(s({ agents: [] }))).toBe(false)
    expect(inMeeting(s({ status: 'stale' }))).toBe(false)
    expect(inMeeting(s({ status: 'stale', tool: 'Agent' }))).toBe(false)
  })
  test('a permission asked during the meeting keeps it', () => {
    expect(inMeeting(s({ status: 'waiting_perm', tool: 'Agent' }))).toBe(true)
    expect(inMeeting(s({ status: 'waiting_perm' }))).toBe(true)
  })
})

describe('pickRoom', () => {
  const taken = (...keys: [number, number][]) => new Set(keys.map(([f, t]) => roomKey(f, t)))
  test('the lowest free room of the own floor', () => {
    expect(pickRoom(1, taken())).toEqual({ floor: 1, table: 0 })
    expect(pickRoom(1, taken([1, 0]))).toEqual({ floor: 1, table: 1 })
    expect(pickRoom(0, taken([0, 0]))).toEqual({ floor: 0, table: 1 })
  })
  test('both rooms of a repo floor taken: a free room of the hall, the lowest one', () => {
    expect(pickRoom(1, taken([1, 0], [1, 1]))).toEqual({ floor: 0, table: 0 })
    expect(pickRoom(1, taken([1, 0], [1, 1], [0, 0]))).toEqual({ floor: 0, table: 1 })
  })
  test('everything taken, or the hall full for a hall session: none', () => {
    expect(pickRoom(1, taken([1, 0], [1, 1], [0, 0], [0, 1]))).toBeNull()
    expect(pickRoom(0, taken([0, 0], [0, 1]))).toBeNull()
  })
  test('a room of another floor never counts', () => {
    expect(pickRoom(2, taken([1, 0], [1, 1]))).toEqual({ floor: 2, table: 0 })
  })
})

describe('assignRooms', () => {
  const w = (id: number, floor: number, arrivedAt: number) => ({ id, floor, arrivedAt })
  test('a slot holds the room, its floor and the floor of the session', () => {
    expect(assignRooms([w(1, 2, 5)], new Set()).get(1)).toEqual({ table: 0, floor: 2, home: 2 })
  })
  test('two meetings on a repo floor take its two rooms, a third goes down to the hall', () => {
    const m = assignRooms([w(1, 1, 1), w(2, 1, 2), w(3, 1, 3)], new Set())
    expect(m.get(1)).toEqual({ table: 0, floor: 1, home: 1 })
    expect(m.get(2)).toEqual({ table: 1, floor: 1, home: 1 })
    expect(m.get(3)).toEqual({ table: 0, floor: 0, home: 1 })
  })
  test('the waiting sessions are served in the order they arrived in the office whatever the order of the list', () => {
    const m = assignRooms([w(3, 0, 30), w(1, 0, 10), w(2, 0, 20)], new Set())
    expect([...m.keys()].sort()).toEqual([1, 2])
    expect(m.has(3)).toBe(false)
  })
  test('a tie in arrival is broken by the id', () => {
    const m = assignRooms([w(9, 0, 5), w(4, 0, 5), w(7, 0, 5)], new Set())
    expect([...m.keys()].sort((a, b) => a - b)).toEqual([4, 7])
  })
  test('rooms already held are never given away: a running meeting keeps its room', () => {
    const m = assignRooms([w(5, 1, 1)], new Set([roomKey(1, 0)]))
    expect(m.get(5)).toEqual({ table: 1, floor: 1, home: 1 })
    expect(assignRooms([w(5, 1, 1)], new Set([roomKey(1, 0), roomKey(1, 1), roomKey(0, 0), roomKey(0, 1)])).size).toBe(0)
  })
  test('the first room to free goes to the one that waits the longest, on its floor or in the hall', () => {
    const held = new Set([roomKey(1, 0), roomKey(1, 1), roomKey(0, 1), roomKey(2, 0), roomKey(2, 1)])
    // the hall room 0 is free: the floor 1 session that came first takes it, the floor 2 one keeps waiting
    const m = assignRooms([w(8, 2, 20), w(7, 1, 10)], held)
    expect(m.get(7)).toEqual({ table: 0, floor: 0, home: 1 })
    expect(m.has(8)).toBe(false)
  })
})

describe('destOf', () => {
  test('the owner takes the head, the others the seats in order', () => {
    const slot = { table: 0 }
    expect(destOf(slot, 0)).toEqual({ spot: meetingSpot(0, 0), at: (SPOTS[meetingSpot(0, 0)] as (typeof SPOTS)[number]).at })
    expect(destOf(slot, 3).spot).toBe(meetingSpot(0, 3))
    expect(destOf({ table: 1 }, 5).spot).toBe(meetingSpot(1, 5))
  })
})
