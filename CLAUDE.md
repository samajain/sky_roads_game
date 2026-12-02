# Sky Runner

A 3D space-track runner built with Vite, TypeScript and Three.js. You fly a wedge ship down a 5-lane floating track: dodge gaps, ride boost pads, launch over chasms and land on the goal pad.

## Commands
- `npm install`: install dependencies
- `npm run dev`: start the Vite dev server (http://localhost:5173)
- `npm run typecheck`: run `tsc --noEmit`
- `npm run build`: type-check and build into `dist/`

## File structure
```
index.html        page shell; mounts #app and loads src/main.ts
src/main.ts       renderer, scene and backdrop, keyboard input, 120 Hz fixed-step loop, chase camera, restart
src/physics.ts    DEFAULT_TUNING / live `tuning`, AABB helpers, stepShip() (speed, steering, jump, gravity, collision, tile effects)
src/track.ts      TILE codes, LEVEL grid, tile meshes and textures, tile queries, crumble timers, reset
src/ship.ts       ShipState, SHIP_SIZE (collision box), wedge mesh, engine flame and glow, sync()
src/hud.ts        speed, distance bar, timer, status messages, debug panel (H) with live tuning sliders
src/style.css     retro neon HUD styles and scanline overlay
```
Dependencies flow `main → physics/track/ship/hud` and `physics → track, ship`. `track.ts` imports only a *type* from physics, so there are no runtime cycles. Keep it that way.

## Coordinates
- The ship drives toward **-z**. Row `r` covers z from `-r*TILE_LEN` to `-(r+1)*TILE_LEN`.
- Lane `l` (0..4) is centered at `x = (l - 2) * LANE_W`.
- Tile tops sit at `y = 0`, and slabs are `TILE_THICK` thick. Ship position is the **bottom-center** of its box.
- Constants in `track.ts`: `LANES = 5`, `LANE_W = 2`, `TILE_LEN = 4`, `TILE_THICK = 0.6`. Ship box (`SHIP_SIZE` in `ship.ts`): w 1.2 × h 0.5 × d 2.

## Tile codes (`TILE` in track.ts)
| Code | Name    | Behavior |
|------|---------|----------|
| 0    | VOID    | gap; fall through it |
| 1    | NORMAL  | plain platform |
| 2    | BOOST   | sets `boost = max(boost, boostAdd)`; the bonus decays at `boostDecay` |
| 3    | LAUNCH  | touching it sets `vy = launchImpulse` (an automatic high jump) |
| 4    | CRUMBLE | first touch starts a timer; it shakes, then becomes non-solid and drops after `crumbleDelay` s |
| 5    | GOAL    | landing on it wins the run |

### Editing the level
`LEVEL_SRC` in `track.ts` is an array of 5-character strings, one per row, starting from row 0. It is parsed into `LEVEL: number[][]`. Progress is measured to the first row that contains a `5`. Rules of thumb at default tuning:
- A plain jump covers about 12 units (3 rows) at cruise, so a 1–2 row gap is fair.
- A launch pad covers about 21 units at cruise, so use a gap of 4 rows or fewer. The ship launches as soon as its nose touches the pad.
- To cross a crumble tile the ship needs about (TILE_LEN + ship length) / speed < 0.4 s, so at cruise speed you get across and at min speed you don't.

## Tuning constants (`DEFAULT_TUNING` in physics.ts)
| Key | Default | Meaning |
|-----|---------|---------|
| gravity | 30 | downward acceleration (u/s²) |
| jumpImpulse | 10 | vy from Space while grounded (hold Space to auto-jump on landing) |
| launchImpulse | 18 | vy from a launch pad |
| minSpeed | 6 | target speed while braking (S/↓) |
| cruiseSpeed | 18 | target speed with no throttle input (the "Forward speed" slider) |
| maxSpeed | 35 | target speed while accelerating (W/↑) |
| accel / brake | 15 / 25 | rate (u/s²) of approaching the target speed upward / downward |
| steerSpeed | 9 | max lateral speed |
| steerResponse | 12 | lateral easing rate (higher = snappier) |
| boostAdd / boostDecay | 15 / 6 | boost-pad bonus speed and its decay rate |
| crumbleDelay | 0.4 | seconds from first touch until a crumble tile drops |
| deathY | -15 | falling below this height restarts the run |

`tuning` is the live mutable copy. The debug panel (H) writes to it directly, and **Reset defaults** restores `DEFAULT_TUNING`. Slider changes are not saved: to keep a value, copy it into `DEFAULT_TUNING`.

Other constants: `FIXED_DT = 1/120` and `CRASH_RESTART_DELAY = 1` s in `main.ts`, and `LAND_EPS = 0.05` and `LIP_EPS = 0.2` landing tolerances in `physics.ts`.

## Collision model
`stepShip` moves the ship, then queries `track.tilesOverlappingXZ(shipBox)`. For each tile it also overlaps in y:
- If the ship's previous bottom was at or above the top (or it is within `LIP_EPS` and falling), it **lands**: y snaps to the top, it becomes grounded, and the tile effect applies.
- Otherwise it has hit a side or front face, and the status becomes **crashed**.

Falling below `deathY` sets the status to **fell**, and `main.ts` restarts immediately. A crash restarts after 1 s, and **R** restarts at any time.

## Controls
A/D or ←/→ steer · W/S or ↑/↓ throttle and brake · Space jump · R restart · H debug panel
