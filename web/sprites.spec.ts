import { describe, expect, test } from 'bun:test'

import { AGENT_KINDS, agentRow } from '../shared/agents'
import { HALL_SEATS, SEATS, islandOf, type SessionView } from '../shared/wire'
import { CANVAS_H, CANVAS_W, DESKS, HALL, rugColor, TABLES } from './layout'
import { Scene } from './scene'
import { arcadeGame, phaseOf, type Pose } from './anim'
import { lightAt } from './daycycle'
import { deskItems } from './desk'
import { Effects } from './effects'
import { FADE_MS, Fades } from './fade'
import { lookOf } from './look'
import { at, awayChair, awayChairDepth, drawFrame, drawRoom, glyphOf, lieDown, NAP_DROP, overlay, Painter } from './sprites'
import { napOf, type Plan } from './idle'
import { TURN_MS } from './anim'
import { placeGroups, SPOTS } from './spots'

import { sv as fixture } from './fixtures'
const sv = (id: number, seat: number, over: Partial<SessionView> = {}): SessionView => fixture(id, seat, { status: 'working', ...over })
const opaque = (p: Painter) => { let n = 0; for (let i = 3; i < p.data.length; i += 4) if (p.data[i] > 0) n++; return n }

describe('sprites', () => {
  test('the room paints most of the canvas', () => {
    const p = new Painter(CANVAS_W, CANVAS_H)
    drawRoom(p)
    expect(opaque(p)).toBeGreaterThan(CANVAS_W * CANVAS_H * 0.4)
  })
  test('a frame gives one hit per avatar and one per subagent', () => {
    const p = new Painter(CANVAS_W, CANVAS_H)
    const sc = new Scene()
    const sessions = new Map([[1, sv(1, 0, { tool: 'Bash', agents: [{ id: 'a', type: 'Explore', desc: '', startedAt: 0 }] })], [2, sv(2, 4, { status: 'waiting_perm' })]])
    sc.sync(sessions.values(), true)
    const hits = drawFrame(p, sc, sessions, 0)
    expect(hits.filter((h) => h.kind === 'session').length).toBe(2)
    expect(hits.filter((h) => h.kind === 'agent').length).toBe(1)
  })
    test('tools map to glyphs', () => {
    expect(glyphOf('Bash')).toBe('bash')
    expect(glyphOf('MultiEdit')).toBe('edit')
    expect(glyphOf('WebFetch')).toBe('web')
    expect(glyphOf('Glob')).toBe('grep')
    expect(glyphOf('mcp__x__y')).toBe('dots')
  })
})

describe('sprites fixes', () => {
  test('an expired flight draws nothing', () => {
    const mk = (withFlight: boolean) => {
      const p = new Painter(CANVAS_W, CANVAS_H)
      const sc = new Scene()
      if (withFlight) sc.addFlight({ gx: 3, gy: 6 }, { gx: 7, gy: 6 }, 0)
      drawFrame(p, sc, new Map(), 5000)
      return opaque(p)
    }
    expect(mk(true)).toBe(mk(false))
  })
  test('hit boxes cover the raised arm and the accessory', () => {
    const p = new Painter(CANVAS_W, CANVAS_H)
    const sc = new Scene()
    const sessions = new Map([[2, sv(2, 4, { status: 'waiting_perm', agents: [{ id: 'a', type: 'Explore', desc: '', startedAt: 0 }] })]])
    sc.sync(sessions.values(), true)
    const hits = drawFrame(p, sc, sessions, 0)
    expect(hits.find((h) => h.kind === 'session')!.box.w).toBe(16)
    expect(hits.find((h) => h.kind === 'agent')!.box.w).toBe(14)
  })
})

describe('rugs', () => {
  const centre = (repo: string | null): number[] => {
    const p = new Painter(CANVAS_W, CANVAS_H)
    drawFrame(p, new Scene(), new Map(repo === null ? [] : [[1, sv(1, 0, { repo })]]), 0)
    const [x, y] = at(4.2, 3.7)
    const i = (Math.round(y) * p.w + Math.round(x)) * 4
    return [p.data[i]!, p.data[i + 1]!, p.data[i + 2]!, p.data[i + 3]!]
  }
  test('an empty island has no rug, an occupied one has the colour of its repo', () => {
    expect(centre(null)).toEqual([0, 0, 0, 0])
    expect(centre('a')[3]).toBe(255)
    expect(centre('a')).not.toEqual(centre('b'))
    expect(centre('a')).toEqual(centre('a'))
  })
})

describe('hits', () => {
  test('two subagents of one type have their own hit, key and task, a session shows its given name', () => {
    const p = new Painter(CANVAS_W, CANVAS_H)
    const sc = new Scene()
    const agents = [
      { id: 'a', type: 'Explore', desc: 'd1', task: 't1', startedAt: 0 },
      { id: 'b', type: 'Explore', desc: 'd2', startedAt: 0 },
    ]
    const sessions = new Map([[1, sv(1, 0, { agents })]])
    sc.sync(sessions.values(), true)
    const hits = drawFrame(p, sc, sessions, 0, new Map([[1, 'amber otter']]))
    const ag = hits.filter((h) => h.kind === 'agent')
    expect(ag.map((h) => h.key)).toEqual(['agent:1:a', 'agent:1:b'])
    expect(ag.map((h) => h.task)).toEqual(['t1', 'd2'])
    expect(hits.find((h) => h.kind === 'session')).toMatchObject({ key: 'session:1', name: 'amber otter' })
    expect(drawFrame(new Painter(CANVAS_W, CANVAS_H), sc, sessions, 0).find((h) => h.kind === 'session')!.name).toBe('s1')
  })
})

describe('subagent depth', () => {
  test('a subagent left of its desk is drawn over the desk, not under it', () => {
    const p = new Painter(CANVAS_W, CANVAS_H)
    const sc = new Scene()
    const agents = [0, 1, 2].map((i) => ({ id: `a${i}`, type: 'Explore', desc: '', startedAt: 0 }))
    const sessions = new Map([[1, sv(1, 0, { agents })]])
    sc.sync(sessions.values(), true)
    const hits = drawFrame(p, sc, sessions, 0).filter((h) => h.kind === 'agent')
    expect(hits.length).toBe(3)
    // MINI row 11 is the belt of pants (#4a4f63): none of it may be hidden by the desk top
    for (const h of hits) {
      for (const col of [2, 3, 4, 5, 6, 7]) {
        const i = ((h.box.y + 11) * p.w + h.box.x + col) * 4
        expect([p.data[i], p.data[i + 1], p.data[i + 2]]).toEqual([0x4a, 0x4f, 0x63])
      }
    }
  })
})

const sig = (d: Uint8ClampedArray) => {
  let h = 0
  for (let i = 0; i < d.length; i += 3) h = (Math.imul(h, 31) + (d[i] as number)) | 0
  return h
}
const frameOf = (s: SessionView, now: number) => {
  const p = new Painter(CANVAS_W, CANVAS_H)
  const sc = new Scene()
  const m = new Map([[s.id, s]])
  sc.sync(m.values(), true)
  drawFrame(p, sc, m, now)
  return p.data
}
const paint = (pose: Pose, t: number, flip = false) => {
  const p = new Painter(40, 40)
  overlay(p, pose, t, 10, 5, lookOf('sid-1'), flip)
  return p.data
}
const blank = (d: Uint8ClampedArray) => d.every((v) => v === 0)

describe('micro-animations', () => {
  test('idle: a blink paints the lids, open eyes paint nothing', () => {
    expect(blank(paint('idle', 0))).toBe(false)
    expect(blank(paint('idle', 1000))).toBe(true)
  })
  test('idle: a look left and a look right paint something different, and a stretch lifts both arms', () => {
    const left = sig(paint('idle', 10_100))
    const right = sig(paint('idle', 10_600))
    const stretch = sig(paint('stretch', 500))
    expect(new Set([left, right, stretch]).size).toBe(3)
    expect(blank(paint('idle', 10_100))).toBe(false)
    expect(sig(paint('stretch', 500))).not.toBe(sig(paint('stretch', 2000))) // arms up, then down: the pose keeps blinking and looking around
    expect(sig(paint('stretch', 2000))).toBe(sig(paint('idle', 2000)))
  })
  test('type: the hands swap every 160 ms, and the picture is mirrored with the sprite', () => {
    expect(sig(paint('type', 0))).not.toBe(sig(paint('type', 160)))
    expect(sig(paint('type', 0))).not.toBe(sig(paint('type', 0, true)))
  })
  test('read: the page flips; sip: the cup rises for a moment and the steam moves; think: the hand is on the chin', () => {
    expect(sig(paint('read', 0))).not.toBe(sig(paint('read', 600)))
    expect(sig(paint('sip', 0))).not.toBe(sig(paint('sip', 3000)))
    expect(sig(paint('sip', 3000))).not.toBe(sig(paint('sip', 3260)))
    expect(blank(paint('think', 0))).toBe(false)
  })
  test('walking, a stale session and a plain web stand paint no overlay', () => {
    for (const pose of ['walk', 'still', 'wave'] as const) expect(blank(paint(pose, 0))).toBe(true)
  })
  test('a session typing at its desk animates the hands, the keys and the monitor', () => {
    const s = sv(1, 0, { tool: 'Bash' })
    const sigs = new Set<number>()
    for (let t = 0; t < 1000; t += 40) sigs.add(sig(frameOf(s, t)))
    expect(sigs.size).toBeGreaterThan(2)
  })
  test('a session waiting for permission waves its raised hand', () => {
    const s = sv(1, 0, { status: 'waiting_perm' })
    expect(sig(frameOf(s, 0))).not.toBe(sig(frameOf(s, 220)))
    expect(phaseOf(1)).toBeGreaterThanOrEqual(0)
  })
  test('a working session without a tool shows a thinking bubble whose dots count', () => {
    const s = sv(1, 0)
    const sigs = new Set<number>()
    for (let t = 0; t < 1200; t += 380) sigs.add(sig(frameOf(s, t)))
    expect(sigs.size).toBeGreaterThan(1)
  })
})

describe('look by model', () => {
  const torso = (model: string) => {
    const p = new Painter(CANVAS_W, CANVAS_H)
    const sc = new Scene()
    const m = new Map([[1, sv(1, 0, { model, status: 'idle' })]])
    sc.sync(m.values(), true)
    sc.actors.get(1)!.pos = { gx: 8, gy: 4.5 } // in the aisle, away from any desk and from the arcade cabinet
    const box = drawFrame(p, sc, m, 0).find((h) => h.kind === 'session')!.box
    const i = ((box.y + 13) * p.w + box.x + 6) * 4
    return [p.data[i], p.data[i + 1], p.data[i + 2]]
  }
  test('the top of an avatar takes the colour of its model family', () => {
    expect(torso('claude-opus-4-1')).toEqual([0x8a, 0x5c, 0xc4])
    expect(torso('claude-sonnet-4-5')).toEqual([0x3d, 0x7b, 0xe0])
    expect(torso('claude-haiku-4-5')).toEqual([0x3c, 0xb3, 0x71])
    expect(torso('')).toEqual([0x8d, 0x96, 0xa8])
  })
})

describe('walk, back view, badge', () => {
  const pix = (p: Painter, x: number, y: number) => [...p.data.slice((y * p.w + x) * 4, (y * p.w + x) * 4 + 3)]
  const INK_RGB = [0x1c, 0x1a, 0x24]
  const walkerAt = (t: number) => {
    const p = new Painter(CANVAS_W, CANVAS_H)
    const sc = new Scene()
    const m = new Map([[1, sv(1, 5)]])
    sc.sync(m.values())
    sc.step(400) // out of the lift
    const box = drawFrame(p, sc, m, t).find((h) => h.kind === 'session')!.box // the avatar only: the monitors of the room animate too
    let h = 0
    for (let y = box.y; y < box.y + box.h; y++) for (let x = box.x; x < box.x + box.w; x++) for (let k = 0; k < 3; k++) h = (Math.imul(h, 31) + (p.data[(y * p.w + x) * 4 + k] as number)) | 0
    return h
  }
  test('the four walk frames are three different pictures: stand, left step, stand, right step', () => {
    expect(new Set([0, 150, 300, 450].map(walkerAt)).size).toBe(3)
    expect(walkerAt(0)).toBe(walkerAt(300))
    expect(walkerAt(0)).toBe(walkerAt(600))
  })
  test('walking towards the back walls shows the back of the head, towards the viewer the face', () => {
    const eyes = (to: { gx: number; gy: number }) => {
      const p = new Painter(CANVAS_W, CANVAS_H)
      const sc = new Scene()
      const m = new Map([[1, sv(1, 5)]])
      sc.sync(m.values(), true)
      const a = sc.actors.get(1)!
      a.pos = { gx: 8, gy: 6 }
      a.path = [to]
      const box = drawFrame(p, sc, m, 0).find((h) => h.kind === 'session')!.box
      return pix(p, box.x + 4, box.y + 6)
    }
    expect(eyes({ gx: 8, gy: 7 })).toEqual(INK_RGB)
    expect(eyes({ gx: 8, gy: 5 })).not.toEqual(INK_RGB)
  })
  test('a subagent wears a badge in the colour of its session rug', () => {
    const p = new Painter(CANVAS_W, CANVAS_H)
    const sc = new Scene()
    const m = new Map([[1, sv(1, 0, { repo: 'infra', agents: [{ id: 'a', type: 'Explore', desc: '', startedAt: 0 }] })]])
    sc.sync(m.values(), true)
    const box = drawFrame(p, sc, m, 0).find((h) => h.kind === 'agent')!.box
    const c = rugColor('infra')
    expect(pix(p, box.x + 4, box.y + 9)).toEqual([parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)])
    expect(pix(p, box.x + 3, box.y + 9)).toEqual(INK_RGB)
  })
  test('a session at the whiteboard writes with a raised arm, at the shelf it shows its back', () => {
    const at = (tool: string, t: number) => {
      const p = new Painter(CANVAS_W, CANVAS_H)
      const sc = new Scene()
      const m = new Map([[1, sv(1, 5, { tool, repo: 'r' })]])
      sc.sync(m.values(), true)
      for (let i = 0; i < 120; i++) { sc.tick(m, 100_000 + i * 100); sc.step(100) }
      const hit = drawFrame(p, sc, m, t).find((h) => h.kind === 'session')!
      return { hit, sig: sig(p.data) }
    }
    expect(at('TodoWrite', 0).hit.box.w).toBe(16)
    expect(at('TodoWrite', 0).sig).not.toBe(at('TodoWrite', 160).sig)
    expect(at('Read', 0).hit.box.w).toBe(14)
  })
})

describe('light and shadow', () => {
  const room = (minutes: number) => {
    const p = new Painter(CANVAS_W, CANVAS_H)
    drawRoom(p, lightAt(minutes))
    return p.data
  }
  test('the default room is the daylight room', () => {
    const p = new Painter(CANVAS_W, CANVAS_H)
    drawRoom(p)
    expect(p.data).toEqual(room(12 * 60))
  })
  test('the windows follow the day, the clock follows the minute', () => {
    expect(sig(room(13 * 60))).not.toBe(sig(room(3 * 60)))
    expect(sig(room(13 * 60))).not.toBe(sig(room(19 * 60 + 30)))
    expect(sig(room(13 * 60))).toBe(sig(room(13 * 60)))
    expect(sig(room(13 * 60))).not.toBe(sig(room(13 * 60 + 5)))
  })
  test('a night frame is darker than a day frame, but only when it is given the light', () => {
    const s = sv(1, 0, { tool: 'Bash' })
    const sc = new Scene()
    const m = new Map([[1, s]])
    sc.sync(m.values(), true)
    const lum = (d: Uint8ClampedArray) => { let t = 0; for (let i = 0; i < d.length; i += 4) t += d[i] as number; return t }
    const day = new Painter(CANVAS_W, CANVAS_H), night = new Painter(CANVAS_W, CANVAS_H), plain = new Painter(CANVAS_W, CANVAS_H)
    drawRoom(day); drawFrame(day, sc, m, 0, new Map(), { light: lightAt(13 * 60) })
    drawRoom(night, lightAt(3 * 60)); drawFrame(night, sc, m, 0, new Map(), { light: lightAt(3 * 60) })
    drawRoom(plain); drawFrame(plain, sc, m, 0)
    expect(lum(night.data)).toBeLessThan(lum(day.data) * 0.7)
    expect(day.data).toEqual(plain.data)
  })
  test('an avatar casts a shadow on the floor that moves with it', () => {
    const at2 = (gx: number, gy: number) => {
      const p = new Painter(CANVAS_W, CANVAS_H)
      drawRoom(p)
      const sc = new Scene()
      const m = new Map([[1, sv(1, 5)]])
      sc.sync(m.values(), true)
      const a = sc.actors.get(1)!
      a.pos = { gx, gy }
      drawFrame(p, sc, m, 0)
      const empty = new Painter(CANVAS_W, CANVAS_H)
      drawRoom(empty)
      drawFrame(empty, new Scene(), new Map(), 0)
      const [x, y] = at(gx, gy)
      const i = ((Math.round(y) + 1) * p.w + Math.round(x)) * 4
      return [p.data[i] as number, empty.data[i] as number]
    }
    const [withActor, without] = at2(12.5, 6.8)
    expect(withActor).toBeLessThan(without)
    const [elsewhere, elsewhereEmpty] = at2(11.5, 6.5)
    expect(elsewhere).toBeLessThan(elsewhereEmpty)
  })
})

describe('living desks', () => {
  const frame = (views: SessionView[], now = 0, opts: Parameters<typeof drawFrame>[5] = {}) => {
    const p = new Painter(CANVAS_W, CANVAS_H)
    const sc = new Scene()
    const m = new Map(views.map((v) => [v.id, v]))
    sc.sync(m.values(), true)
    drawRoom(p)
    drawFrame(p, sc, m, now, new Map(), opts)
    return p
  }
  const has = (p: Painter, hex: string) => {
    const r = parseInt(hex.slice(1, 3), 16), g = parseInt(hex.slice(3, 5), 16), b = parseInt(hex.slice(5, 7), 16)
    for (let i = 0; i < p.data.length; i += 4) if (p.data[i] === r && p.data[i + 1] === g && p.data[i + 2] === b && p.data[i + 3] === 255) return true
    return false
  }
  test('the monitor of a desk takes the colour of the tool of its session', () => {
    for (const agent of AGENT_KINDS) {
      const { accent } = agentRow(agent)
      const painted = (f: Painter) => { let n = 0; for (let i = 0; i < f.data.length; i += 4) if ([1, 3, 5].every((c, k) => f.data[i + k] === parseInt(accent.slice(c, c + 2), 16))) n++; return n }
      expect(painted(frame([sv(1, 0, { repo: 'r', agent })]))).toBeGreaterThan(20) // the badge alone has at most 8
      expect(painted(frame([]))).toBe(0)
    }
  })
  test('the monitor shows what the session is doing', () => {
    const on = (over: Partial<SessionView>) => frame([sv(1, 0, { repo: 'r', ...over })])
    expect(has(on({ status: 'working', tool: 'Bash' }), '#7dff9a')).toBe(true)
    expect(has(on({ status: 'working', tool: 'Edit' }), '#7dd3fc')).toBe(true)
    expect(has(on({ status: 'working', tool: 'Edit' }), '#7dff9a')).toBe(false)
    expect(has(on({ status: 'working', tool: 'WebFetch' }), '#e9eef7')).toBe(true)
    expect(has(on({ status: 'idle' }), '#8da2ff')).toBe(true)
    expect(has(on({ status: 'idle' }), '#7dff9a')).toBe(false)
    expect(has(frame([]), '#8da2ff')).toBe(false)
    expect(has(on({ status: 'stale' }), '#8da2ff')).toBe(false)
  })
  const seatWith = (item: string) => Array.from({ length: SEATS }, (_, i) => i).find((i) => (deskItems(i) as string[]).includes(item))!
  test('a desk keeps its items, with or without a session at it, as long as its island is drawn', () => {
    const paper = seatWith('paper')
    const mate = Array.from({ length: SEATS }, (_, i) => i).find((i) => i !== paper && islandOf(i) === islandOf(paper))!
    expect(has(frame([sv(1, paper, { repo: 'r', floor: 1 })], 0, { floor: 1 }), '#9a9aae')).toBe(true)
    expect(has(frame([sv(1, mate, { repo: 'r', floor: 1 })], 0, { floor: 1 }), '#9a9aae')).toBe(true) // the empty desk of an island somebody sits in still has its paper
  })
  test('a floor with nobody draws no desk', () => {
    expect(has(frame([]), '#9a9aae')).toBe(false)
    expect(has(frame([]), '#8da2ff')).toBe(false)
  })
  test('only the islands somebody sits in are drawn', () => {
    const paperIsland = islandOf(seatWith('paper'))
    const other = [0, 1, 2].find((k) => k !== paperIsland)!
    expect(has(frame([sv(1, other * 4, { repo: 'r' })]), '#9a9aae')).toBe(Array.from({ length: 4 }, (_, j) => other * 4 + j).some((i) => (deskItems(i) as string[]).includes('paper')))
  })
  test('a lamp is lit at night and not by day', () => {
    const night = { ...lightAt(3 * 60), mul: [1, 1, 1] as [number, number, number] } // no tint: the colours can be read back
    const lamp = [sv(1, seatWith('lamp'), { repo: 'r' })]
    expect(has(frame(lamp, 0, { light: night }), '#fff3a0')).toBe(true)
    expect(has(frame(lamp, 0, { light: lightAt(13 * 60) }), '#fff3a0')).toBe(false)
    expect(has(frame(lamp, 0, { light: lightAt(13 * 60) }), '#f4c430')).toBe(true)
  })
  test('by night a typing avatar lights its face and its desk, by day nothing is added', () => {
    const typist = [sv(1, 5, { repo: 'r', status: 'working', tool: 'Bash' })]
    const noTint = (minutes: number) => ({ ...lightAt(minutes), mul: [1, 1, 1] as [number, number, number] })
    const lit = frame(typist, 0, { light: noTint(3 * 60) }).data
    const dark = frame(typist, 0, { light: { ...noTint(3 * 60), night: 0 } }).data
    expect(lit).not.toEqual(dark)
    expect(frame(typist, 0, { light: noTint(13 * 60) }).data).toEqual(dark)
  })
})

describe('effects in the frame', () => {
  test('a sparkle, a puff of smoke and confetti are drawn over the avatar they belong to', () => {
    const s = sv(1, 0, { repo: 'r', status: 'idle' })
    const draw = (effects?: Effects, now = 100) => {
      const p = new Painter(CANVAS_W, CANVAS_H)
      const sc = new Scene()
      const m = new Map([[1, s]])
      sc.sync(m.values(), true)
      drawFrame(p, sc, m, now, new Map(), { effects })
      let h = 0 // every byte: an effect is a handful of pixels
      for (const b of p.data) h = (Math.imul(h, 31) + b) | 0
      return h
    }
    const base = draw()
    const spark = new Effects()
    spark.observe(sv(1, 0, { status: 'working' }), s, 0)
    expect(draw(spark)).not.toBe(base)
    const smoke = new Effects()
    smoke.observe(sv(1, 0, { status: 'idle' }), sv(1, 0, { status: 'idle', lastToolFailedAt: 4 }), 0)
    expect(draw(smoke)).not.toBe(base)
    const confetti = new Effects()
    confetti.observe(sv(1, 0, { status: 'idle' }), sv(1, 0, { status: 'working' }), 0)
    confetti.observe(sv(1, 0, { status: 'working' }), s, 11 * 60_000) // the frame clock: a turn of 11 minutes
    const late = 11 * 60_000 + 100
    expect(draw(confetti, late)).not.toBe(draw(undefined, late))
    expect(draw(confetti, late)).not.toBe(draw(spark, late - 11 * 60_000 + 0)) // another kind of effect, another picture
    expect(draw(new Effects())).toBe(base)
  })
})

describe('selection outline', () => {
  test('the selected avatar gets a light outline, its subagents a dimmer one, the others none', () => {
    const view = { ...sv(1, 0, { repo: 'r' }), agents: [{ id: 'a', type: 'Explore', desc: 'x', tool: 'Read', startedAt: 0 }] } as SessionView
    const run = (selected: number | null) => {
      const p = new Painter(CANVAS_W, CANVAS_H)
      const sc = new Scene()
      const m = new Map([[1, view]])
      sc.sync(m.values(), true)
      drawFrame(p, sc, m, 0, new Map(), { selected })
      return p
    }
    const count = (p: Painter) => { let n = 0; for (let i = 0; i < p.data.length; i += 4) if (p.data[i] === 0xff && p.data[i + 1] === 0xf3 && p.data[i + 2] === 0xa0) n++; return n }
    expect(count(run(null))).toBe(0)
    expect(count(run(2))).toBe(0)
    expect(count(run(1))).toBeGreaterThan(15) // a seated avatar is half behind its desk
  })
})

describe('meeting rooms', () => {
  const ag = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `a${i}`, type: 'Explore', desc: '', startedAt: i }))
  const meeting = (id: number, seat: number, over: Partial<SessionView> = {}) => sv(id, seat, { tool: 'Agent', agents: ag(1), floor: 1, repo: 'mono', arrivedAt: id, ...over })
  // the pixel at the top of table t, wood when the room is drawn
  const frame = (floor: number, list: SessionView[], opts: Parameters<typeof drawFrame>[5] = {}) => {
    const p = new Painter(CANVAS_W, CANVAS_H)
    const sc = new Scene()
    sc.setView(floor)
    const m = new Map(list.map((s) => [s.id, s]))
    sc.sync(m.values(), true)
    for (let i = 0; i < 200; i++) { sc.tick(m, i * 100, i * 100); sc.step(100) }
    drawRoom(p)
    drawFrame(p, sc, m, 0, new Map(), { floor, ...opts })
    return p
  }
  const rgb = (p: Painter, x: number, y: number): number[] => [...p.data.slice((Math.round(y) * CANVAS_W + Math.round(x)) * 4, (Math.round(y) * CANVAS_W + Math.round(x)) * 4 + 3)]
  const wood = [0xd9, 0xc7, 0xa0]
  const tableTop = (p: Painter, t: number): number[] => {
    const tb = TABLES[t] as (typeof TABLES)[number]
    return rgb(p, ...at(tb.gx + 1, tb.gy + 0.5, 11))
  }
  test('the hall has its two rooms, a repo floor the first one only', () => {
    expect(tableTop(frame(0, []), 0)).toEqual(wood)
    expect(tableTop(frame(0, []), 1)).toEqual(wood)
    expect(tableTop(frame(1, [sv(1, 0, { floor: 1, repo: 'mono' })]), 0)).toEqual(wood)
    expect(tableTop(frame(1, [sv(1, 0, { floor: 1, repo: 'mono' })]), 1)).not.toEqual(wood)
  })
  test('a repo floor sets its second room up while two meetings run, and removes it once it is empty', () => {
    const two = [meeting(1, 0), meeting(2, 4)]
    expect(tableTop(frame(1, two), 1)).toEqual(wood)
    const one = [meeting(1, 0), sv(2, 4, { floor: 1, repo: 'mono' })]
    expect(tableTop(frame(1, one), 1)).not.toEqual(wood)
  })
  test('the glass walls and the door of a room are drawn: a rail on the north wall, a gap at the door', () => {
    const p = frame(0, [])
    const rail = [0xf1, 0xe7, 0xcf]
    expect(rgb(p, ...at(5.5, 13.5, 24))).toEqual(rail)
    expect(rgb(p, ...at(3.5, 13.5, 24))).not.toEqual(rail)
    expect(rgb(p, ...at(2.5, 14.5, 24))).toEqual(rail) // the west wall
  })
  test('the walls meet at the north corners: a post there, bare floor past it', () => {
    const p = frame(1, [sv(1, 0, { floor: 1, repo: 'mono' })]) // a repo floor: the ping-pong table of the hall stands near the east corner
    const bare = new Painter(CANVAS_W, CANVAS_H)
    drawRoom(bare)
    const frameColour = [0xf1, 0xe7, 0xcf]
    // the east corner post of room 0 is at (7.5, 13.5), the west one at (2.5, 13.5)
    expect(rgb(p, ...at(7.5, 13.5, 8))).toEqual(frameColour)
    expect(rgb(p, ...at(2.5, 13.5, 8))).toEqual(frameColour)
    // nothing east of the east corner, nothing north of it (mid glass height and top rail)
    for (const [gx, gy] of [[7.8, 13.5], [7.5, 13.2]] as const) {
      for (const h of [8, 24]) expect(rgb(p, ...at(gx, gy, h))).toEqual(rgb(bare, ...at(gx, gy, h)))
    }
    // west corner: no rail stub north of it
    expect(rgb(p, ...at(2.5, 13.2, 24))).not.toEqual(frameColour)
  })
  test('the door gap holds a glass leaf while the meeting is seated, and is empty otherwise', () => {
    const bare = new Painter(CANVAS_W, CANVAS_H)
    drawRoom(bare)
    const shut = frame(1, [meeting(1, 0)])
    const open = frame(1, [sv(1, 0, { floor: 1, repo: 'mono' })])
    expect(rgb(shut, ...at(3.5, 13.5, 8))).not.toEqual(rgb(open, ...at(3.5, 13.5, 8)))
    expect(rgb(open, ...at(3.5, 13.5, 8))).toEqual(rgb(bare, ...at(3.5, 13.5, 8)))
    expect(rgb(shut, ...at(3.5, 13.5, 8))).not.toEqual(rgb(bare, ...at(3.5, 13.5, 8)))
  })
  test('the glass rises to the door lintel', () => {
    const p = frame(0, [])
    const door = [0x7a, 0x4a, 0x2a]
    expect(rgb(p, ...at(3.04, 13.5, 23))).toEqual(door)
    expect(rgb(p, ...at(3.04, 13.5, 30))).not.toEqual(door)
  })
})

describe('lounge corner and hall furniture', () => {
  const frame = (floor: number): Painter => {
    const p = new Painter(CANVAS_W, CANVAS_H)
    drawRoom(p)
    drawFrame(p, new Scene(), new Map(), 0, new Map(), { floor })
    return p
  }
  const has = (p: Painter, hex: string) => {
    const r = parseInt(hex.slice(1, 3), 16), g = parseInt(hex.slice(3, 5), 16), b = parseInt(hex.slice(5, 7), 16)
    for (let i = 0; i < p.data.length; i += 4) if (p.data[i] === r && p.data[i + 1] === g && p.data[i + 2] === b && p.data[i + 3] === 255) return true
    return false
  }
  test('every floor has its sofa, even with nobody on it', () => {
    expect(has(frame(0), '#c4675f')).toBe(true)
    expect(has(frame(1), '#c4675f')).toBe(true)
  })
  test('the table football is a foosball table: a wooden body, rods with figures in two team colours, while the ping-pong table keeps its blue top', () => {
    const wood = '#7b4b26', red = '#e0382c', blue = '#2e6fe0'
    for (const c of [wood, red, blue]) {
      expect(has(frame(0), c)).toBe(true)
      expect(has(frame(1), c)).toBe(false)
    }
    expect(has(frame(0), '#2c5fa8')).toBe(true)
  })
  test('a football player holds a handle: no rod and no bar is drawn across the body', () => {
    const [w, e] = placeGroups('football', 0)[0] as [number, number]
    const plan = () => new Map<number, import('./idle').Outcome>([[1, { act: 'game', floor: 0, spot: w, with: 2, variant: 'football' }], [2, { act: 'game', floor: 0, spot: e, with: 1, variant: 'football' }]])
    const m = new Map([[1, sv(1, 0, { status: 'idle', model: 'claude-opus-4' })], [2, sv(2, 1, { status: 'idle', model: 'claude-opus-4' })]])
    const sc = new Scene({ plan })
    sc.sync(m.values(), true)
    sc.tick(m, 1000, 1000)
    sc.tick(m, 1100, 1100)
    const p = new Painter(CANVAS_W, CANVAS_H)
    drawRoom(p)
    const hits = drawFrame(p, sc, m, 300, new Map(), { floor: 0 }).filter((h) => h.kind === 'session')
    expect(hits.length).toBe(2)
    const grey = (i: number, r: number, g: number, b2: number) => p.data[i] === r && p.data[i + 1] === g && p.data[i + 2] === b2
    // the sprite itself has grey-blue in its palette here and there: what must not exist is a horizontal bar, a run of pixels along one row
    for (const h of hits) {
      let run = 0, longest = 0
      for (let y = h.box.y; y < h.box.y + h.box.h; y++) {
        run = 0
        for (let x = h.box.x - 6; x < h.box.x + h.box.w + 6; x++) {
          const i = (y * CANVAS_W + x) * 4
          if (grey(i, 0x8d, 0x96, 0xa8) || grey(i, 0xc9, 0xd6, 0xe8)) { longest = Math.max(longest, ++run); }
          else run = 0
        }
      }
      expect(longest).toBeLessThan(5)
    }
  })
  test('the arcade cabinet is in the hall only', () => {
    const at2 = (floor: number): Painter => {
      const p = new Painter(CANVAS_W, CANVAS_H)
      drawRoom(p)
      drawFrame(p, new Scene(), new Map(), 0, new Map(), { floor })
      return p
    }
    expect(has(at2(0), '#8a3fd0')).toBe(true)
    expect(has(at2(1), '#8a3fd0')).toBe(false)
  })
  describe('the games on the arcade screen', () => {
    const [[A]] = placeGroups('arcade', 0) as [[number]]
    const SLOT = 90_000
    const draw = (slot: number | null, now = 0): Painter => {
      const p = new Painter(CANVAS_W, CANVAS_H)
      drawRoom(p)
      const sc = new Scene({ plan: () => new Map(slot === null ? [] : [[1, { act: 'arcade', floor: 0, spot: A }]]) })
      const m = new Map([[1, sv(1, 0, { status: 'idle' })]])
      sc.sync(m.values(), true)
      const wall = (slot ?? 0) * SLOT + 1000
      sc.tick(m, wall, wall)
      sc.tick(m, wall + 100, wall + 100)
      drawFrame(p, sc, m, now, new Map(), { floor: 0 })
      return p
    }
    // the pixels of the screen, a box around its four corners
    const screen = (p: Painter): string => {
      const b = HALL.arcade
      const cs = [at(b.gx + 0.6, b.gy + 0.15, 14), at(b.gx + 0.6, b.gy + 0.85, 14), at(b.gx + 0.6, b.gy + 0.15, 25), at(b.gx + 0.6, b.gy + 0.85, 25)]
      const x0 = Math.floor(Math.min(...cs.map((c) => c[0]))), x1 = Math.ceil(Math.max(...cs.map((c) => c[0])))
      const y0 = Math.floor(Math.min(...cs.map((c) => c[1]))), y1 = Math.ceil(Math.max(...cs.map((c) => c[1])))
      const out: number[] = []
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const i = (y * CANVAS_W + x) * 4; out.push(p.data[i]!, p.data[i + 1]!, p.data[i + 2]!) }
      return out.join()
    }
    const slotOfGame = (g: number): number => { for (let s = 0; s < 200; s++) if (arcadeGame(1, s) === g) return s; throw new Error('no slot') }
    test('the three games draw three different screens, each of them animated', () => {
      const sigs = [0, 1, 2].map((g) => screen(draw(slotOfGame(g), 0)))
      expect(new Set(sigs).size).toBe(3)
      for (const g of [0, 1, 2]) {
        const frames = new Set([0, 150, 300, 450, 600, 750, 900, 1200].map((n) => screen(draw(slotOfGame(g), n))))
        expect(frames.size).toBeGreaterThan(3)
      }
    })
    test('the same session and slot give the same game, the same frame, every time', () => {
      expect(screen(draw(slotOfGame(1), 450))).toBe(screen(draw(slotOfGame(1), 450)))
    })
    test('an idle cabinet shows its attract loop: not a game, and it moves too', () => {
      const idle = screen(draw(null, 0))
      for (const g of [0, 1, 2]) expect(screen(draw(slotOfGame(g), 0))).not.toBe(idle)
      expect(new Set([0, 150, 300, 600, 750, 900].map((n) => screen(draw(null, n)))).size).toBeGreaterThan(1)
    })
  })
  test('the ping-pong table, the football table and the counter are the hall only', () => {
    for (const c of ['#2c5fa8', '#2f8a3e', '#e9e3d3']) expect(has(frame(0), c)).toBe(true)
    expect(has(frame(1), '#2c5fa8')).toBe(false)
  })
})

describe('fades', () => {
  const frame = (list: SessionView[], now: number, fades: Fades | undefined): Painter => {
    const p = new Painter(CANVAS_W, CANVAS_H)
    const sc = new Scene()
    const m = new Map(list.map((x) => [x.id, x]))
    sc.sync(m.values(), true)
    drawRoom(p)
    drawFrame(p, sc, m, now, new Map(), { fades })
    return p
  }
  const one = [sv(1, 0, { repo: 'r' })]
  const two = [sv(1, 0, { repo: 'r' }), sv(2, 4, { repo: 'r' })]
  test('on the first frame nothing animates: a floor drawn with fades is the floor drawn without', () => {
    expect(frame(two, 1000, new Fades()).data).toEqual(frame(two, 1000, undefined).data)
  })
  test('an island is no longer faded: it is there at once when its session comes, and gone at once when it goes', () => {
    const f = new Fades()
    frame(one, 1000, f)
    expect(frame(two, 1000 + FADE_MS / 2, f).data).toEqual(frame(two, 1000 + FADE_MS / 2, undefined).data)
    expect(frame(one, 1000 + FADE_MS, f).data).toEqual(frame(one, 1000 + FADE_MS, undefined).data)
  })
  test('the second meeting room fades in and out', () => {
    const meet = (n: number, at: number, fades: Fades | undefined): Painter => {
      const p = new Painter(CANVAS_W, CANVAS_H)
      const sc = new Scene()
      const list = [1, 2].slice(0, n).map((id) => sv(id, (id - 1) * 4, { floor: 1, repo: 'r', status: 'working', tool: 'Agent', agents: [{ id: 'a', type: 'Explore', desc: '', startedAt: 0 }] }))
      const m = new Map(list.map((x) => [x.id, x]))
      sc.sync(m.values(), true)
      sc.tick(m, 0, 0)
      drawRoom(p)
      drawFrame(p, sc, m, at, new Map(), { fades, floor: 1 })
      return p
    }
    const f = new Fades()
    meet(1, 1000, f)
    expect(meet(2, 1000 + FADE_MS / 2, f).data).not.toEqual(meet(2, 1000 + FADE_MS / 2, undefined).data) // half way in
    expect(meet(2, 1000 + FADE_MS * 2, f).data).toEqual(meet(2, 1000 + FADE_MS * 2, undefined).data)
    expect(meet(1, 1000 + FADE_MS * 2 + FADE_MS / 2, f).data).not.toEqual(meet(1, 1000 + FADE_MS * 2 + FADE_MS / 2, undefined).data) // half way out
    expect(meet(1, 1000 + FADE_MS * 5, f).data).toEqual(meet(1, 1000 + FADE_MS * 5, undefined).data)
  })
  test('a reset floor (a reconnect) draws what it has at once', () => {
    const f = new Fades()
    frame(one, 1000, f)
    f.reset()
    expect(frame(two, 1100, f).data).toEqual(frame(two, 1100, undefined).data)
  })
})

describe('asleep floors', () => {
  const frame = (asleep: boolean, light?: ReturnType<typeof lightAt>): Painter => {
    const p = new Painter(CANVAS_W, CANVAS_H)
    const sc = new Scene()
    const m = new Map([[1, sv(1, 0, { repo: 'r', status: 'idle' })]])
    sc.sync(m.values(), true)
    drawRoom(p)
    drawFrame(p, sc, m, 0, new Map(), { asleep, light })
    return p
  }
  const lum = (p: Painter) => { let t = 0; for (let i = 0; i < p.data.length; i += 4) t += (p.data[i] as number) + (p.data[i + 1] as number) + (p.data[i + 2] as number); return t }
  const has = (p: Painter, hex: string) => {
    const r = parseInt(hex.slice(1, 3), 16), g = parseInt(hex.slice(3, 5), 16), b = parseInt(hex.slice(5, 7), 16)
    for (let i = 0; i < p.data.length; i += 4) if (p.data[i] === r && p.data[i + 1] === g && p.data[i + 2] === b && p.data[i + 3] === 255) return true
    return false
  }
  test('a sleeping floor is drawn darker', () => {
    expect(lum(frame(true))).toBeLessThan(lum(frame(false)) * 0.8)
  })
  test('its lamps are off at night: the lit lamp colour is gone (the desk of seat 0 has a lamp)', () => {
    const night = { ...lightAt(3 * 60), mul: [1, 1, 1] as [number, number, number] }
    expect(deskItems(0)).toContain('lamp')
    expect(has(frame(false, night), '#fff3a0')).toBe(true)
    expect(has(frame(true, night), '#fff3a0')).toBe(false)
  })
})

describe('floor filter', () => {
  test('a frame shows only the avatars of the floor it is asked for', () => {
    const p = new Painter(CANVAS_W, CANVAS_H)
    const sc = new Scene()
    const sessions = new Map([[1, sv(1, 0, { floor: 0 })], [2, sv(2, 0, { floor: 1 })]])
    sc.sync(sessions.values(), true)
    expect(drawFrame(p, sc, sessions, 0, new Map(), { floor: 1 }).map((h) => h.id)).toEqual([2])
    expect(drawFrame(p, sc, sessions, 0, new Map(), { floor: 0 }).map((h) => h.id)).toEqual([1])
  })
})

describe('floor filter, flights and helpers', () => {
  const count = (floor: number, setup: (sc: Scene) => void): number => {
    const p = new Painter(CANVAS_W, CANVAS_H)
    const sc = new Scene()
    setup(sc)
    drawFrame(p, sc, new Map(), 500, new Map(), { floor })
    return opaque(p)
  }
  test('a flight between floor-1 sessions is not drawn on floor 0, one between floor-0 sessions is', () => {
    const none = count(0, () => {})
    expect(count(0, (sc) => sc.addFlight({ gx: 3, gy: 6 }, { gx: 7, gy: 6 }, 0, 1, 1))).toBe(none)
    expect(count(0, (sc) => sc.addFlight({ gx: 3, gy: 6 }, { gx: 7, gy: 6 }, 0, 0, 0))).not.toBe(none)
    expect(count(1, (sc) => sc.addFlight({ gx: 3, gy: 6 }, { gx: 7, gy: 6 }, 0, 1, 1))).not.toBe(count(1, () => {}))
  })
  test('a flight between two floors is drawn on neither', () => {
    const none = count(0, () => {})
    expect(count(0, (sc) => sc.addFlight({ gx: 3, gy: 6 }, { gx: 7, gy: 6 }, 0, 0, 1))).toBe(none)
  })
  test('the subagents of a floor-1 session are not drawn on floor 0', () => {
    const p = new Painter(CANVAS_W, CANVAS_H)
    const sc = new Scene()
    const ag = [{ id: 'a', type: 'Explore', desc: '', startedAt: 0 }]
    const sessions = new Map([[1, sv(1, 0, { floor: 1, agents: ag })]])
    sc.sync(sessions.values(), true)
    sc.tick(sessions, 0, 0)
    expect(sc.helpers.size).toBe(1)
    expect(drawFrame(p, sc, sessions, 0, new Map(), { floor: 0 })).toEqual([])
    expect(drawFrame(p, sc, sessions, 0, new Map(), { floor: 1 }).some((h) => h.kind === 'agent')).toBe(true)
  })
})

describe('agent marks in a frame', () => {
  const drawn = (agent: SessionView['agent']) => {
    const p = new Painter(CANVAS_W, CANVAS_H)
    const sc = new Scene()
    const m = new Map([[1, sv(1, 0, { agent })]])
    sc.sync(m.values(), true)
    const hits = drawFrame(p, sc, m, 0)
    return { data: p.data, hits }
  }
  test('a Codex session differs from a Claude Code one by its mark and its monitor only', () => {
    const a = drawn('claude-code').data
    const b = drawn('codex').data
    const { box } = drawn('codex').hits[0]!
    const [mx, my] = at(DESKS[0]!.gx + 1.7, DESKS[0]!.gy + 0.2, 18)
    let mark = 0, monitor = 0, other = 0
    for (let i = 0; i < a.length; i += 4) {
      if (a[i] === b[i] && a[i + 1] === b[i + 1] && a[i + 2] === b[i + 2]) continue
      const x = (i / 4) % CANVAS_W, y = Math.floor(i / 4 / CANVAS_W)
      if (x >= box.x - 7 && x < box.x - 1 && y >= box.y + 2 && y < box.y + 7) mark++
      else if (Math.abs(x - mx) <= 8 && Math.abs(y - my) <= 10) monitor++
      else other++
    }
    expect(mark).toBeGreaterThan(5)
    expect(monitor).toBeGreaterThan(20)
    expect(other).toBe(0)
  })
  test('the session hit carries the agent, a subagent hit does not', () => {
    const p = new Painter(CANVAS_W, CANVAS_H)
    const sc = new Scene()
    const m = new Map([[1, sv(1, 0, { agent: 'antigravity', agents: [{ id: 'a', type: 'subagent', desc: '', startedAt: 0 }] })]])
    sc.sync(m.values(), true)
    const hits = drawFrame(p, sc, m, 0)
    expect(hits.find((h) => h.kind === 'session')!.agent).toBe('antigravity')
    expect(hits.find((h) => h.kind === 'agent')!.agent).toBeUndefined()
  })
})

describe('the poses of the idle life', () => {
  const paintBack = (pose: Pose, t: number) => {
    const p = new Painter(40, 40)
    overlay(p, pose, t, 10, 5, lookOf('sid-1'), false, true)
    return p.data
  }
  test('on the sofa: a magazine whose page turns, a phone whose thumb moves, a book', () => {
    expect(blank(paint('magazine', 0))).toBe(false)
    expect(sig(paint('magazine', 0))).not.toBe(sig(paint('magazine', 600)))
    expect(blank(paint('phone', 0))).toBe(false)
    expect(sig(paint('phone', 0))).not.toBe(sig(paint('phone', 500)))
    expect(blank(paint('book', 0))).toBe(false)
    expect(sig(paint('book', 0))).toBe(sig(paint('read', 0))) // the same book as at the shelf
    expect(sig(paint('book', 0))).not.toBe(sig(paint('book', 600)))
  })
  test('watering: a can held out, and drops that fall', () => {
    expect(blank(paint('water', 0))).toBe(false)
    expect(sig(paint('water', 0))).not.toBe(sig(paint('water', 220)))
    expect(blank(paintBack('water', 0))).toBe(false) // the plants face the wall: the can shows from behind
  })
  test('talking: the mouth opens and closes, a hand goes up and down', () => {
    expect(blank(paint('talk', 0))).toBe(false)
    expect(sig(paint('talk', 0))).not.toBe(sig(paint('talk', 170)))
    expect(blank(paintBack('talk', 0))).toBe(true)
  })
  test('ping-pong: a racket at rest, swung to the other side', () => {
    expect(blank(paint('ready', 0))).toBe(false)
    expect(sig(paint('ready', 0))).toBe(sig(paint('ready', 450))) // waiting, it does not swing
    expect(sig(paint('pingpong', 0))).not.toBe(sig(paint('pingpong', 450)))
    expect(blank(paintBack('pingpong', 0))).toBe(false)
  })
  test('table football: the hands slide on the handles, nothing crosses or sticks out past the body; the ping-pong racket is a small paddle', () => {
    // the avatar is 14 pixels wide, drawn at x 10 in these paintings
    const xs = (d: Uint8ClampedArray): number[] => { const out: number[] = []; for (let i = 3; i < d.length; i += 4) if (d[i]! > 0) out.push((i - 3) / 4 % 40); return out }
    for (const pose of ['football', 'pingpong', 'ready'] as const) for (const t of [0, 200, 450]) for (const d of [paint(pose, t), paint(pose, t, true), paintBack(pose, t)]) {
      const x = xs(d)
      expect(Math.min(...x)).toBeGreaterThanOrEqual(10)
      expect(Math.max(...x)).toBeLessThanOrEqual(23)
    }
    expect(xs(paint('pingpong', 0)).length).toBeLessThan(40) // a paddle, not a bar
  })
  test('table football: a bar across the body, the hands slide', () => {
    expect(blank(paint('football', 0))).toBe(false)
    expect(sig(paint('football', 0))).not.toBe(sig(paint('football', 200)))
    expect(blank(paintBack('football', 0))).toBe(false)
  })
  test('the arcade: hands on the controls that move, seen from behind, and not the pose of any other place', () => {
    expect(blank(paintBack('arcade', 0))).toBe(false)
    expect(blank(paint('arcade', 0))).toBe(false)
    expect(sig(paintBack('arcade', 0))).not.toBe(sig(paintBack('arcade', 140)))
    expect(sig(paintBack('arcade', 0))).not.toBe(sig(paintBack('ready', 0)))
    expect(sig(paint('arcade', 0))).not.toBe(sig(paint('idle', 0)))
  })
  test('a nap at the desk: the arms folded, seen from behind', () => {
    expect(blank(paintBack('nap', 0))).toBe(false)
    expect(blank(paint('nap', 0))).toBe(false)
  })
  test('a run leaves streaks behind, from the back too', () => {
    expect(blank(paint('run', 0))).toBe(false)
    expect(blank(paintBack('run', 0))).toBe(false)
    expect(sig(paint('run', 0))).not.toBe(sig(paint('run', 0, true)))
  })
  test('the other poses show nothing from behind, and the window is the sprite\'s own raised hand', () => {
    for (const pose of ['magazine', 'phone', 'book', 'sip', 'think'] as const) expect(blank(paintBack(pose, 0))).toBe(true)
    expect(blank(paint('window', 0))).toBe(true)
  })
  test('a nap sinks the head by NAP_DROP pixels', () => {
    expect(NAP_DROP).toBeGreaterThan(0)
  })
})

describe('lying on the sofa', () => {
  const lie = (flip: boolean) => {
    const p = new Painter(60, 30)
    const box = lieDown(p, lookOf('sid-1'), 30, 20, flip)
    return { p, box }
  }
  test('the figure is 25 by 7 and stands on the line it is given', () => {
    const { box } = lie(false)
    expect(box.w).toBe(25)
    expect(box.h).toBe(7)
    expect(box.y + box.h - 1).toBe(20)
  })
  test('it paints, and the mirror image is another picture', () => {
    expect(opaque(lie(false).p)).toBeGreaterThan(100)
    expect(sig(lie(false).p.data)).not.toBe(sig(lie(true).p.data))
    expect(opaque(lie(true).p)).toBe(opaque(lie(false).p))
  })
  test('a selection halo outlines it', () => {
    const p = new Painter(60, 30)
    lieDown(p, lookOf('sid-1'), 30, 20, false, '#fff3a0')
    expect(opaque(p)).toBeGreaterThan(opaque(lie(false).p))
  })
})

describe('an empty desk', () => {
  const draw = (away: ReadonlySet<number>, status: 'idle' | 'working' = 'idle') => {
    const p = new Painter(CANVAS_W, CANVAS_H)
    const sc = new Scene()
    const m = new Map([[1, sv(1, 0, { status })]])
    sc.sync(m.values(), true)
    // the avatar is out of the picture: its desk is all there is
    sc.actors.get(1)!.floor = 5
    drawFrame(p, sc, m, 0, new Map(), { away })
    return p.data
  }
  test('the chair is pushed back and the screen is in standby', () => {
    expect(sig(draw(new Set([1])))).not.toBe(sig(draw(new Set())))
  })
  test('whoever stands near an empty chair (the shelf, a window, a walker) is drawn in front of it, never hidden behind it', () => {
    for (let seat = 0; seat < SEATS; seat++) {
      const c = awayChair(seat)
      for (const [k, s] of SPOTS.entries()) if (!(s.hall && seat >= HALL_SEATS) && Math.hypot(s.at.gx - c.gx, s.at.gy - c.gy) < 1) expect(s.at.gx + s.at.gy, `seat ${seat} chair vs spot ${k} (${s.kind})`).toBeGreaterThanOrEqual(awayChairDepth(seat))
    }
  })
  test('a held avatar leaves its desk like an away one: the chair pushed back, the screen in standby', () => {
    const p = new Painter(CANVAS_W, CANVAS_H)
    const sc = new Scene()
    const m = new Map([[1, sv(1, 0)]])
    sc.sync(m.values(), true)
    sc.hold([1], 5000, 0)
    drawFrame(p, sc, m, 0, new Map())
    expect(sig(p.data)).toBe(sig(draw(new Set([1]))))
  })
  test('the screen of an away desk is the saver, whatever the session does', () => {
    expect(sig(draw(new Set([1]), 'working'))).toBe(sig(draw(new Set([1]), 'idle')))
  })
})

describe('talk bubbles', () => {
  const seats = placeGroups('sofa', 0).map((g) => g[0]!)
  const [c0, c1] = placeGroups('chat', 0)[0] as [number, number]
  const frame = (plan: Plan, list: SessionView[], now: number) => {
    const p = new Painter(CANVAS_W, CANVAS_H)
    const sc = new Scene({ plan: () => plan })
    const m = new Map(list.map((x) => [x.id, x]))
    sc.sync(m.values(), true)
    for (let i = 0; i < 3; i++) { sc.tick(m, 1000 + i * 100, 1000 + i * 100); sc.step(100) }
    drawFrame(p, sc, m, now)
    return p.data
  }
  const turn = (n: number) => n * TURN_MS + 5
  const sofaPlan: Plan = new Map([
    [1, { act: 'sofa', floor: 0, spot: seats[0]!, variant: 'magazine' }],
    [2, { act: 'sofa', floor: 0, spot: seats[1]!, variant: 'phone' }],
  ])
  const list = [sv(1, 0, { status: 'idle' }), sv(2, 1, { status: 'idle' })]
  test('two sitters take the word in turn: a turn later the picture is another one', () => {
    const sigs = new Set<number>()
    for (let n = 0; n < 12; n++) sigs.add(sig(frame(sofaPlan, list, turn(n))))
    expect(sigs.size).toBeGreaterThan(2)
  })
  test('the same wall clock gives the same bubbles', () => {
    expect(sig(frame(sofaPlan, list, turn(7)))).toBe(sig(frame(sofaPlan, list, turn(7))))
  })
  test('a chat pair talks the same way', () => {
    const plan: Plan = new Map([[1, { act: 'chat', floor: 0, spot: c0, with: 2 }], [2, { act: 'chat', floor: 0, spot: c1, with: 1 }]])
    const sigs = new Set<number>()
    for (let n = 0; n < 12; n++) sigs.add(sig(frame(plan, list, turn(n))))
    expect(sigs.size).toBeGreaterThan(2)
  })
})

describe('the idle life in a frame', () => {
  const seats = placeGroups('sofa', 0).map((g) => g[0]!)
  const frame = (plan: Plan, list: SessionView[], now: number, floor = 0) => {
    const p = new Painter(CANVAS_W, CANVAS_H)
    const sc = new Scene({ plan: () => plan })
    const m = new Map(list.map((s) => [s.id, s]))
    sc.sync(m.values(), true)
    for (let i = 0; i < 3; i++) { sc.tick(m, 1000 + i * 100, 1000 + i * 100); sc.step(100) }
    drawFrame(p, sc, m, now, new Map(), { floor })
    return { data: p.data, sc }
  }
  const idle = (id: number, seat: number, over: Partial<SessionView> = {}) => sv(id, seat, { status: 'idle', ...over })
  test('a sitter is drawn on the sofa: its pose shows, and the sofa does not hide it', () => {
    const a = frame(new Map([[1, { act: 'sofa', floor: 0, spot: seats[0]!, variant: 'magazine' }]]), [idle(1, 0)], 0).data
    const b = frame(new Map([[1, { act: 'sofa', floor: 0, spot: seats[0]!, variant: 'phone' }]]), [idle(1, 0)], 0).data
    expect(sig(a)).not.toBe(sig(b))
  })
  test('the ball of a game goes back and forth, and there is none while the partner is away', () => {
    const [p0, p1] = placeGroups('pingpong', 0)[0] as [number, number]
    const plan: Plan = new Map([
      [1, { act: 'game', floor: 0, spot: p0, with: 2, variant: 'pingpong' }],
      [2, { act: 'game', floor: 0, spot: p1, with: 1, variant: 'pingpong' }],
    ])
    const list = [idle(1, 0), idle(2, 1)]
    expect(sig(frame(plan, list, 0).data)).not.toBe(sig(frame(plan, list, 450).data))
    const alone = frame(plan, [idle(1, 0)], 0) // the partner has no session: the first one waits, racket ready
    expect(alone.sc.partnerOf(alone.sc.actors.get(1)!)).toBeNull()
  })
  test('a sleeper on the sofa lies down and a nap shows its zzz', () => {
    const sofaId = [1, 2, 3, 4, 5, 6, 7, 8].find((i) => napOf(i, 0, () => true) !== null)!
    const a = frame(new Map(), [sv(sofaId, 0, { status: 'stale' })], 0).data
    const b = frame(new Map(), [sv(sofaId, 0, { status: 'stale' })], 300).data
    expect(sig(a)).not.toBe(sig(b)) // the z's rise
  })
  test('an avatar running back shows a bubble of dots', () => {
    const run = new Map([[1, { act: 'sofa', floor: 0, spot: seats[0]!, variant: 'magazine' }]]) as Plan
    const p = new Painter(CANVAS_W, CANVAS_H)
    const sc = new Scene({ plan: () => run })
    const m = new Map([[1, idle(1, 0)]])
    sc.sync(m.values(), true)
    for (let i = 0; i < 3; i++) { sc.tick(m, 1000 + i * 100, 1000 + i * 100); sc.step(100) }
    m.set(1, idle(1, 0, { status: 'working', tool: 'Bash' }))
    sc.tick(m, 1400, 1400)
    sc.step(100)
    expect(sc.actors.get(1)!.run).toBe(true)
    drawFrame(p, sc, m, 0)
    const still = new Painter(CANVAS_W, CANVAS_H)
    sc.actors.get(1)!.run = false
    drawFrame(still, sc, m, 0)
    expect(sig(p.data)).not.toBe(sig(still.data))
  })
})

describe('kept tables', () => {
  const frame = (list: SessionView[], keep: (sc: Scene) => void = () => undefined): Painter => {
    const p = new Painter(CANVAS_W, CANVAS_H)
    const sc = new Scene()
    const m = new Map(list.map((x) => [x.id, x]))
    sc.sync(m.values(), true)
    keep(sc)
    drawRoom(p)
    drawFrame(p, sc, m, 0, new Map())
    return p
  }
  const same = (a: Painter, b: Painter): boolean => a.data.every((v, i) => v === b.data[i])
  const one = [sv(1, 0, { repo: 'r' })]
  const none: SessionView[] = []
  test('without a scene the state follows the data: set with a seated session, absent without', () => {
    const sc = new Scene()
    expect(sc.tableState(1, 0, 0, true)).toBe('set')
    expect(sc.tableState(1, 0, 0, false)).toBe('absent')
  })
  test('a kept table wins over the data, until it is dropped', () => {
    const sc = new Scene()
    sc.keepTable(1, 0, 0, 'set')
    expect(sc.tableState(1, 0, 0, false)).toBe('set')
    expect(sc.tableState(1, 0, 1, false)).toBe('absent')
    sc.keepTable(1, 0, 0, null)
    expect(sc.tableState(1, 0, 0, false)).toBe('absent')
  })
  test('a table kept set on an empty island is drawn, with the rug of its island', () => {
    const kept = frame(none, (sc) => sc.keepTable(0, 0, 0, 'set'))
    expect(same(kept, frame(none))).toBe(false)
    expect(same(kept, frame(one))).toBe(false) // one table, not the two of a used island
  })
  const gone = (state: 'absent' | 'in' | 'out') => frame(one, (sc) => { sc.keepTable(0, 0, 0, state); sc.keepTable(0, 0, 1, state) })
  test('a table that is absent or carried in is not drawn, even on a used island: both look the same, and not like the island set', () => {
    expect(same(gone('absent'), gone('in'))).toBe(true)
    expect(same(gone('absent'), frame(one))).toBe(false)
  })
  test('a table carried away is not drawn either, but its rug stays until the last one is gone (the rug counts it as present, the arrival does not)', () => {
    expect(same(gone('out'), frame(one))).toBe(false)
    expect(same(gone('out'), gone('absent'))).toBe(false) // the rug is still there
  })
  test('the rug goes with the last table: one table set keeps it, none removes it', () => {
    const keep = (a: 'set' | 'absent', b: 'set' | 'absent') => (sc: Scene) => { sc.keepTable(0, 0, 0, a); sc.keepTable(0, 0, 1, b) }
    const base = frame(none)
    const changed = (p: Painter): Set<number> => {
      const out = new Set<number>()
      for (let i = 0; i < p.data.length; i += 4) if (p.data[i] !== base.data[i] || p.data[i + 1] !== base.data[i + 1] || p.data[i + 2] !== base.data[i + 2] || p.data[i + 3] !== base.data[i + 3]) out.add(i)
      return out
    }
    // a desk is drawn only for its own table, the rug for either: what changes with the first table alone and with the second alone, both, is the rug
    const first = changed(frame(none, keep('set', 'absent')))
    const second = changed(frame(none, keep('absent', 'set')))
    const rug = [...first].filter((i) => second.has(i))
    expect(rug.length).toBeGreaterThan(200)
    expect(changed(frame(none, keep('absent', 'absent'))).size).toBe(0) // none set: no rug, nothing of the island
  })
})

test('the bubble of a tool is the same for every agent', () => {
  for (const [a, b] of [['Edit', 'edit'], ['Write', 'patch'], ['Bash', 'shell'], ['Read', 'read'], ['Grep', 'glob'], ['WebFetch', 'websearch']] as const) expect(glyphOf(b)).toBe(glyphOf(a))
  expect(glyphOf('question')).toBe('dots')
})
