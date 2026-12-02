// Retro render pipeline: render the scene at a low resolution, then quantize colors
// with ordered (Bayer) dithering and upscale with hard pixels (CSS image-rendering: pixelated).
import * as THREE from 'three';

export const DEFAULT_RETRO = {
  pixelHeight: 360, // internal vertical resolution (width follows the window aspect); 240 = full DOS look
  colorLevels: 12, // levels per RGB channel (lower = chunkier palette, 6 = 216-color VGA-ish)
  dither: 0.6, // 0 = flat posterize, 1 = full 4x4 Bayer dither
};
export type RetroSettings = typeof DEFAULT_RETRO;
export const retroSettings: RetroSettings = { ...DEFAULT_RETRO };

const VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

const FRAG = /* glsl */ `
uniform sampler2D tDiffuse;
uniform float levels;
uniform float dither;
varying vec2 vUv;

float bayer4(vec2 p) {
  const float m[16] = float[16](0., 8., 2., 10., 12., 4., 14., 6., 3., 11., 1., 9., 15., 7., 13., 5.);
  ivec2 i = ivec2(mod(p, 4.0));
  return m[i.x + i.y * 4] / 16.0 - 0.5;
}

vec3 toSRGB(vec3 c) {
  c = clamp(c, 0.0, 1.0);
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}

void main() {
  vec3 c = toSRGB(texture2D(tDiffuse, vUv).rgb);
  float n = max(levels - 1.0, 1.0);
  c = floor(c * n + 0.5 + bayer4(gl_FragCoord.xy) * dither) / n;
  gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
}`;

export class RetroRenderer {
  readonly renderer: THREE.WebGLRenderer;
  width = 0;
  height = 0;
  private readonly target: THREE.WebGLRenderTarget;
  private readonly post: THREE.ShaderMaterial;
  private readonly postScene = new THREE.Scene();
  private readonly postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  constructor(container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(1);
    this.renderer.domElement.className = 'retro-canvas';
    container.appendChild(this.renderer.domElement);

    this.target = new THREE.WebGLRenderTarget(1, 1, {
      type: THREE.HalfFloatType,
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      depthBuffer: true,
    });
    this.post = new THREE.ShaderMaterial({
      uniforms: {
        tDiffuse: { value: this.target.texture },
        levels: { value: retroSettings.colorLevels },
        dither: { value: retroSettings.dither },
      },
      vertexShader: VERT,
      fragmentShader: FRAG,
      depthTest: false,
      depthWrite: false,
    });
    this.postScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.post));
  }

  /** Matches the internal resolution to the window. Returns true if it changed. */
  syncSize(): boolean {
    // pixelHeight sets the short side, so portrait phones get the same pixel density as landscape.
    const px = Math.max(60, Math.round(retroSettings.pixelHeight));
    const aspect = window.innerWidth / Math.max(1, window.innerHeight);
    const w = aspect >= 1 ? Math.round(px * aspect) : px;
    const h = aspect >= 1 ? px : Math.round(px / aspect);
    if (w === this.width && h === this.height) return false;
    this.width = w;
    this.height = h;
    this.renderer.setSize(w, h, false);
    this.target.setSize(w, h);
    return true;
  }

  render(scene: THREE.Scene, camera: THREE.Camera): void {
    this.post.uniforms.levels.value = retroSettings.colorLevels;
    this.post.uniforms.dither.value = retroSettings.dither;
    this.renderer.setRenderTarget(this.target);
    this.renderer.render(scene, camera);
    this.renderer.setRenderTarget(null);
    this.renderer.render(this.postScene, this.postCam);
  }
}
