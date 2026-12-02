// Space backdrops: one per level. Each backdrop is a group that follows the camera's position
// (like a skybox), so its objects always look infinitely far away. Nothing here is fogged.
import * as THREE from 'three';

export type BackdropId = 'gasGiant' | 'nebula' | 'pulsar' | 'supernova' | 'blackHole' | 'galaxy' | 'comet' | 'asteroids' | 'wormhole' | 'quasar';

export interface Backdrop {
  group: THREE.Group;
  update(time: number, camera: THREE.Camera): void;
  dispose(): void;
}

// ---------- helpers ----------

/** Deterministic PRNG so each backdrop looks the same every run. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function canvasTexture(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, nearest = false): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  if (nearest) {
    t.magFilter = THREE.NearestFilter;
    t.minFilter = THREE.NearestFilter;
    t.generateMipmaps = false;
  }
  return t;
}

/** Soft radial glow, white center fading to transparent. */
function glowTexture(): THREE.CanvasTexture {
  return canvasTexture(64, 64, (g) => {
    const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grd.addColorStop(0, 'rgba(255,255,255,1)');
    grd.addColorStop(0.2, 'rgba(255,255,255,0.6)');
    grd.addColorStop(0.5, 'rgba(255,255,255,0.15)');
    grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, 64, 64);
  });
}

/** Thin bright ring (shock shells, photon rings). `at` is the ring radius as a fraction of the sprite. */
function ringTexture(at = 0.8, width = 0.08): THREE.CanvasTexture {
  return canvasTexture(128, 128, (g) => {
    const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    const a = Math.max(0, at - width);
    const b = Math.min(1, at + width);
    grd.addColorStop(0, 'rgba(255,255,255,0)');
    grd.addColorStop(a, 'rgba(255,255,255,0.05)');
    grd.addColorStop(at, 'rgba(255,255,255,1)');
    grd.addColorStop(b, 'rgba(255,255,255,0.05)');
    grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, 128, 128);
  });
}

/** Lumpy cloud texture for nebulae. */
function cloudTexture(seed: number): THREE.CanvasTexture {
  const r = rng(seed);
  return canvasTexture(64, 64, (g) => {
    g.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 14; i++) {
      const x = 16 + r() * 32;
      const y = 16 + r() * 32;
      const rad = 6 + r() * 18;
      const grd = g.createRadialGradient(x, y, 0, x, y, rad);
      grd.addColorStop(0, `rgba(255,255,255,${0.15 + r() * 0.2})`);
      grd.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = grd;
      g.fillRect(0, 0, 64, 64);
    }
  });
}

interface SpriteOpts {
  map?: THREE.Texture;
  opacity?: number;
  additive?: boolean;
}

function sprite(color: THREE.ColorRepresentation, size: number, opts: SpriteOpts = {}): THREE.Sprite {
  const s = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: opts.map ?? glowTexture(),
      color,
      transparent: true,
      opacity: opts.opacity ?? 1,
      blending: opts.additive === false ? THREE.NormalBlending : THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    }),
  );
  s.scale.set(size, size, 1);
  return s;
}

const STAR_COLORS = [0xffffff, 0xcfe0ff, 0xfff2c0, 0xffd0d0, 0xa8c8ff];

/** A shell of single-pixel stars. */
function stars(count: number, radius: number, size: number, seed: number, colors = STAR_COLORS): THREE.Points {
  const r = rng(seed);
  const pos = new Float32Array(count * 3);
  const col = new Float32Array(count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < count; i++) {
    const u = r() * 2 - 1;
    const th = r() * Math.PI * 2;
    const s = Math.sqrt(1 - u * u);
    const rad = radius * (0.9 + r() * 0.1);
    pos.set([s * Math.cos(th) * rad, u * rad, s * Math.sin(th) * rad], i * 3);
    c.setHex(colors[Math.floor(r() * colors.length)]).multiplyScalar(0.55 + r() * 0.45);
    col.set([c.r, c.g, c.b], i * 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return new THREE.Points(
    g,
    new THREE.PointsMaterial({ size, sizeAttenuation: false, vertexColors: true, fog: false, depthWrite: false }),
  );
}

function starLayers(seed: number): THREE.Group {
  const g = new THREE.Group();
  g.add(stars(4200, 950, 1, seed));
  g.add(stars(380, 950, 2, seed + 1));
  g.add(stars(40, 950, 3, seed + 2, [0xffffff, 0x9fe8ff, 0xffe08a, 0xff9ad8]));
  return g;
}

const DOME_VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const DOME_FRAG = /* glsl */ `
uniform vec3 base;
uniform vec3 colA;
uniform vec3 colB;
uniform vec3 colC;
uniform vec3 haze;
uniform vec3 bandN;
uniform float seed;
uniform float strength;
varying vec3 vDir;

float hash(vec3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
float noise(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x), mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x), mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
float fbm(vec3 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 5; i++) {
    v += a * noise(p);
    p = p * 2.03 + 11.7;
    a *= 0.5;
  }
  return v;
}

void main() {
  vec3 d = normalize(vDir);
  float band = exp(-pow(dot(d, normalize(bandN)) * 2.6, 2.0));
  float n1 = fbm(d * 2.2 + seed);
  float n2 = fbm(d * 4.5 - seed * 1.7 + n1 * 1.5);
  float dust = smoothstep(0.5, 0.75, fbm(d * 8.0 + seed * 0.3 + n2));
  vec3 col = base;
  col += colA * pow(n1, 2.2) * 1.8 * (0.35 + band);
  col += colB * smoothstep(0.42, 0.85, n2) * 1.3 * (0.2 + band);
  col += colC * pow(n1 * n2 * 2.0, 4.0) * 1.6;
  col *= 1.0 - 0.55 * dust * band;
  // Haze toward the horizon so the fogged far end of the track blends in.
  col = mix(haze, col * strength, smoothstep(-0.25, 0.1, d.y));
  gl_FragColor = vec4(col, 1.0);
}`;

interface DomeOpts {
  base: THREE.ColorRepresentation;
  a: THREE.ColorRepresentation;
  b: THREE.ColorRepresentation;
  c: THREE.ColorRepresentation;
  haze: THREE.ColorRepresentation;
  band?: [number, number, number];
  seed?: number;
  strength?: number;
}

/** Procedural nebula sky: colored clouds concentrated along a milky band, with dark dust lanes. */
function skyDome(o: DomeOpts): THREE.Mesh {
  const m = new THREE.Mesh(
    new THREE.SphereGeometry(990, 48, 24),
    new THREE.ShaderMaterial({
      uniforms: {
        base: { value: new THREE.Color(o.base) },
        colA: { value: new THREE.Color(o.a) },
        colB: { value: new THREE.Color(o.b) },
        colC: { value: new THREE.Color(o.c) },
        haze: { value: new THREE.Color(o.haze) },
        bandN: { value: new THREE.Vector3(...(o.band ?? [0.3, 1, 0.25])) },
        seed: { value: o.seed ?? 1 },
        strength: { value: o.strength ?? 1 },
      },
      vertexShader: DOME_VERT,
      fragmentShader: DOME_FRAG,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    }),
  );
  m.renderOrder = -10;
  return m;
}

/** Pixel-art planet surface: horizontal bands plus a few spots/craters. */
function planetTexture(colors: string[], seed: number, opts: { bands?: boolean; spots?: number } = {}): THREE.CanvasTexture {
  const r = rng(seed);
  return canvasTexture(
    64,
    32,
    (g) => {
      if (opts.bands !== false) {
        let y = 0;
        while (y < 32) {
          const h = 1 + Math.floor(r() * 4);
          g.fillStyle = colors[Math.floor(r() * colors.length)];
          g.fillRect(0, y, 64, h);
          // wobbly band edges
          for (let x = 0; x < 64; x += 2) if (r() < 0.3) g.fillRect(x, y - 1, 2, 1);
          y += h;
        }
      } else {
        g.fillStyle = colors[0];
        g.fillRect(0, 0, 64, 32);
        for (let i = 0; i < 300; i++) {
          g.fillStyle = colors[1 + Math.floor(r() * (colors.length - 1))];
          g.fillRect(Math.floor(r() * 64), Math.floor(r() * 32), 1 + Math.floor(r() * 3), 1);
        }
      }
      for (let i = 0; i < (opts.spots ?? 0); i++) {
        const x = r() * 64;
        const y = 6 + r() * 20;
        const rad = 1 + r() * 3;
        g.fillStyle = colors[colors.length - 1];
        g.beginPath();
        g.ellipse(x, y, rad * 1.6, rad, 0, 0, Math.PI * 2);
        g.fill();
      }
    },
    true,
  );
}

const PLANET_VERT = /* glsl */ `
varying vec2 vUv;
varying vec3 vWorldN;
varying vec3 vViewN;
void main() {
  vUv = uv;
  vWorldN = normalize(mat3(modelMatrix) * normal);
  vViewN = normalize(normalMatrix * normal);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const PLANET_FRAG = /* glsl */ `
uniform sampler2D map;
uniform vec3 lightDir;
uniform vec3 atmo;
uniform float ambient;
varying vec2 vUv;
varying vec3 vWorldN;
varying vec3 vViewN;
void main() {
  vec3 c = texture2D(map, vUv).rgb;
  float d = max(dot(normalize(vWorldN), normalize(lightDir)), 0.0);
  float rim = pow(1.0 - abs(normalize(vViewN).z), 3.0);
  gl_FragColor = vec4(c * (ambient + d) + atmo * rim * (0.25 + d), 1.0);
}`;

function planet(radius: number, map: THREE.Texture, lightDir: THREE.Vector3, atmo: THREE.ColorRepresentation, ambient = 0.04): THREE.Mesh {
  return new THREE.Mesh(
    new THREE.SphereGeometry(radius, 32, 16),
    new THREE.ShaderMaterial({
      uniforms: {
        map: { value: map },
        lightDir: { value: lightDir.clone().normalize() },
        atmo: { value: new THREE.Color(atmo) },
        ambient: { value: ambient },
      },
      vertexShader: PLANET_VERT,
      fragmentShader: PLANET_FRAG,
    }),
  );
}

/** Flat planetary ring with concentric bands (RingGeometry uses planar UVs, so draw circles). */
function planetRings(inner: number, outer: number, colors: string[], seed: number): THREE.Mesh {
  const r = rng(seed);
  const tex = canvasTexture(256, 256, (g) => {
    const start = (inner / outer) * 128;
    for (let rad = start; rad < 128; rad += 1.5) {
      g.strokeStyle = colors[Math.floor(r() * colors.length)];
      g.globalAlpha = r() < 0.15 ? 0.05 : 0.35 + r() * 0.6;
      g.lineWidth = 1.6;
      g.beginPath();
      g.arc(128, 128, rad, 0, Math.PI * 2);
      g.stroke();
    }
  });
  return new THREE.Mesh(
    new THREE.RingGeometry(inner, outer, 96, 1),
    new THREE.MeshBasicMaterial({ map: tex, transparent: true, side: THREE.DoubleSide, depthWrite: false, fog: false }),
  );
}

function disposeGroup(group: THREE.Object3D): void {
  group.traverse((o) => {
    const m = o as THREE.Mesh;
    m.geometry?.dispose();
    const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : [];
    for (const mat of mats) {
      for (const v of Object.values(mat)) if (v instanceof THREE.Texture) v.dispose();
      const u = (mat as THREE.ShaderMaterial).uniforms;
      if (u) for (const k of Object.keys(u)) if (u[k].value instanceof THREE.Texture) u[k].value.dispose();
      mat.dispose();
    }
  });
}

function makeBackdrop(group: THREE.Group, update: (time: number) => void = () => {}): Backdrop {
  return {
    group,
    update(time, camera) {
      group.position.copy(camera.position);
      update(time);
    },
    dispose: () => disposeGroup(group),
  };
}

const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);

// ---------- backdrops ----------

/** Ringed gas giant with a moon and a distant sun. */
function gasGiant(): Backdrop {
  const g = new THREE.Group();
  g.add(skyDome({ base: 0x02030c, a: 0x2438ff, b: 0xff4ab0, c: 0x40e8ff, haze: 0x020208, band: [0.5, 1, -0.3], seed: 3 }), starLayers(11));

  const sunPos = new THREE.Vector3(620, 340, -640);
  const sun = sprite(0xfff0c0, 260);
  sun.position.copy(sunPos);
  const sunCore = sprite(0xffffff, 60);
  sunCore.position.copy(sunPos);
  g.add(sun, sunCore);

  const pPos = new THREE.Vector3(-300, 130, -860);
  const giant = planet(
    210,
    planetTexture(['#d8a25e', '#b87a3c', '#e8c890', '#9a5a2a', '#f0dcb0'], 4, { spots: 2 }),
    sunPos.clone().sub(pPos),
    0xffc890,
  );
  giant.position.copy(pPos);
  giant.rotation.z = 0.25;
  const rings = planetRings(270, 440, ['#e8d0a0', '#b09070', '#806048', '#f0e8d0'], 9);
  rings.position.copy(pPos);
  rings.rotation.set(-1.25, 0.15, 0.25);
  g.add(giant, rings);

  const mPos = new THREE.Vector3(240, 250, -720);
  const moon = planet(38, planetTexture(['#8a8a96', '#6a6a74', '#a8a8b4', '#505058'], 21, { bands: false, spots: 6 }), sunPos.clone().sub(mPos), 0x8888aa);
  moon.position.copy(mPos);
  g.add(moon);

  return makeBackdrop(g, (t) => {
    giant.rotation.y = t * 0.02;
    moon.rotation.y = t * 0.05;
  });
}

/** Colorful emission nebula with a small red planet. */
function nebula(): Backdrop {
  const g = new THREE.Group();
  g.add(skyDome({ base: 0x0c0218, a: 0xff2a8a, b: 0x8a2aff, c: 0x30e0ff, haze: 0x0a0212, band: [-0.3, 1, 0.4], seed: 7, strength: 0.85 }), starLayers(22));
  const r = rng(5);
  const colors = [0xff3ca0, 0x9a3cff, 0x3cc8ff, 0xff6a3c, 0x40ffc0];
  const clouds: THREE.Sprite[] = [];
  for (let i = 0; i < 22; i++) {
    const s = sprite(colors[i % colors.length], 220 + r() * 380, { map: cloudTexture(100 + i), opacity: 0.35 + r() * 0.35 });
    s.position.set(-650 + r() * 1300, -40 + r() * 460, -820 - r() * 100);
    s.material.rotation = r() * Math.PI * 2;
    clouds.push(s);
    g.add(s);
  }
  // a few bright young stars inside the nebula
  for (let i = 0; i < 6; i++) {
    const s = sprite(0xe0f0ff, 30 + r() * 40);
    s.position.set(-500 + r() * 1000, 60 + r() * 320, -780);
    g.add(s);
  }
  const pPos = new THREE.Vector3(380, 190, -640);
  const red = planet(70, planetTexture(['#a8402a', '#7a2a1c', '#c86a40', '#4a1810'], 31, { bands: false, spots: 5 }), new THREE.Vector3(-1, 0.3, 0.4), 0xff7050);
  red.position.copy(pPos);
  g.add(red);

  return makeBackdrop(g, (t) => {
    clouds.forEach((c, i) => (c.material.rotation += (i % 2 ? 1 : -1) * 0.0004));
    red.rotation.y = t * 0.04;
  });
}

const BEAM_VERT = /* glsl */ `
varying float vH;
void main() {
  vH = position.y;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
const BEAM_FRAG = /* glsl */ `
uniform vec3 color;
uniform float len;
uniform float intensity;
varying float vH;
void main() {
  float t = clamp(vH / len, 0.0, 1.0);
  float a = pow(1.0 - t, 1.6) * intensity;
  gl_FragColor = vec4(color * a, 1.0);
}`;

/** Spinning neutron star sweeping two lighthouse beams; it flashes when a beam faces you. */
function pulsar(): Backdrop {
  const g = new THREE.Group();
  g.add(skyDome({ base: 0x010818, a: 0x1a5aff, b: 0x10ffc8, c: 0xa040ff, haze: 0x01060c, band: [0.8, 1, 0.1], seed: 13 }), starLayers(33));
  const pos = new THREE.Vector3(140, 200, -800);

  const halo = sprite(0x3c8cff, 520, { map: ringTexture(0.75, 0.25), opacity: 0.6 });
  halo.position.copy(pos);
  const nebula = sprite(0x3060ff, 900, { map: cloudTexture(77), opacity: 0.55 });
  nebula.position.copy(pos);
  g.add(nebula, halo);

  const axis = new THREE.Group();
  axis.position.copy(pos);
  axis.rotation.z = 0.45;
  axis.rotation.x = 0.3;
  const spinner = new THREE.Group();
  axis.add(spinner);
  const LEN = 520;
  const beamGeo = new THREE.CylinderGeometry(34, 0, LEN, 20, 1, true).translate(0, LEN / 2, 0);
  const beams: THREE.Mesh[] = [];
  for (const side of [0, Math.PI]) {
    const holder = new THREE.Group();
    holder.rotation.z = 0.75 + side; // tilt from spin axis
    const beam = new THREE.Mesh(
      beamGeo,
      new THREE.ShaderMaterial({
        uniforms: { color: { value: new THREE.Color(0x9fd8ff) }, len: { value: LEN }, intensity: { value: 0.9 } },
        vertexShader: BEAM_VERT,
        fragmentShader: BEAM_FRAG,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    holder.add(beam);
    spinner.add(holder);
    beams.push(beam);
  }
  g.add(axis);

  const core = sprite(0xffffff, 50);
  core.position.copy(pos);
  const flash = sprite(0x8fd0ff, 400, { opacity: 0 });
  flash.position.copy(pos);
  g.add(core, flash);

  const companion = sprite(0xffa060, 70);
  companion.position.set(-520, 300, -700);
  g.add(companion);

  const q = new THREE.Quaternion();
  const dir = new THREE.Vector3();
  const toCam = pos.clone().negate().normalize();
  return makeBackdrop(g, (t) => {
    spinner.rotation.y = t * 2.4;
    g.updateMatrixWorld();
    let facing = 0;
    for (const b of beams) {
      dir.set(0, 1, 0).applyQuaternion(b.getWorldQuaternion(q));
      facing = Math.max(facing, dir.dot(toCam));
    }
    const pulse = Math.pow(Math.max(0, facing), 6);
    core.scale.setScalar(40 + 200 * pulse);
    flash.material.opacity = 0.6 * pulse;
  });
}

/** Exploding star: a flash, expanding shock shells and debris, looping every 10 s. */
function supernova(): Backdrop {
  const g = new THREE.Group();
  g.add(skyDome({ base: 0x0c0302, a: 0xff4418, b: 0xffb020, c: 0x2a90ff, haze: 0x0c0403, band: [-0.6, 1, 0.2], seed: 19, strength: 0.75 }), starLayers(44));
  const pos = new THREE.Vector3(-160, 210, -840);

  // older remnant clouds that stay between explosions
  const r = rng(9);
  for (let i = 0; i < 8; i++) {
    const s = sprite(i % 2 ? 0xff5a2a : 0x3ca0ff, 260 + r() * 260, { map: cloudTexture(300 + i), opacity: 0.3 });
    s.position.set(pos.x - 200 + r() * 400, pos.y - 150 + r() * 300, pos.z - 40);
    g.add(s);
  }

  const core = sprite(0xfff4c8, 80);
  core.position.copy(pos);
  const shellA = sprite(0xff8a3c, 100, { map: ringTexture(0.8, 0.1) });
  const shellB = sprite(0x6ad0ff, 100, { map: ringTexture(0.8, 0.06) });
  shellA.position.copy(pos);
  shellB.position.copy(pos);

  const N = 900;
  const dpos = new Float32Array(N * 3);
  const dcol = new Float32Array(N * 3);
  const c = new THREE.Color();
  for (let i = 0; i < N; i++) {
    const u = r() * 2 - 1;
    const th = r() * Math.PI * 2;
    const s = Math.sqrt(1 - u * u);
    const k = 0.55 + r() * 0.45;
    dpos.set([s * Math.cos(th) * k, u * k, s * Math.sin(th) * k], i * 3);
    c.setHex([0xffe080, 0xff8040, 0xff4020, 0xffffff][Math.floor(r() * 4)]);
    dcol.set([c.r, c.g, c.b], i * 3);
  }
  const dg = new THREE.BufferGeometry();
  dg.setAttribute('position', new THREE.BufferAttribute(dpos, 3));
  dg.setAttribute('color', new THREE.BufferAttribute(dcol, 3));
  const debrisMat = new THREE.PointsMaterial({
    size: 2,
    sizeAttenuation: false,
    vertexColors: true,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    fog: false,
  });
  const debris = new THREE.Points(dg, debrisMat);
  debris.position.copy(pos);

  const flash = sprite(0xffffff, 1400, { opacity: 0 });
  flash.position.copy(pos);
  g.add(shellA, shellB, debris, core, flash);

  const PERIOD = 10;
  return makeBackdrop(g, (t) => {
    const p = (t % PERIOD) / PERIOD;
    const e = easeOut(p);
    shellA.scale.setScalar(60 + 760 * e);
    shellA.material.opacity = Math.pow(1 - p, 1.5);
    const pb = Math.max(0, p - 0.06) / 0.94;
    shellB.scale.setScalar(40 + 620 * easeOut(pb));
    shellB.material.opacity = Math.pow(1 - pb, 2) * 0.8;
    debris.scale.setScalar(20 + 520 * e);
    debrisMat.opacity = 1 - p;
    debris.rotation.y = t * 0.03;
    const burst = p < 0.06 ? 1 - p / 0.06 : 0;
    core.scale.setScalar(70 + 500 * burst + 8 * Math.sin(t * 7));
    flash.material.opacity = 0.7 * burst;
  });
}

const DISK_VERT = /* glsl */ `
varying vec2 vP;
void main() {
  vP = position.xy;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
const DISK_FRAG = /* glsl */ `
uniform float time;
uniform float inner;
uniform float outer;
uniform float intensity;
uniform float doppler;
varying vec2 vP;
void main() {
  float r = length(vP);
  float a = atan(vP.y, vP.x);
  float t = clamp((r - inner) / (outer - inner), 0.0, 1.0);
  float swirl = a + time * 0.8 / (0.25 + t) - t * 9.0;
  float bands = 0.55 + 0.45 * sin(swirl * 3.0) * sin(t * 38.0 + sin(a * 5.0) * 1.5);
  vec3 hot = mix(vec3(1.0, 0.96, 0.85), vec3(1.0, 0.5, 0.12), smoothstep(0.0, 0.45, t));
  hot = mix(hot, vec3(0.55, 0.06, 0.02), smoothstep(0.45, 1.0, t));
  float dop = mix(1.0, 0.6 + 0.6 * cos(a), doppler);
  float fade = smoothstep(0.0, 0.06, t) * (1.0 - smoothstep(0.7, 1.0, t));
  gl_FragColor = vec4(hot * bands * dop * fade * intensity, 1.0);
}`;

function diskMaterial(inner: number, outer: number, intensity: number, doppler: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      time: { value: 0 },
      inner: { value: inner },
      outer: { value: outer },
      intensity: { value: intensity },
      doppler: { value: doppler },
    },
    vertexShader: DISK_VERT,
    fragmentShader: DISK_FRAG,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

/** Black hole: event horizon, tilted accretion disk, lensed halo and photon ring. */
function blackHole(): Backdrop {
  const g = new THREE.Group();
  g.add(skyDome({ base: 0x040108, a: 0x6a18ff, b: 0xff5a18, c: 0xff2a90, haze: 0x000000, band: [0.1, 1, 0.5], seed: 23, strength: 0.9 }), starLayers(55));
  const pos = new THREE.Vector3(40, 200, -820);

  const glow = sprite(0xff6a20, 1000, { opacity: 0.35 });
  glow.position.copy(pos);
  g.add(glow);

  // Lensed image of the far side of the disk: a ring facing the camera, just behind the hole.
  const haloMat = diskMaterial(74, 190, 0.75, 0.0);
  const halo = new THREE.Mesh(new THREE.RingGeometry(74, 190, 128, 1), haloMat);
  halo.position.copy(pos).add(new THREE.Vector3(0, 0, -6));
  g.add(halo);

  const horizon = new THREE.Mesh(new THREE.SphereGeometry(72, 32, 16), new THREE.MeshBasicMaterial({ color: 0x000000, fog: false }));
  horizon.position.copy(pos);
  g.add(horizon);

  const diskMat = diskMaterial(84, 330, 1.2, 1.0);
  const disk = new THREE.Mesh(new THREE.RingGeometry(84, 330, 160, 1), diskMat);
  disk.position.copy(pos);
  disk.rotation.set(-Math.PI / 2 + 0.16, 0, 0.12);
  g.add(disk);

  const photon = sprite(0xfff0d0, 190, { map: ringTexture(0.78, 0.04), opacity: 0.9 });
  photon.position.copy(pos);
  g.add(photon);

  return makeBackdrop(g, (t) => {
    diskMat.uniforms.time.value = t;
    haloMat.uniforms.time.value = t * 0.9;
  });
}

/** Spiral galaxy with a glowing core and an orbiting binary star. */
function galaxy(): Backdrop {
  const g = new THREE.Group();
  g.add(skyDome({ base: 0x05020f, a: 0xc030ff, b: 0x3070ff, c: 0xffc050, haze: 0x04020c, band: [0.4, 1, -0.5], seed: 29, strength: 1.1 }), stars(2600, 950, 1, 66), stars(200, 950, 2, 67));
  const pos = new THREE.Vector3(-120, 230, -850);
  const r = rng(12);

  const N = 9000;
  const gp = new Float32Array(N * 3);
  const gc = new Float32Array(N * 3);
  const core = new THREE.Color(0xffe8b0);
  const arm = new THREE.Color(0x8fb0ff);
  const pink = new THREE.Color(0xff70b0);
  const c = new THREE.Color();
  for (let i = 0; i < N; i++) {
    const armIdx = i % 3;
    const d = Math.pow(r(), 0.7);
    const rad = d * 380;
    const theta = (armIdx * Math.PI * 2) / 3 + d * 5.5 + (r() - 0.5) * 0.6 * (1.2 - d);
    const y = (r() - 0.5) * 34 * (1 - d);
    gp.set([Math.cos(theta) * rad, y, Math.sin(theta) * rad], i * 3);
    c.copy(core).lerp(arm, Math.min(1, d * 1.3));
    if (r() < 0.05 && d > 0.3) c.copy(pink);
    c.multiplyScalar(0.7 + r() * 0.5);
    gc.set([c.r, c.g, c.b], i * 3);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(gp, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(gc, 3));
  const disc = new THREE.Points(
    geo,
    new THREE.PointsMaterial({ size: 1, sizeAttenuation: false, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }),
  );
  const tilt = new THREE.Group();
  tilt.position.copy(pos);
  tilt.rotation.set(1.1, 0, 0.35);
  tilt.add(disc);
  g.add(tilt);

  const halo = sprite(0x8a6aff, 900, { opacity: 0.3 });
  halo.position.copy(pos);
  const bulge = sprite(0xffe0a0, 220);
  bulge.position.copy(pos);
  g.add(halo, bulge);

  const binary = new THREE.Group();
  binary.position.set(470, 320, -680);
  const a = sprite(0xffc070, 60);
  const b = sprite(0x80b0ff, 44);
  binary.add(a, b);
  g.add(binary);

  return makeBackdrop(g, (t) => {
    disc.rotation.y = t * 0.03;
    a.position.set(Math.cos(t * 1.3) * 26, Math.sin(t * 1.3) * 8, 0);
    b.position.set(-Math.cos(t * 1.3) * 34, -Math.sin(t * 1.3) * 10, 0);
  });
}

/** A great comet with a glowing coma and a long two-part tail, passing an icy planet. */
function comet(): Backdrop {
  const g = new THREE.Group();
  g.add(skyDome({ base: 0x010812, a: 0x1a7aff, b: 0x20e0d0, c: 0xc0f0ff, haze: 0x020a10, band: [0.6, 1, 0.3], seed: 31 }), starLayers(77));
  const head = new THREE.Vector3(-20, 170, -800);
  // Tail sprites stretched along the anti-sun direction (up-left), fanning out.
  const tails: THREE.Sprite[] = [];
  const tailSpec: [number, number, number, number][] = [
    // color, length, width, angle offset
    [0x9fe8ff, 900, 90, 0],
    [0x60a0ff, 760, 160, 0.06],
    [0xfff0c0, 620, 50, -0.08],
  ];
  const ang = Math.PI * 0.1; // tail streams up and to the right
  for (const [col, len, wid, off] of tailSpec) {
    const t = sprite(col, 1, { opacity: 0.7 });
    t.scale.set(len, wid, 1);
    t.material.rotation = ang + off;
    t.position.copy(head).add(new THREE.Vector3(Math.cos(ang + off) * len * 0.42, Math.sin(ang + off) * len * 0.42, -10));
    tails.push(t);
    g.add(t);
  }
  const coma = sprite(0xc8f4ff, 140);
  coma.position.copy(head);
  const nucleus = sprite(0xffffff, 34);
  nucleus.position.copy(head);
  g.add(coma, nucleus);

  const pPos = new THREE.Vector3(-380, 150, -700);
  const ice = planet(120, planetTexture(['#cfe8ff', '#9cc8f0', '#e8f6ff', '#78a8d8', '#ffffff'], 41, { spots: 3 }), new THREE.Vector3(1, 0.4, 0.3), 0x9fd8ff);
  ice.position.copy(pPos);
  g.add(ice);

  return makeBackdrop(g, (t) => {
    tails.forEach((s, i) => (s.material.opacity = 0.6 + 0.12 * Math.sin(t * 1.3 + i * 2)));
    coma.scale.setScalar(140 + 12 * Math.sin(t * 2.1));
    ice.rotation.y = t * 0.03;
  });
}

/** A field of tumbling low-poly asteroids in front of a dusty orange sky. */
function asteroids(): Backdrop {
  const g = new THREE.Group();
  g.add(skyDome({ base: 0x0c0604, a: 0xff7a28, b: 0xb04018, c: 0xffd080, haze: 0x0a0604, band: [0.2, 1, 0.1], seed: 37, strength: 0.8 }), starLayers(88));
  const sun = sprite(0xffd8a0, 300);
  sun.position.set(-520, 260, -700);
  g.add(sun);
  const r = rng(91);
  const rocks: { m: THREE.Mesh; spin: THREE.Vector3; drift: number; base: THREE.Vector3 }[] = [];
  const colors = [0x8a6a50, 0x6a5040, 0xa08060, 0x584030];
  for (let i = 0; i < 70; i++) {
    const geo = new THREE.IcosahedronGeometry(1, 0);
    const pos = geo.getAttribute('position');
    for (let k = 0; k < pos.count; k++) pos.setXYZ(k, pos.getX(k) * (0.7 + r() * 0.6), pos.getY(k) * (0.6 + r() * 0.6), pos.getZ(k) * (0.7 + r() * 0.6));
    geo.computeVertexNormals();
    const m = new THREE.Mesh(
      geo,
      new THREE.MeshPhongMaterial({ color: colors[i % colors.length], flatShading: true, shininess: 5, fog: false }),
    );
    const dist = 250 + r() * 600;
    const a = -Math.PI / 2 + (r() - 0.5) * 2.2;
    const base = new THREE.Vector3(Math.cos(a) * dist, 30 + r() * 300, Math.sin(a) * dist);
    m.position.copy(base);
    m.scale.setScalar(4 + Math.pow(r(), 3) * (dist / 20));
    m.rotation.set(r() * 6, r() * 6, r() * 6);
    rocks.push({ m, spin: new THREE.Vector3(r() - 0.5, r() - 0.5, r() - 0.5).multiplyScalar(0.6), drift: (r() - 0.5) * 6, base });
    g.add(m);
  }
  return makeBackdrop(g, (t) => {
    for (const k of rocks) {
      k.m.rotation.set(k.spin.x * t, k.spin.y * t, k.spin.z * t);
      k.m.position.x = k.base.x + Math.sin(t * 0.05) * k.drift * 4;
    }
  });
}

/** A swirling wormhole: concentric rings rushing outward from a bright throat. */
function wormhole(): Backdrop {
  const g = new THREE.Group();
  g.add(skyDome({ base: 0x06020e, a: 0x8a20ff, b: 0x20c0ff, c: 0xff40c0, haze: 0x04020a, band: [0, 1, 0.6], seed: 43, strength: 0.9 }), starLayers(99));
  const pos = new THREE.Vector3(0, 210, -820);
  const glow = sprite(0x6a40ff, 900, { opacity: 0.35 });
  glow.position.copy(pos);
  g.add(glow);
  const N = 16;
  const rings: THREE.Sprite[] = [];
  const colors = [0x8a6aff, 0x40d0ff, 0xff60d0];
  for (let i = 0; i < N; i++) {
    const ring = sprite(colors[i % colors.length], 100, { map: ringTexture(0.8, 0.07) });
    ring.position.copy(pos);
    rings.push(ring);
    g.add(ring);
  }
  const throat = sprite(0xffffff, 60);
  throat.position.copy(pos);
  g.add(throat);
  return makeBackdrop(g, (t) => {
    rings.forEach((ring, i) => {
      const p = (t * 0.25 + i / N) % 1; // 0 = deep in the throat, 1 = rushing past
      ring.scale.setScalar(20 * Math.exp(p * 3.6));
      ring.material.opacity = Math.sin(p * Math.PI) * 0.9;
      ring.material.rotation = p * 2 + i;
    });
    throat.scale.setScalar(60 + 15 * Math.sin(t * 3));
  });
}

/** A quasar: blinding core, hot accretion disk and twin relativistic jets inside a faint host galaxy. */
function quasar(): Backdrop {
  const g = new THREE.Group();
  g.add(skyDome({ base: 0x060410, a: 0x3050ff, b: 0xff8030, c: 0xffe0a0, haze: 0x04030a, band: [-0.4, 1, 0.3], seed: 47 }), starLayers(111));
  const pos = new THREE.Vector3(-60, 220, -840);
  const host = sprite(0xffb070, 800, { opacity: 0.25, map: cloudTexture(501) });
  host.position.copy(pos);
  g.add(host);

  const tilt = new THREE.Group();
  tilt.position.copy(pos);
  tilt.rotation.set(0.25, 0, -0.35);
  const diskMat = diskMaterial(40, 220, 1.4, 0.8);
  const disk = new THREE.Mesh(new THREE.RingGeometry(40, 220, 128, 1), diskMat);
  disk.rotation.x = -Math.PI / 2 + 0.25;
  tilt.add(disk);
  const LEN = 600;
  const jetGeo = new THREE.CylinderGeometry(26, 2, LEN, 16, 1, true).translate(0, LEN / 2, 0);
  const jetMats: THREE.ShaderMaterial[] = [];
  for (const dir of [0, Math.PI]) {
    const mat = new THREE.ShaderMaterial({
      uniforms: { color: { value: new THREE.Color(0xa8d0ff) }, len: { value: LEN }, intensity: { value: 1.1 } },
      vertexShader: BEAM_VERT,
      fragmentShader: BEAM_FRAG,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const jet = new THREE.Mesh(jetGeo, mat);
    jet.rotation.z = dir;
    tilt.add(jet);
    jetMats.push(mat);
  }
  g.add(tilt);
  const core = sprite(0xffffff, 90);
  core.position.copy(pos);
  const corona = sprite(0xffe0b0, 300, { opacity: 0.6 });
  corona.position.copy(pos);
  g.add(corona, core);
  return makeBackdrop(g, (t) => {
    diskMat.uniforms.time.value = t;
    const flicker = 0.9 + 0.2 * Math.sin(t * 5.3) * Math.sin(t * 1.7);
    jetMats.forEach((m) => (m.uniforms.intensity.value = flicker));
    core.scale.setScalar(80 + 25 * flicker);
  });
}

const BUILDERS: Record<BackdropId, () => Backdrop> = {
  gasGiant,
  nebula,
  pulsar,
  supernova,
  blackHole,
  galaxy,
  comet,
  asteroids,
  wormhole,
  quasar,
};

export function createBackdrop(id: BackdropId): Backdrop {
  return BUILDERS[id]();
}
