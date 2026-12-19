import { CLASS_ORDER, CLASSES } from './classes.js';
import { GameSim, type SimPlayer } from './sim.js';
import type { ClassId, Team, TeamChoice } from './types.js';

const BOT_NAMES: Record<ClassId, string[]> = {
  scout: ['Rascal', 'Dash', 'Nim'],
  soldier: ['Sarge', 'Brick', 'Hale'],
  heavy: ['Boris', 'Anvil', 'Pike'],
  sniper: ['Hawk', 'Fenn', 'Reed'],
  medic: ['Doc', 'Sable', 'Quinn'],
  engineer: ['Wrench', 'Sparks', 'Tinker'],
};

export interface MatchOptions {
  botsPerTeam: number;
  code?: string;
}

export class Match {
  readonly sim = new GameSim();
  botsPerTeam: number;
  preferredBots: number;
  hostId = 0;
  readonly code: string;

  constructor(opts: MatchOptions) {
    this.botsPerTeam = clampBots(opts.botsPerTeam);
    this.preferredBots = this.botsPerTeam > 0 ? this.botsPerTeam : 4;
    this.code = opts.code ?? '';
    this.sim.code = this.code;
    this.fillBots();
  }

  view() {
    const snap = this.sim.snapshot();
    snap.hostId = this.hostId;
    snap.botsPerTeam = this.botsPerTeam;
    return snap;
  }

  humanCount(): number {
    return this.sim.players.filter((p) => !p.bot).length;
  }

  addHuman(name: string, choice: TeamChoice): SimPlayer {
    const team = this.pickTeam(choice);
    const humans = this.sim.players.filter((p) => p.team === team && !p.bot).length;
    if (humans >= 6) throw new Error(`${team === 0 ? 'RED' : 'BLU'} is full`);
    this.makeRoom(team);
    const player = this.sim.addPlayer(name, team, false, null);
    if (!this.hostId) this.hostId = player.id;
    this.fillBots();
    return player;
  }

  removeHuman(id: number): void {
    this.sim.removePlayer(id);
    if (this.hostId === id) {
      const next = this.sim.players.find((p) => !p.bot);
      this.hostId = next ? next.id : 0;
    }
    this.fillBots();
  }

  setBots(count: number, byId: number): void {
    if (!this.hostId || byId !== this.hostId) throw new Error('Only the host can change bots');
    const next = clampBots(count);
    if (next > 0) this.preferredBots = next;
    this.botsPerTeam = next;
    this.fillBots();
    this.sim.events.push({
      type: 'announce',
      text: next <= 0 ? 'Host turned bots off' : `Host set bots to ${next} per team`,
    });
  }

  enableBots(byId: number): void {
    this.setBots(this.preferredBots, byId);
  }

  tick(dt: number): void {
    this.sim.tickSim(dt);
  }

  private pickTeam(choice: TeamChoice): Team {
    if (choice === 'red') return 0;
    if (choice === 'blu') return 1;
    const red = this.sim.players.filter((p) => p.team === 0 && !p.bot).length;
    const blu = this.sim.players.filter((p) => p.team === 1 && !p.bot).length;
    if (red === blu) return Math.random() < 0.5 ? 0 : 1;
    return red < blu ? 0 : 1;
  }

  private teamSize(team: Team): number {
    return this.sim.players.filter((p) => p.team === team).length;
  }

  private makeRoom(team: Team): void {
    const bots = this.sim.players.filter((p) => p.team === team && p.bot);
    if (this.teamSize(team) >= Math.max(this.botsPerTeam, 4) && bots.length > 0) {
      this.sim.removePlayer(bots[bots.length - 1].id);
    } else if (this.teamSize(team) >= 6 && bots.length > 0) {
      this.sim.removePlayer(bots[0].id);
    }
  }

  private fillBots(): void {
    if (this.botsPerTeam <= 0) {
      for (const bot of this.sim.players.filter((p) => p.bot)) this.sim.removePlayer(bot.id);
      return;
    }
    for (const team of [0, 1] as Team[]) {
      let guard = 0;
      while (this.teamSize(team) > this.botsPerTeam && guard++ < 8) {
        const humans = this.sim.players.filter((p) => p.team === team && !p.bot).length;
        const bots = this.sim.players.filter((p) => p.team === team && p.bot);
        if (humans + bots.length <= this.botsPerTeam || bots.length === 0) break;
        this.sim.removePlayer(bots[bots.length - 1].id);
      }
      guard = 0;
      while (this.teamSize(team) < this.botsPerTeam && guard++ < 8) {
        const cls = this.pickClass(team);
        const names = BOT_NAMES[cls];
        const name = names[this.sim.players.length % names.length];
        this.sim.addPlayer(name, team, true, cls);
      }
    }
  }

  private pickClass(team: Team): ClassId {
    const have = new Set(this.sim.players.filter((p) => p.team === team && p.cls).map((p) => p.cls));
    for (const cls of CLASS_ORDER) {
      if (!have.has(cls)) return cls;
    }
    return CLASS_ORDER[this.sim.players.length % CLASS_ORDER.length];
  }
}

function clampBots(count: number): number {
  return Math.max(0, Math.min(4, count | 0));
}

export function cleanName(raw: string): string {
  const trimmed = raw.replace(/[^\w \-'.]/g, '').trim().slice(0, 16);
  return trimmed || 'Merc';
}

export function makeRoomCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 4; i++) code += alphabet[Math.floor(Math.random() * alphabet.length)];
  return code;
}

export function classLabel(cls: ClassId): string {
  return CLASSES[cls].name;
}
