// HUD: a low-res canvas (same pixel grid as the 3D view) with a retro cockpit dashboard,
// pixel-font messages, and a DOM debug panel (toggle with H) with live tuning sliders.
import { DEFAULT_TUNING, tuning } from './physics';
import { DEFAULT_RETRO, retroSettings } from './retro';
import { drawText, textWidth } from './pixelfont';
import type { ShipStatus } from './ship';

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
const DIM = '#5a6a8a';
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

  resize(w: number, h: number): void {
    this.canvas.width = w;
    this.canvas.height = h;
    this.ctx.imageSmoothingEnabled = false;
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

    this.drawDashboard(d, W, H);
    this.drawMessages(d, W, H);

    if (d.attempt > 1 && d.status === 'playing') drawText(g, `TRY ${d.attempt}`, 4, 4, { color: DIM, shadow: '#000' });
    if (d.level === 1 && d.attempt === 1 && d.runTime < 7 && d.status === 'playing') {
      drawText(g, 'A/D STEER  W/S SPEED  SPACE JUMP  R RETRY  H DEBUG', W / 2, 4, { align: 'center', color: '#c8d0ff', shadow: '#000' });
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

  // ---- dashboard ----

  private bevelBox(x: number, y: number, w: number, h: number): void {
    const g = this.ctx;
    g.fillStyle = PANEL_LO;
    g.fillRect(x, y, w, h);
    g.fillStyle = PANEL_HI;
    g.fillRect(x, y + h - 1, w, 1);
    g.fillRect(x + w - 1, y, 1, h);
    g.fillStyle = SCREEN;
    g.fillRect(x + 1, y + 1, w - 2, h - 2);
  }

  private drawDashboard(d: HudData, W: number, H: number): void {
    const g = this.ctx;
    const DH = 30;
    const y0 = H - DH;

    // panel body with a bevelled top edge and a center "hood" bump
    g.fillStyle = PANEL;
    g.fillRect(0, y0, W, DH);
    const hoodW = Math.min(180, W * 0.42);
    const hx = Math.round(W / 2 - hoodW / 2);
    g.fillRect(hx, y0 - 4, hoodW, 4);
    g.fillStyle = PANEL_HI;
    g.fillRect(0, y0, hx, 1);
    g.fillRect(hx + hoodW, y0, W - hx - hoodW, 1);
    g.fillRect(hx, y0 - 4, hoodW, 1);
    g.fillRect(hx, y0 - 4, 1, 4);
    g.fillStyle = PANEL_MID;
    g.fillRect(0, y0 + 1, W, 1);
    g.fillRect(hx + hoodW - 1, y0 - 4, 1, 4);
    // rivets
    g.fillStyle = PANEL_LO;
    for (let x = 3; x < W; x += Math.max(24, Math.floor(W / 16))) {
      g.fillRect(x, H - 3, 1, 1);
    }

    const boxW = Math.max(84, Math.min(110, Math.floor(W * 0.26)));

    // --- left: speed gauge
    const lx = 4;
    this.bevelBox(lx, y0 + 4, boxW, DH - 8);
    const total = d.speed + d.boost;
    const frac = Math.min(1, total / Math.max(1, tuning.maxSpeed + tuning.boostAdd));
    drawText(g, 'SPD', lx + 4, y0 + 7, { color: DIM });
    const segs = Math.floor((boxW - 30) / 4);
    const lit = Math.round(frac * segs);
    for (let i = 0; i < segs; i++) {
      const f = i / segs;
      const on = i < lit;
      g.fillStyle = on ? (f < 0.55 ? '#3cdc3c' : f < 0.8 ? '#f0dc28' : '#f03c28') : '#16221a';
      g.fillRect(lx + 25 + i * 4, y0 + 7, 3, 7);
    }
    drawText(g, String(Math.round(total * 10)).padStart(3, '0'), lx + 4, y0 + 16, { color: d.boost > 1 ? '#9aff6a' : '#ffffff' });
    drawText(g, 'KM/H', lx + 26, y0 + 16, { color: DIM });
    if (d.boost > 1 && Math.floor(d.time * 6) % 2 === 0) drawText(g, 'BOOST', lx + boxW - 4, y0 + 16, { align: 'right', color: '#9aff6a' });

    // --- right: time + indicator lights
    const rx = W - 4 - boxW;
    this.bevelBox(rx, y0 + 4, boxW, DH - 8);
    drawText(g, 'TIME', rx + 4, y0 + 7, { color: DIM });
    drawText(g, d.runTime.toFixed(2).padStart(6, '0'), rx + boxW - 4, y0 + 7, { align: 'right', color: '#ffffff' });
    const light = (x: number, label: string, on: boolean, color: string) => {
      g.fillStyle = on ? color : '#202030';
      g.fillRect(x, y0 + 16, 5, 7);
      drawText(g, label, x + 8, y0 + 16, { color: on ? '#ffffff' : DIM });
    };
    light(rx + 4, 'JMP', d.grounded && d.status === 'playing', '#3cdc3c');
    light(rx + 4 + Math.floor(boxW / 2), 'BST', d.boost > 1, '#9aff6a');

    // --- center: sector + progress
    const cx = lx + boxW + 4;
    const cw = rx - 4 - cx;
    if (cw > 40) {
      this.bevelBox(cx, y0 + 4, cw, DH - 8);
      let label = `${d.level}/${d.levelCount} ${d.levelName}`;
      while (textWidth(label) > cw - 8 && label.length > 3) label = label.slice(0, -1);
      drawText(g, label, cx + cw / 2, y0 + 7, { align: 'center', color: '#8cdcff' });
      const bx = cx + 4;
      const bw = cw - 8;
      g.fillStyle = '#122030';
      g.fillRect(bx, y0 + 17, bw, 5);
      const fill = Math.round(bw * Math.min(1, Math.max(0, d.progress)));
      for (let x = 0; x < fill; x += 3) {
        g.fillStyle = x % 6 === 0 ? '#38c8f0' : '#2a9ac0';
        g.fillRect(bx + x, y0 + 17, Math.min(2, fill - x), 5);
      }
      // ship marker + finish flag
      g.fillStyle = '#ffffff';
      g.fillRect(bx + Math.min(bw - 2, fill), y0 + 16, 2, 7);
      g.fillStyle = (Math.floor(d.time * 4) % 2) ? '#ffffff' : '#000000';
      g.fillRect(bx + bw - 2, y0 + 15, 2, 2);
    }
  }

  // ---- center messages ----

  private drawMessages(d: HudData, W: number, H: number): void {
    const g = this.ctx;
    const cy = Math.round(H * 0.3);
    const cycle = CYCLE[Math.floor(d.time * 10) % CYCLE.length];
    const blink = Math.floor(d.time * 3) % 2 === 0;
    const big = Math.max(2, Math.floor(H / 80));

    if (d.status === 'crashed') {
      drawText(g, 'CRASHED', W / 2, cy, { align: 'center', scale: big, color: blink ? '#ff3c28' : '#ffa028', shadow: '#000' });
    } else if (d.status === 'won') {
      const last = d.level === d.levelCount;
      drawText(g, last ? 'ALL SECTORS CLEAR!' : 'SECTOR CLEAR!', W / 2, cy, { align: 'center', scale: big, color: cycle, shadow: '#000' });
      drawText(g, `TIME ${d.runTime.toFixed(2)}   TRIES ${d.attempt}`, W / 2, cy + 9 * big, { align: 'center', color: '#ffffff', shadow: '#000' });
      if (d.statusTime > 0.6 && blink)
        drawText(g, last ? 'PRESS SPACE TO FLY AGAIN' : 'PRESS SPACE FOR NEXT SECTOR', W / 2, cy + 9 * big + 12, { align: 'center', color: '#ffdc3c', shadow: '#000' });
    } else if (d.attempt === 1 && d.runTime < 2.4) {
      drawText(g, `SECTOR ${d.level}`, W / 2, cy, { align: 'center', scale: big, color: cycle, shadow: '#000' });
      drawText(g, d.levelName, W / 2, cy + 9 * big, { align: 'center', scale: Math.max(1, big - 1), color: '#ffffff', shadow: '#000' });
    } else if (d.runTime < 0.8) {
      drawText(g, 'GO!', W / 2, cy, { align: 'center', scale: big, color: cycle, shadow: '#000' });
    }
  }
}

function fmt(v: number): string {
  return Number.isInteger(v) ? String(v) : v.toFixed(2);
}
