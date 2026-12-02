// Ship: state + a retro-futurist rocket (faceted two-tone fuselage, bubble canopy, tail fins, chrome).
import * as THREE from 'three';

/** Collision box size. Ship position is the bottom-center of this box. */
export const SHIP_SIZE = { w: 1.2, h: 0.5, d: 2 };

/** Visual scale of the mesh relative to the collision box (cosmetic only). */
const SHIP_SCALE = 1.3;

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
  private readonly beacon: THREE.Mesh;
  private readonly beaconMat: THREE.MeshBasicMaterial;

  constructor(private readonly spawn: Vec3Like) {
    this.state = createShipState(spawn);

    // Retro-futurist palette: candy coral + cream two-tone, teal fins, lots of chrome.
    const paintMat = new THREE.MeshPhongMaterial({ vertexColors: true, specular: 0xffffff, shininess: 70, flatShading: true });
    const finMat = new THREE.MeshPhongMaterial({ color: 0x24d8c8, emissive: 0x06302c, specular: 0xffffff, shininess: 80, flatShading: true });
    const chromeMat = new THREE.MeshPhongMaterial({ color: 0xc8d0e0, emissive: 0x202430, specular: 0xffffff, shininess: 140, flatShading: true });
    const darkMat = new THREE.MeshPhongMaterial({ color: 0x24263a, specular: 0x505070, shininess: 30, flatShading: true });
    const glassMat = new THREE.MeshPhongMaterial({
      color: 0x8ff4ff,
      emissive: 0x0a3040,
      specular: 0xffffff,
      shininess: 150,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
      flatShading: true,
    });
    const glowMat = new THREE.MeshBasicMaterial({ color: 0xffe08f });
    const portMat = new THREE.MeshBasicMaterial({ color: 0x7ff8ff });
    this.beaconMat = new THREE.MeshBasicMaterial({ color: 0xff3c8c });
    const tailLightMat = new THREE.MeshBasicMaterial({ color: 0xff3030 });

    // Rounded rocket fuselage: a faceted lathe, flattened, nose toward -z.
    // Faces are painted per triangle: coral top, cream belly and a cream racing stripe.
    const BODY_Y = 0.3;
    const profile = [
      [0, -1.0],
      [0.2, -1.0],
      [0.3, -0.82],
      [0.37, -0.35],
      [0.35, 0.25],
      [0.28, 0.75],
      [0.16, 1.08],
      [0.05, 1.26],
      [0, 1.3],
    ].map(([r, y]) => new THREE.Vector2(r, y));
    let hull: THREE.BufferGeometry = new THREE.LatheGeometry(profile, 12);
    hull.rotateX(-Math.PI / 2);
    hull.scale(1.15, 0.78, 1);
    hull = hull.toNonIndexed();
    hull.computeVertexNormals();
    const hp = hull.getAttribute('position');
    const cols = new Float32Array(hp.count * 3);
    const coral = new THREE.Color(0xff5a78);
    const cream = new THREE.Color(0xfff0d0);
    for (let i = 0; i < hp.count; i += 3) {
      const cy = (hp.getY(i) + hp.getY(i + 1) + hp.getY(i + 2)) / 3;
      const cx = (hp.getX(i) + hp.getX(i + 1) + hp.getX(i + 2)) / 3;
      const c = cy < -0.02 || (Math.abs(cx) < 0.08 && cy > 0.15) ? cream : coral;
      for (let k = 0; k < 3; k++) cols.set([c.r, c.g, c.b], (i + k) * 3);
    }
    hull.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    const fuselage = new THREE.Mesh(hull, paintMat);
    fuselage.position.y = BODY_Y;
    this.body.add(fuselage);

    // Chrome nose tip and a chrome belt around the middle
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.22, 8), chromeMat);
    tip.rotation.x = -Math.PI / 2;
    tip.position.set(0, BODY_Y, -1.36);
    this.body.add(tip);
    const belt = new THREE.Mesh(new THREE.TorusGeometry(0.4, 0.025, 4, 14), chromeMat);
    belt.scale.set(1.06, 0.78, 1);
    belt.position.set(0, BODY_Y, 0.42);
    this.body.add(belt);

    // Big bubble canopy with a chrome collar and a helmeted pilot inside
    const dome = new THREE.Mesh(new THREE.SphereGeometry(0.3, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), glassMat);
    dome.scale.set(1, 0.95, 1.45);
    dome.position.set(0, BODY_Y + 0.17, -0.2);
    dome.renderOrder = 2;
    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.035, 4, 16), chromeMat);
    collar.rotation.x = Math.PI / 2;
    collar.scale.set(1, 1.45, 1);
    collar.position.copy(dome.position);
    const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 6), new THREE.MeshPhongMaterial({ color: 0xffffff, specular: 0xffffff, shininess: 90, flatShading: true }));
    helmet.position.set(0, BODY_Y + 0.29, -0.12);
    const visor = new THREE.Mesh(new THREE.SphereGeometry(0.075, 8, 4), darkMat);
    visor.scale.set(1, 0.6, 0.6);
    visor.position.set(0, BODY_Y + 0.3, -0.2);
    this.body.add(dome, collar, helmet, visor);

    // Portholes along each flank
    for (const side of [-1, 1]) {
      for (const z of [0.18, 0.5]) {
        const port = new THREE.Mesh(new THREE.CircleGeometry(0.06, 8), portMat);
        port.position.set(side * 0.41, BODY_Y + 0.04, z);
        port.rotation.y = side * Math.PI / 2;
        const rim = new THREE.Mesh(new THREE.TorusGeometry(0.065, 0.014, 4, 8), chromeMat);
        rim.position.copy(port.position);
        rim.rotation.y = side * Math.PI / 2;
        this.body.add(port, rim);
      }
    }

    // Stubby swept wings with chrome ball tips
    const wingPts: [number, number][] = [
      [0.3, -0.05],
      [0.92, 0.38],
      [0.92, 0.62],
      [0.3, 0.72],
    ];
    for (const side of [-1, 1]) {
      const wing = new THREE.Mesh(plate(wingPts.map(([x, z]) => [x * side, z] as [number, number]), 0.06), finMat);
      wing.position.y = 0.24;
      wing.rotation.z = side * 0.06;
      this.body.add(wing);
      const ball = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 6), chromeMat);
      ball.position.set(side * 0.95, 0.27, 0.5);
      this.body.add(ball);
    }

    // Tall swept tail fins (50s-car style) with red tail lights
    for (const side of [-1, 1]) {
      const tail = new THREE.Mesh(
        fin(
          [
            [0.25, 0],
            [0.95, 0],
            [1.1, 0.56],
            [0.9, 0.56],
          ],
          0.05,
        ),
        finMat,
      );
      tail.position.set(side * 0.24, BODY_Y + 0.12, 0);
      tail.rotation.z = -side * 0.42;
      this.body.add(tail);
      const light = new THREE.Mesh(new THREE.SphereGeometry(0.05, 6, 4), tailLightMat);
      const s = Math.sin(0.42);
      const c = Math.cos(0.42);
      light.position.set(side * (0.24 + 0.55 * s), BODY_Y + 0.12 + 0.55 * c, 1.05);
      this.body.add(light);
    }

    // Antenna with a blinking beacon
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.4, 4), chromeMat);
    mast.position.set(0, BODY_Y + 0.42, 0.42);
    mast.rotation.x = 0.35;
    this.beacon = new THREE.Mesh(new THREE.SphereGeometry(0.045, 6, 4), this.beaconMat);
    this.beacon.position.set(0, BODY_Y + 0.61, 0.49);
    this.body.add(mast, this.beacon);

    // Main rocket nozzle + two booster pods under the wings
    const engines = [
      { x: 0, y: BODY_Y, z: 1.0, r: 0.2, len: 0.22, flame: 0.16 },
      { x: -0.62, y: 0.2, z: 0.85, r: 0.09, len: 0.75, flame: 0.08 },
      { x: 0.62, y: 0.2, z: 0.85, r: 0.09, len: 0.75, flame: 0.08 },
    ];
    for (const e of engines) {
      if (e.x !== 0) {
        const pod = new THREE.Mesh(new THREE.CylinderGeometry(e.r, e.r * 0.8, e.len, 8), chromeMat);
        pod.rotation.x = Math.PI / 2;
        pod.position.set(e.x, e.y, e.z - e.len / 2);
        const cap = new THREE.Mesh(new THREE.SphereGeometry(e.r, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2), this.beaconMat);
        cap.rotation.x = -Math.PI / 2;
        cap.position.set(e.x, e.y, e.z - e.len);
        this.body.add(pod, cap);
      } else {
        const bell = new THREE.Mesh(new THREE.CylinderGeometry(e.r * 0.8, e.r, e.len, 10, 1, true), chromeMat);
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
      color: 0xffb040,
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
      flame.userData.size = e.x === 0 ? 1.4 : 0.8;
      this.body.add(flame);
      this.flames.push(flame);
    }

    this.glow = new THREE.PointLight(0xffa040, 6, 8, 2);
    this.glow.position.set(0, 0.4, 1.6);
    this.body.add(this.glow);

    this.shadow = new THREE.Mesh(
      new THREE.CircleGeometry(1, 20),
      new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.45, depthWrite: false }),
    );
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.renderOrder = 1;

    this.body.scale.setScalar(SHIP_SCALE);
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
      f.scale.set(1, (0.3 + thrust * 1.2 * flicker) * f.userData.size, 1);
      f.position.z = f.userData.baseZ + f.scale.y * 0.5;
    });
    this.glow.intensity = 3 + thrust * 6;
    this.flameMat.color.setHex(s.boost > 1 ? 0x7dffb0 : 0xffb040);
    this.glow.color.setHex(s.boost > 1 ? 0x7dffb0 : 0xffa040);
    const blink = Math.sin(time * 6) > 0;
    this.beaconMat.color.setHex(blink ? 0xff3c8c : 0x501028);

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
