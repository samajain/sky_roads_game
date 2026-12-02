// Ship: state + a sleek low-poly needle ship (faceted fuselage, tinted canopy, swept wings, dorsal fin).
import * as THREE from 'three';

/** Collision box size. Ship position is the bottom-center of this box. */
export const SHIP_SIZE = { w: 1.2, h: 0.5, d: 2 };

/** Visual scale of the mesh relative to the collision box (cosmetic only). */
const SHIP_SCALE = 1.0;

/** won = reached the goal pad (still rolling until braked to a stop); warp = flew off the pad, taking off. */
export type ShipStatus = 'playing' | 'crashed' | 'fell' | 'won' | 'warp';

export interface ShipState {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  speed: number; // throttle-driven forward speed
  boost: number; // extra forward speed from boost pads (decays)
  grounded: boolean;
  status: ShipStatus;
}

export interface Vec3Like {
  x: number;
  y: number;
  z: number;
}

export function createShipState(spawn: Vec3Like): ShipState {
  return { ...spawn, vx: 0, vy: 0, speed: 0, boost: 0, grounded: true, status: 'playing' };
}

// ---------- geometry helpers ----------

/** Flat plate from an outline given as (x, z) points, `thick` tall, top face at y = 0. */
function plate(points: [number, number][], thick: number): THREE.BufferGeometry {
  const shape = new THREE.Shape(points.map(([x, z]) => new THREE.Vector2(x, -z)));
  const g = new THREE.ExtrudeGeometry(shape, { depth: thick, bevelEnabled: false });
  g.rotateX(-Math.PI / 2); // shape XY -> XZ, extrusion -> +y
  g.translate(0, -thick, 0);
  return g;
}

/** Fin outline given as (z, y) points, `thick` wide in x and centered on x = 0. */
function fin(points: [number, number][], thick: number): THREE.BufferGeometry {
  const shape = new THREE.Shape(points.map(([z, y]) => new THREE.Vector2(z, y)));
  const g = new THREE.ExtrudeGeometry(shape, { depth: thick, bevelEnabled: false });
  g.rotateY(-Math.PI / 2); // shape x -> world z, extrusion -> -x
  g.translate(thick / 2, 0, 0);
  return g;
}

// ---------- ship ----------

export class Ship {
  readonly state: ShipState;
  readonly object = new THREE.Group();
  /** Blob shadow; add it to the scene separately (it lives in world space). */
  readonly shadow: THREE.Mesh;
  private readonly body = new THREE.Group();
  private readonly flames: THREE.Mesh[] = [];
  private readonly flameMat: THREE.MeshBasicMaterial;
  private readonly glow: THREE.PointLight;

  constructor(private readonly spawn: Vec3Like) {
    this.state = createShipState(spawn);

    // Sleek palette: pearl-white hull, graphite belly, a single red pinstripe, tinted glass, chrome nozzles.
    const paintMat = new THREE.MeshPhongMaterial({ vertexColors: true, specular: 0xffffff, shininess: 90, flatShading: true });
    const whiteMat = new THREE.MeshPhongMaterial({ color: 0xe6eaf4, specular: 0xffffff, shininess: 90, flatShading: true });
    const redMat = new THREE.MeshPhongMaterial({ color: 0xff2c48, emissive: 0x300810, specular: 0xffffff, shininess: 80, flatShading: true });
    const chromeMat = new THREE.MeshPhongMaterial({ color: 0xa8b0c4, emissive: 0x181c28, specular: 0xffffff, shininess: 140, flatShading: true });
    const darkMat = new THREE.MeshPhongMaterial({ color: 0x262a3a, specular: 0x606880, shininess: 40, flatShading: true });
    const glassMat = new THREE.MeshPhongMaterial({ color: 0x1c3468, emissive: 0x081830, specular: 0xd8f4ff, shininess: 160, flatShading: true });
    const glowMat = new THREE.MeshBasicMaterial({ color: 0xbff4ff });

    // Long, slim needle fuselage: a faceted lathe, flattened, nose toward -z.
    const BODY_Y = 0.24;
    const profile = [
      [0, -0.95],
      [0.17, -0.95],
      [0.24, -0.8],
      [0.28, -0.3],
      [0.26, 0.3],
      [0.19, 0.8],
      [0.09, 1.15],
      [0.02, 1.36],
      [0, 1.4],
    ].map(([r, y]) => new THREE.Vector2(r, y));
    let hull: THREE.BufferGeometry = new THREE.LatheGeometry(profile, 14);
    hull.rotateX(-Math.PI / 2);
    hull.scale(1.2, 0.62, 1);
    hull = hull.toNonIndexed();
    hull.computeVertexNormals();
    // Paint per triangle: graphite belly, red pinstripe along the waist, white elsewhere.
    const hp = hull.getAttribute('position');
    const cols = new Float32Array(hp.count * 3);
    const white = new THREE.Color(0xe6eaf4);
    const graphite = new THREE.Color(0x2a2e40);
    const red = new THREE.Color(0xff2c48);
    for (let i = 0; i < hp.count; i += 3) {
      const cy = (hp.getY(i) + hp.getY(i + 1) + hp.getY(i + 2)) / 3;
      const c = cy < -0.06 ? graphite : cy < 0.0 ? red : white;
      for (let k = 0; k < 3; k++) cols.set([c.r, c.g, c.b], (i + k) * 3);
    }
    hull.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    const fuselage = new THREE.Mesh(hull, paintMat);
    fuselage.position.y = BODY_Y;
    this.body.add(fuselage);

    // Low teardrop canopy
    const canopy = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 6), glassMat);
    canopy.scale.set(0.15, 0.12, 0.5);
    canopy.position.set(0, BODY_Y + 0.12, -0.28);
    this.body.add(canopy);

    // Thin swept wings with red tips
    const wingPts: [number, number][] = [
      [0.2, -0.25],
      [0.92, 0.5],
      [0.92, 0.66],
      [0.2, 0.72],
    ];
    for (const side of [-1, 1]) {
      const wing = new THREE.Mesh(plate(wingPts.map(([x, z]) => [x * side, z] as [number, number]), 0.035), whiteMat);
      wing.position.y = BODY_Y - 0.03;
      wing.rotation.z = side * 0.05;
      this.body.add(wing);
      const tip = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.18), redMat);
      tip.position.set(side * 0.93, BODY_Y - 0.03 + 0.05 * 0.93, 0.58);
      this.body.add(tip);
    }

    // Single swept dorsal fin
    const dorsal = new THREE.Mesh(
      fin(
        [
          [0.3, 0],
          [0.9, 0],
          [1.02, 0.4],
          [0.86, 0.4],
        ],
        0.035,
      ),
      whiteMat,
    );
    dorsal.position.set(0, BODY_Y + 0.1, 0);
    this.body.add(dorsal);
    const finTip = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.035, 0.17), redMat);
    finTip.position.set(0, BODY_Y + 0.5, 0.94);
    this.body.add(finTip);

    // Main nozzle + two slim side nacelles
    const engines = [
      { x: 0, y: BODY_Y, z: 0.95, r: 0.15, len: 0.16, flame: 0.12 },
      { x: -0.36, y: BODY_Y - 0.03, z: 0.85, r: 0.07, len: 0.8, flame: 0.06 },
      { x: 0.36, y: BODY_Y - 0.03, z: 0.85, r: 0.07, len: 0.8, flame: 0.06 },
    ];
    for (const e of engines) {
      if (e.x !== 0) {
        const pod = new THREE.Mesh(new THREE.CylinderGeometry(e.r * 0.6, e.r, e.len, 8), darkMat);
        pod.rotation.x = Math.PI / 2;
        pod.position.set(e.x, e.y, e.z - e.len / 2);
        const ring = new THREE.Mesh(new THREE.CylinderGeometry(e.r * 1.05, e.r * 1.05, 0.06, 8), chromeMat);
        ring.rotation.x = Math.PI / 2;
        ring.position.set(e.x, e.y, e.z - 0.03);
        this.body.add(pod, ring);
      } else {
        const bell = new THREE.Mesh(new THREE.CylinderGeometry(e.r * 0.8, e.r, e.len, 12, 1, true), chromeMat);
        bell.material.side = THREE.DoubleSide;
        bell.rotation.x = Math.PI / 2;
        bell.position.set(e.x, e.y, e.z + e.len / 2 - 0.05);
        this.body.add(bell);
      }
      const nozzle = new THREE.Mesh(new THREE.CircleGeometry(e.r * 0.75, 10), glowMat);
      nozzle.position.set(e.x, e.y, e.z + (e.x === 0 ? e.len - 0.05 : 0) + 0.002);
      this.body.add(nozzle);
    }

    // Exhaust flames
    this.flameMat = new THREE.MeshBasicMaterial({
      color: 0x66e0ff,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    for (const e of engines) {
      const flame = new THREE.Mesh(new THREE.ConeGeometry(e.flame, 1, 10, 1, true), this.flameMat);
      flame.rotation.x = Math.PI / 2; // tip points +z (backward)
      const baseZ = e.z + (e.x === 0 ? e.len - 0.05 : 0);
      flame.position.set(e.x, e.y, baseZ + 0.5);
      flame.userData.baseZ = baseZ;
      flame.userData.size = e.x === 0 ? 1.2 : 0.8;
      this.body.add(flame);
      this.flames.push(flame);
    }

    this.glow = new THREE.PointLight(0x66e0ff, 6, 8, 2);
    this.glow.position.set(0, 0.4, 1.6);
    this.body.add(this.glow);

    this.shadow = new THREE.Mesh(
      new THREE.CircleGeometry(1, 20),
      new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.45, depthWrite: false }),
    );
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.renderOrder = 1;

    this.body.scale.setScalar(SHIP_SCALE);
    // The ship is always near the camera, and must stay visible when it flies off into the sky.
    this.body.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.Material | undefined;
      if (m && 'fog' in m) (m as THREE.MeshBasicMaterial).fog = false;
    });
    this.object.add(this.body);
    this.sync(0, 0);
  }

  reset(): void {
    Object.assign(this.state, createShipState(this.spawn));
    this.object.visible = true;
    this.body.rotation.set(0, 0, 0);
  }

  /**
   * Copies physics state to the mesh and animates cosmetic bits.
   * `groundY` is the top of the tile under the ship, or null over a gap.
   */
  sync(time: number, groundY: number | null): void {
    const s = this.state;
    this.object.position.set(s.x, s.y, s.z);

    // Bank into turns, pitch with vertical velocity.
    this.body.rotation.z = THREE.MathUtils.lerp(this.body.rotation.z, -s.vx * 0.05, 0.2);
    this.body.rotation.x = THREE.MathUtils.lerp(this.body.rotation.x, THREE.MathUtils.clamp(s.vy * 0.025, -0.35, s.status === 'warp' ? 0.6 : 0.35), 0.2);

    const thrust = Math.min(3, (s.speed + s.boost * 1.5) / 35);
    this.flames.forEach((f, i) => {
      const flicker = 0.85 + 0.15 * Math.sin(time * 60 + i * 2.1);
      f.scale.set(1, (0.3 + thrust * 1.2 * flicker) * f.userData.size, 1);
      f.position.z = f.userData.baseZ + f.scale.y * 0.5;
    });
    this.glow.intensity = 3 + thrust * 6;
    this.flameMat.color.setHex(s.boost > 1 ? 0x7dffb0 : 0x66e0ff);
    this.glow.color.setHex(s.boost > 1 ? 0x7dffb0 : 0x66e0ff);

    // Shadow: shrinks and fades with height; hidden over gaps.
    const h = groundY === null ? Infinity : s.y - groundY;
    this.shadow.visible = h >= -0.05 && h < 8 && s.status !== 'crashed';
    if (this.shadow.visible) {
      const k = 1 / (1 + h * 0.25);
      this.shadow.position.set(s.x, (groundY ?? 0) + 0.015, s.z + 0.1);
      this.shadow.scale.set(0.95 * SHIP_SCALE * k, 1.25 * SHIP_SCALE * k, 1);
      (this.shadow.material as THREE.MeshBasicMaterial).opacity = 0.5 * k;
    }

    // Crash: blink.
    this.object.visible = s.status !== 'crashed' || Math.sin(time * 40) > 0;
  }
}
