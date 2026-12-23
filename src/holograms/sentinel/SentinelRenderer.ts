import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { MeshSurfaceSampler } from 'three/examples/jsm/math/MeshSurfaceSampler.js';
import { mergeVertices, mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { HologramProfile, PerformanceProfile } from '../../utils/hologramSettings';
import { DEFAULT_HOLOGRAM_PROFILES } from '../../utils/hologramSettings';
import {
  BODY_VS,
  CONTOUR_FS,
  CONTOUR_VS,
  DEPTH_FS,
  DEPTH_VS,
  DISPERSION_FS,
  DISPERSION_VS,
  DUST_FS,
  DUST_VS,
  EDGE_FS,
  EDGE_VS,
  FILL_FS,
  FOG_FS,
  FOG_VS,
  GLOW_FS,
  GLOW_VS,
  MTN_FS,
  MTN_VS,
  RADAR_DOT_FS,
  RADAR_DOT_VS,
  RING_FS,
  RING_VS,
  RIVER_FS,
  RIVER_VS,
  SYNAPSE_FS,
  WAVE_FS,
  makeSynapseVS,
} from './SentinelShaders';
import type {
  SentinelControllerAPI,
  SentinelState,
  SentinelStats,
} from './SentinelTypes';

const BURSTS = 10;
const STATES: SentinelState[] = [
  'idle',
  'listening',
  'thinking',
  'speaking',
  'interrupted',
  'muted',
  'offline',
];
const ALIAS: Record<string, SentinelState> = {
  listen: 'listening',
  think: 'thinking',
  speak: 'speaking',
  talk: 'speaking',
  talking: 'speaking',
  rest: 'idle',
  standby: 'idle',
  mute: 'muted',
  disconnect: 'offline',
};

function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

function catmull(xs: number[], ys: number[], x: number): number {
  let i = 0;
  while (i < xs.length - 2 && x < xs[i + 1]) i++;
  const t = clamp((x - xs[i]) / (xs[i + 1] - xs[i]), 0, 1);
  const p0 = ys[Math.max(0, i - 1)];
  const p1 = ys[i];
  const p2 = ys[i + 1];
  const p3 = ys[Math.min(ys.length - 1, i + 2)];
  return (
    0.5 *
    (2 * p1 +
      (-p0 + p2) * t +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t +
      (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t)
  );
}

class Spring {
  x = 0;
  v = 0;
  target = 0;
  w: number;
  constructor(w: number) {
    this.w = w;
  }
  step(dt: number) {
    const a = this.w * this.w * (this.target - this.x) - 2 * this.w * this.v;
    this.v += a * dt;
    this.x += this.v * dt;
  }
}

const BODY_OUTLINE = {
  Y: [
    -0.85, -0.95, -1.05, -1.2, -1.32, -1.42, -1.52, -1.62, -1.76, -1.87, -2.0,
    -2.16, -2.37, -2.57, -2.84, -3.12, -4.7,
  ],
  W: [
    0.5, 0.45, 0.4, 0.42, 0.44, 0.5, 0.6, 0.75, 1.09, 1.5, 1.84, 2.04, 2.18,
    2.27, 2.31, 2.38, 2.45,
  ],
};

function detectSoftwareGl(gl: WebGLRenderingContext | WebGL2RenderingContext): {
  rendererName: string;
  isSoftwareGl: boolean;
} {
  let rendererName = '';
  try {
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    if (ext) {
      rendererName = String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '');
    }
    if (!rendererName) {
      rendererName = String(gl.getParameter(gl.RENDERER) || '');
    }
  } catch {
    rendererName = 'Unknown WebGL';
  }
  const lower = rendererName.toLowerCase();
  const isSoftwareGl =
    lower.includes('swiftshader') ||
    lower.includes('llvmpipe') ||
    lower.includes('software');
  return { rendererName, isSoftwareGl };
}

/**
 * Self-contained Three.js Sentinel Humanoid Hologram renderer.
 * Runs 100% offline using the exact procedural bust (buildHead / buildNeck / buildTorso),
 * topographic contour beads, neural synapses, throat veins, listening radar, and ridged mountains.
 */
export function createSentinelRenderer(
  container: HTMLElement,
  initialProfile: HologramProfile = DEFAULT_HOLOGRAM_PROFILES.sentinel_humanoid,
  initialQuality: PerformanceProfile = 'auto'
): SentinelControllerAPI {
  let profile: HologramProfile = { ...initialProfile };
  let quality: PerformanceProfile = initialQuality;

  // Create isolated canvas
  const canvas = document.createElement('canvas');
  canvas.style.width = '100%';
  canvas.style.height = '100%';
  canvas.style.display = 'block';
  canvas.style.touchAction = 'none';
  container.innerHTML = '';
  container.appendChild(canvas);

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: false,
    powerPreference: 'high-performance',
    alpha: false,
  });
  renderer.setClearColor(0x030102, 1);

  const gl = renderer.getContext();
  const glInfo = detectSoftwareGl(gl);
  const webglVersion = gl instanceof WebGL2RenderingContext ? 'WebGL 2' : 'WebGL 1';

  const getTier = () => {
    if (quality === 'battery') return 'low';
    if (quality === 'ultra') return 'ultra';
    if (quality === 'high') return 'high';
    if (quality === 'balanced') return 'balanced';
    // Auto tier based on hardware vs software renderer
    return glInfo.isSoftwareGl ? 'low' : 'balanced';
  };

  let tier = getTier();
  const pixelRatioForTier = (t: string) =>
    t === 'low' ? 1 : t === 'ultra' ? Math.min(window.devicePixelRatio || 1, 2) : Math.min(window.devicePixelRatio || 1, 1.5);

  renderer.setPixelRatio(pixelRatioForTier(tier));

  const scene = new THREE.Scene();

  const makeBgTexture = (colorMode: HologramProfile['colorMode']) => {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 512;
    const g = c.getContext('2d')!;
    const r = g.createRadialGradient(256, 200, 20, 256, 256, 400);
    if (colorMode === 'cyan') {
      r.addColorStop(0, '#042a3d');
      r.addColorStop(0.5, '#021520');
      r.addColorStop(1, '#010508');
    } else {
      r.addColorStop(0, '#4a0a16');
      r.addColorStop(0.5, '#2a050e');
      r.addColorStop(1, '#070102');
    }
    g.fillStyle = r;
    g.fillRect(0, 0, 512, 512);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  let bgTexture = makeBgTexture(profile.colorMode);
  scene.background = bgTexture;

  const initW = Math.max(container.clientWidth || 360, 1);
  const initH = Math.max(container.clientHeight || 520, 1);
  const camera = new THREE.PerspectiveCamera(32, initW / initH, 0.1, 100);
  const camTarget = new THREE.Vector3(0, -0.6, 0);
  const camBase = new THREE.Vector3(0, -0.55, profile.cameraDistance || 8.2);
  camera.position.copy(camBase);
  camera.lookAt(camTarget);

  // Post-processing composer with UnrealBloomPass
  const useComposer = !glInfo.isSoftwareGl;
  let composer: EffectComposer | null = null;
  let bloomPass: UnrealBloomPass | null = null;
  if (useComposer) {
    composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));
    bloomPass = new UnrealBloomPass(
      new THREE.Vector2(initW, initH),
      profile.bloomStrength,
      0.5,
      0.26
    );
    composer.addPass(bloomPass);
    composer.addPass(new OutputPass());
  }

  // Color palette (supports Original Crimson/Gold & Ultron Cyan)
  const C = {
    deep: new THREE.Color('#9E001C'),
    bright: new THREE.Color('#FF1E38'),
    crimson: new THREE.Color('#B0101E'),
    white: new THREE.Color('#FFF6CC'),
    amber: new THREE.Color('#FFA500'),
    orange: new THREE.Color('#FF3B00'),
    gold: new THREE.Color('#FFB52E'),
  };

  const applyPalette = (colorMode: HologramProfile['colorMode']) => {
    if (colorMode === 'cyan') {
      C.deep.set('#005B8C');
      C.bright.set('#00E5FF');
      C.crimson.set('#008CFF');
      C.white.set('#E8FAFF');
      C.amber.set('#4FF2FF');
      C.orange.set('#00B8FF');
      C.gold.set('#7DF9FF');
      renderer.setClearColor(0x010408, 1);
    } else {
      C.deep.set('#9E001C');
      C.bright.set('#FF1E38');
      C.crimson.set('#B0101E');
      C.white.set('#FFF6CC');
      C.amber.set('#FFA500');
      C.orange.set('#FF3B00');
      C.gold.set('#FFB52E');
      renderer.setClearColor(0x030102, 1);
    }
    const nextBg = makeBgTexture(colorMode);
    scene.background = nextBg;
    bgTexture.dispose();
    bgTexture = nextBg;
  };
  applyPalette(profile.colorMode);

  // Shared uniforms
  const U = {
    uTime: { value: 0 },
    uHeadRot: { value: new THREE.Matrix3() },
    uPivot: { value: new THREE.Vector3(0, -1.15, -0.1) },
    uBreath: { value: 0 },
    uPx: { value: 1 },
    uCoreRest: { value: new THREE.Vector3(0, -0.12, 0.84) },
    uCore: { value: 0.5 },
    uBrightness: { value: profile.brightness },
    hc0: { value: C.white },
    hc1: { value: C.amber },
    hc2: { value: C.orange },
    hc3: { value: C.deep },
  };

  const RIP = {
    uRipple: { value: 0 },
    uRipplePhase: { value: 0 },
    uRippleBright: { value: 0 },
    uLine: { value: 0.44 },
    uWave: { value: 0 },
    uBands: { value: new THREE.Vector4() },
    cDeep: { value: C.deep },
    cBright: { value: C.bright },
  };

  const DOFU = { uFocus: { value: 8.2 }, uDof: { value: 0.07 } };

  // RNG & Gaussian helpers
  let rnd = mulberry32(7);
  const gauss = () => {
    let u = 0;
    let v = 0;
    while (!u) u = rnd();
    while (!v) v = rnd();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  };

  // --- Procedural Humanoid Bust Geometry (100% offline, exact port) ---
  function loft(
    Y: number[],
    W: number[],
    DF: number[],
    DB: number[],
    rows: number,
    cols: number,
    n: number
  ) {
    const pos = new Float32Array(rows * cols * 3);
    const idx: number[] = [];
    for (let r = 0; r < rows; r++) {
      const y = Y[0] + (Y[Y.length - 1] - Y[0]) * (r / (rows - 1));
      const w = Math.max(0, catmull(Y, W, y));
      const df = Math.max(0, catmull(Y, DF, y));
      const db = Math.max(0, catmull(Y, DB, y));
      for (let c = 0; c < cols; c++) {
        const a = (c / cols) * Math.PI * 2;
        const ca = Math.cos(a);
        const sa = Math.sin(a);
        const x = w * Math.sign(ca) * Math.abs(ca) ** (2 / n);
        const z = (sa > 0 ? df : db) * Math.sign(sa) * Math.abs(sa) ** (2 / n);
        pos.set([x, y, z], (r * cols + c) * 3);
      }
    }
    for (let r = 0; r < rows - 1; r++) {
      for (let c = 0; c < cols; c++) {
        const a = r * cols + c;
        const b = r * cols + ((c + 1) % cols);
        idx.push(a, a + cols, b, b, a + cols, b + cols);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  }

  function buildHead() {
    const Y = [
      0.985, 0.95, 0.86, 0.7, 0.45, 0.2, -0.05, -0.3, -0.5, -0.66, -0.79, -0.88,
      -0.94, -0.975,
    ];
    const W = [
      0.0, 0.24, 0.42, 0.58, 0.69, 0.725, 0.72, 0.69, 0.63, 0.55, 0.44, 0.32,
      0.18, 0.0,
    ];
    const DF = [
      0.0, 0.28, 0.5, 0.7, 0.82, 0.86, 0.87, 0.86, 0.83, 0.78, 0.7, 0.58, 0.4,
      0.0,
    ];
    const DB = [
      0.0, 0.3, 0.55, 0.78, 0.92, 0.96, 0.93, 0.84, 0.66, 0.46, 0.34, 0.28,
      0.22, 0.0,
    ];
    return loft(Y, W, DF, DB, 128, 144, 2.3);
  }

  function buildNeck() {
    let g: THREE.BufferGeometry = new THREE.CylinderGeometry(
      0.4,
      0.47,
      1.35,
      72,
      30,
      true
    );
    g.deleteAttribute('uv');
    g.deleteAttribute('normal');
    g = mergeVertices(g);
    g.scale(1, 1, 0.9);
    g.translate(0, -1.22, -0.1);
    g.computeVertexNormals();
    return g;
  }

  function buildTorso() {
    const Y = [
      -1.3, -1.4, -1.52, -1.66, -1.82, -1.98, -2.14, -2.32, -2.6, -3.1, -4.1,
    ];
    const W = [0.44, 0.52, 0.72, 1.05, 1.38, 1.64, 1.8, 1.9, 1.95, 1.94, 1.9];
    const D = [0.4, 0.42, 0.46, 0.51, 0.55, 0.58, 0.6, 0.62, 0.63, 0.63, 0.62];
    const rows = 84;
    const cols = 128;
    const n = 2.4;
    const pos = new Float32Array(rows * cols * 3);
    const idx: number[] = [];
    for (let r = 0; r < rows; r++) {
      const y = Y[0] + (Y[Y.length - 1] - Y[0]) * (r / (rows - 1));
      const w = catmull(Y, W, y);
      const d = catmull(Y, D, y);
      for (let c = 0; c < cols; c++) {
        const a = (c / cols) * Math.PI * 2;
        const ca = Math.cos(a);
        const sa = Math.sin(a);
        const x = w * Math.sign(ca) * Math.abs(ca) ** (2 / n);
        let z = d * Math.sign(sa) * Math.abs(sa) ** (2 / n);
        z +=
          0.07 *
          Math.exp(-(((y + 2.85) / 0.45) ** 2)) *
          Math.exp(-(((Math.abs(x) - 0.8) / 0.6) ** 2)) *
          Math.max(0, sa);
        pos.set([x, y, z - 0.12], (r * cols + c) * 3);
      }
    }
    for (let r = 0; r < rows - 1; r++) {
      for (let c = 0; c < cols; c++) {
        const a = r * cols + c;
        const b = r * cols + ((c + 1) % cols);
        idx.push(a, a + cols, b, b, a + cols, b + cols);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  }

  // Materials
  const fillMat = new THREE.ShaderMaterial({
    uniforms: { ...U },
    vertexShader: BODY_VS,
    fragmentShader: FILL_FS,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    depthFunc: THREE.LessEqualDepth,
    side: THREE.DoubleSide,
  });

  const contourMat = new THREE.ShaderMaterial({
    uniforms: { ...U, ...RIP },
    vertexShader: CONTOUR_VS,
    fragmentShader: CONTOUR_FS,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    depthFunc: THREE.LessEqualDepth,
  });

  const depthMat = new THREE.ShaderMaterial({
    uniforms: { ...U },
    vertexShader: DEPTH_VS,
    fragmentShader: DEPTH_FS,
    colorWrite: false,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 2,
  });

  const partMat = new THREE.ShaderMaterial({
    uniforms: {
      ...U,
      uEnergy: { value: 0 },
      cRed: { value: C.bright },
      cGold: { value: C.amber },
    },
    vertexShader: DISPERSION_VS,
    fragmentShader: DISPERSION_FS,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  const makeSynapseMat = (color: THREE.Color) => {
    const bursts = Array.from(
      { length: BURSTS },
      () => new THREE.Vector4(-100, 0, 1, 0)
    );
    return new THREE.ShaderMaterial({
      uniforms: {
        ...U,
        uBursts: { value: bursts },
        uFire: { value: 0 },
        uBase: { value: 0.1 },
        uShimmer: { value: 0 },
        uMaxDist: { value: 1 },
        cGold: { value: color },
        cHot: { value: C.white },
      },
      vertexShader: makeSynapseVS(BURSTS),
      fragmentShader: SYNAPSE_FS,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
  };

  const faceSyn = { mat: makeSynapseMat(C.amber), obj: null as THREE.LineSegments | null, next: 0 };
  const veinSyn = {
    mat: makeSynapseMat(C.gold),
    obj: null as THREE.LineSegments | null,
    next: 0,
    reach: 1.5,
  };

  const bust = new THREE.Group();
  scene.add(bust);
  const bgGroup = new THREE.Group();
  scene.add(bgGroup);

  const bustMeshes: THREE.Mesh[] = [];
  const headGeo = buildHead();
  const neckGeo = buildNeck();
  const torsoGeo = buildTorso();
  for (const g of [headGeo, neckGeo, torsoGeo]) {
    const d = new THREE.Mesh(g, depthMat);
    d.renderOrder = 0;
    d.frustumCulled = false;
    const f = new THREE.Mesh(g, fillMat);
    f.renderOrder = 1;
    f.frustumCulled = false;
    bust.add(d, f);
    bustMeshes.push(d);
  }

  // Analytical depth center measurement
  const BC = { head: -0.05, torso: -0.45 };
  let hz0 = Infinity,
    hz1 = -Infinity,
    tz0 = Infinity,
    tz1 = -Infinity;
  for (const m of bustMeshes) {
    const a = m.geometry.attributes.position;
    for (let i = 0; i < a.count; i++) {
      const y = a.getY(i);
      const z = a.getZ(i);
      if (y > -0.9) {
        hz0 = Math.min(hz0, z);
        hz1 = Math.max(hz1, z);
      } else if (y < -1.8 && y > -3.5) {
        tz0 = Math.min(tz0, z);
        tz1 = Math.max(tz1, z);
      }
    }
  }
  if (Number.isFinite(hz0)) BC.head = (hz0 + hz1) / 2;
  if (Number.isFinite(tz0)) BC.torso = (tz0 + tz1) / 2;

  const _ref = new THREE.Vector3();
  const orientOut = (p: THREE.Vector3, n: THREE.Vector3) => {
    if (p.y > -1.0) _ref.set(0, -0.1, BC.head);
    else _ref.set(0, p.y + 0.3, BC.torso);
    if (n.dot(_ref.subVectors(p, _ref)) < 0) n.negate();
  };

  // Pure CPU surface height map for synapses (works identically on WebGL1, WebGL2, and SwiftShader with zero FloatType RT risk)
  const sampleHeadSurface = (x: number, y: number, lift = 0.014): { p: THREE.Vector3; n: THREE.Vector3 } | null => {
    // Head / neck / torso superellipse analytic approximation matching buildHead/buildNeck/buildTorso
    if (y >= -0.975 && y <= 0.985) {
      const Y = [
        0.985, 0.95, 0.86, 0.7, 0.45, 0.2, -0.05, -0.3, -0.5, -0.66, -0.79, -0.88,
        -0.94, -0.975,
      ];
      const W = [
        0.0, 0.24, 0.42, 0.58, 0.69, 0.725, 0.72, 0.69, 0.63, 0.55, 0.44, 0.32,
        0.18, 0.0,
      ];
      const DF = [
        0.0, 0.28, 0.5, 0.7, 0.82, 0.86, 0.87, 0.86, 0.83, 0.78, 0.7, 0.58, 0.4,
        0.0,
      ];
      const w = catmull(Y, W, y);
      const df = catmull(Y, DF, y);
      if (w < 0.02 || Math.abs(x) >= w * 0.98) return null;
      const nExp = 2.3;
      const rx = Math.abs(x / w) ** nExp;
      if (rx >= 0.99) return null;
      const z = df * (1 - rx) ** (1 / nExp);
      const nx = (x / (w * w)) * 1.1;
      const n = new THREE.Vector3(nx, 0.06, 1).normalize();
      return { p: new THREE.Vector3(x, y, z).addScaledVector(n, lift), n };
    }
    if (y > -1.45 && y < -0.975) {
      const t = (y - -1.895) / 1.35;
      const r = 0.47 + (0.4 - 0.47) * clamp(t + 0.5, 0, 1);
      if (Math.abs(x) >= r * 0.97) return null;
      const z = -0.1 + Math.sqrt(Math.max(0, r * r - x * x)) * 0.9;
      const n = new THREE.Vector3(x / r, 0, 0.9).normalize();
      return { p: new THREE.Vector3(x, y, z).addScaledVector(n, lift), n };
    }
    if (y >= -3.8 && y <= -1.3) {
      const Y = [
        -1.3, -1.4, -1.52, -1.66, -1.82, -1.98, -2.14, -2.32, -2.6, -3.1, -4.1,
      ];
      const W = [0.44, 0.52, 0.72, 1.05, 1.38, 1.64, 1.8, 1.9, 1.95, 1.94, 1.9];
      const D = [0.4, 0.42, 0.46, 0.51, 0.55, 0.58, 0.6, 0.62, 0.63, 0.63, 0.62];
      const w = catmull(Y, W, y);
      const d = catmull(Y, D, y);
      if (Math.abs(x) >= w * 0.96) return null;
      const nExp = 2.4;
      const rx = Math.abs(x / w) ** nExp;
      const sa = Math.sqrt(Math.max(0, 1 - rx ** (2 / nExp)));
      let z = d * (1 - rx) ** (1 / nExp) - 0.12;
      z +=
        0.07 *
        Math.exp(-(((y + 2.85) / 0.45) ** 2)) *
        Math.exp(-(((Math.abs(x) - 0.8) / 0.6) ** 2)) *
        Math.max(0, sa);
      const n = new THREE.Vector3(x / (w * 2), 0, 1).normalize();
      return { p: new THREE.Vector3(x, y, z).addScaledVector(n, lift), n };
    }
    return null;
  };

  function samplerSet() {
    const ss = bustMeshes.map((m) => new MeshSurfaceSampler(m).build());
    const area = ss.map((x) => (x.distribution && x.distribution.length ? x.distribution[x.distribution.length - 1] : 0));
    const tot = area.reduce((a, b) => a + b, 0);
    return () => {
      let r = rnd() * tot;
      let i = 0;
      while (i < ss.length - 1 && r > area[i]) r -= area[i++];
      return ss[i];
    };
  }

  function lineDist(p: THREE.Vector3, r: number): [number, number] {
    if (r < smooth(-1.0, -0.88, p.y)) {
      const D = 28;
      const u =
        p.y * D +
        0.45 * Math.sin(p.x * 2.3 + p.z * 1.7) +
        0.25 * Math.sin(p.z * 4.1 - p.x * 1.3 + 1.7);
      const dz = p.z - BC.head;
      return [
        Math.abs(u - Math.round(u)) / D,
        Math.atan2(p.x, dz) * Math.hypot(p.x, dz),
      ];
    }
    const ax = Math.abs(p.x);
    const W = catmull(BODY_OUTLINE.Y, BODY_OUTLINE.W, p.y);
    if (p.y < -1.9) {
      const dx = ax - 1.02;
      const dy = p.y + 2.98;
      const ad = dy > 0 ? Math.hypot(dx, dy * 1.22) : Math.abs(dx);
      if (ad < 1.16 && ax / W < 0.86) {
        const u = ad * 9;
        return [
          Math.abs(u - Math.round(u)) / 9,
          dy > 0 ? Math.atan2(dy, dx) * ad : p.y,
        ];
      }
    }
    const sN = Math.min(1, ax / W);
    const t = sN ** 1.35 * 16;
    const dt = 1.35 * Math.max(sN, 0.08) ** 0.35 * 16;
    return [(Math.abs(t - Math.round(t)) / dt) * W, p.y];
  }

  let totalParticleCount = 0;
  let contours: THREE.Points | null = null;
  let dispersionParticles: THREE.Points | null = null;

  const targetCounts = () => {
    const scale = clamp(profile.particleDensity, 0.3, 1.2);
    if (tier === 'low') {
      return { contour: Math.round(28000 * scale), disp: Math.round(4500 * scale), dustBack: 450 };
    }
    if (tier === 'ultra') {
      return { contour: Math.round(125000 * scale), disp: Math.round(15000 * scale), dustBack: 1400 };
    }
    if (tier === 'high') {
      return { contour: Math.round(92000 * scale), disp: Math.round(12000 * scale), dustBack: 1100 };
    }
    return { contour: Math.round(64000 * scale), disp: Math.round(9000 * scale), dustBack: 900 };
  };

  function buildContours(want: number) {
    if (contours) {
      bust.remove(contours);
      contours.geometry.dispose();
    }
    rnd = mulberry32(99);
    const pick = samplerSet();
    const p = new THREE.Vector3();
    const n = new THREE.Vector3();
    const pos = new Float32Array(want * 3);
    const nor = new Float32Array(want * 3);
    const seed = new Float32Array(want * 2);
    let k = 0;
    let tries = 0;
    const maxTries = Math.min(3_200_000, want * 38);
    while (k < want && tries++ < maxTries) {
      pick().sample(p, n);
      if (p.y < -4.05) continue;
      orientOut(p, n);
      if (n.z < -0.25 && rnd() > 0.15) continue;
      if (p.y < -1.35 && rnd() > 0.8) continue;
      const [d, t] = lineDist(p, rnd());
      if (d > 0.0042) continue;
      const b = t / 0.032;
      if (Math.abs(b - Math.round(b)) * 0.032 > 0.0072) continue;
      pos.set([p.x, p.y, p.z], k * 3);
      nor.set([n.x, n.y, n.z], k * 3);
      seed.set([rnd(), rnd()], k * 2);
      k++;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos.subarray(0, k * 3), 3));
    g.setAttribute('aNormal', new THREE.BufferAttribute(nor.subarray(0, k * 3), 3));
    g.setAttribute('aSeed', new THREE.BufferAttribute(seed.subarray(0, k * 2), 2));
    contours = new THREE.Points(g, contourMat);
    contours.frustumCulled = false;
    contours.renderOrder = 1;
    bust.add(contours);
    return k;
  }

  function buildDispersionParticles(want: number) {
    if (dispersionParticles) {
      bust.remove(dispersionParticles);
      dispersionParticles.geometry.dispose();
    }
    rnd = mulberry32(101);
    const pos: number[] = [];
    const nor: number[] = [];
    const seed: number[] = [];
    const p = new THREE.Vector3();
    const n = new THREE.Vector3();
    const pick = samplerSet();
    let tries = 0;
    const maxTries = want * 28;
    while (pos.length / 3 < want && tries++ < maxTries) {
      pick().sample(p, n);
      if (p.y < -4.0) continue;
      orientOut(p, n);
      const sil = (1 - Math.abs(n.z)) ** 2;
      const head = smooth(-0.9, -0.6, p.y);
      const crown = smooth(0.35, 0.95, p.y);
      const temples =
        smooth(0.55, 0.9, Math.abs(n.x)) * smooth(-0.4, 0.1, p.y) * head;
      const torso = 1 - smooth(-1.45, -1.3, p.y);
      const shoulder =
        0.45 *
        torso *
        (smooth(0.25, 0.7, n.y) * smooth(0.7, 1.4, Math.abs(p.x)) +
          0.7 * sil * smooth(1.4, 2.1, Math.abs(p.x)));
      const w =
        0.04 +
        head * (0.9 * crown + 0.7 * temples + 0.45 * sil) +
        0.9 * shoulder +
        0.15 * sil;
      if (rnd() > w) continue;
      pos.push(p.x, p.y, p.z);
      nor.push(n.x, n.y, n.z);
      const reach = 0.1 + 0.45 * rnd() ** 2 * (0.6 + crown + shoulder);
      seed.push(rnd(), rnd(), reach, rnd());
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('aNormal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('aSeed', new THREE.Float32BufferAttribute(seed, 4));
    dispersionParticles = new THREE.Points(g, partMat);
    dispersionParticles.frustumCulled = false;
    dispersionParticles.renderOrder = 3;
    bust.add(dispersionParticles);
    return pos.length / 3;
  }

  // Neural Synapses
  const CORE2 = new THREE.Vector2(0, -0.12);
  const NODE2 = new THREE.Vector2(0, -2.35);
  let coreRest = new THREE.Vector3(0, -0.12, 0.87);
  let nodeRest = new THREE.Vector3(0, -2.35, 0.5);

  function growNetwork(
    roots: Array<{ x: number; y: number; a: number; len: number; d?: number }>,
    opt: {
      surf: (x: number, y: number) => THREE.Vector3 | null;
      step: number;
      jitter: number;
      pull: number;
      branch: number;
      maxDepth: number;
      aim?: (x: number, y: number, a: number) => number;
      stop?: (x: number, y: number) => boolean;
    }
  ) {
    const pos: number[] = [];
    const dist: number[] = [];
    const seed: number[] = [];
    const lvl: number[] = [];
    let maxD = 0;
    const grow = (x: number, y: number, a: number, len: number, depth: number, d: number) => {
      let prev = opt.surf(x, y);
      if (!prev) return;
      const steps = Math.ceil(len / opt.step);
      for (let i = 0; i < steps; i++) {
        const aim = opt.aim ? opt.aim(x, y, a) : a;
        a += gauss() * opt.jitter + (aim - a) * opt.pull;
        const nx = x + Math.cos(a) * opt.step;
        const ny = y + Math.sin(a) * opt.step;
        if (opt.stop && opt.stop(nx, ny)) break;
        const q = opt.surf(nx, ny);
        if (!q) break;
        const s = rnd();
        pos.push(prev.x, prev.y, prev.z, q.x, q.y, q.z);
        dist.push(d, d + opt.step);
        seed.push(s, s);
        lvl.push(depth, depth);
        d += opt.step;
        maxD = Math.max(maxD, d);
        prev = q;
        x = nx;
        y = ny;
        if (depth < opt.maxDepth && rnd() < opt.branch) {
          const side = rnd() < 0.5 ? -1 : 1;
          grow(
            x,
            y,
            a + side * (0.45 + rnd() * 0.6),
            (len - i * opt.step) * 0.6 + 0.05,
            depth + 1,
            d
          );
        }
      }
    };
    for (const r of roots) grow(r.x, r.y, r.a, r.len, 0, r.d || 0);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('aDist', new THREE.Float32BufferAttribute(dist, 1));
    g.setAttribute('aSeed', new THREE.Float32BufferAttribute(seed, 1));
    g.setAttribute('aLvl', new THREE.Float32BufferAttribute(lvl, 1));
    return { g, maxD };
  }

  function buildSynapses() {
    rnd = mulberry32(42);
    const c = sampleHeadSurface(CORE2.x, CORE2.y, 0);
    if (c) coreRest = c.p;
    const nd = sampleHeadSurface(NODE2.x, NODE2.y, 0);
    if (nd) nodeRest = nd.p;
    U.uCoreRest.value.copy(coreRest);

    const faceSurf = (x: number, y: number) => {
      const s = sampleHeadSurface(x, y, 0.008 + 0.028 * rnd());
      return s && s.n.z > 0.3 ? s.p : null;
    };
    const roots = [];
    for (let i = 0; i < 26; i++) {
      const a = (i / 26) * Math.PI * 2 + gauss() * 0.12;
      roots.push({
        x: CORE2.x + gauss() * 0.02,
        y: CORE2.y + gauss() * 0.02,
        a,
        len: 0.38 + rnd() * 0.42 * (0.6 + 0.4 * Math.abs(Math.cos(a))),
      });
    }
    const face = growNetwork(roots, {
      surf: faceSurf,
      step: 0.015,
      jitter: 0.42,
      pull: 0.16,
      branch: 0.11,
      maxDepth: 4,
      stop: (x, y) => y < -0.95 || y > 0.55,
    });
    faceSyn.obj = new THREE.LineSegments(face.g, faceSyn.mat);
    faceSyn.mat.uniforms.uMaxDist.value = Math.max(face.maxD, 0.5);

    const front = (x: number, y: number) => {
      const s = sampleHeadSurface(x, y, 0.018);
      return s ? s.p : null;
    };
    const toNode = (x: number, y: number) =>
      Math.atan2((y > -1.5 ? -1.55 : NODE2.y) - y, (y > -1.5 ? 0.0 : NODE2.x) - x);
    const trunkOpt = (sgn: number) => ({
      surf: (x: number, y: number) => front(sgn * x, y),
      step: 0.022,
      jitter: 0.34,
      pull: 0.3,
      branch: 0.06,
      maxDepth: 2,
      aim: toNode,
      stop: (x: number, y: number) =>
        Math.hypot(x - NODE2.x, y - NODE2.y) < 0.06 || Math.abs(x) > 0.55,
    });
    const trunkRoot = [{ x: -0.3, y: -0.97, a: -Math.PI / 2 + 0.35, len: 2.4 }];
    rnd = mulberry32(77);
    const left = growNetwork(trunkRoot, trunkOpt(1));
    rnd = mulberry32(77);
    const right = growNetwork(trunkRoot, trunkOpt(-1));
    for (const tr of [left, right]) {
      const a = tr.g.attributes.aDist;
      for (let i = 0; i < a.count; i++) a.setX(i, tr.maxD - a.getX(i));
    }
    const trunkD = Math.max(left.maxD, right.maxD, 0.8);
    rnd = mulberry32(78);
    const cRoots = [];
    for (let i = 0; i < 9; i++) {
      cRoots.push({
        x: NODE2.x,
        y: NODE2.y,
        a: (i / 9) * Math.PI * 2 + gauss() * 0.15,
        len: 0.16 + rnd() * 0.2,
      });
    }
    const chest = growNetwork(cRoots, {
      surf: front,
      step: 0.02,
      jitter: 0.38,
      pull: 0.15,
      branch: 0.09,
      maxDepth: 2,
    });
    const merged = mergeGeometries([left.g, right.g, chest.g]);
    left.g.dispose();
    right.g.dispose();
    chest.g.dispose();
    veinSyn.obj = new THREE.LineSegments(merged, veinSyn.mat);
    veinSyn.mat.uniforms.uMaxDist.value = trunkD;
    veinSyn.reach = trunkD;
    for (const s of [faceSyn, veinSyn]) {
      if (s.obj) {
        s.obj.frustumCulled = false;
        s.obj.renderOrder = 2;
        bust.add(s.obj);
      }
    }
  }

  // Glow sprites
  const glowSprite = (size: number, stops: THREE.Color[], noise = 0) => {
    const m = new THREE.ShaderMaterial({
      uniforms: {
        uTime: U.uTime,
        uI: { value: 1 },
        uNoise: { value: noise },
        c0: { value: stops[0] },
        c1: { value: stops[1] },
        c2: { value: stops[2] },
        c3: { value: stops[3] },
      },
      vertexShader: GLOW_VS,
      fragmentShader: GLOW_FS,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: false,
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(size, size), m);
    mesh.renderOrder = 4;
    mesh.frustumCulled = false;
    scene.add(mesh);
    return mesh;
  };
  const coreHaze = glowSprite(1.25, [C.white, C.amber, C.orange, C.crimson], 1.3);
  const nodeGlow = glowSprite(0.45, [C.white, C.gold, C.orange, C.crimson], 0.8);

  // Listening radar & plexus ring
  const ringMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: U.uTime,
      uOn: { value: 0 },
      cRing: { value: C.bright },
      cHot: { value: C.amber },
    },
    vertexShader: RING_VS,
    fragmentShader: RING_FS,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    depthTest: false,
  });

  const ringLines = (radii: number[], segs: number, mat: THREE.ShaderMaterial) => {
    const pos: number[] = [];
    const aA: number[] = [];
    const aR: number[] = [];
    radii.forEach((R, i) => {
      for (let k = 0; k < segs; k++) {
        const a0 = (k / segs) * Math.PI * 2;
        const a1 = ((k + 1) / segs) * Math.PI * 2;
        pos.push(Math.cos(a0) * R, Math.sin(a0) * R, 0, Math.cos(a1) * R, Math.sin(a1) * R, 0);
        aA.push(a0, a1);
        aR.push(i, i);
      }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('aA', new THREE.Float32BufferAttribute(aA, 1));
    g.setAttribute('aR', new THREE.Float32BufferAttribute(aR, 1));
    const l = new THREE.LineSegments(g, mat);
    l.frustumCulled = false;
    return l;
  };

  const RADAR = {
    on: 0,
    center: new THREE.Vector3(0, -0.02, 0.35),
    radii: [1.08, 1.3, 1.55, 1.82],
  };
  const radarDotMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: U.uTime,
      uPx: U.uPx,
      uOn: ringMat.uniforms.uOn,
      c: { value: C.amber },
      cHot: { value: C.white },
    },
    vertexShader: RADAR_DOT_VS,
    fragmentShader: RADAR_DOT_FS,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    depthTest: false,
  });
  const radar = new THREE.Group();
  radar.add(ringLines(RADAR.radii, 240, ringMat));
  {
    const r = mulberry32(31);
    const aR: number[] = [];
    const aPh: number[] = [];
    const aSp: number[] = [];
    RADAR.radii.forEach((R, i) => {
      for (let k = 0; k < 2; k++) {
        aR.push(R);
        aPh.push(r() * 6.283);
        aSp.push((i % 2 ? -1 : 1) * (0.22 + 0.2 * r()) / (1 + 0.3 * i));
      }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(new Array(aR.length * 3).fill(0), 3));
    g.setAttribute('aR', new THREE.Float32BufferAttribute(aR, 1));
    g.setAttribute('aPh', new THREE.Float32BufferAttribute(aPh, 1));
    g.setAttribute('aSp', new THREE.Float32BufferAttribute(aSp, 1));
    const dots = new THREE.Points(g, radarDotMat);
    dots.frustumCulled = false;
    radar.add(dots);
  }
  radar.renderOrder = 5;
  radar.visible = false;
  scene.add(radar);

  const waveMat = new THREE.ShaderMaterial({
    uniforms: { uTime: U.uTime, c: { value: C.bright } },
    vertexShader: RING_VS,
    fragmentShader: WAVE_FS,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const waves = ringLines([1.25, 1.55, 1.9, 2.3, 2.75, 3.25, 3.8], 420, waveMat);
  waves.position.set(0, 0.0, -0.6);
  waves.renderOrder = 0;
  scene.add(waves);

  const plexusMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: U.uTime,
      uOn: { value: 0.6 },
      cRing: { value: C.gold },
      cHot: { value: C.white },
    },
    vertexShader: RING_VS,
    fragmentShader: RING_FS,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    depthTest: false,
  });
  const plexusRing = ringLines([0.075, 0.12], 72, plexusMat);
  plexusRing.renderOrder = 5;
  scene.add(plexusRing);

  // Ridged Particle Mountains & Lightning Rivers
  const PERM = (() => {
    const r = mulberry32(2024);
    const a = [...Array(256).keys()];
    for (let i = 255; i > 0; i--) {
      const j = Math.floor(r() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return Uint8Array.from([...a, ...a]);
  })();
  const GX = new Float32Array(256).map((_, i) => Math.cos((i * 2 * Math.PI) / 256));
  const GY = new Float32Array(256).map((_, i) => Math.sin((i * 2 * Math.PI) / 256));
  const pnoise = (x: number, y: number) => {
    const ix = Math.floor(x),
      iy = Math.floor(y),
      fx = x - ix,
      fy = y - iy,
      X = ix & 255,
      Y = iy & 255;
    const h = (i: number, j: number) => PERM[PERM[X + i] + ((Y + j) & 255)];
    const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
    const v = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
    const a = h(0, 0),
      b = h(1, 0),
      c = h(0, 1),
      d = h(1, 1);
    const n00 = GX[a] * fx + GY[a] * fy;
    const n10 = GX[b] * (fx - 1) + GY[b] * fy;
    const n01 = GX[c] * fx + GY[c] * (fy - 1);
    const n11 = GX[d] * (fx - 1) + GY[d] * (fy - 1);
    const x0 = n00 + (n10 - n00) * u;
    const x1 = n01 + (n11 - n01) * u;
    return 1.41 * (x0 + (x1 - x0) * v);
  };
  const ridgedMF = (x: number, y: number) => {
    let sum = 0,
      f = 1,
      w = 1,
      norm = 0;
    for (let o = 0; o < 6; o++) {
      let s = 1 - Math.abs(pnoise(x * f, y * f));
      s *= s * w;
      w = clamp(s * 2.2, 0, 1);
      const a = f ** -0.85;
      sum += s * a;
      norm += a;
      f *= 2.03;
    }
    return sum / norm;
  };
  const terrain = (x: number, z: number) => {
    const ax = Math.abs(x);
    const r = ridgedMF(ax * 0.2 + (x > 0 ? 0 : 41.7), z * 0.2);
    const near = smooth(-5, 2.5, z);
    const valley = smooth(0.75 + 2.2 * near, 2.3 + 2.6 * near, ax);
    const env =
      valley *
      (0.55 + 0.45 * smooth(-13, -5, z)) *
      (1 + 0.35 * near) *
      (1 + 0.2 * smooth(2.5, 9, ax));
    const base = -2.45 - 1.6 * near;
    return { r, h: base + env * 3.9 * r ** 1.35, floor: base + 0.07 };
  };

  const mtnMat = new THREE.ShaderMaterial({
    uniforms: { ...U, ...DOFU, cDeep: { value: C.deep }, cBright: { value: C.bright }, cGold: { value: C.amber } },
    vertexShader: MTN_VS,
    fragmentShader: MTN_FS,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const riverMat = new THREE.ShaderMaterial({
    uniforms: { ...U, ...DOFU, cAmber: { value: C.amber }, cHot: { value: C.white } },
    vertexShader: RIVER_VS,
    fragmentShader: RIVER_FS,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const edgeMat = new THREE.ShaderMaterial({
    uniforms: { ...DOFU, cDeep: { value: C.deep }, cBright: { value: C.bright } },
    vertexShader: EDGE_VS,
    fragmentShader: EDGE_FS,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const fogBaseMat = new THREE.ShaderMaterial({
    uniforms: { uTime: U.uTime, cFog: { value: C.deep }, uI: { value: 0.2 }, uScale: { value: 0.35 } },
    vertexShader: FOG_VS,
    fragmentShader: FOG_FS,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const dustBaseMat = new THREE.ShaderMaterial({
    uniforms: { ...U, ...DOFU, uSize: { value: 1 }, uAlpha: { value: 1 }, cRed: { value: C.bright }, cGold: { value: C.gold } },
    vertexShader: DUST_VS,
    fragmentShader: DUST_FS,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  function buildMountains() {
    rnd = mulberry32(1337);
    const o = {
      pos: [] as number[],
      b: [] as number[],
      s: [] as number[],
      epos: [] as number[],
      eb: [] as number[],
      rp: [] as number[],
      rd: [] as number[],
      rs: [] as number[],
    };
    const dx = tier === 'low' ? 0.16 : 0.09;
    const dz = tier === 'low' ? 0.22 : 0.14;
    const W = clamp((6.6 * initW) / initH + 0.6, 5.2, 11.5);

    const gridRange = (x0: number, x1: number) => {
      const z0 = -13,
        z1 = 2.5;
      const nx = Math.round((x1 - x0) / dx) + 1;
      const nz = Math.round((z1 - z0) / dz) + 1;
      const N = nx * nz;
      const P = new Float32Array(N * 3);
      const H = new Float32Array(N);
      const B = new Float32Array(N);
      const F = new Float32Array(N);
      let lo = Infinity,
        hi = -Infinity;
      for (let j = 0; j < nz; j++) {
        for (let i = 0; i < nx; i++) {
          const k = j * nx + i;
          const x = x0 + (i + (rnd() - 0.5) * 0.8) * dx;
          const z = z0 + (j + (rnd() - 0.5) * 0.8) * dz;
          const { r, h, floor } = terrain(x, z);
          F[k] = floor;
          P.set([x, h, z], k * 3);
          H[k] = h;
          B[k] = clamp(0.4 + 0.6 * smooth(0.35, 0.85, r) * smooth(0.7, 2.4, Math.abs(x)), 0, 1);
          lo = Math.min(lo, h);
          hi = Math.max(hi, h);
        }
      }
      const up = (k: number) => H[k] > F[k];
      for (let k = 0; k < N; k++) {
        if (up(k)) {
          o.pos.push(P[3 * k], P[3 * k + 1], P[3 * k + 2]);
          o.b.push(B[k]);
          o.s.push(rnd());
        }
      }
      for (let j = 0; j < nz - 1; j++) {
        for (let i = 0; i < nx - 1; i++) {
          const k = j * nx + i;
          for (const q of [k + 1, k + nx, k + nx + 1]) {
            if (!up(k) || !up(q)) continue;
            const b0 = Math.min(B[k], B[q]);
            if (rnd() > (0.18 + 0.8 * smooth(0.55, 0.9, b0)) * (1 - 0.6 * smooth(-4, 1, P[3 * k + 2])))
              continue;
            o.epos.push(P[3 * k], P[3 * k + 1], P[3 * k + 2], P[3 * q], P[3 * q + 1], P[3 * q + 2]);
            o.eb.push(b0, b0);
          }
        }
      }
      const seen = new Int32Array(N).fill(-1);
      const rivers = Math.round((tier === 'low' ? 60 : 120) * (W / 5.2));
      for (let tries = 0, id = 0; tries < rivers * 10 && id < rivers; tries++) {
        let k = Math.floor(rnd() * N);
        if (seen[k] >= 0 || H[k] < lo + 0.4 * (hi - lo)) continue;
        const path = [k];
        while (path.length < 300) {
          const i = k % nx,
            j = (k / nx) | 0;
          let best = -1,
            drop = 1e-5;
          for (let dj = -1; dj <= 1; dj++) {
            for (let di = -1; di <= 1; di++) {
              const ii = i + di,
                jj = j + dj;
              if ((!di && !dj) || ii < 0 || jj < 0 || ii >= nx || jj >= nz) continue;
              const q = jj * nx + ii;
              const d = (H[k] - H[q]) / Math.hypot(di * dx, dj * dz);
              if (d > drop) {
                drop = d;
                best = q;
              }
            }
          }
          if (best < 0 || !up(best)) break;
          path.push(best);
          if (seen[best] >= 0) break;
          k = best;
        }
        if (path.length < 16) continue;
        for (const q of path.slice(0, -1)) seen[q] = id;
        const sd = rnd();
        let d = 0;
        for (let q = 1; q < path.length; q++) {
          const a = path[q - 1],
            b = path[q];
          const seg = Math.hypot(P[3 * b] - P[3 * a], P[3 * b + 2] - P[3 * a + 2]);
          o.rp.push(
            P[3 * a], P[3 * a + 1] + 0.012, P[3 * a + 2],
            P[3 * b], P[3 * b + 1] + 0.012, P[3 * b + 2]
          );
          o.rd.push(d, d + seg);
          o.rs.push(sd, sd);
          d += seg;
        }
        id++;
      }
    };

    gridRange(0.35, W);
    gridRange(-W, -0.35);

    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(o.pos, 3));
    g.setAttribute('aB', new THREE.Float32BufferAttribute(o.b, 1));
    g.setAttribute('aSeed', new THREE.Float32BufferAttribute(o.s, 1));
    const pts = new THREE.Points(g, mtnMat);
    pts.frustumCulled = false;

    const eg = new THREE.BufferGeometry();
    eg.setAttribute('position', new THREE.Float32BufferAttribute(o.epos, 3));
    eg.setAttribute('aB', new THREE.Float32BufferAttribute(o.eb, 1));
    const edges = new THREE.LineSegments(eg, edgeMat);
    edges.frustumCulled = false;

    const rg = new THREE.BufferGeometry();
    rg.setAttribute('position', new THREE.Float32BufferAttribute(o.rp, 3));
    rg.setAttribute('aDist', new THREE.Float32BufferAttribute(o.rd, 1));
    rg.setAttribute('aSeed', new THREE.Float32BufferAttribute(o.rs, 1));
    const rivers = new THREE.LineSegments(rg, riverMat);
    rivers.frustumCulled = false;
    bgGroup.add(edges, pts, rivers);
  }

  function addFogLayer(z: number, w: number, h: number, intensity: number, scale: number) {
    const m = fogBaseMat.clone();
    m.uniforms = { uTime: U.uTime, cFog: { value: C.deep }, uI: { value: intensity }, uScale: { value: scale } };
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m);
    mesh.position.set(0, -1.3, z);
    mesh.frustumCulled = false;
    bgGroup.add(mesh);
  }

  function addDustLayer(n: number, box: [number, number, number, number], size: number, alpha: number, parent: THREE.Object3D) {
    const pos: number[] = [];
    const seed: number[] = [];
    for (let i = 0; i < n; i++) {
      pos.push(box[0] + rnd() * (box[1] - box[0]), -6 + rnd() * 10, box[2] + rnd() * (box[3] - box[2]));
      seed.push(rnd(), rnd(), rnd(), rnd());
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('aSeed', new THREE.Float32BufferAttribute(seed, 4));
    const m = dustBaseMat.clone();
    m.uniforms = {
      ...U,
      ...DOFU,
      uSize: { value: size },
      uAlpha: { value: alpha },
      cRed: { value: C.bright },
      cGold: { value: C.gold },
    };
    const pts = new THREE.Points(g, m);
    pts.frustumCulled = false;
    parent.add(pts);
  }

  // Build initial scene geometry
  const counts = targetCounts();
  const cCount = buildContours(counts.contour);
  const dCount = buildDispersionParticles(counts.disp);
  totalParticleCount = cCount + dCount;
  buildSynapses();

  rnd = mulberry32(5);
  addDustLayer(counts.dustBack, [-13, 13, -13, -2], 1.0, 0.55, bgGroup);
  addFogLayer(-9.5, 26, 15, 0.13, 0.22);
  addFogLayer(-4.6, 16, 10, 0.08, 0.38);
  buildMountains();
  rnd = mulberry32(6);
  addDustLayer(340, [-2.6, 2.6, -1.6, 1.6], 0.9, 0.4, scene);
  addDustLayer(190, [-2.6, 2.6, 2.5, 6.5], 2.4, 0.35, scene);
  bgGroup.visible = profile.showBackground;

  // --- Interactive Orbit / Zoom (Touch + Mouse + Double-tap reset) ---
  let userYaw = 0;
  let userPitch = 0;
  let userZoom = 1;
  let targetUserYaw = 0;
  let targetUserPitch = 0;
  let targetUserZoom = 1;
  const activePointers = new Map<number, { x: number; y: number }>();
  let lastPinchDist = 0;
  let lastTapAt = 0;

  const resetCamera = () => {
    targetUserYaw = 0;
    targetUserPitch = 0;
    targetUserZoom = 1;
  };

  const onPointerDown = (e: PointerEvent) => {
    activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    canvas.setPointerCapture?.(e.pointerId);
    const now = performance.now();
    if (activePointers.size === 1 && now - lastTapAt < 280) {
      resetCamera();
    }
    lastTapAt = now;
    if (activePointers.size === 2) {
      const pts = [...activePointers.values()];
      lastPinchDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
    }
  };
  const onPointerMove = (e: PointerEvent) => {
    const prev = activePointers.get(e.pointerId);
    if (!prev) return;
    activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (activePointers.size === 1) {
      const dx = e.clientX - prev.x;
      const dy = e.clientY - prev.y;
      targetUserYaw = clamp(targetUserYaw + dx * 0.0055, -0.75, 0.75);
      targetUserPitch = clamp(targetUserPitch + dy * 0.004, -0.35, 0.35);
    } else if (activePointers.size === 2) {
      const pts = [...activePointers.values()];
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      if (lastPinchDist > 8) {
        const delta = (lastPinchDist - dist) * 0.003;
        targetUserZoom = clamp(targetUserZoom + delta, 0.65, 1.65);
      }
      lastPinchDist = dist;
    }
  };
  const onPointerUp = (e: PointerEvent) => {
    activePointers.delete(e.pointerId);
    if (activePointers.size < 2) lastPinchDist = 0;
  };
  const onWheel = (e: WheelEvent) => {
    e.preventDefault();
    targetUserZoom = clamp(targetUserZoom + e.deltaY * 0.0008, 0.65, 1.65);
  };

  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointercancel', onPointerUp);
  canvas.addEventListener('wheel', onWheel, { passive: false });

  // --- Live State Machine & Real Audio Sync (replaces simulated cadence) ---
  let currentState: SentinelState = 'idle';
  let simTime = 0;
  let realMicRms = 0;
  let realOutputRms = 0;
  let externalBands: [number, number, number, number] | null = null;
  let interruptedFlash = 0;

  const head = { yaw: new Spring(2.5), pitch: new Spring(2.5), roll: new Spring(2.5) };
  const beh = {
    nextTilt: 0,
    nextNod: 0,
    tilt: { yaw: 0, pitch: 0, roll: 0 },
    look: 1,
    nextUp: 0,
    arrivals: [] as number[],
  };
  const fx = {
    fast: 0,
    slow: 0,
    lastOnset: 0,
    armed: true,
    kick: 0,
    nodeKick: 0,
    ripple: 0,
    rippleBright: 0,
    phase: 0,
    core: 0.5,
    wave: 0,
    bands: [0, 0, 0, 0],
  };

  const fireBurst = (syn: typeof faceSyn, strength: number, speed: number) => {
    const b = syn.mat.uniforms.uBursts.value[syn.next] as THREE.Vector4;
    b.set(simTime, strength, speed, 0);
    syn.next = (syn.next + 1) % BURSTS;
  };

  const setState = (sRaw: SentinelState | string): boolean => {
    let s = String(sRaw || '').toLowerCase().trim();
    s = ALIAS[s] || s;
    if (!STATES.includes(s as SentinelState)) return false;
    const next = s as SentinelState;
    if (next === currentState) return true;
    currentState = next;
    if (next === 'listening') {
      beh.nextTilt = simTime + 0.18;
      beh.nextNod = simTime + 1.2 + Math.random() * 1.1;
    } else if (next === 'thinking') {
      beh.look = Math.random() < 0.5 ? -1 : 1;
      beh.nextUp = simTime + 0.05;
    } else if (next === 'interrupted') {
      interruptedFlash = 1.0;
      fireBurst(faceSyn, 1.1, 3.2);
    }
    return true;
  };

  // Pre-allocated math objects (zero allocations per frame)
  const _euler = new THREE.Euler();
  const _m4 = new THREE.Matrix4();
  const _deformOut = new THREE.Vector3();
  const _deformRot = new THREE.Vector3();
  const _pivot = U.uPivot.value;

  const deformPoint = (p: THREE.Vector3, out: THREE.Vector3) => {
    const w = smooth(-1.4, -0.75, p.y);
    _deformRot.copy(p).sub(_pivot).applyMatrix3(U.uHeadRot.value).add(_pivot);
    return out.copy(p).lerp(_deformRot, w);
  };

  const update = (dt: number) => {
    const s = currentState;
    const sens = clamp(profile.audioSensitivity, 0.3, 2.4);
    const activeLevel =
      s === 'speaking'
        ? clamp(realOutputRms * sens * 2.1, 0, 1)
        : s === 'listening'
          ? clamp(realMicRms * sens * 2.3, 0, 1)
          : s === 'interrupted'
            ? interruptedFlash
            : 0;

    // Gentle band synthesis only when caller did not pass real FFT bands
    const bands: [number, number, number, number] = externalBands
      ? externalBands
      : [
          activeLevel * 0.95,
          activeLevel * (0.55 + 0.45 * Math.sin(simTime * 11.5) ** 2),
          activeLevel * (0.35 + 0.45 * Math.sin(simTime * 19.0 + 1.0) ** 2),
          activeLevel * (0.25 + 0.35 * Math.sin(simTime * 27.0 + 2.0) ** 2),
        ];

    const att = 1 - Math.exp(-dt / 0.016);
    const rel = 1 - Math.exp(-dt / 0.095);
    fx.fast += (activeLevel - fx.fast) * (activeLevel > fx.fast ? att : rel);
    fx.slow += (activeLevel - fx.slow) * (1 - Math.exp(-dt / 0.28));
    interruptedFlash *= Math.exp(-dt / 0.22);

    if (fx.fast - fx.slow < 0.04 || fx.fast < 0.12) fx.armed = true;
    if (
      s === 'speaking' &&
      fx.armed &&
      fx.fast - fx.slow > 0.09 &&
      fx.fast > 0.16 &&
      simTime - fx.lastOnset > 0.095
    ) {
      fx.lastOnset = simTime;
      fx.armed = false;
      fx.kick = Math.min(1.4, fx.kick + 0.45 + 0.65 * fx.fast);
      fireBurst(faceSyn, 0.35 + 0.55 * activeLevel, 1.8 + activeLevel * 0.9);
      if (fx.fast > 0.6 && Math.random() < 0.25) head.pitch.v += 0.28;
    }
    fx.kick *= Math.exp(-dt / 0.14);
    fx.nodeKick *= Math.exp(-dt / 0.25);

    if (s === 'thinking' && simTime >= beh.nextUp) {
      const speed = 2.2 + Math.random() * 0.9;
      fireBurst(veinSyn, 1.1, speed);
      fx.nodeKick = Math.min(1.5, fx.nodeKick + 0.65);
      beh.arrivals.push(simTime + veinSyn.reach / speed);
      beh.nextUp = simTime + 0.2 + Math.random() * 0.28;
    }
    while (beh.arrivals.length && beh.arrivals[0] <= simTime) {
      beh.arrivals.shift();
      fx.kick = Math.min(1.2, fx.kick + 0.35);
    }

    const w = s === 'listening' ? 5.2 : s === 'speaking' ? 4.0 : s === 'thinking' ? 3.0 : 2.2;
    head.yaw.w = w;
    head.pitch.w = w;
    head.roll.w = w;

    const rotMult = profile.rotationSpeed;
    if (s === 'idle' || s === 'muted' || s === 'offline') {
      head.yaw.target = 0.04 * rotMult * Math.sin(simTime * 0.21);
      head.pitch.target = -0.01 + 0.014 * Math.sin(simTime * 0.17 + 1);
      head.roll.target = 0.015 * Math.sin(simTime * 0.13 + 2);
    } else if (s === 'listening') {
      if (simTime >= beh.nextTilt) {
        const side = Math.random() < 0.5 ? -1 : 1;
        beh.tilt = {
          yaw: (Math.random() - 0.5) * 0.16,
          pitch: 0.025 + Math.random() * 0.03,
          roll: side * (0.03 + Math.random() * 0.05),
        };
        beh.nextTilt = simTime + 1.2 + Math.random() * 1.6;
      }
      if (simTime >= beh.nextNod) {
        head.pitch.v += 0.6 + fx.fast * 0.4;
        beh.nextNod = simTime + 2.2 + Math.random() * 2.5;
      }
      head.yaw.target = beh.tilt.yaw;
      head.pitch.target = beh.tilt.pitch;
      head.roll.target = beh.tilt.roll;
    } else if (s === 'thinking') {
      head.yaw.target = 0.12 * beh.look + 0.012 * Math.sin(simTime * 2.3);
      head.pitch.target = -0.06 + 0.008 * Math.sin(simTime * 1.7);
      head.roll.target = -0.04 * beh.look;
    } else {
      head.yaw.target = 0.028 * Math.sin(simTime * 0.65);
      head.pitch.target = 0.018 * fx.slow;
      head.roll.target = 0.014 * Math.sin(simTime * 0.45);
    }

    const steps = Math.max(1, Math.min(4, Math.ceil(dt / (1 / 120))));
    for (let i = 0; i < steps; i++) {
      head.yaw.step(dt / steps);
      head.pitch.step(dt / steps);
      head.roll.step(dt / steps);
    }

    userYaw += (targetUserYaw - userYaw) * (1 - Math.exp(-dt * 9));
    userPitch += (targetUserPitch - userPitch) * (1 - Math.exp(-dt * 9));
    userZoom += (targetUserZoom - userZoom) * (1 - Math.exp(-dt * 9));

    _euler.set(head.pitch.x + userPitch * 0.55, head.yaw.x + userYaw, head.roll.x, 'YXZ');
    U.uHeadRot.value.setFromMatrix4(_m4.makeRotationFromEuler(_euler));
    U.uBreath.value = Math.sin((simTime * Math.PI * 2) / 4.6) * (s === 'idle' ? 1 : 0.65);

    // Camera parallax + user zoom + vertical/horizontal framing
    const zDist = (profile.cameraDistance || 8.2) * userZoom;
    camBase.set(
      (profile.offsetX / 100) * -2.2,
      -0.55 + (profile.offsetY / 100) * 2.2,
      zDist
    );
    camera.position.set(
      camBase.x + head.yaw.x * 0.55 + Math.sin(userYaw * 0.5) * 0.6,
      camBase.y - head.pitch.x * 0.35 + userPitch * 0.7,
      camBase.z
    );
    camera.lookAt(camTarget);
    DOFU.uFocus.value = zDist;

    const baseCore =
      s === 'offline'
        ? 0.16
        : s === 'muted'
          ? 0.25
          : s === 'thinking'
            ? 0.62
            : s === 'speaking'
              ? 0.58
              : s === 'listening'
                ? 0.52
                : 0.42 + 0.06 * U.uBreath.value;

    const coreTarget =
      baseCore +
      1.15 * (s === 'speaking' ? fx.fast : s === 'listening' ? fx.fast * 0.75 : 0) +
      0.65 * fx.kick +
      0.8 * interruptedFlash;

    fx.core += (coreTarget - fx.core) * (1 - Math.exp(-dt / (coreTarget > fx.core ? 0.015 : 0.08)));

    const rippleT =
      s === 'speaking'
        ? 0.08 + 0.32 * fx.fast
        : s === 'listening'
          ? 0.05 + 0.18 * fx.fast
          : s === 'interrupted'
            ? 0.28
            : 0.02;
    const rbT =
      s === 'speaking'
        ? 0.35 + 1.9 * fx.fast
        : s === 'listening'
          ? 0.2 + 0.9 * fx.fast
          : s === 'thinking'
            ? 0.16
            : 0.05;

    fx.ripple += (rippleT - fx.ripple) * (1 - Math.exp(-dt / 0.08));
    fx.rippleBright += (rbT - fx.rippleBright) * (1 - Math.exp(-dt / 0.05));
    fx.phase += dt * (s === 'speaking' ? 5 + 16 * fx.fast : s === 'listening' ? 2.5 + 8 * fx.fast : 1.0);

    U.uCore.value = fx.core;
    U.uBrightness.value = profile.brightness * (s === 'offline' ? 0.55 : s === 'muted' ? 0.72 : 1.0);
    RIP.uRipple.value = fx.ripple;
    RIP.uRippleBright.value = fx.rippleBright;
    RIP.uRipplePhase.value = fx.phase;

    for (let i = 0; i < 4; i++) {
      const b = bands[i] || 0;
      fx.bands[i] += (b - fx.bands[i]) * (b > fx.bands[i] ? att : rel);
    }
    const waveTarget = s === 'speaking' || s === 'listening' ? Math.min(1, 0.28 + 1.25 * fx.fast) : 0;
    fx.wave += (waveTarget - fx.wave) * (1 - Math.exp(-dt / 0.12));
    RIP.uWave.value = fx.wave;
    RIP.uBands.value.fromArray(fx.bands);

    // Radar rings fade in on listening
    const radarTarget = profile.showHudRings && (s === 'listening' || s === 'interrupted') ? 1 : 0;
    RADAR.on += (radarTarget - RADAR.on) * (1 - Math.exp(-dt / 0.32));
    ringMat.uniforms.uOn.value = RADAR.on;
    radar.visible = RADAR.on > 0.005;
    if (radar.visible) {
      deformPoint(RADAR.center, _deformOut);
      radar.position.copy(_deformOut);
      radar.quaternion.copy(camera.quaternion);
      radar.scale.setScalar(1 + 0.02 * Math.sin(simTime * 1.4) + 0.05 * (1 - RADAR.on));
    }
    waves.visible = profile.showHudRings;

    const fu = faceSyn.mat.uniforms;
    const vu = veinSyn.mat.uniforms;
    fu.uBase.value =
      s === 'speaking'
        ? 0.18 + 0.42 * fx.fast
        : s === 'thinking'
          ? 0.24
          : s === 'listening'
            ? 0.18 + 0.16 * fx.fast
            : s === 'offline'
              ? 0.05
              : 0.13;
    fu.uFire.value = s === 'speaking' ? 0.4 * fx.fast + 0.2 * activeLevel : s === 'thinking' ? 0.12 : 0;
    vu.uBase.value = 0.06 + (s === 'thinking' ? 0.07 : 0);
    vu.uShimmer.value = s === 'idle' ? 0.14 : 0.08;
    vu.uFire.value = s === 'thinking' ? 0.24 : 0;
    partMat.uniforms.uEnergy.value =
      s === 'speaking' ? fx.fast : s === 'thinking' ? 0.3 : s === 'listening' ? 0.15 + fx.fast * 0.4 : 0;

    deformPoint(coreRest, _deformOut);
    coreHaze.position.copy(_deformOut);
    coreHaze.position.z += 0.05;
    coreHaze.quaternion.copy(camera.quaternion);
    coreHaze.material.uniforms.uI.value = (0.03 + 0.1 * fx.core) * profile.glowIntensity;

    deformPoint(nodeRest, _deformOut);
    nodeGlow.position.copy(_deformOut);
    nodeGlow.position.z += 0.04;
    nodeGlow.quaternion.copy(camera.quaternion);
    nodeGlow.material.uniforms.uI.value =
      (0.45 + 0.12 * U.uBreath.value + fx.nodeKick + (s === 'thinking' ? 0.3 : 0)) *
      profile.glowIntensity;
    plexusRing.position.copy(nodeGlow.position);
    plexusRing.quaternion.copy(camera.quaternion);
    plexusRing.visible = profile.showHudRings;
    plexusMat.uniforms.uOn.value = (0.45 + 0.8 * fx.nodeKick + (s === 'thinking' ? 0.35 : 0)) * profile.glowIntensity;

    bust.scale.setScalar(clamp(profile.scale, 0.65, 1.5));
    if (bloomPass) {
      bloomPass.strength = clamp(profile.bloomStrength * profile.glowIntensity, 0, 1.8);
    }
  };

  // --- Resize, Visibility, Context Loss & Animation Loop ---
  const resize = (width: number, height: number) => {
    const w = Math.max(Math.floor(width), 1);
    const h = Math.max(Math.floor(height), 1);
    renderer.setSize(w, h, false);
    if (composer) composer.setSize(w, h);
    if (bloomPass) bloomPass.resolution.set(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    U.uPx.value = renderer.getPixelRatio() * (h / 1080) * 2.41;
  };
  resize(initW, initH);

  let rafId = 0;
  let paused = false;
  let disposed = false;
  let contextLost = false;
  let lastTime = performance.now();
  let lastDrawn = 0;
  let fpsAccum = 0;
  let fpsFrames = 0;
  let measuredFps = 0;

  const onContextLost = (e: Event) => {
    e.preventDefault();
    contextLost = true;
  };
  const onContextRestored = () => {
    contextLost = false;
  };
  canvas.addEventListener('webglcontextlost', onContextLost);
  canvas.addEventListener('webglcontextrestored', onContextRestored);

  const onVisibility = () => {
    lastTime = performance.now();
  };
  document.addEventListener('visibilitychange', onVisibility);

  const frameIntervalMs = () => (tier === 'low' ? 33 : 15.5);

  const tick = (now: number) => {
    if (disposed) return;
    rafId = requestAnimationFrame(tick);
    if (paused || document.hidden || contextLost) return;
    if (now - lastDrawn < frameIntervalMs()) return;
    const realDt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
    lastTime = now;
    lastDrawn = now;

    fpsAccum += realDt;
    fpsFrames++;
    if (fpsAccum >= 0.75) {
      measuredFps = Math.round(fpsFrames / fpsAccum);
      fpsAccum = 0;
      fpsFrames = 0;
    }

    const dt = realDt * clamp(profile.animationSpeed, 0.35, 2.2);
    simTime += dt;
    U.uTime.value = simTime;
    update(dt);

    if (composer) composer.render();
    else renderer.render(scene, camera);
  };
  rafId = requestAnimationFrame(tick);

  const getStats = (): SentinelStats => ({
    fps: measuredFps,
    webglVersion,
    rendererName: glInfo.rendererName,
    isSoftwareGl: glInfo.isSoftwareGl,
    bustMode: 'procedural',
    particleCount: totalParticleCount,
    contextLost,
  });

  // Expose window.Sentinel API as specified
  window.Sentinel = {
    setState: (s: string) => setState(s),
    getState: () => currentState,
    getStats,
  };

  return {
    setState,
    getState: () => currentState,
    setAudioLevel: (micRms: number, outputRms: number) => {
      realMicRms = clamp(micRms, 0, 1);
      realOutputRms = clamp(outputRms, 0, 1);
    },
    setFrequencyData: (bands: [number, number, number, number]) => {
      externalBands = bands;
    },
    setProfile: (patch: Partial<HologramProfile>) => {
      const prevColor = profile.colorMode;
      profile = { ...profile, ...patch };
      if (patch.colorMode && patch.colorMode !== prevColor) {
        applyPalette(patch.colorMode);
      }
      bgGroup.visible = profile.showBackground;
    },
    setQuality: (nextQ: PerformanceProfile) => {
      quality = nextQ;
      tier = getTier();
      renderer.setPixelRatio(pixelRatioForTier(tier));
      resize(container.clientWidth || initW, container.clientHeight || initH);
    },
    resetCamera,
    pause: () => {
      paused = true;
    },
    resume: () => {
      paused = false;
      lastTime = performance.now();
    },
    resize,
    getStats,
    dispose: () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointercancel', onPointerUp);
      canvas.removeEventListener('wheel', onWheel);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      canvas.removeEventListener('webglcontextrestored', onContextRestored);
      document.removeEventListener('visibilitychange', onVisibility);
      scene.traverse((obj) => {
        if ((obj as THREE.Mesh).geometry) (obj as THREE.Mesh).geometry.dispose();
        const mat = (obj as THREE.Mesh).material;
        if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
        else if (mat) mat.dispose();
      });
      bgTexture.dispose();
      composer?.dispose();
      renderer.dispose();
      if (window.Sentinel?.getStats === getStats) {
        delete window.Sentinel;
      }
    },
  };
}
