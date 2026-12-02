// Track: tile codes, the level grid, tile meshes and crumbling-tile state.
import * as THREE from 'three';
import type { AABB } from './physics';

/** Tile codes used in the level grid. */
export const TILE = {
  VOID: 0, // gap: nothing to stand on
  NORMAL: 1, // plain platform
  BOOST: 2, // adds tuning.boostAdd forward speed
  LAUNCH: 3, // auto-jump with tuning.launchImpulse
  CRUMBLE: 4, // shakes, then drops tuning.crumbleDelay seconds after first touch
  GOAL: 5, // finish pad: landing here wins
} as const;
export type TileCode = (typeof TILE)[keyof typeof TILE];

export const LANES = 5;
export const LANE_W = 2; // world units per lane (x)
export const TILE_LEN = 4; // world units per row (z)
export const TILE_THICK = 0.6; // tile slab thickness below y = 0

/**
 * Level grid. Each string is one row of 5 lanes (left to right), one digit per tile.
 * Row 0 is the start; the ship drives toward higher rows (world -z).
 */
const LEVEL_SRC: string[] = [
  // warm-up
  '11111', '11111', '11111', '11111', '11111', '11111',
  '01110', '01110', '01110', '01110',
  '11111', '11111',
  // first jumps: a 1-row gap, then a 2-row gap
  '00000',
  '11111', '11111', '11111',
  '00000', '00000',
  '11111', '11111', '11111',
  // split lanes
  '10101', '10101', '10101', '10101', '10101', '10101',
  '11111', '11111',
  // boost strip into a jump
  '01210', '01210', '01210', '11111', '11111', '11111',
  '00000', '00000',
  '11111', '11111', '11111',
  // crumbling bridge: keep your speed up
  '00400', '00400', '00400', '00400', '00400', '00400',
  '11111', '11111',
  // launch pad over a 4-row chasm
  '11111', '00300', '00000', '00000', '00000', '00000',
  '11111', '11111', '11111',
  // zig-zag
  '11000', '11000', '11100', '01100', '01110', '00110', '00111',
  '00011', '00011', '00111', '01110', '11100', '11000',
  '11111', '11111',
  // crumble field
  '44444', '14441', '44444', '14441', '11111',
  '00000',
  '11111', '11111', '11111', '02220', '02220', '11111',
  // boosted triple gap
  '00000', '00000', '00000',
  '11111', '11111',
  // tightrope
  '00100', '00100', '00100', '00100', '00100', '00100', '00100', '00100',
  '01110', '11111',
  // final launch: hit the center pad
  '11111', '11311', '00000', '00000', '00000', '00000',
  '11111', '11111', '11111',
  // finish
  '55555', '55555', '55555',
];

export const LEVEL: number[][] = LEVEL_SRC.map((row) => [...row].map(Number));

export const laneX = (lane: number) => (lane - (LANES - 1) / 2) * LANE_W;
export const rowZ = (row: number) => -(row + 0.5) * TILE_LEN;

export interface Tile {
  row: number;
  lane: number;
  type: TileCode;
  mesh: THREE.Mesh;
  box: AABB;
  solid: boolean;
  touchedAt: number | null;
  fallVy: number;
}

// ---------- visuals ----------

const SIDE_COLORS: Record<number, number> = {
  [TILE.NORMAL]: 0x2a2f55,
  [TILE.BOOST]: 0x0f5a3a,
  [TILE.LAUNCH]: 0x6a1d5a,
  [TILE.CRUMBLE]: 0x5a3018,
  [TILE.GOAL]: 0x1a4a5a,
};
const EDGE_COLORS: Record<number, number> = {
  [TILE.NORMAL]: 0x5ad1ff,
  [TILE.BOOST]: 0x4dff9a,
  [TILE.LAUNCH]: 0xff4de1,
  [TILE.CRUMBLE]: 0xff9a3c,
  [TILE.GOAL]: 0xffffff,
};

/** Draws the top-face texture. Canvas top = +z (toward camera), canvas bottom = forward (-z). */
function makeTopTexture(type: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 256;
  const g = c.getContext('2d')!;
  const W = c.width;
  const H = c.height;

  switch (type) {
    case TILE.NORMAL: {
      g.fillStyle = '#1b1f3d';
      g.fillRect(0, 0, W, H);
      g.strokeStyle = '#2f3a78';
      g.lineWidth = 2;
      for (let y = 0; y <= H; y += 32) {
        g.beginPath();
        g.moveTo(0, y);
        g.lineTo(W, y);
        g.stroke();
      }
      g.beginPath();
      g.moveTo(W / 2, 0);
      g.lineTo(W / 2, H);
      g.stroke();
      break;
    }
    case TILE.BOOST: {
      g.fillStyle = '#062a1a';
      g.fillRect(0, 0, W, H);
      g.strokeStyle = '#4dff9a';
      g.lineWidth = 12;
      g.lineCap = 'round';
      for (let y = 20; y < H; y += 64) {
        g.beginPath();
        g.moveTo(24, y);
        g.lineTo(W / 2, y + 36);
        g.lineTo(W - 24, y);
        g.stroke();
      }
      break;
    }
    case TILE.LAUNCH: {
      g.fillStyle = '#2a0626';
      g.fillRect(0, 0, W, H);
      g.strokeStyle = '#ff4de1';
      g.lineWidth = 8;
      for (const r of [48, 30, 12]) {
        g.beginPath();
        g.arc(W / 2, H / 2, r, 0, Math.PI * 2);
        g.stroke();
      }
      break;
    }
    case TILE.CRUMBLE: {
      g.fillStyle = '#3a1d0c';
      g.fillRect(0, 0, W, H);
      g.strokeStyle = '#ff9a3c';
      g.lineWidth = 3;
      const cracks = [
        [10, 30, 50, 70, 40, 120, 70, 160],
        [118, 40, 80, 90, 100, 140],
        [20, 230, 60, 190, 64, 140],
        [110, 220, 84, 180, 100, 150],
      ];
      for (const pts of cracks) {
        g.beginPath();
        g.moveTo(pts[0], pts[1]);
        for (let i = 2; i < pts.length; i += 2) g.lineTo(pts[i], pts[i + 1]);
        g.stroke();
      }
      break;
    }
    case TILE.GOAL: {
      const s = 32;
      for (let y = 0; y < H; y += s)
        for (let x = 0; x < W; x += s) {
          g.fillStyle = (x / s + y / s) % 2 === 0 ? '#e8faff' : '#0b1420';
          g.fillRect(x, y, s, s);
        }
      break;
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

function makeMaterials(type: number): THREE.MeshStandardMaterial[] {
  const side = new THREE.MeshStandardMaterial({
    color: SIDE_COLORS[type],
    roughness: 0.6,
    metalness: 0.3,
  });
  const tex = makeTopTexture(type);
  const top = new THREE.MeshStandardMaterial({
    map: tex,
    emissiveMap: tex,
    emissive: 0xffffff,
    emissiveIntensity: type === TILE.NORMAL ? 0.35 : 0.8,
    roughness: 0.5,
    metalness: 0.2,
  });
  // BoxGeometry face order: +x, -x, +y (top), -y, +z, -z
  return [side, side, top, side, side, side];
}

const tileGeometry = new THREE.BoxGeometry(LANE_W * 0.96, TILE_THICK, TILE_LEN * 0.98);
const edgeGeometry = new THREE.EdgesGeometry(tileGeometry);

// ---------- track ----------

export class Track {
  readonly group = new THREE.Group();
  readonly grid: (Tile | null)[][] = [];
  readonly rows: number;
  /** Distance (world units) from the start line to the first goal row. */
  readonly finishDistance: number;

  private materials = new Map<number, THREE.MeshStandardMaterial[]>();
  private crumbles: Tile[] = [];

  constructor(level: number[][]) {
    this.rows = level.length;
    const goalRow = level.findIndex((r) => r.includes(TILE.GOAL));
    this.finishDistance = (goalRow >= 0 ? goalRow : this.rows) * TILE_LEN;

    for (let row = 0; row < level.length; row++) {
      const line: (Tile | null)[] = [];
      for (let lane = 0; lane < LANES; lane++) {
        const type = (level[row][lane] ?? TILE.VOID) as TileCode;
        line.push(type === TILE.VOID ? null : this.makeTile(row, lane, type));
      }
      this.grid.push(line);
    }
  }

  private makeTile(row: number, lane: number, type: TileCode): Tile {
    let mats = this.materials.get(type);
    if (!mats) {
      mats = makeMaterials(type);
      this.materials.set(type, mats);
    }
    const mesh = new THREE.Mesh(tileGeometry, mats);
    mesh.position.set(laneX(lane), -TILE_THICK / 2, rowZ(row));
    const edges = new THREE.LineSegments(
      edgeGeometry,
      new THREE.LineBasicMaterial({ color: EDGE_COLORS[type], transparent: true, opacity: 0.7 }),
    );
    mesh.add(edges);
    this.group.add(mesh);

    const zNear = -row * TILE_LEN;
    const tile: Tile = {
      row,
      lane,
      type,
      mesh,
      box: {
        minX: laneX(lane) - LANE_W / 2,
        maxX: laneX(lane) + LANE_W / 2,
        minY: -TILE_THICK,
        maxY: 0,
        minZ: zNear - TILE_LEN,
        maxZ: zNear,
      },
      solid: true,
      touchedAt: null,
      fallVy: 0,
    };
    if (type === TILE.CRUMBLE) this.crumbles.push(tile);
    return tile;
  }

  /** Solid tiles whose footprint overlaps the box in x/z (y is checked by the caller). */
  tilesOverlappingXZ(box: AABB): Tile[] {
    const out: Tile[] = [];
    const r0 = Math.max(0, Math.floor(-box.maxZ / TILE_LEN));
    const r1 = Math.min(this.rows - 1, Math.floor(-box.minZ / TILE_LEN));
    const half = (LANES * LANE_W) / 2;
    const l0 = Math.max(0, Math.floor((box.minX + half) / LANE_W));
    const l1 = Math.min(LANES - 1, Math.floor((box.maxX + half) / LANE_W));
    for (let r = r0; r <= r1; r++)
      for (let l = l0; l <= l1; l++) {
        const t = this.grid[r][l];
        if (!t || !t.solid) continue;
        const b = t.box;
        if (box.minX < b.maxX && box.maxX > b.minX && box.minZ < b.maxZ && box.maxZ > b.minZ) out.push(t);
      }
    return out;
  }

  /** Marks a crumbling tile as touched (first touch starts its timer). */
  touch(tile: Tile, time: number): void {
    if (tile.type === TILE.CRUMBLE && tile.touchedAt === null) tile.touchedAt = time;
  }

  /** Fixed-step update: crumble timers, falling tiles. */
  update(dt: number, time: number, crumbleDelay: number, gravity: number): void {
    for (const t of this.crumbles) {
      if (t.touchedAt === null) continue;
      const base = rowZ(t.row);
      if (t.solid) {
        if (time - t.touchedAt >= crumbleDelay) {
          t.solid = false;
        } else {
          // shake harder as the drop approaches
          const k = 0.04 + 0.1 * ((time - t.touchedAt) / Math.max(crumbleDelay, 1e-3));
          t.mesh.position.set(laneX(t.lane) + (Math.random() - 0.5) * k, -TILE_THICK / 2 + (Math.random() - 0.5) * k, base);
        }
      } else if (t.mesh.visible) {
        t.fallVy -= gravity * dt;
        t.mesh.position.y += t.fallVy * dt;
        t.mesh.rotation.x += dt * 0.8;
        t.mesh.rotation.z += dt * 0.5;
        if (t.mesh.position.y < -40) t.mesh.visible = false;
      }
    }
  }

  /** Per-frame cosmetic animation (scrolling boost chevrons, pulsing launch pads). */
  animate(time: number): void {
    const boost = this.materials.get(TILE.BOOST);
    if (boost?.[2].map) boost[2].map.offset.y = (time * 1.5) % 1;
    const launch = this.materials.get(TILE.LAUNCH);
    if (launch) launch[2].emissiveIntensity = 0.6 + 0.5 * Math.sin(time * 6);
  }

  /** Restores crumbled tiles for a new run. */
  reset(): void {
    for (const t of this.crumbles) {
      t.solid = true;
      t.touchedAt = null;
      t.fallVy = 0;
      t.mesh.visible = true;
      t.mesh.rotation.set(0, 0, 0);
      t.mesh.position.set(laneX(t.lane), -TILE_THICK / 2, rowZ(t.row));
    }
  }
}
