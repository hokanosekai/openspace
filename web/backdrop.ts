// The canvases of the city on the page: the horizon, the neighbours, the life of the streets and the camera side. The still ones are drawn when their key changes, and only moved otherwise.
import type { WeatherKind } from '../shared/sky'
import type { Day, Light } from './daycycle'
import { drawCity, drawFront, drawHorizon, type Area } from './city/layers'
import { anchored, cityArea, cityKey, cssTop, horizonArea, lookOf, offsets, type View, type Year } from './city/view'
import { drawLife, StreetTick, streetActive, type Cover } from './city/life'

type Layer = { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D }
const layer = (id: string): Layer => {
  const canvas = document.getElementById(id) as HTMLCanvasElement
  return { canvas, ctx: canvas.getContext('2d') as CanvasRenderingContext2D }
}

export class Backdrop {
  private horizon = layer('horizon')
  private city = layer('city')
  private life = layer('life')
  private front = layer('front')
  private key = ''
  private cover: Cover | null = null
  private view: View | null = null
  private streets = new StreetTick()
  private street: ImageData | null = null // the street layer's buffer, reused: a page-sized one ten times a second would churn

  private fit(l: Layer, v: View, a: Area): void {
    if (l.canvas.width !== a.w || l.canvas.height !== a.h) {
      l.canvas.width = a.w
      l.canvas.height = a.h
    }
    Object.assign(l.canvas.style, { left: `${v.left}px`, top: `${cssTop(v, a)}px`, width: `${a.w * v.scale}px`, height: `${a.h * v.scale}px` })
  }

  private show(l: Layer, v: View, a: Area, buf: Uint8ClampedArray): void {
    this.fit(l, v, a)
    l.ctx.putImageData(new ImageData(buf as Uint8ClampedArray<ArrayBuffer>, a.w, a.h), 0, 0)
  }

  private refit(v: View): void {
    const city = cityArea(v)
    this.fit(this.horizon, v, horizonArea(v))
    this.fit(this.city, v, city)
    this.fit(this.front, v, city)
  }

  // Keeps what is drawn on the room without drawing it again, for a page being resized. The life follows at its next tick.
  anchor(roomLeft: number, roomTop: number, scale: number): void {
    if (!this.view) return
    this.view = anchored(this.view, roomLeft, roomTop, scale)
    this.refit(this.view)
  }

  // Draws the still layers for this page, light, weather and hour, unless they already show it. The buffers are dropped once copied; only what covers what is kept.
  paint(v: View, light: Light, weather: WeatherKind, minutes: number, year: Year, day: Day): void {
    this.view = v
    const key = cityKey(v, weather, minutes, year, day)
    if (key === this.key) {
      this.refit(v) // the same picture, maybe half a pixel further
      return
    }
    this.key = key
    const city = cityArea(v), far = horizonArea(v)
    const look = lookOf(light, weather, minutes, year)
    this.show(this.horizon, v, far, drawHorizon(far, look))
    const drawn = drawCity(city, look)
    this.show(this.city, v, city, drawn.buf)
    this.cover = { area: city, cover: drawn.cover, corners: drawn.corners }
    this.show(this.front, v, city, drawFront(city, look))
  }

  // Moves every layer to where the picture stands: `pos` floors up.
  move(pos: number): void {
    const v = this.view
    if (!v) return
    const o = offsets(pos, 0)
    this.horizon.canvas.style.transform = `translateY(${o.horizon * v.scale}px)`
    for (const l of [this.city, this.front]) l.canvas.style.transform = `translateY(${o.city * v.scale}px)`
  }

  // The passers-by and the cars: drawn while a street is on the page, cleared once when it leaves, never drawn with reduced motion.
  tick(pos: number, light: Light, weather: WeatherKind, minutes: number, year: Year, reduced: boolean): void {
    const v = this.view, city = this.cover
    if (!v || !city) return
    const shift = offsets(pos, 0).city
    const todo = this.streets.next(streetActive(shift, v.h - v.oy, reduced))
    if (todo === 'idle') return
    const area: Area = { w: v.w, h: v.h, ox: v.ox, oy: v.oy + shift }
    Object.assign(this.life.canvas.style, { left: `${v.left}px`, top: `${v.top}px`, width: `${v.w * v.scale}px`, height: `${v.h * v.scale}px` })
    if (this.life.canvas.width !== v.w || this.life.canvas.height !== v.h) {
      this.life.canvas.width = v.w
      this.life.canvas.height = v.h
    }
    if (todo === 'clear') this.life.ctx.clearRect(0, 0, v.w, v.h)
    else {
      if (this.street?.width !== v.w || this.street.height !== v.h) this.street = new ImageData(v.w, v.h)
      drawLife({ area, city, look: lookOf(light, weather, minutes, year), t: Date.now(), minutes, weather, into: this.street.data })
      this.life.ctx.putImageData(this.street, 0, 0)
    }
  }
}
