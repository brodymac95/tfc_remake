import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { getMap, type Mat } from '../shared/map.js';
import type { ClassId, NetPlayer, Snapshot } from '../shared/types.js';
import { createMaterials } from './textures.js';

interface Actor {
  root: THREE.Group;
  body: THREE.Mesh;
  head: THREE.Mesh;
}

interface Puff {
  mesh: THREE.Mesh;
  life: number;
  max: number;
  grow: number;
}

export class WorldRenderer {
  readonly renderer: THREE.WebGLRenderer;
  readonly camera: THREE.PerspectiveCamera;
  readonly scene = new THREE.Scene();
  private actors = new Map<number, Actor>();
  private flags = new Map<number, THREE.Group>();
  private sentries = new Map<number, THREE.Group>();
  private shots = new Map<number, THREE.Object3D>();
  private puffs: Puff[] = [];
  private tracers: Array<{ line: THREE.Line; life: number }> = [];
  private water: THREE.Mesh;
  private waterMap: THREE.Texture;
  private view = new THREE.Group();
  private flash: THREE.PointLight;
  private pads: THREE.Group[] = [];
  private clock = 0;
  private muzzle = 0;
  spectating = false;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.6));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.05, 420);
    this.scene.fog = new THREE.Fog('#b7c4c8', 42, 120);
    this.scene.background = new THREE.Color('#8eafc8');

    const hemi = new THREE.HemisphereLight('#c5daf0', '#6a5844', 0.72);
    this.scene.add(hemi);
    const sun = new THREE.DirectionalLight('#fff1d6', 2.4);
    sun.position.set(36, 64, 18);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.near = 4;
    sun.shadow.camera.far = 160;
    sun.shadow.camera.left = -55;
    sun.shadow.camera.right = 55;
    sun.shadow.camera.top = 55;
    sun.shadow.camera.bottom = -55;
    sun.shadow.bias = -0.00035;
    this.scene.add(sun);

    const pack = createMaterials();
    this.waterMap = pack.waterMap;
    this.buildMap(pack.materials);
    this.water = this.makeWater();
    this.scene.add(this.water);
    this.addSky();
    this.addPads();

    const map = getMap();
    for (const light of map.lights) {
      const p = new THREE.PointLight(light.color, light.intensity, light.distance, 1.6);
      p.position.set(light.x, light.y, light.z);
      this.scene.add(p);
    }

    this.flash = new THREE.PointLight('#ffd7a1', 0, 6, 2);
    this.camera.add(this.flash);
    this.flash.position.set(0.2, -0.15, -0.6);
    this.scene.add(this.camera);
    this.camera.add(this.view);
    this.setViewmodel('scout', 0);

    window.addEventListener('resize', () => this.resize());
  }

  resize(): void {
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(window.innerWidth, window.innerHeight);
  }

  setViewmodel(cls: ClassId, weapon: number): void {
    while (this.view.children.length) this.view.remove(this.view.children[0]);
    const gun = new THREE.Group();
    const dark = new THREE.MeshStandardMaterial({ color: '#2a2c2e', roughness: 0.45, metalness: 0.4 });
    const wood = new THREE.MeshStandardMaterial({ color: '#6b4226', roughness: 0.7 });
    const add = (w: number, h: number, d: number, mat: THREE.Material, x: number, y: number, z: number) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      m.position.set(x, y, z);
      gun.add(m);
    };
    if (cls === 'scout' && weapon === 2) {
      add(0.05, 0.05, 0.7, dark, 0.22, -0.18, -0.45);
    } else if (cls === 'soldier' && weapon === 0) {
      add(0.12, 0.12, 0.85, dark, 0.24, -0.2, -0.55);
      add(0.16, 0.16, 0.18, wood, 0.24, -0.2, -0.2);
    } else if (cls === 'heavy' && weapon === 0) {
      add(0.18, 0.16, 0.7, dark, 0.26, -0.22, -0.5);
      add(0.08, 0.08, 0.45, dark, 0.26, -0.16, -0.85);
    } else if (cls === 'sniper' && weapon === 0) {
      add(0.06, 0.06, 1.15, dark, 0.22, -0.16, -0.7);
      add(0.08, 0.08, 0.16, dark, 0.22, -0.08, -0.35);
    } else if (cls === 'medic' && weapon === 1) {
      const kit = new THREE.MeshStandardMaterial({ color: '#f2f2f0', roughness: 0.5 });
      add(0.22, 0.16, 0.28, kit, 0.24, -0.2, -0.4);
    } else if ((cls === 'scout' || cls === 'soldier' || cls === 'heavy' || cls === 'engineer') && weapon === (cls === 'scout' ? 0 : cls === 'engineer' ? 0 : 1)) {
      add(0.1, 0.1, 0.55, dark, 0.24, -0.2, -0.42);
      add(0.08, 0.12, 0.22, wood, 0.24, -0.24, -0.18);
    } else {
      add(0.08, 0.1, 0.48, dark, 0.24, -0.2, -0.4);
    }
    gun.position.set(0.05, -0.02, 0);
    this.view.add(gun);
  }

  kickFlash(): void {
    this.muzzle = 0.05;
  }

  burst(x: number, y: number, z: number, color: string, count: number, grow: number): void {
    for (let i = 0; i < count; i++) {
      const mesh = new THREE.Mesh(
        new THREE.SphereGeometry(0.18 + Math.random() * 0.2, 6, 6),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85, depthWrite: false }),
      );
      mesh.position.set(x + (Math.random() - 0.5) * 0.4, y + (Math.random() - 0.5) * 0.4, z + (Math.random() - 0.5) * 0.4);
      this.scene.add(mesh);
      this.puffs.push({ mesh, life: 0.45 + Math.random() * 0.25, max: 0.6, grow });
    }
  }

  tracer(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, color: string): void {
    const geo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x1, y1, z1)]);
    const line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.9 }));
    this.scene.add(line);
    this.tracers.push({ line, life: 0.06 });
  }

  sync(snap: Snapshot, selfId: number, dt: number): void {
    this.clock += dt;
    const seen = new Set<number>();
    for (const p of snap.players) {
      seen.add(p.id);
      let actor = this.actors.get(p.id);
      if (!actor) {
        actor = makeActor(p.team);
        this.actors.set(p.id, actor);
        this.scene.add(actor.root);
      }
      const local = p.id === selfId;
      actor.root.visible = p.alive && !local && Boolean(p.cls);
      actor.root.position.set(p.x, p.y, p.z);
      actor.root.rotation.y = p.yaw;
      actor.body.scale.y = p.crouch ? 0.72 : 1;
      actor.head.position.y = p.crouch ? 1.05 : 1.48;
      const carrying = p.carrying >= 0;
      let beacon = actor.root.getObjectByName('carry');
      if (carrying && !beacon) {
        beacon = new THREE.Mesh(
          new THREE.CylinderGeometry(0.05, 0.05, 1.4, 6),
          new THREE.MeshBasicMaterial({ color: p.carrying === 0 ? '#ff5a45' : '#4d8dff' }),
        );
        beacon.name = 'carry';
        beacon.position.set(0, 2.3, 0);
        actor.root.add(beacon);
      } else if (!carrying && beacon) {
        actor.root.remove(beacon);
      }
    }
    for (const [id, actor] of this.actors) {
      if (!seen.has(id)) {
        this.scene.remove(actor.root);
        this.actors.delete(id);
      }
    }

    for (const flag of snap.flags) {
      let group = this.flags.get(flag.team);
      if (!group) {
        group = makeFlag(flag.team);
        this.flags.set(flag.team, group);
        this.scene.add(group);
      }
      group.position.set(flag.x, flag.y, flag.z);
      group.visible = true;
      const banner = group.children[1];
      if (banner) banner.rotation.y = Math.sin(this.clock * 3 + flag.team) * 0.25;
    }

    const liveSentries = new Set<number>();
    for (const s of snap.sentries) {
      liveSentries.add(s.id);
      let g = this.sentries.get(s.id);
      if (!g) {
        g = makeSentry(s.team);
        this.sentries.set(s.id, g);
        this.scene.add(g);
      }
      g.position.set(s.x, s.y, s.z);
      g.rotation.y = s.yaw;
      g.scale.setScalar(s.building > 0 ? 0.7 : 1);
    }
    for (const [id, g] of this.sentries) {
      if (!liveSentries.has(id)) {
        this.scene.remove(g);
        this.sentries.delete(id);
      }
    }

    const liveShots = new Set<number>();
    for (const shot of snap.projectiles) {
      liveShots.add(shot.id);
      let obj = this.shots.get(shot.id);
      if (!obj) {
        obj = shot.kind === 'rocket' ? makeRocket() : makeNail();
        this.shots.set(shot.id, obj);
        this.scene.add(obj);
      }
      obj.position.set(shot.x, shot.y, shot.z);
      obj.lookAt(shot.x + shot.vx, shot.y + shot.vy, shot.z + shot.vz);
      if (shot.kind === 'rocket' && Math.random() < 0.6) this.burst(shot.x, shot.y, shot.z, '#cfc6b8', 1, 1.8);
    }
    for (const [id, obj] of this.shots) {
      if (!liveShots.has(id)) {
        this.scene.remove(obj);
        this.shots.delete(id);
      }
    }

    for (const pad of this.pads) {
      pad.rotation.y += dt * 0.8;
      const beam = pad.children[1] as THREE.Mesh;
      if (beam) beam.scale.y = 1 + Math.sin(this.clock * 3) * 0.04;
    }

    this.waterMap.offset.x = this.clock * 0.03;
    this.waterMap.offset.y = this.clock * 0.02;
  }

  render(dt: number): void {
    this.muzzle = Math.max(0, this.muzzle - dt);
    this.flash.intensity = this.muzzle > 0 ? 8 : 0;
    this.view.visible = !this.spectating && this.camera.fov > 40;
    this.view.position.y = Math.sin(this.clock * 9) * 0.008;
    for (let i = this.puffs.length - 1; i >= 0; i--) {
      const p = this.puffs[i];
      p.life -= dt;
      p.mesh.scale.addScalar(dt * p.grow);
      const mat = p.mesh.material as THREE.MeshBasicMaterial;
      mat.opacity = Math.max(0, p.life / p.max);
      if (p.life <= 0) {
        this.scene.remove(p.mesh);
        this.puffs.splice(i, 1);
      }
    }
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const t = this.tracers[i];
      t.life -= dt;
      if (t.life <= 0) {
        this.scene.remove(t.line);
        this.tracers.splice(i, 1);
      }
    }
    this.renderer.render(this.scene, this.camera);
  }

  spectator(time: number): void {
    this.spectating = true;
    const a = time * 0.08;
    this.camera.fov = 60;
    this.camera.up.set(0, 1, 0);
    this.camera.updateProjectionMatrix();
    this.camera.position.set(Math.sin(a) * 18.2, 16.6, Math.cos(a) * 42.4);
    this.camera.lookAt(0, 3.5, 0);
    this.view.visible = false;
  }

  private buildMap(materials: Record<Mat, THREE.MeshStandardMaterial>): void {
    const map = getMap();
    const buckets = new Map<Mat, THREE.BufferGeometry[]>();
    for (const block of map.blocks) {
      if (block.mat === 'water') continue;
      const w = block.maxX - block.minX;
      const h = block.maxY - block.minY;
      const d = block.maxZ - block.minZ;
      const geo = new THREE.BoxGeometry(w, h, d);
      geo.translate((block.minX + block.maxX) / 2, (block.minY + block.maxY) / 2, (block.minZ + block.maxZ) / 2);
      const list = buckets.get(block.mat) ?? [];
      list.push(geo);
      buckets.set(block.mat, list);
    }
    for (const [mat, geos] of buckets) {
      const merged = mergeGeometries(geos, false);
      if (!merged) continue;
      const mesh = new THREE.Mesh(merged, materials[mat]);
      mesh.castShadow = mat !== 'hazard' && !mat.startsWith('sign') && !mat.startsWith('banner');
      mesh.receiveShadow = true;
      this.scene.add(mesh);
      for (const g of geos) g.dispose();
    }
  }

  private makeWater(): THREE.Mesh {
    const geo = new THREE.PlaneGeometry(20.2, 31.2, 1, 1);
    const mat = new THREE.MeshStandardMaterial({
      map: this.waterMap,
      color: '#7ec8d8',
      transparent: true,
      opacity: 0.78,
      roughness: 0.12,
      metalness: 0.15,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(0, -0.35, 0);
    return mesh;
  }

  private addSky(): void {
    const sky = new THREE.Mesh(
      new THREE.SphereGeometry(380, 24, 16),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        uniforms: {
          top: { value: new THREE.Color('#6ea4d4') },
          hor: { value: new THREE.Color('#d5c4a4') },
          bot: { value: new THREE.Color('#8a7864') },
        },
        vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: `varying vec3 vP; uniform vec3 top; uniform vec3 hor; uniform vec3 bot;
          void main(){
            float h = normalize(vP).y;
            vec3 col = mix(hor, top, smoothstep(0.0, 0.55, h));
            col = mix(bot, col, smoothstep(-0.2, 0.04, h));
            gl_FragColor = vec4(col, 1.0);
          }`,
      }),
    );
    this.scene.add(sky);
  }

  private addPads(): void {
    const map = getMap();
    for (const zone of map.zones.filter((z) => z.kind === 'capture')) {
      const g = new THREE.Group();
      const color = zone.team === 0 ? '#ff5a45' : '#4d8dff';
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(2.3, 0.08, 8, 28),
        new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 1.6 }),
      );
      ring.rotation.x = Math.PI / 2;
      const beam = new THREE.Mesh(
        new THREE.CylinderGeometry(0.18, 0.55, 7, 10, 1, true),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide }),
      );
      beam.position.y = 3.5;
      g.add(ring, beam);
      g.position.set((zone.minX + zone.maxX) / 2, 8.08, (zone.minZ + zone.maxZ) / 2);
      this.scene.add(g);
      this.pads.push(g);
    }
  }
}

function makeActor(team: number): Actor {
  const root = new THREE.Group();
  const cloth = new THREE.MeshStandardMaterial({ color: team === 0 ? '#b4332c' : '#2f62c4', roughness: 0.7 });
  const skin = new THREE.MeshStandardMaterial({ color: '#d7b08a', roughness: 0.65 });
  const dark = new THREE.MeshStandardMaterial({ color: '#2c2a28', roughness: 0.6 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.85, 0.38), cloth);
  body.position.y = 0.95;
  body.castShadow = true;
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.36, 0.36), skin);
  head.position.y = 1.48;
  head.castShadow = true;
  const legL = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.55, 0.22), dark);
  const legR = legL.clone();
  legL.position.set(-0.16, 0.28, 0);
  legR.position.set(0.16, 0.28, 0);
  const gun = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.55), dark);
  gun.position.set(0.28, 1.05, 0.28);
  root.add(body, head, legL, legR, gun);
  return { root, body, head };
}

function makeFlag(team: number): THREE.Group {
  const g = new THREE.Group();
  const pole = new THREE.Mesh(
    new THREE.CylinderGeometry(0.04, 0.04, 2.1, 6),
    new THREE.MeshStandardMaterial({ color: '#d8d2c4', metalness: 0.4, roughness: 0.4 }),
  );
  pole.position.y = 1.05;
  const cloth = new THREE.Mesh(
    new THREE.PlaneGeometry(0.9, 0.55),
    new THREE.MeshStandardMaterial({ color: team === 0 ? '#d6453a' : '#3d78e0', side: THREE.DoubleSide, roughness: 0.6 }),
  );
  cloth.position.set(0.48, 1.7, 0);
  g.add(pole, cloth);
  return g;
}

function makeSentry(team: number): THREE.Group {
  const g = new THREE.Group();
  const metal = new THREE.MeshStandardMaterial({ color: '#6d7176', metalness: 0.5, roughness: 0.4 });
  const teamMat = new THREE.MeshStandardMaterial({ color: team === 0 ? '#b4332c' : '#2f62c4' });
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.48, 0.28, 8), metal);
  base.position.y = 0.14;
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.32, 0.5), teamMat);
  head.position.y = 0.72;
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.55, 6), metal);
  barrel.rotation.x = Math.PI / 2;
  barrel.position.set(0, 0.72, 0.4);
  g.add(base, head, barrel);
  return g;
}

function makeRocket(): THREE.Object3D {
  const m = new THREE.Mesh(
    new THREE.CylinderGeometry(0.07, 0.09, 0.42, 6),
    new THREE.MeshStandardMaterial({ color: '#c4b49a', roughness: 0.5 }),
  );
  m.rotation.x = Math.PI / 2;
  return m;
}

function makeNail(): THREE.Object3D {
  return new THREE.Mesh(
    new THREE.SphereGeometry(0.05, 5, 5),
    new THREE.MeshBasicMaterial({ color: '#f0e2b0' }),
  );
}

export function playerById(snap: Snapshot, id: number): NetPlayer | undefined {
  return snap.players.find((p) => p.id === id);
}
