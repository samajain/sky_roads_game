// Track: tile codes, tile meshes (pixel-art textures), tile queries, crumbling-tile state and endless streaming.
import * as THREE from 'three';
import type { AABB } from './physics';
import type { LevelDef, LevelPalette } from './levels';
import { EndlessGenerator } from './endless';

const STREAM_AHEAD = 70; // endless: rows generated ahead of the ship (beyond the fog)
const STREAM_BEHIND = 8; // endless: rows kept behind the ship

/** Tile codes used in level grids (see levels.ts). */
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

// ---------- pixel-art textures ----------

const TEX_W = 16;
const TEX_H = 32;

/** Fixed colors for special tiles, so they read the same in every sector. */
const SPECIAL: Record<number, { base: number; ink: number; side: number }> = {
  [TILE.BOOST]: { base: 0x1f9a3c, ink: 0x9aff6a, side: 0x0e4a1c },
  [TILE.LAUNCH]: { base: 0xc8a01a, ink: 0xff3020, side: 0x5a440a },
  [TILE.CRUMBLE]: { base: 0x8a4428, ink: 0x2a0f08, side: 0x3e1a0e },
  [TILE.GOAL]: { base: 0xf0f0f0, ink: 0x101010, side: 0x505050 },
};

/** CSS color for a 0xRRGGBB value, optionally brightened/darkened by factor f. */
function srgb(hex: number, f = 1): string {
  const r = Math.min(255, Math.round(((hex >> 16) & 255) * f));
  const g = Math.min(255, Math.round(((hex >> 8) & 255) * f));
  const b = Math.min(255, Math.round((hex & 255) * f));
  return `rgb(${r},${g},${b})`;
}

/** Draws a tile top. Canvas top = +z (toward camera), canvas bottom = forward (-z). */
function topTexture(type: number, variant: number, p: LevelPalette, row: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = TEX_W;
  c.height = TEX_H;
  const g = c.getContext('2d')!;
  const px = (x: number, y: number, col: string) => {
    g.fillStyle = col;
    g.fillRect(x, y, 1, 1);
  };
  const border = (base: number) => {
    g.fillStyle = srgb(base, 0.62);
    g.fillRect(0, 0, TEX_W, 1);
    g.fillRect(0, 0, 1, TEX_H);
    g.fillStyle = srgb(base, 0.45);
    g.fillRect(0, TEX_H - 1, TEX_W, 1);
    g.fillRect(TEX_W - 1, 0, 1, TEX_H);
    g.fillStyle = srgb(base, 1.25);
    g.fillRect(1, 1, TEX_W - 2, 1);
    g.fillRect(1, 1, 1, TEX_H - 2);
  };

  /** Polished-metal glint: two stepped pixel diagonals (texels are square on the tile). */
  const shine = (alpha: number) => {
    for (let i = 0; i < 11; i++) {
      px(2 + i, 20 - i, `rgba(255,255,255,${alpha})`);
      px(2 + i, 23 - i, `rgba(255,255,255,${alpha * 0.55})`);
    }
  };

  if (type === TILE.NORMAL) {
    const base = variant ? p.tileB : p.tileA;
    // Smooth-but-retro shading: a 5-step color ramp, lighter down the middle (VGA-style banding).
    for (let x = 0; x < TEX_W; x++) {
      const k = 1 - Math.abs(x + 0.5 - TEX_W / 2) / (TEX_W / 2);
      g.fillStyle = srgb(base, 0.84 + 0.06 * Math.round(k * 4));
      g.fillRect(x, 0, 1, TEX_H);
    }
    border(base);
    shine(0.22);
  } else {
    const s = SPECIAL[type];
    const ink = srgb(s.ink);
    g.fillStyle = srgb(s.base);
    g.fillRect(0, 0, TEX_W, TEX_H);
    if (type === TILE.BOOST) {
      // chevrons pointing forward (down the canvas)
      for (const y0 of [4, 14, 24])
        for (let i = 0; i < 5; i++) {
          g.fillStyle = ink;
          g.fillRect(2 + i, y0 + i, 2, 2);
          g.fillRect(12 - i, y0 + i, 2, 2);
        }
      border(s.base);
      shine(0.15);
    } else if (type === TILE.LAUNCH) {
      for (let y = 0; y < TEX_H; y++)
        for (let x = 0; x < TEX_W; x++) {
          const d = Math.hypot(x + 0.5 - 8, (y + 0.5 - 16) * 0.55);
          if (d < 1.6) px(x, y, '#fff8a0');
          else if (Math.floor(d) === 3 || Math.floor(d) === 6) px(x, y, ink);
        }
      border(s.base);
      shine(0.15);
    } else if (type === TILE.CRUMBLE) {
      // jagged cracks, seeded by row so neighbours differ
      let seed = row * 7 + 3;
      const rand = () => ((seed = (seed * 16807) % 2147483647) % 1000) / 1000;
      for (let k = 0; k < 3; k++) {
        let x = Math.floor(2 + rand() * 12);
        for (let y = 2 + k * 9; y < TEX_H - 2 && y < 12 + k * 9; y++) {
          px(x, y, ink);
          x = Math.max(1, Math.min(TEX_W - 2, x + Math.round(rand() * 2 - 1)));
        }
      }
      border(s.base);
    } else if (type === TILE.GOAL) {
      for (let y = 0; y < TEX_H; y += 4)
        for (let x = 0; x < TEX_W; x += 4) {
          g.fillStyle = ((x + y) / 4) % 2 === 0 ? srgb(s.base) : ink;
          g.fillRect(x, y, 4, 4);
        }
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestMipmapNearestFilter;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

const tileGeometry = new THREE.BoxGeometry(LANE_W * 0.97, TILE_THICK, TILE_LEN * 0.985);

// ---------- track ----------

export class Track {
  readonly group = new THREE.Group();
  readonly grid: (Tile | null)[][] = [];
  /** Number of rows (Infinity for the endless sector). */
  readonly rows: number;
  /** Distance (world units) from the start line to the first goal row (Infinity when endless). */
  readonly finishDistance: number;
  readonly endless: boolean;

  private readonly palette: LevelPalette;
  private materials = new Map<string, THREE.Material[]>();
  private crumbles: Tile[] = [];
  private gen: EndlessGenerator | null = null;
  private pruned = 0; // rows below this index have been removed (endless)

  constructor(level: LevelDef) {
    this.palette = level.palette;
    this.endless = !!level.endless;
    if (this.endless) {
      this.rows = Infinity;
      this.finishDistance = Infinity;
      this.startEndless();
      return;
    }
    const grid = level.grid;
    this.rows = grid.length;
    const goalRow = grid.findIndex((r) => r.includes(TILE.GOAL));
    this.finishDistance = (goalRow >= 0 ? goalRow : this.rows) * TILE_LEN;
    for (const row of grid) this.addRow(row);
  }

  private addRow(codes: number[]): void {
    const row = this.grid.length;
    const line: (Tile | null)[] = [];
    for (let lane = 0; lane < LANES; lane++) {
      const type = (codes[lane] ?? TILE.VOID) as TileCode;
      line.push(type === TILE.VOID ? null : this.makeTile(row, lane, type));
    }
    this.grid.push(line);
  }

  // ---- endless streaming ----

  private startEndless(): void {
    this.gen = new EndlessGenerator((Math.random() * 1e9) | 0);
    this.pruned = 0;
    this.stream(0);
  }

  /** Endless sector: generates rows ahead of the ship and removes rows far behind it. */
  stream(shipZ: number): void {
    if (!this.gen) return;
    const row = Math.floor(-shipZ / TILE_LEN);
    while (this.grid.length < row + STREAM_AHEAD) this.addRow(this.gen.next());
    const keepFrom = row - STREAM_BEHIND;
    if (keepFrom > this.pruned) {
      for (let r = this.pruned; r < keepFrom; r++) {
        for (const t of this.grid[r]) if (t) this.group.remove(t.mesh);
        this.grid[r] = [];
      }
      this.pruned = keepFrom;
      this.crumbles = this.crumbles.filter((t) => t.row >= keepFrom);
    }
  }

  private materialsFor(type: TileCode, row: number): THREE.Material[] {
    // Normal tiles alternate shades per row; crumble tiles get a few crack variants.
    const variant = type === TILE.NORMAL ? row % 2 : type === TILE.CRUMBLE ? row % 3 : 0;
    const key = `${type}:${variant}`;
    let mats = this.materials.get(key);
    if (mats) return mats;

    const sideHex = type === TILE.NORMAL ? this.palette.side : SPECIAL[type].side;
    const side = new THREE.MeshBasicMaterial({ color: sideHex });
    const front = new THREE.MeshBasicMaterial({ color: new THREE.Color(sideHex).multiplyScalar(1.6) });
    const bottom = new THREE.MeshBasicMaterial({ color: new THREE.Color(sideHex).multiplyScalar(0.5) });
    const top = new THREE.MeshBasicMaterial({ map: topTexture(type, variant, this.palette, row) });
    // BoxGeometry face order: +x, -x, +y (top), -y, +z (front, toward camera), -z
    mats = [side, side, top, bottom, front, side];
    this.materials.set(key, mats);
    return mats;
  }

  private makeTile(row: number, lane: number, type: TileCode): Tile {
    const mesh = new THREE.Mesh(tileGeometry, this.materialsFor(type, row));
    mesh.position.set(laneX(lane), -TILE_THICK / 2, rowZ(row));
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
    const r1 = Math.min(this.grid.length - 1, Math.floor(-box.minZ / TILE_LEN));
    const half = (LANES * LANE_W) / 2;
    const l0 = Math.max(0, Math.floor((box.minX + half) / LANE_W));
    const l1 = Math.min(LANES - 1, Math.floor((box.maxX + half) / LANE_W));
    for (let r = r0; r <= r1; r++)
      for (let l = l0; l <= l1; l++) {
        const t = this.grid[r]?.[l];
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
      if (t.solid) {
        if (time - t.touchedAt >= crumbleDelay) {
          t.solid = false;
        } else {
          // shake harder as the drop approaches
          const k = 0.04 + 0.12 * ((time - t.touchedAt) / Math.max(crumbleDelay, 1e-3));
          t.mesh.position.set(laneX(t.lane) + (Math.random() - 0.5) * k, -TILE_THICK / 2 + (Math.random() - 0.5) * k, rowZ(t.row));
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

  /** Per-frame cosmetic animation: chevrons scroll, launch pads pulse. */
  animate(time: number): void {
    const boostTop = this.materials.get(`${TILE.BOOST}:0`)?.[2] as THREE.MeshBasicMaterial | undefined;
    if (boostTop?.map) {
      // step in whole texels for a chunky, retro scroll
      boostTop.map.offset.y = Math.floor((time * 24) % TEX_H) / TEX_H;
    }
    const launchTop = this.materials.get(`${TILE.LAUNCH}:0`)?.[2] as THREE.MeshBasicMaterial | undefined;
    if (launchTop) launchTop.color.setScalar(Math.sin(time * 8) > 0 ? 1 : 0.7);
  }

  /** Restores crumbled tiles for a new run (the endless sector generates a fresh track). */
  reset(): void {
    if (this.endless) {
      for (const line of this.grid) for (const t of line) if (t) this.group.remove(t.mesh);
      this.grid.length = 0;
      this.crumbles = [];
      this.startEndless();
      return;
    }
    for (const t of this.crumbles) {
      t.solid = true;
      t.touchedAt = null;
      t.fallVy = 0;
      t.mesh.visible = true;
      t.mesh.rotation.set(0, 0, 0);
      t.mesh.position.set(laneX(t.lane), -TILE_THICK / 2, rowZ(t.row));
    }
  }

  dispose(): void {
    for (const mats of this.materials.values())
      for (const m of new Set(mats)) {
        (m as THREE.MeshBasicMaterial).map?.dispose();
        m.dispose();
      }
    this.materials.clear();
  }
}
