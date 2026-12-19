import { describe, expect, it } from 'vitest';
import { CLASSES } from '../src/shared/classes.js';
import { GameSim } from '../src/shared/sim.js';
import { emptyInput } from '../src/shared/types.js';
import { Match } from '../src/shared/match.js';

function armed(sim: GameSim, id: number, x: number, y: number, z: number, yaw: number): void {
  const p = sim.player(id)!;
  p.x = x;
  p.y = y;
  p.z = z;
  p.yaw = yaw;
  p.pitch = 0;
  p.invuln = 0;
  p.input = { ...emptyInput(), yaw, pitch: 0 };
}

describe('combat', () => {
  it('scout is faster than heavy and classes carry the listed weapons', () => {
    expect(CLASSES.scout.speed).toBeGreaterThan(CLASSES.heavy.speed);
    expect(CLASSES.scout.weapons).toEqual(['doublebarrel', 'nailgun', 'crowbar']);
    expect(CLASSES.soldier.weapons[0]).toBe('rocket');
    expect(CLASSES.heavy.weapons[0]).toBe('minigun');
    expect(CLASSES.sniper.weapons[0]).toBe('rifle');
    expect(CLASSES.medic.weapons).toContain('medkit');
    expect(CLASSES.engineer.metal).toBeGreaterThan(100);
  });

  it('shotgun pellets damage an enemy in front and ignore teammates', () => {
    const sim = new GameSim();
    const red = sim.addPlayer('Red', 0, false, 'soldier');
    const mate = sim.addPlayer('Mate', 0, false, 'scout');
    const blu = sim.addPlayer('Blu', 1, false, 'heavy');
    armed(sim, red.id, 0, 4, -2, 0);
    armed(sim, blu.id, 0, 4, 4, Math.PI);
    armed(sim, mate.id, 1.5, 4, 4, Math.PI);
    red.weapon = 1;
    red.input.weapon = 1;
    const before = blu.hp + blu.armor;
    red.input.fire = true;
    sim.tickSim(1 / 30);
    expect(blu.hp + blu.armor).toBeLessThan(before);
    expect(mate.hp).toBe(CLASSES.scout.hp);
  });

  it('rocket splash knocks the soldier upward and hurts a nearby enemy', () => {
    const sim = new GameSim();
    const soldier = sim.addPlayer('Sol', 0, false, 'soldier');
    const blu = sim.addPlayer('Blu', 1, false, 'scout');
    armed(sim, soldier.id, 0, 4, 0, 0);
    armed(sim, blu.id, 1.2, 4, 0.4, 0);
    soldier.onGround = true;
    sim.applySplash(soldier.x, soldier.y, soldier.z, soldier, 4.4, 82, 'Rocket Launcher');
    expect(soldier.vy).toBeGreaterThan(4);
    expect(blu.hp).toBeLessThan(CLASSES.scout.hp);
  });

  it('sniper headshots deal more than body shots', () => {
    const body = new GameSim();
    const head = new GameSim();
    for (const sim of [body, head]) {
      const sniper = sim.addPlayer('S', 0, false, 'sniper');
      const blu = sim.addPlayer('B', 1, false, 'scout');
      armed(sim, sniper.id, 0, 8, -17, 0);
      armed(sim, blu.id, 0, 8, -8, Math.PI);
      sniper.scoped = true;
      sniper.charge = 1.45;
      sniper.input.fire = true;
      sniper.pitch = sim === head ? 0.02 : -0.12;
      sniper.input.pitch = sniper.pitch;
      sim.tickSim(1 / 30);
    }
    const bodyHit = body.events.find((e) => e.type === 'damage');
    const headHit = head.events.find((e) => e.type === 'damage');
    expect(bodyHit && bodyHit.type === 'damage' ? bodyHit.headshot : true).toBe(false);
    expect(headHit && headHit.type === 'damage' ? headHit.headshot : false).toBe(true);
    expect(headHit && headHit.type === 'damage' ? headHit.amount : 0).toBeGreaterThan(
      bodyHit && bodyHit.type === 'damage' ? bodyHit.amount : 0,
    );
  });

  it('engineer builds one sentry that shoots enemies and ignores friends', () => {
    const sim = new GameSim();
    const eng = sim.addPlayer('Eng', 0, false, 'engineer');
    const mate = sim.addPlayer('Mate', 0, false, 'scout');
    const blu = sim.addPlayer('Blu', 1, false, 'scout');
    armed(sim, eng.id, 0, 4, -19, 0);
    armed(sim, mate.id, 2.5, 4, -19, 0);
    armed(sim, blu.id, 0, 4, -12, Math.PI);
    expect(sim.tryBuildSentry(eng)).toBe(true);
    expect(eng.metal).toBe(CLASSES.engineer.metal - 130);
    eng.x = 6;
    eng.z = -19;
    expect(sim.tryBuildSentry(eng)).toBe(false);
    for (let i = 0; i < 30 * 3; i++) sim.tickSim(1 / 30);
    expect(blu.hp + blu.armor).toBeLessThan(CLASSES.scout.hp + CLASSES.scout.armor);
    expect(mate.hp).toBe(CLASSES.scout.hp);
  });

  it('medic heals a hurt teammate and fills a 4v4 with bots', () => {
    const sim = new GameSim();
    const medic = sim.addPlayer('Med', 0, false, 'medic');
    const mate = sim.addPlayer('Mate', 0, false, 'heavy');
    armed(sim, medic.id, 0, 4, -19, 0);
    armed(sim, mate.id, 0, 4, -17.4, Math.PI);
    mate.hp = 40;
    medic.weapon = 1;
    medic.input.weapon = 1;
    medic.input.fire = true;
    sim.tickSim(1 / 30);
    expect(mate.hp).toBeGreaterThan(40);

    const match = new Match({ botsPerTeam: 4, code: 'TEST' });
    expect(match.sim.players).toHaveLength(8);
    const human = match.addHuman('You', 'red');
    expect(human.team).toBe(0);
    expect(match.sim.players.filter((p) => p.team === 0)).toHaveLength(4);
    expect(match.sim.players.filter((p) => p.bot)).toHaveLength(7);
  });
});
