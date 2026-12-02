// Ship: state + a low-poly 3D fighter (lofted fuselage, canopy, swept wings, twin engines, tail fins).
import * as THREE from 'three';

/** Collision box size. Ship position is the bottom-center of this box. */
export const SHIP_SIZE = { w: 1.2, h: 0.5, d: 2 };

export type ShipStatus = 'playing' | 'crashed' | 'fell' | 'won';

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

interface Station {
  z: number; // position along the body (nose is -z)
  w: number; // half width
  top: number; // height above the centerline
  bot: number; // depth below the centerline
  y: number; // centerline height
}

/** Lofts a closed hull through cross-section stations (7-sided section, flat-shaded). */
function loft(stations: Station[]): THREE.BufferGeometry {
  const ring = (s: Station): THREE.Vector3[] =>
    [
      [0, s.top],
      [0.62 * s.w, 0.7 * s.top],
      [s.w, 0],
      [0.55 * s.w, -s.bot],
      [-0.55 * s.w, -s.bot],
      [-s.w, 0],
      [-0.62 * s.w, 0.7 * s.top],
    ].map(([x, y]) => new THREE.Vector3(x, s.y + y, s.z));

  const rings = stations.map(ring);
  const n = rings[0].length;
  const pos: number[] = [];
  const tri = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3) => pos.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);

  for (let i = 0; i < rings.length - 1; i++) {
    const A = rings[i];
    const B = rings[i + 1];
    for (let k = 0; k < n; k++) {
      const k2 = (k + 1) % n;
      tri(A[k], B[k], B[k2]);
      tri(A[k], B[k2], A[k2]);
    }
  }
  // end caps (front faces -z, back faces +z)
  const F = rings[0];
  const Bk = rings[rings.length - 1];
  const cf = F.reduce((v, p) => v.add(p), new THREE.Vector3()).divideScalar(n);
  const cb = Bk.reduce((v, p) => v.add(p), new THREE.Vector3()).divideScalar(n);
  for (let k = 0; k < n; k++) {
    const k2 = (k + 1) % n;
    tri(cf, F[k], F[k2]);
    tri(cb, Bk[k2], Bk[k]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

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

    const hullMat = new THREE.MeshPhongMaterial({ color: 0xdfe3f0, specular: 0x8890b0, shininess: 60, flatShading: true });
    const darkMat = new THREE.MeshPhongMaterial({ color: 0x2c2f48, specular: 0x404060, shininess: 30, flatShading: true });
    const accentMat = new THREE.MeshPhongMaterial({ color: 0xff3cb4, emissive: 0x401030, specular: 0xffffff, shininess: 50, flatShading: true });
    const glassMat = new THREE.MeshPhongMaterial({ color: 0x103060, emissive: 0x0a1a40, specular: 0xbfe8ff, shininess: 120, flatShading: true });
    const glowMat = new THREE.MeshBasicMaterial({ color: 0x8ff0ff });

    // Fuselage
    this.body.add(
      new THREE.Mesh(
        loft([
          { z: -1.2, w: 0.02, top: 0.02, bot: 0.02, y: 0.17 },
          { z: -0.8, w: 0.16, top: 0.09, bot: 0.07, y: 0.2 },
          { z: -0.25, w: 0.28, top: 0.19, bot: 0.11, y: 0.22 },
          { z: 0.45, w: 0.32, top: 0.2, bot: 0.13, y: 0.23 },
          { z: 0.95, w: 0.25, top: 0.14, bot: 0.11, y: 0.23 },
        ]),
        hullMat,
      ),
    );

    // Dark belly and an accent stripe on the nose
    this.body.add(
      new THREE.Mesh(
        loft([
          { z: -0.7, w: 0.1, top: 0.01, bot: 0.03, y: 0.12 },
          { z: 0.9, w: 0.22, top: 0.01, bot: 0.05, y: 0.11 },
        ]),
        darkMat,
      ),
    );
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.02, 0.7), accentMat);
    stripe.position.set(0, 0.32, -0.75);
    stripe.rotation.x = -0.2;
    this.body.add(stripe);

    // Canopy
    const canopy = new THREE.Mesh(new THREE.SphereGeometry(1, 8, 6), glassMat);
    canopy.scale.set(0.16, 0.13, 0.42);
    canopy.position.set(0, 0.39, -0.12);
    this.body.add(canopy);
    const frame = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.03, 0.05), darkMat);
    frame.position.set(0, 0.41, 0.25);
    this.body.add(frame);

    // Swept wings with slight dihedral + accent tips
    const wingPts: [number, number][] = [
      [0.2, -0.25],
      [0.98, 0.42],
      [1.02, 0.72],
      [0.2, 0.78],
    ];
    for (const side of [-1, 1]) {
      const wing = new THREE.Mesh(plate(wingPts.map(([x, z]) => [x * side, z] as [number, number]), 0.05), hullMat);
      wing.position.y = 0.19;
      wing.rotation.z = side * 0.09;
      this.body.add(wing);

      const tip = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.07, 0.36), accentMat);
      tip.position.set(side * 0.99, 0.18 + 0.09 * 0.99, 0.57);
      this.body.add(tip);
    }

    // Twin engine nacelles: intake ring, glowing nozzle, canted tail fin
    for (const side of [-1, 1]) {
      const nac = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.1, 0.95, 8), darkMat);
      nac.rotation.x = Math.PI / 2;
      nac.position.set(side * 0.43, 0.2, 0.47);
      this.body.add(nac);

      const intake = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.125, 0.12, 8), hullMat);
      intake.rotation.x = Math.PI / 2;
      intake.position.set(side * 0.43, 0.2, -0.02);
      this.body.add(intake);

      const nozzle = new THREE.Mesh(new THREE.CircleGeometry(0.085, 10), glowMat);
      nozzle.position.set(side * 0.43, 0.2, 0.951);
      this.body.add(nozzle);

      const tail = new THREE.Mesh(
        fin(
          [
            [0.35, 0],
            [0.92, 0],
            [0.98, 0.36],
            [0.74, 0.36],
          ],
          0.04,
        ),
        accentMat,
      );
      tail.position.set(side * 0.43, 0.28, 0);
      tail.rotation.z = -side * 0.28;
      this.body.add(tail);
    }

    // Exhaust flames
    this.flameMat = new THREE.MeshBasicMaterial({
      color: 0x66e0ff,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    for (const side of [-1, 1]) {
      const flame = new THREE.Mesh(new THREE.ConeGeometry(0.09, 1, 10, 1, true), this.flameMat);
      flame.rotation.x = Math.PI / 2; // tip points +z (backward)
      flame.position.set(side * 0.43, 0.2, 1.3);
      this.body.add(flame);
      this.flames.push(flame);
    }

    this.glow = new THREE.PointLight(0x66e0ff, 6, 8, 2);
    this.glow.position.set(0, 0.4, 1.4);
    this.body.add(this.glow);

    this.shadow = new THREE.Mesh(
      new THREE.CircleGeometry(1, 20),
      new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.45, depthWrite: false }),
    );
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.renderOrder = 1;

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
    this.body.rotation.x = THREE.MathUtils.lerp(this.body.rotation.x, THREE.MathUtils.clamp(s.vy * 0.025, -0.35, 0.35), 0.2);

    const thrust = (s.speed + s.boost * 1.5) / 35;
    this.flames.forEach((f, i) => {
      const flicker = 0.85 + 0.15 * Math.sin(time * 60 + i * 2.1);
      f.scale.set(1, 0.3 + thrust * 1.2 * flicker, 1);
      f.position.z = 0.95 + f.scale.y * 0.5;
    });
    this.glow.intensity = 3 + thrust * 6;
    this.flameMat.color.setHex(s.boost > 1 ? 0x7dffb0 : 0x66e0ff);

    // Shadow: shrinks and fades with height; hidden over gaps.
    const h = groundY === null ? Infinity : s.y - groundY;
    this.shadow.visible = h >= -0.05 && h < 8 && s.status !== 'crashed';
    if (this.shadow.visible) {
      const k = 1 / (1 + h * 0.25);
      this.shadow.position.set(s.x, (groundY ?? 0) + 0.015, s.z + 0.1);
      this.shadow.scale.set(0.95 * k, 1.25 * k, 1);
      (this.shadow.material as THREE.MeshBasicMaterial).opacity = 0.5 * k;
    }

    // Crash: blink.
    this.object.visible = s.status !== 'crashed' || Math.sin(time * 40) > 0;
  }
}
