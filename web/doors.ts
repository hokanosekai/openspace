// How open the doors of the lift are, from whether somebody is going through them. Pure: the scene says who is there, the drawing reads `open`.
export const DOORS_MS = 300 // from shut to open, and back
export const DOORS_KEEP_MS = 400 // they stay open this long after the last one, so they do not flap
export const DOORS_AHEAD_MS = 400 // they open for somebody who gets there within this time

export class Doors {
  private ms = 0
  private alone = 0 // how long nobody has been there

  // still: reduced motion, open or shut with nothing between.
  constructor(private readonly still = false) {}

  get open(): number {
    return this.ms / DOORS_MS
  }

  step(dtMs: number, busy: boolean): void {
    if (busy) {
      this.alone = 0
      this.ms = this.still ? DOORS_MS : Math.min(DOORS_MS, this.ms + dtMs)
      return
    }
    this.alone += dtMs
    const closing = Math.min(dtMs, this.alone - DOORS_KEEP_MS)
    if (closing > 0) this.ms = this.still ? 0 : Math.max(0, this.ms - closing)
  }

  // Another floor on screen: where they stand now, with no movement.
  reset(busy: boolean): void {
    this.alone = 0
    this.ms = busy ? DOORS_MS : 0
  }
}
