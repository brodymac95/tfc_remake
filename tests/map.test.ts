import { describe, expect, it } from 'vitest';
import { getMap, isClear } from '../src/shared/map.js';
import { findPath, buildNav } from '../src/shared/nav.js';
import { dropToGround, stepCharacter, type MoveBody, type MoveInput } from '../src/shared/physics.js';
import { hasLineOfSight } from '../src/shared/trace.js';

const map = getMap();
const nav = buildNav(map.waypoints);

function blank(x: number, y: number, z: number): MoveBody {
  return { x, y, z, vx: 0, vy: 0, vz: 0, onGround: true, inWater: false, crouch: false, height: 1.72 };
}

function walk(body: MoveBody, tx: number, ty: number, tz: number, seconds: number): boolean {
  const input: MoveInput = { yaw: 0, pitch: 0, moveX: 0, moveZ: 1, jump: false, crouch: false, sprint: false };
  const steps = Math.ceil(seconds * 30);
  for (let i = 0; i < steps; i++) {
    const dx = tx - body.x;
    const dz = tz - body.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 0.9 && Math.abs(ty - body.y) < 1.15) return true;
    input.yaw = Math.atan2(dx, dz);
    input.crouch = body.inWater || ty < -1.2;
    input.jump = body.inWater ? body.y < ty - 0.15 : ty > body.y + 0.45 && dist < 2.4;
    if (body.inWater && body.y > ty + 0.25) input.crouch = true;
    stepCharacter(body, input, { dt: 1 / 30, speed: 8.2, solids: map.solids, waters: map.water });
  }
  return Math.hypot(tx - body.x, tz - body.z) < 1.3 && Math.abs(ty - body.y) < 1.4;
}

function follow(path: string[]): void {
  const start = nav.nodes.get(path[0]);
  if (!start) throw new Error('missing start');
  const body = blank(start.x, start.y, start.z);
  for (let i = 1; i < path.length; i++) {
    const node = nav.nodes.get(path[i]);
    if (!node) throw new Error(`missing ${path[i]}`);
    const ok = walk(body, node.x, node.y, node.z, 7);
    if (!ok) {
      throw new Error(`stuck before ${node.id} at ${body.x.toFixed(2)},${body.y.toFixed(2)},${body.z.toFixed(2)} from ${path[i - 1]}`);
    }
  }
}

describe('2fort map', () => {
  it('keeps spawns, flags, and waypoints clear of solids', () => {
    for (const spawn of map.spawns) {
      expect(isClear(spawn.x, spawn.y, spawn.z), `spawn ${spawn.team} ${spawn.x},${spawn.z}`).toBe(true);
    }
    for (const flag of map.flags) {
      expect(isClear(flag.x, flag.y, flag.z), `flag ${flag.team}`).toBe(true);
    }
    const blocked = map.waypoints.filter((w) => !isClear(w.x, w.y, w.z, w.y < -1 ? 1.5 : 1.72));
    expect(blocked.map((w) => `${w.id}@${w.x},${w.y},${w.z}`)).toEqual([]);
  });

  it('connects both bases across the bridge, battlements, and sewers', () => {
    expect(findPath(nav, 'red_spawn_l', 'blu_flag').length).toBeGreaterThan(4);
    expect(findPath(nav, 'red_spawn_l', 'red_cap').length).toBeGreaterThan(3);
    expect(findPath(nav, 'red_flag', 'blu_flag').length).toBeGreaterThan(4);
    expect(findPath(nav, 'blu_spawn_r', 'red_cap').length).toBeGreaterThan(4);
    expect(findPath(nav, 'red_sewer_mouth_l', 'red_flag').length).toBeGreaterThan(2);
  });

  it('lets a player walk the bridge, the battlements, and the intel stairs', () => {
    follow(findPath(nav, 'red_spawn_l', 'red_cap'));
    follow(findPath(nav, 'red_lobby', 'blu_lobby'));
    follow(findPath(nav, 'red_yard', 'red_flag'));
    follow(findPath(nav, 'red_flag', 'blu_flag'));
  });

  it('lets a spawned player walk out of the spawn room', () => {
    for (const spawn of map.spawns) {
      const body = blank(spawn.x, spawn.y, spawn.z);
      const input: MoveInput = { yaw: spawn.yaw, pitch: 0, moveX: 0, moveZ: 1, jump: false, crouch: false, sprint: true };
      for (let i = 0; i < 45; i++) stepCharacter(body, input, { dt: 1 / 30, speed: 9, solids: map.solids, waters: map.water });
      const leftRoom = spawn.x < 0 ? body.x > -8.4 : body.x < 8.4;
      expect(leftRoom, `spawn ${spawn.team} ${spawn.x},${spawn.z} ended at ${body.x.toFixed(2)},${body.z.toFixed(2)}`).toBe(true);
    }
  });

  it('drops onto courtyard, lobby, and basement floors', () => {
    expect(dropToGround(6, -32, 3, map.solids, map.water)).toBeCloseTo(0, 1);
    expect(dropToGround(0, -19, 5.1, map.solids, map.water)).toBeCloseTo(4, 1);
    expect(dropToGround(0, -36.4, -2.2, map.solids, map.water)).toBeCloseTo(-3.4, 1);
    expect(dropToGround(0, 2, 5.4, map.solids, map.water)).toBeCloseTo(4, 1);
  });

  it('gives battlement snipers a sightline across the bridge', () => {
    expect(hasLineOfSight(0, 9.5, -17.2, 0, 9.5, 17.2, map.solids)).toBe(true);
    expect(hasLineOfSight(0, 9.5, -17.2, 0, 4.6, 0, map.solids)).toBe(true);
  });
});
