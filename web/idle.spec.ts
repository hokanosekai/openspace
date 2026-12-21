import { describe, expect, test } from 'bun:test'

import { DEFAULTS, WEIGHTS, drawAct, freeze, LEVELS, levelOf, napOf, pairUp, place, Planner, planSlot, scaled, SLOT_MS, slotOf, slotStart, type Drawn, type Held, type PlanIn, type PlanSession } from './idle'
import { placeGroups, SPOTS } from './spots'

const MIN = 60_000
const ps = (id: number, floor = 1, idleFor = 40 * MIN): PlanSession => ({ id, floor, idleFor })
const input = (sessions: PlanSession[], over: Partial<PlanIn> = {}): PlanIn => ({ slot: 7, sessions, floors: [0, 1, 2], napping: [], ...over })
const forced = (act: Drawn, ids: number[]): Map<number, Drawn> => new Map(ids.map((i) => [i, act]))

describe('slots and levels', () => {
  test('a slot is 90 s of the wall clock', () => {
    expect(SLOT_MS).toBe(90_000)
    expect(slotOf(0)).toBe(0)
    expect(slotOf(89_999)).toBe(0)
    expect(slotOf(90_000)).toBe(1)
    expect(slotStart(3)).toBe(270_000)
  })
  test('nothing under 2 minutes, then near, floor and building levels at 2, 10 and 30 minutes', () => {
    expect(levelOf(0)).toBe('none')
    expect(levelOf(2 * MIN - 1)).toBe('none')
    expect(levelOf(2 * MIN)).toBe('near')
    expect(levelOf(10 * MIN - 1)).toBe('near')
    expect(levelOf(10 * MIN)).toBe('floor')
    expect(levelOf(30 * MIN - 1)).toBe('floor')
    expect(levelOf(30 * MIN)).toBe('building')
  })
  test('the slot length and the thresholds shrink together', () => {
    const c = scaled(12)
    expect(c.slotMs).toBe(9_000)
    expect(c.levels).toEqual({ near: 12_000, floor: 60_000, building: 180_000 })
    expect(levelOf(11_999, c)).toBe('none')
    expect(levelOf(12_000, c)).toBe('near')
    expect(slotOf(18_000, c)).toBe(2)
    expect(scaled(120)).toEqual(DEFAULTS)
    expect(LEVELS.near).toBe(2 * MIN)
  })
})

describe('the draw', () => {
  const share = (level: 'near' | 'floor' | 'building') => {
    const n = new Map<string, number>()
    const N = 6000
    for (let id = 1; id <= N; id++) n.set(drawAct(id, 11, level), (n.get(drawAct(id, 11, level)) ?? 0) + 1)
    return { n, of: (a: string) => (n.get(a) ?? 0) / N }
  }
  test('under 2 minutes the desk, always', () => {
    for (let id = 1; id < 200; id++) expect(drawAct(id, 3, 'none')).toBe('desk')
  })
  test('each level widens the activities of the one before', () => {
    const acts = (l: 'near' | 'floor' | 'building') => new Set(share(l).n.keys())
    expect([...acts('near')].sort()).toEqual(['coffee', 'desk', 'stretch', 'window'])
    expect([...acts('floor')].sort()).toEqual(['arcade', 'chat', 'coffee', 'desk', 'plant', 'sofa', 'stretch', 'window'])
    expect([...acts('building')].sort()).toEqual(['arcade', 'chat', 'coffee', 'desk', 'game', 'plant', 'sofa', 'stretch', 'visit', 'window'])
  })
  test('the desk share is about 60, 35 and 25 percent', () => {
    expect(share('near').of('desk')).toBeGreaterThan(0.56)
    expect(share('near').of('desk')).toBeLessThan(0.64)
    expect(share('floor').of('desk')).toBeGreaterThan(0.31)
    expect(share('floor').of('desk')).toBeLessThan(0.39)
    expect(share('building').of('desk')).toBeGreaterThan(0.21)
    expect(share('building').of('desk')).toBeLessThan(0.29)
  })
  test('the same session in the same slot draws the same, another slot may differ', () => {
    expect(drawAct(5, 9, 'building')).toBe(drawAct(5, 9, 'building'))
    const slots = new Set(Array.from({ length: 40 }, (_, s) => drawAct(5, s, 'building')))
    expect(slots.size).toBeGreaterThan(3)
  })
  test('a redraw is among the solo activities only', () => {
    for (let id = 1; id < 400; id++) for (const a of [1, 2, 3]) expect(['chat', 'game']).not.toContain(drawAct(id, 5, 'building', a))
  })
})

describe('the arcade', () => {
  const weight = (level: 'near' | 'floor' | 'building', act: string) => WEIGHTS[level].find(([a]) => a === act)?.[1] ?? 0
  const count = (p: ReturnType<typeof place>, act: string) => [...p.values()].filter((o) => o.act === act)
  test('every table still sums to 100, the desk share stays, the arcade is 6 from the floor level on and absent from the near one', () => {
    for (const l of ['near', 'floor', 'building'] as const) expect(WEIGHTS[l].reduce((n, [, x]) => n + x, 0)).toBe(100)
    expect([weight('near', 'desk'), weight('floor', 'desk'), weight('building', 'desk')]).toEqual([60, 35, 25])
    expect([weight('near', 'arcade'), weight('floor', 'arcade'), weight('building', 'arcade')]).toEqual([0, 6, 6])
  })
  test('the draw reaches the arcade at the floor level and above, about 6 percent of the time, never under it', () => {
    for (let id = 1; id < 300; id++) expect(drawAct(id, 4, 'near')).not.toBe('arcade')
    for (const l of ['floor', 'building'] as const) {
      let n = 0
      for (let id = 1; id <= 6000; id++) if (drawAct(id, 11, l) === 'arcade') n++
      expect(n / 6000).toBeGreaterThan(0.045)
      expect(n / 6000).toBeLessThan(0.075)
    }
  })
  test('one place, in the hall: the first one gets it, the others fall back, whatever floor they are on', () => {
    const [[spot]] = placeGroups('arcade', 0) as [[number]]
    const p = place(input([ps(1, 1), ps(2, 2), ps(3, 0)]), forced('arcade', [1, 2, 3]))
    expect(p.get(1)).toEqual({ act: 'arcade', floor: 0, spot })
    expect(count(p, 'arcade').length).toBe(1)
    for (const i of [2, 3]) expect(p.get(i)!.act).not.toBe('arcade')
  })
  test('a session of a repo floor plays in the hall, a hall session too', () => {
    for (const floor of [0, 1, 2]) expect(place(input([ps(1, floor)]), forced('arcade', [1])).get(1)).toMatchObject({ act: 'arcade', floor: 0 })
  })
  test('a session that falls back from the arcade redraws among the solo activities and may end at its desk', () => {
    const ids = [1, 2, 3, 4, 5, 6]
    const p = place(input(ids.map((i) => ps(i, 1, 12 * MIN))), forced('arcade', ids))
    expect(count(p, 'arcade').length).toBe(1)
    for (const o of p.values()) expect(['desk', 'stretch', 'coffee', 'window', 'sofa', 'plant', 'arcade']).toContain(o.act)
  })
})

describe('the frozen input', () => {
  const s = (id: number, over: object = {}) => ({ id, floor: 1, seat: id, status: 'idle', idleSince: 0, ...over })
  test('only idle sessions with a seat, idle since the start of the slot, and their idle time at that moment', () => {
    const t = slotStart(4)
    const out = freeze(4, [s(1, { idleSince: t - 5 * MIN }), s(2, { idleSince: t }), s(3, { idleSince: t + 1 }), s(4, { seat: null, idleSince: 0 }), s(5, { status: 'working', idleSince: 0 }), s(6, { status: 'stale', idleSince: 0 }), s(7, { idleSince: null })])
    expect(out).toEqual([{ id: 1, floor: 1, idleFor: 5 * MIN }, { id: 2, floor: 1, idleFor: 0 }])
  })
  test('the order of the input does not matter', () => {
    const list = [s(3), s(1), s(2)]
    expect(freeze(2, list)).toEqual(freeze(2, [...list].reverse()))
  })
})

describe('the plan', () => {
  test('under 2 minutes every session stays at its desk', () => {
    const p = planSlot(input([ps(1, 1, 119_999), ps(2, 2, 0)]))
    for (const o of p.values()) expect(o.act).toBe('desk')
    expect(p.size).toBe(2)
  })
  test('the same input gives the same plan, and the memo gives the same object', () => {
    const list = Array.from({ length: 24 }, (_, i) => ps(i + 1, 1 + (i % 2), (i % 5) * 12 * MIN))
    expect(planSlot(input(list))).toEqual(planSlot(input([...list].reverse())))
    const m = new Planner()
    const a = m.at(input(list))
    expect(m.at(input(list))).toBe(a)
    expect(m.at(input(list, { slot: 8 }))).not.toBe(a)
  })
  test('invariants over many slots: no place twice, partners are mutual, games are in the hall, a stretch has no place', () => {
    const list = Array.from({ length: 36 }, (_, i) => ps(i + 1, i % 4, (3 + (i % 9) * 4) * MIN))
    for (let slot = 0; slot < 40; slot++) {
      const p = planSlot(input(list, { slot, floors: [0, 1, 2, 3] }))
      expect(p.size).toBe(list.length)
      const seen = new Set<string>()
      for (const [id, o] of p) {
        if (o.spot !== null) {
          expect(seen.has(`${o.floor}:${o.spot}`)).toBe(false)
          seen.add(`${o.floor}:${o.spot}`)
        } else expect(['desk', 'stretch']).toContain(o.act)
        if (o.act === 'chat' || o.act === 'game') {
          const q = p.get(o.with as number)!
          expect(q.act).toBe(o.act)
          expect(q.with).toBe(id)
          expect(q.floor).toBe(o.floor)
        }
        if (o.act === 'game') expect(o.floor).toBe(0)
        if (o.act === 'chat') expect(o.floor).toBe(list.find((s) => s.id === id)!.floor)
        if (o.act === 'sofa' && o.variant === 'book') expect(SPOTS[o.shelf as number]!.kind).toBe('read')
        else expect(o.shelf).toBeUndefined()
      }
    }
  })
})

describe('pairs', () => {
  test('two by two in id order, the highest id is the odd one out', () => {
    expect(pairUp([9, 1, 5, 3, 7])).toEqual({ pairs: [[1, 3], [5, 7]], odd: 9 })
    expect(pairUp([4, 2])).toEqual({ pairs: [[2, 4]], odd: null })
    expect(pairUp([])).toEqual({ pairs: [], odd: null })
  })
  test('chat: on one floor, in id order, the odd one falls back', () => {
    const p = place(input([1, 3, 5, 7, 9].map((i) => ps(i))), forced('chat', [1, 3, 5, 7, 9]))
    const [g0, g1] = placeGroups('chat', 1) as [number[], number[]]
    expect(p.get(1)).toEqual({ act: 'chat', floor: 1, spot: g0[0] as number, with: 3 })
    expect(p.get(3)).toEqual({ act: 'chat', floor: 1, spot: g0[1] as number, with: 1 })
    expect(p.get(5)).toEqual({ act: 'chat', floor: 1, spot: g1[0] as number, with: 7 })
    expect(p.get(7)).toEqual({ act: 'chat', floor: 1, spot: g1[1] as number, with: 5 })
    expect(p.get(9)!.act).not.toBe('chat')
  })
  test('chat: two pairs per floor, the third pair falls back', () => {
    const p = place(input([1, 2, 3, 4, 5, 6].map((i) => ps(i))), forced('chat', [1, 2, 3, 4, 5, 6]))
    expect([...p.values()].filter((o) => o.act === 'chat').length).toBe(4)
    expect(p.get(5)!.act).not.toBe('chat')
    expect(p.get(6)!.act).not.toBe('chat')
  })
  test('chat: pairs are made floor by floor', () => {
    const p = place(input([ps(1, 1), ps(2, 2), ps(3, 1), ps(4, 2), ps(5, 1)]), forced('chat', [1, 2, 3, 4, 5]))
    expect(p.get(1)!.with).toBe(3)
    expect(p.get(2)!.with).toBe(4)
    expect(p.get(5)!.act).not.toBe('chat')
  })
  test('game: over the building, the first pair at the ping-pong table, the second at the table football, the rest fall back', () => {
    const list = [ps(1, 1), ps(2, 2), ps(3, 0), ps(4, 1), ps(5, 2), ps(6, 0), ps(7, 1)]
    const p = place(input(list), forced('game', [1, 2, 3, 4, 5, 6, 7]))
    expect([1, 2].map((i) => p.get(i)!.variant)).toEqual(['pingpong', 'pingpong'])
    expect([3, 4].map((i) => p.get(i)!.variant)).toEqual(['football', 'football'])
    expect(p.get(1)!.with).toBe(2)
    expect(p.get(4)!.with).toBe(3)
    const [pp] = placeGroups('pingpong', 0) as [number[]]
    expect([p.get(1)!.spot, p.get(2)!.spot]).toEqual(pp)
    for (const i of [1, 2, 3, 4]) expect(p.get(i)!.floor).toBe(0)
    for (const i of [5, 6, 7]) expect(p.get(i)!.act).not.toBe('game')
  })
})

describe('places', () => {
  const count = (p: ReturnType<typeof place>, act: string) => [...p.values()].filter((o) => o.act === act)
  test('the coffee machine takes 2, the windows 2, the plants 2, the sofa 3: the others fall back', () => {
    for (const [act, cap] of [['coffee', 2], ['window', 2], ['plant', 2], ['sofa', 3]] as const) {
      const ids = [1, 2, 3, 4, 5]
      const p = place(input(ids.map((i) => ps(i))), forced(act, ids))
      expect(count(p, act).length).toBe(cap)
      expect(new Set(count(p, act).map((o) => o.spot)).size).toBe(cap)
    }
  })
  test('the places are per floor', () => {
    const p = place(input([ps(1, 1), ps(2, 1), ps(3, 2), ps(4, 2)]), forced('coffee', [1, 2, 3, 4]))
    expect(count(p, 'coffee').length).toBe(4)
  })
  test('a seat where somebody sleeps is not given', () => {
    const [a, b, c] = placeGroups('sofa', 1).map((g) => g[0] as number) as [number, number, number]
    const held: Held[] = [{ floor: 1, spot: a }, { floor: 1, spot: b }]
    const p = place(input([ps(1), ps(2), ps(3)], { napping: held }), forced('sofa', [1, 2, 3]))
    expect(count(p, 'sofa').map((o) => o.spot)).toEqual([c])
  })
  test('a falling back session ends at the desk when nothing is free (never more than the places)', () => {
    const ids = Array.from({ length: 12 }, (_, i) => i + 1)
    const p = place(input(ids.map((i) => ps(i, 1, 3 * MIN)), { slot: 2 }), forced('coffee', ids))
    expect(count(p, 'coffee').length).toBe(2)
    for (const o of p.values()) expect(['desk', 'stretch', 'coffee', 'window']).toContain(o.act) // near level: the redraw cannot reach the sofa
  })
  test('the sofa book comes from the shelf place of the same number as the seat', () => {
    let seen = 0
    for (let slot = 0; slot < 60 && seen < 3; slot++) {
      const p = place(input([ps(1), ps(2), ps(3)], { slot }), forced('sofa', [1, 2, 3]))
      for (const o of p.values()) {
        if (o.variant !== 'book') continue
        seen++
        const seat = placeGroups('sofa', 1).findIndex((g) => g[0] === o.spot)
        expect(o.shelf).toBe((placeGroups('shelf', 1)[seat] as number[])[0])
      }
    }
    expect(seen).toBeGreaterThan(0)
  })
})

describe('visits', () => {
  test('a visit goes to a floor other than the own one: the hall bar or the sofa of another repo floor', () => {
    const acts = new Set<string>()
    for (let id = 1; id <= 80; id++) {
      const p = place(input([ps(id, 1)], { floors: [0, 1, 2, 3] }), forced('visit', [id]))
      const o = p.get(id)!
      expect(o.floor).not.toBe(1)
      expect([0, 2, 3]).toContain(o.floor)
      expect(['bar', 'sofa']).toContain(o.act)
      if (o.act === 'bar') expect(o.floor).toBe(0)
      acts.add(`${o.act}:${o.floor}`)
    }
    expect(acts.size).toBeGreaterThan(2)
  })
  test('a hall session visits the lounge of a repo floor, or stays home when there is none', () => {
    const p = place(input([ps(1, 0)], { floors: [0, 1, 2] }), forced('visit', [1]))
    expect(p.get(1)!.act).toBe('sofa')
    expect([1, 2]).toContain(p.get(1)!.floor)
    const q = place(input([ps(1, 0)], { floors: [0] }), forced('visit', [1]))
    expect(q.get(1)!.floor).toBe(0)
    expect(q.get(1)!.act).not.toBe('sofa')
  })
  test('the floor own sessions take the sofa before a visitor', () => {
    const own = [10, 11, 12].map((i) => ps(i, 1))
    const full = place(input([ps(1, 0), ...own], { floors: [0, 1] }), new Map<number, Drawn>([[1, 'visit'], [10, 'sofa'], [11, 'sofa'], [12, 'sofa']]))
    expect([10, 11, 12].every((i) => full.get(i)!.act === 'sofa')).toBe(true)
    expect(full.get(1)!.act).not.toBe('sofa')
    const room = place(input([ps(1, 0), ...own.slice(0, 2)], { floors: [0, 1] }), new Map<number, Drawn>([[1, 'visit'], [10, 'sofa'], [11, 'sofa']]))
    expect(room.get(1)).toMatchObject({ act: 'sofa', floor: 1 })
    expect(new Set([1, 10, 11].map((i) => room.get(i)!.spot)).size).toBe(3)
  })
  test('the bar has two places', () => {
    const list = [1, 2, 3, 4].map((i) => ps(i, 1))
    let bars = 0
    for (let slot = 0; slot < 30; slot++) {
      const p = place(input(list, { slot, floors: [0, 1] }), forced('visit', [1, 2, 3, 4]))
      const n = [...p.values()].filter((o) => o.act === 'bar')
      expect(n.length).toBeLessThanOrEqual(2)
      bars += n.length
    }
    expect(bars).toBeGreaterThan(0)
  })
})

describe('naps', () => {
  const all = () => true
  test('the seed decides between the desk and the sofa, the same every time', () => {
    const r = Array.from({ length: 40 }, (_, i) => napOf(i + 1, 1, all))
    expect(r.filter((x) => x === null).length).toBeGreaterThan(5)
    expect(r.filter((x) => x !== null).length).toBeGreaterThan(5)
    expect(napOf(3, 1, all)).toEqual(napOf(3, 1, all))
  })
  test('a lying nap takes two seats side by side', () => {
    const seats = placeGroups('sofa', 1).map((g) => g[0] as number)
    for (let id = 1; id <= 40; id++) {
      const n = napOf(id, 1, all)
      if (n === null) continue
      expect(n.length).toBe(2)
      expect([[seats[0], seats[1]], [seats[1], seats[2]]]).toContainEqual(n)
    }
  })
  test('the other pair when the first is taken, the desk when the sofa has no two free seats', () => {
    const seats = placeGroups('sofa', 1).map((g) => g[0] as number)
    const id = Array.from({ length: 40 }, (_, i) => i + 1).find((i) => napOf(i, 1, all) !== null)!
    const first = napOf(id, 1, all)!
    const other = napOf(id, 1, (s) => !first.includes(s))
    expect(other === null || other.every((s) => !first.includes(s))).toBe(true)
    expect(napOf(id, 1, (s) => s === seats[0])).toBeNull()
    expect(napOf(id, 1, () => false)).toBeNull()
  })
})
