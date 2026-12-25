# openspace 0.14.0: the real weather, the real sun, the seasons

Goal: outside the windows, the office is where you are. It rains when it rains, the sun sets when it sets, the trees lose their leaves in autumn.

## 1. What changes

| | Today | 0.14.0 |
|---|---|---|
| Sky | the Claude Code quota, from clear to storm | the weather of a place |
| Day and night | fixed hours all year: day from 8:00 to 18:00, night from 21:00 | sunrise and sunset of the place |
| Trees, roofs | always summer | follow the season, and the snow on the ground |

The quota leaves the sky. It only read Claude Code, so it said nothing about the other agents. It stays where it is exact: the panel of each session.

Fixed hours are far off in winter. On 25 December the sun sets at 15:56 in Berlin, and the page keeps full daylight until 18:00.

## 2. The place

Two sources, in this order:

1. The place set by the user: `openspaced weather Rennes`.
2. The time zone of the machine. `/usr/share/zoneinfo/zone.tab` gives the coordinates of one city per zone (`Europe/Paris` is Paris). No network.

The time zone is enough for the sun and the season. It is often wrong for the weather: Paris is not Rennes. So the command takes a city.

A zone that is not in the table (an alias, `UTC`) gives no place. The page then keeps the fixed hours of today and the seasons of the north.

## 3. The network, off by default

Today the daemon calls nobody. The weather needs a service, so it is a choice:

| Command | Effect |
|---|---|
| `openspaced weather <city>` | looks the city up, prints what it found (name, region, country), turns the weather on |
| `openspaced weather auto` | weather of the city of the time zone |
| `openspaced weather off` | no more calls |
| `openspaced weather` | prints the place, the last reading and its age |

Without it, the sun and the seasons still work and the sky is clear.

The choice is saved in `~/.local/state/openspace/weather.json` (mode 600), so a new `./install.sh` keeps it. The running daemon picks up a change by itself.

What leaves the machine, to [Open-Meteo](https://open-meteo.com/) only:

- the city name, once, when the command runs
- the coordinates, rounded to 0.1 degree (about 10 km)
- the IP address, as with any request

Nothing about the sessions, the repos or the user. Open-Meteo says it keeps server logs, which can hold coordinates, for 90 days. The README says all of this.

Rules for the calls:

- The daemon calls, not the page. The content policy of the page does not change.
- One call every 15 minutes at most, and only while a page is open. The free limit is 10,000 a day.
- 5 s timeout, 64 KB at most, every field checked before use. No redirect followed.
- When a call fails, the last reading stays for 2 hours, then the sky is clear. Next try 15 minutes later.

The free API is for non-commercial use, with no key. Its terms do not name open source tools that each user runs. They do list private sites without ads or subscriptions, which is the closest case. The data is CC BY 4.0: a link to Open-Meteo must show next to it.

## 4. From the reading to the sky

One request, tried on 2026-12-25 with Berlin: `weather_code`, `cloud_cover`, `snow_depth`, `temperature_2m`, about 700 bytes.

| WMO code | Sky | Falls |
|---|---|---|
| 0, 1 | clear | |
| 2 | cloudy | |
| 3 | overcast (new) | |
| 45, 48 | fog (new): the far city fades | |
| 51 to 57, 61, 66, 80 | rain | light |
| 63, 65, 67, 81, 82 | rain | heavy |
| 71, 77, 85 | snow (new) | light |
| 73, 75, 86 | snow | heavy |
| 95 to 99 | storm, with the lightning of today | heavy |
| anything else | from `cloud_cover` | |

Snow on the ground does not depend on snow falling: from 1 cm of `snow_depth`, the roofs, the trees and the pavements are white. The roads stay dark, so the cars and the lights still read.

People take their umbrella in the rain and in the snow.

The HUD shows `Rennes 7° rain`, with the link to Open-Meteo.

## 5. The sun

Sunrise and sunset are worked out on the machine from the coordinates and the date. No network, so they are right without the weather too.

- Dawn: from 30 min before sunrise to 60 min after.
- Dusk: from 60 min before sunset to 30 min after.
- The sun and the moon cross the sky between the two real times.
- Where the sun does not rise or does not set that day, it is night or day for 24 hours.

The clock in the office stays the one of the machine, even when the place is in another time zone.

## 6. The seasons

By month: spring is March to May in the north, September to November in the south. Between the tropics there is no season and the trees stay green.

| | Trees | Firs |
|---|---|---|
| Spring | light green, one in three in pink blossom | green |
| Summer | the green of today | green |
| Autumn | orange, red and yellow | green |
| Winter | bare branches | green |

In the hall, from 1 December to 6 January: a decorated tree and a string of lights. It is only decoration and takes no seat.

## 7. In the code

- `daemon/place.ts`: time zone to coordinates, the saved choice.
- `daemon/meteo.ts`: the calls, the checks, the age of a reading. The clock and `fetch` are arguments.
- `shared/sun.ts`: sunrise and sunset. `shared/season.ts`: month and latitude to season. Both pure.
- `shared/wire.ts`: `Weather` becomes `{ place, lat, lon, reading }`. The current `daemon/weather.ts` goes.
- `web/daycycle.ts`: the bounds come from the sun of the day, not from constants.
- `web/weather.ts`, `web/sky.ts`: three new kinds, light or heavy, snowflakes.
- `web/city/props.ts`, `house.ts`, `ground.ts`: season and snow. Both go in the key of the still layers, so the city is drawn again only when they change.
- `?usage=` goes. `?weather=snow`, `?season=autumn` and `?date=2026-06-21` force the picture, next to `?time=`.

## 8. Checks

- Sun: against the sunrise and sunset of Open-Meteo for Berlin, Sydney, Quito and Tromso, in June and in December, within 5 minutes.
- Every WMO code gives a sky. A broken, late, too large or missing answer gives the last reading or a clear sky, never an error on the page.
- With the weather off, no request leaves: a test fails on any `fetch`.
- No request without an open page.
- A URL sent to the service holds the rounded coordinates and nothing else of the user.
- `scripts/perf.ts` against 0.13.1: snow and fog within the cost of the rain of today.
- Summer, clear, at noon: the same picture as 0.13.1, except the HUD.

## 9. Not in this version

- Wind, hail, the real phase of the moon.
- Holidays other than the tree of December.
- Finding the place from the IP address: one more service, and often wrong.
