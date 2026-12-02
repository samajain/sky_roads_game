// Entry point: retro renderer, scene, level loading, input, fixed-step loop, camera and restart.
import './style.css';
import * as THREE from 'three';
import { Track, laneX, rowZ, TILE_LEN } from './track';
import { LEVELS } from './levels';
import { createBackdrop, type Backdrop, type BackdropId } from './backdrops';
import { Ship, type ShipStatus } from './ship';
import { stepShip, tuning, levelMods, type InputState } from './physics';
import { endlessSpeed } from './endless';
import { Hud } from './hud';
import { TouchControls, type ButtonId } from './touch';
import { RetroRenderer } from './retro';
import { GameAudio } from './audio';
import { WarpStreaks } from './warp';

const FIXED_DT = 1 / 120;
const CRASH_RESTART_DELAY = 1; // seconds
const WARP_TIME = 3.2; // seconds of takeoff before the next sector loads
const ZONE_ROWS = 120; // endless sector: rows per backdrop zone
const FOG_NEAR = 40;
const FOG_FAR = 170;

// ---------- renderer / scene ----------
const app = document.querySelector<HTMLDivElement>('#app')!;
const retro = new RetroRenderer(app);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(66, 16 / 9, 0.1, 2000);

scene.add(new THREE.HemisphereLight(0xaab4ff, 0x302040, 1.6));
const sun = new THREE.DirectionalLight(0xffffff, 1.8);
sun.position.set(-5, 10, 6);
scene.add(sun);
// cool rim light from ahead so the ship's silhouette reads against dark space
const rim = new THREE.DirectionalLight(0x88aaff, 0.9);
rim.position.set(4, 3, -8);
scene.add(rim);

const ship = new Ship({ x: laneX(2), y: 0, z: rowZ(1) });
scene.add(ship.object, ship.shadow);

const warpFx = new WarpStreaks();
scene.add(warpFx.object);

const hud = new Hud(app);
const audio = new GameAudio();

// ---------- levels ----------
let levelIndex = 0;
let track!: Track;
let backdrop!: Backdrop;
let crumbleK = 1; // per-sector crumble-delay multiplier
let zone = -1; // endless sector: current backdrop zone
let zoneTime = 0; // seconds since the zone changed (for the "ENTERING" banner)
let bestDistance = 0; // endless sector: best distance this session

function setBackdrop(id: BackdropId, sky: number): void {
  if (backdrop) {
    scene.remove(backdrop.group);
    backdrop.dispose();
  }
  backdrop = createBackdrop(id);
  scene.add(backdrop.group);
  scene.background = new THREE.Color(sky);
  scene.fog = new THREE.Fog(sky, FOG_NEAR, FOG_FAR);
}

function loadLevel(i: number): void {
  levelIndex = ((i % LEVELS.length) + LEVELS.length) % LEVELS.length;
  const def = LEVELS[levelIndex];
  if (track) {
    scene.remove(track.group);
    track.dispose();
  }
  track = new Track(def);
  scene.add(track.group);
  levelMods.speed = def.speed ?? 1;
  crumbleK = def.crumble ?? 1;
  zone = def.endless ? 0 : -1;
  zoneTime = 99;
  setBackdrop(def.backdrop, def.palette.sky);
  attempt = 0;
  restart();
}

/** Endless sector: speed ramps with distance and the backdrop changes every ZONE_ROWS rows. */
function updateEndless(): void {
  if (!track.endless) return;
  const row = Math.max(0, Math.floor(-ship.state.z / TILE_LEN));
  const z = Math.floor(row / ZONE_ROWS) % (LEVELS.length - 1);
  if (z !== zone) {
    zone = z;
    zoneTime = 0;
    setBackdrop(LEVELS[z].backdrop, LEVELS[z].palette.sky);
  }
}

// ---------- input ----------
const keys = new Set<string>();
const PREVENT = new Set(['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);

window.addEventListener('keydown', (e) => {
  if (PREVENT.has(e.code)) e.preventDefault();
  keys.add(e.code);
  audio.unlock(); // browsers only allow sound after a user gesture
  if (e.repeat) return;
  if (e.code === 'Space' || e.code === 'Enter') press('jump');
  else if (e.code === 'KeyP' || e.code === 'Escape') press('pause');
  else if (e.code === 'KeyR') restart();
  else if (e.code === 'KeyW' || e.code === 'ArrowUp') press('thr');
  else if (e.code === 'KeyS' || e.code === 'ArrowDown') press('brk');
  else if (e.code === 'KeyH') hud.toggleDebug();
  else if (e.code === 'KeyM') press('snd');
  else if (e.code === 'KeyB') {
    audio.cycleMusic();
    musicTime = 0;
  }
  else if (e.code === 'KeyN') loadLevel(levelIndex + 1);
  else if (/^Digit[0-9]$/.test(e.code) || e.code === 'Minus') {
    // 1-9 -> sectors 1-9, 0 -> 10, '-' -> 11
    const n = e.code === 'Minus' ? 10 : e.code === 'Digit0' ? 9 : Number(e.code.slice(5)) - 1;
    if (n < LEVELS.length) loadLevel(n);
  }
});
window.addEventListener('keyup', (e) => keys.delete(e.code));

/** One-shot actions shared by the keyboard and the touch buttons. */
function press(id: ButtonId): void {
  const s = ship.state;
  if (id === 'jump') {
    if (s.status === 'won' && s.speed < 0.5 && statusTime > 0.6) loadLevel(levelIndex + 1);
  } else if (id === 'pause') {
    if (s.status === 'playing') paused = !paused;
  } else if (id === 'thr') {
    if (s.status === 'playing' && !paused) audio.accelerate();
  } else if (id === 'brk') {
    if (s.status === 'playing' && !paused) audio.decelerate();
  } else if (id === 'snd') audio.toggleMute();
}

// Touch: cockpit buttons drawn by the HUD. The first touch also tries fullscreen (Android) for immersion.
let triedFullscreen = false;
const touch = new TouchControls(
  (x, y) => hud.hitButton(x, y),
  (id) => {
    audio.unlock();
    if (!triedFullscreen) {
      triedFullscreen = true;
      document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }).catch(() => {});
    }
    press(id);
  },
);
// Unlock audio on any user gesture (browsers differ in which events count).
for (const ev of ['pointerdown', 'pointerup', 'click', 'touchend', 'keyup'] as const) window.addEventListener(ev, () => audio.unlock());
window.addEventListener('blur', () => {
  keys.clear();
  if (ship.state.status === 'playing') paused = true; // auto-pause when the tab loses focus
});

function readInput(): InputState {
  return {
    left: keys.has('KeyA') || keys.has('ArrowLeft') || touch.held.has('left'),
    right: keys.has('KeyD') || keys.has('ArrowRight') || touch.held.has('right'),
    throttle: keys.has('KeyW') || keys.has('ArrowUp') || touch.held.has('thr'),
    brake: keys.has('KeyS') || keys.has('ArrowDown') || touch.held.has('brk'),
    jump: keys.has('Space') || touch.held.has('jump'),
  };
}

// ---------- game state ----------
let simTime = 0;
let runTime = 0;
let attempt = 0;
let statusTime = 0;
let lastStatus: ShipStatus = 'playing';
let paused = false;
let musicTime = 99; // seconds since the music style changed (for the banner)
let flash = 0; // white screen flash at the end of a warp, fades out in the next sector
const warpCam = new THREE.Vector3(); // camera position when the warp started

function restart(): void {
  ship.reset();
  track.reset();
  runTime = 0;
  statusTime = 0;
  lastStatus = 'playing';
  attempt++;
  paused = false;
  if (track.endless) levelMods.speed = endlessSpeed(0);
  snapCamera();
}

function fixedStep(dt: number): void {
  const s = ship.state;
  const wasGrounded = s.grounded;
  const prevVy = s.vy;
  const prevBoost = s.boost;
  if (track.endless) {
    track.stream(s.z);
    if (s.status === 'playing') levelMods.speed = endlessSpeed(-s.z / TILE_LEN);
  }
  stepShip(s, readInput(), track, dt, simTime);
  track.update(dt, simTime, tuning.crumbleDelay * crumbleK, tuning.gravity);
  simTime += dt;
  if (s.status === 'playing') {
    runTime += dt;
    // Sound cues from state changes
    if (s.vy > prevVy + 3 && s.vy > 0) {
      if (s.vy > (tuning.jumpImpulse + tuning.launchImpulse) / 2) audio.launch();
      else audio.jump();
    } else if (!wasGrounded && s.grounded && prevVy < -4) audio.land(-prevVy / 15);
    if (s.boost > prevBoost + 1) audio.boost();
  }
  if (s.status !== lastStatus) {
    lastStatus = s.status;
    statusTime = 0;
    if (track.endless && (s.status === 'crashed' || s.status === 'fell')) bestDistance = Math.max(bestDistance, -s.z);
    if (s.status === 'crashed') audio.crash();
    else if (s.status === 'won') audio.win();
    else if (s.status === 'fell') audio.fall();
    else if (s.status === 'warp') {
      audio.warp();
      warpCam.copy(camera.position);
    }
  }

  // Overran the goal pad (off its end or side) without stopping: take off to interstellar space.
  if (s.status === 'won' && (s.z < -track.rows * TILE_LEN || s.y < -1)) s.status = 'warp';
  if (s.status === 'warp') stepWarp(dt);
  statusTime += dt;

  if (s.status === 'warp' && statusTime >= WARP_TIME) {
    loadLevel(levelIndex + 1);
    return;
  }
  // In the endless sector a fall also waits, so the distance stays on screen.
  if (s.status === 'fell' && !track.endless) restart();
  else if (s.status === 'fell' && statusTime >= CRASH_RESTART_DELAY * 1.5) restart();
  else if (s.status === 'crashed' && statusTime >= CRASH_RESTART_DELAY) restart();
}

/** Scripted takeoff: climb, pitch up and accelerate away from the camera. */
function stepWarp(dt: number): void {
  const s = ship.state;
  const t = statusTime;
  s.vx *= Math.exp(-3 * dt);
  s.x += s.vx * dt;
  s.speed = Math.min(s.speed + (30 + 260 * t) * dt, 900);
  s.vy = Math.min(s.vy + (8 + 40 * t) * dt, 120);
  s.y += s.vy * dt;
  s.z -= (s.speed + s.boost) * dt;
  s.grounded = false;
}

/** Top of the solid tile directly under the ship's center, or null over a gap. */
function groundUnderShip(): number | null {
  const s = ship.state;
  const probe = { minX: s.x - 0.05, maxX: s.x + 0.05, minY: 0, maxY: 0, minZ: s.z - 0.05, maxZ: s.z + 0.05 };
  const tiles = track.tilesOverlappingXZ(probe);
  return tiles.length ? Math.max(...tiles.map((t) => t.box.maxY)) : null;
}

// ---------- camera ----------
const camPos = new THREE.Vector3();
const camLook = new THREE.Vector3();

/** Portrait screens: the camera sits higher and further back with a wider lens so the whole track fits. */
const isPortrait = () => retro.height > retro.width;

function cameraTargets(): void {
  const s = ship.state;
  const y = Math.max(s.y, -4);
  if (isPortrait()) {
    camPos.set(s.x * 0.5, y + 4.2, s.z + 10);
    camLook.set(s.x * 0.7, y, s.z - 10);
  } else {
    camPos.set(s.x * 0.6, y + 2.6, s.z + 6.4);
    camLook.set(s.x * 0.8, y + 0.4, s.z - 8);
  }
}

function snapCamera(): void {
  cameraTargets();
  camera.position.copy(camPos);
  camera.lookAt(camLook);
}

function updateCamera(dt: number): void {
  const s = ship.state;
  if (s.status === 'warp') {
    // Hold back and watch the ship rocket away into the sky, widening the view.
    const t = statusTime;
    camPos.copy(warpCam).add(new THREE.Vector3(0, t * 1.5, -t * 6));
    camera.position.lerp(camPos, 1 - Math.exp(-4 * dt));
    camera.lookAt(s.x, s.y + 0.3, s.z);
    camera.fov = (isPortrait() ? 88 : 70) + 45 * THREE.MathUtils.smoothstep(t, 0.6, 2.4);
    camera.updateProjectionMatrix();
    return;
  }
  cameraTargets();
  camera.position.lerp(camPos, 1 - Math.exp(-8 * dt));
  camera.lookAt(camLook);
  const speedFrac = THREE.MathUtils.clamp((s.speed + s.boost) / Math.max(tuning.maxSpeed, 1), 0, 1.4);
  const fov = (isPortrait() ? 84 : 64) + 12 * speedFrac;
  if (Math.abs(camera.fov - fov) > 0.05) {
    camera.fov += (fov - camera.fov) * Math.min(1, 4 * dt);
    camera.updateProjectionMatrix();
  }
}

// ---------- loop ----------
// ?level=N starts at sector N (1-based); handy for testing backdrops.
loadLevel(Math.max(0, (Number(new URLSearchParams(location.search).get('level')) || 1) - 1));

let last = performance.now();
let acc = 0;
let fps = 60;

function frame(now: number): void {
  const dt = Math.min(Math.max((now - last) / 1000, 0), 0.1); // first rAF time can precede `last`
  last = now;
  if (dt > 0) fps += (1 / dt - fps) * 0.05;

  if (retro.syncSize()) {
    camera.aspect = retro.width / retro.height;
    hud.resize(window.innerWidth, window.innerHeight);
    // Portrait: shift the picture up so the ship sits above the tall cockpit console.
    const shift = hud.viewShift;
    if (shift > 0) camera.setViewOffset(retro.width, retro.height, 0, Math.round(shift * retro.height), retro.width, retro.height);
    else camera.clearViewOffset();
    camera.updateProjectionMatrix();
    snapCamera();
  }

  acc = paused ? 0 : acc + dt;
  while (acc >= FIXED_DT) {
    fixedStep(FIXED_DT);
    acc -= FIXED_DT;
  }

  musicTime += dt;
  if (!paused) {
    updateEndless();
    zoneTime += dt;
  }
  ship.sync(simTime, groundUnderShip());
  track.animate(simTime);
  if (!paused) updateCamera(dt);
  const warping = ship.state.status === 'warp';
  warpFx.update(camera, warping ? THREE.MathUtils.smoothstep(statusTime, 0.5, 1.8) : 0, paused ? 0 : dt);
  if (warping) flash = THREE.MathUtils.clamp((statusTime - (WARP_TIME - 0.7)) / 0.7, 0, 1);
  else flash = Math.max(0, flash - dt * 1.5);
  backdrop.update(simTime, camera);

  retro.render(scene, camera);

  const s = ship.state;
  hud.draw({
    speed: s.speed,
    boost: s.boost,
    progress: track.endless
      ? ((Math.max(0, -s.z / TILE_LEN) % ZONE_ROWS) / ZONE_ROWS)
      : THREE.MathUtils.clamp(-s.z / track.finishDistance, 0, 1),
    endless: track.endless,
    distance: Math.max(0, -s.z),
    best: bestDistance,
    zoneName: track.endless && zone >= 0 ? LEVELS[zone].name : '',
    zoneTime,
    touch: touch.enabled,
    music: musicTime < 2.5 ? audio.musicName : '',
    pressed: touch.held,
    status: s.status,
    statusTime,
    runTime,
    attempt,
    grounded: s.grounded,
    level: levelIndex + 1,
    levelCount: LEVELS.length,
    levelName: LEVELS[levelIndex].name,
    time: simTime,
    fps,
    x: s.x,
    y: s.y,
    z: s.z,
    vy: s.vy,
    muted: audio.isMuted || !audio.running,
    paused,
    flash,
  });

  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
