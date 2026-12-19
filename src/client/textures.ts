import * as THREE from 'three';
import type { Mat } from '../shared/map.js';

function canvas(size = 256): { c: HTMLCanvasElement; g: CanvasRenderingContext2D } {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const g = c.getContext('2d');
  if (!g) throw new Error('canvas');
  return { c, g };
}

function noise(g: CanvasRenderingContext2D, size: number, alpha: number, color: string): void {
  const img = g.getImageData(0, 0, size, size);
  for (let i = 0; i < img.data.length; i += 4) {
    const n = (Math.random() - 0.5) * alpha;
    img.data[i] = Math.max(0, Math.min(255, img.data[i] + n));
    img.data[i + 1] = Math.max(0, Math.min(255, img.data[i + 1] + n));
    img.data[i + 2] = Math.max(0, Math.min(255, img.data[i + 2] + n));
  }
  g.putImageData(img, 0, 0);
  void color;
}

function brick(base: string, mortar: string, tint: string): HTMLCanvasElement {
  const { c, g } = canvas();
  g.fillStyle = mortar;
  g.fillRect(0, 0, 256, 256);
  const bh = 28;
  const bw = 62;
  for (let y = 0, row = 0; y < 256; y += bh, row++) {
    const off = row % 2 === 0 ? 0 : bw / 2;
    for (let x = -bw; x < 256; x += bw) {
      g.fillStyle = base;
      g.fillRect(x + off + 2, y + 2, bw - 4, bh - 4);
      g.fillStyle = tint;
      g.globalAlpha = 0.18;
      g.fillRect(x + off + 2, y + 2, bw - 4, 6);
      g.globalAlpha = 1;
    }
  }
  noise(g, 256, 18, base);
  return c;
}

function wood(): HTMLCanvasElement {
  const { c, g } = canvas();
  g.fillStyle = '#8a5a32';
  g.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 32) {
    g.fillStyle = y % 64 === 0 ? '#7a4c28' : '#946338';
    g.fillRect(0, y, 256, 30);
    g.strokeStyle = 'rgba(40, 22, 10, 0.45)';
    g.beginPath();
    g.moveTo(0, y + 30);
    g.lineTo(256, y + 30);
    g.stroke();
    for (let i = 0; i < 8; i++) {
      g.strokeStyle = `rgba(60, 32, 14, ${0.08 + Math.random() * 0.12})`;
      g.beginPath();
      const yy = y + 4 + Math.random() * 22;
      g.moveTo(0, yy);
      g.bezierCurveTo(80, yy + 3, 160, yy - 3, 256, yy + 1);
      g.stroke();
    }
  }
  noise(g, 256, 12, '#000');
  return c;
}

function metal(): HTMLCanvasElement {
  const { c, g } = canvas();
  g.fillStyle = '#8d9094';
  g.fillRect(0, 0, 256, 256);
  for (let x = 0; x < 256; x += 16) {
    const grd = g.createLinearGradient(x, 0, x + 16, 0);
    grd.addColorStop(0, '#6e7276');
    grd.addColorStop(0.45, '#b7bcc0');
    grd.addColorStop(1, '#5c6064');
    g.fillStyle = grd;
    g.fillRect(x, 0, 16, 256);
  }
  noise(g, 256, 10, '#000');
  return c;
}

function concrete(dark: boolean): HTMLCanvasElement {
  const { c, g } = canvas();
  g.fillStyle = dark ? '#5c5a55' : '#8d8a82';
  g.fillRect(0, 0, 256, 256);
  noise(g, 256, 28, '#000');
  g.strokeStyle = 'rgba(30,30,28,0.25)';
  for (let i = 0; i < 6; i++) {
    g.strokeRect(8 + i * 40, 8, 36, 240);
  }
  return c;
}

function water(): HTMLCanvasElement {
  const { c, g } = canvas(256);
  const grd = g.createLinearGradient(0, 0, 256, 256);
  grd.addColorStop(0, '#1d6f86');
  grd.addColorStop(0.5, '#15586c');
  grd.addColorStop(1, '#2488a0');
  g.fillStyle = grd;
  g.fillRect(0, 0, 256, 256);
  g.strokeStyle = 'rgba(210, 245, 255, 0.28)';
  for (let i = 0; i < 18; i++) {
    g.beginPath();
    const y = i * 16;
    g.moveTo(0, y);
    for (let x = 0; x <= 256; x += 16) g.lineTo(x, y + Math.sin(x * 0.08 + i) * 4);
    g.stroke();
  }
  return c;
}

function stripe(color: string): HTMLCanvasElement {
  const { c, g } = canvas(128);
  g.fillStyle = color;
  g.fillRect(0, 0, 128, 128);
  g.fillStyle = 'rgba(255,255,255,0.18)';
  g.fillRect(0, 48, 128, 10);
  g.fillRect(0, 70, 128, 4);
  return c;
}

function hazard(): HTMLCanvasElement {
  const { c, g } = canvas(128);
  g.fillStyle = '#1a1a1a';
  g.fillRect(0, 0, 128, 128);
  g.fillStyle = '#e0b03a';
  for (let i = -128; i < 256; i += 28) {
    g.beginPath();
    g.moveTo(i, 0);
    g.lineTo(i + 14, 0);
    g.lineTo(i + 14 - 128, 128);
    g.lineTo(i - 128, 128);
    g.fill();
  }
  return c;
}

function sign(text: string, bg: string, fg: string): HTMLCanvasElement {
  const { c, g } = canvas(256);
  g.fillStyle = bg;
  g.fillRect(0, 0, 256, 256);
  g.strokeStyle = fg;
  g.lineWidth = 10;
  g.strokeRect(12, 12, 232, 232);
  g.fillStyle = fg;
  g.font = 'bold 42px sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const lines = text.split(' ');
  lines.forEach((line, i) => g.fillText(line, 128, 128 + (i - (lines.length - 1) / 2) * 48));
  return c;
}

function banner(label: string, color: string): HTMLCanvasElement {
  const { c, g } = canvas(256);
  g.fillStyle = color;
  g.fillRect(0, 0, 256, 256);
  g.fillStyle = 'rgba(0,0,0,0.25)';
  g.fillRect(0, 0, 256, 28);
  g.fillRect(0, 228, 256, 28);
  g.fillStyle = '#f4efe4';
  g.font = 'bold 64px sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(label, 128, 128);
  return c;
}

function tex(c: HTMLCanvasElement, repeat = true): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  t.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

export interface MatPack {
  materials: Record<Mat, THREE.MeshStandardMaterial>;
  waterMap: THREE.CanvasTexture;
}

export function createMaterials(): MatPack {
  const maps: Record<string, THREE.CanvasTexture> = {
    brick: tex(brick('#8d4a3a', '#5c4036', '#c47a62')),
    brickRed: tex(brick('#9a4034', '#5a322c', '#d07058')),
    brickBlu: tex(brick('#3d5678', '#2a384c', '#6d8cb0')),
    wood: tex(wood()),
    woodDark: tex(wood()),
    metal: tex(metal()),
    concrete: tex(concrete(false)),
    concreteDark: tex(concrete(true)),
    trimRed: tex(stripe('#b4332c'), false),
    trimBlu: tex(stripe('#2d62c4'), false),
    hazard: tex(hazard()),
    water: tex(water()),
    bannerRed: tex(banner('RED', '#9d2e28'), false),
    bannerBlu: tex(banner('BLU', '#2458b0'), false),
    signResupply: tex(sign('RESUPPLY', '#1d2420', '#d7f0c8'), false),
    signIntel: tex(sign('INTEL', '#241c14', '#f0d7a2'), false),
    signCapture: tex(sign('CAPTURE', '#1a1a1a', '#f2c14e'), false),
    signSewer: tex(sign('DRAIN', '#1a2428', '#9fd0dc'), false),
    sand: tex(concrete(false)),
  };

  const make = (map: THREE.CanvasTexture, extras: THREE.MeshStandardMaterialParameters = {}) =>
    new THREE.MeshStandardMaterial({ map, roughness: 0.86, metalness: 0.04, ...extras });

  const materials = {
    brick: make(maps.brick),
    brickRed: make(maps.brickRed),
    brickBlu: make(maps.brickBlu),
    wood: make(maps.wood, { roughness: 0.78 }),
    woodDark: make(maps.woodDark, { color: '#c8b39a', roughness: 0.8 }),
    metal: make(maps.metal, { roughness: 0.42, metalness: 0.55 }),
    concrete: make(maps.concrete),
    concreteDark: make(maps.concreteDark),
    trimRed: make(maps.trimRed, { roughness: 0.6 }),
    trimBlu: make(maps.trimBlu, { roughness: 0.6 }),
    hazard: make(maps.hazard, { roughness: 0.7 }),
    water: make(maps.water, { transparent: true, opacity: 0.72, roughness: 0.18, metalness: 0.2 }),
    bannerRed: make(maps.bannerRed, { roughness: 0.7 }),
    bannerBlu: make(maps.bannerBlu, { roughness: 0.7 }),
    signResupply: make(maps.signResupply, { roughness: 0.55 }),
    signIntel: make(maps.signIntel, { roughness: 0.55 }),
    signCapture: make(maps.signCapture, { roughness: 0.55 }),
    signSewer: make(maps.signSewer, { roughness: 0.55 }),
    emissiveRed: new THREE.MeshStandardMaterial({ color: '#ff5a48', emissive: '#ff3b2a', emissiveIntensity: 1.4, roughness: 0.4 }),
    emissiveBlu: new THREE.MeshStandardMaterial({ color: '#5aa0ff', emissive: '#2f78ff', emissiveIntensity: 1.4, roughness: 0.4 }),
    sand: make(maps.sand, { color: '#c2b08a' }),
  } as Record<Mat, THREE.MeshStandardMaterial>;

  for (const [key, mat] of Object.entries(materials)) {
    if (key === 'water' || key.startsWith('emissive') || key.startsWith('sign') || key.startsWith('banner')) continue;
    applyTriplanar(mat, key.includes('brick') ? 0.55 : key.includes('wood') ? 0.45 : 0.35);
  }

  return { materials, waterMap: maps.water };
}

function applyTriplanar(mat: THREE.MeshStandardMaterial, scale: number): void {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uScale = { value: scale };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;\nvarying vec3 vWNrm;')
      .replace(
        '#include <worldpos_vertex>',
        '#include <worldpos_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvWNrm = normalize(mat3(modelMatrix) * objectNormal);',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;\nvarying vec3 vWNrm;\nuniform float uScale;')
      .replace(
        '#include <map_fragment>',
        `vec3 bw = pow(abs(vWNrm), vec3(3.0));
         bw /= max(0.0001, bw.x + bw.y + bw.z);
         vec4 cx = texture2D(map, vWPos.zy * uScale);
         vec4 cy = texture2D(map, vWPos.xz * uScale);
         vec4 cz = texture2D(map, vWPos.xy * uScale);
         vec4 sampledDiffuseColor = cx * bw.x + cy * bw.y + cz * bw.z;
         diffuseColor *= sampledDiffuseColor;`,
      );
  };
  mat.customProgramCacheKey = () => `triplanar-${scale}`;
}
