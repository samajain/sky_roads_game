// Audio: 8-bit style sound effects and a procedural "funky space science" soundtrack,
// all synthesized live with the Web Audio API (no sample files).
// Browsers only allow audio after a user gesture, so call unlock() from a key/pointer handler.

type Wave = OscillatorType;

/** Per-sector music settings: key (MIDI root of the bass), tempo, and a seed for the lead motif. */
const SONGS = [
  { root: 40, bpm: 112, seed: 1 }, // E
  { root: 43, bpm: 116, seed: 2 }, // G
  { root: 45, bpm: 122, seed: 3 }, // A
  { root: 38, bpm: 108, seed: 4 }, // D
  { root: 36, bpm: 98, seed: 5 }, // C, slow and heavy at the black hole
  { root: 41, bpm: 126, seed: 6 }, // F
];

// One bar = 16 sixteenth steps. Chord roots (semitones) for a 4-bar loop: i7 - IV7 - i7 - bVII.
const CHORDS = [0, 5, 0, 10];
const CHORD_TONES: Record<number, number[]> = { 0: [0, 3, 7, 10], 5: [0, 4, 7, 10], 10: [0, 4, 7, 9] };
// Octave-popping funk bass (null = rest), relative to the chord root.
const BASS = [0, null, null, 12, null, null, 0, null, 10, null, 12, null, 0, null, 7, 10];
const KICK = [1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 0, 0];
const SNARE = [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 1];
const STAB = [0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0];
const PENTA = [0, 3, 5, 7, 10, 12, 15, 17];

const midi = (n: number) => 440 * Math.pow(2, (n - 69) / 12);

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

export class GameAudio {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private sfx!: GainNode;
  private music!: GainNode;
  private noise!: AudioBuffer;
  private muted = false;
  private song = SONGS[0];
  private motif: (number | null)[] = [];
  private step = 0;
  private nextTime = 0;
  private timer: number | undefined;

  /** Creates/resumes the audio context. Safe to call on every user gesture. */
  unlock(): void {
    if (!this.ctx) {
      const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return;
      const ctx = new Ctx();
      this.ctx = ctx;
      this.master = ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.5;
      this.master.connect(ctx.destination);
      this.sfx = ctx.createGain();
      this.sfx.gain.value = 0.55;
      this.sfx.connect(this.master);
      this.music = ctx.createGain();
      this.music.gain.value = 0.32;
      this.music.connect(this.master);

      // Spacey echo on the music bus.
      const delay = ctx.createDelay(1);
      delay.delayTime.value = 0.33;
      const fb = ctx.createGain();
      fb.gain.value = 0.32;
      const tone = ctx.createBiquadFilter();
      tone.type = 'lowpass';
      tone.frequency.value = 2200;
      const wet = ctx.createGain();
      wet.gain.value = 0.35;
      this.music.connect(delay);
      delay.connect(tone);
      tone.connect(fb);
      fb.connect(delay);
      tone.connect(wet);
      wet.connect(this.master);

      this.noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;

      document.addEventListener('visibilitychange', () => {
        if (document.hidden) void ctx.suspend();
        else void ctx.resume();
      });
      this.startMusic();
    }
    if (this.ctx.state === 'suspended' && !document.hidden) void this.ctx.resume();
  }

  get isMuted(): boolean {
    return this.muted;
  }

  toggleMute(): void {
    this.muted = !this.muted;
    if (this.ctx) this.master.gain.setTargetAtTime(this.muted ? 0 : 0.5, this.ctx.currentTime, 0.02);
  }

  /** Switches the soundtrack to the given sector's song (0-based). */
  setSong(level: number): void {
    this.song = SONGS[level % SONGS.length];
    const r = rng(this.song.seed * 977);
    // A 2-bar lead motif from the minor pentatonic scale; mostly rests so it stays funky.
    this.motif = Array.from({ length: 32 }, (_, i) => {
      const density = i % 4 === 0 ? 0.55 : i % 2 === 0 ? 0.3 : 0.18;
      return r() < density ? PENTA[Math.floor(r() * PENTA.length)] : null;
    });
    if (this.ctx) {
      this.step = 0;
      this.nextTime = this.ctx.currentTime + 0.1;
    }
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
    this.duck(1.2);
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
    this.duck(2.2);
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
    const t = c.currentTime;
    const o = this.note(type, f0, t, dur, vol, this.sfx, 0.5);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  }

  /** Filtered noise burst (crash, thud, drums). */
  private burst(dur: number, cutoff: number, vol: number, cutoffEnd = cutoff, t = this.ctx?.currentTime ?? 0, dest?: AudioNode, type: BiquadFilterType = 'lowpass'): void {
    const c = this.ctx;
    if (!c) return;
    const src = c.createBufferSource();
    src.buffer = this.noise;
    const f = c.createBiquadFilter();
    f.type = type;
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

  /** Briefly lowers the music so a jingle can be heard. */
  private duck(seconds: number): void {
    const c = this.ctx!;
    const g = this.music.gain;
    g.cancelScheduledValues(c.currentTime);
    g.setTargetAtTime(0.08, c.currentTime, 0.03);
    g.setTargetAtTime(0.32, c.currentTime + seconds, 0.4);
  }

  // ---------- music sequencer ----------

  private startMusic(): void {
    if (!this.motif.length) this.setSong(0);
    this.step = 0;
    this.nextTime = this.ctx!.currentTime + 0.15;
    // Look-ahead scheduler: every 25 ms, schedule any 16th-notes due in the next 120 ms.
    this.timer = window.setInterval(() => this.schedule(), 25);
  }

  private schedule(): void {
    const c = this.ctx;
    if (!c || c.state !== 'running') return;
    const stepDur = 60 / this.song.bpm / 4;
    if (this.nextTime < c.currentTime - 0.5) this.nextTime = c.currentTime + 0.05; // fell behind (tab was hidden)
    while (this.nextTime < c.currentTime + 0.12) {
      this.playStep(this.step, this.nextTime, stepDur);
      this.nextTime += stepDur;
      this.step++;
    }
  }

  private playStep(step: number, t: number, sd: number): void {
    const s = step % 16;
    const bar = Math.floor(step / 16);
    const chord = CHORDS[bar % 4];
    const root = this.song.root + chord;
    const tones = CHORD_TONES[chord];
    const out = this.music;
    const intro = bar < 2; // drums + bass only for the first two bars
    // slight swing on the off 16ths
    const tt = t + (s % 2 === 1 ? sd * 0.12 : 0);

    // Drums
    if (KICK[s]) this.kick(tt);
    if (SNARE[s] && !intro) this.burst(0.12, 5200, 0.32, 1400, tt, out, 'bandpass');
    if (s % 2 === 0) this.burst(0.03, 9000, s % 4 === 2 ? 0.12 : 0.06, 9000, tt, out, 'highpass');
    if (s === 14 && bar % 2 === 1) this.burst(0.16, 8000, 0.08, 8000, tt, out, 'highpass');

    // Bass: sawtooth through a "wah" low-pass envelope
    const b = BASS[s];
    if (b !== null) {
      const c = this.ctx!;
      const o = c.createOscillator();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(midi(root + b), tt);
      const f = c.createBiquadFilter();
      f.type = 'lowpass';
      f.Q.value = 9;
      f.frequency.setValueAtTime(1800, tt);
      f.frequency.exponentialRampToValueAtTime(220, tt + sd * 1.6);
      const g = c.createGain();
      g.gain.setValueAtTime(0.32, tt);
      g.gain.exponentialRampToValueAtTime(0.0001, tt + sd * 1.8);
      o.connect(f);
      f.connect(g);
      g.connect(out);
      o.start(tt);
      o.stop(tt + sd * 2);
    }

    if (intro) return;

    // Chord stabs on the off-beats (clav-ish square chords)
    if (STAB[s]) for (const n of tones.slice(1)) this.note('square', midi(root + 24 + n), tt, sd * 0.9, 0.035, out, 0.6);

    // Lead motif on bars 2 and 4 of each 4-bar phrase
    if (bar % 4 === 1 || bar % 4 === 3) {
      const m = this.motif[(bar % 2) * 16 + s];
      if (m !== null && m !== undefined) this.note('square', midi(this.song.root + 36 + m), tt, sd * 1.5, 0.05, out, 0.5);
    }

    // "Science lab" blips: arpeggiated chord tones on bars 3 of each phrase
    if (bar % 4 === 2 && s % 2 === 0) {
      const n = tones[(s / 2) % tones.length] + (s >= 8 ? 12 : 0);
      this.note('triangle', midi(root + 48 + n), tt, sd * 0.7, 0.06, out, 0.5);
    }

    // Theremin swoop every 8 bars
    if (bar % 8 === 0 && s === 0) this.theremin(t, sd * 16, root + 36);
  }

  private kick(t: number): void {
    const c = this.ctx!;
    const o = c.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(150, t);
    o.frequency.exponentialRampToValueAtTime(45, t + 0.12);
    const g = c.createGain();
    g.gain.setValueAtTime(0.7, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
    o.connect(g);
    g.connect(this.music);
    o.start(t);
    o.stop(t + 0.2);
  }

  /** A wobbly sine that glides between notes, the classic B-movie sci-fi sound. */
  private theremin(t: number, dur: number, base: number): void {
    const c = this.ctx!;
    const o = c.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(midi(base + 7), t);
    o.frequency.exponentialRampToValueAtTime(midi(base + 12), t + dur * 0.3);
    o.frequency.exponentialRampToValueAtTime(midi(base + 10), t + dur * 0.6);
    o.frequency.exponentialRampToValueAtTime(midi(base + 3), t + dur);
    const lfo = c.createOscillator();
    lfo.frequency.value = 6.5;
    const depth = c.createGain();
    depth.gain.value = 9;
    lfo.connect(depth);
    depth.connect(o.frequency);
    const g = c.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.07, t + dur * 0.15);
    g.gain.setValueAtTime(0.07, t + dur * 0.75);
    g.gain.linearRampToValueAtTime(0, t + dur);
    o.connect(g);
    g.connect(this.music);
    o.start(t);
    lfo.start(t);
    o.stop(t + dur + 0.05);
    lfo.stop(t + dur + 0.05);
  }

  dispose(): void {
    window.clearInterval(this.timer);
    void this.ctx?.close();
  }
}
