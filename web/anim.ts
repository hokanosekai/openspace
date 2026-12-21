// Which pose an avatar is in and which frame of it, from state and the page clock. Pure: `t` is `now + phaseOf(id)`.
import { fnv1a } from '../shared/hash'
import type { Status } from '../shared/wire'
import type { Place } from './spots'

export type Pose =
  | 'still' | 'walk' | 'wave' | 'type' | 'think' | 'read' | 'web' | 'sip' | 'idle'
  | 'run' | 'stretch' | 'window' | 'magazine' | 'phone' | 'book' | 'water' | 'talk' | 'ready' | 'pingpong' | 'football' | 'arcade' | 'nap' | 'lie'
// The idle life adds: run (the walk back to a working desk), nap ('desk' head on the arms, 'sofa' lying), variant (what is done on the sofa),
// partner (the other one of a chat or a game is there too: the pair talks, the game is on), stretching (the plan gave a stretch at the desk).
export type PoseIn = {
  status: Status
  tool?: string
  place: Place
  walking: boolean
  run?: boolean
  nap?: 'desk' | 'sofa' | null
  variant?: 'magazine' | 'phone' | 'book' | 'pingpong' | 'football'
  partner?: boolean
  stretching?: boolean
}

// A tool that waits on the user's answer: the hand goes up as for a permission ask.
export const asking = (tool: string | undefined): boolean => tool === 'AskUserQuestion' || tool === 'ExitPlanMode'

export function poseOf(i: PoseIn): Pose {
  if (i.walking) return i.run ? 'run' : 'walk' // walking first: a session that went stale while away walks home before it naps
  if (i.nap) return i.nap === 'sofa' ? 'lie' : 'nap'
  if (i.status === 'stale') return 'still'
  if (i.status === 'waiting_perm' || (i.status === 'working' && asking(i.tool))) return 'wave'
  if (i.place === 'meeting') return 'think' // at the table: no monitor, no keys
  if (i.place === 'coffee' || i.place === 'bar') return 'sip'
  if (i.place === 'look') return 'window'
  if (i.place === 'plant') return 'water'
  if (i.place === 'sofa') return i.partner ? 'talk' : i.variant === 'magazine' || i.variant === 'phone' || i.variant === 'book' ? i.variant : 'idle'
  if (i.place === 'chat') return i.partner ? 'talk' : 'idle' // alone, a chatter stands and looks around
  if (i.place === 'pingpong' || i.place === 'football') return i.partner ? i.place : 'ready'
  if (i.place === 'arcade') return 'arcade'
  if (i.place === 'read') return 'read'
  if (i.place === 'web') return 'web'
  if (i.place === 'plan') return 'type' // writing on the board: the same hand motion, without monitor or keys
  if (i.status === 'working') return i.tool ? 'type' : 'think'
  return i.stretching ? 'stretch' : 'idle'
}

export const phaseOfKey = (key: string): number => fnv1a(`phase:${key}`) % 12_000
export const phaseOf = (id: number): number => phaseOfKey(String(id))

export const typingHand = (t: number): 0 | 1 => (Math.floor(t / 160) % 2) as 0 | 1
export const keyLit = (t: number): number => Math.floor(t / 110) % 6
export const scroll = (t: number): number => Math.floor(t / 140) % 6
export const pageFrame = (t: number): number => Math.floor(t / 600) % 4
export const lean = (t: number): 0 | 1 => (Math.floor(t / 1100) % 2) as 0 | 1
export const blinking = (t: number): boolean => t % 3400 < 140
export const steam = (t: number): number => Math.floor(t / 260) % 3
export const sipping = (t: number): boolean => t % 6000 < 800
export const waveHand = (t: number): 0 | 1 => (Math.floor(t / 220) % 2) as 0 | 1
export type Gait = 'stand' | 'stepL' | 'stepR'
export const GAITS: readonly Gait[] = ['stand', 'stepL', 'stand', 'stepR']
export const walkFrame = (t: number): number => Math.floor(t / 150) % 4 // 4 frames, ~150 ms each
export const gaitOf = (t: number): Gait => GAITS[walkFrame(t)] as Gait
export const dots = (t: number): number => (Math.floor(t / 380) % 3) + 1

export type IdleAct = 'none' | 'left' | 'right'
export function idleAct(t: number): IdleAct {
  const c = t % 12_000
  if (c >= 10_000 && c < 10_450) return 'left'
  if (c >= 10_450 && c < 10_900) return 'right'
  return 'none'
}

// The arms of a stretch go up for a moment every 4 s: the plan keeps the pose for the whole slot, the stretch itself is short.
export const stretching = (t: number): boolean => t % 4000 < 1200
// The run is the walk, faster: four frames of 90 ms.
export const runFrame = (t: number): number => Math.floor(t / 90) % 4
export const runGait = (t: number): Gait => GAITS[runFrame(t)] as Gait
// A page of the magazine turns now and then; a thumb moves on the phone; a mouth opens and closes while someone talks.
export const thumb = (t: number): 0 | 1 => (Math.floor(t / 500) % 2) as 0 | 1
export const mouth = (t: number): boolean => Math.floor(t / 170) % 2 === 0
// A racket swings, the ball goes back and forth: 0 to 1 and back, a period of 900 ms (pingpong) and 1200 ms (football).
export const swing = (t: number): 0 | 1 => (Math.floor(t / 450) % 2) as 0 | 1
export const rod = (t: number): 0 | 1 => (Math.floor(t / 200) % 2) as 0 | 1
export const ballAt = (t: number, period: number): number => {
  const c = (t % period) / period // 0..1
  return c < 0.5 ? c * 2 : 2 - c * 2 // 0 to 1 and back
}
// The hands on the cabinet: the left one pushes the stick (a step every 140 ms), the right one the buttons.
export const arcadeFrame = (t: number): number => Math.floor(t / 140) % 4
// The game on the cabinet's screen for one play: one of three, from the session and the slot, so a reload shows the same one.
export const ARCADE_GAMES = 3
export const arcadeGame = (id: number, slot: number): 0 | 1 | 2 => (fnv1a(`arcade:${id}:${slot}`) % ARCADE_GAMES) as 0 | 1 | 2
export const arcadeTick = (t: number): number => Math.floor(t / 150)
export const drops = (t: number): number => Math.floor(t / 220) % 4

// Who talks, when. Sitters of a sofa, or the two of a chat, take the word in turn: a turn is 2.4 s of the wall clock, the speaker and the symbol come from the ids, so a reload shows the same bubbles.
// Most turns are dots; one in five is a symbol: a bulb, a heart or an exclamation mark.
export const TURN_MS = 2400
export type Talk = { id: number; glyph: 'dots' | 'bulb' | 'heart' | 'bang' }
export function talkOf(ids: readonly number[], now: number): Talk | null {
  if (ids.length < 2) return null
  const sorted = [...ids].sort((a, b) => a - b)
  const turn = Math.floor(now / TURN_MS)
  const h = fnv1a(`talk:${sorted.join(',')}:${turn}`)
  const id = sorted[h % sorted.length] as number
  const sym = (h >>> 8) % 5 === 0
  return { id, glyph: sym ? (['bulb', 'heart', 'bang'] as const)[(h >>> 12) % 3] as 'bulb' | 'heart' | 'bang' : 'dots' }
}
