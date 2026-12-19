import { CLASSES } from './classes.js';
import { findPath, nearestWaypoint } from './nav.js';
import { hasLineOfSight } from './trace.js';
import type { ClassId } from './types.js';
import { otherTeam } from './types.js';
import type { GameSim, SimPlayer } from './sim.js';

const DEFENSE: ClassId[] = ['heavy', 'sniper', 'engineer'];

export function thinkBot(sim: GameSim, bot: SimPlayer, dt: number): void {
  const mem = bot.botMem;
  if (!mem || !bot.cls) return;

  mem.thinkIn -= dt;
  mem.holdIn -= dt;
  mem.strafeIn -= dt;
  if (mem.strafeIn <= 0) {
    mem.strafe = Math.random() < 0.5 ? -1 : 1;
    mem.strafeIn = 0.45 + Math.random() * 0.7;
  }

  const moved = Math.hypot(bot.x - mem.lastX, bot.z - mem.lastZ);
  if (moved < 0.04) mem.stuck += dt;
  else mem.stuck = 0;
  mem.lastX = bot.x;
  mem.lastZ = bot.z;

  const arrived = mem.path.length > 0 && mem.pathIndex >= mem.path.length;
  const carryMismatch = (bot.carrying >= 0) !== (mem.goal === 'capture');
  const nextId = mem.path[mem.pathIndex] ?? '';
  const descending = bot.y < -0.4 && (nextId.includes('stair') || nextId.includes('flag') || nextId.includes('base'));
  const nextWet = nextId.includes('sewer') || nextId.includes('water') || nextId.includes('bank');
  const soaked = bot.inWater && mem.goal !== 'flank' && mem.goal !== 'recover' && !nextWet;
  if (carryMismatch || soaked || (!descending && (mem.path.length === 0 || arrived || mem.stuck > 1.8 || mem.holdIn <= 0))) {
    chooseGoal(sim, bot);
    mem.thinkIn = 0.45 + Math.random() * 0.25;
    mem.holdIn = 3.2 + Math.random() * 1.4;
    if (mem.stuck > 1.8) mem.stuck = 0;
  }

  const target = pickTarget(sim, bot);
  const goal = goalPoint(sim, bot);
  follow(sim, bot, goal, dt);

  if (target) {
    mem.seenFor += dt;
    if (mem.seenFor >= mem.reaction) fight(sim, bot, target);
  } else {
    mem.seenFor = 0;
    bot.input.fire = false;
    bot.input.alt = false;
  }
  steerAlongPath(bot);

  if (bot.cls === 'engineer') maybeBuild(sim, bot, Boolean(target));
  if (bot.cls === 'medic') maybeHeal(sim, bot, target);

  if (mem.stuck > 0.7) bot.input.jump = true;
  if (bot.inWater) {
    const wantY = currentWaypointY(sim, bot);
    bot.input.jump = bot.y < wantY - 0.25;
    bot.input.crouch = bot.y > wantY + 0.2 || wantY < -1.1;
  }
}

function chooseGoal(sim: GameSim, bot: SimPlayer): void {
  const mem = bot.botMem;
  if (!mem || !bot.cls) return;
  const own = sim.flags[bot.team];
  const enemy = sim.flags[otherTeam(bot.team)];
  const prefix = bot.team === 0 ? 'red' : 'blu';
  const foe = bot.team === 0 ? 'blu' : 'red';

  let goalId = `${foe}_flag`;
  let label = 'attack';

  if (bot.carrying >= 0) {
    label = 'capture';
    goalId = `${prefix}_cap`;
  } else if (own.status === 'dropped' && (DEFENSE.includes(bot.cls) || isClosest(sim, bot, own.x, own.y, own.z, true) || Math.hypot(bot.x - own.x, bot.z - own.z) < 22)) {
    label = 'return';
    goalId = nearestWaypoint(sim.nav, own.x, own.y, own.z).id;
  } else if (own.status === 'carried') {
    const carrier = sim.player(own.carrier);
    if (carrier && (DEFENSE.includes(bot.cls) || isClosest(sim, bot, carrier.x, carrier.y, carrier.z, true))) {
      label = 'chase';
      goalId = nearestWaypoint(sim.nav, carrier.x, carrier.y, carrier.z).id;
    }
  } else if (enemy.status === 'dropped' && isClosest(sim, bot, enemy.x, enemy.y, enemy.z, false)) {
    label = 'recover';
    goalId = nearestWaypoint(sim.nav, enemy.x, enemy.y, enemy.z).id;
  } else if ((bot.hp < 48 && bot.y > -1 && !inEnemyBase(bot)) || (bot.cls === 'engineer' && bot.metal < 130 && bot.sentryId === null && bot.y > -1)) {
    label = 'supply';
    goalId = bot.id % 2 === 0 ? `${prefix}_spawn_l` : `${prefix}_spawn_r`;
  } else if (bot.cls === 'medic') {
    const hurt = lowestAlly(sim, bot);
    if (hurt) {
      label = 'heal';
      goalId = nearestWaypoint(sim.nav, hurt.x, hurt.y, hurt.z).id;
    }
  } else if (DEFENSE.includes(bot.cls) && own.status === 'home' && Math.random() < 0.42) {
    label = 'defend';
    const spots = [`${prefix}_batt`, `${prefix}_lobby`, `${prefix}_yard`];
    goalId = spots[Math.floor(Math.random() * spots.length)];
  } else if (bot.cls === 'scout' && Math.abs(bot.z) < 18 && Math.random() < 0.45) {
    label = 'flank';
    goalId = Math.random() < 0.5 ? `${foe}_sewer_mouth_l` : `${foe}_sewer_mouth_r`;
  }

  const start = nearestWaypoint(sim.nav, bot.x, bot.y, bot.z).id;
  const wet = (id: string) => id.includes('sewer') || id.includes('water') || id.includes('bank');
  let path: string[] = [];
  if (label !== 'flank' && (wet(start) || bot.inWater)) {
    const exit = nearestDry(sim, bot);
    const out = findPath(sim.nav, start, exit);
    const rest = findPath(sim.nav, exit, goalId, wet);
    if (out.length > 0 && rest.length > 0) path = [...out, ...rest.slice(1)];
  } else {
    path = findPath(sim.nav, start, goalId, label === 'flank' ? undefined : wet);
  }
  if (path.length === 0) path = findPath(sim.nav, start, goalId);
  mem.goal = label;
  mem.goalId = goalId;
  mem.path = path.length > 0 ? path : [goalId];
  mem.pathIndex = closestPathIndex(sim, bot, mem.path);
}

function inEnemyBase(bot: SimPlayer): boolean {
  return bot.team === 0 ? bot.z > 16 : bot.z < -16;
}

function nearestDry(sim: GameSim, bot: SimPlayer): string {
  let best = '';
  let bestDist = Infinity;
  for (const node of sim.nav.nodes.values()) {
    if (node.id.includes('sewer') || node.id.includes('water') || node.id.includes('bank')) continue;
    const dist = Math.hypot(node.x - bot.x, node.z - bot.z) + Math.abs(node.y - bot.y);
    if (dist < bestDist) {
      bestDist = dist;
      best = node.id;
    }
  }
  return best || nearestWaypoint(sim.nav, bot.x, bot.y, bot.z).id;
}

function closestPathIndex(sim: GameSim, bot: SimPlayer, path: string[]): number {
  let best = 0;
  let bestDist = Infinity;
  for (let i = 0; i < path.length; i++) {
    const node = sim.nav.nodes.get(path[i]);
    if (!node) continue;
    const dist = Math.hypot(node.x - bot.x, node.z - bot.z) + Math.abs(node.y - bot.y) * 1.4;
    if (dist < bestDist) {
      bestDist = dist;
      best = i;
    }
  }
  return best;
}

function goalPoint(sim: GameSim, bot: SimPlayer): { x: number; y: number; z: number } {
  const mem = bot.botMem;
  const own = sim.flags[bot.team];
  const enemy = sim.flags[otherTeam(bot.team)];
  if (mem?.goal === 'return') return { x: own.x, y: own.y, z: own.z };
  if (mem?.goal === 'recover') return { x: enemy.x, y: enemy.y, z: enemy.z };
  if (mem?.goal === 'chase') {
    const carrier = sim.player(own.carrier);
    if (carrier) return { x: carrier.x, y: carrier.y, z: carrier.z };
  }
  if (mem?.goal === 'heal') {
    const hurt = lowestAlly(sim, bot);
    if (hurt) return { x: hurt.x, y: hurt.y, z: hurt.z };
  }
  const last = mem?.path[mem.path.length - 1];
  const node = last ? sim.nav.nodes.get(last) : undefined;
  if (node) return { x: node.x, y: node.y, z: node.z };
  return { x: bot.x, y: bot.y, z: bot.z };
}

function follow(sim: GameSim, bot: SimPlayer, goal: { x: number; y: number; z: number }, dt: number): void {
  const mem = bot.botMem;
  if (!mem) return;
  let tx = goal.x;
  let ty = goal.y;
  let tz = goal.z;
  for (let i = mem.path.length - 1; i > mem.pathIndex; i--) {
    const later = sim.nav.nodes.get(mem.path[i]);
    if (!later) continue;
    if (Math.abs(later.y - bot.y) > 1.25) continue;
    const laterDist = Math.hypot(later.x - bot.x, later.z - bot.z);
    if (laterDist < 2.2) {
      mem.pathIndex = i;
      break;
    }
  }
  const wpId = mem.path[mem.pathIndex];
  const wp = wpId ? sim.nav.nodes.get(wpId) : undefined;
  if (wp) {
    const dist = Math.hypot(wp.x - bot.x, wp.z - bot.z);
    if (dist < 1.35 && Math.abs(wp.y - bot.y) < 1.45) mem.pathIndex += 1;
    else {
      tx = wp.x;
      ty = wp.y;
      tz = wp.z;
    }
  }
  if (wpId?.includes('bridge')) tx = Math.max(-1.4, Math.min(1.4, tx));
  const dx = tx - bot.x;
  const dz = tz - bot.z;
  const dist = Math.hypot(dx, dz);
  mem.moveYaw = dist > 0.05 ? Math.atan2(dx, dz) : bot.yaw;
  bot.yaw = mem.moveYaw;
  bot.pitch = Math.max(-0.6, Math.min(0.6, Math.atan2(ty + 1.2 - (bot.y + 1.5), Math.max(0.4, dist))));
  bot.input.yaw = bot.yaw;
  bot.input.pitch = bot.pitch;
  bot.input.moveZ = dist > 0.35 ? 1 : 0;
  bot.input.moveX = 0;
  bot.input.sprint = bot.carrying < 0 && dist > 4;
  bot.input.crouch = ty < -1.1 && bot.y < 0.4;
  bot.input.jump = (ty > bot.y + 0.55 && dist < 2.2) || mem.stuck > 0.7;
  bot.input.use = false;
  bot.input.reload = false;
  bot.input.seq += 1;
  void dt;
}

function steerAlongPath(bot: SimPlayer): void {
  const mem = bot.botMem;
  if (!mem) return;
  const speed = bot.input.moveZ;
  const rel = mem.moveYaw - bot.yaw;
  bot.input.moveZ = Math.cos(rel) * speed;
  bot.input.moveX = Math.sin(rel) * speed + bot.input.moveX;
  bot.input.yaw = bot.yaw;
}

function fight(sim: GameSim, bot: SimPlayer, target: SimPlayer): void {
  if (!bot.cls || !bot.botMem) return;
  const eyeY = bot.y + 1.5;
  const dist = Math.hypot(target.x - bot.x, target.z - bot.z);
  const lead = bot.cls === 'soldier' ? dist / 28 : 0;
  const ax = target.x + target.vx * lead * 0.65;
  const az = target.z + target.vz * lead * 0.65;
  const ay = target.y + (bot.cls === 'sniper' && dist > 12 ? 1.45 : 1.05);
  const err = bot.botMem.aim;
  bot.yaw = Math.atan2(ax - bot.x, az - bot.z) + Math.sin(sim.time * 3 + bot.id) * err;
  bot.pitch = Math.atan2(ay - eyeY, Math.max(0.3, dist)) + Math.cos(sim.time * 2.4 + bot.id) * err * 0.7;
  bot.input.yaw = bot.yaw;
  bot.input.pitch = bot.pitch;

  const weapons = CLASSES[bot.cls].weapons;
  let slot = 0;
  if (bot.cls === 'scout') slot = dist < 2.3 ? 2 : dist < 9 ? 0 : 1;
  else if (bot.cls === 'soldier') slot = dist < 7 ? 1 : 0;
  else if (bot.cls === 'heavy') slot = dist < 8 ? 0 : 0;
  else if (bot.cls === 'sniper') slot = dist < 9 ? 1 : 0;
  else if (bot.cls === 'medic') slot = 0;
  else if (bot.cls === 'engineer') slot = dist < 12 ? 0 : 1;
  if ((bot.mag[slot] ?? 0) <= 0 && (bot.reserve[slot] ?? 0) <= 0) slot = slot === 0 ? 1 : 0;
  bot.input.weapon = Math.min(slot, weapons.length - 1);
  bot.weapon = bot.input.weapon;

  const pushing = bot.carrying >= 0 || bot.botMem.goal === 'attack' || bot.botMem.goal === 'flank' || bot.botMem.goal === 'capture' || bot.botMem.goal === 'return' || bot.botMem.goal === 'recover';
  bot.input.moveX = 0;
  if (!pushing && dist < 14) bot.input.moveX = bot.botMem.strafe * 0.45;
  else if (pushing && dist < 7) bot.input.moveX = bot.botMem.strafe * 0.25;

  if (bot.cls === 'sniper' && bot.input.weapon === 0 && dist > 11 && !pushing) {
    bot.input.alt = !bot.scoped;
    bot.input.moveZ = 0;
    bot.input.moveX = 0;
    bot.input.fire = bot.scoped && bot.charge > 0.85;
  } else {
    bot.input.alt = false;
    bot.input.fire = true;
  }

  if (bot.cls === 'soldier' && dist < 4.2) bot.input.weapon = 1;
  if ((bot.mag[bot.input.weapon] ?? 0) <= 0) bot.input.reload = true;
}

function pickTarget(sim: GameSim, bot: SimPlayer): SimPlayer | null {
  let best: SimPlayer | null = null;
  let bestScore = Infinity;
  const eyeY = bot.y + 1.45;
  for (const other of sim.players) {
    if (!other.alive || other.team === bot.team) continue;
    const dist = Math.hypot(other.x - bot.x, other.y - bot.y, other.z - bot.z);
    if (dist > 48) continue;
    const dx = other.x - bot.x;
    const dz = other.z - bot.z;
    const facing = Math.atan2(dx, dz);
    let diff = facing - bot.yaw;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    if (Math.abs(diff) > 1.7 && dist > 6) continue;
    if (!hasLineOfSight(bot.x, eyeY, bot.z, other.x, other.y + 1.1, other.z, sim.map.solids)) continue;
    const score = dist + (other.carrying >= 0 ? -8 : 0);
    if (score < bestScore) {
      best = other;
      bestScore = score;
    }
  }
  return best;
}

function maybeBuild(sim: GameSim, bot: SimPlayer, fighting: boolean): void {
  if (fighting || bot.sentryId !== null || bot.metal < 130 || !bot.onGround) return;
  const home = bot.team === 0 ? bot.z < -16 : bot.z > 16;
  if (!home) return;
  if (bot.botMem && bot.botMem.goal !== 'defend' && bot.botMem.goal !== 'supply') return;
  bot.input.use = true;
  bot.yaw += 0.01;
}

function maybeHeal(sim: GameSim, bot: SimPlayer, enemy: SimPlayer | null): void {
  const ally = lowestAlly(sim, bot);
  if (!ally) return;
  const dist = Math.hypot(ally.x - bot.x, ally.z - bot.z);
  if (dist > 3.4) return;
  if (enemy && Math.hypot(enemy.x - bot.x, enemy.z - bot.z) < 6 && ally.hp > 40) return;
  bot.input.weapon = 1;
  bot.weapon = 1;
  bot.yaw = Math.atan2(ally.x - bot.x, ally.z - bot.z);
  bot.pitch = 0;
  bot.input.yaw = bot.yaw;
  bot.input.pitch = 0;
  bot.input.fire = true;
  bot.input.moveZ = dist > 1.6 ? 0.6 : 0;
}

function lowestAlly(sim: GameSim, bot: SimPlayer): SimPlayer | null {
  let best: SimPlayer | null = null;
  let bestHp = 0.72;
  for (const other of sim.players) {
    if (!other.alive || other.team !== bot.team || other.id === bot.id || !other.cls) continue;
    const ratio = other.hp / CLASSES[other.cls].hp;
    const dist = Math.hypot(other.x - bot.x, other.z - bot.z);
    if (ratio < bestHp && dist < 28) {
      best = other;
      bestHp = ratio;
    }
  }
  return best;
}

function isClosest(sim: GameSim, bot: SimPlayer, x: number, y: number, z: number, sameTeam: boolean): boolean {
  const mine = Math.hypot(bot.x - x, bot.y - y, bot.z - z);
  for (const other of sim.players) {
    if (!other.alive || other.id === bot.id) continue;
    if (sameTeam && other.team !== bot.team) continue;
    if (!sameTeam && other.team !== bot.team) continue;
    const dist = Math.hypot(other.x - x, other.y - y, other.z - z);
    if (dist + 0.4 < mine) return false;
  }
  return true;
}

function currentWaypointY(sim: GameSim, bot: SimPlayer): number {
  const mem = bot.botMem;
  const id = mem?.path[mem.pathIndex];
  const wp = id ? sim.nav.nodes.get(id) : undefined;
  return wp ? wp.y : bot.y;
}
