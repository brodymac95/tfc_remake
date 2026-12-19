import { describe, expect, it } from 'vitest';
import { CROUCH_H, JUMP_SPEED, STAND_H, stepCharacter, type MoveBody, type MoveInput } from '../src/shared/physics.js';
import type { AABB } from '../src/shared/types.js';

const floor: AABB = { minX: -10, minY: -1, minZ: -10, maxX: 10, maxY: 0, maxZ: 10 };
const wall: AABB = { minX: 2, minY: 0, minZ: -4, maxX: 2.6, maxY: 4, maxZ: 4 };
const step: AABB = { minX: -1, minY: 0, minZ: 1.2, maxX: 1, maxY: 0.4, maxZ: 2.2 };

function body(x = 0, y = 0, z = 0): MoveBody {
  return { x, y, z, vx: 0, vy: 0, vz: 0, onGround: true, inWater: false, crouch: false, height: STAND_H };
}

const idle: MoveInput = { yaw: 0, pitch: 0, moveX: 0, moveZ: 0, jump: false, crouch: false, sprint: false };

describe('character physics', () => {
  it('falls onto a floor and stops', () => {
    const b = body(0, 3, 0);
    b.onGround = false;
    for (let i = 0; i < 40; i++) stepCharacter(b, idle, { dt: 1 / 30, speed: 8, solids: [floor], waters: [] });
    expect(b.y).toBeCloseTo(0, 2);
    expect(b.onGround).toBe(true);
    expect(b.vy).toBe(0);
  });

  it('jumps and comes back down', () => {
    const b = body();
    const jump = { ...idle, jump: true };
    stepCharacter(b, jump, { dt: 1 / 30, speed: 8, solids: [floor], waters: [] });
    expect(b.vy).toBeGreaterThan(JUMP_SPEED - 1);
    let peak = b.y;
    for (let i = 0; i < 40; i++) {
      stepCharacter(b, idle, { dt: 1 / 30, speed: 8, solids: [floor], waters: [] });
      peak = Math.max(peak, b.y);
    }
    expect(peak).toBeGreaterThan(0.8);
    expect(b.y).toBeCloseTo(0, 1);
  });

  it('is blocked by a wall and can step onto a low stair', () => {
    const b = body(0, 0, 0);
    const forward = { ...idle, yaw: Math.PI / 2, moveZ: 1 };
    for (let i = 0; i < 30; i++) stepCharacter(b, forward, { dt: 1 / 30, speed: 8, solids: [floor, wall], waters: [] });
    expect(b.x).toBeLessThan(2);

    const climber = body(0, 0, 0);
    let peak = 0;
    for (let i = 0; i < 20; i++) {
      stepCharacter(climber, { ...idle, moveZ: 1 }, { dt: 1 / 30, speed: 8, solids: [floor, step], waters: [] });
      peak = Math.max(peak, climber.y);
    }
    expect(peak).toBeGreaterThan(0.3);
    expect(climber.z).toBeGreaterThan(1.2);
  });

  it('crouches under a low ceiling and swims in water', () => {
    const ceiling: AABB = { minX: -2, minY: 1.3, minZ: -2, maxX: 2, maxY: 2.2, maxZ: 2 };
    const b = body();
    stepCharacter(b, { ...idle, crouch: true }, { dt: 1 / 30, speed: 8, solids: [floor, ceiling], waters: [] });
    expect(b.height).toBe(CROUCH_H);
    stepCharacter(b, idle, { dt: 1 / 30, speed: 8, solids: [floor, ceiling], waters: [] });
    expect(b.crouch).toBe(true);

    const water: AABB = { minX: -4, minY: -3, minZ: -4, maxX: 4, maxY: 1.2, maxZ: 4 };
    const swimmer = body(0, -1.2, 0);
    swimmer.onGround = false;
    for (let i = 0; i < 10; i++) {
      stepCharacter(swimmer, { ...idle, jump: true }, { dt: 1 / 30, speed: 8, solids: [], waters: [water] });
    }
    expect(swimmer.inWater).toBe(true);
    expect(swimmer.y).toBeGreaterThan(-1.2);
  });
});
