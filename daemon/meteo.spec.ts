import { afterEach, describe, expect, spyOn, test } from 'bun:test'
import { mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { EVERY_MS, forecastUrl, KEEP_MS, MAX_ANSWER, Meteo, readingFrom, searchCity, type Fetch } from './meteo'
import { cleanName, machinePlace, placeFrom, placeOfCoords, placeOfZone, readChoice, saveChoice, type Choice } from './place'
import { startServer } from './server'
import { statusLines, weatherCommand } from './weathercmd'

const dir = () => mkdtempSync(join(tmpdir(), 'os-meteo-'))
const RENNES = { name: 'Rennes', lat: 48.1, lon: -1.7 }, PARIS = { name: 'Paris', lat: 48.9, lon: 2.3 }
const RAIN = { current: { weather_code: 63, cloud_cover: 100, snow_depth: 0, temperature_2m: 7.4 } }
const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status })

describe('place', () => {
  const TABLE = '# comment\nFR\t+4852+00220\tEurope/Paris\nUS\t+404251-0740023\tAmerica/New_York\tEastern\nXX\tnonsense\tBad/Zone\n'
  test('the city of a zone, rounded to 0.1 degree, seconds or not', () => {
    expect(placeOfZone('Europe/Paris', TABLE)).toEqual(PARIS)
    expect(placeOfZone('America/New_York', TABLE)).toEqual({ name: 'New York', lat: 40.7, lon: -74 })
    for (const z of ['UTC', 'Bad/Zone', '# comment', '']) expect(placeOfZone(z, TABLE)).toBeNull()
  })
  test('a machine with no table has no place', () => {
    expect(machinePlace('Europe/Paris', ['/nowhere/zone.tab'])).toBeNull()
  })
  test('coordinates typed by hand', () => {
    expect(placeOfCoords('48.117, -1.678')).toEqual({ name: '48.1, -1.7', lat: 48.1, lon: -1.7 })
    for (const s of ['Rennes', '91, 0', '0, 181', '48.1', '']) expect(placeOfCoords(s)).toBeNull()
  })
  test('a name loses its control characters and its length', () => {
    expect(cleanName('Ren\u001b[31mnes\n\u202e')).toBe('Ren[31mnes')
    expect(cleanName('a'.repeat(200)).length).toBe(60)
    expect(placeFrom({ name: 'x', lat: NaN, lon: 0 })).toBeNull()
  })
  test('the choice is kept in a private file; none, or a broken one, is off', () => {
    const d = dir()
    expect(readChoice(d)).toEqual({ mode: 'off' })
    for (const c of [{ mode: 'auto' }, { mode: 'place', place: RENNES }, { mode: 'off' }] as Choice[]) {
      saveChoice(d, c)
      expect(readChoice(d)).toEqual(c)
    }
    expect(statSync(join(d, 'weather.json')).mode & 0o777).toBe(0o600)
    for (const bad of ['{', 'null', '{"mode":"place"}', '{"mode":"place","place":{"name":"x","lat":200,"lon":0}}']) {
      writeFileSync(join(d, 'weather.json'), bad)
      expect(readChoice(d)).toEqual({ mode: 'off' })
    }
  })
})

describe('readings', () => {
  test('what matters is checked, what can be missing is not needed', () => {
    expect(readingFrom(RAIN)).toEqual({ kind: 'rain', heavy: true, temp: 7, snow: false })
    expect(readingFrom({ current: { weather_code: 0, temperature_2m: -0.3, snow_depth: 0.01 } })).toEqual({ kind: 'clear', heavy: false, temp: 0, snow: true })
    for (const bad of [null, 3, {}, { current: null }, { current: { weather_code: '63', temperature_2m: 7 } }, { current: { weather_code: 63 } }, { current: { weather_code: 1e9, temperature_2m: 7 } }]) expect(readingFrom(bad)).toBeNull()
  })
  test('the address holds the rounded coordinates and nothing else of the user', () => {
    expect(forecastUrl({ name: 'My secret place', lat: 48.11734, lon: -1.67789 })).toBe('https://api.open-meteo.com/v1/forecast?latitude=48.1&longitude=-1.7&current=weather_code,cloud_cover,snow_depth,temperature_2m')
  })
})

describe('Meteo', () => {
  const set = (o: { choice?: Choice; get?: Fetch } = {}) => {
    const w = { t: 1_000_000, choice: o.choice ?? ({ mode: 'place', place: RENNES } as Choice), urls: [] as string[], get: o.get ?? (async () => json(RAIN)) }
    const m = new Meteo({ zone: PARIS, choice: () => w.choice, now: () => w.t, get: (u, i) => { w.urls.push(u); return w.get(u, i) } })
    return { w, m }
  }
  test('off: the place of the time zone, and never a call', async () => {
    const { w, m } = set({ choice: { mode: 'off' } })
    for (let i = 0; i < 5; i++) { w.t += EVERY_MS; await m.tick(true) }
    expect(w.urls).toEqual([])
    expect(m.view()).toEqual({ place: PARIS, reading: null })
  })
  test('on: no call without an open page, then one every 15 minutes', async () => {
    const { w, m } = set()
    expect(await m.tick(false)).toBe(false)
    expect(await m.tick(true)).toBe(true)
    expect(m.view()).toEqual({ place: RENNES, reading: { kind: 'rain', heavy: true, temp: 7, snow: false } })
    w.t += EVERY_MS - 1
    expect(await m.tick(true)).toBe(false)
    w.t += 1
    expect(await m.tick(true)).toBe(true)
    expect(w.urls.length).toBe(2)
  })
  test('a failed call keeps the last reading for 2 hours and is not tried again before 15 minutes', async () => {
    const { w, m } = set()
    await m.tick(true)
    for (const get of [async () => json({}, 500), async () => { throw new Error('no network') }, async () => json({ current: {} }), async () => new Response('x'.repeat(MAX_ANSWER + 1)), async () => new Response('{')] as Fetch[]) {
      w.get = get
      w.t += EVERY_MS
      expect(await m.tick(true)).toBe(true)
      expect(await m.tick(true)).toBe(false)
      expect(m.view().reading?.kind).toBe('rain')
    }
    w.t = 1_000_000 + KEEP_MS
    expect(m.view()).toEqual({ place: RENNES, reading: null })
  })
  test('another place forgets the reading and asks at once; an answer for the old place is dropped', async () => {
    const { w, m } = set()
    let answer: (r: Response) => void = () => {}
    w.get = () => new Promise((r) => { answer = r })
    const slow = m.tick(true)
    w.choice = { mode: 'auto' }
    await m.tick(true) // sees the new choice while the old call runs
    answer(json(RAIN))
    await slow
    expect(m.view()).toEqual({ place: PARIS, reading: null })
    w.get = async () => json(RAIN)
    expect(await m.tick(true)).toBe(true)
    expect(w.urls[1]).toContain('latitude=48.9')
    expect(m.view().reading?.kind).toBe('rain')
  })
  test('a call has a time limit and follows no redirect', async () => {
    let init: RequestInit = {}
    const { m } = set({ get: async (_, i) => { init = i; return json(RAIN) } })
    await m.tick(true)
    expect(init.redirect).toBe('error')
    expect(init.signal).toBeInstanceOf(AbortSignal)
  })
})

describe('openspaced weather', () => {
  const CITIES = { results: [{ name: 'Rennes', admin1: 'Bretagne', country: 'France', latitude: 48.11, longitude: -1.67 }, { name: 'Rennes\u001b[2J', country: 'Elsewhere', latitude: 10, longitude: 20 }, { name: 'bad' }] }
  test('a city is looked up, shown and kept; the others can be chosen by their coordinates', async () => {
    const d = dir(), urls: string[] = []
    const r = await weatherCommand(['Rennes'], d, async (u) => { urls.push(u); return json(CITIES) })
    expect(r).toEqual({ ok: true, lines: ['Weather on, for Rennes, Bretagne, France (48.1, -1.7).', 'Not this one? Give its coordinates:', '  openspaced weather 10, 20   Rennes[2J, Elsewhere'] })
    expect(urls).toEqual(['https://geocoding-api.open-meteo.com/v1/search?name=Rennes&count=5&format=json'])
    expect(JSON.parse(readFileSync(join(d, 'weather.json'), 'utf8'))).toEqual({ mode: 'place', place: RENNES })
  })
  test('no city, or no network: nothing changes', async () => {
    const d = dir()
    saveChoice(d, { mode: 'auto' })
    expect((await weatherCommand(['Nowhere'], d, async () => json({}))).ok).toBe(false)
    expect((await weatherCommand(['Rennes'], d, async () => { throw new Error('down') })).ok).toBe(false)
    expect(readChoice(d)).toEqual({ mode: 'auto' })
  })
  test('auto, off and coordinates call nobody', async () => {
    const d = dir(), never: Fetch = async () => { throw new Error('a call was made') }
    expect((await weatherCommand(['48.1,', '-1.7'], d, never)).ok).toBe(true)
    expect(readChoice(d)).toMatchObject({ mode: 'place' })
    expect((await weatherCommand(['auto'], d, never)).ok).toBe(true)
    expect(readChoice(d)).toEqual({ mode: 'auto' })
    expect((await weatherCommand(['off'], d, never)).ok).toBe(true)
    expect(readChoice(d)).toEqual({ mode: 'off' })
  })
  test('what it says of the current state', () => {
    const reading = { kind: 'rain', heavy: true, temp: 7, snow: false } as const
    expect(statusLines({ mode: 'place', weather: { place: RENNES, reading }, at: 0 }, 180_000)[0]).toBe('Rennes (48.1, -1.7): 7°C, heavy rain, read 3 min ago.')
    expect(statusLines({ mode: 'off', weather: { place: PARIS, reading: null }, at: null }, 0)[0]).toContain('Weather off')
    expect(statusLines({ mode: 'auto', weather: { place: null, reading: null }, at: null }, 0)[0]).toContain('no place')
  })
  test('more than one city of a search is never trusted blindly', async () => {
    expect(await searchCity('x', async () => json({ results: 'no' }))).toEqual([])
  })
})

describe('the daemon', () => {
  const spy = spyOn(globalThis, 'fetch')
  afterEach(() => spy.mockClear())
  const TOKEN = 'b'.repeat(64)
  test('with the weather off nothing leaves the machine, even with a page open; the status needs the token', async () => {
    const srv = startServer({ port: 0, token: TOKEN, publicDir: dir(), sweepMs: 10, meteo: new Meteo({ zone: PARIS, choice: () => ({ mode: 'off' }), now: Date.now }) })
    const url = `http://127.0.0.1:${srv.server.port}`
    try {
      const ac = new AbortController()
      srv.hub.stream(ac.signal)
      await Bun.sleep(60)
      expect(spy.mock.calls.length).toBe(0)
      expect((await fetch(`${url}/weather`, { method: 'POST' })).status).toBe(401)
      const r = await fetch(`${url}/weather`, { method: 'POST', headers: { 'X-Openspace-Token': TOKEN } })
      expect(await r.json()).toEqual({ mode: 'off', weather: { place: PARIS, reading: null }, at: null })
      ac.abort()
    } finally {
      srv.stop()
    }
  })
  test('a new reading goes to the open pages', async () => {
    const srv = startServer({ port: 0, token: TOKEN, publicDir: dir(), sweepMs: 10, meteo: new Meteo({ zone: PARIS, choice: () => ({ mode: 'auto' }), now: Date.now, get: async () => json(RAIN) }) })
    try {
      const reader = srv.hub.stream().getReader()
      let got = ''
      for (let i = 0; i < 20 && !got.includes('"kind":"rain"'); i++) got += new TextDecoder().decode((await reader.read()).value)
      expect(got).toContain('"weather":{"place":{"name":"Paris"')
      await reader.cancel()
    } finally {
      srv.stop()
    }
  })
})
