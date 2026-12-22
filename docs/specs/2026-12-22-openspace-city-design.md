# openspace: the city around the building

Follows `2026-12-22-openspace-building-outside-design.md` and ships in the same version, 0.9.0. The first live look at that work showed that the building does not sit in its city: the skyline is a flat front view behind an isometric scene, its buildings share no scale with ours, and the blocks across the street are 9 to 14 px high and read as low walls.

This project replaces the backdrop with a real isometric city, at the scale of the building. It replaces sections 1 (layers), 2 (sky and city) and 4 (street, fixed part and lanes) of the first spec. The facade, the holds, the construction and the movers do not change.

## 1. Reference

The look is settled by five mockups (hall, floor 3 and floor 7 by day, hall and floor 7 by night) and by their generator, `city.js`: 528 lines, no dependency, drawn with the projection of the room (`x = ox + (gx - gy) * 12`, `y = oy + (gx + gy) * 6 - z`), a 52 px floor, the ground at z = -6 and the night factors of `web/daycycle.ts`. The work is a port of that file to TypeScript, not a new design.

- The port is first made faithful, then adapted. In a throwaway script, the ported layers are compared with those of `city.js` at the size of the mockups, by day and by night, before any adaptation. A difference is explained or fixed.
- The generator and the mockups are not committed. Only the ported code is.

## 2. One world, moved as a whole

Going up one floor moves everything outside by 52 px and changes nothing else in the picture: the haze depends on the distance on the ground, not on the height of the viewer. So the city is drawn **once**, in a canvas taller than the page, and a floor change only moves that canvas.

Layers, back to front:

1. `#sky`: gradient, sun, moon, stars and clouds, as today, without its flat skyline.
2. `#horizon`: faint isometric prisms lost in the haze, where the city ends. They move 26 px per floor, half as fast as the city.
3. `#city`: the ground, the neighbouring buildings and everything that stands behind or beside our building.
4. `#life`: the passers-by and the cars (it replaces `#street`).
5. `#room-wrap`: the facade, then the room, as today. The facade layer no longer draws a street.
6. `#front`: what stands on the camera side of the street, a square, a car park, a single-storey shop, trees and lamps.
7. Rain, HUD and mini building, as today.

- Layers 2, 3, 4 and 6 are outside `#room-wrap`, `aria-hidden`, with `pointer-events: none`. Clicks keep going to `#room`.
- They share the integer scale and the origin of the room, so the pavement of the city meets the foot of the facade to the pixel.
- `#horizon`, `#city` and `#front` are redrawn on a light change, a resize, or when the building gets taller than the canvas allows for. A floor change never redraws them.

### Moving between floors

- On a floor change with a slide, the city moves from its old offset to the new one with a CSS transform over `SLIDE_MS`. A jump of several floors is one move over the same time. A second change during a slide starts from where the city is.
- The room and the facade must move the same way as the city. When you go up the world sinks, so the new floor now comes from **above** by one floor (52 px) and settles, and from below when you go down. This reverses the direction of today's slide and replaces its 14 %.
- The fade applies to the room only. The facade stays opaque, otherwise the city would show through our own building.
- The facade reaches one floor plus a margin under the page, so the slide shows no gap.
- Without a slide (renumber, `load()`, reduced motion) every offset is set at once.

## 3. The plan of the city

- The authored plan is that of `city.js`: thirteen buildings of 2 to 9 floors in six styles (brick, slate, cream, sage, pink, concrete), four roofs (technical, water tank, aerials and solar panels, garden), shops at street level, trees, lamps, crossings.
- **The camera side stays low.** Nothing in front of the building is higher than a tree or a single-storey shop, on any page size.
- **Large pages.** The authored plan covers the 500 by 332 px view of the mockups. Beyond it the streets go on with the same spacing and the blocks are filled by a generator seeded on the position of the block: same styles, same roofs, low things only on the camera side. The picture has no empty edge up to a 2560 by 1440 page at scale 2.
- **Far away** the ground fades into the haze and ends in a dithered edge, over the horizon and the sky.
- The plan is fixed: same city for every user, every day and every reload. It is not linked to sessions or repos.
- Shop signs use `web/font.ts`. The names are generic trades, never brands.

## 4. Light

`city.js` knows day and night only. The page has a continuous light, so the port takes the `Light` of `web/daycycle.ts`:

- every pixel is multiplied by `light.mul`, except the ones that glow (lit windows, signs, lamps, shop windows);
- glowing pixels appear as `light.night` grows, so windows and lamps come on gradually at dusk;
- the haze takes the colour of the bottom of the sky, so it is orange at dusk;
- the share of lit windows in the neighbours follows the hour: many in the evening, few at 3 am. Which windows are lit is a fixed draw, so raising the share only adds windows;
- by day no neighbour window is lit, so our own lit windows stay the ones that catch the eye.

With the hall or a low floor shown, hardly any sky is left on the page. The time of day then reads from the light and the weather from the rain. This is accepted, as in the mockups.

## 5. Street life

- The passers-by and the cars stay a pure function of the real time, with the same densities by hour, umbrellas and headlights.
- They now use the four streets around the building: the two in front, as today, and the two behind it. The lanes come from the road profile of the city.
- The new car (about 2.9 cells long) replaces the three current models everywhere, in the existing colours. Its lights show the red end or the white end depending on the way it drives.
- The parked cars of the mockups that stand on those four streets are removed, since real ones drive there. Cars parked elsewhere stay.
- `#life` lies over `#city`, so the lanes of the back streets run on the camera side of the trees and lamps of their pavement. Nobody walks across a trunk.
- Walkers and cars enter and leave at the edge of the page or behind a building, never in the open.
- The layer ticks only while one of the four streets is on the page. With reduced motion it is empty and the city is still.

## 6. What goes away

`skyline`, `cityDrop`, `CityDrop` and `groundLine` in `web/sky.ts`; `drawStreet`, `streetFits`, `STREET_MIN` and the opposite blocks in `web/facade.ts`; the three car models in `web/street.ts`; the `#street` canvas. Their tests go or are rewritten. No dead code is left.

## 7. Cost

- Nothing in the city is drawn per frame, except `#life` at the existing 10 Hz.
- Drawing the three city layers takes less than 200 ms on a 1500 by 1000 page and less than 500 ms on 2560 by 1440, measured in the browser. If it takes more, the work is split over several frames, and the old picture stays until the new one is ready.
- The canvases stay under 40 MB in total on the largest page.

## 8. Tests

- **Plan**: no two buildings overlap; no building stands on a road or on our plot; nothing higher than the limit on the camera side, generated blocks included; the same block always gives the same content.
- **Drawing**: same input, same picture; our plot stays free; the pavement meets the foot of the facade; no empty pixel on the largest page under the end of the city; day, dusk and night differ; the lit windows of 3 am are a subset of those of 9 pm.
- **Offsets**: one floor is 52 px for the city and 26 for the horizon; the slide of the room goes the same way as the city, both up and down; a renumber jumps.
- **Life**: same time, same street; the four streets are used; a car faces the way it drives; no lane crosses a tree, a lamp or a building.
- **Redraw**: a floor change does not redraw the city; a light change and a resize do.

## 9. Live check

On a throwaway daemon, never on port 7477, at 1500 by 1000, the five views of the mockups are captured and set side by side with them. Also: dusk, rain, a floor change caught halfway, a 2560 by 1440 page and a small one. The user sees these pictures before being asked to install.
