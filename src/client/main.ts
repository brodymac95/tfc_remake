import * as THREE from 'three';
import { CLASS_ORDER, CLASSES } from '../shared/classes.js';
import { getMap } from '../shared/map.js';
import { EYE_CROUCH, EYE_STAND, STAND_H, moveSpeed, stepCharacter, type MoveBody } from '../shared/physics.js';
import type { ClassId, GameEvent, InputState, NetPlayer, Snapshot, TeamChoice } from '../shared/types.js';
import { emptyInput } from '../shared/types.js';
import { WEAPONS } from '../shared/weapons.js';
import { GameAudio } from './audio.js';
import { LocalSession, OnlineSession, type Session } from './net.js';
import { WorldRenderer, playerById } from './render.js';

const canvas = document.querySelector<HTMLCanvasElement>('#view')!;
const audio = new GameAudio();
const keys = new Set<string>();
const map = getMap();

let world: WorldRenderer | null = null;
let session: Session | null = null;
let snap: Snapshot | null = null;
let team: TeamChoice = 'auto';
let picked: ClassId | null = null;
let yaw = 0;
let pitch = 0;
let seq = 1;
let mouseFire = false;
let mouseAlt = false;
let locked = false;
let paused = false;
let classOpen = false;
let scoreHeld = false;
let sens = Number(localStorage.getItem('fortress_sens') || '0.0022');
let bannerTimer = 0;
let hitTimer = 0;
let hurtFlash = 0;
let lastWeaponKey = '';
let acc = 0;
let lastFrame = performance.now();
let firingMini = false;
let wantedWeapon = 0;
let needSpawnLook = true;
let lastBotCount = 4;

const pred: MoveBody & { spin: number; scoped: boolean } = {
  x: 0,
  y: 0,
  z: 0,
  vx: 0,
  vy: 0,
  vz: 0,
  onGround: true,
  inWater: false,
  crouch: false,
  height: STAND_H,
  spin: 0,
  scoped: false,
};
const history: InputState[] = [];

const $ = (id: string) => document.getElementById(id)!;

function show(id: string, on: boolean): void {
  $(id).classList.toggle('hidden', !on);
}

function status(text: string): void {
  $('lobby-status').textContent = text;
}

function playerName(): string {
  const name = ($('name') as HTMLInputElement).value.trim() || localStorage.getItem('fortress_name') || 'Merc';
  localStorage.setItem('fortress_name', name);
  return name;
}

function ensureWorld(): WorldRenderer {
  if (!world) world = new WorldRenderer(canvas);
  return world;
}

function buildClassCards(): void {
  const grid = $('class-grid');
  grid.innerHTML = '';
  for (const id of CLASS_ORDER) {
    const def = CLASSES[id];
    const btn = document.createElement('button');
    btn.className = 'class-card';
    btn.dataset.cls = id;
    btn.innerHTML = `<strong>${def.name}</strong><span>${def.hp} HP · ${def.armor} armor · ${def.speed.toFixed(1)} m/s</span><span>${def.weapons.map((w) => WEAPONS[w].name).join(' · ')}</span><span>${def.blurb}</span>`;
    btn.addEventListener('click', () => {
      picked = id;
      audio.ui();
      for (const el of grid.querySelectorAll('.class-card')) el.classList.toggle('on', (el as HTMLElement).dataset.cls === id);
      ($('deploy') as HTMLButtonElement).disabled = false;
    });
    grid.appendChild(btn);
  }
}

async function startOnline(hello: Record<string, unknown>): Promise<void> {
  status('Connecting…');
  const online = await OnlineSession.connect(hello, onSnap, (message) => {
    if (session) flashBanner(message.toUpperCase());
    else status(message);
  });
  begin(online);
}

function begin(next: Session): void {
  session?.close();
  session = next;
  ensureWorld();
  show('lobby', false);
  show('class-screen', true);
  show('hud', true);
  classOpen = true;
  picked = null;
  wantedWeapon = 0;
  ($('deploy') as HTMLButtonElement).disabled = true;
  $('room-line').textContent =
    next.mode === 'solo'
      ? 'Solo match with bots. Start the game server if you want friends in this room.'
      : `Room ${next.code}. Share the link so friends can join.`;
  $('room-code').textContent = next.code;
  canvas.style.visibility = 'visible';
}

function onSnap(next: Snapshot): void {
  snap = next;
  reconcile(next);
  handleEvents(next.events, next);
  updateHud(next);
  updateBotControls(next);
}

function reconcile(next: Snapshot): void {
  if (!session) return;
  const me = playerById(next, session.playerId);
  if (!me || !me.cls) return;
  if (!me.alive) {
    needSpawnLook = true;
    return;
  }
  if (needSpawnLook) {
    yaw = me.yaw;
    pitch = 0;
    needSpawnLook = false;
  }
  pred.x = me.x;
  pred.y = me.y;
  pred.z = me.z;
  pred.vx = me.vx;
  pred.vy = me.vy;
  pred.vz = me.vz;
  pred.onGround = me.onGround;
  pred.inWater = me.inWater;
  pred.crouch = me.crouch;
  pred.height = me.height || STAND_H;
  pred.spin = me.spin;
  pred.scoped = me.scoped;
  const pending = history.filter((h) => h.seq > me.lastSeq);
  history.length = 0;
  history.push(...pending);
  for (const input of pending) applyPred(input, me.cls, 1 / 30);
}

function applyPred(input: InputState, cls: ClassId, dt: number): void {
  const def = CLASSES[cls];
  const speed = moveSpeed(def.speed, def.sprint, input, pred.spin, pred.scoped);
  stepCharacter(pred, input, { dt, speed, solids: map.solids, waters: map.water });
}

function sampleInput(): InputState {
  const input = emptyInput();
  input.seq = seq++;
  input.yaw = yaw;
  input.pitch = pitch;
  input.moveX = (keys.has('d') || keys.has('arrowright') ? 1 : 0) - (keys.has('a') || keys.has('arrowleft') ? 1 : 0);
  input.moveZ = (keys.has('w') || keys.has('arrowup') ? 1 : 0) - (keys.has('s') || keys.has('arrowdown') ? 1 : 0);
  input.jump = keys.has(' ');
  input.crouch = keys.has('control') || keys.has('c');
  input.sprint = keys.has('shift');
  input.fire = mouseFire;
  input.alt = mouseAlt;
  input.reload = keys.has('r');
  input.use = keys.has('f');
  input.weapon = wantedWeapon;
  if (paused || classOpen || scoreHeld) {
    input.moveX = 0;
    input.moveZ = 0;
    input.fire = false;
    input.jump = false;
    input.use = false;
  }
  return input;
}

function handleEvents(events: GameEvent[], next: Snapshot): void {
  if (!session) return;
  for (const ev of events) {
    if (ev.type === 'announce') flashBanner(ev.text);
    if (ev.type === 'flag') audio.flag(ev.kind);
    if (ev.type === 'kill') pushKill(`${ev.killerName}  [${ev.weapon}]  ${ev.victimName}`);
    if (ev.type === 'explode') {
      world?.burst(ev.x, ev.y, ev.z, '#ffb15a', 8, 3.2);
      audio.explosion();
    }
    if (ev.type === 'tracer') {
      const color = ev.kind === 'rocket' ? '#ffd27a' : '#ffe7b0';
      world?.tracer(ev.x0, ev.y0, ev.z0, ev.x1, ev.y1, ev.z1, color);
      const me = playerById(next, session.playerId);
      if (me && Math.hypot(ev.x0 - me.x, ev.z0 - me.z) < 1.4) {
        audio.shot(ev.kind);
        world?.kickFlash();
      }
    }
    if (ev.type === 'damage') {
      if (ev.attacker === session.playerId) {
        audio.hit(ev.headshot);
        hitTimer = 0.12;
      }
      if (ev.victim === session.playerId) {
        audio.hurt();
        hurtFlash = 0.35;
      }
      if (ev.attacker === session.playerId || ev.victim === session.playerId) {
        spawnDamage(ev.x, ev.y, ev.z, ev.amount, ev.headshot);
      }
    }
    if (ev.type === 'resupply' && ev.player === session.playerId) audio.resupply();
    if (ev.type === 'round') flashBanner(`${ev.winner === 0 ? 'RED' : 'BLU'} WINS THE ROUND`);
  }
}

function flashBanner(text: string): void {
  const el = $('banner');
  el.textContent = text;
  el.classList.remove('hidden');
  bannerTimer = 2.6;
}

function pushKill(text: string): void {
  const feed = $('killfeed');
  const row = document.createElement('div');
  row.textContent = text;
  feed.prepend(row);
  while (feed.children.length > 5) feed.lastElementChild?.remove();
  window.setTimeout(() => row.remove(), 5000);
}

function spawnDamage(x: number, y: number, z: number, amount: number, head: boolean): void {
  if (!world) return;
  const v = new THREE.Vector3(x, y + 0.4, z).project(world.camera);
  if (v.z > 1) return;
  const el = document.createElement('div');
  el.className = head ? 'dmg head' : 'dmg';
  el.textContent = String(amount);
  el.style.left = `${(v.x * 0.5 + 0.5) * window.innerWidth}px`;
  el.style.top = `${(-v.y * 0.5 + 0.5) * window.innerHeight}px`;
  $('damage-layer').appendChild(el);
  window.setTimeout(() => el.remove(), 700);
}

function flagLabel(next: Snapshot, teamId: 0 | 1): string {
  const flag = next.flags.find((f) => f.team === teamId);
  const name = teamId === 0 ? 'RED' : 'BLU';
  if (!flag) return `${name} INTEL`;
  if (flag.status === 'home') return `${name} INTEL · HOME`;
  if (flag.status === 'dropped') return `${name} INTEL · DROPPED ${Math.ceil(flag.returnIn)}s`;
  const carrier = next.players.find((p) => p.id === flag.carrier);
  return `${name} INTEL · TAKEN${carrier ? ` BY ${carrier.name}` : ''}`;
}

function updateHud(next: Snapshot): void {
  if (!session) return;
  $('score-red').textContent = `RED ${next.redCaps}`;
  $('score-blu').textContent = `${next.bluCaps} BLU`;
  $('score-mid').textContent = `FIRST TO ${next.winCaps} · R${next.redRounds}-${next.bluRounds}`;
  $('flag-red').textContent = flagLabel(next, 0);
  $('flag-blu').textContent = flagLabel(next, 1);
  const me = playerById(next, session.playerId);
  if (!me) return;
  if (me.cls) {
    const count = CLASSES[me.cls].weapons.length;
    if (wantedWeapon >= count) wantedWeapon = me.weapon;
  }
  $('hp').textContent = String(me.hp);
  $('armor').textContent = String(me.armor);
  const weaponId = me.cls ? CLASSES[me.cls].weapons[me.weapon] : null;
  const weapon = weaponId ? WEAPONS[weaponId] : null;
  $('ammo').textContent =
    weapon && weapon.kind !== 'melee' && weapon.kind !== 'heal' ? `${me.mag}/${me.reserve}` : '—';
  $('weapon-name').textContent = weapon ? weapon.name : me.cls ? CLASSES[me.cls].name : 'SPECTATING';
  show('metal-line', me.cls === 'engineer');
  $('metal').textContent = String(me.metal);
  show('respawn', !me.alive && Boolean(me.cls));
  $('respawn').textContent = me.alive ? '' : `RESPAWN IN ${me.spawnIn.toFixed(1)}`;
  const carrying = me.carrying >= 0;
  const ownHome = next.flags.find((f) => f.team === me.team)?.status === 'home';
  show('objective', carrying);
  $('objective').textContent = carrying
    ? ownHome
      ? 'CARRY THE INTEL TO YOUR BATTLEMENT CAPTURE PAD'
      : 'YOUR FLAG IS OUT — RETRIEVE IT BEFORE YOU CAN SCORE'
    : '';
  show('scope', me.scoped && me.alive);
  if (world && me.alive && me.cls && !classOpen) {
    world.camera.fov = me.scoped ? 32 : 75;
    world.camera.updateProjectionMatrix();
  }
  const key = `${me.cls}:${me.weapon}`;
  if (me.cls && key !== lastWeaponKey) {
    lastWeaponKey = key;
    world?.setViewmodel(me.cls, me.weapon);
  }
  const mini = me.cls === 'heavy' && me.weapon === 0 && mouseFire && me.alive && me.spin > 0.95;
  if (mini && !firingMini) audio.startMinigun();
  if (!mini && firingMini) audio.stopMinigun();
  firingMini = Boolean(mini);
  drawMinimap(next, me);
  drawScoreboard(next);
  show('end', next.phase === 'end');
  if (next.phase === 'end') {
    $('end-title').textContent = next.winner === 0 ? 'RED WINS THE ROUND' : 'BLU WINS THE ROUND';
    $('end-score').textContent = `Captures ${next.redCaps} – ${next.bluCaps}. Next round in ${Math.ceil(next.endIn)}s.`;
    $('end-board').innerHTML = scoreTable(next);
  }
}

function botStatus(next: Snapshot): string {
  return next.botsPerTeam <= 0 ? 'Bots are off.' : `Bots: ${next.botsPerTeam} per team.`;
}

function updateBotControls(next: Snapshot): void {
  if (!session) return;
  const host = next.hostId === session.playerId;
  if (next.botsPerTeam > 0) lastBotCount = next.botsPerTeam;
  const count = String(next.botsPerTeam);
  for (const id of ['class-bots-count', 'pause-bots-count']) {
    const select = $(id) as HTMLSelectElement;
    if (select.value !== count) select.value = count;
  }
  show('class-bots', host && classOpen);
  show('pause-bots', host);
  show('class-bots-guest', !host && classOpen);
  show('pause-bots-guest', !host);
  $('class-bots-guest').textContent = `${botStatus(next)} Only the host can change this.`;
  $('pause-bots-guest').textContent = `${botStatus(next)} Only the host can change this.`;
  show('class-bots-off', next.botsPerTeam > 0);
  show('pause-bots-off', next.botsPerTeam > 0);
  show('class-bots-on', next.botsPerTeam <= 0);
  show('pause-bots-on', next.botsPerTeam <= 0);
}

function requestBots(count: number): void {
  if (!session || !snap) return;
  if (snap.hostId !== session.playerId) {
    flashBanner('ONLY THE HOST CAN CHANGE BOTS');
    return;
  }
  session.setBots(count);
}

function scoreTable(next: Snapshot): string {
  const rows = [...next.players].sort((a, b) => a.team - b.team || b.caps - a.caps || b.kills - a.kills);
  return `<table><thead><tr><th>Player</th><th>Class</th><th>K</th><th>D</th><th>Caps</th></tr></thead><tbody>${rows
    .map(
      (p) =>
        `<tr><td class="${p.team === 0 ? 'red' : 'blu'}">${escapeHtml(p.name)}${p.bot ? ' · bot' : ''}</td><td>${p.cls ? CLASSES[p.cls].name : '—'}</td><td>${p.kills}</td><td>${p.deaths}</td><td>${p.caps}</td></tr>`,
    )
    .join('')}</tbody></table>`;
}

function drawScoreboard(next: Snapshot): void {
  $('scoreboard').innerHTML = scoreTable(next);
  show('scoreboard', scoreHeld);
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] || c);
}

function drawMinimap(next: Snapshot, me: NetPlayer): void {
  const c = $('minimap') as HTMLCanvasElement;
  const g = c.getContext('2d');
  if (!g) return;
  const w = c.width;
  const h = c.height;
  g.clearRect(0, 0, w, h);
  g.fillStyle = '#1a140f';
  g.fillRect(0, 0, w, h);
  const sx = (x: number) => ((x + 20) / 40) * w;
  const sz = (z: number) => ((z + 44) / 88) * h;
  g.fillStyle = '#3a2a22';
  g.fillRect(sx(-16), sz(-40), sx(16) - sx(-16), sz(-16) - sz(-40));
  g.fillRect(sx(-16), sz(16), sx(16) - sx(-16), sz(40) - sz(16));
  g.fillStyle = '#1d4e5c';
  g.fillRect(sx(-16), sz(-15), sx(16) - sx(-16), sz(15) - sz(-15));
  g.fillStyle = '#8a6840';
  g.fillRect(sx(-4), sz(-16), sx(4) - sx(-4), sz(16) - sz(-16));
  for (const flag of next.flags) {
    g.fillStyle = flag.team === 0 ? '#ff6b5e' : '#7eabff';
    g.fillRect(sx(flag.x) - 3, sz(flag.z) - 3, 6, 6);
  }
  for (const p of next.players) {
    if (!p.alive) continue;
    const enemy = p.team !== me.team;
    if (enemy && p.carrying < 0) continue;
    g.fillStyle = p.id === me.id ? '#fff4d2' : p.team === 0 ? '#ff6b5e' : '#7eabff';
    g.beginPath();
    g.arc(sx(p.x), sz(p.z), p.id === me.id ? 4 : 3, 0, Math.PI * 2);
    g.fill();
  }
  g.save();
  g.translate(sx(me.x), sz(me.z));
  g.rotate(-me.yaw);
  g.fillStyle = '#fff4d2';
  g.beginPath();
  g.moveTo(0, -6);
  g.lineTo(4, 5);
  g.lineTo(-4, 5);
  g.fill();
  g.restore();
}

function aimCamera(x: number, y: number, z: number): void {
  if (!world) return;
  world.spectating = false;
  world.camera.up.set(0, 1, 0);
  world.camera.quaternion.identity();
  world.camera.position.set(x, y, z);
  world.camera.rotation.order = 'YXZ';
  world.camera.rotation.y = yaw + Math.PI;
  world.camera.rotation.x = pitch;
  world.camera.rotation.z = 0;
}

function frame(now: number): void {
  const dt = Math.min(0.05, (now - lastFrame) / 1000);
  lastFrame = now;
  if (world && session && snap) {
    const me = playerById(snap, session.playerId);
    if (me?.alive && me.cls && !classOpen) {
      acc += dt;
      while (acc >= 1 / 30) {
        acc -= 1 / 30;
        const input = sampleInput();
        history.push(input);
        if (history.length > 40) history.shift();
        applyPred(input, me.cls, 1 / 30);
        session.sendInput(input);
      }
      const eye = pred.y + (pred.crouch ? EYE_CROUCH : EYE_STAND);
      aimCamera(pred.x, eye, pred.z);
    } else if (!me?.cls || classOpen) {
      world.spectator(now / 1000);
    } else if (me && !me.alive) {
      aimCamera(me.x, me.y + 2.2, me.z);
    }
    world.sync(snap, session.playerId, dt);
    world.render(dt);
  }
  bannerTimer -= dt;
  if (bannerTimer <= 0) $('banner').classList.add('hidden');
  hitTimer -= dt;
  $('hitmarker').classList.toggle('hidden', hitTimer <= 0);
  hurtFlash = Math.max(0, hurtFlash - dt);
  ($('vignette') as HTMLElement).style.boxShadow = `inset 0 0 90px rgba(140, 10, 10, ${Math.min(0.75, hurtFlash * 2)})`;
  show('prompt', Boolean(session && !classOpen && !locked && !paused && snap && playerById(snap, session.playerId)?.cls));
  requestAnimationFrame(frame);
}

function lock(): void {
  audio.unlock();
  canvas.requestPointerLock();
}

function leaveMatch(): void {
  session?.close();
  session = null;
  snap = null;
  paused = false;
  classOpen = false;
  audio.stopMinigun();
  document.exitPointerLock();
  show('pause', false);
  show('hud', false);
  show('class-screen', false);
  show('end', false);
  show('lobby', true);
  status('');
}

($('name') as HTMLInputElement).value = localStorage.getItem('fortress_name') || '';
($('sens') as HTMLInputElement).value = String(sens);
buildClassCards();

$('team-pick').addEventListener('click', (ev) => {
  const btn = (ev.target as HTMLElement).closest('button');
  if (!btn) return;
  team = (btn.dataset.team as TeamChoice) || 'auto';
  for (const el of $('team-pick').querySelectorAll('button')) el.classList.toggle('on', el === btn);
});

$('quick').addEventListener('click', () => {
  audio.unlock();
  const name = playerName();
  void startOnline({ t: 'quick', name, team }).catch(() => {
    begin(new LocalSession(name, team, 4, onSnap));
    status('');
  });
});

$('show-create').addEventListener('click', () => {
  show('create-box', true);
  show('join-box', false);
});
$('show-join').addEventListener('click', () => {
  show('join-box', true);
  show('create-box', false);
});
$('create').addEventListener('click', () => {
  audio.unlock();
  const bots = Number(($('bots') as HTMLSelectElement).value);
  void startOnline({ t: 'create', name: playerName(), team, bots, publicRoom: false }).catch((err: Error) => status(err.message));
});
$('join').addEventListener('click', () => {
  audio.unlock();
  const code = ($('code') as HTMLInputElement).value.trim().toUpperCase();
  void startOnline({ t: 'join', name: playerName(), team, code }).catch((err: Error) => status(err.message));
});

$('deploy').addEventListener('click', () => {
  if (!picked || !session) return;
  session.sendClass(picked);
  wantedWeapon = 0;
  needSpawnLook = true;
  classOpen = false;
  show('class-screen', false);
  pitch = 0;
  lock();
});

$('resume').addEventListener('click', () => {
  paused = false;
  show('pause', false);
  lock();
});
$('mute').addEventListener('click', () => {
  audio.setMuted(!audio.muted);
  $('mute').textContent = audio.muted ? 'UNMUTE' : 'MUTE';
});
$('leave').addEventListener('click', leaveMatch);
for (const id of ['class-bots-count', 'pause-bots-count']) {
  $(id).addEventListener('change', () => {
    requestBots(Number(($(id) as HTMLSelectElement).value));
  });
}
$('class-bots-off').addEventListener('click', () => requestBots(0));
$('pause-bots-off').addEventListener('click', () => requestBots(0));
$('class-bots-on').addEventListener('click', () => requestBots(lastBotCount));
$('pause-bots-on').addEventListener('click', () => requestBots(lastBotCount));
$('copy-link').addEventListener('click', () => {
  if (!session || session.mode !== 'online') return;
  const url = `${location.origin}${location.pathname}?room=${session.code}`;
  void navigator.clipboard?.writeText(url);
  flashBanner('INVITE LINK COPIED');
});
$('sens').addEventListener('input', () => {
  sens = Number(($('sens') as HTMLInputElement).value);
  localStorage.setItem('fortress_sens', String(sens));
});

window.addEventListener('keydown', (ev) => {
  const key = ev.key.toLowerCase();
  keys.add(key);
  if (key === 'tab') {
    ev.preventDefault();
    scoreHeld = true;
  }
  if (key === '1' || key === '2' || key === '3') {
    const slot = Number(key) - 1;
    const me = snap && session ? playerById(snap, session.playerId) : undefined;
    if (me?.cls === 'engineer' && slot === 2) {
      keys.add('f');
    } else if (me?.cls && slot < CLASSES[me.cls].weapons.length) {
      wantedWeapon = slot;
    }
  }
  if (key === 'escape' && session) {
    paused = !paused;
    show('pause', paused);
    if (paused) document.exitPointerLock();
  }
  if (key === 'm' && session && !paused) {
    classOpen = !classOpen;
    show('class-screen', classOpen);
    if (classOpen) document.exitPointerLock();
    else lock();
  }
  if (key === 'n') {
    audio.setMuted(!audio.muted);
    $('mute').textContent = audio.muted ? 'UNMUTE' : 'MUTE';
  }
});
window.addEventListener('keyup', (ev) => {
  const key = ev.key.toLowerCase();
  keys.delete(key);
  if (key === '3') keys.delete('f');
  if (key === 'tab') scoreHeld = false;
});
window.addEventListener('mousedown', (ev) => {
  if (ev.button === 0) mouseFire = true;
  if (ev.button === 2) mouseAlt = true;
  if (session && !classOpen && !paused && !locked) lock();
});
window.addEventListener('mouseup', (ev) => {
  if (ev.button === 0) mouseFire = false;
  if (ev.button === 2) mouseAlt = false;
});
window.addEventListener('mousemove', (ev) => {
  if (!locked || paused || classOpen) return;
  yaw -= ev.movementX * sens;
  pitch -= ev.movementY * sens;
  pitch = Math.max(-1.45, Math.min(1.45, pitch));
});
window.addEventListener('wheel', (ev) => {
  if (!session || !snap || classOpen || paused) return;
  const me = playerById(snap, session.playerId);
  if (!me?.cls) return;
  const count = CLASSES[me.cls].weapons.length;
  wantedWeapon = (wantedWeapon + (ev.deltaY > 0 ? 1 : -1) + count) % count;
});
window.addEventListener('contextmenu', (ev) => ev.preventDefault());
document.addEventListener('pointerlockchange', () => {
  locked = document.pointerLockElement === canvas;
});

const roomParam = new URLSearchParams(location.search).get('room');
if (roomParam) {
  ($('code') as HTMLInputElement).value = roomParam.toUpperCase();
  show('join-box', true);
  status(`Invite to room ${roomParam.toUpperCase()}. Enter a callsign and join.`);
}

canvas.style.visibility = 'hidden';
requestAnimationFrame(frame);
