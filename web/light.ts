// Frame-wide light: the room tint of the day cycle, and the small glows of the night (monitors, lamps).
import type { Painter } from './sprites'

// What each of the 256 values of a channel becomes, rounded as the buffer of a painter rounds, and moved to the place of that channel in a pixel.
type Tones = { key: string; r: Uint32Array; g: Uint32Array; b: Uint32Array }
let tones: Tones | null = null
function tonesOf(mul: readonly [number, number, number]): Tones {
  const key = mul.join()
  if (tones?.key === key) return tones
  const of = (k: number, shift: number): Uint32Array => Uint32Array.from(Uint8ClampedArray.from({ length: 256 }, (_, v) => v * k), (v) => v << shift)
  return (tones = { key, r: of(mul[0], 0), g: of(mul[1], 8), b: of(mul[2], 16) })
}

// Multiplies every painted pixel. Skipped at full daylight.
export function tint(p: Painter, mul: readonly [number, number, number]): void {
  const [r, g, b] = mul
  if (r === 1 && g === 1 && b === 1) return
  const t = tonesOf(mul), w = p.words
  for (let i = 0; i < w.length; i++) {
    const v = w[i] as number
    if (v >>> 24 === 0) continue
    w[i] = (v & 0xff000000) | (t.r[v & 255] as number) | (t.g[(v >>> 8) & 255] as number) | (t.b[(v >>> 16) & 255] as number)
  }
}

// A soft ellipse of light: the colour blended in at alpha a in the core, half of it on the rim.
export function glow(p: Painter, cx: number, cy: number, rx: number, ry: number, color: string, a: number): void {
  const old = p.alpha
  for (let dy = -Math.ceil(ry); dy <= Math.ceil(ry); dy++) {
    for (let dx = -Math.ceil(rx); dx <= Math.ceil(rx); dx++) {
      const n = (dx / rx) ** 2 + (dy / ry) ** 2
      if (n > 1) continue
      p.alpha = n < 0.45 ? a : a / 2
      p.px(Math.round(cx) + dx, Math.round(cy) + dy, color)
    }
  }
  p.alpha = old
}
