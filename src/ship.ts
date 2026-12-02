// Ship: state + wedge-shaped mesh with an engine glow.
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

/** Low-poly wedge: nose at -z, flat back at +z. */
function wedgeGeometry(): THREE.BufferGeometry {
  const n = [0, 0.12, -1.0];
  const bl = [-0.6, 0, 0.9];
  const br = [0.6, 0, 0.9];
  const tl = [-0.35, 0.45, 0.9];
  const tr = [0.35, 0.45, 0.9];
  const tris = [
    [n, br, bl], // bottom
    [n, tl, tr], // top
    [n, bl, tl], // left
    [n, tr, br], // right
    [bl, br, tr], // back
    [bl, tr, tl],
  ];
  const pos = new Float32Array(tris.flat(2));
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

export class Ship {
  readonly state: ShipState;
  readonly object = new THREE.Group();
  private readonly body = new THREE.Group();
  private readonly flame: THREE.Mesh;
  private readonly glow: THREE.PointLight;

  constructor(private readonly spawn: Vec3Like) {
    this.state = createShipState(spawn);

    const hullMat = new THREE.MeshStandardMaterial({
      color: 0xd8dcef,
      metalness: 0.6,
      roughness: 0.3,
      flatShading: true,
    });
    const hull = new THREE.Mesh(wedgeGeometry(), hullMat);
    this.body.add(hull);

    const hullEdges = new THREE.LineSegments(
      new THREE.EdgesGeometry(hull.geometry),
      new THREE.LineBasicMaterial({ color: 0x5ad1ff }),
    );
    this.body.add(hullEdges);

    // Cockpit canopy
    const canopy = new THREE.Mesh(
      new THREE.ConeGeometry(0.18, 0.7, 4),
      new THREE.MeshStandardMaterial({ color: 0x1a0a40, emissive: 0x6a3dff, emissiveIntensity: 0.6, flatShading: true }),
    );
    canopy.rotation.x = -Math.PI / 2;
    canopy.position.set(0, 0.36, 0.15);
    this.body.add(canopy);

    // Side fins
    const finMat = new THREE.MeshStandardMaterial({ color: 0xff4de1, emissive: 0xff4de1, emissiveIntensity: 0.4 });
    for (const side of [-1, 1]) {
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.05, 0.7), finMat);
      fin.position.set(side * 0.68, 0.06, 0.55);
      this.body.add(fin);
    }

    // Engine flame
    this.flame = new THREE.Mesh(
      new THREE.ConeGeometry(0.22, 1, 12, 1, true),
      new THREE.MeshBasicMaterial({ color: 0x66e0ff, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    this.flame.rotation.x = Math.PI / 2; // tip points +z (backward)
    this.flame.position.set(0, 0.22, 1.3);
    this.body.add(this.flame);

    this.glow = new THREE.PointLight(0x66e0ff, 6, 8, 2);
    this.glow.position.set(0, 0.4, 1.4);
    this.body.add(this.glow);

    this.object.add(this.body);
    this.sync(0);
  }

  reset(): void {
    Object.assign(this.state, createShipState(this.spawn));
    this.object.visible = true;
    this.body.rotation.set(0, 0, 0);
  }

  /** Copies physics state to the mesh and animates cosmetic bits. */
  sync(time: number): void {
    const s = this.state;
    this.object.position.set(s.x, s.y, s.z);

    // Bank into turns, pitch with vertical velocity.
    this.body.rotation.z = THREE.MathUtils.lerp(this.body.rotation.z, -s.vx * 0.045, 0.2);
    this.body.rotation.x = THREE.MathUtils.lerp(this.body.rotation.x, THREE.MathUtils.clamp(s.vy * 0.025, -0.35, 0.35), 0.2);

    const thrust = (s.speed + s.boost * 1.5) / 35;
    const flicker = 0.85 + 0.15 * Math.sin(time * 60);
    this.flame.scale.set(1, 0.4 + thrust * 1.4 * flicker, 1);
    this.flame.position.z = 0.9 + this.flame.scale.y * 0.5;
    this.glow.intensity = 3 + thrust * 6;
    (this.flame.material as THREE.MeshBasicMaterial).color.setHex(s.boost > 1 ? 0x7dffb0 : 0x66e0ff);

    // Crash: blink.
    this.object.visible = s.status !== 'crashed' || Math.sin(time * 40) > 0;
  }
}
