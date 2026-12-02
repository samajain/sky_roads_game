// Warp-speed star streaks: lines in a tunnel around the camera that rush toward it.
// Shown while the ship takes off to interstellar space after overrunning the goal pad.
import * as THREE from 'three';

const COUNT = 420;
const DEPTH = 320;

export class WarpStreaks {
  readonly object: THREE.LineSegments;
  private readonly pos: Float32Array;
  private readonly z: Float32Array;
  private readonly xy: Float32Array;
  private readonly mat: THREE.LineBasicMaterial;

  constructor() {
    this.pos = new Float32Array(COUNT * 6);
    const col = new Float32Array(COUNT * 6);
    this.z = new Float32Array(COUNT);
    this.xy = new Float32Array(COUNT * 2);
    const palette = [0xffffff, 0x9fe8ff, 0xc8b0ff, 0xffe0a0].map((h) => new THREE.Color(h));
    for (let i = 0; i < COUNT; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = 4 + Math.pow(Math.random(), 0.6) * 60;
      this.xy[i * 2] = Math.cos(a) * r;
      this.xy[i * 2 + 1] = Math.sin(a) * r;
      this.z[i] = -Math.random() * DEPTH;
      const c = palette[i % palette.length];
      col.set([c.r, c.g, c.b, c.r * 0.1, c.g * 0.1, c.b * 0.1], i * 6); // bright head, dark tail
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    this.mat = new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: false,
      fog: false,
    });
    this.object = new THREE.LineSegments(g, this.mat);
    this.object.frustumCulled = false;
    this.object.renderOrder = 5;
    this.object.visible = false;
  }

  /** `intensity` 0..1 sets speed, streak length and opacity. Follows the camera. */
  update(camera: THREE.Camera, intensity: number, dt: number): void {
    this.object.visible = intensity > 0.01;
    if (!this.object.visible) return;
    this.object.position.copy(camera.position);
    this.object.quaternion.copy(camera.quaternion);
    this.mat.opacity = intensity;
    const speed = 80 + 900 * intensity;
    const len = 2 + 70 * intensity * intensity;
    for (let i = 0; i < COUNT; i++) {
      let z = this.z[i] + speed * dt;
      if (z > 0) z -= DEPTH;
      this.z[i] = z;
      const x = this.xy[i * 2];
      const y = this.xy[i * 2 + 1];
      this.pos.set([x, y, z, x, y, z - len], i * 6);
    }
    this.object.geometry.attributes.position.needsUpdate = true;
  }
}
