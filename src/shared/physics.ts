import type { AABB } from './types.js';

export const RADIUS = 0.36;
export const STAND_H = 1.72;
export const CROUCH_H = 1.14;
export const STEP = 0.5;
export const GRAVITY = 22;
export const JUMP_SPEED = 7.15;
export const EYE_STAND = 1.55;
export const EYE_CROUCH = 0.92;

export interface MoveBody {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  onGround: boolean;
  inWater: boolean;
  crouch: boolean;
  height: number;
}

export interface MoveInput {
  yaw: number;
  pitch: number;
  moveX: number;
  moveZ: number;
  jump: boolean;
  crouch: boolean;
  sprint: boolean;
}

export interface MoveOpts {
  dt: number;
  speed: number;
  solids: AABB[];
  waters: AABB[];
}

export function yawForward(yaw: number): { x: number; z: number } {
  return { x: Math.sin(yaw), z: Math.cos(yaw) };
}

export function lookDir(yaw: number, pitch: number): { x: number; y: number; z: number } {
  const cp = Math.cos(pitch);
  return { x: Math.sin(yaw) * cp, y: Math.sin(pitch), z: Math.cos(yaw) * cp };
}

export function bodyOverlaps(body: MoveBody, box: AABB, ignoreFloors: boolean): boolean {
  if (body.x + RADIUS <= box.minX || body.x - RADIUS >= box.maxX) return false;
  if (body.z + RADIUS <= box.minZ || body.z - RADIUS >= box.maxZ) return false;
  if (body.y + body.height <= box.minY || body.y >= box.maxY - 0.03) return false;
  if (ignoreFloors && body.y >= box.maxY - 0.08) return false;
  return true;
}

function hitsAny(body: MoveBody, solids: AABB[], ignoreFloors: boolean): boolean {
  for (const box of solids) {
    if (bodyOverlaps(body, box, ignoreFloors)) return true;
  }
  return false;
}

function overlapping(body: MoveBody, solids: AABB[]): AABB[] {
  const out: AABB[] = [];
  for (const box of solids) {
    if (bodyOverlaps(body, box, false)) out.push(box);
  }
  return out;
}

export function pointInWater(x: number, y: number, z: number, waters: AABB[]): boolean {
  for (const w of waters) {
    if (x >= w.minX && x <= w.maxX && y >= w.minY && y <= w.maxY && z >= w.minZ && z <= w.maxZ) return true;
  }
  return false;
}

function canStand(body: MoveBody, height: number, solids: AABB[]): boolean {
  const prev = body.height;
  body.height = height;
  const ok = !hitsAny(body, solids, false);
  body.height = prev;
  return ok;
}

function settleDown(body: MoveBody, maxDrop: number, solids: AABB[]): void {
  const start = body.y;
  body.y = start - maxDrop;
  const hits = overlapping(body, solids);
  if (hits.length === 0) {
    body.y = start;
    return;
  }
  let floor = -1e9;
  for (const box of hits) {
    if (box.maxY <= start + 0.02) floor = Math.max(floor, box.maxY);
  }
  body.y = floor > -1e8 ? floor : start;
  body.onGround = true;
  body.vy = 0;
}

function tryHorizontal(body: MoveBody, dx: number, dz: number, solids: AABB[]): void {
  if (dx === 0 && dz === 0) return;
  const ox = body.x;
  const oz = body.z;
  const oy = body.y;
  body.x += dx;
  body.z += dz;
  if (!hitsAny(body, solids, true)) return;
  body.x = ox;
  body.z = oz;

  if (body.onGround) {
    for (let s = 0.1; s <= STEP + 1e-6; s += 0.1) {
      body.y = oy + s;
      body.x = ox + dx;
      body.z = oz + dz;
      if (!hitsAny(body, solids, false)) {
        settleDown(body, STEP, solids);
        return;
      }
      body.x = ox;
      body.z = oz;
    }
    body.y = oy;
  }

  body.x = ox + dx;
  if (hitsAny(body, solids, true)) {
    body.x = ox;
    body.vx = 0;
  }
  body.z = oz + dz;
  if (hitsAny(body, solids, true)) {
    body.z = oz;
    body.vz = 0;
  }
}

function resolveVertical(body: MoveBody, oy: number, solids: AABB[]): void {
  if (!hitsAny(body, solids, false)) {
    if (body.vy <= 0) {
      const probe = body.y;
      body.y = probe - 0.12;
      const hits = overlapping(body, solids);
      let floor = -1e9;
      for (const box of hits) {
        if (box.maxY <= probe + 0.06) floor = Math.max(floor, box.maxY);
      }
      if (floor > -1e8) {
        body.y = floor;
        body.onGround = true;
        body.vy = 0;
      } else {
        body.y = probe;
        body.onGround = false;
      }
    } else {
      body.onGround = false;
    }
    return;
  }
  const hits = overlapping(body, solids);
  if (body.vy <= 0) {
    let floor = -1e9;
    for (const box of hits) {
      if (box.maxY <= oy + 0.3) floor = Math.max(floor, box.maxY);
    }
    if (floor > -1e8) {
      body.y = floor;
      body.vy = 0;
      body.onGround = true;
      return;
    }
  } else {
    let ceil = 1e9;
    const head = oy + body.height;
    for (const box of hits) {
      if (box.minY >= head - 0.35) ceil = Math.min(ceil, box.minY);
    }
    if (ceil < 1e8) {
      body.y = ceil - body.height;
      body.vy = 0;
      return;
    }
  }
  body.y = oy;
  body.vy = 0;
}

export function moveSpeed(base: number, sprintMul: number, input: MoveInput, spin: number, scoped: boolean): number {
  let speed = base;
  if (input.sprint && input.moveZ > 0.2 && !input.crouch) speed *= sprintMul;
  if (input.crouch) speed *= 0.48;
  if (spin > 0.25) speed *= 0.52;
  if (scoped) speed *= 0.42;
  return speed;
}

export function stepCharacter(body: MoveBody, input: MoveInput, opt: MoveOpts): void {
  const dt = opt.dt;
  const wantCrouch = input.crouch;
  if (wantCrouch) {
    body.crouch = true;
    body.height = CROUCH_H;
  } else if (body.crouch) {
    if (canStand(body, STAND_H, opt.solids)) {
      body.crouch = false;
      body.height = STAND_H;
    } else {
      body.height = CROUCH_H;
    }
  } else {
    body.height = STAND_H;
  }

  const chestY = body.y + body.height * 0.5;
  body.inWater = pointInWater(body.x, chestY, body.z, opt.waters);

  const fwd = yawForward(input.yaw);
  const rightX = Math.cos(input.yaw);
  const rightZ = -Math.sin(input.yaw);
  let wishX = fwd.x * input.moveZ + rightX * input.moveX;
  let wishZ = fwd.z * input.moveZ + rightZ * input.moveX;
  const wishLen = Math.hypot(wishX, wishZ);
  if (wishLen > 1) {
    wishX /= wishLen;
    wishZ /= wishLen;
  }

  let speed = opt.speed;
  if (body.inWater) speed *= 0.62;

  if (body.onGround && !body.inWater) {
    const hSpeed = Math.hypot(body.vx, body.vz);
    if (hSpeed > 0) {
      const drop = hSpeed * 9 * dt;
      const next = Math.max(0, hSpeed - drop);
      const scale = next / hSpeed;
      body.vx *= scale;
      body.vz *= scale;
    }
  } else if (body.inWater) {
    body.vx *= Math.max(0, 1 - 3.2 * dt);
    body.vz *= Math.max(0, 1 - 3.2 * dt);
    body.vy *= Math.max(0, 1 - 2.4 * dt);
  } else {
    body.vx *= Math.max(0, 1 - 0.35 * dt);
    body.vz *= Math.max(0, 1 - 0.35 * dt);
  }

  if (wishLen > 0.01) {
    const accel = body.onGround && !body.inWater ? 70 : body.inWater ? 28 : 18;
    const current = body.vx * wishX + body.vz * wishZ;
    const add = speed - current;
    if (add > 0) {
      let acc = accel * dt;
      if (acc > add) acc = add;
      body.vx += wishX * acc;
      body.vz += wishZ * acc;
    }
  }

  if (body.inWater) {
    let swim = 0;
    if (input.jump) swim += 4.1;
    if (input.crouch) swim -= 3.4;
    if (input.moveZ > 0.2 && input.pitch > 0.35) swim += 2.6;
    if (input.moveZ > 0.2 && input.pitch < -0.35) swim -= 2.6;
    body.vy += (swim - body.vy) * Math.min(1, 8 * dt);
    body.onGround = false;
  } else {
    if (input.jump && body.onGround) {
      body.vy = JUMP_SPEED;
      body.onGround = false;
    }
    if (!body.onGround) body.vy -= GRAVITY * dt;
    if (body.vy < -42) body.vy = -42;
  }

  tryHorizontal(body, body.vx * dt, body.vz * dt, opt.solids);

  const oy = body.y;
  body.y += body.vy * dt;
  resolveVertical(body, oy, opt.solids);

  if (body.y < -14) {
    body.y = -14;
    body.vy = 0;
  }
}

/** Test helper: drop a body onto the map and return its resting height. */
export function dropToGround(x: number, z: number, startY: number, solids: AABB[], waters: AABB[]): number {
  const body: MoveBody = {
    x,
    y: startY,
    z,
    vx: 0,
    vy: 0,
    vz: 0,
    onGround: false,
    inWater: false,
    crouch: false,
    height: STAND_H,
  };
  const input: MoveInput = { yaw: 0, pitch: 0, moveX: 0, moveZ: 0, jump: false, crouch: false, sprint: false };
  for (let i = 0; i < 90; i++) stepCharacter(body, input, { dt: 1 / 30, speed: 0, solids, waters });
  return body.y;
}
