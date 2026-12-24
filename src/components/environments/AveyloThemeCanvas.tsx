import React, { useEffect, useRef } from 'react';
import type { CharacterState, OrbIntensity } from '../../types/moshi';

export type AveyloCanvasTheme = 'crimson' | 'solar' | 'blood' | 'ghost';

interface AveyloThemeCanvasProps {
  theme: AveyloCanvasTheme;
  characterState?: CharacterState;
  amplitude?: number;
  orbIntensity?: OrbIntensity;
  reducedMotion?: boolean;
}

interface EmberParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  life: number;
  maxLife: number;
  seed: number;
  bright: boolean;
}

interface OrbitFragment {
  radius: number;
  angle: number;
  speed: number;
  size: number;
  ecc: number;
  tilt: number;
  alpha: number;
}

interface SmokePuff {
  x: number;
  y: number;
  r: number;
  vx: number;
  vy: number;
  phase: number;
  alpha: number;
  depth: number;
}

interface ShardParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  rot: number;
  vrot: number;
  sides: number;
  alpha: number;
  glintPhase: number;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function stateEnergy(state: CharacterState, amp: number): {
  speedMul: number;
  pulse: number;
  pullDir: number; // -1 inward (LISTENING), +1 outward (SPEAKING), 0 neutral
  glowMul: number;
} {
  const safeAmp = clamp(amp, 0, 1);
  switch (state) {
    case 'LISTENING':
      return { speedMul: 1.25, pulse: 0.35 + safeAmp * 0.65, pullDir: -1, glowMul: 1.25 + safeAmp * 0.45 };
    case 'THINKING':
      return { speedMul: 1.9, pulse: 0.55 + safeAmp * 0.3, pullDir: 0, glowMul: 1.4 };
    case 'SPEAKING':
      return { speedMul: 1.5, pulse: 0.5 + safeAmp * 0.9, pullDir: 1, glowMul: 1.35 + safeAmp * 0.65 };
    case 'SLEEPING':
      return { speedMul: 0.35, pulse: 0.08, pullDir: 0, glowMul: 0.55 };
    case 'OFFLINE':
      return { speedMul: 0.25, pulse: 0.05, pullDir: 0, glowMul: 0.45 };
    default:
      return { speedMul: 1.0, pulse: 0.18, pullDir: 0, glowMul: 1.0 };
  }
}

export const AveyloThemeCanvas: React.FC<AveyloThemeCanvasProps> = ({
  theme,
  characterState = 'IDLE',
  amplitude = 0,
  orbIntensity = 'balanced',
  reducedMotion = false,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef({ characterState, amplitude, orbIntensity, reducedMotion });

  useEffect(() => {
    stateRef.current = { characterState, amplitude, orbIntensity, reducedMotion };
  }, [characterState, amplitude, orbIntensity, reducedMotion]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let width = 0;
    let height = 0;
    let dpr = 1;
    let simTime = 0;
    let lastTs = performance.now();

    const resize = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);

    // Seed unique theme-specific particle populations
    const orbitFrags: OrbitFragment[] = Array.from({ length: 46 }, (_, i) => ({
      radius: 95 + (i % 7) * 58 + Math.random() * 44,
      angle: Math.random() * Math.PI * 2,
      speed: (0.08 + Math.random() * 0.24) * (i % 2 === 0 ? 1 : -1),
      size: 1.2 + Math.random() * 2.6,
      ecc: 0.56 + Math.random() * 0.34,
      tilt: (Math.random() - 0.5) * 0.65,
      alpha: 0.3 + Math.random() * 0.62,
    }));

    const embers: EmberParticle[] = Array.from({ length: 68 }, () => ({
      x: Math.random() * Math.max(360, width),
      y: Math.random() * Math.max(640, height),
      vx: (Math.random() - 0.5) * 18,
      vy: -24 - Math.random() * 64,
      size: 1.2 + Math.random() * 2.8,
      life: Math.random() * 6,
      maxLife: 3.5 + Math.random() * 4.5,
      seed: Math.random() * 100,
      bright: Math.random() > 0.62,
    }));

    const stars = Array.from({ length: 42 }, () => ({
      x: Math.random(),
      y: Math.random() * 0.72,
      r: 0.6 + Math.random() * 1.4,
      phase: Math.random() * Math.PI * 2,
    }));

    const smokePuffs: SmokePuff[] = Array.from({ length: 18 }, (_, i) => ({
      x: Math.random() * Math.max(360, width),
      y: Math.random() * Math.max(640, height),
      r: 140 + (i % 5) * 68 + Math.random() * 70,
      vx: (Math.random() - 0.5) * 18 * (i % 2 === 0 ? 1 : -0.7),
      vy: -4 - Math.random() * 14,
      phase: Math.random() * Math.PI * 2,
      alpha: 0.08 + Math.random() * 0.14,
      depth: 0.4 + (i / 18) * 0.9,
    }));

    const ashParticles = Array.from({ length: 54 }, () => ({
      x: Math.random() * Math.max(360, width),
      y: Math.random() * Math.max(640, height),
      vx: 6 + Math.random() * 20,
      vy: -8 - Math.random() * 18,
      size: 1 + Math.random() * 2.4,
      seed: Math.random() * 50,
      crimson: Math.random() > 0.74,
    }));

    const shards: ShardParticle[] = Array.from({ length: 34 }, () => ({
      x: Math.random() * Math.max(360, width),
      y: Math.random() * Math.max(640, height),
      vx: (Math.random() - 0.5) * 11,
      vy: -5 + Math.random() * 10,
      size: 3 + Math.random() * 9,
      rot: Math.random() * Math.PI * 2,
      vrot: (Math.random() - 0.5) * 0.42,
      sides: Math.random() > 0.45 ? 3 : 4,
      alpha: 0.16 + Math.random() * 0.34,
      glintPhase: Math.random() * Math.PI * 2,
    }));

    const silverDust = Array.from({ length: 58 }, () => ({
      x: Math.random(),
      y: Math.random(),
      r: 0.7 + Math.random() * 1.4,
      speed: 0.008 + Math.random() * 0.022,
      phase: Math.random() * Math.PI * 2,
    }));

    const renderFrame = (dt: number) => {
      const { characterState: st, amplitude: amp, orbIntensity: intens, reducedMotion: rm } = stateRef.current;
      const intensityMul =
        intens === 'calm' ? 0.68 : intens === 'energetic' ? 1.18 : intens === 'overdrive' ? 1.38 : 1.0;
      const energy = stateEnergy(st, amp);
      const effectiveDt = rm ? 0 : dt * energy.speedMul;
      simTime += effectiveDt;

      const cx = width * 0.5;
      const cy = height * 0.44;
      const baseR = Math.min(width, height) * 0.36;

      ctx.clearRect(0, 0, width, height);

      if (theme === 'crimson') {
        // ============================================================
        // PHASE 9: CRIMSON CORE — Electromagnetic Red Energy Field
        // ============================================================
        const coreGrad = ctx.createRadialGradient(cx, cy, baseR * 0.08, cx, cy, Math.max(width, height) * 0.78);
        const breath = 0.24 + Math.sin(simTime * 1.15) * 0.06 + energy.pulse * 0.16;
        coreGrad.addColorStop(0, `rgba(255, 42, 66, ${clamp(breath * energy.glowMul * intensityMul, 0.08, 0.46)})`);
        coreGrad.addColorStop(0.32, `rgba(148, 8, 28, ${0.18 * intensityMul})`);
        coreGrad.addColorStop(0.7, 'rgba(28, 3, 9, 0.16)');
        coreGrad.addColorStop(1, 'rgba(4, 1, 3, 0)');
        ctx.fillStyle = coreGrad;
        ctx.fillRect(0, 0, width, height);

        // Curved electromagnetic field arcs
        ctx.save();
        ctx.translate(cx, cy);
        for (let i = 0; i < 6; i++) {
          const rot = i * (Math.PI / 3) + simTime * (0.08 + (i % 2) * 0.04) * (energy.pullDir === -1 ? -1 : 1);
          const rx = baseR * (0.72 + (i % 3) * 0.34);
          const ry = baseR * (0.28 + (i % 2) * 0.16);
          ctx.save();
          ctx.rotate(rot);
          ctx.beginPath();
          ctx.ellipse(0, 0, rx, ry, 0, 0.2, Math.PI * 1.35);
          ctx.strokeStyle = `rgba(255, ${52 + i * 8}, ${72 + i * 6}, ${(0.18 + energy.pulse * 0.18) * intensityMul})`;
          ctx.lineWidth = i % 2 === 0 ? 1.4 : 0.9;
          ctx.stroke();
          ctx.restore();
        }
        ctx.restore();

        // Outward speaking ripple waves / inward listening pull rings
        if (energy.pullDir !== 0 || st === 'THINKING') {
          for (let r = 0; r < 3; r++) {
            const p = (simTime * (st === 'SPEAKING' ? 0.9 : 0.55) + r / 3) % 1;
            const radius = energy.pullDir === -1 ? baseR * (1.7 - p * 1.3) : baseR * (0.35 + p * 1.45);
            ctx.beginPath();
            ctx.arc(cx, cy, Math.max(12, radius), 0, Math.PI * 2);
            ctx.strokeStyle = `rgba(255, 68, 86, ${(1 - p) * 0.28 * energy.glowMul * intensityMul})`;
            ctx.lineWidth = 1.25;
            ctx.stroke();
          }
        }

        // Orbiting micro-energy fragments & plasma dust
        for (const f of orbitFrags) {
          f.angle += effectiveDt * f.speed * (1 + energy.pulse * 0.8);
          const pull = energy.pullDir === -1 ? 0.82 : energy.pullDir === 1 ? 1.14 : 1.0;
          const x = cx + Math.cos(f.angle) * f.radius * pull;
          const y = cy + Math.sin(f.angle) * f.radius * f.ecc * pull;
          ctx.beginPath();
          ctx.arc(x, y, f.size, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(255, 118, 128, ${f.alpha * intensityMul})`;
          ctx.shadowColor = '#FF1F3D';
          ctx.shadowBlur = 8;
          ctx.fill();
        }
        ctx.shadowBlur = 0;

        // Occasional subtle electromagnetic discharge arc
        if (!rm && Math.sin(simTime * 3.1) > 0.94) {
          ctx.beginPath();
          const a = (simTime * 1.7) % (Math.PI * 2);
          ctx.moveTo(cx + Math.cos(a) * baseR * 0.4, cy + Math.sin(a) * baseR * 0.4);
          for (let seg = 1; seg <= 4; seg++) {
            const dist = baseR * (0.4 + seg * 0.19);
            const jitter = Math.sin(simTime * 40 + seg * 5) * 14;
            ctx.lineTo(
              cx + Math.cos(a) * dist + Math.cos(a + 1.57) * jitter,
              cy + Math.sin(a) * dist + Math.sin(a + 1.57) * jitter
            );
          }
          ctx.strokeStyle = 'rgba(255, 195, 200, 0.52)';
          ctx.lineWidth = 1.2;
          ctx.stroke();
        }

        // Precision technical edge markings
        ctx.strokeStyle = `rgba(255, 58, 78, ${0.24 * intensityMul})`;
        ctx.lineWidth = 1;
        const m = 22;
        const len = 26;
        // Top-left & top-right & bottom brackets
        ctx.beginPath();
        ctx.moveTo(m, m + len); ctx.lineTo(m, m); ctx.lineTo(m + len, m);
        ctx.moveTo(width - m - len, m); ctx.lineTo(width - m, m); ctx.lineTo(width - m, m + len);
        ctx.moveTo(m, height - m - len); ctx.lineTo(m, height - m); ctx.lineTo(m + len, height - m);
        ctx.moveTo(width - m - len, height - m); ctx.lineTo(width - m, height - m); ctx.lineTo(width - m, height - m - len);
        ctx.stroke();
      } else if (theme === 'solar') {
        // ============================================================
        // PHASE 10: SOLAR EMBER — Miniature Stellar Molten Horizon
        // ============================================================
        // Distant stars in upper sky
        for (const s of stars) {
          const twinkle = 0.25 + 0.55 * (0.5 + 0.5 * Math.sin(simTime * 1.4 + s.phase));
          ctx.beginPath();
          ctx.arc(s.x * width, s.y * height, s.r, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(255, 232, 186, ${twinkle * intensityMul})`;
          ctx.fill();
        }

        // Molten horizon corona below center
        const horizonY = height * 0.94;
        const corona = ctx.createRadialGradient(cx, horizonY, 20, cx, horizonY, Math.max(width, height) * 0.85);
        const swell = 0.34 + Math.sin(simTime * 0.95) * 0.06 + energy.pulse * 0.16;
        corona.addColorStop(0, `rgba(255, 198, 72, ${clamp(swell * energy.glowMul * intensityMul, 0.15, 0.58)})`);
        corona.addColorStop(0.24, `rgba(255, 108, 22, ${0.26 * intensityMul})`);
        corona.addColorStop(0.55, `rgba(128, 32, 4, ${0.14 * intensityMul})`);
        corona.addColorStop(1, 'rgba(10, 4, 2, 0)');
        ctx.fillStyle = corona;
        ctx.fillRect(0, 0, width, height);

        // Gentle rotating solar light rays
        ctx.save();
        ctx.translate(cx, horizonY);
        for (let i = 0; i < 7; i++) {
          const ang = -Math.PI * 0.92 + i * 0.27 + Math.sin(simTime * 0.28 + i) * 0.07;
          ctx.save();
          ctx.rotate(ang);
          const rayGrad = ctx.createLinearGradient(0, 0, Math.max(width, height) * 0.72, 0);
          rayGrad.addColorStop(0, `rgba(255, 190, 90, ${(0.1 + energy.pulse * 0.08) * intensityMul})`);
          rayGrad.addColorStop(1, 'rgba(255, 120, 30, 0)');
          ctx.fillStyle = rayGrad;
          ctx.beginPath();
          ctx.moveTo(0, -10);
          ctx.lineTo(Math.max(width, height) * 0.72, -52);
          ctx.lineTo(Math.max(width, height) * 0.72, 52);
          ctx.lineTo(0, 10);
          ctx.closePath();
          ctx.fill();
          ctx.restore();
        }
        ctx.restore();

        // Warm outward pulse on SPEAKING
        if (st === 'SPEAKING' || st === 'THINKING') {
          const p = (simTime * 0.65) % 1;
          ctx.beginPath();
          ctx.arc(cx, cy, baseR * (0.4 + p * 1.45), 0, Math.PI * 2);
          ctx.strokeStyle = `rgba(255, 178, 66, ${(1 - p) * 0.28 * intensityMul})`;
          ctx.lineWidth = 1.6;
          ctx.stroke();
        }

        // Rising buoyant fire embers with turbulence & spark trails
        for (const e of embers) {
          if (!rm) {
            e.life += effectiveDt;
            const swirl = st === 'THINKING' ? 42 : 18;
            e.x += (e.vx + Math.sin(simTime * 1.6 + e.seed) * swirl) * effectiveDt;
            e.y += e.vy * effectiveDt * (energy.pullDir === 1 ? 1.35 : 1);
            if (e.y < -20 || e.life > e.maxLife || e.x < -20 || e.x > width + 20) {
              e.x = Math.random() * width;
              e.y = height + 10 + Math.random() * 40;
              e.life = 0;
              e.vy = -28 - Math.random() * 68;
            }
          }
          const alpha = Math.sin(clamp(e.life / e.maxLife, 0, 1) * Math.PI) * (e.bright ? 0.85 : 0.55) * intensityMul;
          // Spark trail
          ctx.beginPath();
          ctx.moveTo(e.x, e.y);
          ctx.lineTo(e.x - e.vx * 0.08, e.y - e.vy * 0.14);
          ctx.strokeStyle = e.bright
            ? `rgba(255, 224, 130, ${alpha})`
            : `rgba(255, 118, 28, ${alpha})`;
          ctx.lineWidth = e.size * 0.9;
          ctx.lineCap = 'round';
          ctx.stroke();
          // Hot head
          ctx.beginPath();
          ctx.arc(e.x, e.y, e.size * 0.72, 0, Math.PI * 2);
          ctx.fillStyle = e.bright
            ? `rgba(255, 245, 200, ${alpha})`
            : `rgba(255, 152, 48, ${alpha})`;
          ctx.fill();
        }
      } else if (theme === 'blood') {
        // ============================================================
        // PHASE 11: DARK SCARLET — Shadow & Volumetric Crimson Mist
        // ============================================================
        // Multi-layer independently drifting burgundy smoke plumes
        for (const p of smokePuffs) {
          if (!rm) {
            const pullX = energy.pullDir === -1 ? (cx - p.x) * 0.08 : 0;
            const pullY = energy.pullDir === -1 ? (cy - p.y) * 0.08 : 0;
            p.x += (p.vx + pullX + Math.sin(simTime * 0.35 + p.phase) * 14) * effectiveDt;
            p.y += (p.vy + pullY) * effectiveDt;
            if (p.y < -p.r) p.y = height + p.r * 0.6;
            if (p.x < -p.r) p.x = width + p.r * 0.5;
            if (p.x > width + p.r) p.x = -p.r * 0.5;
          }
          const g = ctx.createRadialGradient(p.x, p.y, 12, p.x, p.y, p.r);
          const a = clamp(p.alpha * energy.glowMul * intensityMul, 0.04, 0.24);
          g.addColorStop(0, `rgba(128, 8, 24, ${a})`);
          g.addColorStop(0.55, `rgba(54, 4, 14, ${a * 0.55})`);
          g.addColorStop(1, 'rgba(6, 1, 3, 0)');
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
          ctx.fill();
        }

        // Curling silk-like burgundy wisps
        ctx.save();
        for (let w = 0; w < 4; w++) {
          ctx.beginPath();
          const yBase = height * (0.24 + w * 0.19);
          for (let x = -20; x <= width + 20; x += 28) {
            const wave =
              Math.sin(x * 0.006 + simTime * (0.35 + w * 0.07) + w * 2.1) * 38 +
              Math.cos(x * 0.011 - simTime * 0.22) * 18;
            if (x === -20) ctx.moveTo(x, yBase + wave);
            else ctx.lineTo(x, yBase + wave);
          }
          ctx.strokeStyle = `rgba(165, 16, 38, ${(0.09 + energy.pulse * 0.08) * intensityMul})`;
          ctx.lineWidth = 12 - w * 1.5;
          ctx.stroke();
        }
        ctx.restore();

        // Scarlet pressure waves on SPEAKING
        if (st === 'SPEAKING') {
          for (let k = 0; k < 2; k++) {
            const prog = (simTime * 0.55 + k * 0.5) % 1;
            ctx.beginPath();
            ctx.arc(cx, cy, baseR * (0.3 + prog * 1.6), 0, Math.PI * 2);
            ctx.strokeStyle = `rgba(190, 20, 44, ${(1 - prog) * 0.24 * intensityMul})`;
            ctx.lineWidth = 3.5;
            ctx.stroke();
          }
        }

        // Wind-driven ash & dim scarlet sparks
        for (const a of ashParticles) {
          if (!rm) {
            a.x += (a.vx + Math.sin(simTime * 1.2 + a.seed) * 18) * effectiveDt;
            a.y += (a.vy + Math.cos(simTime * 0.8 + a.seed) * 10) * effectiveDt;
            if (a.x > width + 16) a.x = -12;
            if (a.y < -16) a.y = height + 12;
            if (a.y > height + 16) a.y = -12;
          }
          ctx.beginPath();
          ctx.arc(a.x, a.y, a.size, 0, Math.PI * 2);
          ctx.fillStyle = a.crimson
            ? `rgba(215, 38, 62, ${0.46 * intensityMul})`
            : `rgba(120, 96, 102, ${0.28 * intensityMul})`;
          ctx.fill();
        }
      } else {
        // ============================================================
        // PHASE 12: TITANIUM MONO — Liquid-Metal & Precision Engineering
        // ============================================================
        // Soft pearl-white diagonal specular light sweep
        const sweepPos = ((simTime * 0.09) % 1.6) - 0.3;
        const sx = sweepPos * width;
        const sweepGrad = ctx.createLinearGradient(sx - 220, 0, sx + 220, height);
        sweepGrad.addColorStop(0, 'rgba(255,255,255,0)');
        sweepGrad.addColorStop(0.5, `rgba(240, 245, 255, ${0.065 * energy.glowMul * intensityMul})`);
        sweepGrad.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = sweepGrad;
        ctx.fillRect(0, 0, width, height);

        // Precision rotating hairline geometric rings & wireframes
        ctx.save();
        ctx.translate(cx, cy);
        for (let r = 0; r < 3; r++) {
          const rad = baseR * (0.78 + r * 0.34);
          ctx.save();
          ctx.rotate(simTime * (0.04 + r * 0.025) * (r % 2 === 0 ? 1 : -1));
          ctx.beginPath();
          ctx.arc(0, 0, rad, 0.15, Math.PI * 1.85);
          ctx.strokeStyle = `rgba(226, 232, 240, ${(0.12 + energy.pulse * 0.08 - r * 0.02) * intensityMul})`;
          ctx.lineWidth = r === 0 ? 1.1 : 0.7;
          ctx.stroke();

          // Subtle degree ticks on outer precision ring
          if (r === 1) {
            for (let t = 0; t < 24; t++) {
              const ang = (t / 24) * Math.PI * 2;
              const inner = rad - (t % 3 === 0 ? 8 : 4);
              ctx.beginPath();
              ctx.moveTo(Math.cos(ang) * inner, Math.sin(ang) * inner);
              ctx.lineTo(Math.cos(ang) * rad, Math.sin(ang) * rad);
              ctx.strokeStyle = 'rgba(241, 245, 249, 0.18)';
              ctx.stroke();
            }
          }
          ctx.restore();
        }
        ctx.restore();

        // Floating faceted titanium / crystalline microfragments
        for (const s of shards) {
          if (!rm) {
            s.x += s.vx * effectiveDt;
            s.y += s.vy * effectiveDt;
            s.rot += s.vrot * effectiveDt;
            if (s.x < -20) s.x = width + 20;
            if (s.x > width + 20) s.x = -20;
            if (s.y < -20) s.y = height + 20;
            if (s.y > height + 20) s.y = -20;
          }
          const glint = 0.65 + 0.35 * Math.sin(simTime * 1.8 + s.glintPhase);
          ctx.save();
          ctx.translate(s.x, s.y);
          ctx.rotate(s.rot);
          ctx.beginPath();
          for (let i = 0; i < s.sides; i++) {
            const ang = (i / s.sides) * Math.PI * 2;
            const px = Math.cos(ang) * s.size;
            const py = Math.sin(ang) * s.size * 0.72;
            if (i === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.closePath();
          ctx.fillStyle = `rgba(220, 226, 236, ${s.alpha * glint * 0.55 * intensityMul})`;
          ctx.strokeStyle = `rgba(255, 255, 255, ${s.alpha * glint * intensityMul})`;
          ctx.lineWidth = 0.8;
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        }

        // Reflective silver dust
        for (const d of silverDust) {
          const py = ((d.y - simTime * d.speed) % 1 + 1) % 1;
          const glint = 0.3 + 0.7 * Math.abs(Math.sin(simTime * 1.4 + d.phase));
          ctx.beginPath();
          ctx.arc(d.x * width, py * height, d.r, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(248, 250, 252, ${0.42 * glint * intensityMul})`;
          ctx.fill();
        }
      }
    };

    const tick = (ts: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (ts - lastTs) / 1000));
      lastTs = ts;
      if (!document.hidden) {
        renderFrame(dt);
      }
      if (!stateRef.current.reducedMotion) {
        rafId = window.requestAnimationFrame(tick);
      }
    };

    renderFrame(0.016);
    if (!stateRef.current.reducedMotion) {
      rafId = window.requestAnimationFrame(tick);
    }

    return () => {
      window.removeEventListener('resize', resize);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [theme]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="fixed inset-0 w-full h-full pointer-events-none"
    />
  );
};
