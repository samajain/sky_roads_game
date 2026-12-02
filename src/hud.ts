// HUD: a low-res canvas with a retro spaceship cockpit (canopy frame, console, CRT screens, gauges),
// pixel-font messages, and a DOM debug panel (toggle with H) with live tuning sliders.
import { DEFAULT_TUNING, tuning } from './physics';
import { DEFAULT_RETRO, retroSettings } from './retro';
import { drawText, textWidth } from './pixelfont';
import type { ShipStatus } from './ship';
import type { ButtonId } from './touch';

type NumRecord = Record<string, number>;

interface SliderDef {
  target: NumRecord;
  defaults: NumRecord;
  key: string;
  label: string;
  min: number;
  max: number;
  step: number;
}

const T = tuning as unknown as NumRecord;
const TD = DEFAULT_TUNING as unknown as NumRecord;
const R = retroSettings as unknown as NumRecord;
const RD = DEFAULT_RETRO as unknown as NumRecord;

const SLIDERS: SliderDef[] = [
  { target: T, defaults: TD, key: 'gravity', label: 'Gravity', min: 5, max: 80, step: 0.5 },
  { target: T, defaults: TD, key: 'jumpImpulse', label: 'Jump impulse', min: 2, max: 25, step: 0.5 },
  { target: T, defaults: TD, key: 'cruiseSpeed', label: 'Forward speed', min: 2, max: 60, step: 0.5 },
  { target: T, defaults: TD, key: 'maxSpeed', label: 'Max speed (W)', min: 5, max: 80, step: 0.5 },
  { target: T, defaults: TD, key: 'launchImpulse', label: 'Launch impulse', min: 5, max: 40, step: 0.5 },
  { target: T, defaults: TD, key: 'steerSpeed', label: 'Steer speed', min: 2, max: 20, step: 0.5 },
  { target: T, defaults: TD, key: 'crumbleDelay', label: 'Crumble delay', min: 0.05, max: 2, step: 0.05 },
  { target: R, defaults: RD, key: 'pixelHeight', label: 'Pixel height', min: 120, max: 720, step: 10 },
  { target: R, defaults: RD, key: 'colorLevels', label: 'Color levels', min: 2, max: 32, step: 1 },
  { target: R, defaults: RD, key: 'dither', label: 'Dither', min: 0, max: 1, step: 0.05 },
];

/** The HUD canvas has its own fixed vertical resolution, independent of the 3D pixel height. */
export const HUD_HEIGHT = 300;

export interface HudData {
  speed: number;
  boost: number;
  progress: number; // 0..1
  status: ShipStatus;
  statusTime: number; // seconds since status last changed
  runTime: number;
  attempt: number;
  grounded: boolean;
  level: number; // 1-based
  levelCount: number;
  levelName: string;
  time: number; // global clock for blinking / color cycling
  fps: number;
  x: number;
  y: number;
  z: number;
  vy: number;
  muted: boolean;
  paused: boolean;
  flash: number; // 0..1 white overlay (end of a warp)
  endless: boolean; // endless sector: show distance instead of progress
  distance: number; // world units travelled
  best: number; // best endless distance this session
  zoneName: string; // endless: current backdrop zone
  zoneTime: number; // endless: seconds since entering the zone
  touch: boolean; // show the touch buttons
  music: string; // non-empty: show the "MUSIC: ..." banner
  pressed: ReadonlySet<string>; // touch buttons currently held
}

// Cockpit colors
const HULL = '#1e2034';
const HULL_HI = '#62668e';
const HULL_MID = '#33364f';
const HULL_LO = '#090a12';
const SCREEN = '#03100c';
const PHOSPHOR = '#5cff9a';
const PHOS_DIM = '#1f6a40';
const AMBER = '#ffb43c';
const CYCLE = ['#ff3cdc', '#ffdc3c', '#3cffdc', '#3c8cff', '#ff8c3c'];
const LED_COLORS = ['#ff3c3c', '#ffdc3c', '#3cff6a', '#3cc8ff', '#ff3cdc'];

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Positions of cockpit parts for the current HUD size. */
interface Layout {
  full: boolean; // wide enough for the round gauges
  speedDial: { x: number; y: number; r: number };
  radar: { x: number; y: number; r: number };
  left: Rect;
  center: Rect;
  right: Rect;
  leds: { x: number; y: number; c: string; phase: number }[];
  topBar: number; // canopy bar height at the center
  portrait: boolean;
  buttons: Button[];
}

/** A touch button drawn as part of the cockpit. */
interface Button extends Rect {
  id: ButtonId;
  label: string;
  round?: boolean;
  overlay?: boolean; // drawn over the 3D view (landscape), so semi-transparent
}

/** Cockpit proportions for the current orientation. */
interface Geometry {
  console: number; // center console height
  wing: number; // extra height of the dashboard wings at the screen edges
  flat: number; // half-width (fraction) of the flat center console
  pillarTop: number; // window pillar width at the top
  pillarBot: number; // window pillar width where it meets the dashboard
}

/** Integer pseudo-random hash for deterministic decorations. */
const hash = (n: number) => {
  const x = Math.sin(n * 127.1) * 43758.5453;
  return x - Math.floor(x);
};

export class Hud {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly debug: HTMLDivElement;
  private readonly readout: HTMLPreElement;
  private readonly sliderEls: { def: SliderDef; input: HTMLInputElement; value: HTMLElement }[] = [];
  private readonly frame = document.createElement('canvas');
  private layout: Layout | null = null;
  private geo: Geometry = { console: 44, wing: 32, flat: 0.34, pillarTop: 46, pillarBot: 12 };

  constructor(root: HTMLElement) {
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'hud-canvas';
    root.appendChild(this.canvas);
    this.ctx = this.canvas.getContext('2d')!;

    this.debug = document.createElement('div');
    this.debug.className = 'debug hidden';
    this.debug.innerHTML = `
      <div class="debug-title">DEBUG / TUNING</div>
      <div data-sliders></div>
      <button type="button" data-reset>RESET DEFAULTS</button>
      <pre data-readout></pre>`;
    root.appendChild(this.debug);
    this.readout = this.debug.querySelector('pre')!;

    const sliders = this.debug.querySelector<HTMLDivElement>('[data-sliders]')!;
    for (const def of SLIDERS) {
      const row = document.createElement('label');
      row.className = 'slider';
      row.innerHTML = `<span>${def.label}</span><input type="range" min="${def.min}" max="${def.max}" step="${def.step}"><b></b>`;
      const input = row.querySelector('input')!;
      const value = row.querySelector('b')!;
      input.addEventListener('input', () => {
        def.target[def.key] = parseFloat(input.value);
        value.textContent = fmt(def.target[def.key]);
      });
      // Don't let a focused slider eat arrow keys meant for steering.
      input.addEventListener('pointerup', () => input.blur());
      input.addEventListener('change', () => input.blur());
      sliders.appendChild(row);
      this.sliderEls.push({ def, input, value });
    }
    this.debug.querySelector<HTMLButtonElement>('[data-reset]')!.addEventListener('click', (e) => {
      for (const { def } of this.sliderEls) def.target[def.key] = def.defaults[def.key];
      Object.assign(tuning, DEFAULT_TUNING);
      Object.assign(retroSettings, DEFAULT_RETRO);
      this.syncSliders();
      (e.currentTarget as HTMLButtonElement).blur();
    });
    this.syncSliders();
  }

  /**
   * Picks the HUD resolution for a viewport (CSS px) and rebuilds the cockpit.
   * Landscape: 200-300 lines tall (fewer on small screens, so text stays readable).
   * Portrait (phones): 320 wide with a tall cockpit console that holds the touch buttons.
   */
  resize(vw: number, vh: number): void {
    const aspect = vw / Math.max(1, vh);
    let w: number;
    let h: number;
    if (aspect < 1) {
      w = 320;
      h = Math.round(320 / aspect);
    } else {
      h = Math.max(200, Math.min(HUD_HEIGHT, Math.round(vh * 0.6)));
      w = Math.round(h * aspect);
    }
    this.canvas.width = w;
    this.canvas.height = h;
    this.ctx.imageSmoothingEnabled = false;
    this.buildFrame(w, h);
  }

  /** Fraction of the 3D view height to shift the picture up so the ship sits above the console. */
  get viewShift(): number {
    return this.layout?.portrait ? 0.13 : 0;
  }

  /** Cockpit button under a client (CSS px) position, with a little extra margin for fingers. */
  hitButton(clientX: number, clientY: number): ButtonId | null {
    if (!this.layout) return null;
    const x = (clientX * this.canvas.width) / window.innerWidth;
    const y = (clientY * this.canvas.height) / window.innerHeight;
    const pad = 5;
    for (const b of this.layout.buttons) {
      if (x >= b.x - pad && x < b.x + b.w + pad && y >= b.y - pad && y < b.y + b.h + pad) return b.id;
    }
    return null;
  }

  toggleDebug(): void {
    this.debug.classList.toggle('hidden');
  }

  private syncSliders(): void {
    for (const { def, input, value } of this.sliderEls) {
      input.value = String(def.target[def.key]);
      value.textContent = fmt(def.target[def.key]);
    }
  }

  draw(d: HudData): void {
    const g = this.ctx;
    const W = this.canvas.width;
    const H = this.canvas.height;
    g.clearRect(0, 0, W, H);

    if (!this.layout) return;
    this.drawCockpit(d, W);
    if (d.touch) this.drawButtons(d);
    this.drawMessages(d, W, H);

    if (!d.touch && d.level === 1 && d.attempt === 1 && d.runTime < 7 && d.status === 'playing') {
      drawText(g, 'A/D STEER  W/S SPEED  SPACE JUMP  P PAUSE  R RETRY  M SOUND  B MUSIC', W / 2, 24, { align: 'center', color: '#c8d0ff', shadow: '#000' });
    }

    if (d.music) {
      drawText(g, `MUSIC: ${d.music}`, W / 2, this.layout.topBar + 26, { align: 'center', color: '#8cdcff', shadow: '#000' });
    }

    if (d.flash > 0) {
      g.fillStyle = `rgba(255,255,255,${d.flash})`;
      g.fillRect(0, 0, W, H);
    }

    if (!this.debug.classList.contains('hidden')) {
      this.readout.textContent =
        `fps      ${d.fps.toFixed(0)}\n` +
        `res      ${W}x${H}\n` +
        `pos      ${d.x.toFixed(2)}, ${d.y.toFixed(2)}, ${d.z.toFixed(1)}\n` +
        `vy       ${d.vy.toFixed(2)}\n` +
        `speed    ${d.speed.toFixed(1)} + boost ${d.boost.toFixed(1)}\n` +
        `grounded ${d.grounded}\n` +
        `status   ${d.status}`;
    }
  }

  // ---- cockpit ----

  /** Y of the dashboard's top edge at column x: a flat center console with wings rising to the sides. */
  private dashTop(x: number, W: number, H: number): number {
    const g = this.geo;
    const u = Math.abs((2 * (x + 0.5)) / W - 1);
    return u < g.flat ? H - g.console : H - g.console - Math.round(((u - g.flat) / (1 - g.flat)) * g.wing);
  }

  /** Builds the static cockpit frame (canopy bar, pillars, dashboard shell) and the layout. */
  private buildFrame(W: number, H: number): void {
    this.frame.width = W;
    this.frame.height = H;
    const g = this.frame.getContext('2d')!;
    g.clearRect(0, 0, W, H);
    const portrait = W < H;
    // Cockpit proportions. Portrait gets a much taller console (screens + touch buttons) and thinner pillars.
    this.geo = portrait
      ? { console: Math.round(H * 0.3), wing: 24, flat: 0.45, pillarTop: 24, pillarBot: 7 }
      : { console: 44, wing: 32, flat: 0.34, pillarTop: 46, pillarBot: 12 };
    const G = this.geo;
    const topBar = portrait ? 12 : 9;
    const barBottom = (x: number) => {
      const u = (2 * (x + 0.5)) / W - 1;
      return topBar + Math.round(8 * u * u);
    };
    const pillarEnd = this.dashTop(0, W, H);
    const pillarEdge = (y: number) => Math.round(G.pillarTop - ((G.pillarTop - G.pillarBot) * y) / pillarEnd);

    // Window pillars (diagonal struts down each side)
    for (let y = 0; y < pillarEnd; y++) {
      const e = pillarEdge(y);
      g.fillStyle = HULL;
      g.fillRect(0, y, e, 1);
      g.fillRect(W - e, y, e, 1);
      g.fillStyle = HULL_HI;
      g.fillRect(e - 1, y, 1, 1);
      g.fillRect(W - e, y, 1, 1);
      g.fillStyle = HULL_MID;
      g.fillRect(e - 4, y, 2, 1);
      g.fillRect(W - e + 2, y, 2, 1);
    }
    // Canopy top bar
    for (let x = 0; x < W; x++) {
      const yb = barBottom(x);
      g.fillStyle = HULL;
      g.fillRect(x, 0, 1, yb);
      g.fillStyle = HULL_HI;
      g.fillRect(x, yb, 1, 1);
      g.fillStyle = HULL_LO;
      g.fillRect(x, yb + 1, 1, 1);
    }
    // Rivets on the frame
    g.fillStyle = HULL_LO;
    for (let x = 8; x < W; x += 16) g.fillRect(x, 2, 1, 1);
    for (let y = 22; y < pillarEnd - 6; y += 16) {
      const e = pillarEdge(y);
      g.fillRect(Math.round(e / 2) - 2, y, 1, 1);
      g.fillRect(W - Math.round(e / 2) + 1, y, 1, 1);
    }
    // Faint canopy glass glints
    g.fillStyle = 'rgba(200,230,255,0.07)';
    for (let i = 0; i < 26; i++) {
      g.fillRect(G.pillarTop + 12 + i, 22 + i * 2, 1, 2);
      g.fillRect(G.pillarTop + 20 + i, 22 + i * 2, 1, 2);
    }

    // Dashboard shell
    for (let x = 0; x < W; x++) {
      const t = this.dashTop(x, W, H);
      g.fillStyle = HULL;
      g.fillRect(x, t, 1, H - t);
      g.fillStyle = HULL_HI;
      g.fillRect(x, t, 1, 1);
      g.fillStyle = HULL_MID;
      g.fillRect(x, t + 1, 1, 2);
      g.fillStyle = HULL_LO;
      g.fillRect(x, H - 1, 1, 1);
    }
    // Hazard stripes on the console lip
    const lipL = Math.round((W * (1 - G.flat)) / 2);
    const lipR = W - lipL;
    for (let x = lipL + 2; x < lipR - 2; x++) {
      g.fillStyle = Math.floor((x - lipL) / 3) % 2 ? '#e8c020' : '#141414';
      if (x - lipL < 22 || lipR - x < 22) g.fillRect(x, H - G.console + 2, 1, 2);
    }

    const full = !portrait && W >= 430;
    let left: Rect;
    let right: Rect;
    let center: Rect;
    if (portrait) {
      // three screens in a row at the top of the console
      const sy = H - G.console + 9;
      const sw = Math.floor((W - 16 - 12) / 3);
      left = { x: 8, y: sy, w: sw, h: 33 };
      center = { x: 8 + sw + 6, y: sy, w: sw, h: 33 };
      right = { x: 8 + 2 * (sw + 6), y: sy, w: W - 8 - (8 + 2 * (sw + 6)), h: 33 };
    } else {
      const sw = Math.max(76, Math.min(104, Math.floor(W * 0.19)));
      const sideX = full ? 62 : 4;
      left = { x: sideX, y: H - 38, w: sw, h: 33 };
      right = { x: W - sideX - sw, y: H - 38, w: sw, h: 33 };
      center = { x: left.x + sw + 8, y: H - 38, w: right.x - 8 - (left.x + sw + 8), h: 33 };
    }
    const speedDial = { x: 31, y: H - 26, r: 18 };
    const radar = { x: W - 32, y: H - 26, r: 18 };

    // Screen and gauge bezels
    const bezel = (r: Rect) => {
      g.fillStyle = HULL_LO;
      g.fillRect(r.x - 2, r.y - 2, r.w + 4, r.h + 4);
      g.fillStyle = HULL_HI;
      g.fillRect(r.x - 2, r.y + r.h + 1, r.w + 4, 1);
      g.fillRect(r.x + r.w + 1, r.y - 2, 1, r.h + 4);
    };
    bezel(left);
    bezel(right);
    if (center.w > 30) bezel(center);
    if (full) {
      for (const d of [speedDial, radar]) {
        disc(g, d.x, d.y, d.r + 3, HULL_LO);
        disc(g, d.x, d.y, d.r + 2, HULL_MID);
        disc(g, d.x, d.y, d.r, HULL_LO);
      }
    }

    // Rows of switches/LEDs that follow the sloped wings
    const leds: Layout['leds'] = [];
    const ledRow = (x0: number, x1: number) => {
      for (let x = x0; x < x1; x += 6) {
        const y = Math.max(this.dashTop(x, W, H), this.dashTop(x + 4, W, H)) + 4;
        if (y > H - 46) continue;
        g.fillStyle = HULL_LO;
        g.fillRect(x - 1, y - 1, 6, 5);
        leds.push({ x, y, c: LED_COLORS[Math.floor(hash(x) * LED_COLORS.length)], phase: hash(x + 7) });
      }
    };
    if (full) {
      ledRow(left.x, left.x + left.w - 6);
      ledRow(right.x + 6, right.x + right.w);
    }

    // Touch buttons. Portrait: built into the console under the screens. Landscape: thumb pads over the
    // lower corners of the view, plus pause/sound in the canopy bar corners.
    const buttons: Button[] = [];
    if (portrait) {
      const y1 = left.y + left.h + 12;
      const bh = Math.max(44, Math.min(96, H - 22 - y1));
      const half = Math.floor((bh - 4) / 2);
      buttons.push(
        { id: 'left', label: '<', x: 8, y: y1, w: 60, h: bh },
        { id: 'right', label: '>', x: 72, y: y1, w: 60, h: bh },
        { id: 'pause', label: 'II', x: 138, y: y1, w: 40, h: half },
        { id: 'snd', label: 'SND', x: 138, y: y1 + half + 4, w: 40, h: half },
        { id: 'thr', label: 'THR', x: 184, y: y1, w: 46, h: half },
        { id: 'brk', label: 'BRK', x: 184, y: y1 + half + 4, w: 46, h: half },
        { id: 'jump', label: 'JUMP', x: 236, y: y1, w: W - 8 - 236, h: bh, round: true },
      );
      // a row of indicator LEDs along the bottom edge
      for (let x = 10; x < W - 10; x += 8) {
        const y = H - 8;
        if (y < y1 + bh + 2) break;
        g.fillStyle = HULL_LO;
        g.fillRect(x - 1, y - 1, 6, 5);
        leds.push({ x, y, c: LED_COLORS[Math.floor(hash(x) * LED_COLORS.length)], phase: hash(x + 7) });
      }
    } else {
      const by = this.dashTop(0, W, H) - 8;
      buttons.push(
        { id: 'left', label: '<', x: 16, y: by - 44, w: 40, h: 40, overlay: true },
        { id: 'right', label: '>', x: 62, y: by - 44, w: 40, h: 40, overlay: true },
        { id: 'jump', label: 'JUMP', x: W - 64, y: by - 52, w: 48, h: 48, round: true, overlay: true },
        { id: 'thr', label: 'THR', x: W - 112, y: by - 52, w: 40, h: 22, overlay: true },
        { id: 'brk', label: 'BRK', x: W - 112, y: by - 26, w: 40, h: 22, overlay: true },
        { id: 'pause', label: 'II', x: 4, y: 1, w: 26, h: 13 },
        { id: 'snd', label: 'SND', x: W - 30, y: 1, w: 26, h: 13 },
      );
    }
    this.layout = { full, portrait, speedDial, radar, left, center, right, leds, topBar, buttons };
  }

  /** Chunky pixel buttons: bevelled (inverted while held), colored by function. */
  private drawButtons(d: HudData): void {
    const g = this.ctx;
    const FACE: Record<ButtonId, string> = {
      left: '#3a3f66',
      right: '#3a3f66',
      jump: '#c02838',
      thr: '#2a8a44',
      brk: '#a8761c',
      pause: '#4a4a5e',
      snd: '#4a4a5e',
    };
    for (const b of this.layout!.buttons) {
      const down = d.pressed.has(b.id);
      g.globalAlpha = b.overlay ? (down ? 0.9 : 0.6) : 1;
      const face = FACE[b.id];
      const hi = down ? HULL_LO : '#c8ccf0';
      const lo = down ? '#c8ccf0' : HULL_LO;
      if (b.round) {
        const r = Math.floor(Math.min(b.w, b.h) / 2);
        const cx = Math.round(b.x + b.w / 2);
        const cy = Math.round(b.y + b.h / 2);
        disc(g, cx, cy, r, HULL_LO);
        disc(g, cx - 1, cy - 1, r - 2, hi);
        disc(g, cx + 1, cy + 1, r - 2, lo);
        disc(g, cx, cy, r - 3, down ? '#801820' : face);
        drawText(g, b.label, cx + (down ? 1 : 0), cy - 3 + (down ? 1 : 0), { align: 'center', color: '#ffffff', shadow: '#000' });
      } else {
        g.fillStyle = HULL_LO;
        g.fillRect(b.x - 1, b.y - 1, b.w + 2, b.h + 2);
        g.fillStyle = hi;
        g.fillRect(b.x, b.y, b.w, b.h);
        g.fillStyle = lo;
        g.fillRect(b.x + 1, b.y + 1, b.w - 1, b.h - 1);
        g.fillStyle = face;
        g.fillRect(b.x + 1, b.y + 1, b.w - 2, b.h - 2);
        if (down) {
          g.fillStyle = 'rgba(0,0,0,0.3)';
          g.fillRect(b.x + 1, b.y + 1, b.w - 2, b.h - 2);
        }
        const big = b.h >= 36 && b.label.length === 1 ? 2 : 1;
        const label = b.id === 'snd' && d.muted ? 'OFF' : b.label;
        drawText(g, label, b.x + b.w / 2 + (down ? 1 : 0), b.y + b.h / 2 - (7 * big) / 2 + (down ? 1 : 0), {
          align: 'center',
          scale: big,
          color: '#ffffff',
          shadow: '#000',
        });
      }
    }
    g.globalAlpha = 1;
  }

  /** CRT background: dark green glass. Scanlines are added by crtFinish(). */
  private crt(r: Rect): void {
    const g = this.ctx;
    g.fillStyle = SCREEN;
    g.fillRect(r.x, r.y, r.w, r.h);
  }

  private crtFinish(r: Rect): void {
    const g = this.ctx;
    g.fillStyle = 'rgba(0,0,0,0.35)';
    for (let y = r.y + 1; y < r.y + r.h; y += 2) g.fillRect(r.x, y, r.w, 1);
    g.fillStyle = 'rgba(160,255,200,0.10)';
    g.fillRect(r.x, r.y, r.w, 1);
  }

  private drawCockpit(d: HudData, W: number): void {
    const g = this.ctx;
    const L = this.layout!;
    g.drawImage(this.frame, 0, 0);
    const total = d.speed + d.boost;
    const frac = Math.min(1, total / Math.max(1, tuning.maxSpeed + tuning.boostAdd));

    // Canopy bar readout
    let title = `SECTOR ${d.level}/${d.levelCount}  ${d.levelName}`;
    while (textWidth(title) > W - 120 && title.length > 3) title = title.slice(0, -1);
    drawText(g, title, W / 2, 1, { align: 'center', color: AMBER });

    // LEDs blink at their own rates
    for (const l of L.leds) {
      const on = Math.sin(d.time * (1.5 + l.phase * 5) + l.phase * 20) > 0.2;
      g.fillStyle = on ? l.c : '#22222e';
      g.fillRect(l.x, l.y, 4, 3);
    }

    // --- speed dial
    if (L.full) {
      const { x, y, r } = L.speedDial;
      const a0 = Math.PI * 0.75;
      const a1 = Math.PI * 2.25;
      for (let i = 0; i <= 10; i++) {
        const a = a0 + ((a1 - a0) * i) / 10;
        g.fillStyle = i >= 8 ? '#ff4030' : '#c8d0ff';
        g.fillRect(Math.round(x + Math.cos(a) * (r - 2)), Math.round(y + Math.sin(a) * (r - 2)), 1, 1);
      }
      const a = a0 + (a1 - a0) * frac;
      line(g, x, y, Math.round(x + Math.cos(a) * (r - 4)), Math.round(y + Math.sin(a) * (r - 4)), d.boost > 1 ? '#9aff6a' : '#ff5a3c');
      disc(g, x, y, 2, '#c8d0ff');
    }

    // --- left screen: speed + altitude
    const ls = L.left;
    this.crt(ls);
    const segs = Math.floor((ls.w - 24) / 3);
    const lit = Math.round(frac * segs);
    drawText(g, 'SPD', ls.x + 3, ls.y + 3, { color: PHOS_DIM });
    for (let i = 0; i < segs; i++) {
      const f = i / segs;
      g.fillStyle = i < lit ? (f < 0.55 ? PHOSPHOR : f < 0.8 ? '#f0dc28' : '#ff4a30') : '#0c2a1a';
      g.fillRect(ls.x + 22 + i * 3, ls.y + 3, 2, 7);
    }
    drawText(g, String(Math.round(total * 10)).padStart(3, '0'), ls.x + 3, ls.y + 13, { color: d.boost > 1 ? '#c8ff6a' : PHOSPHOR });
    drawText(g, 'KM/H', ls.x + 23, ls.y + 13, { color: PHOS_DIM });
    if (d.boost > 1 && Math.floor(d.time * 6) % 2 === 0) drawText(g, 'BST', ls.x + ls.w - 3, ls.y + 13, { align: 'right', color: '#c8ff6a' });
    drawText(g, 'ALT', ls.x + 3, ls.y + 23, { color: PHOS_DIM });
    const alt = Math.max(0, Math.min(1, d.y / 8));
    g.fillStyle = '#0c2a1a';
    g.fillRect(ls.x + 22, ls.y + 25, ls.w - 26, 3);
    g.fillStyle = PHOSPHOR;
    g.fillRect(ls.x + 22, ls.y + 25, Math.round((ls.w - 26) * alt), 3);
    this.crtFinish(ls);

    // --- center screen: nav progress + oscilloscope
    const cs = L.center;
    if (cs.w > 30) {
      this.crt(cs);
      const pct = Math.round(Math.min(1, Math.max(0, d.progress)) * 100);
      drawText(g, d.endless ? 'DIST' : 'NAV', cs.x + 3, cs.y + 3, { color: PHOS_DIM });
      drawText(g, d.endless ? `${Math.floor(d.distance)} M` : `${pct}%`, cs.x + cs.w - 3, cs.y + 3, { align: 'right', color: PHOSPHOR });
      const bx = cs.x + 3;
      const bw = cs.w - 6;
      g.fillStyle = '#0c2a1a';
      g.fillRect(bx, cs.y + 12, bw, 4);
      const fill = Math.round(bw * Math.min(1, Math.max(0, d.progress)));
      for (let x = 0; x < fill; x += 3) {
        g.fillStyle = PHOSPHOR;
        g.fillRect(bx + x, cs.y + 12, Math.min(2, fill - x), 4);
      }
      g.fillStyle = '#ffffff';
      g.fillRect(bx + Math.min(bw - 1, fill), cs.y + 11, 1, 6);
      g.fillStyle = Math.floor(d.time * 4) % 2 ? '#ffffff' : AMBER;
      g.fillRect(bx + bw - 2, cs.y + 10, 2, 2);
      // oscilloscope trace: amplitude follows speed, wobble follows vertical motion
      const midY = cs.y + 25;
      const amp = 1 + frac * 4 + Math.min(3, Math.abs(d.vy) * 0.2);
      g.fillStyle = PHOS_DIM;
      g.fillRect(bx, midY, bw, 1);
      g.fillStyle = d.status === 'crashed' ? '#ff4a30' : PHOSPHOR;
      let prev = midY;
      for (let x = 0; x < bw; x++) {
        const t = x / bw;
        const v =
          d.status === 'crashed'
            ? (hash(x + Math.floor(d.time * 30)) - 0.5) * 10
            : Math.sin(t * 22 + d.time * 9) * amp * 0.7 + Math.sin(t * 57 - d.time * 14) * amp * 0.3;
        const y = Math.round(midY + v);
        g.fillRect(bx + x, Math.min(prev, y), 1, Math.abs(y - prev) + 1);
        prev = y;
      }
      this.crtFinish(cs);
    }

    // --- right screen: time, tries, status lights
    const rs = L.right;
    this.crt(rs);
    drawText(g, 'TIME', rs.x + 3, rs.y + 3, { color: PHOS_DIM });
    drawText(g, d.runTime.toFixed(2).padStart(6, '0'), rs.x + rs.w - 3, rs.y + 3, { align: 'right', color: PHOSPHOR });
    drawText(g, 'TRY', rs.x + 3, rs.y + 13, { color: PHOS_DIM });
    drawText(g, String(d.attempt).padStart(2, '0'), rs.x + rs.w - 3, rs.y + 13, { align: 'right', color: PHOSPHOR });
    const light = (x: number, label: string, on: boolean, color: string) => {
      g.fillStyle = on ? color : '#0c2a1a';
      g.fillRect(x, rs.y + 24, 3, 5);
      drawText(g, label, x + 5, rs.y + 23, { color: on ? PHOSPHOR : PHOS_DIM });
    };
    const third = Math.floor((rs.w - 6) / 3);
    light(rs.x + 3, 'JMP', d.grounded && d.status === 'playing', PHOSPHOR);
    light(rs.x + 3 + third, 'BST', d.boost > 1, '#c8ff6a');
    light(rs.x + 3 + third * 2, 'SND', !d.muted, AMBER);
    this.crtFinish(rs);

    // --- radar: sweep line, blips light up as the sweep passes
    if (L.full) {
      const { x, y, r } = L.radar;
      disc(g, x, y, r, '#03140c');
      g.fillStyle = PHOS_DIM;
      g.fillRect(x - r + 2, y, 2 * r - 3, 1);
      g.fillRect(x, y - r + 2, 1, 2 * r - 3);
      ring(g, x, y, Math.round(r * 0.55), PHOS_DIM);
      const sweep = (d.time * 2.2) % (Math.PI * 2);
      line(g, x, y, Math.round(x + Math.cos(sweep) * (r - 1)), Math.round(y + Math.sin(sweep) * (r - 1)), PHOSPHOR);
      for (let i = 0; i < 5; i++) {
        const ba = hash(i * 3 + d.level) * Math.PI * 2;
        const br = 4 + hash(i * 5 + d.level) * (r - 6);
        let since = sweep - ba;
        if (since < 0) since += Math.PI * 2;
        if (since < 2.5) {
          g.fillStyle = since < 0.8 ? '#c8ffd8' : PHOS_DIM;
          g.fillRect(Math.round(x + Math.cos(ba) * br), Math.round(y + Math.sin(ba) * br), 2, 2);
        }
      }
      g.fillStyle = AMBER;
      g.fillRect(x - 1, y - 1, 2, 2);
    }
  }

  // ---- center messages ----

  private drawMessages(d: HudData, W: number, H: number): void {
    const g = this.ctx;
    const cy = Math.round(H * 0.3);
    const cycle = CYCLE[Math.floor(d.time * 10) % CYCLE.length];
    const blink = Math.floor(d.time * 3) % 2 === 0;
    // Scale big text by height, but never wider than the screen (portrait phones).
    const big = Math.max(1, Math.min(Math.floor(H / 80), Math.floor(W / 112)));

    if (d.paused) {
      // game time is frozen, so animate from the wall clock
      const now = performance.now() / 1000;
      const cycle = CYCLE[Math.floor(now * 10) % CYCLE.length];
      const blink = Math.floor(now * 3) % 2 === 0;
      g.fillStyle = 'rgba(0,0,0,0.45)';
      g.fillRect(0, cy - 8, W, 9 * big + 34);
      drawText(g, 'PAUSED', W / 2, cy, { align: 'center', scale: big, color: cycle, shadow: '#000' });
      if (blink) drawText(g, 'PRESS P OR ESC TO RESUME', W / 2, cy + 9 * big + 6, { align: 'center', color: '#ffdc3c', shadow: '#000' });
      return;
    }
    if (d.endless && (d.status === 'crashed' || d.status === 'fell')) {
      drawText(g, 'GAME OVER', W / 2, cy, { align: 'center', scale: big, color: blink ? '#ff3c28' : '#ffa028', shadow: '#000' });
      drawText(g, `DISTANCE ${Math.floor(d.distance)} M`, W / 2, cy + 9 * big, { align: 'center', color: '#ffffff', shadow: '#000' });
      const record = d.distance >= d.best - 0.5;
      drawText(g, record ? 'NEW BEST!' : `BEST ${Math.floor(d.best)} M`, W / 2, cy + 9 * big + 10, { align: 'center', color: record ? cycle : '#ffdc3c', shadow: '#000' });
      return;
    }
    if (d.endless && d.status === 'playing' && d.zoneTime < 2.5 && blink) {
      drawText(g, `ENTERING ${d.zoneName}`, W / 2, cy - 14, { align: 'center', color: '#8cdcff', shadow: '#000' });
    }
    if (d.status === 'crashed') {
      drawText(g, 'CRASHED', W / 2, cy, { align: 'center', scale: big, color: blink ? '#ff3c28' : '#ffa028', shadow: '#000' });
    } else if (d.status === 'won') {
      const last = d.level === d.levelCount;
      drawText(g, last ? 'ALL SECTORS CLEAR!' : 'SECTOR CLEAR!', W / 2, cy, { align: 'center', scale: big, color: cycle, shadow: '#000' });
      drawText(g, `TIME ${d.runTime.toFixed(2)}   TRIES ${d.attempt}`, W / 2, cy + 9 * big, { align: 'center', color: '#ffffff', shadow: '#000' });
      if (d.speed >= 0.5) {
        if (blink) drawText(g, 'BRAKE (S) TO DOCK - OR FLY ON TO WARP!', W / 2, cy + 9 * big + 12, { align: 'center', color: '#ffdc3c', shadow: '#000' });
      } else if (d.statusTime > 0.6 && blink) {
        drawText(g, 'DOCKED.', W / 2, cy + 9 * big + 12, { align: 'center', color: '#3cffdc', shadow: '#000' });
        drawText(g, last ? 'PRESS SPACE TO FLY AGAIN' : 'PRESS SPACE FOR NEXT SECTOR', W / 2, cy + 9 * big + 22, { align: 'center', color: '#ffdc3c', shadow: '#000' });
      }
    } else if (d.status === 'warp') {
      drawText(g, 'WARP DRIVE ENGAGED!', W / 2, cy, { align: 'center', scale: big, color: cycle, shadow: '#000' });
      const next = (d.level % d.levelCount) + 1;
      drawText(g, `JUMPING TO SECTOR ${next}`, W / 2, cy + 9 * big, { align: 'center', color: '#ffffff', shadow: '#000' });
    } else if (d.attempt === 1 && d.runTime < 2.4) {
      drawText(g, `SECTOR ${d.level}`, W / 2, cy, { align: 'center', scale: big, color: cycle, shadow: '#000' });
      drawText(g, d.levelName, W / 2, cy + 9 * big, { align: 'center', scale: Math.max(1, big - 1), color: '#ffffff', shadow: '#000' });
    } else if (d.runTime < 0.8) {
      drawText(g, 'GO!', W / 2, cy, { align: 'center', scale: big, color: cycle, shadow: '#000' });
    }
  }
}

/** Filled pixel circle. */
function disc(g: CanvasRenderingContext2D, cx: number, cy: number, r: number, color: string): void {
  g.fillStyle = color;
  for (let dy = -r; dy <= r; dy++) {
    const half = Math.floor(Math.sqrt(r * r - dy * dy) + 0.35);
    g.fillRect(cx - half, cy + dy, half * 2 + 1, 1);
  }
}

/** 1-pixel circle outline. */
function ring(g: CanvasRenderingContext2D, cx: number, cy: number, r: number, color: string): void {
  g.fillStyle = color;
  const n = Math.max(12, Math.round(r * 6));
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    g.fillRect(Math.round(cx + Math.cos(a) * r), Math.round(cy + Math.sin(a) * r), 1, 1);
  }
}

/** Bresenham line. */
function line(g: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number, color: string): void {
  g.fillStyle = color;
  const dx = Math.abs(x1 - x0);
  const dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  for (;;) {
    g.fillRect(x0, y0, 1, 1);
    if (x0 === x1 && y0 === y1) break;
    const e2 = 2 * err;
    if (e2 >= dy) {
      err += dy;
      x0 += sx;
    }
    if (e2 <= dx) {
      err += dx;
      y0 += sy;
    }
  }
}

function fmt(v: number): string {
  return Number.isInteger(v) ? String(v) : v.toFixed(2);
}
