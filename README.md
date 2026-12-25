# Shooting Game

A simple shooting game project.

## اسکله‌ی آخر

A wave-survival first-person shooter in the browser, built with three.js. The interface is in Persian.

```bash
npm install
npm run dev      # play at the printed address
npm test         # simulation tests
npm run build    # dist/index.html, one self-contained file
```

| Input | Action |
|---|---|
| WASD / arrows, Shift, Space | move, sprint, jump |
| Left / right mouse | fire, aim |
| R, 1-3, Q or wheel | reload, pick weapon, next weapon |
| Esc or P | pause |

Phones and tablets get on-screen controls.

## Code

- `src/config.js`: every balance number (weapons, enemies, waves)
- `src/world.js`: arena layout, collision, rays, enemy flow field
- `src/game.js`: the simulation, with no rendering or DOM
- `src/view.js`: three.js scene, models, effects, quality levels
- `src/audio.js`: synthesised sound
- `src/main.js`: input, HUD, menus, frame pacing

## Performance

Static level geometry is merged to one mesh per material and each enemy part is one mesh. Frames are capped
(60 by default), nothing is rendered while paused, and the automatic quality setting lowers resolution, then
shadows, when frames run late. Open the page with `?test` to reach the game state at `window.__t`.
