// HUD: speed readout, distance progress bar, status messages and the H-toggled debug panel.
import { DEFAULT_TUNING, tuning, type Tuning } from './physics';
import type { ShipStatus } from './ship';

interface SliderDef {
  key: keyof Tuning;
  label: string;
  min: number;
  max: number;
  step: number;
}

const SLIDERS: SliderDef[] = [
  { key: 'gravity', label: 'Gravity', min: 5, max: 80, step: 0.5 },
  { key: 'jumpImpulse', label: 'Jump impulse', min: 2, max: 25, step: 0.5 },
  { key: 'cruiseSpeed', label: 'Forward speed', min: 2, max: 60, step: 0.5 },
  { key: 'maxSpeed', label: 'Max speed (W)', min: 5, max: 80, step: 0.5 },
  { key: 'launchImpulse', label: 'Launch impulse', min: 5, max: 40, step: 0.5 },
  { key: 'steerSpeed', label: 'Steer speed', min: 2, max: 20, step: 0.5 },
  { key: 'crumbleDelay', label: 'Crumble delay', min: 0.05, max: 2, step: 0.05 },
];

export interface HudData {
  speed: number;
  boost: number;
  progress: number; // 0..1
  status: ShipStatus;
  runTime: number;
  attempt: number;
  grounded: boolean;
  fps: number;
  x: number;
  y: number;
  z: number;
  vy: number;
}

export class Hud {
  private readonly el: HTMLDivElement;
  private readonly speedValue: HTMLElement;
  private readonly speedFill: HTMLElement;
  private readonly progressFill: HTMLElement;
  private readonly progressPct: HTMLElement;
  private readonly timeEl: HTMLElement;
  private readonly msgBig: HTMLElement;
  private readonly msgSub: HTMLElement;
  private readonly debug: HTMLElement;
  private readonly readout: HTMLElement;
  private readonly sliderEls = new Map<keyof Tuning, { input: HTMLInputElement; value: HTMLElement }>();

  constructor(root: HTMLElement) {
    this.el = document.createElement('div');
    this.el.className = 'hud';
    this.el.innerHTML = `
      <div class="hud-speed box">
        <div class="label">SPEED</div>
        <div class="value"><span data-speed>000</span><small>KM/H</small></div>
        <div class="bar"><div class="fill" data-speed-fill></div></div>
      </div>
      <div class="hud-progress box">
        <div class="label">DISTANCE <span data-pct>0%</span></div>
        <div class="bar long"><div class="fill" data-progress-fill></div></div>
      </div>
      <div class="hud-time box"><div class="label">TIME</div><div class="value" data-time>0.00</div></div>
      <div class="hud-msg"><div class="big" data-msg-big></div><div class="sub" data-msg-sub></div></div>
      <div class="hud-help">A/D steer · W/S throttle · SPACE jump · R restart · H debug</div>
      <div class="hud-debug box hidden" data-debug>
        <div class="label">DEBUG · TUNING</div>
        <div data-sliders></div>
        <button type="button" data-reset>RESET DEFAULTS</button>
        <pre data-readout></pre>
      </div>
      <div class="scanlines"></div>
    `;
    root.appendChild(this.el);

    const q = <T extends HTMLElement>(sel: string) => this.el.querySelector<T>(sel)!;
    this.speedValue = q('[data-speed]');
    this.speedFill = q('[data-speed-fill]');
    this.progressFill = q('[data-progress-fill]');
    this.progressPct = q('[data-pct]');
    this.timeEl = q('[data-time]');
    this.msgBig = q('[data-msg-big]');
    this.msgSub = q('[data-msg-sub]');
    this.debug = q('[data-debug]');
    this.readout = q('[data-readout]');

    const sliders = q('[data-sliders]');
    for (const def of SLIDERS) {
      const row = document.createElement('label');
      row.className = 'slider';
      row.innerHTML = `<span>${def.label}</span><input type="range" min="${def.min}" max="${def.max}" step="${def.step}"><b></b>`;
      const input = row.querySelector('input')!;
      const value = row.querySelector('b')!;
      input.addEventListener('input', () => {
        tuning[def.key] = parseFloat(input.value);
        value.textContent = fmt(tuning[def.key]);
      });
      // Don't let a focused slider eat arrow keys meant for steering.
      input.addEventListener('pointerup', () => input.blur());
      input.addEventListener('change', () => input.blur());
      sliders.appendChild(row);
      this.sliderEls.set(def.key, { input, value });
    }
    q<HTMLButtonElement>('[data-reset]').addEventListener('click', (e) => {
      Object.assign(tuning, DEFAULT_TUNING);
      this.syncSliders();
      (e.currentTarget as HTMLButtonElement).blur();
    });
    this.syncSliders();
  }

  toggleDebug(): void {
    this.debug.classList.toggle('hidden');
  }

  private syncSliders(): void {
    for (const [key, { input, value }] of this.sliderEls) {
      input.value = String(tuning[key]);
      value.textContent = fmt(tuning[key]);
    }
  }

  update(d: HudData): void {
    const total = d.speed + d.boost;
    this.speedValue.textContent = String(Math.round(total * 10)).padStart(3, '0');
    this.speedFill.style.width = `${Math.min(100, (total / Math.max(tuning.maxSpeed + tuning.boostAdd, 1)) * 100)}%`;
    this.speedFill.classList.toggle('boost', d.boost > 1);

    const pct = Math.round(d.progress * 100);
    this.progressFill.style.width = `${d.progress * 100}%`;
    this.progressPct.textContent = `${pct}%`;
    this.timeEl.textContent = d.runTime.toFixed(2);

    let big = '';
    let sub = '';
    if (d.status === 'crashed') {
      big = 'CRASHED';
      sub = 'restarting…';
    } else if (d.status === 'won') {
      big = 'GOAL!';
      sub = `${d.runTime.toFixed(2)}s · attempt ${d.attempt} · press R to race again`;
    } else if (d.runTime < 1.2) {
      big = d.attempt > 1 ? `ATTEMPT ${d.attempt}` : 'GO!';
    }
    if (this.msgBig.textContent !== big) this.msgBig.textContent = big;
    if (this.msgSub.textContent !== sub) this.msgSub.textContent = sub;
    this.msgBig.dataset.status = d.status;

    if (!this.debug.classList.contains('hidden')) {
      this.readout.textContent =
        `fps      ${d.fps.toFixed(0)}\n` +
        `pos      ${d.x.toFixed(2)}, ${d.y.toFixed(2)}, ${d.z.toFixed(1)}\n` +
        `vy       ${d.vy.toFixed(2)}\n` +
        `speed    ${d.speed.toFixed(1)} + boost ${d.boost.toFixed(1)}\n` +
        `grounded ${d.grounded}\n` +
        `status   ${d.status}`;
    }
  }
}

function fmt(v: number): string {
  return Number.isInteger(v) ? String(v) : v.toFixed(2);
}
