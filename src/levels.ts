// Level definitions: grid, color palette and space backdrop for each sector.
import type { BackdropId } from './backdrops';

export interface LevelPalette {
  sky: number; // background + fog color
  tileA: number; // normal tile top (even rows)
  tileB: number; // normal tile top (odd rows)
  side: number; // normal tile sides
}

export interface LevelDef {
  name: string;
  backdrop: BackdropId;
  palette: LevelPalette;
  /** Rows of 5 lanes; tile codes from TILE in track.ts. Row 0 is the start. Empty for the endless sector. */
  grid: number[][];
  /** Difficulty: multiplies min/cruise/max speed (default 1). */
  speed?: number;
  /** Difficulty: multiplies tuning.crumbleDelay (default 1; lower = tiles drop sooner). */
  crumble?: number;
  /** Endless sector: the track is generated on the fly (endless.ts) and never ends. */
  endless?: boolean;
}

const rep = (row: string, n: number): string[] => Array<string>(n).fill(row);
const parse = (rows: string[]): number[][] => rows.map((r) => [...r].map(Number));

// Tile codes: 0 void · 1 normal · 2 boost · 3 launch · 4 crumble · 5 goal
export const LEVELS: LevelDef[] = [
  {
    name: 'ORBIT STATION',
    backdrop: 'gasGiant',
    speed: 1, crumble: 1,
    palette: { sky: 0x020208, tileA: 0x5a6ea0, tileB: 0x46588a, side: 0x24304e },
    grid: parse([
      ...rep('11111', 6), ...rep('01110', 4), ...rep('11111', 2),
      '00000', ...rep('11111', 3),
      '00000', '00000', ...rep('11111', 3),
      ...rep('10101', 6), ...rep('11111', 2),
      ...rep('01210', 3), ...rep('11111', 3), '00000', '00000', ...rep('11111', 3),
      '11111', '00300', ...rep('00000', 4), ...rep('11111', 3),
      ...rep('01110', 3), ...rep('11111', 2),
      ...rep('55555', 3),
    ]),
  },
  {
    name: 'NEBULA DRIFT',
    backdrop: 'nebula',
    speed: 1.04, crumble: 0.95,
    palette: { sky: 0x0a0212, tileA: 0x9a4a8a, tileB: 0x7c3672, side: 0x3a1236 },
    grid: parse([
      ...rep('11111', 6),
      ...rep('11011', 4), ...rep('10001', 4), ...rep('11011', 2), ...rep('11111', 2),
      '00000', ...rep('11111', 2),
      ...rep('00400', 6), ...rep('11111', 2),
      '11100', '11100', '11100', '01100', '01110', '00110', '00111',
      '00011', '00011', '00111', '01110', '11100', '11000', ...rep('11111', 2),
      '00000', '00000', ...rep('11111', 3),
      '44444', '14441', '44444', '14441', ...rep('11111', 2),
      ...rep('01110', 2), ...rep('00100', 6), '01110', '11111',
      ...rep('55555', 3),
    ]),
  },
  {
    name: 'PULSAR RUN',
    backdrop: 'pulsar',
    speed: 1.08, crumble: 0.9,
    palette: { sky: 0x01060c, tileA: 0x2f8fa0, tileB: 0x237282, side: 0x0d3542 },
    grid: parse([
      ...rep('11111', 5),
      '02220', '02220', ...rep('11111', 2), '00000', '00000', '00000', ...rep('11111', 3),
      ...rep('10101', 4), ...rep('12121', 2), ...rep('10101', 2), '11111',
      '00000', '00000', ...rep('11111', 2),
      ...rep('00100', 4), '00300', ...rep('00000', 4), ...rep('00100', 3), '01110',
      ...rep('11111', 2),
      '11000', '11000', '11000', '11100', '01110', '00111', '00011', '00011', '00011', '00111', '01110', '11111',
      '02220', '00000', '00000', '00000', ...rep('11111', 2),
      ...rep('55555', 3),
    ]),
  },
  {
    name: 'SUPERNOVA',
    backdrop: 'supernova',
    speed: 1.12, crumble: 0.85,
    palette: { sky: 0x0c0403, tileA: 0x3a6a8a, tileB: 0x2c5470, side: 0x12283a },
    grid: parse([
      ...rep('11111', 5),
      ...rep('14441', 4), '11111',
      '00000', '44444', '44444', '11111',
      '11111', '03330', ...rep('00000', 4), ...rep('11111', 2),
      ...rep('00400', 8), '11111',
      ...rep('01010', 4), '11111',
      '22222', '00000', '00000', '00000', '11111', '11111',
      ...rep('44444', 6), ...rep('11111', 2),
      ...rep('55555', 3),
    ]),
  },
  {
    name: 'EVENT HORIZON',
    backdrop: 'blackHole',
    speed: 1.16, crumble: 0.8,
    palette: { sky: 0x000000, tileA: 0x6a6a7c, tileB: 0x525264, side: 0x24242e },
    grid: parse([
      ...rep('11111', 5),
      ...rep('00100', 6), '01110', '11111',
      '00000', '00000', '11111',
      ...rep('10001', 5), '11011', '11111',
      '11111', '01110', '01110', '00300', ...rep('00000', 4), ...rep('00400', 4), '11111',
      ...rep('11111', 3), '00000', ...rep('11111', 3), '00000', ...rep('11111', 3), '00000', ...rep('11111', 2),
      ...rep('44044', 3), '11111',
      '11000', '11000', '11100', '01100', '01110', '00110', '00111',
      '00011', '00011', '00111', '01110', '11100', '11000', '11111',
      '02220', '02220', ...rep('00000', 3), ...rep('11111', 4), '11311', ...rep('00000', 4), ...rep('11111', 2),
      ...rep('55555', 3),
    ]),
  },
  {
    name: 'GALACTIC CORE',
    backdrop: 'galaxy',
    speed: 1.2, crumble: 0.8,
    palette: { sky: 0x04020c, tileA: 0x5a4aa0, tileB: 0x463a84, side: 0x1f1840 },
    grid: parse([
      ...rep('11111', 6), ...rep('01110', 4), ...rep('11111', 2),
      '00000', ...rep('11111', 3),
      '00000', '00000', ...rep('11111', 3),
      ...rep('10101', 6), ...rep('11111', 2),
      ...rep('01210', 3), ...rep('11111', 3), '00000', '00000', ...rep('11111', 3),
      ...rep('00400', 6), ...rep('11111', 2),
      '11111', '00300', ...rep('00000', 4), ...rep('11111', 3),
      '11000', '11000', '11100', '01100', '01110', '00110', '00111',
      '00011', '00011', '00111', '01110', '11100', '11000', ...rep('11111', 2),
      '44444', '14441', '44444', '14441', '11111', '00000',
      ...rep('11111', 3), '02220', '02220', '11111',
      '00000', '00000', '00000', ...rep('11111', 2),
      ...rep('00100', 8), '01110', '11111',
      '11111', '11311', ...rep('00000', 4), ...rep('11111', 3),
      ...rep('55555', 3),
    ]),
  },
  {
    name: 'COMET TRAIL',
    backdrop: 'comet',
    speed: 1.24,
    crumble: 0.78,
    palette: { sky: 0x020a10, tileA: 0x4a8aa8, tileB: 0x3a7490, side: 0x183848 },
    grid: parse([
      ...rep('11111', 6), ...rep('01110', 3), ...rep('11111', 2), '00000', ...rep('11111', 4),
      '11011', '11011', '10001', '10001', '11011', ...rep('11111', 3),
      ...rep('00400', 5), ...rep('11111', 3),
      '00000', '00000', ...rep('11111', 4),
      ...rep('01210', 2), ...rep('11111', 2), '00000', '00000', '00000', ...rep('11111', 4),
      ...rep('10101', 5), ...rep('11111', 3),
      '11111', '00300', ...rep('00000', 4), ...rep('11111', 4),
      ...rep('01110', 2),
      ...rep('55555', 3),
    ]),
  },
  {
    name: 'ASTEROID BELT',
    backdrop: 'asteroids',
    speed: 1.28,
    crumble: 0.75,
    palette: { sky: 0x0a0604, tileA: 0x8a6a4a, tileB: 0x74583c, side: 0x382818 },
    grid: parse([
      ...rep('11111', 6), ...rep('11000', 4), ...rep('11111', 2), ...rep('00011', 4), ...rep('11111', 3),
      '00000', ...rep('11111', 3),
      ...rep('10001', 4), ...rep('11111', 3), '00000', '00000', ...rep('11111', 4),
      '44444', '14441', '44444', ...rep('11111', 3),
      ...rep('00100', 6), '01110', ...rep('11111', 3),
      '02220', '02220', '11111', '00000', '00000', '00000', ...rep('11111', 4),
      '11000', '11000', '11100', '01100', '01110', '00110', '00111', '00011', '00011', '00111', '01110', ...rep('11111', 3),
      ...rep('55555', 3),
    ]),
  },
  {
    name: 'WORMHOLE',
    backdrop: 'wormhole',
    speed: 1.32,
    crumble: 0.72,
    palette: { sky: 0x04020a, tileA: 0x6a4aa8, tileB: 0x583c92, side: 0x241848 },
    grid: parse([
      ...rep('11111', 6), ...rep('01110', 3), ...rep('00100', 4), '01110', ...rep('11111', 3),
      '00000', ...rep('11111', 3), '00000', '00000', ...rep('11111', 4),
      '11111', '00300', ...rep('00000', 4), ...rep('11111', 4),
      '44444', '44444', '14441', '44444', ...rep('11111', 3),
      ...rep('10001', 5), '11011', ...rep('11111', 3),
      ...rep('00400', 6), ...rep('11111', 3),
      '02220', '02220', '11111', '00000', '00000', '00000', ...rep('11111', 4),
      ...rep('55555', 3),
    ]),
  },
  {
    name: 'QUASAR',
    backdrop: 'quasar',
    speed: 1.36,
    crumble: 0.7,
    palette: { sky: 0x04030a, tileA: 0x6a7a9a, tileB: 0x586684, side: 0x262c3e },
    grid: parse([
      ...rep('11111', 6), ...rep('00100', 5), '01110', ...rep('11111', 3),
      '00000', '00000', ...rep('11111', 4),
      '11000', '11000', '11000', '11100', '01110', '00111', '00011', '00011', '00011', '00111', '01110', ...rep('11111', 3),
      '44444', '14441', '44444', '14441', ...rep('11111', 3),
      '11111', '11311', ...rep('00000', 4), ...rep('11111', 4),
      ...rep('10001', 4), '11011', ...rep('11111', 3),
      ...rep('00400', 5), ...rep('11111', 3),
      '02220', '02220', '11111', '00000', '00000', '00000', ...rep('11111', 4),
      ...rep('00100', 8), '01110', ...rep('11111', 3),
      '11111', '00300', ...rep('00000', 4), ...rep('11111', 4),
      ...rep('55555', 3),
    ]),
  },
  {
    name: 'INFINITY LOOP',
    backdrop: 'gasGiant', // cycles through every backdrop as you go (see main.ts)
    palette: { sky: 0x020208, tileA: 0x3a62c0, tileB: 0x2e50a4, side: 0x16285a },
    grid: [],
    endless: true,
  },
];
