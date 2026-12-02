// Audio: 8-bit style sound effects, synthesized live with the Web Audio API (no sample files).
// Browsers only allow audio after a user gesture, so call unlock() from a key/pointer handler.

type Wave = OscillatorType;

const midi = (n: number) => 440 * Math.pow(2, (n - 69) / 12);

export class GameAudio {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private sfx!: GainNode;
  private noise!: AudioBuffer;
  private muted = false;
  private static readonly VOLUME = 0.9;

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
      this.noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;

      document.addEventListener('visibilitychange', () => {
        if (document.hidden) void ctx.suspend();
        else void ctx.resume();
      });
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
    void this.ctx?.close();
  }
}
