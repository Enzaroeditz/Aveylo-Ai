import React, { useEffect, useRef } from 'react';
import type { AccentTone } from '../../types/moshi';
import type {
  AppInterfaceMode,
  StartupAnimationStyle,
  StartupSettings,
} from '../../utils/hologramSettings';
import { StartupAudioEngine } from '../../startup/startupAudioEngine';
import {
  getParticleBudget,
  getStartupOrbPalette,
  getStartupSceneState,
  getStartupTotalMs,
  type StartupPalette,
} from '../../startup/startupManager';

interface AveyloStartupOverlayProps {
  variant?: 'brand' | 'beast';
  settings: StartupSettings;
  accentTone?: AccentTone;
  interfaceMode?: AppInterfaceMode;
  effectiveStyle?: StartupAnimationStyle;
  preferredVoiceName?: string;
  isOnline?: boolean;
  hasApiKey?: boolean | null;
  onComplete: () => void;
}

interface Particle {
  // Initial ambient scatter
  sx: number;
  sy: number;
  // Spherical orb target (3D unit sphere)
  theta: number;
  phi: number;
  orbitSpeed: number;
  // Radial zoom tunnel angle & depth
  angle: number;
  speed: number;
  depth: number;
  size: number;
  hueMix: number; // 0=cyan, 0.5=blue, 1=violet
  alpha: number;
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean;
  const num = parseInt(full, 16);
  if (!Number.isFinite(num)) return [0, 240, 255];
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function lerpRgb(
  a: [number, number, number],
  b: [number, number, number],
  t: number
): [number, number, number] {
  const k = Math.max(0, Math.min(1, t));
  return [
    Math.round(a[0] + (b[0] - a[0]) * k),
    Math.round(a[1] + (b[1] - a[1]) * k),
    Math.round(a[2] + (b[2] - a[2]) * k),
  ];
}

function rgbaStr(rgb: [number, number, number], alpha: number): string {
  return `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${Math.max(0, Math.min(1, alpha)).toFixed(3)})`;
}

function createParticles(count: number): Particle[] {
  const list: Particle[] = [];
  for (let i = 0; i < count; i++) {
    // Deterministic-ish golden spiral distribution for cohesive 3D orb
    const u = (i + 0.5) / count;
    const phi = Math.acos(1 - 2 * u);
    const theta = Math.PI * (1 + Math.sqrt(5)) * i;
    const rand = Math.sin((i + 1) * 127.1) * 43758.5453;
    const r = rand - Math.floor(rand);
    const rand2 = Math.sin((i + 1) * 311.7) * 12543.123;
    const r2 = rand2 - Math.floor(rand2);
    list.push({
      sx: (r - 0.5) * 2,
      sy: (r2 - 0.5) * 2,
      theta,
      phi,
      orbitSpeed: 0.25 + r * 0.55,
      angle: r * Math.PI * 2,
      speed: 0.4 + r2 * 0.9,
      depth: r,
      size: 1.0 + r2 * 2.2,
      hueMix: r,
      alpha: 0.35 + r2 * 0.65,
    });
  }
  return list;
}

function getAssetUrl(relPath: string): string {
  const base = (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL || './';
  const normalized = base.endsWith('/') ? base : `${base}/`;
  return `${normalized}${relPath.replace(/^\/+/, '')}`;
}

/**
 * Draws the official A-ribbon energy sweep masked strictly to the pixels of aveylo-symbol.png.
 */
function drawMaskedRibbonSweep(
  maskCanvas: HTMLCanvasElement,
  symbolImg: HTMLImageElement,
  w: number,
  h: number,
  sweep: number,
  intensity: number,
  palette: StartupPalette
): void {
  if (maskCanvas.width !== w || maskCanvas.height !== h) {
    maskCanvas.width = w;
    maskCanvas.height = h;
  }
  const mctx = maskCanvas.getContext('2d');
  if (!mctx) return;

  mctx.clearRect(0, 0, w, h);
  mctx.globalCompositeOperation = 'source-over';
  mctx.drawImage(symbolImg, 0, 0, w, h);

  mctx.globalCompositeOperation = 'source-atop';

  // Build curved path waypoints following the official A-ribbon:
  // lower-left cyan -> up left curve -> apex -> down right purple -> across central wave
  const pts: Array<[number, number]> = [
    [w * 0.16, h * 0.96],
    [w * 0.31, h * 0.58],
    [w * 0.47, h * 0.12],
    [w * 0.58, h * 0.22],
    [w * 0.71, h * 0.6],
    [w * 0.85, h * 0.96],
    [w * 0.67, h * 0.58],
    [w * 0.47, h * 0.69],
    [w * 0.25, h * 0.76],
  ];
  const segCount = pts.length - 1;
  const scaled = Math.max(0, Math.min(1, sweep)) * segCount;
  const idx = Math.min(segCount - 1, Math.floor(scaled));
  const frac = scaled - idx;
  const hx = pts[idx][0] + (pts[idx + 1][0] - pts[idx][0]) * frac;
  const hy = pts[idx][1] + (pts[idx + 1][1] - pts[idx][1]) * frac;

  const cyanRgb = hexToRgb(palette.cyan);
  const violetRgb = hexToRgb(palette.violet);
  const accentMix = lerpRgb(cyanRgb, violetRgb, sweep);

  const grad = mctx.createRadialGradient(hx, hy, 2, hx, hy, Math.max(w, h) * 0.44);
  grad.addColorStop(0, `rgba(255,255,255,${(0.95 * intensity).toFixed(3)})`);
  grad.addColorStop(0.28, rgbaStr(accentMix, 0.78 * intensity));
  grad.addColorStop(0.62, rgbaStr(cyanRgb, 0.24 * intensity));
  grad.addColorStop(1, 'rgba(0,0,0,0)');

  mctx.fillStyle = grad;
  mctx.fillRect(0, 0, w, h);

  // Thin diagonal specular glint
  const glintX = -w * 0.35 + sweep * w * 1.7;
  const glint = mctx.createLinearGradient(glintX - w * 0.2, 0, glintX + w * 0.2, h * 0.4);
  glint.addColorStop(0, 'rgba(255,255,255,0)');
  glint.addColorStop(0.5, `rgba(255,255,255,${(0.52 * intensity).toFixed(3)})`);
  glint.addColorStop(1, 'rgba(255,255,255,0)');
  mctx.fillStyle = glint;
  mctx.fillRect(0, 0, w, h);

  mctx.globalCompositeOperation = 'source-over';
}

export const AveyloStartupOverlay: React.FC<AveyloStartupOverlayProps> = ({
  variant = 'brand',
  settings,
  accentTone = 'crimson',
  interfaceMode = 'classic',
  effectiveStyle,
  preferredVoiceName,
  onComplete,
}) => {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const audioRef = useRef<StartupAudioEngine | null>(null);
  const doneRef = useRef(false);
  const rafRef = useRef<number>(0);

  const style: StartupAnimationStyle =
    effectiveStyle ?? (settings.animationStyle === 'instant' ? 'minimal' : settings.animationStyle);

  const finish = () => {
    if (doneRef.current) return;
    doneRef.current = true;
    if (rafRef.current) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = 0;
    }
    audioRef.current?.stopAll();
    audioRef.current = null;
    onComplete();
  };

  useEffect(() => {
    doneRef.current = false;
    const totalMs = getStartupTotalMs(style);
    if (totalMs <= 0) {
      finish();
      return;
    }

    const palette = getStartupOrbPalette(accentTone, interfaceMode, settings.colorMode);
    const officialCyan = hexToRgb(palette.cyan);
    const officialBlue = hexToRgb(palette.blue);
    const officialViolet = hexToRgb(palette.violet);
    const themePrimary = hexToRgb(palette.themePrimary);
    const themeSecondary = hexToRgb(palette.themeSecondary);
    const themeEnergy = hexToRgb(palette.themeEnergy);

    const sfxEnabled = settings.sfxEnabled ?? settings.soundEnabled;
    const voiceEnabled = settings.voiceGreetingEnabled;

    const audio = new StartupAudioEngine({
      sfxEnabled,
      voiceEnabled,
      volume: settings.soundVolume,
      greetingVoice: settings.greetingVoice,
      preferredAppVoiceName: preferredVoiceName,
    });
    audioRef.current = audio;

    // Preload exact extracted official brand images (cached by browser)
    const symbolImg = new Image();
    const wordmarkImg = new Image();
    let symbolReady = false;
    let wordmarkReady = false;
    symbolImg.onload = () => {
      symbolReady = true;
    };
    wordmarkImg.onload = () => {
      wordmarkReady = true;
    };
    symbolImg.src = getAssetUrl('assets/brand/aveylo-symbol.png');
    wordmarkImg.src = getAssetUrl('assets/brand/aveylo-wordmark.png');

    const maskCanvas = document.createElement('canvas');

    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d', { alpha: true });

    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (canvas) {
        canvas.width = Math.max(1, Math.floor(width * dpr));
        canvas.height = Math.max(1, Math.floor(height * dpr));
        canvas.style.width = `${width}px`;
        canvas.style.height = `${height}px`;
      }
    };
    resize();
    window.addEventListener('resize', resize, { passive: true });

    const navMem = (navigator as unknown as { deviceMemory?: number }).deviceMemory;
    const isLowMemory = typeof navMem === 'number' && navMem <= 4;
    const particleCount = getParticleBudget(settings.particleQuality, width, isLowMemory);
    const particles = createParticles(particleCount);

    // One-shot audio cue triggers
    let playedLogoSfx = false;
    let playedSweepSfx = false;
    let playedZoomSfx = false;
    let playedOrbSfx = false;
    let playedGreeting = false;
    let playedCompleteSfx = false;

    const startTime = performance.now();
    let smoothAmp = 0;

    // Guaranteed safety fallback so user can never get stuck on black screen
    const safetyTimer = window.setTimeout(finish, totalMs + 950);

    // Stop audio safely if app goes to background
    const onVisibility = () => {
      if (document.hidden) {
        audio.stopAll();
        if (style === 'cinematic') {
          finish();
        }
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    const renderFrame = (now: number) => {
      if (doneRef.current) return;
      const elapsed = now - startTime;
      const state = getStartupSceneState(elapsed, style);

      // Update container opacity smoothly during Scene 7 transition
      if (rootRef.current) {
        rootRef.current.style.opacity = state.overlayOpacity.toFixed(3);
      }

      // Fire one-shot audio design cues synced to timeline
      if (state.scene >= 2 && !playedLogoSfx) {
        playedLogoSfx = true;
        audio.playLogoAppear();
      }
      if (style === 'cinematic') {
        if (state.scene >= 3 && !playedSweepSfx) {
          playedSweepSfx = true;
          audio.playEnergySweep();
        }
        if (state.scene >= 4 && !playedZoomSfx) {
          playedZoomSfx = true;
          audio.playCameraZoom();
        }
        if (state.scene >= 5 && !playedOrbSfx) {
          playedOrbSfx = true;
          audio.playOrbForm();
        }
        if (state.greetingActive && !playedGreeting) {
          playedGreeting = true;
          void audio.playGreeting();
        }
        if (state.scene >= 7 && !playedCompleteSfx) {
          playedCompleteSfx = true;
          audio.playHomeComplete();
        }
      } else if (state.greetingActive && !playedGreeting) {
        playedGreeting = true;
        void audio.playGreeting();
      }

      // Smooth voice-reactive amplitude
      const targetAmp = state.greetingActive ? audio.getAmplitude(now) : 0;
      smoothAmp += (targetAmp - smoothAmp) * 0.24;

      if (ctx) {
        ctx.save();
        ctx.scale(dpr, dpr);

        // Background: Pure #000000 AMOLED canvas fading out in Scene 7
        ctx.clearRect(0, 0, width, height);
        const bgAlpha = 1 - Math.pow(state.homeTransition, 1.35);
        if (bgAlpha > 0.005) {
          ctx.fillStyle = `rgba(0,0,0,${bgAlpha.toFixed(3)})`;
          ctx.fillRect(0, 0, width, height);
        }

        const cx = width * 0.5;
        const cy = height * 0.48;
        const minDim = Math.min(width, height);
        const isOfficialMode = settings.colorMode === 'official';

        // Color blend: official cyan/blue/violet during logo, transitioning smoothly toward active theme on orb
        const themeBlend = isOfficialMode
          ? 0
          : variant === 'beast'
            ? Math.min(1, state.orbFormation * 0.92 + 0.15)
            : Math.min(1, state.orbFormation * 0.72 + state.homeTransition * 0.28);

        const cPrimary = lerpRgb(officialCyan, themePrimary, themeBlend);
        const cSecondary = lerpRgb(officialBlue, themeSecondary, themeBlend);
        const cEnergy = lerpRgb(officialViolet, themeEnergy, themeBlend);

        // 1. Ambient atmospheric radial illumination (Scenes 1–6)
        if (state.ambientGlow > 0.01) {
          const glowR = minDim * (0.48 + state.tunnelStrength * 0.22 + smoothAmp * 0.12);
          const bgGlow = ctx.createRadialGradient(cx, cy, 4, cx, cy, glowR);
          bgGlow.addColorStop(0, rgbaStr(cPrimary, 0.14 * state.ambientGlow));
          bgGlow.addColorStop(0.45, rgbaStr(cEnergy, 0.08 * state.ambientGlow));
          bgGlow.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = bgGlow;
          ctx.fillRect(0, 0, width, height);
        }

        // 2. Scene 4 radial energy tunnel streaks during zoom through A
        if (state.tunnelStrength > 0.02) {
          ctx.save();
          ctx.translate(cx, cy);
          const streakCount = Math.min(54, Math.floor(particles.length * 0.55));
          for (let i = 0; i < streakCount; i++) {
            const p = particles[i];
            const progress = ((state.zoomProgress * (1.2 + p.speed) + p.depth) % 1);
            const rInner = progress * minDim * 0.42;
            const rOuter = rInner + (16 + progress * minDim * 0.22) * state.tunnelStrength;
            const x1 = Math.cos(p.angle) * rInner;
            const y1 = Math.sin(p.angle) * rInner;
            const x2 = Math.cos(p.angle) * rOuter;
            const y2 = Math.sin(p.angle) * rOuter;
            const col = p.hueMix < 0.5 ? officialCyan : officialViolet;
            ctx.strokeStyle = rgbaStr(col, (1 - progress * 0.5) * state.tunnelStrength * 0.65);
            ctx.lineWidth = 1 + progress * 1.8;
            ctx.beginPath();
            ctx.moveTo(x1, y1);
            ctx.lineTo(x2, y2);
            ctx.stroke();
          }
          ctx.restore();
        }

        // 3. Official Logo Render (Scenes 2–4)
        if (state.logoOpacity > 0.01 && symbolReady) {
          const baseLogoW = Math.min(width * 0.58, height * 0.42, 340);
          const symAspect = 621 / 705;
          const symW = baseLogoW;
          const symH = baseLogoW * symAspect;
          const wordAspect = 99 / 741;
          const wordW = baseLogoW * (741 / 705);
          const wordH = wordW * wordAspect;
          const gap = symH * 0.11;
          const totalGroupH = symH + gap + wordH;

          // Center vertically; pivot zoom slightly inside the central triangular aperture of the A
          const symTop = -totalGroupH * 0.5;
          const apertureOffsetY = symTop + symH * 0.58;

          ctx.save();
          // Smooth anchor toward the interior opening of the A during zoom
          const anchorShiftY = apertureOffsetY * state.zoomProgress * -0.55;
          ctx.translate(cx, cy + anchorShiftY);
          ctx.scale(state.logoScale, state.logoScale);
          ctx.globalAlpha = Math.max(0, Math.min(1, state.logoOpacity));

          // Subtle cyan/violet ambient back-glow behind symbol
          if (state.zoomProgress < 0.7) {
            const halo = ctx.createRadialGradient(
              0,
              symTop + symH * 0.5,
              symW * 0.08,
              0,
              symTop + symH * 0.5,
              symW * 0.78
            );
            halo.addColorStop(0, rgbaStr(officialCyan, 0.22 + state.energyIntensity * 0.24));
            halo.addColorStop(0.55, rgbaStr(officialViolet, 0.14 + state.energyIntensity * 0.16));
            halo.addColorStop(1, 'rgba(0,0,0,0)');
            ctx.fillStyle = halo;
            ctx.beginPath();
            ctx.arc(0, symTop + symH * 0.5, symW * 0.78, 0, Math.PI * 2);
            ctx.fill();
          }

          // Exact official standalone A symbol
          ctx.drawImage(symbolImg, -symW * 0.5, symTop, symW, symH);

          // Scene 3: Ribbon energy sweep masked strictly to A-symbol pixels
          if (state.energyIntensity > 0.02) {
            drawMaskedRibbonSweep(
              maskCanvas,
              symbolImg,
              Math.max(128, Math.round(symW * dpr)),
              Math.max(128, Math.round(symH * dpr)),
              state.energySweep,
              state.energyIntensity,
              palette
            );
            ctx.save();
            ctx.globalCompositeOperation = 'lighter';
            ctx.drawImage(maskCanvas, -symW * 0.5, symTop, symW, symH);
            ctx.restore();
          }

          // Exact official AVEYLO AI wordmark (appears ~150ms after A, fades out before zoom)
          if (wordmarkReady && state.wordmarkOpacity > 0.01) {
            ctx.save();
            ctx.globalAlpha = Math.max(0, Math.min(1, state.wordmarkOpacity * state.logoOpacity));
            ctx.drawImage(
              wordmarkImg,
              -wordW * 0.5,
              symTop + symH + gap + state.wordmarkOffsetY,
              wordW,
              wordH
            );
            ctx.restore();
          }

          ctx.restore();
        }

        // 4. Particles (ambient micro-particles -> coalescing into 3D orb -> orbiting neural shell)
        const orbRadiusBase = Math.min(width * 0.24, height * 0.22, 168);
        const orbCenterY = cy - state.homeTransition * (height * 0.02);
        const orbBreath = Math.sin(elapsed * 0.0028) * 0.025;
        const orbReactive = 1 + orbBreath + smoothAmp * 0.14;
        const orbR = orbRadiusBase * state.orbScale * orbReactive;
        const rotAngle = elapsed * 0.00055;

        const orbNodeScreenPts: Array<{ x: number; y: number; z: number; col: [number, number, number] }> = [];

        for (let i = 0; i < particles.length; i++) {
          const p = particles[i];
          const col =
            p.hueMix < 0.36 ? cPrimary : p.hueMix < 0.68 ? cSecondary : cEnergy;

          // Ambient scatter coordinate
          const driftX = p.sx * width * 0.5 + Math.sin(elapsed * 0.0007 + p.angle) * 18;
          const driftY = p.sy * height * 0.5 + Math.cos(elapsed * 0.0006 + p.angle) * 18;

          // 3D spherical target coordinate on orb
          const tTheta = p.theta + rotAngle * p.orbitSpeed + smoothAmp * 0.18 * Math.sin(p.phi * 3);
          const waveR = orbR * (0.94 + 0.08 * Math.sin(p.phi * 4 + elapsed * 0.004) + smoothAmp * 0.16);
          const ox3 = Math.sin(p.phi) * Math.cos(tTheta) * waveR;
          const oy3 = Math.cos(p.phi) * waveR;
          const oz3 = Math.sin(p.phi) * Math.sin(tTheta);

          const persp = 1 / (1 - oz3 * 0.26);
          const targetX = cx + ox3 * persp;
          const targetY = orbCenterY + oy3 * persp;

          const blend = state.orbFormation;
          const px = cx + driftX * (1 - blend) + (targetX - cx) * blend;
          const py = cy + driftY * (1 - blend) + (targetY - cy) * blend;

          const depthAlpha = blend > 0.2 ? 0.45 + 0.55 * ((oz3 + 1) * 0.5) : 0.6;
          const pAlpha =
            p.alpha *
            depthAlpha *
            (state.scene === 1 ? 0.35 : 0.72 + smoothAmp * 0.35) *
            (1 - state.homeTransition * 0.9);

          if (pAlpha > 0.02) {
            ctx.fillStyle = rgbaStr(col, pAlpha);
            ctx.beginPath();
            ctx.arc(px, py, p.size * (0.8 + blend * persp * 0.35 + smoothAmp * 0.45), 0, Math.PI * 2);
            ctx.fill();

            if (blend > 0.55 && i % 4 === 0 && oz3 > -0.15) {
              orbNodeScreenPts.push({ x: px, y: py, z: oz3, col });
            }
          }
        }

        // 5. Scene 5–7: 3D Holographic Glass AI Orb
        if (state.orbOpacity > 0.01) {
          ctx.save();
          ctx.translate(cx, orbCenterY);
          ctx.globalAlpha = Math.max(0, Math.min(1, state.orbOpacity));

          // Outer ambient bloom
          const bloomR = orbR * (1.85 + smoothAmp * 0.35);
          const outerBloom = ctx.createRadialGradient(0, 0, orbR * 0.25, 0, 0, bloomR);
          outerBloom.addColorStop(0, rgbaStr(cPrimary, 0.26 + smoothAmp * 0.28));
          outerBloom.addColorStop(0.5, rgbaStr(cEnergy, 0.14 + smoothAmp * 0.12));
          outerBloom.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = outerBloom;
          ctx.beginPath();
          ctx.arc(0, 0, bloomR, 0, Math.PI * 2);
          ctx.fill();

          // Voice-reactive concentric acoustic ripples (Scene 6)
          if (state.greetingActive && smoothAmp > 0.06) {
            for (let rIdx = 0; rIdx < 2; rIdx++) {
              const phase = ((elapsed * 0.0011 + rIdx * 0.5) % 1);
              const ripR = orbR * (1.02 + phase * (0.48 + smoothAmp * 0.36));
              ctx.strokeStyle = rgbaStr(cPrimary, (1 - phase) * smoothAmp * 0.58);
              ctx.lineWidth = 1.4;
              ctx.beginPath();
              ctx.arc(0, 0, ripR, 0, Math.PI * 2);
              ctx.stroke();
            }
          }

          // Orb formation completion pulse (Scene 5 end)
          if (state.orbPulse > 0.01) {
            const pr = orbR * (1.0 + (1 - state.orbPulse) * 0.65);
            ctx.strokeStyle = rgbaStr(cPrimary, state.orbPulse * 0.72);
            ctx.lineWidth = 2.2;
            ctx.beginPath();
            ctx.arc(0, 0, pr, 0, Math.PI * 2);
            ctx.stroke();
          }

          // Glass-like sphere interior body
          const sphereGrad = ctx.createRadialGradient(
            -orbR * 0.28,
            -orbR * 0.32,
            orbR * 0.08,
            0,
            0,
            orbR
          );
          sphereGrad.addColorStop(0, `rgba(255,255,255,${(0.28 + smoothAmp * 0.24).toFixed(3)})`);
          sphereGrad.addColorStop(0.24, rgbaStr(cPrimary, 0.38 + smoothAmp * 0.28));
          sphereGrad.addColorStop(0.62, rgbaStr(cSecondary, 0.28));
          sphereGrad.addColorStop(0.88, rgbaStr(cEnergy, 0.44));
          sphereGrad.addColorStop(1, rgbaStr(cPrimary, 0.62));
          ctx.fillStyle = sphereGrad;
          ctx.beginPath();
          ctx.arc(0, 0, orbR, 0, Math.PI * 2);
          ctx.fill();

          // Internal flowing plasma ribbons (clipped inside sphere)
          ctx.save();
          ctx.beginPath();
          ctx.arc(0, 0, orbR * 0.96, 0, Math.PI * 2);
          ctx.clip();

          for (let wIdx = 0; wIdx < 4; wIdx++) {
            const wavePhase = elapsed * (0.002 + wIdx * 0.0006) + wIdx * 1.4;
            const waveCol = wIdx % 2 === 0 ? cPrimary : cEnergy;
            const ampPx = orbR * (0.1 + smoothAmp * 0.22) * (0.7 + (wIdx % 2) * 0.4);
            ctx.strokeStyle = rgbaStr(waveCol, 0.42 + smoothAmp * 0.38);
            ctx.lineWidth = 1.6 + smoothAmp * 1.4;
            ctx.beginPath();
            for (let s = 0; s <= 36; s++) {
              const frac = s / 36;
              const x = (frac - 0.5) * orbR * 2.1;
              const env = Math.sin(frac * Math.PI);
              const y =
                Math.sin(frac * Math.PI * (2.6 + wIdx * 0.5) + wavePhase) * ampPx * env +
                (wIdx - 1.5) * orbR * 0.08;
              if (s === 0) ctx.moveTo(x, y);
              else ctx.lineTo(x, y);
            }
            ctx.stroke();
          }

          // Bright core nucleus
          const coreR = orbR * (0.36 + smoothAmp * 0.2);
          const coreGrad = ctx.createRadialGradient(0, 0, 2, 0, 0, coreR);
          coreGrad.addColorStop(0, `rgba(255,255,255,${(0.92 + smoothAmp * 0.08).toFixed(3)})`);
          coreGrad.addColorStop(0.35, rgbaStr(cPrimary, 0.85));
          coreGrad.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = coreGrad;
          ctx.beginPath();
          ctx.arc(0, 0, coreR, 0, Math.PI * 2);
          ctx.fill();

          ctx.restore();

          // Subtle rotating neural constellation lines connecting foreground orb particles
          if (orbNodeScreenPts.length > 2) {
            ctx.save();
            ctx.translate(-cx, -orbCenterY);
            ctx.lineWidth = 0.7;
            const maxDist = orbR * 0.62;
            for (let a = 0; a < orbNodeScreenPts.length; a++) {
              const pa = orbNodeScreenPts[a];
              for (let b = a + 1; b < orbNodeScreenPts.length; b++) {
                const pb = orbNodeScreenPts[b];
                const dx = pa.x - pb.x;
                const dy = pa.y - pb.y;
                const d = Math.hypot(dx, dy);
                if (d < maxDist) {
                  ctx.strokeStyle = rgbaStr(pa.col, (1 - d / maxDist) * (0.28 + smoothAmp * 0.28));
                  ctx.beginPath();
                  ctx.moveTo(pa.x, pa.y);
                  ctx.lineTo(pb.x, pb.y);
                  ctx.stroke();
                }
              }
            }
            ctx.restore();
          }

          // 3 thin tilted orbital rings
          for (let ring = 0; ring < 3; ring++) {
            const tilt = ring === 0 ? 0.35 : ring === 1 ? -0.58 : 1.05;
            const spin = elapsed * (0.0007 + ring * 0.00025) * (ring % 2 === 0 ? 1 : -1);
            const rMajor = orbR * (1.14 + ring * 0.11 + smoothAmp * 0.05);
            const rMinor = rMajor * (0.28 + ring * 0.09);
            ctx.save();
            ctx.rotate(tilt + spin * 0.22);
            ctx.strokeStyle = rgbaStr(
              ring === 1 ? cEnergy : cPrimary,
              0.38 + smoothAmp * 0.32 - ring * 0.06
            );
            ctx.lineWidth = ring === 0 ? 1.4 : 1.0;
            ctx.beginPath();
            ctx.ellipse(0, 0, rMajor, rMinor, 0, 0, Math.PI * 2);
            ctx.stroke();
            ctx.restore();
          }

          // Fresnel specular rim highlight
          ctx.strokeStyle = rgbaStr(cPrimary, 0.72 + smoothAmp * 0.24);
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.arc(0, 0, orbR, 0, Math.PI * 2);
          ctx.stroke();

          ctx.strokeStyle = 'rgba(255,255,255,0.48)';
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.arc(0, 0, orbR * 0.94, Math.PI * 1.12, Math.PI * 1.62);
          ctx.stroke();

          ctx.restore();
        }

        ctx.restore();
      }

      if (state.done) {
        finish();
        return;
      }
      rafRef.current = window.requestAnimationFrame(renderFrame);
    };

    rafRef.current = window.requestAnimationFrame(renderFrame);

    return () => {
      window.clearTimeout(safetyTimer);
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', onVisibility);
      if (rafRef.current) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = 0;
      }
      audio.stopAll();
      audioRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div
      ref={rootRef}
      className="fixed inset-0 z-[130] select-none overflow-hidden"
      style={{
        backgroundColor: 'transparent',
        touchAction: 'manipulation',
      }}
      role="dialog"
      aria-modal="true"
      aria-label="Aveylo AI Cinematic Startup"
      onClick={() => {
        if (settings.tapToSkip) finish();
      }}
    >
      <canvas
        ref={canvasRef}
        className="block w-full h-full pointer-events-none"
        aria-hidden="true"
      />

      {/* Minimal accessible skip pill */}
      {settings.tapToSkip && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            finish();
          }}
          className="absolute right-5 min-h-[34px] px-4 rounded-full border border-white/15 bg-black/35 hover:bg-white/10 text-[10px] tracking-[0.22em] uppercase text-white/65 hover:text-white transition-colors cursor-pointer backdrop-blur-md"
          style={{
            fontFamily: 'var(--font-hud)',
            bottom: 'max(24px, env(safe-area-inset-bottom))',
          }}
        >
          Skip
        </button>
      )}
    </div>
  );
};
