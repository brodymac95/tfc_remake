import type { ClassId, WeaponId } from './types.js';

export interface ClassDef {
  id: ClassId;
  name: string;
  hp: number;
  armor: number;
  speed: number;
  sprint: number;
  metal: number;
  regen: number;
  weapons: WeaponId[];
  role: 'offense' | 'defense' | 'support';
  blurb: string;
}

export const CLASSES: Record<ClassId, ClassDef> = {
  scout: {
    id: 'scout',
    name: 'Scout',
    hp: 75,
    armor: 50,
    speed: 9.15,
    sprint: 1.24,
    metal: 0,
    regen: 0,
    weapons: ['doublebarrel', 'nailgun', 'crowbar'],
    role: 'offense',
    blurb: 'Fastest merc on the field. Double-barrel, nails, and a crowbar for anyone who gets close.',
  },
  soldier: {
    id: 'soldier',
    name: 'Soldier',
    hp: 100,
    armor: 200,
    speed: 6.85,
    sprint: 1.08,
    metal: 0,
    regen: 0,
    weapons: ['rocket', 'shotgun'],
    role: 'offense',
    blurb: 'Rocket launcher and shotgun. Splash damage, and a rocket at your feet will launch you.',
  },
  heavy: {
    id: 'heavy',
    name: 'Heavy',
    hp: 100,
    armor: 300,
    speed: 5.45,
    sprint: 1,
    metal: 0,
    regen: 0,
    weapons: ['minigun', 'shotgun'],
    role: 'defense',
    blurb: 'Highest armor on the team. The minigun spins up, then fills a doorway with lead.',
  },
  sniper: {
    id: 'sniper',
    name: 'Sniper',
    hp: 90,
    armor: 40,
    speed: 7.45,
    sprint: 1.16,
    metal: 0,
    regen: 0,
    weapons: ['rifle', 'smg'],
    role: 'defense',
    blurb: 'Right-click to scope. Hold the shot to charge, and a headshot hits for double.',
  },
  medic: {
    id: 'medic',
    name: 'Medic',
    hp: 90,
    armor: 80,
    speed: 8.25,
    sprint: 1.18,
    metal: 0,
    regen: 4,
    weapons: ['supernails', 'medkit'],
    role: 'support',
    blurb: 'Regenerates health. Super nailgun, and a medkit that heals teammates on contact.',
  },
  engineer: {
    id: 'engineer',
    name: 'Engineer',
    hp: 80,
    armor: 50,
    speed: 7.35,
    sprint: 1.12,
    metal: 200,
    regen: 0,
    weapons: ['shotgun', 'nailgun'],
    role: 'defense',
    blurb: 'Shotgun and nailgun. Press F or 3 to plant one auto-targeting sentry.',
  },
};

export const CLASS_ORDER: ClassId[] = ['scout', 'soldier', 'heavy', 'sniper', 'medic', 'engineer'];

export const SENTRY = {
  cost: 130,
  hp: 160,
  range: 24,
  damage: 7,
  interval: 0.12,
  buildTime: 2.1,
  cooldown: 4.5,
  turnRate: 2.8,
};
