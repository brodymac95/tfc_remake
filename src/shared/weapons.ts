import type { WeaponId } from './types.js';

export interface WeaponDef {
  id: WeaponId;
  name: string;
  short: string;
  kind: 'pellet' | 'hitscan' | 'projectile' | 'melee' | 'heal';
  auto: boolean;
  mag: number;
  reserve: number;
  interval: number;
  reload: number;
  damage: number;
  pellets: number;
  spread: number;
  range: number;
  projSpeed: number;
  splash: number;
  splashDamage: number;
  headshot: boolean;
  charge: boolean;
  spinup: boolean;
}

function w(partial: Partial<WeaponDef> & Pick<WeaponDef, 'id' | 'name' | 'short' | 'kind' | 'damage'>): WeaponDef {
  return {
    auto: false,
    mag: 0,
    reserve: 0,
    interval: 0.5,
    reload: 1.4,
    pellets: 1,
    spread: 0,
    range: 80,
    projSpeed: 0,
    splash: 0,
    splashDamage: 0,
    headshot: false,
    charge: false,
    spinup: false,
    ...partial,
  };
}

export const WEAPONS: Record<WeaponId, WeaponDef> = {
  doublebarrel: w({
    id: 'doublebarrel',
    name: 'Double-Barrel',
    short: 'DB',
    kind: 'pellet',
    damage: 7,
    pellets: 12,
    spread: 0.09,
    range: 26,
    mag: 2,
    reserve: 32,
    interval: 0.42,
    reload: 1.55,
  }),
  shotgun: w({
    id: 'shotgun',
    name: 'Shotgun',
    short: 'SG',
    kind: 'pellet',
    damage: 6,
    pellets: 10,
    spread: 0.065,
    range: 32,
    mag: 6,
    reserve: 32,
    interval: 0.68,
    reload: 1.85,
  }),
  nailgun: w({
    id: 'nailgun',
    name: 'Nailgun',
    short: 'NG',
    kind: 'projectile',
    auto: true,
    damage: 9,
    spread: 0.02,
    range: 70,
    mag: 30,
    reserve: 120,
    interval: 0.1,
    reload: 1.55,
    projSpeed: 72,
  }),
  supernails: w({
    id: 'supernails',
    name: 'Super Nailgun',
    short: 'SN',
    kind: 'projectile',
    auto: true,
    damage: 8,
    spread: 0.025,
    range: 70,
    mag: 40,
    reserve: 160,
    interval: 0.07,
    reload: 1.7,
    projSpeed: 78,
  }),
  crowbar: w({
    id: 'crowbar',
    name: 'Crowbar',
    short: 'CB',
    kind: 'melee',
    damage: 48,
    range: 2.5,
    interval: 0.52,
    mag: 1,
    reserve: 0,
    reload: 0,
  }),
  rocket: w({
    id: 'rocket',
    name: 'Rocket Launcher',
    short: 'RL',
    kind: 'projectile',
    damage: 96,
    mag: 4,
    reserve: 20,
    interval: 0.82,
    reload: 2.3,
    projSpeed: 28,
    splash: 4.4,
    splashDamage: 82,
    range: 120,
  }),
  minigun: w({
    id: 'minigun',
    name: 'Minigun',
    short: 'MG',
    kind: 'hitscan',
    auto: true,
    damage: 8,
    spread: 0.055,
    range: 55,
    mag: 200,
    reserve: 200,
    interval: 0.055,
    reload: 2.4,
    spinup: true,
  }),
  rifle: w({
    id: 'rifle',
    name: 'Sniper Rifle',
    short: 'SR',
    kind: 'hitscan',
    damage: 42,
    spread: 0.012,
    range: 160,
    mag: 1,
    reserve: 25,
    interval: 1.35,
    reload: 1.35,
    headshot: true,
    charge: true,
  }),
  smg: w({
    id: 'smg',
    name: 'SMG',
    short: 'SMG',
    kind: 'hitscan',
    auto: true,
    damage: 8,
    spread: 0.028,
    range: 48,
    mag: 25,
    reserve: 100,
    interval: 0.078,
    reload: 1.45,
  }),
  medkit: w({
    id: 'medkit',
    name: 'Medkit',
    short: 'MED',
    kind: 'heal',
    auto: true,
    damage: 16,
    range: 3.2,
    interval: 0.12,
    mag: 1,
    reserve: 0,
    reload: 0,
  }),
};

export function weaponById(id: WeaponId): WeaponDef {
  return WEAPONS[id];
}
