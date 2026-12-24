import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import type { IshaOrbState } from '../../types/isha';
import type { HologramProfile } from '../../utils/hologramSettings';

interface ReactorV2SceneProps {
  orbState: IshaOrbState;
  profile: HologramProfile;
  micRmsRef: React.MutableRefObject<number>;
  outputRmsRef: React.MutableRefObject<number>;
  reducedMotion?: boolean;
  className?: string;
}

interface ReactorStateConfig {
  p: number;
  spin: number;
  c: string;
  l: string;
  s: string;
  arcs: number;
}

const STATE_CONFIGS: Record<IshaOrbState, ReactorStateConfig> = {
  IDLE: { p: 0.38, spin: 0.1, c: '#ff5b48', l: 'STANDBY', s: 'ALWAYS LISTENING', arcs: 1 },
  LISTENING: { p: 0.72, spin: 0.14, c: '#ff6a52', l: 'LISTENING', s: 'AUDIO INPUT ACTIVE', arcs: 1 },
  THINKING: { p: 0.58, spin: 0.34, c: '#ff8a4a', l: 'THINKING', s: 'PROCESSING', arcs: 3 },
  SPEAKING: { p: 0.92, spin: 0.16, c: '#ff5a4a', l: 'SPEAKING', s: 'VOICE OUTPUT', arcs: 2 },
  INTERRUPTED: { p: 0.85, spin: 0.24, c: '#ff4a5c', l: 'INTERRUPTED', s: 'RE-SYNCING', arcs: 4 },
  OFFLINE: { p: 0.08, spin: 0, c: '#6a6060', l: 'OFFLINE', s: 'NO LINK', arcs: 0 },
};

const CONTINENT_ROWS = [
  '', '19-23,27-33', '14-24,26-34,38-40,52-58,62-66', '4-8,12-24,27-33,37-41,44-70',
  '2-8,10-24,31-32,37-42,43-71', '2-8,10-17,22-26,28-30,37-43,44-70',
  '3-9,10-17,22-26,35-36,38-44,45-67', '9-17,22-26,35-36,37-47,48-66',
  '11-25,35-36,37-62,64-65', '12-25,35-37,38-44,45-62,64-65',
  '12-24,34-36,38-39,41-47,48-63,64-66', '12-22,23,34-43,44-49,50-52,53-62,63',
  '13-20,22-23,33-44,45-49,50-55,56-62', '14-20,21-23,33-45,46-49,51-54,56-61',
  '17-20,21-22,33-46,51-53,56-59,61-62', '18-21,33-47,51-53,56-59',
  '21-26,33-44,52,57-60', '22-29,36-46,55-61,64-68', '22-31,36-46,55-57,59-61,64-68',
  '23-32,37-45,58-60,65-68', '23-31,37-45,46,63-64', '22-30,38-45,46,60-68',
  '22-29,38-44,46,58-69', '22-28,38-43,58-69', '22-27,38-42,59-68',
  '22-26,39-41,62-68,70-71', '22-25,66,70-71', '22-25,69-70', '23-25', '',
  '20-22', '0-20,36-72', '0-72', '0-72', '0-72', '0-72',
];

const NOISE_GLSL = `
float h(vec3 p){p=fract(p*.3183099+vec3(.1,.2,.3));p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
float nz(vec3 x){vec3 i=floor(x),f=fract(x);f=f*f*(3.-2.*f);return mix(mix(mix(h(i),h(i+vec3(1,0,0)),f.x),mix(h(i+vec3(0,1,0)),h(i+vec3(1,1,0)),f.x),f.y),mix(mix(h(i+vec3(0,0,1)),h(i+vec3(1,0,1)),f.x),mix(h(i+vec3(0,1,1)),h(i+vec3(1,1,1)),f.x),f.y),f.z);}
float fbm(vec3 p){float a=.5,s=0.;for(int i=0;i<4;i++){s+=a*nz(p);p=p*2.03+1.7;a*=.5;}return s;}
`;

const UNIFORMS_GLSL = 'uniform float uTime,uEnergy,uAudio,uB;uniform vec3 uColor;';

function clamp(v: number, a: number, b: number): number {
  return Math.min(b, Math.max(a, v));
}

function buildContinentMask(): Float32Array {
  const mk = new Float32Array(72 * 36);
  CONTINENT_ROWS.forEach((s, r) => {
    if (!s) return;
    s.split(',').forEach((part) => {
      const q = part.split('-');
      const a0 = Number(q[0]);
      const b0 = q.length > 1 ? Number(q[1]) : a0;
      for (let c = a0; c <= b0 && c < 72; c++) {
        mk[r * 72 + c] = 1;
      }
    });
  });
  return mk;
}

function makeCircleGeometry(r: number, n: number): THREE.BufferGeometry {
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    pts.push(new THREE.Vector3(Math.cos(a) * r, Math.sin(a) * r, 0));
  }
  return new THREE.BufferGeometry().setFromPoints(pts);
}

/**
 * Offline bundled Three.js holographic globe reactor (ported from MOSHI Reactor v2).
 * Zero iframe, zero CDN requests — runs reliably inside Android WebView assets.
 */
export const ReactorV2Scene: React.FC<ReactorV2SceneProps> = ({
  orbState,
  profile,
  micRmsRef,
  outputRmsRef,
  reducedMotion = false,
  className = '',
}) => {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const stateRef = useRef<IshaOrbState>(orbState);
  const profileRef = useRef<HologramProfile>(profile);
  const reducedRef = useRef<boolean>(reducedMotion);
  const [webglError, setWebglError] = useState<string | null>(null);

  stateRef.current = orbState;
  profileRef.current = profile;
  reducedRef.current = reducedMotion;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglError('WebGL is unavailable on this device.');
      return;
    }

    const pr = Math.min(window.devicePixelRatio || 1, 1.6);
    renderer.setPixelRatio(pr);
    renderer.setClearColor(0x020508, 1);
    Object.assign(renderer.domElement.style, {
      width: '100%',
      height: '100%',
      display: 'block',
      touchAction: 'none',
    });
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 100);
    camera.position.z = 8.3;

    const tilt = new THREE.Group();
    const drag = new THREE.Group();
    const spin = new THREE.Group();
    tilt.rotation.set(0.32, 0, 0.12);
    scene.add(tilt);
    tilt.add(drag);
    drag.add(spin);

    const initCfg = STATE_CONFIGS[stateRef.current] ?? STATE_CONFIGS.IDLE;
    let energy = initCfg.p * 0.68;
    const sharedUniforms = {
      uTime: { value: 0 },
      uEnergy: { value: energy },
      uAudio: { value: 0 },
      uB: { value: 1 },
      uColor: { value: new THREE.Color(profileRef.current.colorMode === 'cyan' ? '#00e5ff' : initCfg.c) },
    };
    const col = sharedUniforms.uColor.value;
    const targetColor = new THREE.Color();
    const white = new THREE.Color(1, 0.9, 0.85);

    const createShaderMat = (
      vertexShader: string,
      fragmentShader: string,
      extra?: Record<string, THREE.IUniform>
    ) =>
      new THREE.ShaderMaterial({
        vertexShader,
        fragmentShader,
        uniforms: { ...sharedUniforms, ...(extra ?? {}) },
        transparent: true,
        depthWrite: false,
        depthTest: false,
        blending: THREE.AdditiveBlending,
      });

    // Glow halo sprite
    const glowCanvas = document.createElement('canvas');
    glowCanvas.width = 128;
    glowCanvas.height = 128;
    const gctx = glowCanvas.getContext('2d');
    if (gctx) {
      const grad = gctx.createRadialGradient(64, 64, 0, 64, 64, 64);
      grad.addColorStop(0, 'rgba(255,255,255,.9)');
      grad.addColorStop(0.35, 'rgba(255,255,255,.25)');
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      gctx.fillStyle = grad;
      gctx.fillRect(0, 0, 128, 128);
    }
    const glowTex = new THREE.CanvasTexture(glowCanvas);
    const glowMat = new THREE.SpriteMaterial({
      map: glowTex,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: false,
      transparent: true,
    });
    const glow = new THREE.Sprite(glowMat);
    glow.scale.set(7.6, 7.6, 1);
    scene.add(glow);

    // Dotted continents globe
    const N = 12000;
    const pos = new Float32Array(N * 3);
    const rnd = new Float32Array(N);
    const lnd = new Float32Array(N);
    const goldenAngle = Math.PI * (3 - Math.sqrt(5));
    const mask = buildContinentMask();
    const sampleMask = (c: number, r: number) => {
      const cc = ((c % 72) + 72) % 72;
      const rr = Math.max(0, Math.min(35, r));
      return mask[rr * 72 + cc];
    };

    for (let i = 0; i < N; i++) {
      const y = 1 - (2 * (i + 0.5)) / N;
      const r = Math.sqrt(1 - y * y);
      const a = i * goldenAngle;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      pos[i * 3] = x;
      pos[i * 3 + 1] = y;
      pos[i * 3 + 2] = z;
      rnd[i] = Math.random();

      const lon = Math.atan2(x, z);
      const lat = Math.asin(y);
      const u = ((lon + Math.PI) / (Math.PI * 2)) * 72 - 0.5;
      const v = ((Math.PI / 2 - lat) / Math.PI) * 36 - 0.5;
      const c0 = Math.floor(u);
      const r0 = Math.floor(v);
      const fu = u - c0;
      const fv = v - r0;
      let sv =
        (sampleMask(c0, r0) * (1 - fu) + sampleMask(c0 + 1, r0) * fu) * (1 - fv) +
        (sampleMask(c0, r0 + 1) * (1 - fu) + sampleMask(c0 + 1, r0 + 1) * fu) * fv;
      sv += 0.16 * Math.sin(lon * 9 + lat * 5) * Math.sin(lat * 11 - lon * 4);
      lnd[i] = clamp((sv - 0.5) / 0.3 + 0.5 + (Math.random() - 0.5) * 0.7, 0, 1);
    }

    const dotGeo = new THREE.BufferGeometry();
    dotGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    dotGeo.setAttribute('aRand', new THREE.BufferAttribute(rnd, 1));
    dotGeo.setAttribute('aLand', new THREE.BufferAttribute(lnd, 1));

    const dotMat = createShaderMat(
      `${UNIFORMS_GLSL}uniform float uPx;attribute float aRand;attribute float aLand;varying float vA;varying float vL;${NOISE_GLSL}
      void main(){
        vec3 d=normalize(position);
        float land=aLand;
        vec4 mv=modelViewMatrix*vec4(d*1.6*(1.+land*.012+uAudio*.04*aRand*land),1.);
        float fc=dot(normalize(normalMatrix*d),normalize(-mv.xyz));
        float fr=pow(1.-max(fc,0.),2.);
        float back=smoothstep(-.25,.3,fc);
        float tw=.72+.28*sin(uTime*(1.+aRand*3.)+aRand*40.);
        vA=(land*(.6+.7*fr)+(1.-land)*.09)*mix(.22,1.,back)*tw*(.55+uEnergy*.9)*uB;
        vL=land;
        gl_PointSize=max(1.,uPx*(land*1.75+.65)*(1.+fr*.6)*(1.+uAudio*.4)*8.3/(-mv.z));
        gl_Position=projectionMatrix*mv;
      }`,
      `${UNIFORMS_GLSL}varying float vA;varying float vL;
      void main(){
        float d=length(gl_PointCoord-.5);
        float a=smoothstep(.5,.12,d);
        gl_FragColor=vec4(mix(uColor,vec3(1.,.86,.8),vL*.4),a*clamp(vA,0.,1.));
      }`,
      { uPx: { value: 2.3 } }
    );
    spin.add(new THREE.Points(dotGeo, dotMat));

    // Inner atmospheric haze + glass shell
    const hazeMat = createShaderMat(
      `${UNIFORMS_GLSL}varying vec3 vN,vV,vP;void main(){vec4 mv=modelViewMatrix*vec4(position,1.);vN=normalize(normalMatrix*normal);vV=-mv.xyz;vP=position;gl_Position=projectionMatrix*mv;}`,
      `${UNIFORMS_GLSL}varying vec3 vN,vV,vP;${NOISE_GLSL}void main(){float f=pow(1.-max(dot(normalize(vN),normalize(vV)),0.),1.6);float c=fbm(vP*2.4+vec3(0.,uTime*.08,uTime*.05));float a=(c*.5+f*.6)*(.12+uEnergy*.2)*uB;gl_FragColor=vec4(mix(uColor,vec3(1.,.8,.7),c*.35),a);}`
    );
    spin.add(new THREE.Mesh(new THREE.SphereGeometry(1.56, 40, 32), hazeMat));

    const glassMat = createShaderMat(
      `${UNIFORMS_GLSL}varying vec3 vN,vV;void main(){vec4 mv=modelViewMatrix*vec4(position,1.);vN=normalize(normalMatrix*normal);vV=-mv.xyz;gl_Position=projectionMatrix*mv;}`,
      `${UNIFORMS_GLSL}varying vec3 vN,vV;void main(){vec3 n=normalize(vN),v=normalize(vV);float f=pow(1.-max(dot(n,v),0.),3.);float s=pow(max(dot(n,normalize(vec3(-.55,.6,.6))),0.),10.)+.7*pow(max(dot(n,normalize(vec3(.6,-.55,.5))),0.),10.);float a=(.04+f*.55+f*s*2.)*(.7+uEnergy*.5)*uB;gl_FragColor=vec4(mix(uColor,vec3(1.,.92,.88),min(f*s,1.)),a);}`
    );
    scene.add(new THREE.Mesh(new THREE.SphereGeometry(1.66, 48, 36), glassMat));

    // Tinted material registry
    const tints: Array<{
      m: THREE.LineBasicMaterial | THREE.LineDashedMaterial | THREE.MeshBasicMaterial | THREE.PointsMaterial;
      o: number;
      k: number;
    }> = [];
    const registerTint = <
      T extends THREE.LineBasicMaterial | THREE.LineDashedMaterial | THREE.MeshBasicMaterial | THREE.PointsMaterial
    >(m: T, o: number, k = 0): T => {
      m.transparent = true;
      m.depthWrite = false;
      m.depthTest = false;
      m.blending = THREE.AdditiveBlending;
      tints.push({ m, o, k });
      return m;
    };
    const lineMat = (o: number, k = 0) => registerTint(new THREE.LineBasicMaterial({ color: 0xffffff }), o, k);
    const meshMat = (o: number, k = 0) =>
      registerTint(new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide }), o, k);

    // Lat/Lon globe grid
    const gridPos: number[] = [];
    const R = 1.6;
    for (let la = -60; la <= 60; la += 30) {
      const rr = Math.cos((la * Math.PI) / 180) * R;
      const yy = Math.sin((la * Math.PI) / 180) * R;
      for (let k = 0; k < 72; k++) {
        const a1 = (k / 72) * Math.PI * 2;
        const a2 = ((k + 1) / 72) * Math.PI * 2;
        gridPos.push(Math.cos(a1) * rr, yy, Math.sin(a1) * rr, Math.cos(a2) * rr, yy, Math.sin(a2) * rr);
      }
    }
    for (let lo = 0; lo < 12; lo++) {
      const ph = (lo / 12) * Math.PI;
      for (let k = 0; k < 48; k++) {
        const b1 = (k / 48) * Math.PI * 2;
        const b2 = ((k + 1) / 48) * Math.PI * 2;
        gridPos.push(
          Math.cos(ph) * Math.cos(b1) * R, Math.sin(b1) * R, Math.sin(ph) * Math.cos(b1) * R,
          Math.cos(ph) * Math.cos(b2) * R, Math.sin(b2) * R, Math.sin(ph) * Math.cos(b2) * R
        );
      }
    }
    const gridGeo = new THREE.BufferGeometry();
    gridGeo.setAttribute('position', new THREE.Float32BufferAttribute(gridPos, 3));
    spin.add(new THREE.LineSegments(gridGeo, lineMat(0.08, 0)));

    // Great circles
    const gcs: THREE.LineLoop[] = [];
    const gcGeo = makeCircleGeometry(1.605, 96);
    for (let g = 0; g < 6; g++) {
      const gc = new THREE.LineLoop(gcGeo, lineMat(0.32, 0.1));
      gc.rotation.set(Math.random() * Math.PI, Math.random() * Math.PI, Math.random() * Math.PI);
      gc.userData.w = (Math.random() - 0.5) * 0.18;
      spin.add(gc);
      gcs.push(gc);
    }

    // Animated data arcs
    interface ArcItem {
      g: THREE.BufferGeometry;
      m: THREE.ShaderMaterial;
      p: number;
      sp: number;
    }
    const arcs: ArcItem[] = [];
    const fillArc = (ar: ArcItem) => {
      const A = new THREE.Vector3().randomDirection();
      let B = new THREE.Vector3().randomDirection();
      let guard = 0;
      while ((A.angleTo(B) < 0.7 || A.angleTo(B) > 2) && guard++ < 12) {
        B = new THREE.Vector3().randomDirection();
      }
      const ang = A.angleTo(B);
      const attr = ar.g.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i <= 48; i++) {
        const t = i / 48;
        const v = A.clone()
          .lerp(B, t)
          .normalize()
          .multiplyScalar(1.62 + (Math.sin(t * Math.PI) * 0.28 * ang) / 1.4);
        attr.setXYZ(i, v.x, v.y, v.z);
      }
      attr.needsUpdate = true;
    };

    for (let s = 0; s < 6; s++) {
      const ag = new THREE.BufferGeometry();
      const ap = new Float32Array(49 * 3);
      const at = new Float32Array(49);
      for (let j = 0; j < 49; j++) at[j] = j / 48;
      ag.setAttribute('position', new THREE.BufferAttribute(ap, 3));
      ag.setAttribute('aT', new THREE.BufferAttribute(at, 1));
      const am = createShaderMat(
        'attribute float aT;varying float vT;void main(){vT=aT;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
        `${UNIFORMS_GLSL}uniform float uHead,uVis;varying float vT;void main(){float d=uHead-vT;float a=step(0.,d)*smoothstep(.6,0.,d)+smoothstep(.04,0.,abs(d))*1.5;gl_FragColor=vec4(mix(uColor,vec3(1.),.45),clamp(a,0.,1.)*uVis*uB);}`,
        { uHead: { value: 0 }, uVis: { value: 0 } }
      );
      const ar: ArcItem = { g: ag, m: am, p: Math.random(), sp: 0.3 + Math.random() * 0.3 };
      fillArc(ar);
      spin.add(new THREE.Line(ag, am));
      arcs.push(ar);
    }

    // Inner core + icosahedron cages + gyros
    const coreMat = createShaderMat(
      `${UNIFORMS_GLSL}varying vec3 vN,vV,vP;void main(){vec4 mv=modelViewMatrix*vec4(position,1.);vN=normalize(normalMatrix*normal);vV=-mv.xyz;vP=position;gl_Position=projectionMatrix*mv;}`,
      `${UNIFORMS_GLSL}varying vec3 vN,vV,vP;${NOISE_GLSL}void main(){float f=pow(1.-max(dot(normalize(vN),normalize(vV)),0.),2.);float c=fbm(vP*4.+vec3(uTime*.5,-uTime*.3,uTime*.4));float c2=fbm(vP*8.-uTime*.7);float hh=clamp(c*.9+c2*.4+f*.5,0.,1.);gl_FragColor=vec4(mix(uColor*.6,vec3(1.,.9,.75),smoothstep(.55,1.,hh)),(.25+hh*.7)*(.5+uEnergy)*uB);}`
    );
    const core = new THREE.Mesh(new THREE.IcosahedronGeometry(0.55, 3), coreMat);
    spin.add(core);

    const cage = new THREE.LineSegments(
      new THREE.WireframeGeometry(new THREE.IcosahedronGeometry(0.82, 1)),
      lineMat(0.45, 0.2)
    );
    const cage2 = new THREE.LineSegments(
      new THREE.WireframeGeometry(new THREE.IcosahedronGeometry(1.08, 0)),
      lineMat(0.3, 0.1)
    );
    spin.add(cage, cage2);

    const gyros = [0.68, 0.92, 1.2].map((rad, i) => {
      const l = new THREE.LineLoop(makeCircleGeometry(rad, 84), lineMat(0.55, 0.15));
      l.rotation.set(i * 1.1, i * 0.7, 0);
      l.userData.s = [0.7, -0.5, 0.4][i];
      spin.add(l);
      return l;
    });

    // Camera-facing HUD rings
    const hud = new THREE.Group();
    scene.add(hud);
    const makeRing = (r0: number, r1: number, o: number, k = 0, t0 = 0, len = Math.PI * 2) =>
      new THREE.Mesh(new THREE.RingGeometry(r0, r1, 84, 1, t0, len), meshMat(o, k));

    hud.add(makeRing(1.745, 1.752, 0.55, 0.1));
    hud.add(makeRing(1.8, 1.804, 0.4, 0));
    hud.add(makeRing(2.0, 2.003, 0.25, 0));

    const dash = new THREE.LineLoop(
      makeCircleGeometry(2.34, 160),
      registerTint(new THREE.LineDashedMaterial({ color: 0xffffff, dashSize: 0.05, gapSize: 0.07 }), 0.3, 0)
    );
    dash.computeLineDistances();
    hud.add(dash);

    const tickPos: number[] = [];
    for (let tk = 0; tk < 120; tk++) {
      const ta = (tk / 120) * Math.PI * 2;
      const r0 = 1.87;
      const r1 = tk % 10 === 0 ? 1.99 : tk % 5 === 0 ? 1.94 : 1.91;
      tickPos.push(Math.cos(ta) * r0, Math.sin(ta) * r0, 0, Math.cos(ta) * r1, Math.sin(ta) * r1, 0);
    }
    const tickGeo = new THREE.BufferGeometry();
    tickGeo.setAttribute('position', new THREE.Float32BufferAttribute(tickPos, 3));
    const ticks = new THREE.LineSegments(tickGeo, lineMat(0.5, 0));
    hud.add(ticks);

    const rA = new THREE.Group();
    const rB = new THREE.Group();
    const rC = new THREE.Group();
    rA.add(
      makeRing(2.07, 2.1, 0.9, 0.15, 0.2, 1.3),
      makeRing(2.07, 2.1, 0.9, 0.15, 2.4, 0.7),
      makeRing(2.07, 2.1, 0.9, 0.15, 4.0, 1.9)
    );
    rB.add(
      makeRing(2.19, 2.205, 0.75, 0.1, 1.0, 0.9),
      makeRing(2.19, 2.205, 0.75, 0.1, 3.6, 1.5),
      makeRing(2.19, 2.205, 0.4, 0, 5.7, 0.4)
    );
    rC.add(
      makeRing(1.69, 1.705, 0.7, 0.2, 0.6, 1.0),
      makeRing(1.69, 1.705, 0.7, 0.2, 3.2, 0.6),
      makeRing(1.69, 1.705, 0.5, 0.1, 4.5, 0.9)
    );
    hud.add(rA, rB, rC);

    // Sweep wedge
    const sweepMat = createShaderMat(
      'varying vec2 vU;void main(){vU=position.xy;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      `${UNIFORMS_GLSL}uniform float uA;varying vec2 vU;void main(){float a=atan(vU.y,vU.x);float d=mod(uA-a,6.2832);float r=length(vU);float m=smoothstep(.3,1.7,r);float v=smoothstep(1.3,0.,d)*m*(.12+uEnergy*.25)+smoothstep(.03,0.,d)*.4*m;gl_FragColor=vec4(uColor,v*uB);}`,
      { uA: { value: 0 } }
    );
    const sweep = new THREE.Mesh(new THREE.CircleGeometry(1.74, 48), sweepMat);
    hud.add(sweep);

    // Ripples + audio wave ring
    const ripples = [0, 1, 2].map(() => {
      const m = makeRing(0.995, 1, 0.5, 0.1);
      hud.add(m);
      return m;
    });
    const WN = 140;
    const waveGeo = new THREE.BufferGeometry();
    waveGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array((WN + 1) * 3), 3));
    const wave = new THREE.Line(waveGeo, lineMat(0.35, 0.15));
    hud.add(wave);

    // Embers + dust
    const embCount = 360;
    const embPos = new Float32Array(embCount * 3);
    const embSeed = new Float32Array(embCount);
    for (let ei = 0; ei < embCount; ei++) {
      const ed = new THREE.Vector3().randomDirection();
      embPos[ei * 3] = ed.x;
      embPos[ei * 3 + 1] = ed.y;
      embPos[ei * 3 + 2] = ed.z;
      embSeed[ei] = Math.random();
    }
    const embGeo = new THREE.BufferGeometry();
    embGeo.setAttribute('position', new THREE.BufferAttribute(embPos, 3));
    embGeo.setAttribute('aS', new THREE.BufferAttribute(embSeed, 1));
    const embMat = createShaderMat(
      `${UNIFORMS_GLSL}uniform float uPx,uBurn;attribute float aS;varying float vA;void main(){vec3 d=normalize(position);float life=fract(uTime*(.08+aS*.12)+aS*7.);float r=1.65+life*(.9+uBurn*1.2);vec3 p=d*r+vec3(sin(uTime*.7+aS*20.),cos(uTime*.5+aS*13.),0.)*.06*life;vec4 mv=modelViewMatrix*vec4(p,1.);vA=(1.-life)*smoothstep(0.,.08,life)*(.3+uEnergy*.9+uBurn)*uB;gl_PointSize=max(1.,uPx*(1.6+aS*1.6)*(1.-life*.5)*8.3/(-mv.z));gl_Position=projectionMatrix*mv;}`,
      `${UNIFORMS_GLSL}varying float vA;void main(){float d=length(gl_PointCoord-.5);float a=smoothstep(.5,0.,d);gl_FragColor=vec4(mix(uColor,vec3(1.,.8,.6),.5),a*clamp(vA,0.,1.));}`,
      { uPx: { value: 2.3 }, uBurn: { value: 0 } }
    );
    spin.add(new THREE.Points(embGeo, embMat));

    const dustCount = 260;
    const dustPos = new Float32Array(dustCount * 3);
    for (let d = 0; d < dustCount; d++) {
      const dr = 1.9 + Math.random() * 1.5;
      const da = Math.random() * Math.PI * 2;
      dustPos[d * 3] = Math.cos(da) * dr;
      dustPos[d * 3 + 1] = (Math.random() - 0.5) * 4.2;
      dustPos[d * 3 + 2] = Math.sin(da) * dr;
    }
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
    const dust = new THREE.Points(
      dustGeo,
      registerTint(new THREE.PointsMaterial({ color: 0xffffff, size: 0.032, sizeAttenuation: true }), 0.55, 0.2)
    );
    scene.add(dust);

    const resize = () => {
      const w = Math.max(1, host.clientWidth);
      const h = Math.max(1, host.clientHeight);
      camera.aspect = w / h;
      const aspectZ = Math.max(8.3, (8.3 / (w / h)) * 0.96);
      camera.position.z = aspectZ * 1.18;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
      const px2 = 2.3 * pr * clamp(h / 600, 0.65, 1.4);
      dotMat.uniforms.uPx.value = px2;
      embMat.uniforms.uPx.value = px2;
    };
    const ro = new ResizeObserver(resize);
    ro.observe(host);
    resize();

    // Pointer drag-to-rotate
    const dragQuat = new THREE.Quaternion();
    const idQuat = new THREE.Quaternion();
    let pointerDown = false;
    let lastPx = 0;
    let lastPy = 0;

    const onDown = (e: PointerEvent) => {
      pointerDown = true;
      lastPx = e.clientX;
      lastPy = e.clientY;
    };
    const onMove = (e: PointerEvent) => {
      if (!pointerDown || reducedRef.current) return;
      const dx = e.clientX - lastPx;
      const dy = e.clientY - lastPy;
      lastPx = e.clientX;
      lastPy = e.clientY;
      dragQuat
        .premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), dx * 0.008))
        .premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), dy * 0.008));
    };
    const onUp = () => {
      pointerDown = false;
    };

    const el = renderer.domElement;
    el.addEventListener('pointerdown', onDown);
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerup', onUp);
    el.addEventListener('pointercancel', onUp);

    let rafId = 0;
    let last = performance.now();
    let t = 0;
    let lastState = stateRef.current;
    let burst = 0;
    let kick = 0;
    let punch = 0;
    let sweepA = 0;
    const waveAttr = waveGeo.getAttribute('position') as THREE.BufferAttribute;

    const animate = (now: number) => {
      rafId = requestAnimationFrame(animate);
      if (document.hidden) {
        last = now;
        return;
      }

      const p = profileRef.current;
      const curState = stateRef.current;
      const cfg = STATE_CONFIGS[curState] ?? STATE_CONFIGS.IDLE;
      const rawDt = Math.min(0.04, Math.max(0.001, (now - last) / 1000));
      last = now;
      const dt = rawDt * (p.animationSpeed || 1);
      t += dt;

      if (curState !== lastState) {
        lastState = curState;
        burst = 1;
        kick = 1;
        punch = 1;
      }

      const mo = reducedRef.current ? 0 : 1;
      const audio = clamp(
        (curState === 'SPEAKING' ? outputRmsRef.current : micRmsRef.current) *
          (p.audioSensitivity || 1) *
          2.2,
        0,
        1
      );

      const targetEnergy = cfg.p * 0.85;
      energy += (targetEnergy - energy) * (1 - Math.exp(-3.2 * dt));
      burst = Math.max(0, burst - dt * 0.7);
      const e = clamp(energy + audio * 0.35 + burst * 0.35, 0, 1);

      const baseHex = p.colorMode === 'cyan' ? '#00e5ff' : cfg.c;
      col.lerp(targetColor.set(baseHex), 1 - Math.exp(-4 * dt));

      const B = curState === 'OFFLINE' ? 0.65 : 1;
      sharedUniforms.uTime.value = t;
      sharedUniforms.uEnergy.value = e;
      sharedUniforms.uAudio.value = audio;
      sharedUniforms.uB.value = B * clamp(p.brightness || 1, 0.55, 1.5);

      if (mo) {
        spin.rotation.y += dt * cfg.spin * 2.4 * (1 + e * 0.8 + kick * 2.5);
        dragQuat.slerp(idQuat, pointerDown ? 0 : Math.min(1, dt * 0.35));
        const kf = (curState === 'THINKING' ? 1.8 : 1) * (1 + kick * 4);
        rA.rotation.z -= dt * (0.3 + e * 0.8) * kf;
        rB.rotation.z += dt * (0.22 + e * 0.6) * kf;
        rC.rotation.z -= dt * 0.45 * kf;
        ticks.rotation.z += dt * 0.03;
        dust.rotation.y += dt * 0.03;
        sweepA = (sweepA + dt * (curState === 'THINKING' ? 2.4 : 0.9)) % (Math.PI * 2);
        cage.rotation.y += dt * 0.5;
        cage.rotation.x += dt * 0.2;
        cage2.rotation.y -= dt * 0.35;
        gyros.forEach((l) => {
          l.rotation.x += dt * l.userData.s;
          l.rotation.y += dt * l.userData.s * 0.6;
        });
        gcs.forEach((c) => {
          c.rotation.z += dt * c.userData.w;
        });
      }
      drag.quaternion.copy(dragQuat);

      for (const u of tints) {
        u.m.color.copy(col).lerp(white, u.k);
        u.m.opacity = u.o * (0.5 + 0.7 * e) * B;
      }

      const glowBoost = clamp(p.glowIntensity ?? 1, 0.1, 1.6);
      glow.material.color.copy(col);
      glow.material.opacity = (0.22 + e * 0.34) * glowBoost * B;
      glow.scale.setScalar(7.4 * (1 + punch * 0.15 + e * 0.05));

      arcs.forEach((ar, i) => {
        const on = i < cfg.arcs && mo === 1;
        if (on) {
          ar.p += dt * ar.sp;
          if (ar.p > 1.4) {
            ar.p = 0;
            ar.sp = 0.3 + Math.random() * 0.35;
            fillArc(ar);
          }
        }
        ar.m.uniforms.uHead.value = ar.p;
        ar.m.uniforms.uVis.value += ((on ? 1 : 0) - ar.m.uniforms.uVis.value) * Math.min(1, dt * 4);
      });

      const rs = curState === 'LISTENING' ? 1 : curState === 'SPEAKING' ? audio * 1.6 : 0;
      ripples.forEach((m, i) => {
        const ph = (t * 0.45 * mo + i / 3) % 1;
        m.scale.setScalar(1.78 + ph * 0.6);
        const found = tints.find((x) => x.m === m.material);
        if (found) found.o = (1 - ph) * 0.55 * clamp(rs, 0, 1);
      });

      const wa = curState === 'SPEAKING' || curState === 'LISTENING' ? audio : 0;
      for (let w = 0; w <= WN; w++) {
        const an = (w / WN) * Math.PI * 2;
        const rr =
          1.755 +
          wa * 0.17 * (Math.sin(an * 7 + t * 8) * 0.5 + Math.sin(an * 13 - t * 5) * 0.35 + Math.sin(an * 3 + t * 3) * 0.15);
        waveAttr.setXYZ(w, Math.cos(an) * rr, Math.sin(an) * rr, 0);
      }
      waveAttr.needsUpdate = true;

      sweepMat.uniforms.uA.value = sweepA;
      core.scale.setScalar(1 + audio * 0.3 + Math.sin(t * 3) * 0.04 + burst * 0.2);
      embMat.uniforms.uBurn.value = burst;
      kick = Math.max(0, kick - dt * 1.2);
      punch = Math.max(0, punch - dt * 1.8);
      tilt.scale.setScalar((1 + punch * 0.07) * (p.scale || 1));
      hud.visible = Boolean(p.showHudRings);
      hud.rotation.x = Math.sin(t * 0.35) * 0.1 * mo;
      hud.rotation.y = Math.cos(t * 0.28) * 0.12 * mo;

      renderer.render(scene, camera);
    };
    rafId = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
      el.removeEventListener('pointerdown', onDown);
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerup', onUp);
      el.removeEventListener('pointercancel', onUp);
      scene.traverse((obj) => {
        if ('geometry' in obj && obj.geometry instanceof THREE.BufferGeometry) {
          obj.geometry.dispose();
        }
        if ('material' in obj && obj.material) {
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          mats.forEach((m) => m.dispose());
        }
      });
      glowTex.dispose();
      renderer.dispose();
      if (el.parentNode === host) {
        host.removeChild(el);
      }
    };
  }, [micRmsRef, outputRmsRef]);

  if (webglError) {
    return (
      <div className={`w-full h-full flex items-center justify-center bg-[#020508] text-center px-6 ${className}`}>
        <div className="space-y-1">
          <p className="text-xs uppercase tracking-[0.2em] text-[#FF4A5E]" style={{ fontFamily: 'var(--font-hud)' }}>
            Reactor V2 Fallback
          </p>
          <p className="text-xs text-white/65">{webglError}</p>
        </div>
      </div>
    );
  }

  return (
    <div
      ref={hostRef}
      className={`relative w-full h-full bg-[#020508] overflow-hidden ${className}`}
      style={{
        background: 'radial-gradient(circle at 50% 48%, #18060a 0%, #050304 68%, #020508 100%)',
        transform: `translate(${profile.offsetX}%, ${profile.offsetY}%)`,
        filter: `contrast(${profile.contrast})`,
      }}
      aria-label="Aveylo Reactor V2 Hologram"
    />
  );
};
