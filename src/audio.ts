// Audio: 8-bit style sound effects and optional minimal ambient music,
// all synthesized live with the Web Audio API (no sample files).
// Browsers only allow audio after a user gesture, so call unlock() from a key/pointer handler.

type Wave = OscillatorType;

const midi = (n: number) => 440 * Math.pow(2, (n - 69) / 12);

/** Background music choices, cycled with B. Index 0 is off. The choice is saved in localStorage. */
export const MUSIC_STYLES = ['OFF', 'DEEP DRONE', 'PULSAR PULSE', 'STAR ARP', 'SONAR'] as const;
const MUSIC_KEY = 'skyrunner.music';

export class GameAudio {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private sfx!: GainNode;
  private noise!: AudioBuffer;
  private muted = false;
  private static readonly VOLUME = 0.9;

  // music
  private music!: GainNode; // music bus (dry + echo)
  private musicIdx = Math.max(0, Math.min(MUSIC_STYLES.length - 1, Number(localStorage.getItem(MUSIC_KEY)) || 0));
  private musicNodes: AudioScheduledSourceNode[] = []; // continuous oscillators of the current style
  private musicTimer: number | undefined;
  private nextBeat = 0;
  private beat = 0;

  /** Creates/resumes the audio context. Safe to call on every user gesture. */
  unlock(): void {
    if (!this.ctx) {
      const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return;
      const ctx = new Ctx();
      this.ctx = ctx;
      this.master = ctx.createGain();
      this.master.gain.value = this.muted ? 0 : GameAudio.VOLUME;
      this.master.connect(ctx.destination);
      this.sfx = ctx.createGain();
      this.sfx.gain.value = 0.8;
      this.sfx.connect(this.master);
      // Music bus with a long, dark echo for a spacey feel.
      this.music = ctx.createGain();
      this.music.gain.value = 0.5;
      this.music.connect(this.master);
      const delay = ctx.createDelay(2);
      delay.delayTime.value = 0.48;
      const fb = ctx.createGain();
      fb.gain.value = 0.45;
      const tone = ctx.createBiquadFilter();
      tone.type = 'lowpass';
      tone.frequency.value = 1400;
      this.music.connect(delay);
      delay.connect(tone);
      tone.connect(fb);
      fb.connect(delay);
      tone.connect(this.master);

      this.noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;

      document.addEventListener('visibilitychange', () => {
        if (document.hidden) void ctx.suspend();
        else void ctx.resume();
      });
      this.startMusic();
    }
    const ctx = this.ctx;
    if (ctx.state !== 'running' && !document.hidden) {
      // Some browsers only start the context from inside a gesture: resume, and play a silent
      // one-sample buffer, which is the most reliable way to unlock audio (Safari/iOS).
      void ctx.resume().catch(() => {});
      const primer = ctx.createBufferSource();
      primer.buffer = ctx.createBuffer(1, 1, ctx.sampleRate);
      primer.connect(ctx.destination);
      primer.start();
    }
  }

  /** True once the browser has actually started audio playback. */
  get running(): boolean {
    return this.ctx?.state === 'running';
  }

  get isMuted(): boolean {
    return this.muted;
  }

  toggleMute(): void {
    this.muted = !this.muted;
    if (this.ctx) this.master.gain.setTargetAtTime(this.muted ? 0 : GameAudio.VOLUME, this.ctx.currentTime, 0.02);
  }

  // ---------- music ----------

  get musicName(): string {
    return MUSIC_STYLES[this.musicIdx];
  }

  /** Switches to the next background music style (wrapping to OFF) and returns its name. */
  cycleMusic(): string {
    this.musicIdx = (this.musicIdx + 1) % MUSIC_STYLES.length;
    try {
      localStorage.setItem(MUSIC_KEY, String(this.musicIdx));
    } catch {
      /* private mode */
    }
    this.unlock();
    this.startMusic();
    return this.musicName;
  }

  private stopMusic(): void {
    window.clearInterval(this.musicTimer);
    this.musicTimer = undefined;
    const t = this.ctx?.currentTime ?? 0;
    for (const n of this.musicNodes) {
      try {
        n.stop(t + 0.05);
      } catch {
        /* already stopped */
      }
    }
    this.musicNodes = [];
  }

  private startMusic(): void {
    const c = this.ctx;
    if (!c) return;
    this.stopMusic();
    const style = this.musicName;
    if (style === 'OFF') return;
    if (style === 'DEEP DRONE') this.drone();
    if (style === 'SONAR') this.wind();
    // Stepped styles use a look-ahead scheduler.
    if (style === 'PULSAR PULSE' || style === 'STAR ARP' || style === 'SONAR') {
      this.beat = 0;
      this.nextBeat = c.currentTime + 0.1;
      this.musicTimer = window.setInterval(() => this.scheduleMusic(style), 50);
    }
  }

  private scheduleMusic(style: string): void {
    const c = this.ctx;
    if (!c || c.state !== 'running') return;
    if (this.nextBeat < c.currentTime - 0.5) this.nextBeat = c.currentTime + 0.05; // resumed after a pause
    const step = style === 'PULSAR PULSE' ? 0.3 : style === 'STAR ARP' ? 0.45 : 2.6;
    while (this.nextBeat < c.currentTime + 0.25) {
      const t = this.nextBeat;
      const b = this.beat++;
      if (style === 'PULSAR PULSE') {
        // one note, steady eighths; every 4th slightly louder, every 16th an octave ghost
        const accent = b % 4 === 0;
        this.pluck('square', midi(45), t, 0.18, accent ? 0.16 : 0.09, accent ? 900 : 500);
        if (b % 16 === 8) this.pluck('triangle', midi(57), t, 0.4, 0.06, 1200);
      } else if (style === 'STAR ARP') {
        // slow minor arpeggio, one chord, occasionally reaching up
        const notes = [57, 64, 69, 72];
        const n = notes[b % 4] + (b % 32 >= 24 ? 12 : 0);
        this.pluck('triangle', midi(n), t, 0.9, 0.12, 2400);
        if (b % 8 === 0) this.pluck('sine', midi(33), t, 3.4, 0.18, 400);
      } else {
        // sonar ping, every third one a lower answer
        this.pluck('sine', midi(b % 3 === 2 ? 76 : 81), t, 1.8, 0.14, 6000);
      }
      this.nextBeat += step;
    }
  }

  /** Short enveloped note through a low-pass filter on the music bus. */
  private pluck(type: Wave, freq: number, t: number, dur: number, vol: number, cutoff: number): void {
    const c = this.ctx!;
    const o = c.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    const f = c.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = cutoff;
    const g = c.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(f);
    f.connect(g);
    g.connect(this.music);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  /** Continuous low drone: detuned saws through a slowly sweeping filter, plus a faint high shimmer. */
  private drone(): void {
    const c = this.ctx!;
    const f = c.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 260;
    f.Q.value = 6;
    const g = c.createGain();
    g.gain.value = 0.16;
    f.connect(g);
    g.connect(this.music);
    for (const hz of [55, 55.35, 82.4]) {
      const o = c.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = hz;
      o.connect(f);
      o.start();
      this.musicNodes.push(o);
    }
    const lfo = c.createOscillator();
    lfo.frequency.value = 0.06;
    const depth = c.createGain();
    depth.gain.value = 180;
    lfo.connect(depth);
    depth.connect(f.frequency);
    lfo.start();
    const shimmer = c.createOscillator();
    shimmer.type = 'triangle';
    shimmer.frequency.value = 880;
    const sg = c.createGain();
    sg.gain.value = 0.012;
    const trem = c.createOscillator();
    trem.frequency.value = 0.2;
    const tg = c.createGain();
    tg.gain.value = 0.01;
    trem.connect(tg);
    tg.connect(sg.gain);
    shimmer.connect(sg);
    sg.connect(this.music);
    shimmer.start();
    trem.start();
    this.musicNodes.push(lfo, shimmer, trem);
  }

  /** Faint filtered-noise "cosmic wind" bed for SONAR. */
  private wind(): void {
    const c = this.ctx!;
    const src = c.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const f = c.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 500;
    f.Q.value = 0.8;
    const lfo = c.createOscillator();
    lfo.frequency.value = 0.08;
    const depth = c.createGain();
    depth.gain.value = 300;
    lfo.connect(depth);
    depth.connect(f.frequency);
    const g = c.createGain();
    g.gain.value = 0.05;
    src.connect(f);
    f.connect(g);
    g.connect(this.music);
    src.start();
    lfo.start();
    this.musicNodes.push(src, lfo);
  }

  // ---------- sound effects ----------

  jump(): void {
    this.sweep('square', 280, 820, 0.14, 0.3);
  }

  launch(): void {
    this.sweep('square', 160, 1400, 0.38, 0.32);
    this.sweep('triangle', 80, 700, 0.38, 0.3);
  }

  land(strength: number): void {
    const v = Math.min(1, strength);
    this.sweep('square', 180, 60, 0.08, 0.25 * v);
    this.burst(0.06, 900, 0.25 * v);
  }

  boost(): void {
    const c = this.ctx;
    if (!c) return;
    [0, 4, 7, 12, 16].forEach((n, i) => this.note('square', midi(72 + n), c.currentTime + i * 0.035, 0.05, 0.16, this.sfx));
  }

  crash(): void {
    const c = this.ctx;
    if (!c) return;
    this.burst(0.7, 2400, 0.7, 120);
    this.sweep('sawtooth', 300, 40, 0.5, 0.35);
    this.sweep('square', 120, 30, 0.6, 0.25);
  }

  /** Throttle up: a rising engine rev. */
  accelerate(): void {
    this.sweep('sawtooth', 90, 360, 0.32, 0.2);
    this.sweep('square', 180, 720, 0.32, 0.1);
  }

  /** Brake: a falling engine spool-down. */
  decelerate(): void {
    this.sweep('sawtooth', 320, 80, 0.3, 0.2);
    this.sweep('square', 640, 160, 0.3, 0.08);
  }

  /** Takeoff to interstellar space: a long rising engine roar. */
  warp(): void {
    const c = this.ctx;
    if (!c) return;
    const t = c.currentTime;
    this.note('sawtooth', 55, t, 3, 0.2, this.sfx, 0.2).frequency.exponentialRampToValueAtTime(1500, t + 2.8);
    this.note('square', 110, t, 3, 0.08, this.sfx, 0.2).frequency.exponentialRampToValueAtTime(3000, t + 2.8);
    this.burst(3, 200, 0.3, 6000);
  }

  fall(): void {
    this.sweep('triangle', 900, 120, 0.45, 0.35);
  }

  win(): void {
    const c = this.ctx;
    if (!c) return;
    const t = c.currentTime + 0.02;
    const notes = [60, 64, 67, 72, 67, 72, 76, 79];
    notes.forEach((n, i) => {
      this.note('square', midi(n + 12), t + i * 0.08, 0.075, 0.2, this.sfx);
      this.note('triangle', midi(n), t + i * 0.08, 0.075, 0.25, this.sfx);
    });
    const end = t + notes.length * 0.08;
    for (const n of [72, 76, 79, 84]) this.note('square', midi(n), end, 0.6, 0.09, this.sfx, 0.5);
    this.note('triangle', midi(48), end, 0.6, 0.35, this.sfx, 0.5);
  }

  // ---------- synth helpers ----------

  /** Plays one enveloped note. `release` is the fraction of `dur` spent fading out. */
  private note(type: Wave, freq: number, t: number, dur: number, vol: number, dest: AudioNode, release = 0.3): OscillatorNode {
    const c = this.ctx!;
    const o = c.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    const g = c.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.005);
    g.gain.setValueAtTime(vol, t + dur * (1 - release));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g);
    g.connect(dest);
    o.start(t);
    o.stop(t + dur + 0.02);
    return o;
  }

  /** Pitch sweep, the classic 8-bit "bwoop". */
  private sweep(type: Wave, f0: number, f1: number, dur: number, vol: number): void {
    const c = this.ctx;
    if (!c) return;
    const t = c.currentTime + 0.005;
    const o = this.note(type, f0, t, dur, vol, this.sfx, 0.5);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  }

  /** Filtered noise burst (crash, thud, drums). */
  private burst(dur: number, cutoff: number, vol: number, cutoffEnd = cutoff, t = this.ctx?.currentTime ?? 0, dest?: AudioNode): void {
    const c = this.ctx;
    if (!c) return;
    const src = c.createBufferSource();
    src.buffer = this.noise;
    const f = c.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(cutoff, t);
    f.frequency.exponentialRampToValueAtTime(Math.max(30, cutoffEnd), t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f);
    f.connect(g);
    g.connect(dest ?? this.sfx);
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.02);
  }

  dispose(): void {
    this.stopMusic();
    void this.ctx?.close();
  }
}
