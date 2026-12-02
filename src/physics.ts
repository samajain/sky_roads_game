// Physics: tuning constants, AABB helpers and the fixed-step ship integrator.
import { TILE, type Tile, type Track } from './track';
import { SHIP_SIZE, type ShipState } from './ship';

/** Default tuning values. `tuning` (below) is the live, mutable copy edited by the debug panel. */
export const DEFAULT_TUNING = {
  gravity: 30, // units/s^2 pulling the ship down
  jumpImpulse: 10, // vy applied by Space while grounded
  launchImpulse: 18, // vy applied by a launch pad (tile 3)
  minSpeed: 6, // forward speed while braking (S / Down)
  cruiseSpeed: 18, // forward speed with no throttle input
  maxSpeed: 35, // forward speed while accelerating (W / Up)
  accel: 15, // units/s^2 when speeding up toward the target speed
  brake: 25, // units/s^2 when slowing down toward the target speed
  steerSpeed: 9, // max lateral speed (units/s)
  steerResponse: 12, // how fast lateral velocity eases toward input (1/s)
  boostAdd: 15, // extra forward speed granted by a boost pad (tile 2)
  boostDecay: 6, // how fast the boost bonus fades (units/s^2)
  crumbleDelay: 0.4, // seconds between first touch and a crumbling tile (4) dropping
  deathY: -15, // falling below this height restarts the run
};

export type Tuning = typeof DEFAULT_TUNING;
export const tuning: Tuning = { ...DEFAULT_TUNING };

/** Per-sector difficulty, set by main.ts on level load (and ramped with distance in the endless sector). */
export const levelMods = {
  speed: 1, // multiplies minSpeed, cruiseSpeed and maxSpeed
};

export interface InputState {
  left: boolean;
  right: boolean;
  throttle: boolean;
  brake: boolean;
  jump: boolean;
}

export interface AABB {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
}

export function overlapsXZ(a: AABB, b: AABB): boolean {
  return a.minX < b.maxX && a.maxX > b.minX && a.minZ < b.maxZ && a.maxZ > b.minZ;
}

export function overlapsY(a: AABB, b: AABB): boolean {
  return a.minY < b.maxY && a.maxY > b.minY;
}

/** Ship box; ship position is the bottom-center of the hull. */
export function shipAABB(s: ShipState): AABB {
  const { w, h, d } = SHIP_SIZE;
  return {
    minX: s.x - w / 2,
    maxX: s.x + w / 2,
    minY: s.y,
    maxY: s.y + h,
    minZ: s.z - d / 2,
    maxZ: s.z + d / 2,
  };
}

function approach(v: number, target: number, delta: number): number {
  return v < target ? Math.min(v + delta, target) : Math.max(v - delta, target);
}

/** Tolerances that make landings feel fair. */
const LAND_EPS = 0.05; // was above the top last step
const LIP_EPS = 0.2; // slightly below the top but falling: snap up instead of crashing

/** Advance the ship by one fixed step. Mutates `s` and may touch crumbling tiles. */
export function stepShip(s: ShipState, input: InputState, track: Track, dt: number, time: number): void {
  if (s.status === 'crashed' || s.status === 'warp') return;
  const T = tuning;
  const playing = s.status === 'playing';
  // After reaching the goal the ship keeps flying under player control; braking brings it to a full stop (docking).
  const won = s.status === 'won';
  const active = playing || won;

  // Forward speed: ease toward a target picked by throttle input.
  const k = levelMods.speed;
  let target = T.cruiseSpeed * k;
  if (!active) target = 0;
  else if (input.throttle) target = T.maxSpeed * k;
  else if (input.brake) target = won ? 0 : T.minSpeed * k;
  s.speed = approach(s.speed, target, (s.speed < target ? T.accel : T.brake) * dt);
  s.boost = approach(s.boost, 0, (won && input.brake ? T.brake : T.boostDecay) * dt);

  // Smooth lateral steering.
  const steer = active ? (input.right ? 1 : 0) - (input.left ? 1 : 0) : 0;
  s.vx += (steer * T.steerSpeed - s.vx) * Math.min(1, T.steerResponse * dt);

  // Jump + gravity.
  if (playing && input.jump && s.grounded) {
    s.vy = T.jumpImpulse;
    s.grounded = false;
  }
  s.vy -= T.gravity * dt;

  const prevBottom = s.y;
  s.x += s.vx * dt;
  s.z -= (s.speed + s.boost) * dt;
  s.y += s.vy * dt;
  s.grounded = false;

  // AABB collision against solid tiles under the ship's footprint.
  const box = shipAABB(s);
  let landTop: number | null = null;
  let hitFace = false;
  const under: Tile[] = [];
  for (const t of track.tilesOverlappingXZ(box)) {
    if (!overlapsY(box, t.box)) continue;
    const top = t.box.maxY;
    const fromAbove = prevBottom >= top - LAND_EPS || (box.minY >= top - LIP_EPS && s.vy <= 0);
    if (fromAbove) {
      landTop = landTop === null ? top : Math.max(landTop, top);
      under.push(t);
    } else {
      hitFace = true;
    }
  }

  if (landTop !== null) {
    s.y = landTop;
    if (s.vy < 0) s.vy = 0;
    s.grounded = true;
    let launch = false;
    for (const t of under) {
      switch (t.type) {
        case TILE.BOOST:
          s.boost = Math.max(s.boost, T.boostAdd);
          break;
        case TILE.LAUNCH:
          launch = true;
          break;
        case TILE.CRUMBLE:
          track.touch(t, time);
          break;
        case TILE.GOAL:
          if (playing) s.status = 'won';
          break;
      }
    }
    if (launch) {
      s.vy = T.launchImpulse;
      s.grounded = false;
    }
  } else if (hitFace) {
    // Slammed into the side or front of a tile.
    s.status = 'crashed';
    s.vx = s.vy = s.speed = s.boost = 0;
    return;
  }

  if (playing && s.y < T.deathY) s.status = 'fell';
}
