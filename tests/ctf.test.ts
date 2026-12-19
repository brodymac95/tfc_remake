import { describe, expect, it } from 'vitest';
import { GameSim } from '../src/shared/sim.js';
import { emptyInput } from '../src/shared/types.js';

function place(sim: GameSim, id: number, x: number, y: number, z: number): void {
  const p = sim.player(id);
  if (!p) throw new Error('missing player');
  p.x = x;
  p.y = y;
  p.z = z;
  p.vx = 0;
  p.vy = 0;
  p.vz = 0;
}

describe('capture the flag', () => {
  it('picks up the enemy flag, refuses a capture while our flag is away, and scores on the pad', () => {
    const sim = new GameSim();
    const red = sim.addPlayer('Red', 0, false, 'scout');
    const blu = sim.addPlayer('Blu', 1, false, 'scout');
    const bluFlag = sim.map.flags.find((f) => f.team === 1)!;
    const redFlag = sim.map.flags.find((f) => f.team === 0)!;

    place(sim, red.id, bluFlag.x, bluFlag.y, bluFlag.z);
    sim.tickSim(1 / 30);
    expect(red.carrying).toBe(1);
    expect(sim.flags[1].status).toBe('carried');

    place(sim, blu.id, redFlag.x, redFlag.y, redFlag.z);
    sim.tickSim(1 / 30);
    expect(blu.carrying).toBe(0);

    const pad = sim.map.zones.find((z) => z.kind === 'capture' && z.team === 0)!;
    place(sim, red.id, (pad.minX + pad.maxX) / 2, 8, (pad.minZ + pad.maxZ) / 2);
    sim.tickSim(1 / 30);
    expect(sim.redCaps).toBe(0);

    place(sim, blu.id, redFlag.x + 4, redFlag.y, redFlag.z);
    blu.invuln = 0;
    sim.hurt(blu, 999, red, 'test');
    expect(sim.flags[0].status).toBe('dropped');

    place(sim, red.id, sim.flags[0].x, sim.flags[0].y, sim.flags[0].z);
    sim.tickSim(1 / 30);
    expect(sim.flags[0].status).toBe('home');

    place(sim, red.id, (pad.minX + pad.maxX) / 2, 8, (pad.minZ + pad.maxZ) / 2);
    sim.tickSim(1 / 30);
    expect(sim.redCaps).toBe(1);
    expect(sim.flags[1].status).toBe('home');
    expect(red.carrying).toBe(-1);
  });

  it('returns a dropped flag when a teammate touches it, or when the timer expires', () => {
    const sim = new GameSim();
    const red = sim.addPlayer('Red', 0, false, 'soldier');
    const blu = sim.addPlayer('Blu', 1, false, 'soldier');
    const redFlag = sim.map.flags.find((f) => f.team === 0)!;
    place(sim, blu.id, redFlag.x, redFlag.y, redFlag.z);
    sim.tickSim(1 / 30);
    expect(blu.carrying).toBe(0);
    blu.invuln = 0;
    sim.hurt(blu, 999, red, 'test');
    expect(sim.flags[0].status).toBe('dropped');

    place(sim, red.id, sim.flags[0].x, sim.flags[0].y, sim.flags[0].z);
    sim.tickSim(1 / 30);
    expect(sim.flags[0].status).toBe('home');

    sim.spawn(blu);
    place(sim, blu.id, redFlag.x, redFlag.y, redFlag.z);
    blu.invuln = 0;
    sim.tickSim(1 / 30);
    expect(blu.carrying).toBe(0);
    blu.invuln = 0;
    sim.hurt(blu, 999, red, 'test');
    expect(sim.flags[0].status).toBe('dropped');
    for (let i = 0; i < 30 * 21; i++) sim.tickSim(1 / 30);
    expect(sim.flags[0].status).toBe('home');
  });

  it('ends the round at 3 captures and starts a new one', () => {
    const sim = new GameSim();
    const red = sim.addPlayer('Red', 0, false, 'scout');
    sim.addPlayer('Blu', 1, false, 'scout');
    const pad = sim.map.zones.find((z) => z.kind === 'capture' && z.team === 0)!;
    for (let n = 0; n < 3; n++) {
      red.carrying = 1;
      sim.flags[1].status = 'carried';
      sim.flags[1].carrier = red.id;
      sim.flags[0].status = 'home';
      place(sim, red.id, (pad.minX + pad.maxX) / 2, 8, (pad.minZ + pad.maxZ) / 2);
      sim.tickSim(1 / 30);
    }
    expect(sim.redCaps).toBe(3);
    expect(sim.phase).toBe('end');
    expect(sim.winner).toBe(0);
    for (let i = 0; i < 30 * 9; i++) sim.tickSim(1 / 30);
    expect(sim.phase).toBe('play');
    expect(sim.redCaps).toBe(0);
    expect(sim.redRounds).toBe(1);
  });

  it('does not let a player take their own flag home', () => {
    const sim = new GameSim();
    const red = sim.addPlayer('Red', 0, false, 'scout');
    const flag = sim.map.flags.find((f) => f.team === 0)!;
    place(sim, red.id, flag.x, flag.y, flag.z);
    sim.tickSim(1 / 30);
    expect(red.carrying).toBe(-1);
    expect(sim.flags[0].status).toBe('home');
    void emptyInput;
  });
});
