export type Team = 0 | 1;
export type TeamChoice = 'red' | 'blu' | 'auto';
export type ClassId = 'scout' | 'soldier' | 'heavy' | 'sniper' | 'medic' | 'engineer';
export type WeaponId =
  | 'doublebarrel'
  | 'nailgun'
  | 'crowbar'
  | 'rocket'
  | 'shotgun'
  | 'minigun'
  | 'rifle'
  | 'smg'
  | 'supernails'
  | 'medkit';

export interface AABB {
  minX: number;
  minY: number;
  minZ: number;
  maxX: number;
  maxY: number;
  maxZ: number;
}

export interface InputState {
  seq: number;
  yaw: number;
  pitch: number;
  moveX: number;
  moveZ: number;
  jump: boolean;
  crouch: boolean;
  sprint: boolean;
  fire: boolean;
  alt: boolean;
  reload: boolean;
  use: boolean;
  weapon: number;
}

export function emptyInput(): InputState {
  return {
    seq: 0,
    yaw: 0,
    pitch: 0,
    moveX: 0,
    moveZ: 0,
    jump: false,
    crouch: false,
    sprint: false,
    fire: false,
    alt: false,
    reload: false,
    use: false,
    weapon: 0,
  };
}

export type FlagStatus = 'home' | 'carried' | 'dropped';

export interface NetPlayer {
  id: number;
  name: string;
  team: Team;
  cls: ClassId | null;
  bot: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  pitch: number;
  hp: number;
  armor: number;
  metal: number;
  weapon: number;
  mag: number;
  reserve: number;
  crouch: boolean;
  onGround: boolean;
  inWater: boolean;
  height: number;
  alive: boolean;
  invuln: boolean;
  carrying: number;
  kills: number;
  deaths: number;
  caps: number;
  spin: number;
  scoped: boolean;
  charge: number;
  lastSeq: number;
  spawnIn: number;
  queued: ClassId | null;
  maxHp: number;
  maxArmor: number;
}

export interface NetFlag {
  team: Team;
  status: FlagStatus;
  carrier: number;
  x: number;
  y: number;
  z: number;
  returnIn: number;
}

export interface NetProjectile {
  id: number;
  kind: 'rocket' | 'nail';
  team: Team;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
}

export interface NetSentry {
  id: number;
  owner: number;
  team: Team;
  x: number;
  y: number;
  z: number;
  yaw: number;
  hp: number;
  building: number;
}

export type GameEvent =
  | { type: 'kill'; killer: number; victim: number; weapon: string; killerName: string; victimName: string; killerTeam: Team; victimTeam: Team }
  | { type: 'damage'; victim: number; attacker: number; amount: number; headshot: boolean; x: number; y: number; z: number; ax: number; ay: number; az: number }
  | { type: 'tracer'; x0: number; y0: number; z0: number; x1: number; y1: number; z1: number; kind: string }
  | { type: 'explode'; x: number; y: number; z: number; radius: number }
  | { type: 'flag'; kind: 'taken' | 'dropped' | 'returned' | 'captured'; team: Team; by: string }
  | { type: 'resupply'; player: number }
  | { type: 'build'; player: number }
  | { type: 'heal'; target: number; amount: number }
  | { type: 'round'; winner: Team; red: number; blu: number }
  | { type: 'announce'; text: string };

export interface Snapshot {
  tick: number;
  time: number;
  code: string;
  hostId: number;
  botsPerTeam: number;
  redCaps: number;
  bluCaps: number;
  redRounds: number;
  bluRounds: number;
  winCaps: number;
  phase: 'play' | 'end';
  winner: number;
  endIn: number;
  players: NetPlayer[];
  flags: NetFlag[];
  projectiles: NetProjectile[];
  sentries: NetSentry[];
  events: GameEvent[];
}

export const TEAM_NAME: Record<Team, string> = { 0: 'RED', 1: 'BLU' };
export const TEAM_COLOR: Record<Team, string> = { 0: '#d6453a', 1: '#3d78e0' };

export function otherTeam(team: Team): Team {
  return team === 0 ? 1 : 0;
}
