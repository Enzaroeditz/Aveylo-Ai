/**
 * Exact GLSL shader sources ported from the supplied Sentinel-Hologram asset.
 * Everything that sits on the body (fill, contour beads, synapses, dispersion particles)
 * shares deform() so head turns, tilts, nods, and breathing stay tightly synchronized.
 */

export const GLSL_NOISE = /* glsl */ `
float hash21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vnoise2(vec2 p) {
  vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}
float fbm2(vec2 p) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) {
    s += a * vnoise2(p);
    p = p * 2.03 + 17.1;
    a *= 0.5;
  }
  return s;
}
`;

export const GLSL_BODY =
  GLSL_NOISE +
  /* glsl */ `
uniform float uTime;
uniform mat3 uHeadRot;
uniform vec3 uPivot;
uniform float uBreath;
uniform float uPx;
uniform vec3 uCoreRest;
uniform float uCore;
uniform vec3 hc0, hc1, hc2, hc3;

float headW(float y) { return smoothstep(-1.4, -0.75, y); }
vec3 deform(vec3 p) {
  float w = headW(p.y);
  vec3 r = uHeadRot * (p - uPivot) + uPivot;
  vec3 q = mix(p, r, w);
  float chest = 1.0 - smoothstep(-2.4, -1.45, p.y);
  q += vec3(0.0, 0.022, 0.018) * uBreath * chest;
  q.x *= 1.0 + 0.006 * uBreath * chest;
  return q;
}
vec3 deformN(vec3 p, vec3 n) { return normalize(mix(n, uHeadRot * n, headW(p.y))); }

float coreHeat(vec3 p) {
  vec2 d = (p.xy - uCoreRest.xy) * vec2(0.78, 1.0);
  float n = fbm2(p.xy * 3.4 + vec2(0.0, -uTime * 0.4)) - 0.47;
  float r = length(d) * (1.0 + 1.1 * n);
  float front = smoothstep(0.15, 0.55, p.z) * smoothstep(-1.0, -0.7, p.y);
  float g = exp(-r * r / 0.05) * front;
  return 1.35 * (1.0 - exp(-uCore * g * 0.95));
}

vec3 heatRamp(float h) {
  vec3 c = mix(hc3, hc2, smoothstep(0.05, 0.4, h));
  c = mix(c, hc1, smoothstep(0.4, 0.8, h));
  return mix(c, hc0, smoothstep(0.8, 1.4, h));
}
`;

export const GLSL_DOF = /* glsl */ `
uniform float uFocus, uDof;
float coc(float depth) { return clamp(abs(depth - uFocus) * uDof, 0.0, 2.2); }
float haze(float depth) { return exp(-max(0.0, depth - 13.0) * 0.075); }
`;

export const BODY_VS =
  GLSL_BODY +
  /* glsl */ `
varying vec3 vRest;
varying vec3 vN;
varying vec3 vV;
void main() {
  vRest = position;
  vec4 mv = modelViewMatrix * vec4(deform(position), 1.0);
  vN = normalize(normalMatrix * deformN(position, normal));
  vV = -mv.xyz;
  gl_Position = projectionMatrix * mv;
}
`;

export const FILL_FS =
  GLSL_BODY +
  /* glsl */ `
uniform float uBrightness;
varying vec3 vRest;
varying vec3 vN;
varying vec3 vV;
void main() {
  float facing = abs(dot(normalize(vN), normalize(vV)));
  float h = coreHeat(vRest);
  vec3 c = heatRamp(h) * h * 0.3;
  c += hc3 * 0.05 * smoothstep(0.15, 0.9, facing) * smoothstep(-3.9, -1.0, vRest.y);
  gl_FragColor = vec4(c * uBrightness, 1.0);
}
`;

export const CONTOUR_VS =
  GLSL_BODY +
  /* glsl */ `
uniform float uRipple, uRipplePhase, uRippleBright, uLine, uWave, uBrightness;
uniform vec4 uBands;
uniform vec3 cDeep, cBright;
attribute vec3 aNormal;
attribute vec2 aSeed;
varying vec3 vCol;
void main() {
  vec3 p = position;
  float dc = length((p.xy - uCoreRest.xy) * vec2(1.0, 0.85));
  float faceZone = smoothstep(0.05, 0.45, p.z) * smoothstep(-1.05, -0.8, p.y);
  float wave = sin(dc * 15.0 - uRipplePhase) * exp(-dc * 1.6) * faceZone;
  vec2 e = (p.xy - uCoreRest.xy) * vec2(0.85, 1.25);
  float glow = exp(-dot(e, e) / 0.11) * faceZone;
  float wf = uBands.x * sin(p.x * 8.0 - uTime * 6.0)
           + uBands.y * sin(p.x * 15.0 + uTime * 9.5)
           + uBands.z * sin(p.x * 27.0 - uTime * 15.0)
           + uBands.w * sin(p.x * 41.0 + uTime * 22.0);
  vec3 rest = p + aNormal * (0.004 + 0.022 * uRipple * wave) + vec3(0.0, 0.014 * uRipple * wave + 0.028 * uWave * glow * wf, 0.0);
  vec4 mv = modelViewMatrix * vec4(deform(rest), 1.0);
  vec3 n = normalize(normalMatrix * deformN(p, aNormal));
  float facing = abs(dot(n, normalize(-mv.xyz)));
  float rim = pow(1.0 - facing, 2.0);
  float edge = smoothstep(0.0, 0.16, facing);
  vec3 col = mix(cDeep, cBright, 0.4 + 0.6 * rim);
  float h = coreHeat(p);
  col = mix(col, heatRamp(h), clamp(h * 1.5, 0.0, 1.0));
  float rb = 1.0 + uRippleBright * pow(max(0.0, sin(dc * 10.0 - uRipplePhase)), 6.0) * exp(-dc * 1.2) * faceZone;
  float body = mix(0.9, 1.0, smoothstep(-1.6, -1.0, p.y)) * mix(0.35, 1.0, smoothstep(-4.0, -3.0, p.y));
  float chest = mix(1.0, mix(0.55, 1.0, smoothstep(0.08, 0.95, abs(p.x))), 1.0 - smoothstep(-2.1, -1.55, p.y));
  float tw = 0.72 + 0.28 * sin(uTime * (1.3 + aSeed.x * 3.0) + aSeed.x * 60.0);
  float torsoLift = mix(mix(3.0, 2.0, smoothstep(-1.4, -1.1, p.y)), 0.8, smoothstep(-1.0, -0.88, p.y));
  float isTorso = 1.0 - smoothstep(-1.25, -1.05, p.y);
  float top = 1.0 - 0.8 * isTorso * smoothstep(0.55, 0.85, aNormal.y);
  vCol = col * top * mix(edge, smoothstep(0.0, 0.12, facing), isTorso) * mix(0.65 + 1.4 * rim, 1.3 + 1.8 * rim, isTorso) * rb * body * chest * torsoLift * tw * uLine * uBrightness * (1.0 + h * 0.9) * (1.0 + 0.7 * uWave * glow * abs(wf));
  gl_PointSize = uPx * (1.0 + aSeed.y * 0.45) * (6.5 / -mv.z);
  gl_Position = projectionMatrix * mv;
}
`;

export const CONTOUR_FS = /* glsl */ `
varying vec3 vCol;
void main() {
  float a = 1.0 - smoothstep(0.0, 0.5, length(gl_PointCoord - 0.5));
  gl_FragColor = vec4(vCol * a * sqrt(a) * 1.35, 1.0);
}
`;

export const DEPTH_VS =
  GLSL_BODY +
  'void main(){ gl_Position = projectionMatrix * modelViewMatrix * vec4(deform(position), 1.0); }';
export const DEPTH_FS = 'void main(){ gl_FragColor = vec4(0.0); }';

export const DISPERSION_VS =
  GLSL_BODY +
  /* glsl */ `
uniform float uEnergy;
attribute vec3 aNormal;
attribute vec4 aSeed;
varying float vA;
varying float vGold;
void main() {
  float life = fract(uTime * (0.05 + aSeed.y * 0.12) * (1.0 + uEnergy * 0.7) + aSeed.x);
  vec3 drift = aNormal * (0.01 + life * aSeed.z) + vec3(0.0, life * aSeed.z * 0.45, 0.0);
  drift += 0.05 * life * vec3(sin(uTime * 0.7 + aSeed.x * 40.0), cos(uTime * 0.5 + aSeed.y * 31.0), sin(uTime * 0.6 + aSeed.z * 17.0));
  vec3 rest = position + drift;
  vec3 q = mix(rest, uHeadRot * (rest - uPivot) + uPivot, headW(position.y));
  vec4 mv = modelViewMatrix * vec4(q, 1.0);
  gl_PointSize = uPx * (0.5 + aSeed.w * 1.3) * (6.0 / -mv.z);
  vA = smoothstep(0.0, 0.06, life) * pow(1.0 - life, 1.4);
  vGold = step(0.88, fract(aSeed.x * 7.13));
  gl_Position = projectionMatrix * mv;
}
`;

export const DISPERSION_FS = /* glsl */ `
uniform vec3 cRed, cGold;
uniform float uBrightness;
varying float vA;
varying float vGold;
void main() {
  float d = length(gl_PointCoord - 0.5);
  float a = 1.0 - smoothstep(0.0, 0.5, d);
  gl_FragColor = vec4(mix(cRed, cGold, vGold) * a * a * vA * 0.9 * uBrightness, 1.0);
}
`;

export function makeSynapseVS(burstCount: number): string {
  return (
    GLSL_BODY +
    /* glsl */ `
uniform vec4 uBursts[${burstCount}];
uniform float uFire, uBase, uShimmer, uMaxDist;
attribute float aDist;
attribute float aSeed;
attribute float aLvl;
varying float vI;
void main() {
  float fire = 0.0;
  for (int i = 0; i < ${burstCount}; i++) {
    vec4 b = uBursts[i];
    float age = uTime - b.x;
    if (age < 0.0 || age > 3.0) continue;
    float front = age * b.z;
    float k = exp(-pow((aDist - front) / 0.08, 2.0));
    fire += k * b.y * (1.0 - smoothstep(uMaxDist * 0.7, uMaxDist * 1.05, front));
  }
  float flick = step(0.8, fract(sin(aSeed * 91.7 + floor(uTime * 22.0) * 13.1) * 43758.5)) * uFire;
  float shimmer = uShimmer * (0.5 + 0.5 * sin(aDist * 9.0 - uTime * 1.3));
  vI = uBase * (1.0 - aLvl * 0.22) + fire + flick * (0.9 - aLvl * 0.2) + shimmer;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(deform(position), 1.0);
}
`
  );
}

export const SYNAPSE_FS = /* glsl */ `
uniform vec3 cGold, cHot;
uniform float uBrightness;
varying float vI;
void main() {
  gl_FragColor = vec4(mix(cGold, cHot, clamp(vI * 0.6 - 0.35, 0.0, 1.0)) * min(vI, 1.6) * 0.85 * uBrightness, 1.0);
}
`;

export const GLOW_VS =
  'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }';

export const GLOW_FS =
  GLSL_NOISE +
  /* glsl */ `
uniform float uTime, uI, uNoise;
uniform vec3 c0, c1, c2, c3;
varying vec2 vUv;
void main() {
  vec2 q = vUv - 0.5;
  float n = fbm2(q * 5.0 + vec2(uTime * 0.13, -uTime * 0.31)) - 0.47;
  float r = length(q * vec2(1.0, 1.15)) * 2.0 * (1.0 + uNoise * n);
  vec3 col = mix(c0, c1, smoothstep(0.0, 0.18, r));
  col = mix(col, c2, smoothstep(0.18, 0.45, r));
  col = mix(col, c3, smoothstep(0.45, 0.85, r));
  float a = pow(1.0 - smoothstep(0.0, 1.0, r), 2.2) * exp(-r * r * 2.5);
  gl_FragColor = vec4(col * a * uI, 1.0);
}
`;

export const RING_VS =
  'attribute float aA; attribute float aR; varying float vA; varying float vR; void main(){ vA = aA; vR = aR; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';

export const RING_FS = /* glsl */ `
uniform float uTime, uOn;
uniform vec3 cRing, cHot;
varying float vA;
varying float vR;
void main() {
  float turn = vA / 6.28318, dir = mod(vR, 2.0) * 2.0 - 1.0;
  float gaps = step(0.1, fract(turn * (2.0 + vR) + dir * uTime * 0.015));
  float sweep = pow(fract(turn - dir * uTime * (0.09 + 0.03 * vR) + vR * 0.23), 8.0);
  gl_FragColor = vec4(mix(cRing, cHot, sweep * 0.7) * uOn * gaps * (0.16 + 0.75 * sweep) * (1.0 - 0.12 * vR), 1.0);
}
`;

export const RADAR_DOT_VS = /* glsl */ `
uniform float uTime, uPx, uOn;
attribute float aR;
attribute float aPh;
attribute float aSp;
varying float vB;
void main() {
  float a = aPh + uTime * aSp;
  vec4 mv = modelViewMatrix * vec4(cos(a) * aR, sin(a) * aR, 0.0, 1.0);
  gl_PointSize = uPx * 2.2 * (10.0 / -mv.z);
  vB = uOn;
  gl_Position = projectionMatrix * mv;
}
`;

export const RADAR_DOT_FS = /* glsl */ `
uniform vec3 c, cHot;
varying float vB;
void main() {
  float a = 1.0 - smoothstep(0.0, 0.5, length(gl_PointCoord - 0.5));
  gl_FragColor = vec4(mix(c, cHot, a * a) * a * a * vB * 1.5, 1.0);
}
`;

export const WAVE_FS = /* glsl */ `
uniform float uTime;
uniform vec3 c;
varying float vA;
varying float vR;
void main() {
  float dots = step(0.45, fract(vA * (60.0 + vR * 14.0)));
  float pulse = 0.35 + 0.65 * pow(0.5 + 0.5 * sin(vR * 1.3 - uTime * 1.4), 3.0);
  float side = smoothstep(0.15, 0.6, abs(cos(vA)));
  gl_FragColor = vec4(c * dots * pulse * side * 0.32 * (1.0 - vR * 0.09), 1.0);
}
`;

export const MTN_VS =
  GLSL_DOF +
  /* glsl */ `
uniform float uTime, uPx;
attribute float aB;
attribute float aSeed;
varying float vB;
varying float vG;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  float depth = -mv.z, c = coc(depth);
  gl_PointSize = uPx * (0.38 + aSeed * 0.45) * (11.0 / depth) * (1.0 + 0.6 * c) * (1.0 + 1.6 * step(0.99, aSeed));
  vB = aB * (0.8 + 0.2 * sin(uTime * (0.6 + aSeed * 2.0) + aSeed * 50.0)) * haze(depth) / (1.0 + c * c * 0.9);
  vG = step(0.985, aSeed) * aB;
  gl_Position = projectionMatrix * mv;
}
`;

export const MTN_FS = /* glsl */ `
uniform vec3 cDeep, cBright, cGold;
varying float vB;
varying float vG;
void main() {
  float a = 1.0 - smoothstep(0.1, 0.5, length(gl_PointCoord - 0.5));
  vec3 col = mix(cDeep, cBright, clamp(vB * 1.3, 0.0, 1.0));
  col = mix(col, cGold, vG);
  gl_FragColor = vec4(col * a * vB * 0.85, 1.0);
}
`;

export const RIVER_VS =
  GLSL_DOF +
  /* glsl */ `
uniform float uTime;
attribute float aDist;
attribute float aSeed;
varying float vI;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  float flow = pow(0.5 + 0.5 * sin(aDist * 7.0 - uTime * 2.6 + aSeed * 6.28), 8.0);
  float strike = step(0.985, fract(sin(aSeed * 77.0 + floor(uTime * 9.0) * 3.7) * 9137.3));
  vI = (0.45 + 0.9 * flow + 0.6 * strike) * haze(-mv.z) / (1.0 + coc(-mv.z));
  gl_Position = projectionMatrix * mv;
}
`;

export const RIVER_FS = /* glsl */ `
uniform vec3 cAmber, cHot;
varying float vI;
void main() { gl_FragColor = vec4(mix(cAmber, cHot, clamp(vI - 0.5, 0.0, 1.0)) * vI * 1.4, 1.0); }
`;

export const EDGE_VS =
  GLSL_DOF +
  /* glsl */ `
attribute float aB;
varying float vB;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vB = aB * haze(-mv.z) / (1.0 + coc(-mv.z)) * (0.15 + 0.85 * smoothstep(7.0, 13.0, -mv.z));
  gl_Position = projectionMatrix * mv;
}
`;

export const EDGE_FS = /* glsl */ `
uniform vec3 cDeep, cBright;
varying float vB;
void main() { gl_FragColor = vec4(mix(cDeep, cBright, clamp(vB * 1.4, 0.0, 1.0)) * vB * 0.3, 1.0); }
`;

export const FOG_VS =
  'varying vec3 vW; void main(){ vW = (modelMatrix * vec4(position, 1.0)).xyz; gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0); }';

export const FOG_FS =
  GLSL_NOISE +
  /* glsl */ `
uniform float uTime, uI, uScale;
uniform vec3 cFog;
varying vec3 vW;
void main() {
  float n = fbm2(vW.xy * uScale + vec2(uTime * 0.03, 0.0)) * 0.7 + fbm2(vW.xy * uScale * 2.6 - vec2(uTime * 0.05, uTime * 0.02)) * 0.5;
  float low = 1.0 - smoothstep(-3.2, 1.6, vW.y);
  float a = (0.35 * low + 0.1) * smoothstep(0.35, 0.85, n);
  gl_FragColor = vec4(cFog * a * uI, 1.0);
}
`;

export const DUST_VS =
  GLSL_DOF +
  /* glsl */ `
uniform float uTime, uPx, uSize;
attribute vec4 aSeed;
varying float vA;
varying float vGold;
void main() {
  vec3 p = position;
  p.y = -6.0 + mod(p.y + 6.0 + uTime * (0.015 + aSeed.x * 0.045), 10.0);
  p.x += sin(uTime * 0.07 + aSeed.y * 6.28) * 0.35;
  p.z += cos(uTime * 0.06 + aSeed.y * 4.0) * 0.2;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  float c = coc(-mv.z);
  gl_PointSize = uPx * uSize * (0.6 + aSeed.w * 1.4) * (8.0 / -mv.z) * (1.0 + c);
  vA = (0.4 + 0.6 * pow(0.5 + 0.5 * sin(uTime * (0.6 + aSeed.x * 2.0) + aSeed.y * 40.0), 3.0)) / (1.0 + c * c * 0.6);
  vA *= smoothstep(-6.0, -5.0, p.y) * (1.0 - smoothstep(3.0, 4.0, p.y)) * haze(-mv.z);
  vGold = step(0.7, aSeed.z);
  gl_Position = projectionMatrix * mv;
}
`;

export const DUST_FS = /* glsl */ `
uniform vec3 cRed, cGold;
uniform float uAlpha;
varying float vA;
varying float vGold;
void main() {
  float a = 1.0 - smoothstep(0.0, 0.5, length(gl_PointCoord - 0.5));
  gl_FragColor = vec4(mix(cRed, cGold, vGold) * a * a * vA * uAlpha, 1.0);
}
`;
