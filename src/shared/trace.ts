import type { AABB } from './types.js';

export interface RayHit {
  t: number;
  x: number;
  y: number;
  z: number;
  nx: number;
  ny: number;
  nz: number;
}

export function raycastBoxes(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  maxT: number,
  boxes: AABB[],
): RayHit | null {
  let best: RayHit | null = null;
  for (const box of boxes) {
    const hit = rayBox(ox, oy, oz, dx, dy, dz, maxT, box);
    if (hit && (!best || hit.t < best.t)) best = hit;
  }
  return best;
}

function rayBox(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  maxT: number,
  box: AABB,
): RayHit | null {
  let tmin = 0;
  let tmax = maxT;
  let nx = 0;
  let ny = 0;
  let nz = 0;

  const axes: Array<[number, number, number, number, 'x' | 'y' | 'z']> = [
    [ox, dx, box.minX, box.maxX, 'x'],
    [oy, dy, box.minY, box.maxY, 'y'],
    [oz, dz, box.minZ, box.maxZ, 'z'],
  ];

  for (const [o, d, min, max, axis] of axes) {
    if (Math.abs(d) < 1e-8) {
      if (o < min || o > max) return null;
      continue;
    }
    let t1 = (min - o) / d;
    let t2 = (max - o) / d;
    let sign = -1;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
      sign = 1;
    }
    if (t1 > tmin) {
      tmin = t1;
      nx = axis === 'x' ? sign : 0;
      ny = axis === 'y' ? sign : 0;
      nz = axis === 'z' ? sign : 0;
    }
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return null;
  }

  if (tmin < 0 || tmin > maxT) return null;
  return {
    t: tmin,
    x: ox + dx * tmin,
    y: oy + dy * tmin,
    z: oz + dz * tmin,
    nx,
    ny,
    nz,
  };
}

export interface SphereHit {
  t: number;
  y: number;
  head: boolean;
}

export function raycastBody(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  maxT: number,
  feetX: number,
  feetY: number,
  feetZ: number,
  height: number,
): SphereHit | null {
  const spheres: Array<{ y: number; r: number; head: boolean }> = [
    { y: feetY + 0.42, r: 0.34, head: false },
    { y: feetY + height * 0.42, r: 0.4, head: false },
    { y: feetY + height * 0.68, r: 0.38, head: false },
    { y: feetY + height - 0.26, r: 0.27, head: true },
  ];
  let best: SphereHit | null = null;
  for (const s of spheres) {
    const t = raySphere(ox, oy, oz, dx, dy, dz, maxT, feetX, s.y, feetZ, s.r);
    if (t !== null && (!best || t < best.t)) best = { t, y: oy + dy * t, head: s.head };
  }
  return best;
}

function raySphere(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  maxT: number,
  cx: number,
  cy: number,
  cz: number,
  r: number,
): number | null {
  const fx = ox - cx;
  const fy = oy - cy;
  const fz = oz - cz;
  const b = 2 * (fx * dx + fy * dy + fz * dz);
  const c = fx * fx + fy * fy + fz * fz - r * r;
  const disc = b * b - 4 * c;
  if (disc < 0) return null;
  const s = Math.sqrt(disc);
  const t0 = (-b - s) / 2;
  const t1 = (-b + s) / 2;
  const t = t0 >= 0.02 ? t0 : t1 >= 0.02 ? t1 : -1;
  if (t < 0 || t > maxT) return null;
  return t;
}

export function segmentHitsBody(
  x: number,
  y: number,
  z: number,
  feetX: number,
  feetY: number,
  feetZ: number,
  height: number,
  radius: number,
): boolean {
  const ay = feetY + 0.32;
  const by = feetY + height - 0.22;
  const cy = Math.max(ay, Math.min(by, y));
  const dx = x - feetX;
  const dy = y - cy;
  const dz = z - feetZ;
  return Math.hypot(dx, dy, dz) <= radius + 0.38;
}

export function hasLineOfSight(
  x0: number,
  y0: number,
  z0: number,
  x1: number,
  y1: number,
  z1: number,
  solids: AABB[],
): boolean {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const dz = z1 - z0;
  const dist = Math.hypot(dx, dy, dz);
  if (dist < 0.05) return true;
  const hit = raycastBoxes(x0, y0, z0, dx / dist, dy / dist, dz / dist, dist - 0.08, solids);
  return hit === null;
}

export function spreadDir(
  dx: number,
  dy: number,
  dz: number,
  spread: number,
  rng: () => number,
): { x: number; y: number; z: number } {
  if (spread <= 0) return { x: dx, y: dy, z: dz };
  let rx = dx + (rng() * 2 - 1) * spread;
  let ry = dy + (rng() * 2 - 1) * spread;
  let rz = dz + (rng() * 2 - 1) * spread;
  const len = Math.hypot(rx, ry, rz) || 1;
  rx /= len;
  ry /= len;
  rz /= len;
  return { x: rx, y: ry, z: rz };
}
