import { describe, expect, test } from 'bun:test'

import type { Status } from '../shared/wire'
import { arcadeGame, ballAt, blinking, dots, mouth, runGait, stretching, talkOf, TURN_MS, gaitOf, GAITS, walkFrame, idleAct, keyLit, lean, pageFrame, phaseOf, poseOf, scroll, sipping, steam, typingHand, waveHand, type PoseIn } from './anim'
import type { Place } from './spots'

const pose = (over: Partial<PoseIn>) => poseOf({ status: 'idle', place: 'desk', walking: false, ...over })

describe('poseOf', () => {
  test('at the desk: idle, typing with a tool, thinking without one', () => {
    expect(pose({})).toBe('idle')
    expect(pose({ status: 'working', tool: 'Bash' })).toBe('type')
    expect(pose({ status: 'working', tool: 'Edit' })).toBe('type')
    expect(pose({ status: 'working' })).toBe('think')
  })
  test('at a spot, the spot decides', () => {
    expect(pose({ status: 'working', tool: 'Read', place: 'read' })).toBe('read')
    expect(pose({ status: 'working', tool: 'WebFetch', place: 'web' })).toBe('web')
    expect(pose({ status: 'working', tool: 'TodoWrite', place: 'plan' })).toBe('type')
    expect(pose({ place: 'coffee' })).toBe('sip')
  })
  test('a question to the user raises the hand like a permission ask, a normal tool does not', () => {
    for (const tool of ['AskUserQuestion', 'ExitPlanMode']) {
      expect(pose({ status: 'working', tool })).toBe(pose({ status: 'waiting_perm' }))
      expect(pose({ status: 'working', tool, place: 'read' })).toBe('wave')
    }
    expect(pose({ status: 'working', tool: 'Bash' })).not.toBe('wave')
  })
  test('a permission wait waves, wherever the actor stands', () => {
    expect(pose({ status: 'waiting_perm' })).toBe('wave')
    expect(pose({ status: 'waiting_perm', place: 'read' })).toBe('wave')
  })
  test('walking beats everything, a stale session included: it walks home before it naps', () => {
    expect(pose({ status: 'working', tool: 'Bash', walking: true })).toBe('walk')
    expect(pose({ status: 'waiting_perm', walking: true })).toBe('walk')
    expect(pose({ status: 'stale' })).toBe('still')
    expect(pose({ status: 'stale', walking: true })).toBe('walk')
    expect(pose({ status: 'stale', walking: true, nap: 'sofa' })).toBe('walk')
  })
  test('a walk back at a run is a run', () => {
    expect(pose({ status: 'working', tool: 'Bash', walking: true, run: true })).toBe('run')
    expect(pose({ walking: true })).toBe('walk')
  })
  test('a nap beats the rest: head on the arms at the desk, lying down on the sofa', () => {
    expect(pose({ status: 'stale', nap: 'desk' })).toBe('nap')
    expect(pose({ status: 'stale', place: 'sofa', nap: 'sofa' })).toBe('lie')
    expect(pose({ status: 'idle', nap: 'desk' })).toBe('nap') // a nap that ends is a nap until the avatar has moved
  })
  test('the places of the idle life', () => {
    expect(pose({ place: 'look' })).toBe('window')
    expect(pose({ place: 'plant' })).toBe('water')
    expect(pose({ place: 'bar' })).toBe('sip')
    expect(pose({ place: 'coffee' })).toBe('sip')
    expect(pose({ place: 'sofa', variant: 'magazine' })).toBe('magazine')
    expect(pose({ place: 'sofa', variant: 'phone' })).toBe('phone')
    expect(pose({ place: 'sofa', variant: 'book' })).toBe('book')
  })
  test('sat with somebody, a sofa or a chat is a talk; alone, a chatter just stands', () => {
    expect(pose({ place: 'sofa', variant: 'magazine', partner: true })).toBe('talk')
    expect(pose({ place: 'chat', partner: true })).toBe('talk')
    expect(pose({ place: 'chat' })).toBe('idle')
  })
  test('a game is on when both are there; the first one waits with its racket or its hands ready', () => {
    expect(pose({ place: 'pingpong', partner: true })).toBe('pingpong')
    expect(pose({ place: 'football', partner: true })).toBe('football')
    expect(pose({ place: 'pingpong' })).toBe('ready')
    expect(pose({ place: 'football' })).toBe('ready')
  })
  test('the arcade is played alone: its own pose, with or without a partner', () => {
    expect(pose({ place: 'arcade' })).toBe('arcade')
    expect(pose({ place: 'arcade', partner: true })).toBe('arcade')
    expect(pose({ place: 'arcade', walking: true })).toBe('walk')
  })
  test('the game on the arcade screen is one of three, the same for the same session and slot, and all three come up', () => {
    expect(arcadeGame(5, 9)).toBe(arcadeGame(5, 9))
    const seen = new Set<number>()
    for (let slot = 0; slot < 60; slot++) seen.add(arcadeGame(7, slot))
    expect([...seen].sort()).toEqual([0, 1, 2])
    const byId = new Set<number>()
    for (let id = 1; id < 60; id++) byId.add(arcadeGame(id, 4))
    expect(byId.size).toBe(3)
    for (let id = 1; id < 200; id++) expect([0, 1, 2]).toContain(arcadeGame(id, 3))
  })
  test('a stretch at the desk is its own pose; work comes first', () => {
    expect(pose({ stretching: true })).toBe('stretch')
    expect(pose({ stretching: true, status: 'working', tool: 'Bash' })).toBe('type')
  })
})

describe('the frames of the idle life', () => {
  test('the stretch lifts the arms for 1.2 s every 4 s', () => {
    expect([0, 1199, 1200, 3999, 4000].map(stretching)).toEqual([true, true, false, false, true])
  })
  test('a run goes through the four gaits, twice as fast as a walk', () => {
    expect([0, 90, 180, 270].map(runGait)).toEqual(['stand', 'stepL', 'stand', 'stepR'])
    expect(runGait(360)).toBe('stand')
  })
  test('a mouth opens and closes every 170 ms', () => {
    expect([0, 169, 170, 339, 340].map(mouth)).toEqual([true, true, false, false, true])
  })
  test('a ball goes from 0 to 1 and back over its period', () => {
    expect([0, 450, 900, 225, 675].map((t) => ballAt(t, 900))).toEqual([0, 1, 0, 0.5, 0.5])
  })
})

describe('who talks', () => {
  test('nobody talks alone', () => {
    expect(talkOf([], 0)).toBeNull()
    expect(talkOf([1], 0)).toBeNull()
  })
  test('the speaker is one of the sitters, the same for the whole turn', () => {
    for (let turn = 0; turn < 50; turn++) {
      const a = talkOf([3, 1, 2], turn * TURN_MS)!
      expect([1, 2, 3]).toContain(a.id)
      expect(talkOf([1, 2, 3], turn * TURN_MS + TURN_MS - 1)).toEqual(a)
    }
  })
  test('it depends on the ids and the wall clock only: the order of the list does not count, a reload shows the same', () => {
    for (let t = 0; t < 100_000; t += 777) expect(talkOf([5, 9], t)).toEqual(talkOf([9, 5], t))
  })
  test('all of them speak in turn, and one turn in five or so is a symbol of each kind', () => {
    const who = new Set<number>()
    const glyphs = new Set<string>()
    for (let turn = 0; turn < 400; turn++) {
      const t = talkOf([1, 2, 3], turn * TURN_MS)!
      who.add(t.id)
      glyphs.add(t.glyph)
    }
    expect([...who].sort()).toEqual([1, 2, 3])
    expect([...glyphs].sort()).toEqual(['bang', 'bulb', 'dots', 'heart'])
  })
  test('most turns are dots', () => {
    let dotsTurns = 0
    for (let turn = 0; turn < 1000; turn++) if (talkOf([1, 2], turn * TURN_MS)!.glyph === 'dots') dotsTurns++
    expect(dotsTurns).toBeGreaterThan(700)
    expect(dotsTurns).toBeLessThan(900)
  })
})

describe('frame timing', () => {
  test('typing hands alternate every 160 ms, one to six keys, monitor text scrolls', () => {
    expect([0, 160, 320, 480].map(typingHand)).toEqual([0, 1, 0, 1])
    for (let t = 0; t < 2000; t += 37) {
      expect(keyLit(t)).toBeGreaterThanOrEqual(0)
      expect(keyLit(t)).toBeLessThan(6)
      expect(scroll(t)).toBeGreaterThanOrEqual(0)
      expect(scroll(t)).toBeLessThan(6)
    }
    expect(new Set(Array.from({ length: 30 }, (_, i) => scroll(i * 140))).size).toBe(6)
  })
  test('a blink lasts 140 ms every 3.4 s', () => {
    expect([0, 139, 140, 3399, 3400, 3539, 3540].map(blinking)).toEqual([true, true, false, false, true, true, false])
  })
  test('the idle cycle is 12 s: a stretch, then a look left and a look right, otherwise nothing', () => {
    expect([0, 7999, 8000, 8899, 8900, 9999, 10000, 10449, 10450, 10899, 10900, 11999].map(idleAct)).toEqual(['none', 'none', 'none', 'none', 'none', 'none', 'left', 'left', 'right', 'right', 'none', 'none'])
    expect(idleAct(22_000)).toBe('left')
  })
  test('pages flip, steam rises, a sip is a short moment, the hand waves, dots count to three', () => {
    expect([0, 600, 1200, 1800, 2400].map(pageFrame)).toEqual([0, 1, 2, 3, 0])
    expect([0, 260, 520, 780].map(steam)).toEqual([0, 1, 2, 0])
    expect([0, 799, 800, 5999, 6000].map(sipping)).toEqual([true, true, false, false, true])
    expect([0, 220, 440].map(waveHand)).toEqual([0, 1, 0])
    expect([0, 380, 760, 1140].map(dots)).toEqual([1, 2, 3, 1])
    expect([0, 1100].map(lean)).toEqual([0, 1])
  })
  test('the phase is stable per id, inside one cycle, and differs between ids', () => {
    expect(phaseOf(42)).toBe(phaseOf(42))
    const phases = Array.from({ length: 20 }, (_, i) => phaseOf(1000 + i))
    for (const f of phases) {
      expect(f).toBeGreaterThanOrEqual(0)
      expect(f).toBeLessThan(12_000)
    }
    expect(new Set(phases).size).toBeGreaterThan(15)
  })
})

describe('walk cycle', () => {
  test('four frames of 150 ms: stand, left step, stand, right step, then again', () => {
    expect([0, 149, 150, 300, 450, 599, 600, 750].map(walkFrame)).toEqual([0, 0, 1, 2, 3, 3, 0, 1])
    expect([0, 150, 300, 450, 600].map(gaitOf)).toEqual(['stand', 'stepL', 'stand', 'stepR', 'stand'])
    expect(GAITS.length).toBe(4)
  })
})

describe('poseOf at a meeting', () => {
  test('a working session at the table thinks, a session that asked for a permission still raises its hand, walking walks', () => {
    expect(pose({ status: 'working', tool: 'Agent', place: 'meeting', walking: false })).toBe('think')
    expect(pose({ status: 'waiting_perm', tool: 'Agent', place: 'meeting', walking: false })).toBe('wave')
    expect(pose({ status: 'working', tool: 'Agent', place: 'meeting', walking: true })).toBe('walk')
  })
})
