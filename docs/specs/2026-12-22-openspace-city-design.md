# openspace: the city around the building

Follows `2026-12-22-openspace-building-outside-design.md` and ships in the same version, 0.9.0. The first live look at that work showed that the building does not sit in its city: the skyline is a flat front view behind an isometric scene, its buildings share no scale with ours, and the blocks across the street are 9 to 14 px high and read as low walls.

This project replaces the backdrop with a real isometric city, at the scale of the building. It replaces sections 1 (layers), 2 (sky and city) and 4 (street, fixed part and lanes) of the first spec. The facade, the holds, the construction and the movers do not change.

## 1. Reference

The look is settled by five mockups (hall, floor 3 and floor 7 by day, hall and floor 7 by night) and by their generator, `city.js`: 528 lines, no dependency, drawn with the projection of the room (`x = ox + (gx - gy) * 12`, `y = oy + (gx + gy) * 6 - z`), a 52 px floor, the ground at z = -6 and the night factors of `web/daycycle.ts`. The work is a port of that file to TypeScript, not a new design.

- The port is first made faithful, then adapted. In a throwaway script, the ported layers are compared with those of `city.js` at the size of the mockups, by day and by night, before any adaptation. A difference is explained or fixed.
- The generator and the mockups are not committed. Only the ported code is.

## 2. One world, moved as a whole

Going up one floor moves everything outside by 52 px and changes nothing else in the picture: the haze depends on the distance on the ground, not on the height of the viewer. Checked on `city.js`: the ground, the buildings and the front layer of floors 1, 3, 7 and 12 are those of floor 0 moved down, to the byte. So the city is drawn **once**, in a canvas taller than the page, and a floor change only moves that canvas.

Layers, back to front:

1. `#sky`: gradient, sun, moon, stars and clouds, as today, without its flat skyline.
2. `#horizon`: faint isometric prisms lost in the haze, where the city ends. They move 26 px per floor, half as fast as the city. They span the whole page and are filled down to the bottom of their canvas, so no sky shows between them and the ground, even from floor 12 and above.
3. `#city`: the ground, the neighbouring buildings and everything that stands behind or beside our building.
4. `#life`: the passers-by and the cars (it replaces `#street`).
5. `#room-wrap`: the facade, then the room, as today. The facade layer no longer draws a street.
6. `#front`: what stands on the camera side of the street, a square, a car park, a single-storey shop, trees and lamps.
7. The session tags and the bubbles (`#labels`): over `#front`, moving with the room.
8. Rain, HUD and mini building, as today.

- Layers 2, 3, 4 and 6 are outside `#room-wrap`, `aria-hidden`, with `pointer-events: none`. Clicks keep going to `#room`.
- They share the integer scale of the room and take their origin from its real place on the page, half pixels included, so the pavement meets the foot of the facade without a seam.
- **Canvas size**: the content of the plan stops about 610 px above the origin of the room, so the city canvas is never higher than the page plus about 600 px, whatever the number of floors (a daemon can have many). The number of floors never triggers a redraw.
- `#horizon`, `#city` and `#front` are redrawn only when their key changes: the light step, the weather, the step of lit windows (section 4) and the size of the page. The key is a pure function, so it can be tested.

### Moving between floors

- **One offset drives everything.** A pure object holds the distance left between the picture and the shown floor, in floors. The city, the front, the facade, the room, the tags and the life move by 52 px times that distance, the horizon by 26. It goes to zero over `SLIDE_MS`. The foot of the building therefore never leaves its pavement.
- A jump of several floors is one move of the whole distance over the same time. A change during a slide starts from the current position, for every layer.
- When you go up the world sinks, so the new floor now comes from **above** and settles, and from below when you go down. This reverses the direction of today's slide and replaces its 14 %.
- **No more fade.** The room is our building: at half opacity the city would show through its walls and its floor. The floor you leave is replaced at once by the new one, at the place the move starts from.
- During a slide the facade is drawn far enough under the page to cover the distance to travel, so no gap shows.
- Without a slide (renumber, `load()`, reduced motion) the distance is zero at once.

## 3. The plan of the city

- The authored plan is that of `city.js`: thirteen buildings of 2 to 9 floors in six styles (brick, slate, cream, sage, pink, concrete), four roofs (technical, water tank, aerials and solar panels, garden), shops at street level, trees, lamps, crossings.
- **The camera side stays low.** Nothing in front of the building is higher than a tree or a single-storey shop, on any page size.
- **Large pages.** `fitScale` keeps the scale between 2 and 4, so the largest page to fill is about 1280 by 720 native pixels. The authored plan covers 500 by 332. Beyond it:
  - the streets go on every 24 cells on every side, the camera side included (the generator stops there after the first street);
  - the blocks behind and beside are filled by a generator seeded on the position of the block, with the same styles and roofs;
  - the blocks of the camera side hold only squares, car parks, sports grounds and single-storey shops;
  - only the four streets around our building have life. The others may have parked cars.
- **Far away** the ground fades into the haze and ends in a dithered edge, over the horizon and the sky.
- The plan is fixed: same city for every user, every day and every reload. It is not linked to sessions or repos.
- Every intersection of the grid has its four pedestrian crossings, each drawn whole.
- Shop signs use `web/font.ts`. The names are generic trades, never brands.

## 4. Light

`city.js` knows day and night only. The page has a continuous light, so the port takes the `Light` of `web/daycycle.ts`:

- every pixel is multiplied by `light.mul`, except the glow;
- **the glow is blended**: a pixel that glows (lit window, shop window, sign, lamp, pool of light on the ground, skylight, door) goes from its day colour to its glowing colour as `light.night` goes from 0.15 to 0.5. Lamps are mostly on at dusk and barely visible at dawn. Lowered shop shutters appear above 0.7, so at night only;
- the haze takes the colour of the bottom of the sky, weather included, so it is orange at dusk and grey under a storm. The comparison with `city.js` is made with its own haze colours, before this change;
- the share of lit windows in the neighbours follows the hour, in steps of half an hour: many in the evening, few at 3 am. The step is part of the redraw key, so a page left open all night follows. Which windows are lit is a fixed draw, so raising the share only adds windows;
- by day no neighbour window is lit, so our own lit windows stay the ones that catch the eye.

With the hall or a low floor shown, hardly any sky is left on the page. The time of day then reads from the light and the weather from the rain. This is accepted, as in the mockups.

## 5. Street life

- The passers-by and the cars stay a pure function of the real time, with the same densities by hour, umbrellas and headlights.
- They now use the four streets around the building: the two in front, as today, and the two behind it. Each street is straight and goes through the crossings: the current turn at the corner goes. The density is that of today per length of street, on each of the four.
- **Hidden by buildings.** On the back streets a car can pass behind a neighbour. The city drawing keeps, for each pixel, which building, tree or lamp covers it. A pixel of a walker or a car is drawn only where nothing that stands in front of it covers the place.
- The lanes have a fixed length, longer than the largest page and than the end of the city in the haze. Walkers and cars enter and leave there, never in the open, and the state does not depend on the size of the page. Far ones take the haze of their place.
- The new car (about 2.9 cells long) replaces the three current models everywhere, in the existing colours. Its lights show the red end or the white end depending on the way it drives. The same drawing serves the parked cars of the city and the moving ones.
- The parked cars of the mockups that stand on those four streets are removed, since real ones drive there. Cars parked elsewhere stay.
- The four intersections around the building have traffic lights (`web/city/signals.ts`): a 30 s cycle of the real clock (10 s green, 2 s amber, 3 s all red, then the other way), shifted from one intersection to the next. Each has, for each of the two streets, a mast on the pavement and an arm that hangs a head over one of the lanes that must stop, high enough for a car to pass under. They are drawn in the life canvas: the masts sorted by their footprint and hidden like the cars, the arms and heads over all that moves.
- A car stops before the crossing at red, and at amber unless it is at the line. It queues behind the car ahead, starts after it, and only goes in if it is out before the other way gets green. A lane has one speed. Walkers wait at the kerb and start only if they are over before the other way gets green.
- The street stays a pure function of the time (`web/city/traffic.ts`): a way is a straight line capped by stops. A queue clears in one green, so following a lane from a few minutes back gives the same result as following it for ever.
- The life canvas is as large as the page. It is drawn at the existing 10 Hz while one of the four streets is on the page, and at every frame during a slide, so it moves with the city. With reduced motion it is empty and the city is still.

## 6. What goes away

`skyline`, `cityDrop`, `CityDrop` and `groundLine` in `web/sky.ts`; `drawStreet`, `streetFits`, `STREET_MIN` and the opposite blocks in `web/facade.ts`; the three car models in `web/street.ts`; the `#street` canvas. Their tests go or are rewritten. No dead code is left.

## 7. Cost

Measured on `city.js`, authored plan only: about 85 ms for the three layers at 500 by 332 by night, about 440 ms at 1280 by 720, most of it the pools of light on the ground, computed for every pixel against every lamp.

- Nothing in the city is drawn per frame, except `#life`.
- The pools of light are found by ground cell, not by going through all the lamps, or the generated streets would take seconds.
- Targets, measured in the browser, generated blocks included: less than 200 ms at 500 by 332, less than 600 ms at 1280 by 720. If the large page takes more, the work is split over several frames and the old picture stays until the new one is ready.
- The drawing buffers are released once copied to their canvas. The canvases stay under 60 MB in total on the largest page.

## 8. Tests

- **Plan**: no two buildings overlap; no building stands on a road or on our plot; nothing higher than the limit on the camera side, generated blocks included; the same block always gives the same content.
- **Drawing**: same input, same picture; the pavement meets the foot of the facade; no empty pixel on a 1280 by 720 page under the end of the city, from the hall and from floor 12; day, dusk and night differ; the lit windows of 3 am are a subset of those of 9 pm.
- **Offsets** (pure): one floor is 52 px for the city, the room and the facade, and 26 for the horizon; up and down go opposite ways; a jump of three floors moves every layer by the same distance; a change during a slide does not jump; a renumber does.
- **Redraw key** (pure): it does not change with the shown floor; it changes with the light step, the weather, the window step and the size.
- **Life**: same time, same street, whatever the page size; the four streets are used; a car faces the way it drives; a car behind a building is hidden by it and a car in front of it is not.

## 9. Live check

On a throwaway daemon, never on port 7477, at 1500 by 1000, the five views of the mockups are captured and set side by side with them. Also: dusk, rain, a floor change caught halfway, a car passing behind a neighbour, floor 12, a page of 1280 by 720 native pixels and a small one. The user sees these pictures before being asked to install.
