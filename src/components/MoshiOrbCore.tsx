import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { ACCENT_TONE_STYLES, REACTOR_STATE_META } from '../theme/moshiTheme';
import type { AccentTone, OrbIntensity, ReactorVisualState } from '../types/moshi';

export interface MoshiOrbCoreProps {
  state: ReactorVisualState;
  amplitude: number;
  accentTone: AccentTone;
  orbIntensity?: OrbIntensity;
  reducedMotion: boolean;
  caption?: string;
  size?: number;
  onClick?: () => void;
}

interface StateSpec {
  power: number;
  spin: number;
  arcs: number;
  tintMix?: string;
  mixWeight?: number;
}

const STATE_SPECS: Record<ReactorVisualState, StateSpec> = {
  IDLE: { power: 0.42, spin: 0.1, arcs: 1 },
  LISTENING: { power: 0.72, spin: 0.14, arcs: 1, tintMix: '#FF6A52', mixWeight: 0.25 },
  THINKING: { power: 0.6, spin: 0.34, arcs: 3, tintMix: '#FF8A4A', mixWeight: 0.42 },
  SPEAKING: { power: 0.92, spin: 0.16, arcs: 2, tintMix: '#FF8268', mixWeight: 0.2 },
  EXECUTING: { power: 0.84, spin: 0.22, arcs: 8 },
  ERROR: { power: 1.0, spin: 0.05, arcs: 0, tintMix: '#FF1F2F', mixWeight: 0.88 },
  SLEEPING: { power: 0.16, spin: 0.03, arcs: 0, tintMix: '#8C3530', mixWeight: 0.55 },
  OFFLINE: { power: 0.1, spin: 0, arcs: 0, tintMix: '#6A6060', mixWeight: 0.75 },
};

const INTENSITY_MULT: Record<OrbIntensity, number> = {
  calm: 0.45,
  balanced: 0.72,
  energetic: 0.92,
  overdrive: 1.08,
};

// 72x36 continent bitmask from MOSHI Reactor v2
const CONTINENT_ROWS = [
  '',
  '19-23,27-33',
  '14-24,26-34,38-40,52-58,62-66',
  '4-8,12-24,27-33,37-41,44-70',
  '2-8,10-24,31-32,37-42,43-71',
  '2-8,10-17,22-26,28-30,37-43,44-70',
  '3-9,10-17,22-26,35-36,38-44,45-67',
  '9-17,22-26,35-36,37-47,48-66',
  '11-25,35-36,37-62,64-65',
  '12-25,35-37,38-44,45-62,64-65',
  '12-24,34-36,38-39,41-47,48-63,64-66',
  '12-22,23,34-43,44-49,50-52,53-62,63',
  '13-20,22-23,33-44,45-49,50-55,56-62',
  '14-20,21-23,33-45,46-49,51-54,56-61',
  '17-20,21-22,33-46,51-53,56-59,61-62',
  '18-21,33-47,51-53,56-59',
  '21-26,33-44,52,57-60',
  '22-29,36-46,55-61,64-68',
  '22-31,36-46,55-57,59-61,64-68',
  '23-32,37-45,58-60,65-68',
  '23-31,37-45,46,63-64',
  '22-30,38-45,46,60-68',
  '22-29,38-44,46,58-69',
  '22-28,38-43,58-69',
  '22-27,38-42,59-68',
  '22-26,39-41,62-68,70-71',
  '22-25,66,70-71',
  '22-25,69-70',
  '23-25',
  '',
  '20-22',
  '0-20,36-72',
  '0-72',
  '0-72',
  '0-72',
  '0-72',
];

const _axisX = new THREE.Vector3(1, 0, 0);
const _axisY = new THREE.Vector3(0, 1, 0);
const _qStepX = new THREE.Quaternion();
const _qStepY = new THREE.Quaternion();
const _qVelX = new THREE.Quaternion();
const _qVelY = new THREE.Quaternion();
const _targetColor = new THREE.Color();
const _mixColor = new THREE.Color();
const _whiteTint = new THREE.Color(1, 0.91, 0.86);
const _arcA = new THREE.Vector3();
const _arcB = new THREE.Vector3();
const _arcTmp = new THREE.Vector3();

/**
 * Pure camera-space quaternion drag rotation helper (exported for unit tests).
 * Rotates freely in 360° with zero gimbal lock and preserves unit length.
 */
export function applyDragDeltaQuaternion(
  current: THREE.Quaternion,
  dx: number,
  dy: number,
  sensitivity = 0.0085
): THREE.Quaternion {
  _qStepY.setFromAxisAngle(_axisY, dx * sensitivity);
  _qStepX.setFromAxisAngle(_axisX, dy * sensitivity);
  current.premultiply(_qStepY);
  current.premultiply(_qStepX);
  current.normalize();
  return current;
}

/**
 * Mobile-safe 3D gyroid/sinusoidal noise for Adreno/Mali OpenGL ES 3.0.
 * Replaces large-product hash functions that can overflow mediump or produce NaNs.
 */
const GLSL_NOISE = /* glsl */ `
  float gyroid(vec3 p) {
    return dot(sin(p), cos(p.yzx));
  }

  float fbm(vec3 p) {
    float a = 0.5;
    float s = 0.0;
    vec3 q = p;
    for (int i = 0; i < 4; i++) {
      s += a * (gyroid(q) * 0.34 + 0.5);
      q = q * 1.92 + vec3(1.37, -1.11, 0.83);
      a *= 0.5;
    }
    return clamp(s, 0.0, 1.0);
  }
`;

function resolveReactorColor(state: ReactorVisualState, tone: AccentTone, out: THREE.Color) {
  const palette = ACCENT_TONE_STYLES[tone] ?? ACCENT_TONE_STYLES.crimson;
  out.set(palette.primaryHex);
  const spec = STATE_SPECS[state];
  if (spec.tintMix && spec.mixWeight) {
    _mixColor.set(spec.tintMix);
    out.lerp(_mixColor, spec.mixWeight);
  }
  return out;
}

function buildContinentMask(): Float32Array {
  const mask = new Float32Array(72 * 36);
  CONTINENT_ROWS.forEach((rowStr, r) => {
    if (!rowStr) return;
    rowStr.split(',').forEach((seg) => {
      const bounds = seg.split('-');
      const start = Number(bounds[0]);
      const end = bounds.length > 1 ? Number(bounds[1]) : start;
      for (let c = start; c <= end && c < 72; c++) {
        mask[r * 72 + c] = 1;
      }
    });
  });
  return mask;
}

function sampleMask(mask: Float32Array, c: number, r: number): number {
  const cc = ((c % 72) + 72) % 72;
  const rr = Math.max(0, Math.min(35, r));
  return mask[rr * 72 + cc];
}

function createCircleGeometry(radius: number, segments: number): THREE.BufferGeometry {
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i < segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    pts.push(new THREE.Vector3(Math.cos(a) * radius, Math.sin(a) * radius, 0));
  }
  return new THREE.BufferGeometry().setFromPoints(pts);
}

function createGlowTexture(): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = 128;
  cv.height = 128;
  const ctx = cv.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    grad.addColorStop(0, 'rgba(255,255,255,0.92)');
    grad.addColorStop(0.32, 'rgba(255,255,255,0.28)');
    grad.addColorStop(0.7, 'rgba(255,255,255,0.06)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.needsUpdate = true;
  return tex;
}

function randomUnitVector(out: THREE.Vector3): THREE.Vector3 {
  const u = Math.random();
  const v = Math.random();
  const theta = 2 * Math.PI * u;
  const phi = Math.acos(2 * v - 1);
  out.set(
    Math.sin(phi) * Math.cos(theta),
    Math.sin(phi) * Math.sin(theta),
    Math.cos(phi)
  );
  return out;
}

interface TintedEntry {
  mat: THREE.LineBasicMaterial | THREE.LineDashedMaterial | THREE.MeshBasicMaterial | THREE.PointsMaterial;
  baseOpacity: number;
  whiteMix: number;
}

interface DataArcEntry {
  geom: THREE.BufferGeometry;
  mat: THREE.ShaderMaterial;
  phase: number;
  speed: number;
}

export const MoshiOrbCore: React.FC<MoshiOrbCoreProps> = ({
  state,
  amplitude,
  accentTone,
  orbIntensity = 'balanced',
  reducedMotion,
  caption,
  size = 348,
  onClick,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [webglLost, setWebglLost] = useState(false);

  const stateRef = useRef<ReactorVisualState>(state);
  const prevStateRef = useRef<ReactorVisualState>(state);
  const ampRef = useRef<number>(amplitude);
  const toneRef = useRef<AccentTone>(accentTone);
  const intensityRef = useRef<OrbIntensity>(orbIntensity);
  const reducedRef = useRef<boolean>(reducedMotion);
  const onClickRef = useRef<(() => void) | undefined>(onClick);
  const transitionPulseRef = useRef<{ burst: number; kick: number; punch: number }>({
    burst: 0,
    kick: 0,
    punch: 0,
  });

  useEffect(() => {
    if (prevStateRef.current !== state) {
      prevStateRef.current = state;
      transitionPulseRef.current.burst = 1;
      transitionPulseRef.current.kick = 1;
      transitionPulseRef.current.punch = 1;
    }
    stateRef.current = state;
  }, [state]);

  useEffect(() => {
    ampRef.current = amplitude;
  }, [amplitude]);

  useEffect(() => {
    toneRef.current = accentTone;
  }, [accentTone]);

  useEffect(() => {
    intensityRef.current = orbIntensity;
  }, [orbIntensity]);

  useEffect(() => {
    reducedRef.current = reducedMotion;
  }, [reducedMotion]);

  useEffect(() => {
    onClickRef.current = onClick;
  }, [onClick]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        premultipliedAlpha: true,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglLost(true);
      return;
    }

    const isConstrainedDevice =
      typeof window !== 'undefined' &&
      (window.matchMedia?.('(pointer: coarse)').matches ||
        window.innerWidth < 768 ||
        (typeof navigator !== 'undefined' &&
          typeof navigator.hardwareConcurrency === 'number' &&
          navigator.hardwareConcurrency <= 4));
    const maxDpr = isConstrainedDevice ? 1.5 : 1.85;
    const dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
    const bloomPassA = isConstrainedDevice ? 1 : 2;
    const bloomPassB = isConstrainedDevice ? 2 : 3;

    renderer.setPixelRatio(dpr);
    renderer.setClearColor(0x000000, 0);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.touchAction = 'none';
    container.appendChild(renderer.domElement);

    let bloomDisabled = false;
    const prevShaderErr = renderer.debug.onShaderError;
    renderer.debug.onShaderError = (_gl, _program, _vs, _fs) => {
      bloomDisabled = true;
    };

    const handleContextLost = (e: Event) => {
      e.preventDefault();
      setWebglLost(true);
    };
    const handleContextRestored = () => {
      setWebglLost(false);
    };
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', handleContextRestored);

    const disposables: { dispose: () => void }[] = [];
    const track = <T extends { dispose: () => void }>(item: T): T => {
      disposables.push(item);
      return item;
    };

    const scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envTarget = pmrem.fromScene(roomEnv, 0.04);
    scene.environment = envTarget.texture;
    roomEnv.dispose();
    pmrem.dispose();
    track(envTarget);

    // Camera distance tuned for fov=34 so outer reticle rings (max r ≈ 2.98) fit cleanly inside square canvas
    const CAMERA_Z = 10.6;
    const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 100);
    camera.position.set(0, 0, CAMERA_Z);

    const tiltGroup = new THREE.Group();
    const dragGroup = new THREE.Group();
    const spinGroup = new THREE.Group();
    tiltGroup.rotation.set(0.32, 0, 0.12);
    scene.add(tiltGroup);
    tiltGroup.add(dragGroup);
    dragGroup.add(spinGroup);

    const initEnergy =
      STATE_SPECS[stateRef.current].power * INTENSITY_MULT[intensityRef.current];
    const sharedColor = resolveReactorColor(
      stateRef.current,
      toneRef.current,
      new THREE.Color()
    );

    const sharedUniforms = {
      uTime: { value: 0 },
      uEnergy: { value: initEnergy },
      uAudio: { value: 0 },
      uB: { value: 1 },
      uColor: { value: sharedColor },
    };

    const UNIFORM_DECL = /* glsl */ `
      precision highp float;
      uniform float uTime;
      uniform float uEnergy;
      uniform float uAudio;
      uniform float uB;
      uniform vec3 uColor;
    `;

    const makeAdditiveShader = (
      vertexShader: string,
      fragmentShader: string,
      extraUniforms?: Record<string, THREE.IUniform>
    ) =>
      track(
        new THREE.ShaderMaterial({
          vertexShader,
          fragmentShader,
          uniforms: { ...sharedUniforms, ...(extraUniforms ?? {}) },
          transparent: true,
          depthWrite: false,
          depthTest: false,
          blending: THREE.AdditiveBlending,
        })
      );

    const tints: TintedEntry[] = [];
    const registerTint = <
      T extends
        | THREE.LineBasicMaterial
        | THREE.LineDashedMaterial
        | THREE.MeshBasicMaterial
        | THREE.PointsMaterial,
    >(
      mat: T,
      baseOpacity: number,
      whiteMix = 0
    ): T => {
      mat.transparent = true;
      mat.depthWrite = false;
      mat.depthTest = false;
      mat.blending = THREE.AdditiveBlending;
      tints.push({ mat, baseOpacity, whiteMix });
      track(mat);
      return mat;
    };

    const lineMat = (opacity: number, whiteMix = 0) =>
      registerTint(new THREE.LineBasicMaterial({ color: 0xffffff }), opacity, whiteMix);
    const meshMat = (opacity: number, whiteMix = 0) =>
      registerTint(
        new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide }),
        opacity,
        whiteMix
      );

    // 1. Volumetric radial glow halo sprite
    const glowTex = track(createGlowTexture());
    const glowMat = track(
      new THREE.SpriteMaterial({
        map: glowTex,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        depthTest: false,
        transparent: true,
      })
    );
    const glowSprite = new THREE.Sprite(glowMat);
    glowSprite.scale.set(7.6, 7.6, 1);
    scene.add(glowSprite);

    // 2. Dotted holographic continents globe (adaptive Fibonacci density for mobile GPU headroom)
    const dotCount = isConstrainedDevice ? 8500 : 16000;
    const dotPos = new Float32Array(dotCount * 3);
    const dotRand = new Float32Array(dotCount);
    const dotLand = new Float32Array(dotCount);
    const goldenAngle = Math.PI * (3 - Math.sqrt(5));
    const mask = buildContinentMask();

    for (let i = 0; i < dotCount; i++) {
      const y = 1 - (2 * (i + 0.5)) / dotCount;
      const r = Math.sqrt(Math.max(0, 1 - y * y));
      const a = i * goldenAngle;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      dotPos[i * 3] = x;
      dotPos[i * 3 + 1] = y;
      dotPos[i * 3 + 2] = z;
      dotRand[i] = Math.random();

      const lon = Math.atan2(x, z);
      const lat = Math.asin(Math.max(-1, Math.min(1, y)));
      const u = ((lon + Math.PI) / (Math.PI * 2)) * 72 - 0.5;
      const v = ((Math.PI / 2 - lat) / Math.PI) * 36 - 0.5;
      const c0 = Math.floor(u);
      const r0 = Math.floor(v);
      const fu = u - c0;
      const fv = v - r0;
      let sv =
        (sampleMask(mask, c0, r0) * (1 - fu) + sampleMask(mask, c0 + 1, r0) * fu) *
          (1 - fv) +
        (sampleMask(mask, c0, r0 + 1) * (1 - fu) +
          sampleMask(mask, c0 + 1, r0 + 1) * fu) *
          fv;
      sv += 0.16 * Math.sin(lon * 9 + lat * 5) * Math.sin(lat * 11 - lon * 4);
      dotLand[i] = Math.min(1, Math.max(0, (sv - 0.5) / 0.3 + 0.5 + (Math.random() - 0.5) * 0.7));
    }

    const dotGeom = track(new THREE.BufferGeometry());
    dotGeom.setAttribute('position', new THREE.BufferAttribute(dotPos, 3));
    dotGeom.setAttribute('aRand', new THREE.BufferAttribute(dotRand, 1));
    dotGeom.setAttribute('aLand', new THREE.BufferAttribute(dotLand, 1));

    const dotMat = makeAdditiveShader(
      /* glsl */ `
        ${UNIFORM_DECL}
        uniform float uPx;
        attribute float aRand;
        attribute float aLand;
        varying float vA;
        varying float vL;
        void main() {
          vec3 d = normalize(position);
          float land = aLand;
          vec4 mv = modelViewMatrix * vec4(d * 1.6 * (1.0 + land * 0.014 + uAudio * 0.04 * aRand * land), 1.0);
          float fc = dot(normalize(normalMatrix * d), normalize(-mv.xyz));
          float fr = pow(max(1.0 - max(fc, 0.0), 0.0001), 2.0);
          float back = smoothstep(-0.25, 0.3, fc);
          float tw = 0.72 + 0.28 * sin(uTime * (1.0 + aRand * 3.0) + aRand * 40.0);
          vA = (land * (0.62 + 0.72 * fr) + (1.0 - land) * 0.09) * mix(0.24, 1.0, back) * tw * (0.58 + uEnergy * 0.92) * uB;
          vL = land;
          gl_PointSize = max(1.0, uPx * (land * 1.72 + 0.65) * (1.0 + fr * 0.6) * (1.0 + uAudio * 0.42) * 8.6 / max(-mv.z, 0.1));
          gl_Position = projectionMatrix * mv;
        }
      `,
      /* glsl */ `
        ${UNIFORM_DECL}
        varying float vA;
        varying float vL;
        void main() {
          float d = length(gl_PointCoord - 0.5);
          float a = smoothstep(0.5, 0.12, d);
          gl_FragColor = vec4(mix(uColor, vec3(1.0, 0.87, 0.8), vL * 0.42), a * clamp(vA, 0.0, 1.0));
        }
      `,
      { uPx: { value: 2.3 } }
    );
    spinGroup.add(new THREE.Points(dotGeom, dotMat));

    // 3. Atmospheric haze sphere + Fresnel specular glass shell + Physical smoked-glass sheen
    const hazeMat = makeAdditiveShader(
      /* glsl */ `
        ${UNIFORM_DECL}
        varying vec3 vN;
        varying vec3 vV;
        varying vec3 vP;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vN = normalize(normalMatrix * normal);
          vV = -mv.xyz;
          vP = position;
          gl_Position = projectionMatrix * mv;
        }
      `,
      /* glsl */ `
        ${UNIFORM_DECL}
        varying vec3 vN;
        varying vec3 vV;
        varying vec3 vP;
        ${GLSL_NOISE}
        void main() {
          float f = pow(max(1.0 - max(dot(normalize(vN), normalize(vV)), 0.0), 0.0001), 1.6);
          float c = fbm(vP * 2.3 + vec3(0.0, uTime * 0.09, uTime * 0.06));
          float a = (c * 0.5 + f * 0.58) * (0.12 + uEnergy * 0.22) * uB;
          gl_FragColor = vec4(mix(uColor, vec3(1.0, 0.82, 0.72), c * 0.34), a);
        }
      `
    );
    spinGroup.add(new THREE.Mesh(track(new THREE.SphereGeometry(1.56, 48, 36)), hazeMat));

    const physicalGlassMat = track(
      new THREE.MeshPhysicalMaterial({
        color: 0x0f0708,
        roughness: 0.08,
        metalness: 0.05,
        clearcoat: 1.0,
        clearcoatRoughness: 0.06,
        ior: 1.58,
        envMapIntensity: 1.65,
        transparent: true,
        opacity: 0.14,
        depthWrite: false,
      })
    );
    const outerGlassGeom = track(new THREE.SphereGeometry(1.66, 64, 48));
    scene.add(new THREE.Mesh(outerGlassGeom, physicalGlassMat));

    const glassRimMat = makeAdditiveShader(
      /* glsl */ `
        ${UNIFORM_DECL}
        varying vec3 vN;
        varying vec3 vV;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vN = normalize(normalMatrix * normal);
          vV = -mv.xyz;
          gl_Position = projectionMatrix * mv;
        }
      `,
      /* glsl */ `
        ${UNIFORM_DECL}
        varying vec3 vN;
        varying vec3 vV;
        void main() {
          vec3 n = normalize(vN);
          vec3 v = normalize(vV);
          float f = pow(max(1.0 - max(dot(n, v), 0.0), 0.0001), 3.0);
          float s =
            pow(max(dot(n, normalize(vec3(-0.55, 0.6, 0.6))), 0.0001), 10.0) +
            0.7 * pow(max(dot(n, normalize(vec3(0.6, -0.55, 0.5))), 0.0001), 10.0);
          float a = (0.045 + f * 0.56 + f * s * 2.0) * (0.72 + uEnergy * 0.5) * uB;
          gl_FragColor = vec4(mix(uColor, vec3(1.0, 0.93, 0.89), min(f * s, 1.0)), a);
        }
      `
    );
    scene.add(new THREE.Mesh(track(new THREE.SphereGeometry(1.672, 64, 48)), glassRimMat));

    // 4. Inner energy core icosahedron + dual wireframe cages + 3 gyro rings
    const coreMat = makeAdditiveShader(
      /* glsl */ `
        ${UNIFORM_DECL}
        varying vec3 vN;
        varying vec3 vV;
        varying vec3 vP;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vN = normalize(normalMatrix * normal);
          vV = -mv.xyz;
          vP = position;
          gl_Position = projectionMatrix * mv;
        }
      `,
      /* glsl */ `
        ${UNIFORM_DECL}
        varying vec3 vN;
        varying vec3 vV;
        varying vec3 vP;
        ${GLSL_NOISE}
        void main() {
          float f = pow(max(1.0 - max(dot(normalize(vN), normalize(vV)), 0.0), 0.0001), 2.0);
          float c = fbm(vP * 4.0 + vec3(uTime * 0.5, -uTime * 0.3, uTime * 0.4));
          float c2 = fbm(vP * 7.8 - vec3(uTime * 0.65));
          float hh = clamp(c * 0.9 + c2 * 0.4 + f * 0.5, 0.0, 1.0);
          gl_FragColor = vec4(
            mix(uColor * 0.62, vec3(1.0, 0.91, 0.78), smoothstep(0.55, 1.0, hh)),
            (0.28 + hh * 0.72) * (0.5 + uEnergy) * uB
          );
        }
      `
    );
    const coreMesh = new THREE.Mesh(track(new THREE.IcosahedronGeometry(0.55, 4)), coreMat);
    spinGroup.add(coreMesh);

    const cage1 = new THREE.LineSegments(
      track(new THREE.WireframeGeometry(new THREE.IcosahedronGeometry(0.82, 1))),
      lineMat(0.45, 0.2)
    );
    const cage2 = new THREE.LineSegments(
      track(new THREE.WireframeGeometry(new THREE.IcosahedronGeometry(1.08, 0))),
      lineMat(0.3, 0.1)
    );
    spinGroup.add(cage1, cage2);

    const gyros = [0.68, 0.92, 1.2].map((radius, idx) => {
      const loop = new THREE.LineLoop(
        track(createCircleGeometry(radius, 96)),
        lineMat(0.6, 0.15)
      );
      loop.rotation.set(idx * 1.1, idx * 0.7, 0);
      loop.userData.speed = [0.7, -0.5, 0.4][idx];
      spinGroup.add(loop);
      return loop;
    });

    // 5. Globe latitude/longitude wireframe + 6 tilting great circles
    const gridPos: number[] = [];
    const globeR = 1.6;
    for (let lat = -60; lat <= 60; lat += 30) {
      const rr = Math.cos((lat * Math.PI) / 180) * globeR;
      const yy = Math.sin((lat * Math.PI) / 180) * globeR;
      for (let k = 0; k < 96; k++) {
        const a1 = (k / 96) * Math.PI * 2;
        const a2 = ((k + 1) / 96) * Math.PI * 2;
        gridPos.push(
          Math.cos(a1) * rr,
          yy,
          Math.sin(a1) * rr,
          Math.cos(a2) * rr,
          yy,
          Math.sin(a2) * rr
        );
      }
    }
    for (let lo = 0; lo < 12; lo++) {
      const ph = (lo / 12) * Math.PI;
      for (let k = 0; k < 64; k++) {
        const b1 = (k / 64) * Math.PI * 2;
        const b2 = ((k + 1) / 64) * Math.PI * 2;
        gridPos.push(
          Math.cos(ph) * Math.cos(b1) * globeR,
          Math.sin(b1) * globeR,
          Math.sin(ph) * Math.cos(b1) * globeR,
          Math.cos(ph) * Math.cos(b2) * globeR,
          Math.sin(b2) * globeR,
          Math.sin(ph) * Math.cos(b2) * globeR
        );
      }
    }
    const gridGeom = track(new THREE.BufferGeometry());
    gridGeom.setAttribute('position', new THREE.Float32BufferAttribute(gridPos, 3));
    spinGroup.add(new THREE.LineSegments(gridGeom, lineMat(0.08, 0)));

    const greatCircles: THREE.LineLoop[] = [];
    for (let g = 0; g < 6; g++) {
      const loop = new THREE.LineLoop(
        track(createCircleGeometry(1.605, 128)),
        lineMat(0.35, 0.1)
      );
      loop.rotation.set(Math.random() * Math.PI, Math.random() * Math.PI, Math.random() * Math.PI);
      loop.userData.w = (Math.random() - 0.5) * 0.18;
      spinGroup.add(loop);
      greatCircles.push(loop);
    }

    // 6. Great-circle traveling data arcs (state-reactive count)
    const arcs: DataArcEntry[] = [];
    const fillArc = (arc: DataArcEntry) => {
      randomUnitVector(_arcA);
      do {
        randomUnitVector(_arcB);
      } while (_arcA.angleTo(_arcB) < 0.7 || _arcA.angleTo(_arcB) > 2.0);
      const ang = _arcA.angleTo(_arcB);
      const attr = arc.geom.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i <= 48; i++) {
        const t = i / 48;
        _arcTmp
          .copy(_arcA)
          .lerp(_arcB, t)
          .normalize()
          .multiplyScalar(1.62 + (Math.sin(t * Math.PI) * 0.28 * ang) / 1.4);
        attr.setXYZ(i, _arcTmp.x, _arcTmp.y, _arcTmp.z);
      }
      attr.needsUpdate = true;
    };

    for (let i = 0; i < 8; i++) {
      const geom = track(new THREE.BufferGeometry());
      const ap = new Float32Array(49 * 3);
      const at = new Float32Array(49);
      for (let j = 0; j < 49; j++) at[j] = j / 48;
      geom.setAttribute('position', new THREE.BufferAttribute(ap, 3));
      geom.setAttribute('aT', new THREE.BufferAttribute(at, 1));
      const mat = makeAdditiveShader(
        /* glsl */ `
          attribute float aT;
          varying float vT;
          void main() {
            vT = aT;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        /* glsl */ `
          ${UNIFORM_DECL}
          uniform float uHead;
          uniform float uVis;
          varying float vT;
          void main() {
            float d = uHead - vT;
            float a = step(0.0, d) * smoothstep(0.6, 0.0, d) + smoothstep(0.04, 0.0, abs(d)) * 1.5;
            gl_FragColor = vec4(mix(uColor, vec3(1.0), 0.45), clamp(a, 0.0, 1.0) * uVis * uB);
          }
        `,
        { uHead: { value: 0 }, uVis: { value: 0 } }
      );
      const entry: DataArcEntry = {
        geom,
        mat,
        phase: Math.random(),
        speed: 0.3 + Math.random() * 0.3,
      };
      fillArc(entry);
      spinGroup.add(new THREE.Line(geom, mat));
      arcs.push(entry);
    }

    // 7. Camera-facing HUD assembly (rings, tick compass, crosshairs, scanner sweep, orbital reticles, spokes, ripples, wave)
    const hud = new THREE.Group();
    scene.add(hud);

    const makeRing = (
      r0: number,
      r1: number,
      opacity: number,
      whiteMix = 0,
      thetaStart = 0,
      thetaLength = Math.PI * 2
    ) =>
      new THREE.Mesh(
        track(new THREE.RingGeometry(r0, r1, 96, 1, thetaStart, thetaLength)),
        meshMat(opacity, whiteMix)
      );

    hud.add(makeRing(1.745, 1.754, 0.56, 0.1));
    hud.add(makeRing(1.8, 1.805, 0.42, 0));
    hud.add(makeRing(2.0, 2.004, 0.28, 0));

    const makeDashedRing = (radius: number, dashSize: number, gapSize: number, opacity: number, whiteMix = 0.1) => {
      const loop = new THREE.LineLoop(
        track(createCircleGeometry(radius, 200)),
        registerTint(
          new THREE.LineDashedMaterial({ color: 0xffffff, dashSize, gapSize }),
          opacity,
          whiteMix
        )
      );
      loop.computeLineDistances();
      hud.add(loop);
      return loop;
    };

    makeDashedRing(2.34, 0.05, 0.07, 0.32, 0);
    const dashRings = [
      makeDashedRing(2.12, 0.15, 0.08, 0.42, 0.1),
      makeDashedRing(1.66, 0.03, 0.03, 0.32, 0.1),
      makeDashedRing(2.83, 0.35, 0.2, 0.3, 0.1),
    ];
    const dashSpeeds = [0.25, -0.4, 0.1];

    // 120 precision compass ticks
    const tickPos: number[] = [];
    for (let tk = 0; tk < 120; tk++) {
      const ta = (tk / 120) * Math.PI * 2;
      const r0 = 1.87;
      const r1 = tk % 10 === 0 ? 1.99 : tk % 5 === 0 ? 1.94 : 1.91;
      tickPos.push(Math.cos(ta) * r0, Math.sin(ta) * r0, 0, Math.cos(ta) * r1, Math.sin(ta) * r1, 0);
    }
    const tickGeom = track(new THREE.BufferGeometry());
    tickGeom.setAttribute('position', new THREE.Float32BufferAttribute(tickPos, 3));
    const ticks = new THREE.LineSegments(tickGeom, lineMat(0.52, 0));
    hud.add(ticks);

    // 3 counter-rotating segmented HUD arc rings
    const ringA = new THREE.Group();
    const ringB = new THREE.Group();
    const ringC = new THREE.Group();
    hud.add(ringA, ringB, ringC);
    ringA.add(
      makeRing(2.07, 2.1, 0.95, 0.15, 0.2, 1.3),
      makeRing(2.07, 2.1, 0.95, 0.15, 2.4, 0.7),
      makeRing(2.07, 2.1, 0.95, 0.15, 4.0, 1.9)
    );
    ringB.add(
      makeRing(2.19, 2.208, 0.82, 0.1, 1.0, 0.9),
      makeRing(2.19, 2.208, 0.82, 0.1, 3.6, 1.5),
      makeRing(2.19, 2.208, 0.42, 0, 5.7, 0.4)
    );
    ringC.add(
      makeRing(1.69, 1.706, 0.72, 0.2, 0.6, 1.0),
      makeRing(1.69, 1.706, 0.72, 0.2, 3.2, 0.6),
      makeRing(1.69, 1.706, 0.52, 0.1, 4.5, 0.9)
    );

    // Cardinal crosshairs
    const crossPos: number[] = [];
    for (let cc = 0; cc < 4; cc++) {
      const ca = cc * (Math.PI / 2);
      crossPos.push(
        Math.cos(ca) * 2.42,
        Math.sin(ca) * 2.42,
        0,
        Math.cos(ca) * 2.62,
        Math.sin(ca) * 2.62,
        0
      );
    }
    const crossGeom = track(new THREE.BufferGeometry());
    crossGeom.setAttribute('position', new THREE.Float32BufferAttribute(crossPos, 3));
    hud.add(new THREE.LineSegments(crossGeom, lineMat(0.62, 0.1)));

    // Radial spokes
    const spokePos: number[] = [];
    for (let sk = 0; sk < 44; sk++) {
      const sa = (sk / 44) * Math.PI * 2;
      const s0 = sk % 6 === 0 ? 1.76 : 2.22;
      const s1 = sk % 6 === 0 ? 2.1 : 2.27;
      spokePos.push(
        Math.cos(sa) * s0,
        Math.sin(sa) * s0,
        0,
        Math.cos(sa) * s1,
        Math.sin(sa) * s1,
        0
      );
    }
    const spokeGeom = track(new THREE.BufferGeometry());
    spokeGeom.setAttribute('position', new THREE.Float32BufferAttribute(spokePos, 3));
    const spokes = new THREE.LineSegments(spokeGeom, lineMat(0.32, 0.1));
    hud.add(spokes);

    // Radar sweep disc
    const sweepMat = makeAdditiveShader(
      /* glsl */ `
        varying vec2 vU;
        void main() {
          vU = position.xy;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      /* glsl */ `
        ${UNIFORM_DECL}
        uniform float uA;
        varying vec2 vU;
        void main() {
          float a = atan(vU.y, vU.x);
          float d = mod(uA - a, 6.2831853);
          float r = length(vU);
          float m = smoothstep(0.3, 1.7, r);
          float v = smoothstep(1.3, 0.0, d) * m * (0.12 + uEnergy * 0.25) + smoothstep(0.03, 0.0, d) * 0.4 * m;
          gl_FragColor = vec4(uColor, v * uB);
        }
      `,
      { uA: { value: 0 } }
    );
    const sweepDisc = new THREE.Mesh(track(new THREE.CircleGeometry(1.74, 64)), sweepMat);
    hud.add(sweepDisc);

    // 3 orbital reticle rings
    const orbConfigs: [number, number, number, number, number][] = [
      [2.5, 12, 0.075, 0.082, 1],
      [2.72, 20, 0.045, 0.052, -1],
      [2.94, 30, 0.03, 0.036, 1],
    ];
    const orbGroups = orbConfigs.map(([cr, count, rIn, rOut, dir], ix) => {
      const grp = new THREE.Group();
      const nodeRingGeom = track(new THREE.RingGeometry(rIn, rOut, 24));
      const nodeDotGeom = track(new THREE.CircleGeometry(rIn * 0.5, 10));
      for (let i = 0; i < count; i++) {
        const a = (i / count) * Math.PI * 2;
        const m = new THREE.Mesh(nodeRingGeom, meshMat(0.62 - ix * 0.1, 0.1));
        m.position.set(Math.cos(a) * cr, Math.sin(a) * cr, 0);
        m.scale.setScalar(1 + (i % 3) * 0.45);
        grp.add(m);
        if (i % 3 === 0) {
          const dt = new THREE.Mesh(nodeDotGeom, meshMat(0.92, 0.4));
          dt.position.copy(m.position);
          grp.add(dt);
        }
      }
      grp.add(
        new THREE.LineLoop(track(createCircleGeometry(cr, 128)), lineMat(0.18, 0))
      );
      grp.userData.speed = dir * (0.12 + ix * 0.05);
      hud.add(grp);
      return grp;
    });

    // Expanding audio ripples + shockwave + circular waveform ring
    const rippleMeshes: THREE.Mesh[] = [];
    const rippleTints: TintedEntry[] = [];
    for (let i = 0; i < 3; i++) {
      const m = makeRing(0.994, 1.0, 0.5, 0.1);
      hud.add(m);
      rippleMeshes.push(m);
      rippleTints.push(tints[tints.length - 1]);
    }

    const shockwave = makeRing(0.988, 1.0, 0.0, 0.5);
    hud.add(shockwave);
    const shockTint = tints[tints.length - 1];

    const WAVE_SEGMENTS = 180;
    const waveGeom = track(new THREE.BufferGeometry());
    const wavePos = new Float32Array((WAVE_SEGMENTS + 1) * 3);
    waveGeom.setAttribute('position', new THREE.BufferAttribute(wavePos, 3));
    const waveLine = new THREE.Line(waveGeom, lineMat(0.35, 0.15));
    hud.add(waveLine);
    const waveAttr = waveGeom.attributes.position as THREE.BufferAttribute;

    // 8. Ambient dust particles + erupting embers (scaled cleanly on mobile GPUs)
    const dustCount = isConstrainedDevice ? 240 : 420;
    const dustPos = new Float32Array(dustCount * 3);
    for (let i = 0; i < dustCount; i++) {
      const dr = 1.9 + Math.random() * 1.5;
      const da = Math.random() * Math.PI * 2;
      dustPos[i * 3] = Math.cos(da) * dr;
      dustPos[i * 3 + 1] = (Math.random() - 0.5) * 4.4;
      dustPos[i * 3 + 2] = Math.sin(da) * dr;
    }
    const dustGeom = track(new THREE.BufferGeometry());
    dustGeom.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
    const dustMat = registerTint(
      new THREE.PointsMaterial({ color: 0xffffff, size: 0.032, sizeAttenuation: true }),
      0.55,
      0.2
    );
    const dustPoints = new THREE.Points(dustGeom, dustMat);
    scene.add(dustPoints);

    const emberCount = isConstrainedDevice ? 280 : 500;
    const emberPos = new Float32Array(emberCount * 3);
    const emberSeed = new Float32Array(emberCount);
    const tmpDir = new THREE.Vector3();
    for (let i = 0; i < emberCount; i++) {
      randomUnitVector(tmpDir);
      emberPos[i * 3] = tmpDir.x;
      emberPos[i * 3 + 1] = tmpDir.y;
      emberPos[i * 3 + 2] = tmpDir.z;
      emberSeed[i] = Math.random();
    }
    const emberGeom = track(new THREE.BufferGeometry());
    emberGeom.setAttribute('position', new THREE.BufferAttribute(emberPos, 3));
    emberGeom.setAttribute('aS', new THREE.BufferAttribute(emberSeed, 1));
    const emberMat = makeAdditiveShader(
      /* glsl */ `
        ${UNIFORM_DECL}
        uniform float uPx;
        uniform float uBurn;
        attribute float aS;
        varying float vA;
        void main() {
          vec3 d = normalize(position);
          float life = fract(uTime * (0.08 + aS * 0.12) + aS * 7.0);
          float r = 1.65 + life * (0.9 + uBurn * 1.15);
          vec3 p = d * r + vec3(sin(uTime * 0.7 + aS * 20.0), cos(uTime * 0.5 + aS * 13.0), 0.0) * 0.06 * life;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          vA = (1.0 - life) * smoothstep(0.0, 0.08, life) * (0.3 + uEnergy * 0.9 + uBurn) * uB;
          gl_PointSize = max(1.0, uPx * (1.55 + aS * 1.6) * (1.0 - life * 0.5) * 8.6 / max(-mv.z, 0.1));
          gl_Position = projectionMatrix * mv;
        }
      `,
      /* glsl */ `
        ${UNIFORM_DECL}
        varying float vA;
        void main() {
          float d = length(gl_PointCoord - 0.5);
          float a = smoothstep(0.5, 0.0, d);
          gl_FragColor = vec4(mix(uColor, vec3(1.0, 0.8, 0.6), 0.5), a * clamp(vA, 0.0, 1.0));
        }
      `,
      { uPx: { value: 2.3 }, uBurn: { value: 0 } }
    );
    spinGroup.add(new THREE.Points(emberGeom, emberMat));

    // 9. Selective multi-pass bloom pipeline (outputs feathered premultiplied alpha so zero dark box appears)
    const rtScene = track(new THREE.WebGLRenderTarget(2, 2));
    const rtBlurA = track(new THREE.WebGLRenderTarget(2, 2));
    const rtBlurB = track(new THREE.WebGLRenderTarget(2, 2));
    const rtBlurC = track(new THREE.WebGLRenderTarget(2, 2));
    const rtBlurD = track(new THREE.WebGLRenderTarget(2, 2));

    const FULL_VS = /* glsl */ `
      precision highp float;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }
    `;

    const makeFullMat = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>) =>
      track(
        new THREE.ShaderMaterial({
          vertexShader: FULL_VS,
          fragmentShader,
          uniforms,
          depthTest: false,
          depthWrite: false,
        })
      );

    const matBright = makeFullMat(
      /* glsl */ `
        precision highp float;
        uniform sampler2D t;
        varying vec2 vUv;
        void main() {
          vec3 c = texture2D(t, vUv).rgb * 1.32;
          gl_FragColor = vec4(max(c - 0.22, 0.0), 1.0);
        }
      `,
      { t: { value: null } }
    );

    const matBlur = makeFullMat(
      /* glsl */ `
        precision highp float;
        uniform sampler2D t;
        uniform vec2 d;
        varying vec2 vUv;
        void main() {
          vec3 c = texture2D(t, vUv).rgb * 0.227;
          c += (texture2D(t, vUv + d).rgb + texture2D(t, vUv - d).rgb) * 0.194;
          c += (texture2D(t, vUv + d * 2.0).rgb + texture2D(t, vUv - d * 2.0).rgb) * 0.121;
          c += (texture2D(t, vUv + d * 3.0).rgb + texture2D(t, vUv - d * 3.0).rgb) * 0.054;
          c += (texture2D(t, vUv + d * 4.0).rgb + texture2D(t, vUv - d * 4.0).rgb) * 0.016;
          gl_FragColor = vec4(c, 1.0);
        }
      `,
      { t: { value: null }, d: { value: new THREE.Vector2() } }
    );

    const matComp = makeFullMat(
      /* glsl */ `
        precision highp float;
        uniform sampler2D tS;
        uniform sampler2D tA;
        uniform sampler2D tC;
        uniform float uBl;
        varying vec2 vUv;
        void main() {
          vec3 s = texture2D(tS, vUv).rgb;
          vec3 b = texture2D(tA, vUv).rgb * 0.85 + texture2D(tC, vUv).rgb * 1.15;
          vec3 raw = s + b * uBl;
          vec3 mapped = 1.0 - exp(-raw * 1.32);
          float radial = length(vUv - 0.5) * 2.0;
          float edge = 1.0 - smoothstep(0.76, 1.0, radial);
          vec3 premul = mapped * edge;
          float alpha = clamp(max(premul.r, max(premul.g, premul.b)) * 2.15, 0.0, 1.0);
          gl_FragColor = vec4(premul, alpha);
        }
      `,
      {
        tS: { value: null },
        tA: { value: null },
        tC: { value: null },
        uBl: { value: 1.0 },
      }
    );

    const fullQuad = new THREE.Mesh(track(new THREE.PlaneGeometry(2, 2)), matBright);
    fullQuad.frustumCulled = false;
    const fullScene = new THREE.Scene();
    const fullCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    fullScene.add(fullQuad);

    const runPass = (material: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget | null) => {
      fullQuad.material = material;
      renderer.setRenderTarget(target);
      renderer.render(fullScene, fullCam);
    };

    const runBlur = (
      src: THREE.WebGLRenderTarget,
      tmp: THREE.WebGLRenderTarget,
      w: number,
      h: number,
      iterations: number
    ) => {
      for (let i = 0; i < iterations; i++) {
        matBlur.uniforms.t.value = src.texture;
        (matBlur.uniforms.d.value as THREE.Vector2).set(1.4 / w, 0);
        runPass(matBlur, tmp);
        matBlur.uniforms.t.value = tmp.texture;
        (matBlur.uniforms.d.value as THREE.Vector2).set(0, 1.4 / h);
        runPass(matBlur, src);
      }
    };

    let blurW = 2;
    let blurH = 2;
    const resize = () => {
      const w = Math.max(1, container.clientWidth);
      const h = Math.max(1, container.clientHeight);
      camera.aspect = w / h;
      const aspectScale = w < h ? h / w : 1;
      camera.position.set(0, 0, CAMERA_Z * aspectScale);
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);

      const pw = Math.max(2, Math.floor(w * dpr));
      const ph = Math.max(2, Math.floor(h * dpr));
      rtScene.setSize(pw, ph);
      blurW = Math.max(2, pw >> 2);
      blurH = Math.max(2, ph >> 2);
      rtBlurA.setSize(blurW, blurH);
      rtBlurB.setSize(blurW, blurH);
      rtBlurC.setSize(Math.max(2, blurW >> 1), Math.max(2, blurH >> 1));
      rtBlurD.setSize(Math.max(2, blurW >> 1), Math.max(2, blurH >> 1));

      const pxScale = 2.25 * dpr * Math.min(1.35, Math.max(0.62, h / 460));
      dotMat.uniforms.uPx.value = pxScale;
      emberMat.uniforms.uPx.value = pxScale;
    };

    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(container);
    resize();

    // 10. Pointer quaternion arcball drag with inertia damping & tap-vs-drag discrimination
    const dragQuat = new THREE.Quaternion();
    let isDragging = false;
    let activePointerId: number | null = null;
    let lastX = 0;
    let lastY = 0;
    let startX = 0;
    let startY = 0;
    let totalDragDist = 0;
    let velX = 0;
    let velY = 0;

    const canvasEl = renderer.domElement;

    const onPointerDown = (e: PointerEvent) => {
      isDragging = true;
      activePointerId = e.pointerId;
      startX = e.clientX;
      startY = e.clientY;
      lastX = e.clientX;
      lastY = e.clientY;
      totalDragDist = 0;
      velX = 0;
      velY = 0;
      try {
        canvasEl.setPointerCapture(e.pointerId);
      } catch {
        // Safe fallback on WebViews without pointer capture
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!isDragging || activePointerId !== e.pointerId) return;
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      lastX = e.clientX;
      lastY = e.clientY;
      totalDragDist = Math.hypot(e.clientX - startX, e.clientY - startY);
      if (reducedRef.current) return;
      applyDragDeltaQuaternion(dragQuat, dx, dy, 0.0085);
      velX = dx;
      velY = dy;
    };

    const endDrag = (e: PointerEvent) => {
      if (!isDragging || (activePointerId !== null && e.pointerId !== activePointerId)) return;
      const wasTap = totalDragDist < 6;
      isDragging = false;
      try {
        if (activePointerId !== null) {
          canvasEl.releasePointerCapture(activePointerId);
        }
      } catch {
        // Ignore if already released
      }
      activePointerId = null;
      if (wasTap) {
        onClickRef.current?.();
      }
    };

    canvasEl.addEventListener('pointerdown', onPointerDown);
    canvasEl.addEventListener('pointermove', onPointerMove);
    canvasEl.addEventListener('pointerup', endDrag);
    canvasEl.addEventListener('pointercancel', endDrag);
    canvasEl.addEventListener('lostpointercapture', endDrag);

    // 11. Animation loop (zero per-frame allocations)
    const clock = new THREE.Clock();
    let rafId = 0;
    let energy = initEnergy;
    let smoothAudio = 0;
    let sweepAngle = 0;

    const animate = () => {
      rafId = window.requestAnimationFrame(animate);
      const dt = Math.min(clock.getDelta(), 0.04);
      const t = clock.elapsedTime;
      const curState = stateRef.current;
      const spec = STATE_SPECS[curState];
      const intMult = INTENSITY_MULT[intensityRef.current];
      const motion = reducedRef.current ? 0 : 1;

      const targetEnergy = spec.power * intMult;
      energy += (targetEnergy - energy) * (1 - Math.exp(-3.4 * dt));

      const rawAmp = Math.max(0, Math.min(1, ampRef.current));
      smoothAudio += (rawAmp - smoothAudio) * (1 - Math.exp(-12 * dt));

      const pulse = transitionPulseRef.current;
      pulse.burst = Math.max(0, pulse.burst - dt * 0.72);
      pulse.kick = Math.max(0, pulse.kick - dt * 1.25);
      pulse.punch = Math.max(0, pulse.punch - dt * 1.85);
      if (motion && Math.random() < dt * (0.08 + energy * 0.25)) {
        pulse.burst = Math.max(pulse.burst, 0.5);
      }

      const e = Math.min(1, Math.max(0, energy + smoothAudio * 0.35 + pulse.burst * 0.3));

      resolveReactorColor(curState, toneRef.current, _targetColor);
      sharedColor.lerp(_targetColor, 1 - Math.exp(-4.5 * dt));
      physicalGlassMat.emissive.copy(sharedColor);
      physicalGlassMat.emissiveIntensity = 0.08 + e * 0.14;

      let brightness = 1;
      if (curState === 'ERROR') {
        brightness = Math.sin(t * 24) > 0.78 ? 0.52 : 0.96;
      } else if (curState === 'SLEEPING') {
        brightness = 0.7 + 0.3 * Math.sin(t * 0.85);
      }

      sharedUniforms.uTime.value = t;
      sharedUniforms.uEnergy.value = e;
      sharedUniforms.uAudio.value = smoothAudio;
      sharedUniforms.uB.value = brightness;

      // Apply inertia damping after pointer release; keep user-rotated angle (no snap-back)
      if (!isDragging && motion && (Math.abs(velX) > 0.02 || Math.abs(velY) > 0.02)) {
        _qVelY.setFromAxisAngle(_axisY, velX * 0.0085);
        _qVelX.setFromAxisAngle(_axisX, velY * 0.0085);
        dragQuat.premultiply(_qVelY);
        dragQuat.premultiply(_qVelX);
        dragQuat.normalize();
        const damp = Math.exp(-4.6 * dt);
        velX *= damp;
        velY *= damp;
      }
      dragGroup.quaternion.copy(dragQuat);

      if (motion) {
        const thinkBoost = curState === 'THINKING' ? 1.85 : curState === 'EXECUTING' ? 1.45 : 1;
        const kickBoost = thinkBoost * (1 + pulse.kick * 3.8);
        spinGroup.rotation.y += dt * spec.spin * 2.4 * (1 + e * 0.85 + pulse.kick * 2.4);
        ringA.rotation.z -= dt * (0.3 + e * 0.78) * kickBoost;
        ringB.rotation.z += dt * (0.22 + e * 0.6) * kickBoost;
        ringC.rotation.z -= dt * 0.45 * kickBoost;
        ticks.rotation.z += dt * 0.032;
        dustPoints.rotation.y += dt * 0.03;
        spokes.rotation.z += dt * 0.05;
        sweepAngle = (sweepAngle + dt * (curState === 'THINKING' ? 2.4 : 0.92)) % (Math.PI * 2);

        for (let i = 0; i < greatCircles.length; i++) {
          greatCircles[i].rotation.z += dt * (greatCircles[i].userData.w as number);
        }
        for (let i = 0; i < orbGroups.length; i++) {
          orbGroups[i].rotation.z +=
            dt * (orbGroups[i].userData.speed as number) * (2 + e * 2 + pulse.kick * 5);
        }
        for (let i = 0; i < dashRings.length; i++) {
          dashRings[i].rotation.z += dt * dashSpeeds[i];
        }
        for (let i = 0; i < gyros.length; i++) {
          const s = gyros[i].userData.speed as number;
          gyros[i].rotation.x += dt * s;
          gyros[i].rotation.y += dt * s * 0.6;
        }
        cage1.rotation.y += dt * 0.5;
        cage1.rotation.x += dt * 0.2;
        cage2.rotation.y -= dt * 0.35;
      }

      // Sync tinted HUD materials
      for (let i = 0; i < tints.length; i++) {
        const entry = tints[i];
        entry.mat.color.copy(sharedColor).lerp(_whiteTint, entry.whiteMix);
        entry.mat.opacity = entry.baseOpacity * (0.5 + 0.72 * e) * brightness;
      }

      glowMat.color.copy(sharedColor);
      glowMat.opacity = (0.24 + e * 0.34) * brightness;
      glowSprite.scale.setScalar(7.4 * (1 + pulse.punch * 0.14 + e * 0.05));

      // State-reactive data arcs
      for (let i = 0; i < arcs.length; i++) {
        const arc = arcs[i];
        const active = i < spec.arcs && motion === 1;
        if (active) {
          arc.phase += dt * arc.speed;
          if (arc.phase > 1.4) {
            arc.phase = 0;
            arc.speed = 0.3 + Math.random() * 0.35;
            fillArc(arc);
          }
        }
        arc.mat.uniforms.uHead.value = arc.phase;
        arc.mat.uniforms.uVis.value +=
          ((active ? 1 : 0) - arc.mat.uniforms.uVis.value) * Math.min(1, dt * 4);
      }

      // Audio ripples
      const rippleStrength =
        curState === 'LISTENING'
          ? 0.9 + smoothAudio * 0.5
          : curState === 'SPEAKING'
            ? smoothAudio * 1.6
            : 0;
      for (let i = 0; i < rippleMeshes.length; i++) {
        const ph = (t * 0.45 * motion + i / 3) % 1;
        rippleMeshes[i].scale.setScalar(1.78 + ph * 0.6);
        rippleTints[i].baseOpacity = (1 - ph) * 0.55 * Math.min(1, Math.max(0, rippleStrength));
      }

      // Live circular audio waveform
      const waveAmp = curState === 'SPEAKING' || curState === 'LISTENING' ? smoothAudio : 0;
      for (let w = 0; w <= WAVE_SEGMENTS; w++) {
        const ang = (w / WAVE_SEGMENTS) * Math.PI * 2;
        const rr =
          1.755 +
          waveAmp *
            0.17 *
            (Math.sin(ang * 7 + t * 8) * 0.5 +
              Math.sin(ang * 13 - t * 5) * 0.35 +
              Math.sin(ang * 3 + t * 3) * 0.15);
        waveAttr.setXYZ(w, Math.cos(ang) * rr, Math.sin(ang) * rr, 0);
      }
      waveAttr.needsUpdate = true;

      sweepMat.uniforms.uA.value = sweepAngle;
      coreMesh.scale.setScalar(1 + smoothAudio * 0.3 + Math.sin(t * 3) * 0.04 + pulse.burst * 0.2);
      emberMat.uniforms.uBurn.value = pulse.burst;
      shockwave.scale.setScalar(1.7 + (1 - pulse.burst) * 1.3);
      shockTint.baseOpacity = pulse.burst * 0.78;
      tiltGroup.scale.setScalar(1 + pulse.punch * 0.06);
      hud.rotation.x = Math.sin(t * 0.35) * 0.09 * motion;
      hud.rotation.y = Math.cos(t * 0.28) * 0.11 * motion;

      if (bloomDisabled) {
        renderer.setRenderTarget(null);
        renderer.render(scene, camera);
        return;
      }

      try {
        renderer.setRenderTarget(rtScene);
        renderer.render(scene, camera);
        matBright.uniforms.t.value = rtScene.texture;
        runPass(matBright, rtBlurA);
        runBlur(rtBlurA, rtBlurB, blurW, blurH, bloomPassA);

        matBlur.uniforms.t.value = rtBlurA.texture;
        (matBlur.uniforms.d.value as THREE.Vector2).set(0, 0);
        runPass(matBlur, rtBlurC);
        runBlur(rtBlurC, rtBlurD, Math.max(2, blurW >> 1), Math.max(2, blurH >> 1), bloomPassB);

        matComp.uniforms.tS.value = rtScene.texture;
        matComp.uniforms.tA.value = rtBlurA.texture;
        matComp.uniforms.tC.value = rtBlurC.texture;
        matComp.uniforms.uBl.value = 0.95 + pulse.burst * 1.25 + pulse.punch * 0.65;
        runPass(matComp, null);
      } catch {
        bloomDisabled = true;
      }
    };

    animate();

    return () => {
      window.cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      renderer.debug.onShaderError = prevShaderErr;
      canvasEl.removeEventListener('pointerdown', onPointerDown);
      canvasEl.removeEventListener('pointermove', onPointerMove);
      canvasEl.removeEventListener('pointerup', endDrag);
      canvasEl.removeEventListener('pointercancel', endDrag);
      canvasEl.removeEventListener('lostpointercapture', endDrag);
      canvasEl.removeEventListener('webglcontextlost', handleContextLost);
      canvasEl.removeEventListener('webglcontextrestored', handleContextRestored);

      for (let i = 0; i < disposables.length; i++) {
        disposables[i].dispose();
      }
      renderer.dispose();
      if (canvasEl.parentNode === container) {
        container.removeChild(canvasEl);
      }
    };
  }, []);

  const stateMeta = REACTOR_STATE_META[state] ?? REACTOR_STATE_META.IDLE;
  const activePalette = ACCENT_TONE_STYLES[accentTone] ?? ACCENT_TONE_STYLES.crimson;

  return (
    <div
      className="relative flex flex-col items-center justify-center select-none"
      style={{ width: `min(100%, ${size}px)` }}
    >
      <div
        ref={mountRef}
        role="button"
        tabIndex={0}
        aria-label={`MOSHI 3D holographic reactor — ${stateMeta.label}. Drag to rotate in 3D, tap to toggle microphone.`}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onClick?.();
          }
        }}
        className="relative w-full aspect-square cursor-grab active:cursor-grabbing focus:outline-none"
      >
        {webglLost && (
          <button
            type="button"
            onClick={onClick}
            className="absolute inset-4 rounded-full moshi-glass-chrome flex flex-col items-center justify-center text-center p-6 cursor-pointer"
          >
            <span
              className="w-16 h-16 rounded-full mb-3 border border-white/20"
              style={{
                background: `radial-gradient(circle, ${activePalette.energyHex}, ${activePalette.primaryHex} 55%, ${activePalette.secondaryHex})`,
                boxShadow: `0 0 36px ${activePalette.primaryHex}88`,
              }}
            />
            <span className="text-[10px] font-mono tracking-[0.22em] uppercase text-[var(--moshi-text)]">
              {stateMeta.label}
            </span>
            <span className="text-[10px] font-mono tracking-[0.14em] text-[var(--moshi-muted)] mt-1">
              WebGL paused — tap to talk
            </span>
          </button>
        )}
      </div>

      <div className="mt-1 flex flex-col items-center gap-0.5 pointer-events-none">
        <div className="flex items-center gap-2">
          <span
            className="w-1.5 h-1.5 rounded-full"
            style={{
              backgroundColor: activePalette.primaryHex,
              boxShadow: `0 0 8px ${activePalette.primaryHex}`,
            }}
          />
          <span className="text-[11px] font-mono tracking-[0.34em] uppercase text-[var(--moshi-text)] font-semibold">
            {caption ? caption : stateMeta.label}
          </span>
        </div>
        <span className="text-[9px] font-mono tracking-[0.24em] uppercase text-[var(--moshi-muted)]">
          DRAG TO SPIN 3D
        </span>
      </div>
    </div>
  );
};
