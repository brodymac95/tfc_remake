import { CLASSES, SENTRY } from './classes.js';
import { getMap, inZone, type MapData } from './map.js';
import { buildNav, type NavGraph } from './nav.js';
import {
  EYE_CROUCH,
  EYE_STAND,
  STAND_H,
  lookDir,
  moveSpeed,
  stepCharacter,
  type MoveBody,
} from './physics.js';
import { hasLineOfSight, raycastBody, raycastBoxes, segmentHitsBody, spreadDir } from './trace.js';
import type { ClassId, FlagStatus, GameEvent, InputState, Snapshot, Team, WeaponId } from './types.js';
import { TEAM_NAME, emptyInput, otherTeam } from './types.js';
import { WEAPONS } from './weapons.js';
import { thinkBot } from './bots.js';

export interface SimPlayer extends MoveBody {
  id: number;
  name: string;
  team: Team;
  cls: ClassId | null;
  bot: boolean;
  yaw: number;
  pitch: number;
  hp: number;
  armor: number;
  metal: number;
  weapon: number;
  mag: number[];
  reserve: number[];
  reload: number;
  cooldown: number;
  spin: number;
  scoped: boolean;
  charge: number;
  alive: boolean;
  invuln: number;
  carrying: number;
  kills: number;
  deaths: number;
  caps: number;
  lastSeq: number;
  spawnIn: number;
  queued: ClassId | null;
  input: InputState;
  prevFire: boolean;
  prevAlt: boolean;
  prevUse: boolean;
  prevReload: boolean;
  peakY: number;
  wasGround: boolean;
  resupplyLatch: boolean;
  buildCd: number;
  sentryId: number | null;
  botMem: BotMemory | null;
}

export interface BotMemory {
  path: string[];
  pathIndex: number;
  goal: string;
  goalId: string;
  holdIn: number;
  thinkIn: number;
  stuck: number;
  lastX: number;
  lastZ: number;
  strafe: number;
  strafeIn: number;
  aim: number;
  reaction: number;
  seenFor: number;
  moveYaw: number;
}

export interface SimFlag {
  team: Team;
  status: FlagStatus;
  carrier: number;
  x: number;
  y: number;
  z: number;
  returnIn: number;
  homeX: number;
  homeY: number;
  homeZ: number;
}

export interface SimProjectile {
  id: number;
  kind: 'rocket' | 'nail';
  owner: number;
  team: Team;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  damage: number;
  splash: number;
  splashDamage: number;
  ttl: number;
  weapon: string;
}

export interface SimSentry {
  id: number;
  owner: number;
  team: Team;
  x: number;
  y: number;
  z: number;
  yaw: number;
  hp: number;
  building: number;
  cooldown: number;
}

const WIN_CAPS = 3;
const FLAG_RETURN = 20;
const RESPAWN = 4.5;

export class GameSim {
  readonly map: MapData;
  readonly nav: NavGraph;
  players: SimPlayer[] = [];
  flags: SimFlag[] = [];
  projectiles: SimProjectile[] = [];
  sentries: SimSentry[] = [];
  events: GameEvent[] = [];
  tick = 0;
  time = 0;
  redCaps = 0;
  bluCaps = 0;
  redRounds = 0;
  bluRounds = 0;
  phase: 'play' | 'end' = 'play';
  winner = -1;
  endIn = 0;
  code = '';
  private nextId = 1;
  private nextProj = 1;
  private nextSentry = 1;

  constructor() {
    this.map = getMap();
    this.nav = buildNav(this.map.waypoints);
    this.resetFlags();
  }

  addPlayer(name: string, team: Team, bot: boolean, cls: ClassId | null): SimPlayer {
    const player = this.makePlayer(this.nextId++, name, team, bot, cls);
    this.players.push(player);
    if (cls) this.spawn(player);
    return player;
  }

  removePlayer(id: number): void {
    const player = this.player(id);
    if (!player) return;
    if (player.carrying >= 0) this.dropFlag(player);
    if (player.sentryId !== null) this.destroySentry(player.sentryId, false);
    this.players = this.players.filter((p) => p.id !== id);
  }

  player(id: number): SimPlayer | undefined {
    return this.players.find((p) => p.id === id);
  }

  setInput(id: number, input: InputState): void {
    const player = this.player(id);
    if (!player || player.bot) return;
    player.input = sanitizeInput(input);
    player.lastSeq = player.input.seq;
    player.yaw = player.input.yaw;
    player.pitch = player.input.pitch;
  }

  setClass(id: number, cls: ClassId): void {
    const player = this.player(id);
    if (!player || player.bot) return;
    if (!CLASSES[cls]) return;
    const inSupply = this.inResupply(player);
    if (!player.alive || !player.cls || inSupply) {
      player.cls = cls;
      player.queued = null;
      this.spawn(player);
      return;
    }
    player.queued = cls;
    this.events.push({ type: 'announce', text: `${CLASSES[cls].name} ready on next spawn` });
  }

  tickSim(dt: number): void {
    const step = Math.min(0.05, Math.max(0.001, dt));
    this.tick += 1;
    this.time += step;
    this.events = [];

    if (this.phase === 'end') {
      this.endIn -= step;
      if (this.endIn <= 0) this.resetRound();
      return;
    }

    for (const player of this.players) {
      if (player.bot && player.cls && player.alive) thinkBot(this, player, step);
    }

    for (const player of this.players) {
      if (!player.cls) continue;
      if (!player.alive) {
        player.spawnIn -= step;
        if (player.spawnIn <= 0) this.spawn(player);
        continue;
      }
      this.movePlayer(player, step);
      this.updateWeapons(player, step);
      if (player.invuln > 0) player.invuln -= step;
      const def = CLASSES[player.cls];
      if (def.regen > 0 && player.hp < def.hp) player.hp = Math.min(def.hp, player.hp + def.regen * step);
      if (player.buildCd > 0) player.buildCd -= step;
      this.handleUse(player);
      this.handleResupply(player);
    }

    this.stepProjectiles(step);
    this.stepSentries(step);
    this.stepFlags(step);
    this.checkWin();
  }

  snapshot(): Snapshot {
    return {
      tick: this.tick,
      time: this.time,
      code: this.code,
      hostId: 0,
      botsPerTeam: 0,
      redCaps: this.redCaps,
      bluCaps: this.bluCaps,
      redRounds: this.redRounds,
      bluRounds: this.bluRounds,
      winCaps: WIN_CAPS,
      phase: this.phase,
      winner: this.winner,
      endIn: this.endIn,
      players: this.players.map((p) => ({
        id: p.id,
        name: p.name,
        team: p.team,
        cls: p.cls,
        bot: p.bot,
        x: round(p.x),
        y: round(p.y),
        z: round(p.z),
        vx: round(p.vx),
        vy: round(p.vy),
        vz: round(p.vz),
        yaw: round(p.yaw),
        pitch: round(p.pitch),
        hp: Math.max(0, Math.round(p.hp)),
        armor: Math.max(0, Math.round(p.armor)),
        metal: Math.round(p.metal),
        weapon: p.weapon,
        mag: p.mag[p.weapon] ?? 0,
        reserve: p.reserve[p.weapon] ?? 0,
        crouch: p.crouch,
        onGround: p.onGround,
        inWater: p.inWater,
        height: round(p.height),
        alive: p.alive,
        invuln: p.invuln > 0,
        carrying: p.carrying,
        kills: p.kills,
        deaths: p.deaths,
        caps: p.caps,
        spin: round(p.spin),
        scoped: p.scoped,
        charge: round(p.charge),
        lastSeq: p.lastSeq,
        spawnIn: Math.max(0, round(p.spawnIn)),
        queued: p.queued,
        maxHp: p.cls ? CLASSES[p.cls].hp : 100,
        maxArmor: p.cls ? CLASSES[p.cls].armor : 0,
      })),
      flags: this.flags.map((f) => ({
        team: f.team,
        status: f.status,
        carrier: f.carrier,
        x: round(f.x),
        y: round(f.y),
        z: round(f.z),
        returnIn: Math.max(0, round(f.returnIn)),
      })),
      projectiles: this.projectiles.map((p) => ({
        id: p.id,
        kind: p.kind,
        team: p.team,
        x: round(p.x),
        y: round(p.y),
        z: round(p.z),
        vx: round(p.vx),
        vy: round(p.vy),
        vz: round(p.vz),
      })),
      sentries: this.sentries.map((s) => ({
        id: s.id,
        owner: s.owner,
        team: s.team,
        x: round(s.x),
        y: round(s.y),
        z: round(s.z),
        yaw: round(s.yaw),
        hp: Math.round(s.hp),
        building: round(s.building),
      })),
      events: this.events.slice(),
    };
  }

  eye(player: SimPlayer): { x: number; y: number; z: number } {
    return { x: player.x, y: player.y + (player.crouch ? EYE_CROUCH : EYE_STAND), z: player.z };
  }

  hurt(target: SimPlayer, amount: number, attacker: SimPlayer | null, weapon: string, headshot = false): void {
    if (!target.alive || amount <= 0) return;
    if (target.invuln > 0 && weapon !== 'fall') return;
    if (attacker && attacker.id !== target.id && attacker.team === target.team) return;
    let hpLoss = amount;
    if (target.armor > 0 && weapon !== 'fall') {
      const absorbed = Math.min(target.armor, amount * 0.5);
      target.armor -= absorbed;
      hpLoss = amount - absorbed;
    }
    target.hp -= hpLoss;
    const eye = this.eye(target);
    const src = attacker ? this.eye(attacker) : eye;
    this.events.push({
      type: 'damage',
      victim: target.id,
      attacker: attacker?.id ?? -1,
      amount: Math.round(hpLoss),
      headshot,
      x: eye.x,
      y: eye.y,
      z: eye.z,
      ax: src.x,
      ay: src.y,
      az: src.z,
    });
    if (target.hp <= 0) this.kill(target, attacker, weapon);
  }

  hurtSentry(sentry: SimSentry, amount: number, attacker: SimPlayer | null): void {
    if (attacker && attacker.team === sentry.team) return;
    sentry.hp -= amount;
    if (sentry.hp <= 0) this.destroySentry(sentry.id, true);
  }

  tryBuildSentry(player: SimPlayer): boolean {
    if (player.cls !== 'engineer' || !player.alive) return false;
    if (player.sentryId !== null) {
      const existing = this.sentries.find((s) => s.id === player.sentryId);
      if (existing && Math.hypot(existing.x - player.x, existing.z - player.z) < 3.2) {
        this.destroySentry(existing.id, false);
        player.metal = Math.min(CLASSES.engineer.metal, player.metal + 40);
        return true;
      }
      return false;
    }
    if (player.buildCd > 0 || player.metal < SENTRY.cost) return false;
    const dir = lookDir(player.yaw, 0);
    const x = player.x + dir.x * 2.15;
    const z = player.z + dir.z * 2.15;
    const ground = this.groundBelow(x, player.y + 1.2, z);
    if (ground === null) return false;
    if (Math.abs(ground - player.y) > 1.3) return false;
    const box = { minX: x - 0.45, minY: ground, minZ: z - 0.45, maxX: x + 0.45, maxY: ground + 1.15, maxZ: z + 0.45 };
    for (const solid of this.map.solids) {
      if (boxesOverlap(box, solid)) return false;
    }
    for (const other of this.players) {
      if (!other.alive) continue;
      if (Math.hypot(other.x - x, other.z - z) < 1.1 && Math.abs(other.y - ground) < 1.6) return false;
    }
    player.metal -= SENTRY.cost;
    player.buildCd = 1.2;
    const sentry: SimSentry = {
      id: this.nextSentry++,
      owner: player.id,
      team: player.team,
      x,
      y: ground,
      z,
      yaw: player.yaw,
      hp: SENTRY.hp,
      building: SENTRY.buildTime,
      cooldown: 0,
    };
    this.sentries.push(sentry);
    player.sentryId = sentry.id;
    this.events.push({ type: 'build', player: player.id });
    return true;
  }

  applySplash(x: number, y: number, z: number, owner: SimPlayer | null, splash: number, splashDamage: number, weapon: string): void {
    this.events.push({ type: 'explode', x, y, z, radius: splash });
    for (const player of this.players) {
      if (!player.alive) continue;
      const cx = player.x;
      const cy = player.y + player.height * 0.5;
      const cz = player.z;
      const dist = Math.hypot(cx - x, cy - y, cz - z);
      if (dist > splash) continue;
      const close = dist < 1.35;
      if (!close && !hasLineOfSight(x, y + 0.25, z, cx, cy, cz, this.map.solids)) continue;
      const fall = 1 - dist / splash;
      const self = owner && owner.id === player.id;
      if (owner && !self && owner.team === player.team) continue;
      const dmg = splashDamage * fall * (self ? 0.55 : 1);
      const push = 14 * fall;
      const inv = dist > 0.05 ? 1 / dist : 0;
      player.vx += (cx - x) * inv * push;
      player.vy += (cy - y) * inv * push + 3.2 * fall;
      player.vz += (cz - z) * inv * push;
      player.onGround = false;
      this.hurt(player, dmg, owner, weapon, false);
    }
    for (const sentry of this.sentries.slice()) {
      const dist = Math.hypot(sentry.x - x, sentry.y + 0.6 - y, sentry.z - z);
      if (dist > splash) continue;
      if (owner && owner.team === sentry.team) continue;
      this.hurtSentry(sentry, splashDamage * (1 - dist / splash), owner);
    }
  }

  private makePlayer(id: number, name: string, team: Team, bot: boolean, cls: ClassId | null): SimPlayer {
    return {
      id,
      name,
      team,
      cls,
      bot,
      x: 0,
      y: 0,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      onGround: false,
      inWater: false,
      crouch: false,
      height: STAND_H,
      yaw: team === 0 ? 0 : Math.PI,
      pitch: 0,
      hp: 100,
      armor: 0,
      metal: 0,
      weapon: 0,
      mag: [0, 0, 0],
      reserve: [0, 0, 0],
      reload: 0,
      cooldown: 0,
      spin: 0,
      scoped: false,
      charge: 0,
      alive: false,
      invuln: 0,
      carrying: -1,
      kills: 0,
      deaths: 0,
      caps: 0,
      lastSeq: 0,
      spawnIn: 0,
      queued: null,
      input: emptyInput(),
      prevFire: false,
      prevAlt: false,
      prevUse: false,
      prevReload: false,
      peakY: 0,
      wasGround: false,
      resupplyLatch: false,
      buildCd: 0,
      sentryId: null,
      botMem: bot
        ? { path: [], pathIndex: 0, goal: '', goalId: '', holdIn: 0, thinkIn: 0, stuck: 0, lastX: 0, lastZ: 0, strafe: 1, strafeIn: 0, aim: 0.12, reaction: 0.28, seenFor: 0, moveYaw: 0 }
        : null,
    };
  }

  spawn(player: SimPlayer): void {
    if (!player.cls) return;
    if (player.queued) {
      player.cls = player.queued;
      player.queued = null;
    }
    const def = CLASSES[player.cls];
    const spots = this.map.spawns.filter((s) => s.team === player.team);
    let spot = spots[player.id % spots.length] ?? spots[0];
    for (const candidate of spots) {
      const crowded = this.players.some((p) => p.alive && p.id !== player.id && Math.hypot(p.x - candidate.x, p.z - candidate.z) < 1.2);
      if (!crowded) {
        spot = candidate;
        break;
      }
    }
    player.x = spot.x;
    player.y = spot.y;
    player.z = spot.z;
    player.vx = 0;
    player.vy = 0;
    player.vz = 0;
    player.yaw = spot.yaw;
    player.pitch = 0;
    player.hp = def.hp;
    player.armor = def.armor;
    player.metal = def.metal;
    player.alive = true;
    player.crouch = false;
    player.height = STAND_H;
    player.invuln = 2.4;
    player.carrying = -1;
    player.weapon = 0;
    player.reload = 0;
    player.cooldown = 0;
    player.spin = 0;
    player.scoped = false;
    player.charge = 0;
    player.peakY = player.y;
    player.wasGround = true;
    player.onGround = true;
    player.spawnIn = 0;
    player.mag = def.weapons.map((id) => WEAPONS[id].mag);
    player.reserve = def.weapons.map((id) => WEAPONS[id].reserve);
    while (player.mag.length < 3) player.mag.push(0);
    while (player.reserve.length < 3) player.reserve.push(0);
    player.input = emptyInput();
    player.input.yaw = player.yaw;
    if (player.botMem) {
      player.botMem.path = [];
      player.botMem.pathIndex = 0;
      player.botMem.stuck = 0;
      player.botMem.holdIn = 0;
      player.botMem.goal = '';
    }
  }

  private movePlayer(player: SimPlayer, dt: number): void {
    if (!player.cls) return;
    const def = CLASSES[player.cls];
    const input = player.input;
    const speed = moveSpeed(def.speed, def.sprint, input, player.spin, player.scoped);
    const wasGround = player.onGround;
    const peak = player.peakY;
    stepCharacter(player, input, { dt, speed, solids: this.map.solids, waters: this.map.water });
    if (!player.onGround && !player.inWater) player.peakY = Math.max(peak, player.y);
    if ((player.onGround || player.inWater) && !wasGround) {
      const drop = player.peakY - player.y;
      if (!player.inWater && drop > 4.4) this.hurt(player, (drop - 4.4) * 9, null, 'fall');
      player.peakY = player.y;
    }
    if (player.onGround || player.inWater) player.peakY = player.y;
    player.wasGround = player.onGround;
    if (player.y < -10) this.kill(player, null, 'fall');
  }

  private updateWeapons(player: SimPlayer, dt: number): void {
    if (!player.cls) return;
    const weapons = CLASSES[player.cls].weapons;
    const want = Math.max(0, Math.min(weapons.length - 1, player.input.weapon | 0));
    if (want !== player.weapon) {
      player.weapon = want;
      player.reload = 0;
      player.scoped = false;
      player.charge = 0;
    }
    const id = weapons[player.weapon];
    const def = WEAPONS[id];
    if (player.cooldown > 0) player.cooldown -= dt;
    if (player.reload > 0) {
      player.reload -= dt;
      if (player.reload <= 0) this.finishReload(player, def.mag);
    }

    const fireEdge = player.input.fire && !player.prevFire;
    const altEdge = player.input.alt && !player.prevAlt;
    const reloadEdge = player.input.reload && !player.prevReload;
    player.prevFire = player.input.fire;
    player.prevAlt = player.input.alt;
    player.prevReload = player.input.reload;

    if (def.charge && altEdge) {
      player.scoped = !player.scoped;
      if (!player.scoped) player.charge = 0;
    }
    if (player.scoped && def.charge) player.charge = Math.min(1.45, player.charge + dt);
    if (!player.scoped) player.charge = 0;

    if (def.spinup) {
      if (player.input.fire && (player.mag[player.weapon] ?? 0) > 0 && player.reload <= 0) {
        player.spin = Math.min(1, player.spin + dt / 0.55);
      } else {
        player.spin = Math.max(0, player.spin - dt / 0.4);
      }
    } else {
      player.spin = 0;
    }

    if (reloadEdge) this.beginReload(player, def);
    if ((player.mag[player.weapon] ?? 0) <= 0 && def.mag > 0 && def.kind !== 'melee' && def.kind !== 'heal') {
      this.beginReload(player, def);
    }

    const canFire = player.reload <= 0 && player.cooldown <= 0;
    const wants = def.auto ? player.input.fire : fireEdge;
    if (!wants || !canFire) return;
    if (def.spinup && player.spin < 0.98) return;
    if (def.kind !== 'melee' && def.kind !== 'heal' && (player.mag[player.weapon] ?? 0) <= 0) return;

    this.fire(player, id, def);
  }

  private fire(player: SimPlayer, id: WeaponId, def: (typeof WEAPONS)[WeaponId]): void {
    if (player.invuln > 0) player.invuln = 0;
    player.cooldown = def.interval;
    if (def.kind !== 'melee' && def.kind !== 'heal') player.mag[player.weapon] -= 1;

    if (def.kind === 'heal') {
      this.healFrom(player, def.damage, def.range);
      return;
    }
    if (def.kind === 'melee') {
      this.melee(player, def.damage, def.range, def.name);
      return;
    }
    if (def.kind === 'projectile') {
      this.spawnProjectile(player, def, id === 'rocket' ? 'rocket' : 'nail');
      return;
    }
    if (def.kind === 'pellet') {
      for (let i = 0; i < def.pellets; i++) this.hitscan(player, def, i === 0);
      return;
    }
    this.hitscan(player, def, true);
    if (def.charge) {
      player.charge = 0;
      player.scoped = false;
    }
  }

  private hitscan(player: SimPlayer, def: (typeof WEAPONS)[WeaponId], tracer: boolean): void {
    const eye = this.eye(player);
    const base = lookDir(player.yaw, player.pitch);
    const spread = player.scoped ? 0 : def.spread;
    const dir = spreadDir(base.x, base.y, base.z, spread, Math.random);
    const world = raycastBoxes(eye.x, eye.y, eye.z, dir.x, dir.y, dir.z, def.range, this.map.solids);
    let bestT = world ? world.t : def.range;
    let hitPlayer: SimPlayer | null = null;
    let head = false;
    for (const other of this.players) {
      if (!other.alive || other.id === player.id) continue;
      const hit = raycastBody(eye.x, eye.y, eye.z, dir.x, dir.y, dir.z, bestT, other.x, other.y, other.z, other.height);
      if (hit && hit.t < bestT) {
        bestT = hit.t;
        hitPlayer = other;
        head = hit.head;
      }
    }
    let hitSentry: SimSentry | null = null;
    for (const sentry of this.sentries) {
      const hit = raycastBody(eye.x, eye.y, eye.z, dir.x, dir.y, dir.z, bestT, sentry.x, sentry.y, sentry.z, 1.15);
      if (hit && hit.t < bestT) {
        bestT = hit.t;
        hitSentry = sentry;
        hitPlayer = null;
      }
    }
    const endX = eye.x + dir.x * bestT;
    const endY = eye.y + dir.y * bestT;
    const endZ = eye.z + dir.z * bestT;
    if (tracer) {
      this.events.push({ type: 'tracer', x0: eye.x, y0: eye.y, z0: eye.z, x1: endX, y1: endY, z1: endZ, kind: def.id });
    }
    if (hitPlayer) {
      let dmg = def.damage;
      if (def.kind === 'pellet') dmg *= Math.max(0.35, 1 - bestT / (def.range * 1.15));
      if (def.charge) dmg = 42 + (player.charge / 1.45) * 108;
      const headshot = Boolean(def.headshot && head);
      if (headshot) dmg *= 2;
      this.hurt(hitPlayer, dmg, player, def.name, headshot);
    } else if (hitSentry) {
      let dmg = def.damage;
      if (def.charge) dmg = 42 + (player.charge / 1.45) * 108;
      this.hurtSentry(hitSentry, dmg, player);
    }
  }

  private melee(player: SimPlayer, damage: number, range: number, weapon: string): void {
    const eye = this.eye(player);
    const dir = lookDir(player.yaw, player.pitch);
    let best: SimPlayer | null = null;
    let bestD = range;
    for (const other of this.players) {
      if (!other.alive || other.id === player.id) continue;
      const dx = other.x - player.x;
      const dy = other.y + 1 - (player.y + 1);
      const dz = other.z - player.z;
      const dist = Math.hypot(dx, dy, dz);
      if (dist > bestD) continue;
      const facing = (dx * dir.x + dz * dir.z) / (Math.hypot(dx, dz) || 1);
      if (facing < 0.35) continue;
      if (!hasLineOfSight(eye.x, eye.y, eye.z, other.x, other.y + 1, other.z, this.map.solids)) continue;
      best = other;
      bestD = dist;
    }
    if (best) this.hurt(best, damage, player, weapon, false);
    for (const sentry of this.sentries) {
      const dist = Math.hypot(sentry.x - player.x, sentry.y - player.y, sentry.z - player.z);
      if (dist < range && (!best || dist < bestD)) this.hurtSentry(sentry, damage, player);
    }
  }

  private healFrom(player: SimPlayer, amount: number, range: number): void {
    const eye = this.eye(player);
    const dir = lookDir(player.yaw, player.pitch);
    let best: SimPlayer | null = null;
    let bestScore = Infinity;
    for (const other of this.players) {
      if (!other.alive || other.team !== player.team || other.id === player.id) continue;
      const dx = other.x - player.x;
      const dz = other.z - player.z;
      const dist = Math.hypot(dx, other.y - player.y, dz);
      if (dist > range + 0.4) continue;
      const facing = dist < 1.3 ? 1 : (dx * dir.x + dz * dir.z) / (Math.hypot(dx, dz) || 1);
      if (facing < 0.45) continue;
      if (dist > 1.4 && !hasLineOfSight(eye.x, eye.y, eye.z, other.x, other.y + 1.1, other.z, this.map.solids)) continue;
      if (dist < bestScore) {
        best = other;
        bestScore = dist;
      }
    }
    if (!best || !best.cls) return;
    const max = CLASSES[best.cls].hp;
    if (best.hp >= max) return;
    const healed = Math.min(amount, max - best.hp);
    best.hp += healed;
    this.events.push({ type: 'heal', target: best.id, amount: Math.round(healed) });
  }

  private spawnProjectile(player: SimPlayer, def: (typeof WEAPONS)[WeaponId], kind: 'rocket' | 'nail'): void {
    const eye = this.eye(player);
    const base = lookDir(player.yaw, player.pitch);
    const dir = spreadDir(base.x, base.y, base.z, def.spread, Math.random);
    const muzzle = 0.85;
    this.projectiles.push({
      id: this.nextProj++,
      kind,
      owner: player.id,
      team: player.team,
      x: eye.x + dir.x * muzzle,
      y: eye.y + dir.y * muzzle,
      z: eye.z + dir.z * muzzle,
      vx: dir.x * def.projSpeed,
      vy: dir.y * def.projSpeed,
      vz: dir.z * def.projSpeed,
      damage: def.damage,
      splash: def.splash,
      splashDamage: def.splashDamage,
      ttl: kind === 'rocket' ? 4 : 1.6,
      weapon: def.name,
    });
    this.events.push({
      type: 'tracer',
      x0: eye.x,
      y0: eye.y,
      z0: eye.z,
      x1: eye.x + dir.x * 1.4,
      y1: eye.y + dir.y * 1.4,
      z1: eye.z + dir.z * 1.4,
      kind: def.id,
    });
  }

  private stepProjectiles(dt: number): void {
    const next: SimProjectile[] = [];
    for (const proj of this.projectiles) {
      proj.ttl -= dt;
      if (proj.ttl <= 0) continue;
      const speed = Math.hypot(proj.vx, proj.vy, proj.vz);
      const dist = speed * dt;
      const steps = Math.max(1, Math.ceil(dist / 0.22));
      const sx = (proj.vx * dt) / steps;
      const sy = (proj.vy * dt) / steps;
      const sz = (proj.vz * dt) / steps;
      let alive = true;
      for (let i = 0; i < steps && alive; i++) {
        const nx = proj.x + sx;
        const ny = proj.y + sy;
        const nz = proj.z + sz;
        const seg = Math.hypot(sx, sy, sz) || 0.001;
        const world = raycastBoxes(proj.x, proj.y, proj.z, sx / seg, sy / seg, sz / seg, seg, this.map.solids);
        let hitT = world ? world.t : seg + 1;
        let victim: SimPlayer | null = null;
        let sentryHit: SimSentry | null = null;
        for (const player of this.players) {
          if (!player.alive || player.id === proj.owner) continue;
          if (segmentHitsBody(nx, ny, nz, player.x, player.y, player.z, player.height, proj.kind === 'rocket' ? 0.2 : 0.08)) {
            const t = Math.hypot(nx - proj.x, ny - proj.y, nz - proj.z);
            if (t < hitT) {
              hitT = t;
              victim = player;
              sentryHit = null;
            }
          }
        }
        for (const sentry of this.sentries) {
          if (segmentHitsBody(nx, ny, nz, sentry.x, sentry.y, sentry.z, 1.15, 0.2)) {
            hitT = 0;
            sentryHit = sentry;
            victim = null;
          }
        }
        if (world && world.t <= hitT) {
          proj.x = world.x;
          proj.y = world.y;
          proj.z = world.z;
          this.impact(proj, null, null);
          alive = false;
          break;
        }
        if (victim || sentryHit) {
          proj.x = nx;
          proj.y = ny;
          proj.z = nz;
          this.impact(proj, victim, sentryHit);
          alive = false;
          break;
        }
        proj.x = nx;
        proj.y = ny;
        proj.z = nz;
      }
      if (alive) next.push(proj);
    }
    this.projectiles = next;
  }

  private impact(proj: SimProjectile, victim: SimPlayer | null, sentry: SimSentry | null): void {
    const owner = this.player(proj.owner) ?? null;
    if (proj.kind === 'rocket') {
      if (victim) this.hurt(victim, proj.damage, owner, proj.weapon, false);
      if (sentry) this.hurtSentry(sentry, proj.damage, owner);
      this.applySplash(proj.x, proj.y, proj.z, owner, proj.splash, proj.splashDamage, proj.weapon);
      return;
    }
    if (victim) this.hurt(victim, proj.damage, owner, proj.weapon, false);
    if (sentry) this.hurtSentry(sentry, proj.damage, owner);
  }

  private stepSentries(dt: number): void {
    for (const sentry of this.sentries) {
      if (sentry.building > 0) {
        sentry.building -= dt;
        continue;
      }
      if (sentry.cooldown > 0) sentry.cooldown -= dt;
      let target: SimPlayer | null = null;
      let best = SENTRY.range;
      for (const player of this.players) {
        if (!player.alive || player.team === sentry.team || player.invuln > 0) continue;
        const dist = Math.hypot(player.x - sentry.x, player.y - sentry.y, player.z - sentry.z);
        if (dist > best) continue;
        if (!hasLineOfSight(sentry.x, sentry.y + 0.95, sentry.z, player.x, player.y + 1.1, player.z, this.map.solids)) continue;
        target = player;
        best = dist;
      }
      if (!target) continue;
      const want = Math.atan2(target.x - sentry.x, target.z - sentry.z);
      let diff = want - sentry.yaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      const maxTurn = SENTRY.turnRate * dt;
      sentry.yaw += Math.max(-maxTurn, Math.min(maxTurn, diff));
      if (Math.abs(diff) < 0.18 && sentry.cooldown <= 0) {
        sentry.cooldown = SENTRY.interval;
        const eyeY = sentry.y + 0.95;
        const tx = target.x;
        const ty = target.y + 1.05;
        const tz = target.z;
        this.events.push({ type: 'tracer', x0: sentry.x, y0: eyeY, z0: sentry.z, x1: tx, y1: ty, z1: tz, kind: 'sentry' });
        this.hurt(target, SENTRY.damage, this.player(sentry.owner) ?? null, 'Sentry Gun', false);
      }
    }
  }

  private stepFlags(dt: number): void {
    for (const flag of this.flags) {
      if (flag.status === 'carried') {
        const carrier = this.player(flag.carrier);
        if (!carrier || !carrier.alive) {
          this.dropCarried(flag, carrier);
          continue;
        }
        flag.x = carrier.x;
        flag.y = carrier.y + 1.15;
        flag.z = carrier.z;
      } else if (flag.status === 'dropped') {
        flag.returnIn -= dt;
        if (flag.returnIn <= 0) this.returnFlag(flag, 'timeout');
      }
    }

    for (const player of this.players) {
      if (!player.alive) continue;
      for (const flag of this.flags) {
        const dist = Math.hypot(player.x - flag.x, player.y - flag.y, player.z - flag.z);
        if (dist > 1.55) continue;
        if (flag.team === player.team) {
          if (flag.status === 'dropped') this.returnFlag(flag, player.name);
        } else if (flag.status !== 'carried' && player.carrying < 0) {
          flag.status = 'carried';
          flag.carrier = player.id;
          player.carrying = flag.team;
          this.events.push({
            type: 'flag',
            kind: 'taken',
            team: flag.team,
            by: player.name,
          });
          this.events.push({
            type: 'announce',
            text: `${player.name} has taken the ${TEAM_NAME[flag.team]} intelligence!`,
          });
        }
      }

      if (player.carrying >= 0) {
        const pad = this.map.zones.find((z) => z.kind === 'capture' && z.team === player.team);
        const own = this.flags[player.team];
        if (pad && inZone(pad, player.x, player.y, player.z)) {
          if (own.status === 'home') this.capture(player);
        }
      }
    }
  }

  private capture(player: SimPlayer): void {
    const enemy = otherTeam(player.team);
    const flag = this.flags[enemy];
    flag.status = 'home';
    flag.carrier = -1;
    flag.x = flag.homeX;
    flag.y = flag.homeY;
    flag.z = flag.homeZ;
    flag.returnIn = 0;
    player.carrying = -1;
    player.caps += 1;
    if (player.team === 0) this.redCaps += 1;
    else this.bluCaps += 1;
    this.events.push({ type: 'flag', kind: 'captured', team: player.team, by: player.name });
    this.events.push({ type: 'announce', text: `${TEAM_NAME[player.team]} team scores!` });
  }

  private dropFlag(player: SimPlayer): void {
    if (player.carrying < 0) return;
    const flag = this.flags[player.carrying];
    this.dropCarried(flag, player);
  }

  private dropCarried(flag: SimFlag, carrier: SimPlayer | undefined): void {
    flag.status = 'dropped';
    flag.carrier = -1;
    flag.returnIn = FLAG_RETURN;
    if (carrier) {
      flag.x = carrier.x;
      flag.y = carrier.y;
      flag.z = carrier.z;
      carrier.carrying = -1;
    }
    const ground = this.groundBelow(flag.x, flag.y + 1.5, flag.z);
    if (ground !== null) flag.y = ground;
    this.events.push({ type: 'flag', kind: 'dropped', team: flag.team, by: carrier?.name ?? '' });
    this.events.push({ type: 'announce', text: `${TEAM_NAME[flag.team]} intelligence dropped` });
  }

  private returnFlag(flag: SimFlag, by: string): void {
    if (flag.status === 'carried') {
      const carrier = this.player(flag.carrier);
      if (carrier) carrier.carrying = -1;
    }
    flag.status = 'home';
    flag.carrier = -1;
    flag.x = flag.homeX;
    flag.y = flag.homeY;
    flag.z = flag.homeZ;
    flag.returnIn = 0;
    this.events.push({ type: 'flag', kind: 'returned', team: flag.team, by });
    this.events.push({ type: 'announce', text: `${TEAM_NAME[flag.team]} intelligence returned` });
  }

  private kill(player: SimPlayer, attacker: SimPlayer | null, weapon: string): void {
    if (!player.alive) return;
    player.alive = false;
    player.hp = 0;
    player.deaths += 1;
    player.spawnIn = RESPAWN;
    player.scoped = false;
    player.spin = 0;
    if (attacker && attacker.id !== player.id) attacker.kills += 1;
    this.dropFlag(player);
    this.events.push({
      type: 'kill',
      killer: attacker?.id ?? -1,
      victim: player.id,
      weapon,
      killerName: attacker && attacker.id !== player.id ? attacker.name : 'World',
      victimName: player.name,
      killerTeam: attacker?.team ?? player.team,
      victimTeam: player.team,
    });
  }

  private handleUse(player: SimPlayer): void {
    const edge = player.input.use && !player.prevUse;
    player.prevUse = player.input.use;
    if (!edge) return;
    if (player.cls === 'engineer') this.tryBuildSentry(player);
  }

  private handleResupply(player: SimPlayer): void {
    const inside = this.inResupply(player);
    if (inside && !player.resupplyLatch && player.cls) {
      const def = CLASSES[player.cls];
      player.hp = def.hp;
      player.armor = def.armor;
      player.metal = def.metal;
      player.mag = def.weapons.map((id) => WEAPONS[id].mag);
      player.reserve = def.weapons.map((id) => WEAPONS[id].reserve);
      while (player.mag.length < 3) player.mag.push(0);
      while (player.reserve.length < 3) player.reserve.push(0);
      player.reload = 0;
      this.events.push({ type: 'resupply', player: player.id });
    }
    player.resupplyLatch = inside;
  }

  private inResupply(player: SimPlayer): boolean {
    return this.map.zones.some((z) => z.kind === 'resupply' && z.team === player.team && inZone(z, player.x, player.y + 0.4, player.z));
  }

  private beginReload(player: SimPlayer, def: (typeof WEAPONS)[WeaponId]): void {
    if (def.reload <= 0 || player.reload > 0) return;
    const mag = player.mag[player.weapon] ?? 0;
    const reserve = player.reserve[player.weapon] ?? 0;
    if (mag >= def.mag || reserve <= 0) return;
    player.reload = def.reload;
    player.scoped = false;
  }

  private finishReload(player: SimPlayer, magSize: number): void {
    const mag = player.mag[player.weapon] ?? 0;
    const need = magSize - mag;
    const take = Math.min(need, player.reserve[player.weapon] ?? 0);
    player.mag[player.weapon] = mag + take;
    player.reserve[player.weapon] = (player.reserve[player.weapon] ?? 0) - take;
    player.reload = 0;
  }

  private groundBelow(x: number, y: number, z: number): number | null {
    const hit = raycastBoxes(x, y, z, 0, -1, 0, 6, this.map.solids);
    return hit ? hit.y : null;
  }

  private destroySentry(id: number, refundCooldown: boolean): void {
    const sentry = this.sentries.find((s) => s.id === id);
    if (!sentry) return;
    this.sentries = this.sentries.filter((s) => s.id !== id);
    const owner = this.player(sentry.owner);
    if (owner && owner.sentryId === id) {
      owner.sentryId = null;
      if (refundCooldown) owner.buildCd = SENTRY.cooldown;
    }
  }

  private checkWin(): void {
    if (this.redCaps >= WIN_CAPS || this.bluCaps >= WIN_CAPS) {
      this.phase = 'end';
      this.winner = this.redCaps >= WIN_CAPS ? 0 : 1;
      this.endIn = 8;
      if (this.winner === 0) this.redRounds += 1;
      else this.bluRounds += 1;
      this.events.push({ type: 'round', winner: this.winner as Team, red: this.redCaps, blu: this.bluCaps });
      this.events.push({ type: 'announce', text: `${TEAM_NAME[this.winner as Team]} wins the round!` });
    }
  }

  private resetRound(): void {
    this.phase = 'play';
    this.winner = -1;
    this.endIn = 0;
    this.redCaps = 0;
    this.bluCaps = 0;
    this.projectiles = [];
    for (const sentry of this.sentries.slice()) this.destroySentry(sentry.id, false);
    this.resetFlags();
    for (const player of this.players) {
      if (player.cls) this.spawn(player);
    }
    this.events.push({ type: 'announce', text: 'New round — first to 3 captures' });
  }

  private resetFlags(): void {
    this.flags = this.map.flags.map((home) => ({
      team: home.team,
      status: 'home',
      carrier: -1,
      x: home.x,
      y: home.y,
      z: home.z,
      returnIn: 0,
      homeX: home.x,
      homeY: home.y,
      homeZ: home.z,
    }));
  }
}

function sanitizeInput(input: InputState): InputState {
  const yaw = Number.isFinite(input.yaw) ? input.yaw : 0;
  let pitch = Number.isFinite(input.pitch) ? input.pitch : 0;
  pitch = Math.max(-1.45, Math.min(1.45, pitch));
  return {
    seq: input.seq | 0,
    yaw,
    pitch,
    moveX: clamp(input.moveX, -1, 1),
    moveZ: clamp(input.moveZ, -1, 1),
    jump: Boolean(input.jump),
    crouch: Boolean(input.crouch),
    sprint: Boolean(input.sprint),
    fire: Boolean(input.fire),
    alt: Boolean(input.alt),
    reload: Boolean(input.reload),
    use: Boolean(input.use),
    weapon: Math.max(0, Math.min(2, input.weapon | 0)),
  };
}

function clamp(n: number, a: number, b: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.max(a, Math.min(b, n));
}

function round(n: number): number {
  return Math.round(n * 100) / 100;
}

function boxesOverlap(a: { minX: number; minY: number; minZ: number; maxX: number; maxY: number; maxZ: number }, b: { minX: number; minY: number; minZ: number; maxX: number; maxY: number; maxZ: number }): boolean {
  return a.minX < b.maxX && a.maxX > b.minX && a.minY < b.maxY && a.maxY > b.minY && a.minZ < b.maxZ && a.maxZ > b.minZ;
}
