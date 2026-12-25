// What falls from the sky, and the lightning. Pure except drawFalling.
import { fnv1a } from '../shared/hash'
import type { Falling } from '../shared/sky'

// How many drops or flakes are in the air.
export const fallCount = ({ kind, heavy }: Falling): number => (kind === 'rain' ? (heavy ? 55 : 30) : kind === 'storm' ? 70 : kind === 'snow' ? (heavy ? 110 : 55) : 0)

// The i-th drop at time t (ms), in room pixels of a w by h box: it falls on a slant and comes back at the top.
export function dropAt(i: number, t: number, w: number, h: number, slow = false): { x: number; y: number } {
  const hh = fnv1a(`rain:${i}`)
  const speed = (slow ? 25 : 70) + (hh % 40) // px per second
  const total = ((hh >>> 8) % h) + (t / 1000) * speed
  return { x: (((hh >>> 16) % w) + 0.35 * total) % w, y: total % h }
}

// The i-th flake: slower than a drop, it sways as it comes down.
export function flakeAt(i: number, t: number, w: number, h: number, slow = false): { x: number; y: number } {
  const hh = fnv1a(`snow:${i}`)
  const speed = (slow ? 5 : 12) + (hh % 12)
  const sway = Math.sin(t / 900 + (hh % 63) / 10) * 3
  return { x: (((((hh >>> 16) % w) + sway + (t / 1000) * 3) % w) + w) % w, y: (((hh >>> 8) % h) + (t / 1000) * speed) % h }
}

export const LIGHTNING_MIN = 20_000
export const LIGHTNING_SPAN = 20_000
export const FLASH_MS = 120

// One faint flash at a random interval of 20 to 40 s while it storms; never two at once, none with reduced motion.
export class Lightning {
  private next = 0
  private start = Number.NEGATIVE_INFINITY

  tick(now: number, storm: boolean, reduced: boolean, rand: () => number = Math.random): boolean {
    if (!storm || reduced) {
      this.next = 0
      return false
    }
    if (this.next === 0) this.next = now + LIGHTNING_MIN + rand() * LIGHTNING_SPAN
    if (now >= this.next) {
      this.start = now
      this.next = now + LIGHTNING_MIN + rand() * LIGHTNING_SPAN
    }
    return now - this.start < FLASH_MS
  }
}

// The overlay: a few dozen slanted drops (2 px each) or flakes and, during a flash, a white veil. w and h are the sky buffer in room pixels.
export function drawFalling(ctx: CanvasRenderingContext2D, w: number, h: number, sky: Falling, t: number, slow: boolean, flash: boolean, night: number): void {
  ctx.clearRect(0, 0, w, h)
  const n = fallCount(sky)
  if (sky.kind === 'snow') {
    ctx.fillStyle = night > 0.5 ? 'rgba(225, 233, 255, 0.85)' : 'rgba(255, 255, 255, 0.95)'
    for (let i = 0; i < n; i++) {
      const f = flakeAt(i, t, w, h, slow)
      const big = i % 4 === 0 ? 2 : 1
      ctx.fillRect(Math.round(f.x), Math.round(f.y), big, big)
    }
  } else if (n > 0) {
    ctx.fillStyle = night > 0.5 ? 'rgba(190, 210, 255, 0.75)' : 'rgba(70, 100, 170, 0.7)'
    for (let i = 0; i < n; i++) {
      const d = dropAt(i, t, w, h, slow)
      ctx.fillRect(Math.round(d.x), Math.round(d.y), 1, 2)
      ctx.fillRect(Math.round(d.x) - 1, Math.round(d.y) - 2, 1, 2)
    }
  }
  if (flash) {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.35)'
    ctx.fillRect(0, 0, w, h)
  }
}
