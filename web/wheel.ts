// The wheel over the page as floor steps: up is one floor up. Pure: wheel events in, steps out.
export const WHEEL_STEP = 50 // px of wheel for one floor: under one notch of a mouse, a short swipe on a trackpad
export const WHEEL_REST_MS = 250 // after a step the wheel is not read for this long, so one swipe does not run through the building
export const WHEEL_GAP_MS = 200 // a pause this long forgets what was scrolled short of a step
const LINE_PX = 40 // deltaMode 1 (lines) and 2 (pages) in pixels
const PAGE_PX = 800

export type WheelLike = Pick<WheelEvent, 'deltaX' | 'deltaY' | 'deltaMode' | 'ctrlKey' | 'shiftKey' | 'altKey' | 'metaKey'>

export class FloorWheel {
  private sum = 0
  private last = Number.NEGATIVE_INFINITY
  private stepped = Number.NEGATIVE_INFINITY

  // 1 is one floor up, -1 one down, 0 is not a step (yet). Ctrl is the browser's zoom, a sideways swipe its history.
  read(ev: WheelLike, now: number): 1 | -1 | 0 {
    if (ev.ctrlKey || ev.shiftKey || ev.altKey || ev.metaKey || Math.abs(ev.deltaX) > Math.abs(ev.deltaY)) return 0
    if (now - this.stepped < WHEEL_REST_MS) return 0
    const d = ev.deltaY * (ev.deltaMode === 1 ? LINE_PX : ev.deltaMode === 2 ? PAGE_PX : 1)
    if (now - this.last > WHEEL_GAP_MS || d * this.sum < 0) this.sum = 0
    this.last = now
    this.sum += d
    if (Math.abs(this.sum) < WHEEL_STEP) return 0
    const dir = this.sum < 0 ? 1 : -1
    this.sum = 0
    this.stepped = now
    return dir
  }
}
