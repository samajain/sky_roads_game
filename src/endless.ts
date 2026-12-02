// Endless sector: an infinite, procedurally generated track.
// Rows are produced from a library of hand-checked patterns separated by full-width "safe" rows,
// so every stretch is fair. Harder patterns unlock and the padding shrinks as distance grows.

type Rand = () => number;

interface Pattern {
  /** Difficulty (0..1) at which this pattern starts appearing. */
  min: number;
  rows: (r: Rand) => string[];
}

const rep = (row: string, n: number): string[] => Array<string>(n).fill(row);

const PATTERNS: Pattern[] = [
  { min: 0, rows: () => ['00000'] },
  { min: 0, rows: () => rep('01110', 4) },
  { min: 0, rows: () => rep('10101', 5) },
  { min: 0, rows: () => rep('01210', 3) },
  { min: 0.1, rows: () => ['00000', '00000'] },
  { min: 0.15, rows: (r) => rep(r() < 0.5 ? '11000' : '00011', 4) },
  { min: 0.2, rows: (r) => rep('00400', 4 + Math.floor(r() * 3)) },
  { min: 0.25, rows: () => ['11111', '00300', ...rep('00000', 4), ...rep('11111', 2)] },
  { min: 0.35, rows: () => ['11000', '11000', '11100', '01100', '01110', '00110', '00111', '00011', '00011', '00111', '01110'] },
  { min: 0.45, rows: () => ['44444', '14441', '44444', '14441'] },
  { min: 0.5, rows: () => ['02220', '02220', '11111', '00000', '00000', '00000'] },
  { min: 0.6, rows: () => [...rep('00100', 6), '01110'] },
  { min: 0.7, rows: () => [...rep('10001', 4), '11011'] },
];

/** Distance (rows) over which the endless sector ramps from easiest to hardest. */
export const ENDLESS_RAMP_ROWS = 450;

/** Speed multiplier for the endless sector at a given row (ramps 1.0 -> 1.3). */
export function endlessSpeed(row: number): number {
  return 1 + 0.3 * Math.min(1, Math.max(0, row) / ENDLESS_RAMP_ROWS);
}

function rng(seed: number): Rand {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class EndlessGenerator {
  private readonly r: Rand;
  private readonly queue: string[] = [];
  private row = 0;
  private last = -1;

  constructor(seed: number) {
    this.r = rng(seed);
    this.queue.push(...rep('11111', 10)); // runway
  }

  /** Next row of 5 tile codes. */
  next(): number[] {
    if (!this.queue.length) this.refill();
    this.row++;
    return [...this.queue.shift()!].map(Number);
  }

  private refill(): void {
    const d = Math.min(1, this.row / ENDLESS_RAMP_ROWS);
    // A jump covers ~4 rows at the top endless speed, so keep >= 4 safe rows between patterns.
    const pad = d < 0.5 ? 5 : 4;
    const pool = PATTERNS.map((p, i) => ({ p, i })).filter(({ p, i }) => p.min <= d && i !== this.last);
    // Weight newer (harder) patterns a bit more as difficulty rises.
    const weights = pool.map(({ p }) => 1 + p.min * 2 * d);
    let pick = this.r() * weights.reduce((a, b) => a + b, 0);
    let k = 0;
    while (k < pool.length - 1 && (pick -= weights[k]) > 0) k++;
    this.last = pool[k].i;
    this.queue.push(...rep('11111', pad), ...pool[k].p.rows(this.r));
  }
}
