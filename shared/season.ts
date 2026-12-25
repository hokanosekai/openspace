// The season of a date at a latitude, by whole months. Pure.
export const SEASONS = ['spring', 'summer', 'autumn', 'winter'] as const
export type Season = (typeof SEASONS)[number]
const TROPIC = 23.44

// `lat` null: no place is known, the north. Between the tropics the trees stay green all year, which is the summer of the page.
export function seasonOf(d: Date, lat: number | null): Season {
  if (lat !== null && Math.abs(lat) < TROPIC) return 'summer'
  const north = Math.floor(((d.getMonth() + 10) % 12) / 3) // March is 0
  return SEASONS[(north + (lat !== null && lat < 0 ? 2 : 0)) % 4] as Season
}

// The tree and the lights of the hall: 1 December to 6 January.
export const festive = (d: Date): boolean => d.getMonth() === 11 || (d.getMonth() === 0 && d.getDate() <= 6)
