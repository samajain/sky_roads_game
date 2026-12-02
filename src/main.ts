// Entry point: renderer, scene, input, fixed-step game loop and restart logic.
import './style.css';
import * as THREE from 'three';
import { LEVEL, Track, laneX, rowZ } from './track';
import { Ship } from './ship';
import { stepShip, tuning, type InputState } from './physics';
import { Hud } from './hud';

const FIXED_DT = 1 / 120;
const CRASH_RESTART_DELAY = 1; // seconds

// ---------- renderer / scene ----------
const app = document.querySelector<HTMLDivElement>('#app')!;
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
app.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x05030f);
scene.fog = new THREE.Fog(0x05030f, 40, 170);

const camera = new THREE.PerspectiveCamera(68, window.innerWidth / window.innerHeight, 0.1, 2000);

scene.add(new THREE.HemisphereLight(0x8899ff, 0x220a33, 1.2));
const sun = new THREE.DirectionalLight(0xffffff, 1.4);
sun.position.set(-5, 10, 6);
scene.add(sun);

scene.add(makeStarfield());
scene.add(makePlanet());

// ---------- game objects ----------
const track = new Track(LEVEL);
scene.add(track.group);

const spawn = { x: laneX(2), y: 0, z: rowZ(1) };
const ship = new Ship(spawn);
scene.add(ship.object);

const hud = new Hud(app);

// ---------- input ----------
const keys = new Set<string>();
const PREVENT = new Set(['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);

window.addEventListener('keydown', (e) => {
  if (PREVENT.has(e.code)) e.preventDefault();
  keys.add(e.code);
  if (e.repeat) return;
  if (e.code === 'KeyR') restart();
  if (e.code === 'KeyH') hud.toggleDebug();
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
let crashTimer = 0;
let attempt = 1;

function restart(): void {
  ship.reset();
  track.reset();
  runTime = 0;
  crashTimer = 0;
  attempt++;
  snapCamera();
}

function fixedStep(dt: number): void {
  const s = ship.state;
  stepShip(s, readInput(), track, dt, simTime);
  track.update(dt, simTime, tuning.crumbleDelay, tuning.gravity);
  simTime += dt;
  if (s.status === 'playing') runTime += dt;

  if (s.status === 'fell') restart();
  else if (s.status === 'crashed' && (crashTimer += dt) >= CRASH_RESTART_DELAY) restart();
}

// ---------- camera ----------
const camPos = new THREE.Vector3();
const camLook = new THREE.Vector3();

function cameraTargets(): void {
  const s = ship.state;
  const y = Math.max(s.y, -4);
  camPos.set(s.x * 0.6, y + 3.0, s.z + 7.5);
  camLook.set(s.x * 0.8, y + 0.6, s.z - 8);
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
  const fov = 66 + 14 * speedFrac;
  if (Math.abs(camera.fov - fov) > 0.05) {
    camera.fov += (fov - camera.fov) * Math.min(1, 4 * dt);
    camera.updateProjectionMatrix();
  }
}

// ---------- loop ----------
let last = performance.now();
let acc = 0;
let fps = 60;
snapCamera();

function frame(now: number): void {
  const dt = Math.min((now - last) / 1000, 0.1);
  last = now;
  if (dt > 0) fps += (1 / dt - fps) * 0.05;

  acc += dt;
  while (acc >= FIXED_DT) {
    fixedStep(FIXED_DT);
    acc -= FIXED_DT;
  }

  ship.sync(simTime);
  track.animate(simTime);
  updateCamera(dt);

  const s = ship.state;
  hud.update({
    speed: s.speed,
    boost: s.boost,
    progress: THREE.MathUtils.clamp(-s.z / track.finishDistance, 0, 1),
    status: s.status,
    runTime,
    attempt,
    grounded: s.grounded,
    fps,
    x: s.x,
    y: s.y,
    z: s.z,
    vy: s.vy,
  });

  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// ---------- backdrop ----------
function makeStarfield(): THREE.Points {
  const count = 4000;
  const pos = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    let x = 0;
    let y = 0;
    do {
      x = (Math.random() - 0.5) * 700;
      y = (Math.random() - 0.4) * 450;
    } while (Math.abs(x) < 40 && Math.abs(y) < 25);
    pos.set([x, y, 150 - Math.random() * 1000], i * 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  return new THREE.Points(g, new THREE.PointsMaterial({ color: 0xcfd8ff, size: 1.4, fog: false }));
}

function makePlanet(): THREE.Mesh {
  const planet = new THREE.Mesh(
    new THREE.SphereGeometry(140, 48, 32),
    new THREE.MeshBasicMaterial({ color: 0x5a1a7a, fog: false }),
  );
  planet.position.set(220, -60, -1100);
  return planet;
}
