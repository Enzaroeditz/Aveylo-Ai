import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  Box,
  Camera,
  ChevronDown,
  ChevronUp,
  RotateCcw,
  Shirt,
  Sparkles,
  Upload,
} from 'lucide-react';
import { MOSHI_FULLBODY_OUTFITS } from '../assets/moshiCharacterAssets';
import {
  clearActiveThreeModel,
  loadActiveThreeModel,
  saveActiveThreeModel,
  type StoredThreeModelPackage,
} from '../character/modelStorage';
import { validateCharacterModelHeader } from '../character/modelValidator';
import { createThreeRuntimeRendererRegistry } from '../character/rendererRegistry';
import {
  loadThreeCharacterFromBuffer,
  type LoadedThreeCharacter,
} from '../character/threeModelLoader';
import { CHARACTER_STATE_META } from '../theme/moshiTheme';
import {
  OUTFIT_OPTIONS,
  type AccentTone,
  type CharacterState,
  type CharacterViewMode,
  type OutfitId,
} from '../types/moshi';

type CameraPreset = 'full' | 'upper' | 'face';
const THREE_REGISTRY = createThreeRuntimeRendererRegistry();

interface Moshi3DStageProps {
  state: CharacterState;
  amplitude: number;
  outfit: OutfitId;
  accentTone: AccentTone;
  reducedMotion: boolean;
  onSelectOutfit: (outfit: OutfitId) => void;
  onSwitchViewMode: (mode: CharacterViewMode) => void;
  onCharacterTap: () => void;
  className?: string;
}

const CAMERA_PRESETS: Record<
  CameraPreset,
  { label: string; pos: [number, number, number]; target: [number, number, number] }
> = {
  full: {
    label: 'Full Body',
    pos: [0.16, 0.03, 3.68],
    target: [0, -0.04, 0],
  },
  upper: {
    label: 'Upper',
    pos: [0.12, 0.54, 2.34],
    target: [0, 0.44, 0],
  },
  face: {
    label: 'Face',
    pos: [0.07, 0.9, 1.48],
    target: [0, 0.84, 0],
  },
};

const ACCENT_HEX: Record<AccentTone, string> = {
  sakura: '#FF6FA8',
  botanical: '#34D399',
  diner: '#FFC233',
  ultron: '#FF2424',
  crimson: '#FF3030',
  solar: '#FF6A35',
  blood: '#D91E2A',
  ghost: '#E5E5E5',
  teal: '#FF2424',
  cyan: '#FF6A35',
  ice: '#E5E5E5',
};

// Reusable scratch objects outside animation loop (zero per-frame GC)
const _tmpVec = new THREE.Vector3();
const _tmpTarget = new THREE.Vector3();
const _tmpColor = new THREE.Color();
const _dummy = new THREE.Object3D();

function detectSoftwareGl(gl: WebGLRenderingContext | WebGL2RenderingContext): boolean {
  try {
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    if (!ext) return false;
    const rendererStr = String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '');
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(rendererStr);
  } catch {
    return false;
  }
}

function createRadialShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(128, 128, 12, 128, 128, 124);
    grad.addColorStop(0, 'rgba(2, 6, 12, 0.72)');
    grad.addColorStop(0.55, 'rgba(2, 6, 12, 0.28)');
    grad.addColorStop(1, 'rgba(2, 6, 12, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 256);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

interface OutfitTexturePair {
  colorTex: THREE.CanvasTexture;
  depthTex: THREE.DataTexture;
}

/**
 * Generates both:
 * 1) Clean border flood-filled RGBA cutout texture (keeps dark boots/skirts 100% opaque).
 * 2) Smooth anatomical distance-field Depth Texture so MOSHI has true sculpted 3D relief
 *    and normal-mapped lighting rather than looking flat like paper or blocky like a toy.
 */
function buildCutoutAndDepthTextures(
  img: HTMLImageElement,
  maxAnisotropy: number
): OutfitTexturePair {
  const maxHeight = 1024;
  const scale = img.height > maxHeight ? maxHeight / img.height : 1;
  const w = Math.max(2, Math.round(img.width * scale));
  const h = Math.max(2, Math.round(img.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });

  // Depth map resolution (1/2 scale for ultra-fast smooth Chamfer transform)
  const dw = Math.max(2, Math.round(w * 0.5));
  const dh = Math.max(2, Math.round(h * 0.5));
  const depthBytes = new Uint8Array(dw * dh * 4);

  if (ctx) {
    ctx.drawImage(img, 0, 0, w, h);
    const imgData = ctx.getImageData(0, 0, w, h);
    const data = imgData.data;

    const corners = [
      2 * w + 2,
      2 * w + (w - 3),
      (h - 3) * w + 2,
      (h - 3) * w + (w - 3),
    ];
    let bgR = 0;
    let bgG = 0;
    let bgB = 0;
    for (const idx of corners) {
      const p = idx * 4;
      bgR += data[p];
      bgG += data[p + 1];
      bgB += data[p + 2];
    }
    bgR /= corners.length;
    bgG /= corners.length;
    bgB /= corners.length;

    const total = w * h;
    const visited = new Uint8Array(total);
    const isBg = new Uint8Array(total);
    const queue = new Int32Array(total);
    let head = 0;
    let tail = 0;

    const hardDistSq = 28 * 28;
    const tryEnqueue = (idx: number) => {
      if (visited[idx]) return;
      visited[idx] = 1;
      const p = idx * 4;
      const dr = data[p] - bgR;
      const dg = data[p + 1] - bgG;
      const db = data[p + 2] - bgB;
      const distSq = dr * dr + dg * dg + db * db;
      const maxChan = Math.max(data[p], data[p + 1], data[p + 2]);
      if (distSq < hardDistSq && maxChan < 64) {
        isBg[idx] = 1;
        queue[tail++] = idx;
      }
    };

    for (let x = 0; x < w; x++) {
      tryEnqueue(x);
      tryEnqueue((h - 1) * w + x);
    }
    for (let y = 0; y < h; y++) {
      tryEnqueue(y * w);
      tryEnqueue(y * w + (w - 1));
    }

    while (head < tail) {
      const idx = queue[head++];
      const x = idx % w;
      const y = (idx / w) | 0;
      if (x > 0) tryEnqueue(idx - 1);
      if (x < w - 1) tryEnqueue(idx + 1);
      if (y > 0) tryEnqueue(idx - w);
      if (y < h - 1) tryEnqueue(idx + w);
    }

    for (let i = 0; i < total; i++) {
      if (isBg[i]) {
        data[i * 4 + 3] = 0;
      }
    }

    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const idx = y * w + x;
        if (isBg[idx]) continue;
        const bgNeighbors =
          isBg[idx - 1] + isBg[idx + 1] + isBg[idx - w] + isBg[idx + w];
        if (bgNeighbors > 0) {
          const p = idx * 4;
          const dr = data[p] - bgR;
          const dg = data[p + 1] - bgG;
          const db = data[p + 2] - bgB;
          const dist = Math.sqrt(dr * dr + dg * dg + db * db);
          const edgeAlpha = Math.min(1, Math.max(0.28, (dist - 12) / 36));
          data[p + 3] = Math.round(255 * edgeAlpha);
        }
      }
    }

    ctx.putImageData(imgData, 0, 0);

    // 2-pass Chamfer distance transform inside silhouette for smooth 3D relief depth
    const dTotal = dw * dh;
    const distMap = new Float32Array(dTotal);
    const maxDist = 28.0;

    for (let dy = 0; dy < dh; dy++) {
      const sy = Math.min(h - 1, dy * 2);
      for (let dx = 0; dx < dw; dx++) {
        const sx = Math.min(w - 1, dx * 2);
        const sIdx = sy * w + sx;
        distMap[dy * dw + dx] = isBg[sIdx] ? 0 : maxDist;
      }
    }

    // Forward pass
    for (let dy = 1; dy < dh - 1; dy++) {
      for (let dx = 1; dx < dw - 1; dx++) {
        const i = dy * dw + dx;
        if (distMap[i] === 0) continue;
        const d = Math.min(
          distMap[i],
          distMap[i - 1] + 1.0,
          distMap[i - dw] + 1.0,
          distMap[i - dw - 1] + 1.414,
          distMap[i - dw + 1] + 1.414
        );
        distMap[i] = d;
      }
    }

    // Backward pass
    for (let dy = dh - 2; dy >= 1; dy--) {
      for (let dx = dw - 2; dx >= 1; dx--) {
        const i = dy * dw + dx;
        if (distMap[i] === 0) continue;
        const d = Math.min(
          distMap[i],
          distMap[i + 1] + 1.0,
          distMap[i + dw] + 1.0,
          distMap[i + dw + 1] + 1.414,
          distMap[i + dw - 1] + 1.414
        );
        distMap[i] = d;
      }
    }

    // Smooth curve & pack into depth texture (flip Y because DataTexture origin is bottom-left)
    for (let dy = 0; dy < dh; dy++) {
      const flippedY = dh - 1 - dy;
      const sy = Math.min(h - 1, dy * 2);
      for (let dx = 0; dx < dw; dx++) {
        const sx = Math.min(w - 1, dx * 2);
        const raw = Math.min(1, distMap[dy * dw + dx] / maxDist);
        // Spherical smooth curve sqrt(1 - (1 - raw)^2) gives rounded organic 3D volume
        const rounded = Math.sqrt(Math.max(0, 1 - (1 - raw) * (1 - raw)));
        const p = (sy * w + sx) * 4;
        const luma = (data[p] * 0.299 + data[p + 1] * 0.587 + data[p + 2] * 0.114) / 255;
        const combined = Math.min(1, rounded * 0.85 + luma * 0.15 * rounded);
        const val = Math.round(combined * 255);

        const outIdx = (flippedY * dw + dx) * 4;
        depthBytes[outIdx] = val;
        depthBytes[outIdx + 1] = val;
        depthBytes[outIdx + 2] = val;
        depthBytes[outIdx + 3] = 255;
      }
    }
  }

  const colorTex = new THREE.CanvasTexture(canvas);
  colorTex.colorSpace = THREE.SRGBColorSpace;
  colorTex.anisotropy = maxAnisotropy;
  colorTex.needsUpdate = true;

  const depthTex = new THREE.DataTexture(depthBytes, dw, dh, THREE.RGBAFormat);
  depthTex.minFilter = THREE.LinearFilter;
  depthTex.magFilter = THREE.LinearFilter;
  depthTex.needsUpdate = true;

  return { colorTex, depthTex };
}

const CHARACTER_VERTEX_SHADER = /* glsl */ `
  uniform sampler2D uDepthMap;
  uniform sampler2D uPrevDepthMap;
  uniform float uBlend;
  uniform float uTime;
  uniform float uBreath;
  uniform float uSway;
  uniform float uSpeakBounce;
  uniform float uReducedMotion;

  varying vec2 vUv;
  varying vec3 vViewPos;
  varying float vDepth;

  void main() {
    vUv = uv;
    vec3 pos = position;

    float dCurr = texture2D(uDepthMap, uv).r;
    float dPrev = texture2D(uPrevDepthMap, uv).r;
    float depthVal = mix(dPrev, dCurr, uBlend);
    vDepth = depthVal;

    // Extrude sculpted 3D relief forward based on silhouette distance field
    pos.z += depthVal * 0.24;

    // Gentle anatomical torso depth contour & motion
    float motionScale = 1.0 - uReducedMotion;
    float chestMask = smoothstep(0.35, 0.65, uv.y) * smoothstep(0.86, 0.66, uv.y);
    pos.z += uBreath * chestMask * 0.028 * motionScale;
    pos.y += (uBreath * 0.011 + uSpeakBounce * 0.016) * smoothstep(0.04, 0.5, uv.y) * motionScale;
    pos.x += uSway * smoothstep(0.05, 0.9, uv.y) * 0.014 * motionScale;

    vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
    vViewPos = -mvPos.xyz;
    gl_Position = projectionMatrix * mvPos;
  }
`;

const CHARACTER_FRAGMENT_SHADER = /* glsl */ `
  uniform sampler2D uTexture;
  uniform sampler2D uPrevTexture;
  uniform sampler2D uDepthMap;
  uniform sampler2D uPrevDepthMap;
  uniform float uBlend;
  uniform vec3 uAccentColor;
  uniform float uRimPower;
  uniform float uDimFactor;
  uniform float uRingEnergy;

  varying vec2 vUv;
  varying vec3 vViewPos;
  varying float vDepth;

  float sampleDepth(vec2 uvCoord) {
    float dc = texture2D(uDepthMap, uvCoord).r;
    float dp = texture2D(uPrevDepthMap, uvCoord).r;
    return mix(dp, dc, uBlend);
  }

  void main() {
    vec4 currentSample = texture2D(uTexture, vUv);
    vec4 prevSample = texture2D(uPrevTexture, vUv);
    vec4 texColor = mix(prevSample, currentSample, uBlend);

    if (texColor.a < 0.06) discard;

    // Compute 3D surface normal from depth gradient for dynamic specular + rim lighting
    vec2 eps = vec2(0.004, 0.0025);
    float dL = sampleDepth(vUv - vec2(eps.x, 0.0));
    float dR = sampleDepth(vUv + vec2(eps.x, 0.0));
    float dD = sampleDepth(vUv - vec2(0.0, eps.y));
    float dU = sampleDepth(vUv + vec2(0.0, eps.y));
    vec3 surfNormal = normalize(vec3((dL - dR) * 2.2, (dD - dU) * 2.2, 0.65));

    vec3 viewDir = normalize(vViewPos);
    vec3 keyDir = normalize(vec3(0.45, 0.65, 0.8));

    // Soft 3D key-light shading + subtle specular sheen on hair/outfit
    float ndotl = clamp(dot(surfNormal, keyDir), 0.0, 1.0);
    vec3 halfVec = normalize(keyDir + viewDir);
    float spec = pow(max(dot(surfNormal, halfVec), 0.0), 28.0) * 0.14;

    float fresnel = pow(1.0 - clamp(dot(surfNormal, viewDir), 0.0, 1.0), 2.1);
    float lowerBounce = smoothstep(0.28, 0.02, vUv.y) * (0.14 + 0.25 * uRingEnergy);

    vec3 color = texColor.rgb * (0.9 + 0.16 * ndotl) + vec3(spec);
    color += uAccentColor * (fresnel * uRimPower + lowerBounce * 0.32);

    // Subtle mood dimming in SLEEPING or OFFLINE
    float luma = dot(color, vec3(0.299, 0.587, 0.114));
    vec3 muted = mix(vec3(luma), color, mix(0.68, 1.0, uDimFactor));
    color = muted * mix(0.62, 1.0, uDimFactor);

    gl_FragColor = vec4(color, texColor.a);
  }
`;

export const Moshi3DStage: React.FC<Moshi3DStageProps> = ({
  state,
  amplitude,
  outfit,
  accentTone,
  reducedMotion,
  onSelectOutfit,
  onSwitchViewMode,
  onCharacterTap,
  className = '',
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [cameraPreset, setCameraPreset] = useState<CameraPreset>('full');
  const [dockOpen, setDockOpen] = useState(false);
  const [webglError, setWebglError] = useState(false);
  const [isLoadingOutfit, setIsLoadingOutfit] = useState(true);
  const [customModelLabel, setCustomModelLabel] = useState<string | null>(null);
  const [modelNotice, setModelNotice] = useState<string | null>(null);

  const liveStateRef = useRef({
    state,
    amplitude,
    accentHex: ACCENT_HEX[accentTone],
    reducedMotion,
  });
  liveStateRef.current = {
    state,
    amplitude,
    accentHex: ACCENT_HEX[accentTone],
    reducedMotion,
  };

  const onTapRef = useRef(onCharacterTap);
  onTapRef.current = onCharacterTap;

  const presetGoalRef = useRef<{
    pos: [number, number, number];
    target: [number, number, number];
    active: boolean;
  }>({
    pos: CAMERA_PRESETS.full.pos,
    target: CAMERA_PRESETS.full.target,
    active: false,
  });

  const applyCameraPreset = (preset: CameraPreset) => {
    setCameraPreset(preset);
    const cfg = CAMERA_PRESETS[preset];
    presetGoalRef.current = {
      pos: cfg.pos,
      target: cfg.target,
      active: true,
    };
  };

  const outfitLoaderRef = useRef<((url: string) => void) | null>(null);
  const customModelLoaderRef = useRef<
    ((pkg: StoredThreeModelPackage | null) => Promise<void>) | null
  >(null);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglError(true);
      return;
    }

    const gl = renderer.getContext();
    const isSoftwareGl = detectSoftwareGl(gl);
    if (isSoftwareGl) {
      renderer.dispose();
      try {
        renderer = new THREE.WebGLRenderer({
          antialias: false,
          alpha: true,
          powerPreference: 'default',
        });
      } catch {
        setWebglError(true);
        return;
      }
    }

    const maxAnisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy() || 1);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isSoftwareGl ? 1 : 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.06;
    renderer.shadowMap.enabled = false;

    const initW = Math.max(260, container.clientWidth);
    const initH = Math.max(340, container.clientHeight);
    renderer.setSize(initW, initH);
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.touchAction = 'none';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envTarget = pmremGenerator.fromScene(roomEnv, 0.04);
    scene.environment = envTarget.texture;
    roomEnv.dispose();
    pmremGenerator.dispose();

    const camera = new THREE.PerspectiveCamera(35, initW / initH, 0.1, 30);
    camera.position.set(...CAMERA_PRESETS.full.pos);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(...CAMERA_PRESETS.full.target);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.08;
    controls.enablePan = false;
    controls.minDistance = 1.28;
    controls.maxDistance = 4.6;
    // Constrained cinematic parallax angle so 3D depth & relief shine without showing a flat card edge
    controls.minPolarAngle = Math.PI * 0.34;
    controls.maxPolarAngle = Math.PI * 0.56;
    controls.minAzimuthAngle = -0.38;
    controls.maxAzimuthAngle = 0.38;
    controls.update();

    const handleControlStart = () => {
      presetGoalRef.current.active = false;
    };
    controls.addEventListener('start', handleControlStart);

    // Stage lighting
    const hemiLight = new THREE.HemisphereLight('#94EBF2', '#060A0F', 0.95);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight('#FFFFFF', 1.2);
    keyLight.position.set(2.2, 3.0, 2.6);
    scene.add(keyLight);

    const rimLight = new THREE.PointLight('#2DD4BF', 2.4, 8.0);
    rimLight.position.set(0, 0.4, -1.2);
    scene.add(rimLight);

    // 3D Pedestal Stage
    const stageGroup = new THREE.Group();
    stageGroup.position.set(0, -1.45, 0);
    scene.add(stageGroup);

    const pedestalGeo = new THREE.CylinderGeometry(0.88, 1.02, 0.11, 48);
    const pedestalMat = new THREE.MeshStandardMaterial({
      color: '#0D1622',
      roughness: 0.28,
      metalness: 0.78,
    });
    stageGroup.add(new THREE.Mesh(pedestalGeo, pedestalMat));

    const topPlateGeo = new THREE.CylinderGeometry(0.82, 0.84, 0.02, 48);
    const topPlateMat = new THREE.MeshStandardMaterial({
      color: '#09111B',
      roughness: 0.35,
      metalness: 0.6,
    });
    const topPlateMesh = new THREE.Mesh(topPlateGeo, topPlateMat);
    topPlateMesh.position.y = 0.055;
    stageGroup.add(topPlateMesh);

    const shadowTexture = createRadialShadowTexture();
    const shadowGeo = new THREE.CircleGeometry(0.76, 40);
    const shadowMat = new THREE.MeshBasicMaterial({
      map: shadowTexture,
      transparent: true,
      depthWrite: false,
      opacity: 0.85,
    });
    const shadowMesh = new THREE.Mesh(shadowGeo, shadowMat);
    shadowMesh.rotation.x = -Math.PI / 2;
    shadowMesh.position.y = 0.068;
    stageGroup.add(shadowMesh);

    const innerRingGeo = new THREE.TorusGeometry(0.89, 0.011, 12, 72);
    const innerRingMat = new THREE.MeshStandardMaterial({
      color: '#2DD4BF',
      emissive: '#2DD4BF',
      emissiveIntensity: 1.4,
      roughness: 0.2,
      metalness: 0.3,
    });
    const innerRing = new THREE.Mesh(innerRingGeo, innerRingMat);
    innerRing.rotation.x = Math.PI / 2;
    innerRing.position.y = 0.055;
    stageGroup.add(innerRing);

    const outerRingGeo = new THREE.TorusGeometry(1.14, 0.007, 12, 72);
    const outerRingMat = new THREE.MeshBasicMaterial({
      color: '#22D3EE',
      transparent: true,
      opacity: 0.36,
    });
    const outerRing = new THREE.Mesh(outerRingGeo, outerRingMat);
    outerRing.rotation.x = Math.PI / 2;
    outerRing.position.y = 0.02;
    stageGroup.add(outerRing);

    // High-density depth-displaced volumetric character relief mesh
    const fallbackTex = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1);
    fallbackTex.needsUpdate = true;
    const fallbackDepth = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
    fallbackDepth.needsUpdate = true;

    const charUniforms = {
      uTexture: { value: fallbackTex as THREE.Texture },
      uPrevTexture: { value: fallbackTex as THREE.Texture },
      uDepthMap: { value: fallbackDepth as THREE.Texture },
      uPrevDepthMap: { value: fallbackDepth as THREE.Texture },
      uBlend: { value: 1.0 },
      uTime: { value: 0 },
      uBreath: { value: 0 },
      uSway: { value: 0 },
      uSpeakBounce: { value: 0 },
      uReducedMotion: { value: 0 },
      uAccentColor: { value: new THREE.Color('#2DD4BF') },
      uRimPower: { value: 0.38 },
      uDimFactor: { value: 1.0 },
      uRingEnergy: { value: 0.25 },
    };

    const segW = isSoftwareGl ? 48 : 88;
    const segH = isSoftwareGl ? 84 : 156;
    const charGeo = new THREE.PlaneGeometry(1.58, 2.81, segW, segH);
    const charMat = new THREE.ShaderMaterial({
      uniforms: charUniforms,
      vertexShader: CHARACTER_VERTEX_SHADER,
      fragmentShader: CHARACTER_FRAGMENT_SHADER,
      transparent: true,
      alphaTest: 0.06,
      depthWrite: true,
      side: THREE.FrontSide,
    });
    const charMesh = new THREE.Mesh(charGeo, charMat);
    charMesh.position.set(0, 0.02, 0);
    scene.add(charMesh);

    // Orbiting 3D Ambient Particles via InstancedMesh
    const particleCount = isSoftwareGl ? 20 : 42;
    const particleGeo = new THREE.OctahedronGeometry(0.017, 0);
    const particleMat = new THREE.MeshStandardMaterial({
      color: '#7CECE0',
      emissive: '#2DD4BF',
      emissiveIntensity: 1.35,
      roughness: 0.2,
      metalness: 0.1,
    });
    const particleInstanced = new THREE.InstancedMesh(
      particleGeo,
      particleMat,
      particleCount
    );
    scene.add(particleInstanced);

    const particleMeta = Array.from({ length: particleCount }, (_, idx) => ({
      radius: 0.72 + ((idx * 37) % 100) * 0.0068,
      baseY: -1.2 + ((idx * 53) % 100) * 0.024,
      speed: (idx % 2 === 0 ? 1 : -1) * (0.16 + ((idx * 19) % 10) * 0.024),
      phase: (idx / particleCount) * Math.PI * 2,
      scale: 0.65 + ((idx * 29) % 10) * 0.075,
    }));

    const textureCache = new Map<string, OutfitTexturePair>();
    let disposed = false;
    let activeUrl = '';

    const setCharacterTexture = (url: string) => {
      if (!url || url === activeUrl) return;
      activeUrl = url;

      const applyPair = (pair: OutfitTexturePair) => {
        if (disposed) return;
        charUniforms.uPrevTexture.value = charUniforms.uTexture.value;
        charUniforms.uPrevDepthMap.value = charUniforms.uDepthMap.value;
        charUniforms.uTexture.value = pair.colorTex;
        charUniforms.uDepthMap.value = pair.depthTex;
        charUniforms.uBlend.value =
          charUniforms.uPrevTexture.value === fallbackTex ? 1.0 : 0.0;
        setIsLoadingOutfit(false);
      };

      const cached = textureCache.get(url);
      if (cached) {
        applyPair(cached);
        return;
      }

      setIsLoadingOutfit(true);
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        if (disposed) return;
        const pair = buildCutoutAndDepthTextures(img, maxAnisotropy);
        textureCache.set(url, pair);
        if (activeUrl === url) {
          applyPair(pair);
        }
      };
      img.onerror = () => {
        if (!disposed) setIsLoadingOutfit(false);
      };
      img.src = url;
    };

    const customModelContainer = new THREE.Group();
    scene.add(customModelContainer);
    let activeLoadedModel: LoadedThreeCharacter | null = null;
    let loadGeneration = 0;

    const applyOrbitConstraints = (fullThreeD: boolean) => {
      if (fullThreeD) {
        controls.minPolarAngle = Math.PI * 0.16;
        controls.maxPolarAngle = Math.PI * 0.62;
        controls.minAzimuthAngle = -Infinity;
        controls.maxAzimuthAngle = Infinity;
      } else {
        controls.minPolarAngle = Math.PI * 0.34;
        controls.maxPolarAngle = Math.PI * 0.56;
        controls.minAzimuthAngle = -0.38;
        controls.maxAzimuthAngle = 0.38;
      }
      controls.update();
    };

    const loadCustomModelPackage = async (pkg: StoredThreeModelPackage | null) => {
      const gen = ++loadGeneration;
      if (activeLoadedModel) {
        customModelContainer.remove(activeLoadedModel.root);
        activeLoadedModel.dispose();
        activeLoadedModel = null;
      }
      if (!pkg) {
        charMesh.visible = true;
        applyOrbitConstraints(false);
        if (!disposed) {
          setCustomModelLabel(null);
          setModelNotice(null);
        }
        return;
      }

      if (!THREE_REGISTRY.supportsFormat(pkg.format)) {
        charMesh.visible = true;
        applyOrbitConstraints(false);
        if (!disposed) {
          setModelNotice(`Unsupported 3D format: .${pkg.format}`);
        }
        return;
      }

      try {
        if (!disposed) {
          setIsLoadingOutfit(true);
          setModelNotice(`Loading ${pkg.name}...`);
        }
        const loaded = await loadThreeCharacterFromBuffer({
          format: pkg.format,
          buffer: pkg.modelBuffer,
          displayName: pkg.name,
          companionFiles: pkg.companionFiles,
        });
        if (disposed || gen !== loadGeneration) {
          loaded.dispose();
          return;
        }
        activeLoadedModel = loaded;
        customModelContainer.add(loaded.root);
        charMesh.visible = false;
        applyOrbitConstraints(true);
        setCustomModelLabel(loaded.summary);
        setModelNotice(null);
        setIsLoadingOutfit(false);
      } catch (err) {
        charMesh.visible = true;
        applyOrbitConstraints(false);
        if (!disposed) {
          setCustomModelLabel(null);
          setIsLoadingOutfit(false);
          setModelNotice(
            err instanceof Error
              ? `Could not render 3D model: ${err.message}`
              : 'Failed to parse 3D model file.'
          );
        }
      }
    };

    customModelLoaderRef.current = loadCustomModelPackage;
    outfitLoaderRef.current = setCharacterTexture;
    setCharacterTexture(MOSHI_FULLBODY_OUTFITS[outfit]);
    void loadActiveThreeModel().then((saved) => {
      if (!disposed && saved) {
        void loadCustomModelPackage(saved);
      }
    });

    // Tap vs drag detection
    let downX = 0;
    let downY = 0;
    const handlePointerDown = (ev: PointerEvent) => {
      downX = ev.clientX;
      downY = ev.clientY;
    };
    const handlePointerUp = (ev: PointerEvent) => {
      const dist = Math.hypot(ev.clientX - downX, ev.clientY - downY);
      if (dist < 6) {
        onTapRef.current();
      }
    };
    renderer.domElement.addEventListener('pointerdown', handlePointerDown);
    renderer.domElement.addEventListener('pointerup', handlePointerUp);

    const resizeObserver = new ResizeObserver((entries) => {
      if (disposed) return;
      const entry = entries[0];
      if (!entry) return;
      const width = Math.max(240, Math.round(entry.contentRect.width));
      const height = Math.max(320, Math.round(entry.contentRect.height));
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      renderer.setSize(width, height);
    });
    resizeObserver.observe(container);

    let rafId = 0;
    let swTimerId = 0;
    let lastTime = performance.now();
    let elapsed = 0;
    let smoothAmp = 0;
    let smoothRingEnergy = 0.25;
    let smoothRim = 0.38;
    let smoothDim = 1.0;

    const tick = (now: number) => {
      if (disposed) return;
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      elapsed += dt;

      const {
        state: curState,
        amplitude: curAmp,
        accentHex,
        reducedMotion: isReduced,
      } = liveStateRef.current;

      const stateColorHex =
        curState === 'OFFLINE' || curState === 'SLEEPING'
          ? CHARACTER_STATE_META[curState].accentHex
          : accentHex;
      _tmpColor.set(stateColorHex);
      charUniforms.uAccentColor.value.lerp(_tmpColor, 1 - Math.exp(-6 * dt));
      innerRingMat.color.lerp(_tmpColor, 1 - Math.exp(-6 * dt));
      innerRingMat.emissive.lerp(_tmpColor, 1 - Math.exp(-6 * dt));
      outerRingMat.color.lerp(_tmpColor, 1 - Math.exp(-6 * dt));
      rimLight.color.lerp(_tmpColor, 1 - Math.exp(-6 * dt));
      particleMat.emissive.lerp(_tmpColor, 1 - Math.exp(-6 * dt));

      smoothAmp = THREE.MathUtils.damp(smoothAmp, curAmp, 10, dt);

      const targetDim =
        curState === 'SLEEPING' ? 0.35 : curState === 'OFFLINE' ? 0.22 : 1.0;
      const targetRim =
        curState === 'SPEAKING'
          ? 0.56 + smoothAmp * 0.45
          : curState === 'LISTENING'
            ? 0.54 + smoothAmp * 0.35
            : curState === 'THINKING'
              ? 0.48
              : curState === 'SLEEPING'
                ? 0.14
                : 0.34;
      const targetRing =
        curState === 'SPEAKING'
          ? 0.65 + smoothAmp * 0.85
          : curState === 'LISTENING'
            ? 0.55 + smoothAmp * 0.65
            : curState === 'THINKING'
              ? 0.5
              : curState === 'SLEEPING'
                ? 0.08
                : 0.26;

      smoothDim = THREE.MathUtils.damp(smoothDim, targetDim, 5, dt);
      smoothRim = THREE.MathUtils.damp(smoothRim, targetRim, 7, dt);
      smoothRingEnergy = THREE.MathUtils.damp(smoothRingEnergy, targetRing, 8, dt);

      charUniforms.uTime.value = elapsed;
      charUniforms.uReducedMotion.value = isReduced ? 1.0 : 0.0;
      charUniforms.uDimFactor.value = smoothDim;
      charUniforms.uRimPower.value = smoothRim;
      charUniforms.uRingEnergy.value = smoothRingEnergy;

      if (charUniforms.uBlend.value < 1.0) {
        charUniforms.uBlend.value = Math.min(1.0, charUniforms.uBlend.value + dt * 4.5);
      }

      const breathSpeed = curState === 'SLEEPING' ? 1.05 : 1.7;
      charUniforms.uBreath.value = 0.5 + 0.5 * Math.sin(elapsed * breathSpeed);
      charUniforms.uSway.value = Math.sin(elapsed * 0.72);
      charUniforms.uSpeakBounce.value =
        curState === 'SPEAKING'
          ? (0.35 + 0.65 * Math.abs(Math.sin(elapsed * 6.5))) * Math.max(0.25, smoothAmp)
          : 0;

      const ringPulse = isReduced
        ? 1
        : 1 +
          (curState === 'SPEAKING' || curState === 'LISTENING'
            ? smoothAmp * 0.055
            : 0.012 * Math.sin(elapsed * 1.8));
      innerRing.scale.set(ringPulse, ringPulse, 1);
      innerRingMat.emissiveIntensity = 0.6 + smoothRingEnergy * 1.65;
      outerRing.scale.set(1 + (ringPulse - 1) * 1.5, 1 + (ringPulse - 1) * 1.5, 1);
      outerRingMat.opacity = 0.16 + smoothRingEnergy * 0.34;
      rimLight.intensity = 1.4 + smoothRingEnergy * 2.2;

      const motionMult = isReduced ? 0.12 : 1.0;
      const orbitBoost =
        curState === 'THINKING' ? 1.65 : curState === 'SPEAKING' ? 1.25 : 1.0;
      for (let i = 0; i < particleCount; i++) {
        const pm = particleMeta[i];
        const angle = pm.phase + elapsed * pm.speed * orbitBoost * motionMult;
        const bob = Math.sin(elapsed * 1.4 + pm.phase) * 0.07 * motionMult;
        _dummy.position.set(
          Math.cos(angle) * pm.radius,
          pm.baseY + bob,
          Math.sin(angle) * pm.radius
        );
        _dummy.rotation.set(angle * 0.7, angle, 0);
        const s = pm.scale * (0.85 + smoothRingEnergy * 0.35);
        _dummy.scale.setScalar(s);
        _dummy.updateMatrix();
        particleInstanced.setMatrixAt(i, _dummy.matrix);
      }
      particleInstanced.instanceMatrix.needsUpdate = true;

      if (presetGoalRef.current.active) {
        _tmpVec.set(...presetGoalRef.current.pos);
        _tmpTarget.set(...presetGoalRef.current.target);
        const alpha = 1 - Math.exp(-6.5 * dt);
        camera.position.lerp(_tmpVec, alpha);
        controls.target.lerp(_tmpTarget, alpha);
        if (
          camera.position.distanceTo(_tmpVec) < 0.015 &&
          controls.target.distanceTo(_tmpTarget) < 0.015
        ) {
          camera.position.copy(_tmpVec);
          controls.target.copy(_tmpTarget);
          presetGoalRef.current.active = false;
        }
      }

      if (activeLoadedModel) {
        activeLoadedModel.mixer?.update(dt);
        const mScale = isReduced ? 0.15 : 1.0;
        const bob = Math.sin(elapsed * breathSpeed) * 0.012 * mScale;
        const speakLift =
          curState === 'SPEAKING'
            ? Math.abs(Math.sin(elapsed * 6.5)) * Math.max(0.2, smoothAmp) * 0.018 * mScale
            : 0;
        customModelContainer.position.y = bob + speakLift;
        customModelContainer.rotation.y = Math.sin(elapsed * 0.55) * 0.05 * mScale;
        if (activeLoadedModel.headBone) {
          activeLoadedModel.headBone.rotation.x =
            (curState === 'SLEEPING' ? 0.14 : Math.sin(elapsed * 1.1) * 0.03) * mScale +
            (curState === 'SPEAKING' ? -smoothAmp * 0.06 : 0);
          activeLoadedModel.headBone.rotation.y = Math.sin(elapsed * 0.65) * 0.07 * mScale;
        }
        if (activeLoadedModel.spineBone) {
          activeLoadedModel.spineBone.rotation.x = Math.sin(elapsed * breathSpeed) * 0.025 * mScale;
        }
      }

      controls.update();
      renderer.render(scene, camera);

      if (isSoftwareGl) {
        swTimerId = window.setTimeout(() => {
          if (!disposed) rafId = requestAnimationFrame(tick);
        }, 42);
      } else {
        rafId = requestAnimationFrame(tick);
      }
    };

    rafId = requestAnimationFrame(tick);

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      window.clearTimeout(swTimerId);
      resizeObserver.disconnect();
      controls.removeEventListener('start', handleControlStart);
      controls.dispose();
      renderer.domElement.removeEventListener('pointerdown', handlePointerDown);
      renderer.domElement.removeEventListener('pointerup', handlePointerUp);

      for (const pair of textureCache.values()) {
        pair.colorTex.dispose();
        pair.depthTex.dispose();
      }
      textureCache.clear();
      fallbackTex.dispose();
      fallbackDepth.dispose();
      shadowTexture.dispose();

      pedestalGeo.dispose();
      pedestalMat.dispose();
      topPlateGeo.dispose();
      topPlateMat.dispose();
      shadowGeo.dispose();
      shadowMat.dispose();
      innerRingGeo.dispose();
      innerRingMat.dispose();
      outerRingGeo.dispose();
      outerRingMat.dispose();
      charGeo.dispose();
      charMat.dispose();
      particleGeo.dispose();
      particleMat.dispose();
      envTarget.dispose();

      if (activeLoadedModel) {
        customModelContainer.remove(activeLoadedModel.root);
        activeLoadedModel.dispose();
        activeLoadedModel = null;
      }
      customModelLoaderRef.current = null;
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  useEffect(() => {
    outfitLoaderRef.current?.(MOSHI_FULLBODY_OUTFITS[outfit]);
  }, [outfit]);

  const handleImportFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList);
    const modelFile = files.find((f) => /\.(vrm|glb|pmx)$/i.test(f.name));
    if (!modelFile) {
      setModelNotice('Select a .glb, .vrm, or .pmx 3D model file (optionally with its textures).');
      return;
    }

    try {
      const modelBuffer = await modelFile.arrayBuffer();
      const headerPrefixLen = Math.min(modelBuffer.byteLength, 4 * 1024 * 1024);
      const validation = validateCharacterModelHeader(
        modelFile.name,
        modelFile.size,
        new Uint8Array(modelBuffer.slice(0, headerPrefixLen))
      );
      if (!validation.valid) {
        setModelNotice(validation.message);
        return;
      }

      const companionFiles: Record<string, ArrayBuffer> = {};
      for (const extra of files) {
        if (extra === modelFile) continue;
        if (extra.size <= 32 * 1024 * 1024) {
          companionFiles[extra.name] = await extra.arrayBuffer();
        }
      }

      const pkg: StoredThreeModelPackage = {
        id: `${Date.now()}`,
        name: validation.safeName,
        format: validation.format,
        sizeBytes: validation.fileSizeBytes,
        savedAt: Date.now(),
        modelBuffer,
        companionFiles,
      };
      await saveActiveThreeModel(pkg);
      await customModelLoaderRef.current?.(pkg);
    } catch (err) {
      setModelNotice(err instanceof Error ? err.message : 'Failed to import 3D model.');
    }
  };

  const handleResetToMoshi = async () => {
    await clearActiveThreeModel();
    await customModelLoaderRef.current?.(null);
  };

  const meta = CHARACTER_STATE_META[state];
  const activeOutfitMeta =
    OUTFIT_OPTIONS.find((o) => o.value === outfit) ?? OUTFIT_OPTIONS[0];

  return (
    <div
      className={`relative w-full max-w-[440px] h-[470px] sm:h-[520px] rounded-3xl bg-[#060A0F] border ${meta.ringBorderClass} overflow-hidden shadow-[0_24px_60px_rgba(0,0,0,0.65)] transition-colors duration-300 ${className}`}
      data-character-state={state}
      data-character-view="full3d"
      data-outfit={outfit}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(circle at 50% 42%, rgba(34, 211, 238, 0.14) 0%, rgba(13, 21, 30, 0.45) 45%, rgba(6, 10, 15, 0.96) 100%)',
        }}
      />

      <div
        ref={mountRef}
        className="relative w-full h-full cursor-grab active:cursor-grabbing"
        aria-label={`Interactive 3D parallax MOSHI companion in ${activeOutfitMeta.label} outfit`}
      />

      {webglError && (
        <div className="absolute inset-0 flex items-center justify-center p-6 text-center bg-[#060A0F]/95">
          <img
            src={MOSHI_FULLBODY_OUTFITS[outfit]}
            alt={`MOSHI companion (${activeOutfitMeta.label})`}
            className="h-full w-auto object-contain"
          />
        </div>
      )}

      {/* Top Metadata Strip (solid/translucent surface — NO backdrop-blur over WebGL) */}
      <div className="pointer-events-none absolute top-0 inset-x-0 z-10 px-4 pt-3.5 flex items-center justify-between gap-2">
        <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-[#09111A]/90 border border-white/10 text-xs">
          <span className="font-semibold tracking-wider text-slate-100">MOSHI</span>
          <span className="text-slate-500" aria-hidden="true">
            ·
          </span>
          <span className={`font-mono ${meta.textClass}`}>{meta.label}</span>
        </div>

        <button
          type="button"
          onClick={() => onSwitchViewMode('portrait')}
          className="pointer-events-auto min-h-[34px] px-3 rounded-full bg-[#09111A]/90 border border-teal-400/25 hover:border-teal-300 text-[11px] font-medium text-teal-200 inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
          title="Switch to close-up expression portrait with eye blink & lip-sync"
        >
          <Sparkles className="w-3.5 h-3.5 text-teal-300" />
          <span>Expression View</span>
        </button>
      </div>

      {isLoadingOutfit && (
        <div className="pointer-events-none absolute inset-x-0 top-14 flex justify-center z-10">
          <span className="px-3 py-1 rounded-full bg-[#09111A]/92 border border-teal-400/25 text-[11px] text-teal-200">
            Loading {activeOutfitMeta.label} look...
          </span>
        </div>
      )}

      {/* Unified Collapsible Bottom Stage Dock */}
      <div className="absolute bottom-3 inset-x-3 z-20 flex flex-col gap-2">
        {dockOpen && (
          <div className="rounded-2xl bg-[#09111A]/95 border border-teal-400/25 p-3.5 space-y-3 shadow-[0_14px_34px_rgba(0,0,0,0.7)]">
            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Wardrobe Outfit
                </span>
                <span className="text-[11px] text-teal-300 font-medium">
                  {activeOutfitMeta.label}
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                {OUTFIT_OPTIONS.map((item) => {
                  const selected = outfit === item.value;
                  return (
                    <button
                      key={item.value}
                      type="button"
                      onClick={() => onSelectOutfit(item.value)}
                      className={`min-h-[40px] px-2.5 py-1.5 rounded-xl border text-left transition-colors cursor-pointer flex items-center gap-2 ${
                        selected
                          ? 'bg-teal-400/20 border-teal-300/70 text-teal-100'
                          : 'bg-[#0E1824] border-white/10 text-slate-300 hover:border-teal-400/40'
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className="w-2.5 h-2.5 rounded-full shrink-0 border border-white/25"
                        style={{ backgroundColor: item.swatchHex }}
                      />
                      <span className="text-[11px] font-medium truncate">
                        {item.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 pt-1 border-t border-white/10">
              <div className="flex items-center gap-1.5 flex-wrap">
                {(Object.keys(CAMERA_PRESETS) as CameraPreset[]).map((presetKey) => {
                  const active = cameraPreset === presetKey;
                  return (
                    <button
                      key={presetKey}
                      type="button"
                      onClick={() => applyCameraPreset(presetKey)}
                      className={`min-h-[34px] px-2.5 rounded-lg border text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                        active
                          ? 'bg-cyan-400/20 border-cyan-300/60 text-cyan-100'
                          : 'bg-[#0E1824] border-white/10 text-slate-300 hover:border-white/25'
                      }`}
                    >
                      {CAMERA_PRESETS[presetKey].label}
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={() => applyCameraPreset('full')}
                aria-label="Reset 3D camera"
                className="min-h-[34px] px-2.5 rounded-lg bg-[#0E1824] border border-white/10 hover:border-teal-400/40 text-[11px] text-slate-300 inline-flex items-center gap-1 cursor-pointer shrink-0"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Reset</span>
              </button>
            </div>

            <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/10 flex-wrap">
              <div className="flex items-center gap-2 min-w-0">
                <Box className="w-3.5 h-3.5 text-teal-300 shrink-0" />
                <span className="text-[11px] text-slate-300 truncate">
                  {customModelLabel ? customModelLabel : '3D Model (.glb / .vrm / .pmx)'}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept=".glb,.vrm,.pmx,.png,.jpg,.jpeg,.tga,.bmp,.webp"
                  className="hidden"
                  onChange={(e) => {
                    void handleImportFiles(e.target.files);
                    e.currentTarget.value = '';
                  }}
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="min-h-[34px] px-2.5 rounded-lg bg-teal-400/15 border border-teal-400/40 hover:bg-teal-400/25 text-[11px] font-medium text-teal-200 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <Upload className="w-3 h-3" />
                  <span>Import 3D</span>
                </button>
                {customModelLabel && (
                  <button
                    type="button"
                    onClick={() => void handleResetToMoshi()}
                    className="min-h-[34px] px-2.5 rounded-lg bg-[#0E1824] border border-white/10 hover:border-rose-400/40 text-[11px] text-slate-300 cursor-pointer whitespace-nowrap"
                  >
                    Use MOSHI
                  </button>
                )}
              </div>
              {modelNotice && (
                <p className="w-full text-[11px] text-amber-300 leading-snug">
                  {modelNotice}
                </p>
              )}
            </div>
          </div>
        )}

        <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-2xl bg-[#09111A]/92 border border-white/12">
          <button
            type="button"
            onClick={() => setDockOpen((v) => !v)}
            className="min-h-[36px] px-3 rounded-xl bg-teal-400/15 border border-teal-400/35 hover:bg-teal-400/25 text-xs font-medium text-teal-200 inline-flex items-center gap-2 transition-colors cursor-pointer"
          >
            <Shirt className="w-3.5 h-3.5 text-teal-300" />
            <span>{activeOutfitMeta.label}</span>
            {dockOpen ? (
              <ChevronDown className="w-3.5 h-3.5" />
            ) : (
              <ChevronUp className="w-3.5 h-3.5" />
            )}
          </button>

          <span className="hidden sm:inline text-[11px] text-slate-400 truncate">
            Tilt to orbit 3D depth · Pinch/scroll to zoom
          </span>

          <button
            type="button"
            onClick={() => {
              const order: CameraPreset[] = ['full', 'upper', 'face'];
              const next = order[(order.indexOf(cameraPreset) + 1) % order.length];
              applyCameraPreset(next);
            }}
            className="min-h-[36px] px-3 rounded-xl bg-[#0E1824] border border-white/10 hover:border-cyan-400/40 text-xs font-medium text-slate-200 inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Camera className="w-3.5 h-3.5 text-cyan-300" />
            <span>{CAMERA_PRESETS[cameraPreset].label}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
