// The brief fade of an island or a second meeting room that appears or goes. Pure: a clock in, a level between 0 and 1 out.
export const FADE_MS = 400
export const FADE_GAP_MS = 1000 // a key nobody asked about for this long was off screen (another floor, a closed tab): it jumps to its state instead of fading

export class Fades {
  private m = new Map<string, { v: number; t: number }>()

  // The level of `key` now: 1 while `on`, 0 while not, moving there over FADE_MS. The first time a key is seen, or after a gap, it is at its state at once:
  // the page load, a reconnect and a floor switch animate nothing.
  level(key: string, on: boolean, now: number): number {
    const target = on ? 1 : 0
    const e = this.m.get(key)
    if (!e || now - e.t > FADE_GAP_MS || now < e.t) {
      this.m.set(key, { v: target, t: now })
      return target
    }
    const step = (now - e.t) / FADE_MS
    e.v = e.v < target ? Math.min(target, e.v + step) : Math.max(target, e.v - step)
    e.t = now
    return e.v
  }

  // A fresh snapshot (reconnect): everything is at its state again.
  reset(): void {
    this.m.clear()
  }
}
