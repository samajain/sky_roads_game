# Sky Runner

A retro, early-90s-DOS-style 3D space-track runner built with Vite, TypeScript and Three.js. You fly a wedge ship down a 5-lane floating track through six sectors, each with its own space backdrop: dodge gaps, ride boost pads, launch over chasms and land on the goal pad.

## Commands
- `npm install`: install dependencies
- `npm run dev`: start the Vite dev server (http://localhost:5173)
- `npm run typecheck`: run `tsc --noEmit`
- `npm run build`: type-check and build into `dist/`

Node was installed as a standalone binary in `~/.local/node`, so you may need `export PATH=$HOME/.local/node/bin:$PATH` first.

## File structure
```
index.html          page shell; mounts #app and loads src/main.ts
src/main.ts         retro renderer + scene, level loading, keyboard input, 120 Hz fixed-step loop, chase camera, restart
src/physics.ts      DEFAULT_TUNING / live `tuning`, AABB helpers, stepShip() (speed, steering, jump, gravity, collision, tile effects)
src/track.ts        TILE codes, lane/row geometry, pixel-art tile textures, tile queries, crumble timers, endless streaming, reset/dispose
src/levels.ts       LEVELS: name, backdrop id, palette, grid and difficulty (speed/crumble) for each sector; sector 7 is endless
src/endless.ts      EndlessGenerator (fair pattern library + safe padding) and endlessSpeed() ramp for the endless sector
src/backdrops.ts    per-level space scenery (gas giant, nebula, pulsar, supernova, black hole, galaxy)
src/ship.ts         ShipState, SHIP_SIZE (collision box), sleek low-poly ship mesh (lathe fuselage, canopy, swept wings, dorsal fin, 3 nozzles), blob shadow, sync()
src/hud.ts          low-res canvas HUD (spaceship cockpit: canopy frame, console, CRT screens, speed dial, radar) + DOM debug panel (H)
src/audio.ts        GameAudio: Web Audio 8-bit sound effects (jump, launch, land, boost, accelerate, decelerate, crash, fall, win, warp), M mutes
src/warp.ts         WarpStreaks: star-streak tunnel around the camera during takeoff
src/touch.ts        TouchControls: multi-touch tracking over the HUD's cockpit buttons (held set + press callback)
src/pixelfont.ts    5x7 bitmap font: drawText() / textWidth()
src/retro.ts        RetroRenderer: low-res render target -> Bayer-dither color quantize -> pixelated upscale
src/style.css       pixelated canvas scaling, DOS-style debug dialog
```
Dependencies flow `main → everything` (including `audio`, which imports nothing), `physics → track, ship` and `hud → physics, retro, pixelfont`. `track`, `levels` and `backdrops` import only *types* from each other and from physics, so there are no runtime cycles. Keep it that way.

## Retro look (retro.ts, hud.ts)
- The scene renders into a `pixelHeight`-tall render target (default 360; width follows the window aspect). A post shader converts to sRGB, quantizes each channel to `colorLevels` (default 12) with a 4×4 Bayer ordered dither scaled by `dither` (default 0.6), and draws at that size. For the full DOS look use 240 / 6 / 1. CSS `image-rendering: pixelated` stretches it to the window.
- The HUD is a second canvas at its own fixed resolution (`HUD_HEIGHT` = 300 in hud.ts), drawn every frame with `pixelfont.ts`. It frames the view as a cockpit: a canopy bar (sector name) and window pillars, plus a dashboard whose center console sits 44 px tall and whose wings rise to 76 px at the edges. The static frame is drawn once per resize into an offscreen canvas (`buildFrame`). The dynamic parts are a speed dial, three CRT screens with scanlines (SPD/ALT, NAV progress + oscilloscope, TIME/TRY/lights), a radar sweep and blinking LED rows. Keep the center console low so the ship stays visible. Center messages use colour cycling.
- Tiles use `MeshBasicMaterial` (unlit, flat colours) with 16×32 pixel-art top textures (`NearestFilter`), darker sides and a lighter front face. Normal tiles alternate shades per row and use a 5-step colour ramp (lighter down the middle), a bevel and a stepped pixel shine streak (`shine()`), so they look polished but stay retro. Avoid lit or reflective materials and smooth filtering, which make the tiles look modern.
- Fog uses the level's `sky` colour (near 40, far 170) so the track fades in from the distance. Backdrops are not fogged.

## Levels (levels.ts)
| # | Name | Backdrop |
|---|------|----------|
| 1 | ORBIT STATION | ringed gas giant, moon, sun |
| 2 | NEBULA DRIFT | emission nebula clouds, red planet |
| 3 | PULSAR RUN | pulsar with sweeping beams that flash when facing you |
| 4 | SUPERNOVA | looping explosion: flash, shock shells, debris |
| 5 | EVENT HORIZON | black hole, accretion disk with doppler brightening, lensed halo, photon ring |
| 6 | GALACTIC CORE | spiral galaxy, orbiting binary star |
| 7 | COMET TRAIL | comet with stretched-sprite tails, icy planet |
| 8 | ASTEROID BELT | ~70 tumbling low-poly rocks (lit Phong), dusty sun |
| 9 | WORMHOLE | ring sprites rushing outward from a bright throat |
| 10 | QUASAR | bright core, accretion disk, twin jets (beam shader), host galaxy glow |
| 11 | INFINITY LOOP | endless: cycles through backdrops 1–10 every `ZONE_ROWS` (120) rows |

A level is `{ name, backdrop, palette: { sky, tileA, tileB, side }, grid, speed?, crumble?, endless? }`.

**Difficulty ramp:** `speed` multiplies min/cruise/max speed through `levelMods.speed` (physics.ts), and `crumble` multiplies `crumbleDelay`. Sectors 1–10 go from 1.0/1.0 to 1.36/0.7. Re-check the jump and launch rules below when raising them.

**Endless sector:** `Track.stream()` generates `STREAM_AHEAD` rows ahead of the ship and removes rows `STREAM_BEHIND` behind it. Each restart builds a fresh random track. `EndlessGenerator` chains hand-checked patterns, separated by ≥4 full-width safe rows: a jump covers about 4 rows at ×1.3, so less padding makes back-to-back gaps unfair. Harder patterns unlock as difficulty rises over `ENDLESS_RAMP_ROWS` (450). Speed ramps from ×1.0 to ×1.3 via `endlessSpeed()`. A crash or fall shows GAME OVER with distance and the session best. Grids are written as 5-character strings using `rep(row, n)` and parsed into `number[][]`. Row 0 is the start. Progress is measured to the first row containing a `5`. Special tiles (boost, launch, crumble, goal) use fixed colors (`SPECIAL` in track.ts) so they read the same in every sector.

### Backdrops (backdrops.ts)
Each builder returns `{ group, update(time, camera), dispose() }` and adds a `skyDome()` (radius 990, BackSide): a procedural FBM nebula with three colours concentrated along a band, dark dust lanes, and a fade to the level's `sky` colour below the horizon so the fogged track blends in. Use `strength` to tame washed-out skies. `update` copies the camera position onto the group, so scenery sits about 600–1000 units away and never gets closer, like a skybox. Everything uses `fog: false`. Scenery should sit at roughly y 100–350 and z ≈ -850 to be visible above the track. Builders use a seeded `rng()` so they're deterministic. To add a backdrop, write a builder, add its id to `BackdropId` and `BUILDERS`, and reference it from a level.

### Level-design rules of thumb (default tuning)
- A plain jump covers about 12 units (3 rows) at cruise speed, so a 1–2 row gap is fair. At max speed (W) it covers about 23 units, and with a boost about 22.
- A launch pad covers about 21 units at cruise and about 42 at max speed, so the landing zone should be long. The ship launches as soon as its nose touches the pad.
- To cross a crumble tile the ship needs about (TILE_LEN + ship length) / speed < 0.4 s, so at cruise speed you get across and at min speed you don't.
- Give the player at least 2–3 rows to change lanes before a lane-restricted row (launch pads, tightropes).

## Tile codes (`TILE` in track.ts)
| Code | Name    | Behavior |
|------|---------|----------|
| 0    | VOID    | gap; fall through it |
| 1    | NORMAL  | plain platform |
| 2    | BOOST   | sets `boost = max(boost, boostAdd)`; the bonus decays at `boostDecay` |
| 3    | LAUNCH  | touching it sets `vy = launchImpulse` (an automatic high jump) |
| 4    | CRUMBLE | first touch starts a timer; it shakes, then becomes non-solid and drops after `crumbleDelay` s |
| 5    | GOAL    | landing on it wins the sector |

## Coordinates
- The ship drives toward **-z**. Row `r` covers z from `-r*TILE_LEN` to `-(r+1)*TILE_LEN`. Lane `l` (0..4) is centered at `x = (l - 2) * LANE_W`.
- Tile tops sit at `y = 0`, and slabs are `TILE_THICK` thick. Ship position is the **bottom-center** of its box.
- Constants: `LANES = 5`, `LANE_W = 2`, `TILE_LEN = 4`, `TILE_THICK = 0.6`. Ship box (`SHIP_SIZE`): w 1.2 × h 0.5 × d 2.

## Tuning constants
`DEFAULT_TUNING` (physics.ts):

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

`DEFAULT_RETRO` (retro.ts): `pixelHeight` 360, `colorLevels` 12, `dither` 0.6.

`tuning` and `retroSettings` are the live mutable copies. The debug panel (H) writes to them directly, and **Reset defaults** restores both. Slider changes are not saved: to keep a value, copy it into the defaults.

Other constants: `ZONE_ROWS = 120`, `FIXED_DT = 1/120`, `CRASH_RESTART_DELAY = 1` s, `WARP_TIME = 3.2` s and `FOG_NEAR`/`FOG_FAR` in `main.ts`, and `LAND_EPS = 0.05` and `LIP_EPS = 0.2` landing tolerances in `physics.ts`.

## Goal: dock or warp
Touching a goal tile sets status **won**, but the ship stays under player control (steer, throttle; no jumping). Braking (S) aims for speed 0 and also bleeds off boost at the `brake` rate.
- **Dock:** stop on the pad (speed < 0.5) and Space/Enter loads the next sector. At cruise speed this takes about 0.7 s, but at max speed plus boost you can't stop within a 3-row pad.
- **Warp:** if the ship runs off the end of the track (`z < -rows*TILE_LEN`) or drops below y -1 while won, status becomes **warp**. `stepShip` ignores warp, and `stepWarp()` in main.ts scripts the climb and acceleration. The camera holds back and widens its FOV, `WarpStreaks` fade in, the HUD shows WARP DRIVE ENGAGED and fades to white, and after `WARP_TIME` (3.2 s) the next sector loads. The white flash then fades out over it.

## Pause
`paused` in main.ts: P or Esc toggles it while playing, and window blur sets it. While paused the fixed-step accumulator is zeroed, so physics, `simTime` and animations freeze. The scene still renders and the HUD shows PAUSED. `restart()` (including a level change) clears it.

## Collision model
`stepShip` moves the ship, then queries `track.tilesOverlappingXZ(shipBox)`. For each tile it also overlaps in y:
- If the ship's previous bottom was at or above the top (or it is within `LIP_EPS` and falling), it **lands**: y snaps to the top, it becomes grounded, and the tile effect applies.
- Otherwise it has hit a side or front face, and the status becomes **crashed**.

Falling below `deathY` sets the status to **fell**, and `main.ts` restarts immediately. A crash restarts after 1 s, and **R** restarts at any time. After docking on a goal, Space or Enter loads the next sector, wrapping to 1 after the last. Overrunning the goal warps to the next sector automatically (see above).

## Mobile (touch.ts, hud.ts, retro.ts, main.ts)
- `Hud.resize(vw, vh)` picks its own resolution. In landscape the HUD is 200–300 lines tall (`HUD_HEIGHT` cap; fewer on small screens so text stays readable). In portrait it is 320 wide with a tall console (`geo.console` = 30% of height) holding the three CRTs and the touch buttons. Cockpit proportions live in `Geometry` (`geo`).
- Touch buttons (`Layout.buttons`) are drawn by the HUD and hit-tested by `hud.hitButton()`. Landscape has thumb pads over the lower view corners, plus pause/SND in the canopy corners. Portrait has the buttons in the console. They are shown when the device has a coarse pointer, after the first touch, or with `?touch=1`.
- Keyboard and touch share `press(id)` in main.ts for one-shot actions. Held buttons feed `readInput()`. The first touch also requests fullscreen (Android).
- Portrait 3D view: `retroSettings.pixelHeight` sets the short side. The camera sits higher and further back with a wider FOV (84), and `camera.setViewOffset` shifts the picture up by `hud.viewShift` so the ship sits above the console.
- index.html and style.css disable zoom, scrolling, pull-to-refresh and long-press callouts.
- To preview both phone layouts on desktop, use `.shots/phone.html` (gitignored; iframes at 390×844 and 844×390 with `?touch=1`). Desktop Chrome can't make a window narrower than about 500 px.

## Audio (audio.ts)
All sounds are synthesized (oscillators + a noise buffer); there are no asset files. Background music is optional and off by default. **B** cycles `MUSIC_STYLES`: OFF, DEEP DRONE (continuous detuned saws, slow filter LFO), PULSAR PULSE (one-note eighths), STAR ARP (slow single-chord arpeggio), SONAR (pings over noise wind). The choice is saved in localStorage (`skyrunner.music`). Music goes through its own bus with a long echo, and stepped styles use a 50 ms look-ahead scheduler. The context is created and resumed on any user gesture (`unlock()` on keydown/keyup/pointer/click/touch), which also plays a silent primer buffer. The cockpit SND light is lit only while the context is actually running and not muted. `main.ts` triggers cues from state changes in `fixedStep`: a vy jump → jump or launch, landing after falling → land, a boost increase → boost, and status changes → crash, fall or win. Pressing W/↑ or S/↓ (not key repeat) plays accelerate/decelerate from the keydown handler.

## Controls
Touch: ◀ ▶ steer · THR/BRK · JUMP (hold to hop; tap to go to the next sector when docked) · II pause · SND mute

Keyboard: A/D or ←/→ steer · W/S or ↑/↓ throttle and brake · Space jump · P/Esc pause · R restart · M mute · B cycle music · H debug panel · 1–9, 0 (=10), − (=11) jump to sector · N next sector · on the goal: S to dock then Space/Enter → next sector, or fly off the end to warp

## Gotchas
- The frame `dt` is clamped to ≥ 0: the first rAF timestamp can be earlier than the `performance.now()` taken at startup. A negative dt once made the white warp flash grow and froze the clock.
- Headless Chrome screenshots work. Its audio clock barely advances under `--virtual-time-budget`, so test sound in a real browser.
