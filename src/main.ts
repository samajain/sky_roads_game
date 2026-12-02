// Entry point: retro renderer, scene, level loading, input, fixed-step loop, camera and restart.
import './style.css';
import * as THREE from 'three';
import { Track, laneX, rowZ } from './track';
import { LEVELS } from './levels';
import { createBackdrop, type Backdrop } from './backdrops';
import { Ship, type ShipStatus } from './ship';
import { stepShip, tuning, type InputState } from './physics';
import { Hud, HUD_HEIGHT } from './hud';
import { RetroRenderer } from './retro';

const FIXED_DT = 1 / 120;
const CRASH_RESTART_DELAY = 1; // seconds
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

const hud = new Hud(app);

// ---------- levels ----------
let levelIndex = 0;
let track!: Track;
let backdrop!: Backdrop;

function loadLevel(i: number): void {
  levelIndex = ((i % LEVELS.length) + LEVELS.length) % LEVELS.length;
  const def = LEVELS[levelIndex];
  if (track) {
    scene.remove(track.group);
    track.dispose();
  }
  if (backdrop) {
    scene.remove(backdrop.group);
    backdrop.dispose();
  }
  track = new Track(def);
  backdrop = createBackdrop(def.backdrop);
  scene.add(track.group, backdrop.group);
  scene.background = new THREE.Color(def.palette.sky);
  scene.fog = new THREE.Fog(def.palette.sky, FOG_NEAR, FOG_FAR);
  attempt = 0;
  restart();
}

// ---------- input ----------
const keys = new Set<string>();
const PREVENT = new Set(['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);

window.addEventListener('keydown', (e) => {
  if (PREVENT.has(e.code)) e.preventDefault();
  keys.add(e.code);
  if (e.repeat) return;
  const s = ship.state;
  if ((e.code === 'Space' || e.code === 'Enter') && s.status === 'won' && statusTime > 0.6) loadLevel(levelIndex + 1);
  else if (e.code === 'KeyR') restart();
  else if (e.code === 'KeyH') hud.toggleDebug();
  else if (e.code === 'KeyN') loadLevel(levelIndex + 1);
  else if (/^Digit[1-9]$/.test(e.code)) {
    const n = Number(e.code.slice(5)) - 1;
    if (n < LEVELS.length) loadLevel(n);
  }
});
window.addEventListener('keyup', (e) => keys.delete(e.code));
window.addEventListener('blur', () => keys.clear());

function readInput(): InputState {
  return {
    left: keys.has('KeyA') || keys.has('ArrowLeft'),
    right: keys.has('KeyD') || keys.has('ArrowRight'),
    throttle: keys.has('KeyW') || keys.has('ArrowUp'),
    brake: keys.has('KeyS') || keys.has('ArrowDown'),
    jump: keys.has('Space'),
  };
}

// ---------- game state ----------
let simTime = 0;
let runTime = 0;
let attempt = 0;
let statusTime = 0;
let lastStatus: ShipStatus = 'playing';

function restart(): void {
  ship.reset();
  track.reset();
  runTime = 0;
  statusTime = 0;
  lastStatus = 'playing';
  attempt++;
  snapCamera();
}

function fixedStep(dt: number): void {
  const s = ship.state;
  stepShip(s, readInput(), track, dt, simTime);
  track.update(dt, simTime, tuning.crumbleDelay, tuning.gravity);
  simTime += dt;
  if (s.status === 'playing') runTime += dt;
  if (s.status !== lastStatus) {
    lastStatus = s.status;
    statusTime = 0;
  }
  statusTime += dt;

  if (s.status === 'fell') restart();
  else if (s.status === 'crashed' && statusTime >= CRASH_RESTART_DELAY) restart();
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

function cameraTargets(): void {
  const s = ship.state;
  const y = Math.max(s.y, -4);
  camPos.set(s.x * 0.6, y + 2.6, s.z + 6.4);
  camLook.set(s.x * 0.8, y + 0.4, s.z - 8);
}

function snapCamera(): void {
  cameraTargets();
  camera.position.copy(camPos);
  camera.lookAt(camLook);
}

function updateCamera(dt: number): void {
  cameraTargets();
  camera.position.lerp(camPos, 1 - Math.exp(-8 * dt));
  camera.lookAt(camLook);
  const s = ship.state;
  const speedFrac = THREE.MathUtils.clamp((s.speed + s.boost) / Math.max(tuning.maxSpeed, 1), 0, 1.4);
  const fov = 64 + 12 * speedFrac;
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
  const dt = Math.min((now - last) / 1000, 0.1);
  last = now;
  if (dt > 0) fps += (1 / dt - fps) * 0.05;

  if (retro.syncSize()) {
    camera.aspect = retro.width / retro.height;
    camera.updateProjectionMatrix();
    hud.resize(Math.round((HUD_HEIGHT * window.innerWidth) / Math.max(1, window.innerHeight)), HUD_HEIGHT);
  }

  acc += dt;
  while (acc >= FIXED_DT) {
    fixedStep(FIXED_DT);
    acc -= FIXED_DT;
  }

  ship.sync(simTime, groundUnderShip());
  track.animate(simTime);
  updateCamera(dt);
  backdrop.update(simTime, camera);

  retro.render(scene, camera);

  const s = ship.state;
  hud.draw({
    speed: s.speed,
    boost: s.boost,
    progress: THREE.MathUtils.clamp(-s.z / track.finishDistance, 0, 1),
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
  });

  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
