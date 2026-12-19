import { describe, expect, it } from 'vitest';
import { Match } from '../src/shared/match.js';
import { findPath, buildNav } from '../src/shared/nav.js';
import { getMap } from '../src/shared/map.js';

describe('bots and match flow', () => {
  it('paths from a red spawn to the blu flag', () => {
    const nav = buildNav(getMap().waypoints);
    const path = findPath(nav, 'red_spawn_l', 'blu_flag');
    expect(path[0]).toBe('red_spawn_l');
    expect(path[path.length - 1]).toBe('blu_flag');
  });

  it('moves bots, keeps them on the map, and lets a defender chase a dropped flag', () => {
    const match = new Match({ botsPerTeam: 4, code: 'BOTS' });
    const start = match.sim.players.map((p) => ({ id: p.id, x: p.x, z: p.z }));
    for (let i = 0; i < 30 * 6; i++) match.tick(1 / 30);
    for (const p of match.sim.players) {
      expect(Number.isFinite(p.x + p.y + p.z)).toBe(true);
      expect(p.y).toBeGreaterThan(-8);
      expect(Math.abs(p.x)).toBeLessThan(20);
      expect(Math.abs(p.z)).toBeLessThan(44);
    }
    const moved = match.sim.players.filter((p) => {
      const s = start.find((q) => q.id === p.id);
      return s && Math.hypot(p.x - s.x, p.z - s.z) > 2;
    });
    expect(moved.length).toBeGreaterThan(3);

    const redFlag = match.sim.flags[0];
    redFlag.status = 'dropped';
    redFlag.x = 0;
    redFlag.y = 0;
    redFlag.z = -31;
    redFlag.returnIn = 20;
    const before = new Map(
      match.sim.players.filter((p) => p.team === 0).map((p) => [p.id, Math.hypot(p.x - redFlag.x, p.z - redFlag.z)]),
    );
    for (let i = 0; i < 30 * 8; i++) match.tick(1 / 30);
    const returned = match.sim.flags[0].status === 'home';
    const closer = match.sim.players.some((p) => {
      if (p.team !== 0 || !p.alive) return false;
      const start = before.get(p.id);
      return start !== undefined && Math.hypot(p.x - redFlag.x, p.z - redFlag.z) < start - 1;
    });
    expect(returned || closer).toBe(true);
  });

  it('lets the host turn bots off and back on, and drops a carried flag', () => {
    const match = new Match({ botsPerTeam: 2, code: 'HOST' });
    const host = match.addHuman('Host', 'red');
    const guest = match.addHuman('Guest', 'blu');
    expect(match.hostId).toBe(host.id);
    expect(match.view().botsPerTeam).toBe(2);

    const carrier = match.sim.players.find((p) => p.bot);
    expect(carrier).toBeTruthy();
    const flag = match.sim.flags[carrier!.team === 0 ? 1 : 0];
    flag.status = 'carried';
    flag.carrier = carrier!.id;
    carrier!.carrying = flag.team;

    expect(() => match.setBots(0, guest.id)).toThrow(/host/i);
    expect(match.sim.players.some((p) => p.bot)).toBe(true);

    match.setBots(0, host.id);
    expect(match.botsPerTeam).toBe(0);
    expect(match.sim.players.every((p) => !p.bot)).toBe(true);
    expect(match.sim.players.map((p) => p.id).sort()).toEqual([host.id, guest.id].sort());
    expect(flag.status).toBe('dropped');
    expect(flag.carrier).toBe(-1);

    match.setBots(2, host.id);
    expect(match.botsPerTeam).toBe(2);
    expect(match.sim.players.filter((p) => p.bot).length).toBeGreaterThan(0);

    match.removeHuman(host.id);
    expect(match.hostId).toBe(guest.id);
    match.setBots(0, guest.id);
    expect(match.sim.players.every((p) => !p.bot)).toBe(true);
  });

  it('starts a room with no bots when the host chooses zero', () => {
    const match = new Match({ botsPerTeam: 0, code: 'NONE' });
    expect(match.sim.players).toHaveLength(0);
    const host = match.addHuman('Host', 'auto');
    expect(match.hostId).toBe(host.id);
    expect(match.sim.players.every((p) => !p.bot)).toBe(true);
    match.setBots(3, host.id);
    expect(match.sim.players.filter((p) => p.bot).length).toBeGreaterThan(0);
  });

  it('lets attacking bots take the enemy flag and score', () => {
    let tookFlag = false;
    let scored = false;
    for (let attempt = 0; attempt < 3 && !scored; attempt++) {
      const match = new Match({ botsPerTeam: 4, code: `CAPS${attempt}` });
      for (let i = 0; i < 30 * 110; i++) {
        match.tick(1 / 30);
        if (match.sim.flags.some((flag) => flag.status !== 'home')) tookFlag = true;
        if (match.sim.redCaps + match.sim.bluCaps > 0) {
          scored = true;
          break;
        }
      }
    }
    expect(tookFlag).toBe(true);
    expect(scored).toBe(true);
  });
});
