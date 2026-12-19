import type { AABB, Team } from './types.js';

export type Mat =
  | 'brick'
  | 'brickRed'
  | 'brickBlu'
  | 'wood'
  | 'woodDark'
  | 'metal'
  | 'concrete'
  | 'concreteDark'
  | 'trimRed'
  | 'trimBlu'
  | 'hazard'
  | 'water'
  | 'bannerRed'
  | 'bannerBlu'
  | 'signResupply'
  | 'signIntel'
  | 'signCapture'
  | 'signSewer'
  | 'emissiveRed'
  | 'emissiveBlu'
  | 'sand';

export interface Block extends AABB {
  mat: Mat;
  solid: boolean;
}

export interface Zone extends AABB {
  kind: 'resupply' | 'capture';
  team: Team;
}

export interface SpawnPoint {
  team: Team;
  x: number;
  y: number;
  z: number;
  yaw: number;
}

export interface FlagHome {
  team: Team;
  x: number;
  y: number;
  z: number;
}

export interface Waypoint {
  id: string;
  x: number;
  y: number;
  z: number;
  links: string[];
}

export interface MapData {
  blocks: Block[];
  solids: AABB[];
  water: AABB[];
  zones: Zone[];
  spawns: SpawnPoint[];
  flags: FlagHome[];
  waypoints: Waypoint[];
  lights: Array<{ x: number; y: number; z: number; color: number; intensity: number; distance: number }>;
}

export const Y = {
  ground: 0,
  lobby: 4,
  batt: 8,
  base: -3.4,
  water: -0.35,
  canal: -3.4,
} as const;

const X_IN = 15.7;
const Z_FRONT_IN = -16.2;
const Z_FRONT_OUT = -15.65;
const Z_BACK_IN = -39.7;
const Z_BACK_OUT = -40.55;
const Z_SPLIT = -23.5;

function swapMat(mat: Mat): Mat {
  if (mat === 'brickRed') return 'brickBlu';
  if (mat === 'brickBlu') return 'brickRed';
  if (mat === 'trimRed') return 'trimBlu';
  if (mat === 'trimBlu') return 'trimRed';
  if (mat === 'bannerRed') return 'bannerBlu';
  if (mat === 'bannerBlu') return 'bannerRed';
  if (mat === 'emissiveRed') return 'emissiveBlu';
  if (mat === 'emissiveBlu') return 'emissiveRed';
  return mat;
}

class Builder {
  blocks: Block[] = [];
  water: AABB[] = [];
  zones: Zone[] = [];
  spawns: SpawnPoint[] = [];
  flags: FlagHome[] = [];
  waypoints: Waypoint[] = [];
  lights: MapData['lights'] = [];

  add(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, mat: Mat, solid = true, mirror = false): void {
    const block: Block = {
      minX: Math.min(x0, x1),
      minY: Math.min(y0, y1),
      minZ: Math.min(z0, z1),
      maxX: Math.max(x0, x1),
      maxY: Math.max(y0, y1),
      maxZ: Math.max(z0, z1),
      mat,
      solid,
    };
    if (block.maxX - block.minX < 0.02 || block.maxY - block.minY < 0.02 || block.maxZ - block.minZ < 0.02) return;
    this.blocks.push(block);
    if (mirror) {
      this.blocks.push({
        ...block,
        minZ: -block.maxZ,
        maxZ: -block.minZ,
        mat: swapMat(block.mat),
      });
    }
  }

  waterVol(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, mirror = false): void {
    const vol: AABB = {
      minX: Math.min(x0, x1),
      minY: Math.min(y0, y1),
      minZ: Math.min(z0, z1),
      maxX: Math.max(x0, x1),
      maxY: Math.max(y0, y1),
      maxZ: Math.max(z0, z1),
    };
    this.water.push(vol);
    this.add(vol.minX, vol.minY, vol.minZ, vol.maxX, vol.maxY, vol.maxZ, 'water', false, false);
    if (mirror) {
      const flipped: AABB = { ...vol, minZ: -vol.maxZ, maxZ: -vol.minZ };
      this.water.push(flipped);
      this.add(flipped.minX, flipped.minY, flipped.minZ, flipped.maxX, flipped.maxY, flipped.maxZ, 'water', false, false);
    }
  }

  stairsZ(
    x0: number,
    x1: number,
    zLow: number,
    yLow: number,
    zDir: 1 | -1,
    steps: number,
    rise: number,
    run: number,
    mat: Mat,
    mirror: boolean,
    rails: boolean,
  ): void {
    for (let i = 0; i < steps; i++) {
      const za = zLow + zDir * run * i;
      const zb = zLow + zDir * run * (i + 1);
      const top = yLow + rise * (i + 1);
      this.add(x0, yLow - 0.15, za, x1, top, zb, mat, true, mirror);
      if (rails) {
        this.add(x0 - 0.16, top, za, x0, top + 1.22, zb, 'metal', true, mirror);
        this.add(x1, top, za, x1 + 0.16, top + 1.22, zb, 'metal', true, mirror);
      }
    }
  }

  stairsX(
    z0: number,
    z1: number,
    xLow: number,
    yLow: number,
    xDir: 1 | -1,
    steps: number,
    rise: number,
    run: number,
    mat: Mat,
    mirror: boolean,
  ): void {
    for (let i = 0; i < steps; i++) {
      const xa = xLow + xDir * run * i;
      const xb = xLow + xDir * run * (i + 1);
      const top = yLow + rise * (i + 1);
      this.add(xa, yLow - 0.1, z0, xb, top, z1, mat, true, mirror);
    }
  }

  wp(id: string, x: number, y: number, z: number, links: string[]): void {
    this.waypoints.push({ id, x, y, z, links: [...links] });
  }
}

function buildRedFort(b: Builder): void {
  const m = true;

  // Courtyard and spawn floors, with a hole for the basement stairs.
  b.add(-X_IN, -0.5, Z_BACK_IN, -3.0, 0, Z_SPLIT, 'concrete', true, m);
  b.add(3.0, -0.5, Z_BACK_IN, X_IN, 0, Z_SPLIT, 'concrete', true, m);
  b.add(-3.0, -0.5, Z_BACK_IN, 3.0, 0, -35.0, 'concrete', true, m);
  b.add(-3.0, -0.5, -28.0, 3.0, 0, Z_SPLIT, 'concrete', true, m);

  // Lower hall under the lobby, all the way to the front wall.
  b.add(-X_IN, -0.5, Z_SPLIT, X_IN, 0, Z_FRONT_IN, 'concreteDark', true, m);

  // Lobby floor and battlement floor.
  b.add(-X_IN, 3.5, Z_SPLIT, X_IN, 4, Z_FRONT_OUT, 'wood', true, m);
  b.add(-8.2, 7.5, -28.2, 8.2, 8, Z_FRONT_OUT, 'woodDark', true, m);
  b.add(-X_IN, 7.5, -28.2, -8.2, 8, -24.55, 'woodDark', true, m);
  b.add(8.2, 7.5, -28.2, X_IN, 8, -24.55, 'woodDark', true, m);
  b.add(-X_IN, 7.5, -17.15, -8.2, 8, Z_FRONT_OUT, 'woodDark', true, m);
  b.add(8.2, 7.5, -17.15, X_IN, 8, Z_FRONT_OUT, 'woodDark', true, m);

  // Outer shell.
  b.add(-16.25, -4.2, Z_BACK_OUT, -X_IN, 12.3, Z_FRONT_OUT, 'brickRed', true, m);
  b.add(X_IN, -4.2, Z_BACK_OUT, 16.25, 12.3, Z_FRONT_OUT, 'brickRed', true, m);
  b.add(-16.25, -4.2, Z_BACK_OUT, 16.25, 12.3, Z_BACK_IN, 'brickRed', true, m);

  // Front wall, built around the bridge door, sewer mouths, and sniper slits.
  const z0 = Z_FRONT_IN;
  const z1 = Z_FRONT_OUT;
  b.add(-3.6, -4.2, z0, 3.6, 4, z1, 'brickRed', true, m);
  b.add(-3.6, 6.85, z0, 3.6, 8.55, z1, 'brickRed', true, m);
  b.add(-3.6, 10.45, z0, 3.6, 12.4, z1, 'brickRed', true, m);
  b.add(-3.6, 8.55, z0, -2.75, 10.45, z1, 'brickRed', true, m);
  b.add(2.75, 8.55, z0, 3.6, 10.45, z1, 'brickRed', true, m);

  const sidePieces: Array<[number, number]> = [
    [-16.25, -8.35],
    [-5.05, -3.6],
    [3.6, 5.05],
    [8.35, 16.25],
  ];
  for (const [xa, xb] of sidePieces) {
    b.add(xa, -4.2, z0, xb, 8.55, z1, 'brickRed', true, m);
    b.add(xa, 10.45, z0, xb, 12.4, z1, 'brickRed', true, m);
  }
  // Sewer jambs under the openings, and the wall between the sewer and the door.
  b.add(-8.35, -4.2, z0, -5.05, -3.4, z1, 'brickRed', true, m);
  b.add(5.05, -4.2, z0, 8.35, -3.4, z1, 'brickRed', true, m);
  b.add(-8.35, -0.62, z0, -5.05, 8.55, z1, 'brickRed', true, m);
  b.add(5.05, -0.62, z0, 8.35, 8.55, z1, 'brickRed', true, m);

  // Slit pillars on the side front walls.
  const pillars: Array<[number, number]> = [
    [-16.25, -14.4],
    [-12.1, -10.7],
    [-8.5, -7.2],
    [-5.4, -3.6],
    [3.6, 5.4],
    [7.2, 8.5],
    [10.7, 12.1],
    [14.4, 16.25],
  ];
  for (const [xa, xb] of pillars) b.add(xa, 8.55, z0, xb, 10.45, z1, 'brickRed', true, m);

  // Team stripe under the battlement lip.
  b.add(-16.25, 7.15, Z_FRONT_OUT, 16.25, 7.48, Z_FRONT_OUT + 0.08, 'trimRed', false, m);

  // Spawn rooms.
  b.add(-9.15, 0, Z_BACK_IN, -8.7, 4.25, -37.4, 'concrete', true, m);
  b.add(-9.15, 0, -34.4, -8.7, 4.25, -33.0, 'concrete', true, m);
  b.add(-9.15, 2.75, -37.4, -8.7, 4.25, -34.4, 'concrete', true, m);
  b.add(8.7, 0, Z_BACK_IN, 9.15, 4.25, -37.4, 'concrete', true, m);
  b.add(8.7, 0, -34.4, 9.15, 4.25, -33.0, 'concrete', true, m);
  b.add(8.7, 2.75, -37.4, 9.15, 4.25, -34.4, 'concrete', true, m);
  b.add(-X_IN, 4.15, Z_BACK_IN, -8.7, 4.55, -33.0, 'concreteDark', true, m);
  b.add(8.7, 4.15, Z_BACK_IN, X_IN, 4.55, -33.0, 'concreteDark', true, m);

  // Resupply cabinets and signs.
  b.add(-13.7, 0, -39.55, -11.15, 1.85, -38.65, 'metal', true, m);
  b.add(11.15, 0, -39.55, 13.7, 1.85, -38.65, 'metal', true, m);
  b.add(-13.55, 1.9, -39.5, -11.3, 2.7, -39.35, 'signResupply', false, m);
  b.add(11.3, 1.9, -39.5, 13.55, 2.7, -39.35, 'signResupply', false, m);

  // Balcony rail so the lobby does not dump players into the courtyard by accident.
  b.add(-8.2, 4, -23.62, 8.2, 5.28, -23.28, 'metal', true, m);

  // Down stairs from lobby to courtyard, outer lanes.
  b.stairsZ(-15.55, -12.05, -30.5, 0, 1, 10, 0.4, 0.7, 'wood', m, true);
  b.stairsZ(12.05, 15.55, -30.5, 0, 1, 10, 0.4, 0.7, 'wood', m, true);

  // Battlement stairs, inner lanes, climbing toward the back.
  b.stairsZ(-11.55, -8.45, -17.85, 4, -1, 10, 0.4, 0.67, 'wood', m, true);
  b.stairsZ(8.45, 11.55, -17.85, 4, -1, 10, 0.4, 0.67, 'wood', m, true);

  // Basement stairs down the center of the courtyard.
  b.stairsZ(-2.9, 2.9, -35.0, Y.base, 1, 10, 0.34, 0.7, 'concreteDark', m, true);

  // Basement floor and intel pedestal.
  b.add(-9.6, -3.9, Z_BACK_IN, 9.6, Y.base, -35.0, 'concreteDark', true, m);
  b.add(-9.6, -3.9, -35.0, -3.05, Y.base, -28.15, 'concreteDark', true, m);
  b.add(3.05, -3.9, -35.0, 9.6, Y.base, -28.15, 'concreteDark', true, m);
  b.add(-0.55, Y.base, -38.05, 0.55, Y.base + 0.95, -37.15, 'metal', true, m);
  b.add(-1.3, Y.base + 2.15, -39.55, 1.3, Y.base + 2.85, -39.4, 'signIntel', false, m);

  // Close the void in front of the basement. Stairs and sewers stay open.
  b.add(-15.7, -4.2, -28.35, -8.55, -0.5, -27.9, 'concreteDark', true, m);
  b.add(-4.85, -4.2, -28.35, -3.05, -0.5, -27.9, 'concreteDark', true, m);
  b.add(3.05, -4.2, -28.35, 4.85, -0.5, -27.9, 'concreteDark', true, m);
  b.add(8.55, -4.2, -28.35, 15.7, -0.5, -27.9, 'concreteDark', true, m);
  b.add(-8.55, -1.0, -28.35, -5.05, -0.5, -27.9, 'concreteDark', true, m);
  b.add(5.05, -1.0, -28.35, 8.55, -0.5, -27.9, 'concreteDark', true, m);

  // Earth under the lower hall, carved around the sewer tunnels.
  b.add(-15.7, -4.2, -27.9, -8.55, -0.5, Z_FRONT_IN, 'concreteDark', true, m);
  b.add(-4.85, -4.2, -27.9, 4.85, -0.5, Z_FRONT_IN, 'concreteDark', true, m);
  b.add(8.55, -4.2, -27.9, 15.7, -0.5, Z_FRONT_IN, 'concreteDark', true, m);

  // Sewer tunnels.
  for (const side of [-1, 1] as const) {
    const a = side < 0 ? -8.3 : 5.1;
    const c = side < 0 ? -5.1 : 8.3;
    b.add(a, -3.9, -28.2, c, Y.base, Z_FRONT_OUT, 'concreteDark', true, m);
    b.add(a, -1.05, -28.0, c, -0.58, Z_FRONT_IN, 'concreteDark', true, m);
    b.add(a - 0.28, -3.9, -28.2, a, -0.58, Z_FRONT_IN, 'concreteDark', true, m);
    b.add(c, -3.9, -28.2, c + 0.28, -0.58, Z_FRONT_IN, 'concreteDark', true, m);
    b.add(a, -2.55, Z_FRONT_OUT + 0.02, c, -1.85, Z_FRONT_OUT + 0.12, 'signSewer', false, m);
  }

  // Courtyard cover.
  b.add(-5.4, 0, -33.4, -4.1, 1.15, -32.1, 'wood', true, m);
  b.add(4.2, 0, -29.6, 5.6, 1.15, -28.3, 'sand', true, m);
  b.add(-1.1, 4, -20.4, 1.1, 5.15, -19.55, 'sand', true, m);

  // Capture pad trim and banner.
  b.add(-3.6, 8.01, -20.4, 3.6, 8.06, -16.9, 'hazard', false, m);
  b.add(-4.2, 8.15, -27.9, 4.2, 10.4, -27.75, 'bannerRed', false, m);
  b.add(-2.2, 8.08, -19.3, 2.2, 8.7, -18.7, 'emissiveRed', false, m);

  // Partial roof over the back of the battlements, front stays open for snipers.
  b.add(-16.25, 11.15, -28.4, 16.25, 11.55, -22.2, 'metal', true, m);

  // Face the side door into the courtyard. Yaw 0 looks +Z, into the spawn-room wall.
  b.spawns.push(
    { team: 0, x: -12.35, y: 0, z: -36.15, yaw: Math.PI / 2 },
    { team: 0, x: -11.2, y: 0, z: -35.2, yaw: Math.PI / 2 },
    { team: 0, x: 12.35, y: 0, z: -36.15, yaw: -Math.PI / 2 },
    { team: 0, x: 11.2, y: 0, z: -35.2, yaw: -Math.PI / 2 },
  );
  b.flags.push({ team: 0, x: 0, y: Y.base, z: -36.45 });
  b.zones.push(
    { kind: 'resupply', team: 0, minX: -15.4, minY: -0.2, minZ: -38.5, maxX: -9.4, maxY: 3.2, maxZ: -36.9 },
    { kind: 'resupply', team: 0, minX: 9.4, minY: -0.2, minZ: -38.5, maxX: 15.4, maxY: 3.2, maxZ: -36.9 },
    { kind: 'capture', team: 0, minX: -4.1, minY: 7.4, minZ: -20.7, maxX: 4.1, maxY: 11.2, maxZ: -16.65 },
  );
  b.lights.push(
    { x: 0, y: 6.4, z: -19.5, color: 0xffc48a, intensity: 28, distance: 18 },
    { x: 0, y: -1.2, z: -37.2, color: 0xff6a55, intensity: 22, distance: 14 },
    { x: -12.2, y: 2.6, z: -36.4, color: 0xffe0b0, intensity: 16, distance: 10 },
    { x: 12.2, y: 2.6, z: -36.4, color: 0xffe0b0, intensity: 16, distance: 10 },
    { x: 0, y: 2.4, z: -31.5, color: 0xdde7ff, intensity: 14, distance: 16 },
  );
}

function buildCenter(b: Builder): void {
  // Canal floor, banks, and water.
  b.add(-10.15, -3.9, -15.7, 10.15, Y.canal, 15.7, 'concreteDark');
  b.add(-18.2, -3.9, -15.7, -10.15, 0, 15.7, 'concrete');
  b.add(10.15, -3.9, -15.7, 18.2, 0, 15.7, 'concrete');
  b.waterVol(-10.15, Y.canal, -15.7, 10.15, Y.water, 15.7);
  b.waterVol(-8.3, Y.canal, -18.7, -5.1, Y.water, -15.55, true);
  b.waterVol(5.1, Y.canal, -18.7, 8.3, Y.water, -15.55, true);

  // Bridge deck, beams, and open roof so battlements can see the crossing.
  b.add(-4.15, 3.5, -16.25, 4.15, 4, 16.25, 'wood');
  b.add(-4.55, 6.45, -6.4, 4.55, 6.85, -5.9, 'woodDark');
  b.add(-4.55, 6.45, -3.3, 4.55, 6.85, -2.8, 'woodDark');
  b.add(-4.55, 6.45, -0.25, 4.55, 6.85, 0.25, 'woodDark');
  b.add(-4.55, 6.45, 2.8, 4.55, 6.85, 3.3, 'woodDark');
  b.add(-4.55, 6.45, 5.9, 4.55, 6.85, 6.4, 'woodDark');
  b.add(-4.7, 4, -6.4, -4.35, 6.85, -5.9, 'woodDark');
  b.add(4.35, 4, -6.4, 4.7, 6.85, -5.9, 'woodDark');
  b.add(-4.7, 4, 5.9, -4.35, 6.85, 6.4, 'woodDark');
  b.add(4.35, 4, 5.9, 4.7, 6.85, 6.4, 'woodDark');

  // Bridge rails with gaps to drop into the canal.
  for (const z of [-14.2, -10.4, -6.6, -2.8, 1.0, 4.8, 8.6, 12.4]) {
    b.add(-4.35, 4, z, -4.12, 5.15, z + 2.4, 'metal');
    b.add(4.12, 4, z, 4.35, 5.15, z + 2.4, 'metal');
  }

  // Pillars.
  for (const x of [-4.55, 3.85]) {
    for (const z of [-14.6, 13.4]) {
      b.add(x, Y.canal, z, x + 0.7, 4, z + 0.7, 'concrete');
    }
  }

  // Bank stairs up to the bridge, both ends and both sides.
  b.stairsX(-13.3, -9.1, -10.2, 0, 1, 10, 0.4, 0.62, 'concrete', true);
  b.stairsX(-13.3, -9.1, 10.2, 0, -1, 10, 0.4, 0.62, 'concrete', true);

  // Bounds.
  b.add(-21.5, -6, -46, -20.6, 22, 46, 'concreteDark');
  b.add(20.6, -6, -46, 21.5, 22, 46, 'concreteDark');
  b.add(-21.5, -6, -46.2, 21.5, 22, -45.3, 'concreteDark');
  b.add(-21.5, -6, 45.3, 21.5, 22, 46.2, 'concreteDark');
}

function mirrorId(id: string): string {
  if (id.startsWith('red_')) return `blu_${id.slice(4)}`;
  if (id.endsWith('_red')) return `${id.slice(0, -4)}_blu`;
  return id;
}

function buildWaypoints(b: Builder): void {
  const red: Array<[string, number, number, number, string[]]> = [
    ['red_spawn_l', -12.35, 0, -36.15, ['red_yard_l']],
    ['red_spawn_r', 12.35, 0, -36.15, ['red_yard_r']],
    ['red_yard_l', -6.2, 0, -31.2, ['red_spawn_l', 'red_lip_l', 'red_down_bot_l']],
    ['red_yard_r', 6.2, 0, -31.2, ['red_spawn_r', 'red_lip_r', 'red_down_bot_r']],
    ['red_lip_l', -4.7, 0, -27.15, ['red_yard', 'red_yard_l', 'red_stair_top']],
    ['red_lip_r', 4.7, 0, -27.15, ['red_yard', 'red_yard_r', 'red_stair_top']],
    ['red_yard', 0, 0, -26.7, ['red_lip_l', 'red_lip_r', 'red_stair_top', 'red_hall']],
    ['red_hall', 0, 0, -25.4, ['red_yard', 'red_down_bot_l', 'red_down_bot_r']],
    ['red_stair_top', 0, 0, -27.45, ['red_yard', 'red_stair_mid', 'red_lip_l', 'red_lip_r']],
    ['red_stair_mid', 0, -1.25, -31.5, ['red_stair_top', 'red_stair_bot']],
    ['red_stair_bot', 0, Y.base, -35.55, ['red_stair_mid', 'red_flag']],
    ['red_flag', 0, Y.base, -36.45, ['red_stair_bot', 'red_base_l', 'red_base_r']],
    ['red_base_l', -6.3, Y.base, -36.3, ['red_flag', 'red_sewer_in_l']],
    ['red_base_r', 6.3, Y.base, -36.3, ['red_flag', 'red_sewer_in_r']],
    ['red_sewer_in_l', -6.7, Y.base, -26.5, ['red_base_l', 'red_sewer_l']],
    ['red_sewer_in_r', 6.7, Y.base, -26.5, ['red_base_r', 'red_sewer_r']],
    ['red_sewer_l', -6.7, Y.base, -21.5, ['red_sewer_in_l', 'red_sewer_mouth_l']],
    ['red_sewer_r', 6.7, Y.base, -21.5, ['red_sewer_in_r', 'red_sewer_mouth_r']],
    ['red_sewer_mouth_l', -6.7, -2.55, -14.2, ['red_sewer_l', 'red_water_l']],
    ['red_sewer_mouth_r', 6.7, -2.55, -14.2, ['red_sewer_r', 'red_water_r']],
    ['red_water_l', -6.7, -2.05, -8.5, ['red_sewer_mouth_l', 'mid_water', 'red_bank_bot_l']],
    ['red_water_r', 6.7, -2.05, -8.5, ['red_sewer_mouth_r', 'mid_water', 'red_bank_bot_r']],
    ['red_bank_bot_l', -12.4, 0, -11.2, ['red_water_l', 'red_bank_top_l']],
    ['red_bank_bot_r', 12.4, 0, -11.2, ['red_water_r', 'red_bank_top_r']],
    ['red_bank_top_l', -3.4, 4, -12.0, ['red_bank_bot_l', 'red_bridge']],
    ['red_bank_top_r', 3.4, 4, -12.0, ['red_bank_bot_r', 'red_bridge']],
    ['red_down_bot_l', -13.8, 0, -31.15, ['red_yard_l', 'red_down_top_l']],
    ['red_down_bot_r', 13.8, 0, -31.15, ['red_yard_r', 'red_down_top_r']],
    ['red_down_top_l', -13.8, 4, -22.6, ['red_down_bot_l', 'red_lane_l']],
    ['red_down_top_r', 13.8, 4, -22.6, ['red_down_bot_r', 'red_lane_r']],
    ['red_lane_l', -13.8, 4, -19.0, ['red_down_top_l', 'red_front_l', 'red_bat_bot_l']],
    ['red_lane_r', 13.8, 4, -19.0, ['red_down_top_r', 'red_front_r', 'red_bat_bot_r']],
    ['red_front_l', -13.4, 4, -16.7, ['red_lane_l', 'red_lobby_l', 'red_door']],
    ['red_front_r', 13.4, 4, -16.7, ['red_lane_r', 'red_lobby_r', 'red_door']],
    ['red_lobby_l', -6.4, 4, -17.4, ['red_front_l', 'red_lobby']],
    ['red_lobby_r', 6.4, 4, -17.4, ['red_front_r', 'red_lobby']],
    ['red_lobby', 0, 4, -18.35, ['red_lobby_l', 'red_lobby_r', 'red_door']],
    ['red_door', 0, 4, -16.0, ['red_lobby', 'red_bridge']],
    ['red_bridge', 0, 4, -8.2, ['red_door', 'mid_bridge', 'red_bank_top_l', 'red_bank_top_r']],
    ['red_bat_bot_l', -10.0, 4, -17.15, ['red_lane_l', 'red_bat_top_l']],
    ['red_bat_bot_r', 10.0, 4, -17.15, ['red_lane_r', 'red_bat_top_r']],
    ['red_bat_top_l', -10.0, 8, -25.4, ['red_bat_bot_l', 'red_batt_l']],
    ['red_bat_top_r', 10.0, 8, -25.4, ['red_bat_bot_r', 'red_batt_r']],
    ['red_batt_l', -7.2, 8, -21.5, ['red_bat_top_l', 'red_batt']],
    ['red_batt_r', 7.2, 8, -21.5, ['red_bat_top_r', 'red_batt']],
    ['red_batt', 0, 8, -19.4, ['red_batt_l', 'red_batt_r', 'red_cap', 'red_snipe']],
    ['red_cap', 0, 8, -18.5, ['red_batt']],
    ['red_snipe', 0, 8, -17.15, ['red_batt', 'red_cap']],
  ];

  for (const [id, x, y, z, links] of red) b.wp(id, x, y, z, links);

  b.wp('mid_bridge', 0, 4, 0, ['red_bridge', 'blu_bridge']);
  b.wp('mid_water', 0, -2.05, 0, ['red_water_l', 'red_water_r', 'blu_water_l', 'blu_water_r']);

  for (const [id, x, y, z, links] of red) {
    b.wp(mirrorId(id), x, y, -z, links.map(mirrorId));
  }

  const byId = new Map(b.waypoints.map((w) => [w.id, w]));
  for (const w of b.waypoints) {
    for (const to of w.links) {
      const other = byId.get(to);
      if (other && !other.links.includes(w.id)) other.links.push(w.id);
    }
  }
}

function mirrorGameplay(b: Builder): void {
  const spawns = b.spawns.filter((s) => s.team === 0).map((s) => ({ ...s, team: 1 as Team, z: -s.z, yaw: s.yaw }));
  b.spawns.push(...spawns);
  const flags = b.flags.filter((f) => f.team === 0).map((f) => ({ ...f, team: 1 as Team, z: -f.z }));
  b.flags.push(...flags);
  const zones = b.zones
    .filter((z) => z.team === 0)
    .map((z) => ({ ...z, team: 1 as Team, minZ: -z.maxZ, maxZ: -z.minZ }));
  b.zones.push(...zones);
  const lights = b.lights
    .filter((l) => l.z < -1)
    .map((l) => ({ ...l, z: -l.z, color: l.color === 0xff6a55 ? 0x6aa0ff : l.color }));
  b.lights.push(...lights);
  b.lights.push(
    { x: 0, y: 5.2, z: 0, color: 0xfff1d0, intensity: 18, distance: 22 },
    { x: -12, y: 2.2, z: 0, color: 0xb9d4ff, intensity: 10, distance: 16 },
    { x: 12, y: 2.2, z: 0, color: 0xb9d4ff, intensity: 10, distance: 16 },
  );
}

let cached: MapData | null = null;

export function getMap(): MapData {
  if (cached) return cached;
  const b = new Builder();
  buildRedFort(b);
  buildCenter(b);
  mirrorGameplay(b);
  buildWaypoints(b);
  cached = {
    blocks: b.blocks,
    solids: b.blocks.filter((block) => block.solid),
    water: b.water,
    zones: b.zones,
    spawns: b.spawns,
    flags: b.flags,
    waypoints: b.waypoints,
    lights: b.lights,
  };
  return cached;
}

export function overlapsPlayer(x: number, y: number, z: number, height: number, radius: number, box: AABB): boolean {
  if (x + radius <= box.minX || x - radius >= box.maxX) return false;
  if (z + radius <= box.minZ || z - radius >= box.maxZ) return false;
  if (y + height <= box.minY || y >= box.maxY - 0.03) return false;
  return true;
}

export function isClear(x: number, y: number, z: number, height = 1.72, radius = 0.36): boolean {
  const map = getMap();
  for (const box of map.solids) {
    if (overlapsPlayer(x, y, z, height, radius, box)) return false;
  }
  return true;
}

export function inZone(zone: AABB, x: number, y: number, z: number): boolean {
  return x >= zone.minX && x <= zone.maxX && y >= zone.minY && y <= zone.maxY && z >= zone.minZ && z <= zone.maxZ;
}
