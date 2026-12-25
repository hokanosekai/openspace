// Page glue: state from the daemon, the render loop, labels, selection and the HUD.
import { Pseudos } from '../shared/pseudo'
import type { FloorInfo, Patch, SessionView, Weather } from '../shared/wire'
import { labelText } from './agents'
import { renderBuilding } from './building'
import { awayLabel, FLOOR_KEY, FloorMemory, flightFloors, repoChoice, repoOfFloor, resolveView, slabsOf, stepFloor, viewKey } from './floors'
import { minutesOf, parseTimeParam } from './clock'
import { lightAt, lightKey, phaseNow, type Phase } from './daycycle'
import { Effects } from './effects'
import { Fades } from './fade'
import { Backdrop } from './backdrop'
import { offsets, Slide, viewOf } from './city/view'
import { drawFacade, facadeFloors, facadeKey } from './facade'
import { drawIcon, iconFor } from './icons'
import { labelVisible, pickHit } from './labels'
import { Births, BUILD_MS } from './births'
import { clipWalls, stepAt } from './construction'
import { fitScale } from './iso'
import { CANVAS_H, CANVAS_W, DESKS, LIFT_POS, seatSpots, type GridPt } from './layout'
import { PANEL_KEY, clampPanel, endSave, onHeadEl, resetPos, startPos, type Pos } from './drag'
import { scaled } from './idle'
import { ALERTS_KEY, alertsState, nextWaiting, Notifier, tabIcon, tabTitle } from './notify'
import { forcedOf, outsideOf, readingText, type Outside } from './outside'
import { headingOf, panelKey, renderPanel } from './panel'
import { Scene } from './scene'
import { placeBubbles, type Rect } from './place'
import { at, drawFrame, drawRoom, Painter, type Hit } from './sprites'
import { drawSky, throughWindows } from './sky'
import { clip } from './text'
import { drawFalling, fallCount, Lightning } from './weather'
import { FloorWheel } from './wheel'

const sessions = new Map<number, SessionView>()
const pseudos = new Pseudos()
let names = new Map<number, string>()
// ?idle=<seconds>, 1 to 600, is the idle time at which the idle life starts (120 by default): the slot and the other levels shrink by the same ratio, so a whole day can be checked by eye. Page only: the daemon never sees it.
const idleSec = Number(new URLSearchParams(location.search).get('idle'))
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
const scene = new Scene({ ...(idleSec >= 1 && idleSec <= 600 ? { idle: scaled(idleSec) } : {}), still: reduced })
let selected: number | null = null
let panelShown = '' // the key of what the panel shows
let scale = 3
let hits: Hit[] = []
let awayNow = new Map<number, number>() // the sessions whose avatar is on another floor, with that floor: their desks show it
const effects = new Effects()
const births = new Births() // the floors being built: a repo the page did not know, seen on a live patch
const repoOf = (s: Pick<SessionView, 'repo' | 'cwdName'>): string => s.repo || s.cwdName
const fades = new Fades() // islands and meeting rooms that appear or go fade; a snapshot (page load, reconnect) animates nothing
let floors: FloorInfo[] = [{ n: 0, repo: null, count: 0, asleep: false }]
let viewRepo: string | null = null // the floor on screen, by its repo (null is the hall): the number below follows it
let viewFloor = 0
let firstLoad = true
const lastFloor = new FloorMemory() // last known floor per id, kept after `removed` so its last plane keeps it
const store = {
  get: (k: string): string | null => { try { return localStorage.getItem(k) } catch { return null } },
  set: (k: string, v: string): void => { try { localStorage.setItem(k, v) } catch { /* storage may be off */ } },
  del: (k: string): void => { try { localStorage.removeItem(k) } catch { /* storage may be off */ } },
}
let hover: { key: string; kind: 'session' | 'agent'; id: number } | null = null
let alt = false
let phase: Phase | null = null
const phaseChip = document.getElementById('c-phase') as HTMLElement
const phaseIcon = (document.getElementById('phase-icon') as HTMLCanvasElement).getContext('2d') as CanvasRenderingContext2D
const PHASE_NAME: Record<Phase, string> = { night: 'night', dawn: 'dawn', day: 'day', dusk: 'dusk' }

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
const stage = $<HTMLDivElement>('stage')
const wrap = $<HTMLDivElement>('room-wrap')
const canvas = $<HTMLCanvasElement>('room')
const labels = $<HTMLDivElement>('labels')
const panel = $<HTMLElement>('panel')
const building = $<HTMLElement>('building')
canvas.width = CANVAS_W
canvas.height = CANVAS_H
const ctx = canvas.getContext('2d')!
const painter = new Painter(CANVAS_W, CANVAS_H)
const background = new Uint8ClampedArray(painter.data.length)
const skyCanvas = $<HTMLCanvasElement>('sky')
const skyCtx = skyCanvas.getContext('2d')!
let skyPainter = new Painter(1, 1)
// The city around the building, and the one value that moves it, the facade and the room between floors.
const backdrop = new Backdrop()
const slide = new Slide()
let sliding = false
// The facade is drawn in the room's own pixels into a layer under the room, as wide as the page and as tall as its bottom: `ox` is where the room starts in it.
const facadeCanvas = $<HTMLCanvasElement>('facade')
const facadeCtx = facadeCanvas.getContext('2d')!
let facadePainter = new Painter(1, 1)
let facadeLast = ''
const rainCanvas = $<HTMLCanvasElement>('rain')
const rainCtx = rainCanvas.getContext('2d')!
const lightning = new Lightning()
// ?weather=, ?season= and ?date= force what is outside (page only, like ?time=): the daemon never sees them.
const forced = forcedOf(location.search)
let weather: Weather | null = null
let outside: Outside = outsideOf(null, new Date(), forced)
let falling = false
const kindOf = (): Outside['sky']['kind'] => outside.sky.kind

// ?time=HH:MM fixes the hour of the page (sky, tint, clock). Page only: the daemon never sees it.
const fixedMinutes = parseTimeParam(new URLSearchParams(location.search).get('time'))
const minutesNow = (): number => fixedMinutes ?? minutesOf(new Date())
let light = lightAt(minutesNow(), outside.day)
let lightK = lightKey(minutesNow(), outside.day)
let lastMinute = minutesNow()

// The sky behind everything is as big as the page, in the room's own pixels, and is drawn only when the light, the weather or the page changes.
function paintSky(): void {
  const w = Math.ceil(innerWidth / scale), h = Math.ceil(innerHeight / scale)
  if (skyPainter.w !== w || skyPainter.h !== h) {
    skyPainter = new Painter(w, h)
    skyCanvas.width = w
    skyCanvas.height = h
    rainCanvas.width = w
    rainCanvas.height = h
  }
  // the scale can change while the native size does not (1000x700 at x2, 1500x1050 at x3): the CSS size follows every time
  for (const c of [skyCanvas, rainCanvas]) {
    c.style.width = `${w * scale}px`
    c.style.height = `${h * scale}px`
  }
  drawSky(skyPainter, light, kindOf())
  skyCtx.putImageData(new ImageData(skyPainter.data, w, h), 0, 0)
}
// Where the room's corner is on the page.
const roomCorner = (): { left: number; top: number } => ({ left: (stage.clientWidth - CANVAS_W * scale) / 2, top: (stage.clientHeight - CANVAS_H * scale) / 2 })
// The still layers of the city: nothing is done while their key is the same, whatever the floor.
// Drawing them takes long, so a resize waits for the page to stop moving: meanwhile the old drawing follows the room.
const CITY_WAIT = 150
let cityTimer: ReturnType<typeof setTimeout> | null = null
function paintCity(): void {
  const { left, top } = roomCorner()
  if (cityTimer !== null) backdrop.anchor(left, top, scale)
  else backdrop.paint(viewOf(stage.clientWidth, stage.clientHeight, left, top, scale), light, kindOf(), minutesNow(), outside, outside.day)
}
function deferCity(): void {
  if (cityTimer !== null) clearTimeout(cityTimer)
  cityTimer = setTimeout(() => {
    cityTimer = null
    paintCity() // for the page, the light and the weather of now
    place()
    tickLife()
  }, CITY_WAIT)
}
// Redrawn when the shown floor, the light, the page or a window of a floor under the shown one changes: never per frame, and nothing is done when the picture would be the same.
function paintFacade(force = false): void {
  const sw = stage.clientWidth, sh = stage.clientHeight
  const { left, top } = roomCorner()
  const ox = Math.max(0, Math.ceil(left / scale)) + 1
  const w = ox + CANVAS_W + Math.max(0, Math.ceil((sw - left - CANVAS_W * scale) / scale)) + 1
  const bottom = Math.floor((sh - top) / scale) + slide.reach(performance.now()) // further down while the building slides up
  const h = Math.max(CANVAS_H, bottom) + 4
  const key = `${w}|${h}|${ox}|${bottom}|${lightK}|${facadeKey(viewFloor, floors, sessions.values(), facadeFloors(viewFloor, bottom))}`
  if (!force && key === facadeLast) return
  facadeLast = key
  if (facadePainter.w !== w || facadePainter.h !== h) {
    facadePainter = new Painter(w, h)
    facadeCanvas.width = w
    facadeCanvas.height = h
  }
  facadeCanvas.style.left = `${-ox * scale}px`
  facadeCanvas.style.width = `${w * scale}px`
  facadeCanvas.style.height = `${h * scale}px`
  facadePainter.data.fill(0)
  drawFacade(facadePainter, { shown: viewFloor, floors, sessions: sessions.values(), light, ox, bottom })
  facadeCtx.putImageData(new ImageData(facadePainter.data, w, h), 0, 0)
}
const tickLife = (): void => backdrop.tick(slide.pos(performance.now()), light, kindOf(), minutesNow(), outside, reduced)

// Puts the city, the room with its facade and the tags where the slide stands.
function place(): void {
  const pos = slide.pos(performance.now())
  const lift = `translateY(${offsets(pos, viewFloor).room * scale}px)`
  wrap.style.transform = lift
  labels.style.transform = lift
  backdrop.move(pos)
}
// The only thing drawn per frame: the life of the street moves with the city while it slides.
function follow(): void {
  place()
  tickLife()
  if (slide.moving(performance.now())) requestAnimationFrame(follow)
  else sliding = false
}
// The shown floor changed: the new facade replaces the old one at once, where the move starts from, then everything slides together, or jumps.
// The room canvas is the caller's: it draws it once the scene holds what it shows, in the same task, so no frame has the old room under the new facade.
function floorChanged(animate: boolean): void {
  slide.set(viewFloor, performance.now(), animate)
  paintFacade()
  place()
  tickLife()
  if (slide.moving(performance.now()) && !sliding) {
    sliding = true
    requestAnimationFrame(follow)
  }
}
// The room's windows and clock are baked into `background`: redone when the light changes and at each minute, never per frame.
function bakeRoom(): void {
  painter.data.fill(0)
  drawRoom(painter, throughWindows(light, kindOf()))
  background.set(painter.data)
}
bakeRoom()

function resize(): void {
  scale = fitScale(stage.clientWidth, stage.clientHeight, CANVAS_W, CANVAS_H)
  wrap.style.width = `${CANVAS_W * scale}px`
  wrap.style.height = `${CANVAS_H * scale}px`
  const { left, top } = roomCorner()
  Object.assign(labels.style, { left: `${left}px`, top: `${top}px`, width: `${CANVAS_W * scale}px`, height: `${CANVAS_H * scale}px` })
  paintSky()
  paintCity()
  paintFacade(true)
  place()
  tickLife()
}
addEventListener('resize', () => {
  deferCity()
  resize()
})

const SKY_EVERY = 10 // minutes: the sun and the moon move on
function relight(m: number): void {
  const k = lightKey(m, outside.day)
  light = lightAt(m, outside.day)
  bakeRoom()
  if (k !== lightK || m % SKY_EVERY === 0) paintSky()
  lightK = k
}
function tickLight(): void {
  const m = minutesNow()
  if (m === lastMinute) return
  lastMinute = m
  look()
  relight(m)
}

// The weather, the place or the day changed: what shows it is drawn again, and only when something is different.
let outsideKey = JSON.stringify(outside)
const weatherChip = $<HTMLAnchorElement>('c-weather')
function look(): void {
  const place = weather?.place, reading = weather?.reading
  weatherChip.hidden = !place || !reading
  if (place && reading) weatherChip.textContent = readingText(place.name, reading)
  const next = outsideOf(weather, new Date(), forced), key = JSON.stringify(next)
  if (key === outsideKey) return
  outsideKey = key
  outside = next
  relight(minutesNow())
  paintSky()
  paintCity()
}

const nameOf = (id: number): string => names.get(id) ?? sessions.get(id)?.displayName ?? ''
const rename = (): void => {
  names = pseudos.assign(sessions.values())
}

function showFloor(n: number, animate = true): void {
  if (n === viewFloor || !floors.some((f) => f.n === n)) return
  viewFloor = n
  viewRepo = repoOfFloor(n, floors)
  store.set(FLOOR_KEY, viewKey(viewRepo))
  scene.setView(n)
  renderRoom(performance.now())
  floorChanged(animate && !reduced)
}

// floors or weather changed: the page falls back to the hall when the one it shows is gone
function setMeta(f: FloorInfo[], w: Weather | null): void {
  floors = f
  weather = w
  look()
  const v = resolveView(viewRepo, floors)
  viewRepo = v.repo
  if (v.n === viewFloor) return
  const renumbered = v.repo !== null // the same repo under another number: no slide, nobody snaps
  viewFloor = v.n
  scene.setView(v.n, !renumbered)
  if (!renumbered) renderRoom(performance.now()) // a renumber keeps the pixels of the same room until the next tick
  floorChanged(false)
}

function posOf(id: number): GridPt {
  const a = scene.actors.get(id)
  if (a) return a.pos
  const s = sessions.get(id)
  return s && s.seat !== null ? seatSpots(s.seat).stand : LIFT_POS
}

function select(id: number | null): void {
  const same = id !== null && id === selected
  const s = id === null ? undefined : sessions.get(id)
  const key = id === null || s === undefined ? '' : panelKey(s, nameOf(id), Date.now())
  if (same && key !== '' && key === panelShown) return
  panelShown = key
  const top = panel.scrollTop
  const wasHidden = panel.hidden
  selected = id
  renderPanel(panel, id === null ? null : sessions.get(id) ?? null, id === null ? '' : nameOf(id), Date.now(), () => select(null))
  if (panel.hidden) stopDrag()
  else if (wasHidden) placePanel()
  if (same) panel.scrollTop = top
}

// The panel is a window: it opens top left under the brand, is moved by its title bar, and remembers where it was.
const brandEl = document.querySelector('.brand') as HTMLElement
const panelSize = () => ({ w: panel.offsetWidth, head: (panel.querySelector('.panel-head') as HTMLElement | null)?.offsetHeight ?? 44 })
const panelView = () => ({ w: innerWidth, h: innerHeight })
function defaultPanelPos(): Pos {
  const b = brandEl.getBoundingClientRect()
  return { x: 16, y: Math.round(b.bottom + 8) }
}
function movePanel(p: Pos): void {
  panel.style.left = `${p.x}px`
  panel.style.top = `${p.y}px`
}
function placePanel(): void {
  if (panel.hidden) return
  movePanel(startPos(store.get(PANEL_KEY), defaultPanelPos(), panelSize(), panelView()))
}
// pointer capture retargets click and dblclick to the panel, so the hit is read from the pointer position
const onHead = (ev: MouseEvent): boolean => onHeadEl(document.elementFromPoint(ev.clientX, ev.clientY))
let drag: { id: number; dx: number; dy: number; x0: number; y0: number } | null = null
const stopDrag = (): void => {
  drag = null
  panel.classList.remove('dragging')
}
panel.addEventListener('pointerdown', (ev) => {
  if (ev.button !== 0 || !onHead(ev)) return
  drag = { id: ev.pointerId, dx: ev.clientX - panel.offsetLeft, dy: ev.clientY - panel.offsetTop, x0: panel.offsetLeft, y0: panel.offsetTop }
  panel.setPointerCapture(ev.pointerId)
  panel.classList.add('dragging')
})
panel.addEventListener('pointermove', (ev) => {
  if (!drag || ev.pointerId !== drag.id) return
  movePanel(clampPanel({ x: ev.clientX - drag.dx, y: ev.clientY - drag.dy }, panelSize(), panelView()))
})
const endDrag = (ev: PointerEvent): void => {
  if (!drag || ev.pointerId !== drag.id) return
  const save = endSave({ x: drag.x0, y: drag.y0 }, { x: panel.offsetLeft, y: panel.offsetTop })
  stopDrag()
  if (save !== null) store.set(PANEL_KEY, save)
}
panel.addEventListener('pointerup', endDrag)
panel.addEventListener('pointercancel', endDrag)
panel.addEventListener('lostpointercapture', endDrag)
panel.addEventListener('dblclick', (ev) => {
  if (!onHead(ev)) return
  movePanel(resetPos(() => store.del(PANEL_KEY), defaultPanelPos(), panelSize(), panelView()))
})
// a smaller window pulls the panel back on screen, without forgetting where the user put it
addEventListener('resize', () => {
  if (!panel.hidden) movePanel(clampPanel({ x: panel.offsetLeft, y: panel.offsetTop }, panelSize(), panelView()))
})

// Shows a session wherever it is: its floor, then its panel.
function openSession(id: number): void {
  const s = sessions.get(id)
  if (!s) return
  showFloor(s.floor)
  select(id)
}

const canNotify = 'Notification' in window
const alertsNow = () => alertsState(store.get(ALERTS_KEY), Notification.permission)
const notifier = new Notifier({
  enabled: () => canNotify && alertsNow() === 'on',
  looking: () => !document.hidden && document.hasFocus(),
  now: () => Date.now(),
  later: (f, ms) => {
    const t = setTimeout(f, ms)
    return () => clearTimeout(t)
  },
  show: ({ id, body }) => {
    const s = sessions.get(id)
    try {
      const n = new Notification(s ? headingOf(s, nameOf(id)) : 'openspace', { body, tag: `openspace-${id}` })
      n.onclick = () => {
        window.focus()
        openSession(id)
        n.close()
      }
      return () => n.close()
    } catch {
      return () => {} // some mobile browsers have the class and refuse the call
    }
  },
})
const ALERTS_TIP = { on: 'Notifies when a session waits for you or ends a long turn. Click to turn off.', off: 'Click to be notified when a session waits for you or ends a long turn.', blocked: 'Your browser blocks the notifications of this page: allow them in its site settings.' }
const alertsChip = $<HTMLButtonElement>('c-alerts')
function showAlerts(): void {
  if (!canNotify) return
  const a = alertsNow()
  alertsChip.hidden = false
  alertsChip.textContent = `alerts ${a}`
  alertsChip.title = ALERTS_TIP[a]
}
alertsChip.addEventListener('click', () => {
  if (alertsNow() === 'on') store.set(ALERTS_KEY, 'off')
  else if (Notification.permission === 'granted') store.set(ALERTS_KEY, 'on')
  else {
    void Notification.requestPermission().then((p) => {
      if (p === 'granted') store.set(ALERTS_KEY, 'on')
      showAlerts()
    })
  }
  showAlerts()
})
addEventListener('focus', showAlerts) // the site settings may have changed meanwhile
$('c-perms').addEventListener('click', () => {
  const s = nextWaiting(sessions.values(), selected)
  if (s) openSession(s.id)
})
const tabIconEl = $<HTMLLinkElement>('icon')
let iconAlert: boolean | null = null

type Link = 'up' | 'down' | 'retrying' | 'unpaired'
function hud(link: Link): void {
  const all = [...sessions.values()]
  $('c-sessions').textContent = `${all.length} session${all.length === 1 ? '' : 's'}`
  const agents = all.reduce((n, s) => n + s.agents.length, 0)
  $('c-agents').textContent = `${agents} subagent${agents === 1 ? '' : 's'}`
  const perms = all.filter((s) => s.status === 'waiting_perm').length
  const pe = $('c-perms')
  pe.hidden = perms === 0
  pe.textContent = `${perms} waiting for you`
  document.title = tabTitle(perms)
  if (iconAlert !== perms > 0) {
    iconAlert = perms > 0
    tabIconEl.href = tabIcon(iconAlert)
  }
  const corridor = all.filter((s) => s.seat === null && s.floor === viewFloor).map((s) => nameOf(s.id))
  const ce = $('corridor')
  ce.hidden = corridor.length === 0
  ce.textContent = `corridor: ${corridor.join(', ')}`
  $('daemon').classList.toggle('down', link !== 'up')
  $('daemon-text').textContent =
    link === 'up' ? `daemon ${location.host}` : link === 'unpaired' ? 'not paired: run "openspaced pair"' : link === 'retrying' ? 'daemon unreachable, retrying' : 'connecting'
}

function apply(p: Patch): void {
  if (p.kind === 'session') {
    births.see([repoOf(p.session)], performance.now())
    effects.observe(sessions.get(p.session.id), p.session, performance.now())
    sessions.set(p.session.id, p.session)
    lastFloor.remember(p.session)
  } else if (p.kind === 'removed') {
    sessions.delete(p.id)
    effects.forget(p.id)
    notifier.gone(p.id)
    if (selected === p.id) select(null)
  } else if (p.kind === 'meta') {
    const floorRepos = p.floors.flatMap((f) => (f.repo === null ? [] : [f.repo]))
    births.keep(floorRepos)
    births.see(floorRepos, performance.now())
    setMeta(p.floors, p.weather)
  }
  else {
    const [ff, tf] = flightFloors(p.flight.from, p.flight.to, (id) => lastFloor.get(id))
    scene.addFlight(posOf(p.flight.from), p.flight.to === null ? LIFT_POS : posOf(p.flight.to), performance.now(), ff, tf)
  }
  rename()
  if (p.kind === 'session') notifier.patch(p.session)
  scene.sync(sessions.values())
  if (selected !== null) select(selected)
}

let loading = false
let loads = 0 // a reconnect can start a load while one is running: only the last one counts
let buffered: Patch[] = []
let unpaired = false

// Snapshot first, then the patches that arrived while it was loading.
// null: a later load took over.
async function load(): Promise<boolean | null> {
  const n = ++loads
  loading = true
  buffered = []
  try {
    const r = await fetch('/state')
    if (n !== loads) return null
    unpaired = r.status === 401
    if (!r.ok) return false
    const j = (await r.json()) as { sessions: SessionView[]; floors?: FloorInfo[]; weather?: Weather | null }
    if (n !== loads) return null
    sessions.clear()
    for (const s of j.sessions) sessions.set(s.id, s)
    lastFloor.rebuild(j.sessions)
    fades.reset()
    if (Array.isArray(j.floors) && j.floors.length > 0) floors = j.floors
    weather = j.weather ?? null
    look()
    births.load([...floors.flatMap((f) => (f.repo === null ? [] : [f.repo])), ...[...sessions.values()].map(repoOf)])
    const want = firstLoad ? repoChoice(store.get(FLOOR_KEY), floors) : viewRepo
    firstLoad = false
    const v = resolveView(want, floors)
    const kept = v.repo !== null && v.repo === viewRepo // the same repo, maybe renumbered while the page was away: its walkers keep walking
    viewRepo = v.repo
    viewFloor = v.n
    scene.setView(viewFloor, !kept)
    floorChanged(false)
    effects.prune(performance.now(), new Set(sessions.keys())) // nothing held for a session that left while the page was away
    rename()
    notifier.snapshot(sessions.values())
    scene.sync(sessions.values(), true) // a snapshot (page load or reconnect) never animates
    if (selected !== null && !sessions.has(selected)) select(null)
    for (const p of buffered) apply(p)
    // The first draw of the room comes after a tick: it is the tick that knows the meetings, and a room drawn before would fade in.
    const now = performance.now()
    scene.tick(sessions, Date.now(), now)
    renderRoom(now)
    return true
  } catch {
    return n === loads ? false : null
  } finally {
    if (n === loads) {
      loading = false
      buffered = []
    }
  }
}

let delay = 1000
let retryTimer: ReturnType<typeof setTimeout> | null = null
let stream: EventSource | null = null
function connect(): void {
  const es = new EventSource('/events')
  stream = es
  // Closes this link and opens a new one later, with a new snapshot.
  const again = (): void => {
    es.close()
    if (retryTimer !== null) return
    hud(unpaired ? 'unpaired' : 'retrying')
    retryTimer = setTimeout(() => {
      retryTimer = null
      connect()
    }, delay)
    delay = Math.min(delay * 2, 15000)
  }
  es.addEventListener('open', () => {
    void load().then((ok) => {
      if (ok === null) return
      if (!ok) return again() // patches with no snapshot under them would show a half empty office
      delay = 1000
      hud('up')
    })
  })
  es.addEventListener('patch', (ev) => {
    let p: Patch
    try {
      p = JSON.parse((ev as MessageEvent).data) as Patch
    } catch {
      return
    }
    if (loading) buffered.push(p)
    else {
      apply(p)
      hud('up')
    }
  })
  es.addEventListener('error', () => {
    if (es.readyState !== EventSource.CLOSED) {
      hud('retrying')
      return
    }
    again()
  })
}

// A page kept by the browser for its back button would hold its stream: the browser allows six of them, and the daemon would think that somebody is looking.
addEventListener('pagehide', () => stream?.close())
addEventListener('pageshow', (ev) => { if (ev.persisted) connect() })

const tags = new Map<string, HTMLSpanElement>()
function renderLabels(): void {
  const live = new Set<string>()
  const tag = (key: string, text: string, cls: string, x: number, y: number): HTMLSpanElement => {
    live.add(key)
    let t = tags.get(key)
    if (!t) {
      t = document.createElement('span')
      tags.set(key, t)
      labels.append(t)
    }
    t.textContent = text
    t.className = cls
    t.style.left = `${x}px`
    t.style.top = `${y}px`
    return t
  }
  // The empty desk says where its owner is.
  for (const [id, on] of awayNow) {
    const s = sessions.get(id)
    if (!s || s.seat === null || s.floor !== viewFloor) continue
    const d = DESKS[s.seat] as (typeof DESKS)[number]
    const [x, y] = at(d.gx + 1, d.gy + 0.5, 22)
    tag(`away:${id}`, awayLabel(on), 'tag away', x * scale, y * scale)
  }
  const fixed: HTMLSpanElement[] = []
  const bubbles: { el: HTMLSpanElement; top: number }[] = []
  for (const h of hits) {
    if (!labelVisible({ key: h.key, kind: h.kind, id: h.id, status: h.status }, { selected, hover, alt })) continue
    const home = h.kind === 'session' && awayNow.has(h.id) ? `from ${(sessions.get(h.id)?.floor ?? 0) === 0 ? 'the hall' : awayLabel(sessions.get(h.id)?.floor ?? 0)}` : undefined
    fixed.push(tag(h.key, labelText(h.name, h.kind, h.agent, home), `tag ${h.kind}${h.kind === 'session' && h.id === selected ? ' picked' : ''}${h.status === 'stale' ? ' stale' : ''}`, h.label.x * scale, h.label.y * scale))
    if (h.kind === 'agent' && h.task) {
      const top = h.label.y * scale - 26
      bubbles.push({ el: tag(`${h.key}:task`, clip(h.task, 24), 'tag task', (h.box.x + h.box.w / 2) * scale, top), top })
    }
  }
  // Session tags win: a bubble that lands on a tag or an earlier bubble moves up, or is hidden for this frame.
  const box = (e: HTMLElement, cx: boolean): Rect => {
    const w = e.offsetWidth
    const h = e.offsetHeight
    const left = Number.parseFloat(e.style.left)
    return { x: cx ? left - w / 2 : left - w, y: Number.parseFloat(e.style.top) - h, w, h }
  }
  const lifts = placeBubbles(fixed.map((e) => box(e, false)), bubbles.map((b) => box(b.el, true)))
  bubbles.forEach((b, i) => {
    const lift = lifts[i]
    b.el.style.visibility = lift === null ? 'hidden' : ''
    if (lift) b.el.style.top = `${b.top - lift}px`
  })
  for (const [k, t] of tags) if (!live.has(k)) { t.remove(); tags.delete(k) }
}

canvas.addEventListener('click', (ev) => {
  const hit = pickHit(hits, ev.offsetX / scale, ev.offsetY / scale)
  select(hit ? hit.id : null)
})
canvas.addEventListener('mousemove', (ev) => {
  const h = pickHit(hits, ev.offsetX / scale, ev.offsetY / scale)
  hover = h ? { key: h.key, kind: h.kind, id: h.id } : null
})
canvas.addEventListener('mouseleave', () => { hover = null })
addEventListener('keydown', (ev) => {
  if (ev.key === 'Escape' && selected !== null) select(null)
  if (ev.key === 'Alt') alt = true
  if ((ev.key === 'PageUp' || ev.key === 'PageDown') && !ev.ctrlKey && !ev.altKey && !ev.metaKey && !ev.shiftKey) {
    ev.preventDefault()
    showFloor(stepFloor(viewFloor, floors, ev.key === 'PageUp' ? 1 : -1))
  }
})
// The wheel moves between floors anywhere on the page but over the panel, which scrolls.
const wheel = new FloorWheel()
addEventListener('wheel', (ev) => {
  if (panel.contains(ev.target as Node)) return
  const dir = wheel.read(ev, performance.now())
  if (dir !== 0) showFloor(stepFloor(viewFloor, floors, dir))
}, { passive: true })
addEventListener('keyup', (ev) => { if (ev.key === 'Alt') alt = false })
addEventListener('blur', () => { alt = false })

function tickPhase(): void {
  const ph = phaseNow(minutesNow(), outside.day)
  if (ph === phase) return
  phase = ph
  drawIcon(phaseIcon, iconFor(ph))
  phaseChip.title = PHASE_NAME[ph]
  ;(document.getElementById('phase-text') as HTMLElement).textContent = PHASE_NAME[ph]
  phaseChip.hidden = false
}

// What falls and the lightning run every frame.
function tickWeather(now: number): void {
  const flash = lightning.tick(now, kindOf() === 'storm', reduced)
  const on = fallCount(outside.sky) > 0
  if (on || falling) drawFalling(rainCtx, rainCanvas.width, rainCanvas.height, outside.sky, now, reduced, flash, light.night)
  falling = on
}

// The floors being built (the crane stays with reduced motion, nothing else): their sessions wait in the lift, on a hidden page too.
function tickBuilds(now: number): ReturnType<typeof births.active> {
  const underway = reduced ? [] : births.active(now)
  for (const b of underway) {
    const f = floors.find((x) => x.repo === b.repo)
    if (f) scene.build(f.n, b.end)
  }
  return underway
}

// The room, the mini building and the tags of the shown floor.
function renderRoom(now: number): void {
  const underway = tickBuilds(now)
  const shown = underway.find((b) => floors.find((x) => x.repo === b.repo)?.n === viewFloor)
  const age = shown === undefined ? undefined : BUILD_MS - (shown.end - now)
  painter.data.set(background)
  if (age !== undefined) clipWalls(painter, stepAt(age).rise)
  awayNow = scene.away(sessions)
  hits = drawFrame(painter, scene, sessions, now, names, { light, festive: outside.festive, effects, selected, floor: viewFloor, ...(age === undefined ? {} : { build: age }), fades: reduced ? undefined : fades, asleep: floors.find((f) => f.n === viewFloor)?.asleep === true, away: new Set(awayNow.keys()) })
  ctx.putImageData(new ImageData(painter.data, CANVAS_W, CANVAS_H), 0, 0)
  building.hidden = floors.length < 2
  renderBuilding(building, slabsOf(floors, sessions.values(), viewFloor, Date.now(), new Set(births.active(now).map((b) => b.repo))), (n) => showFloor(n))
  renderLabels()
}

let last = performance.now()
function tick(): void {
  const now = performance.now()
  scene.tick(sessions, Date.now(), now)
  scene.step(now - last)
  scene.prune(now)
  effects.prune(now)
  last = now
  // nobody looks: the scene goes on, nothing is drawn
  if (document.hidden) {
    tickBuilds(now)
    return
  }
  tickLight()
  paintCity()
  paintFacade()
  tickLife()
  tickPhase()
  tickWeather(now)
  renderRoom(now)
}
setInterval(tick, 100)
document.addEventListener('visibilitychange', () => { if (!document.hidden) tick() })

setInterval(() => { if (selected !== null) select(selected) }, 1000) // the durations of the panel; redrawn only when one changes

resize()
showAlerts()
hud('down')
connect()
