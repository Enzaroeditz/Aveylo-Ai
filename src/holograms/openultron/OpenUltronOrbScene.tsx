import React, { useEffect, useRef } from 'react';
import type { HologramProfile } from '../../utils/hologramSettings';
import type { IshaOrbState } from '../../types/isha';
import { NeuralOrb } from './neuralOrb';
import { drawSphere, fire, makeMesh, type Mesh } from './neuralSphere';
import { OrbParams, type HudPhase, type OrbState } from './orbStates';

interface OpenUltronOrbSceneProps {
  orbState: IshaOrbState;
  profile: HologramProfile;
  micRmsRef: React.MutableRefObject<number>;
  outputRmsRef: React.MutableRefObject<number>;
  className?: string;
}

function mapToHudPhase(s: IshaOrbState): HudPhase {
  if (s === 'LISTENING' || s === 'INTERRUPTED') return 'listening';
  if (s === 'THINKING') return 'thinking';
  if (s === 'SPEAKING') return 'speaking';
  return 'idle';
}

function mapToOrbState(s: IshaOrbState): OrbState {
  switch (s) {
    case 'LISTENING':
      return 'listen';
    case 'INTERRUPTED':
      return 'wake';
    case 'THINKING':
      return 'normal';
    case 'SPEAKING':
      return 'speak';
    case 'OFFLINE':
      return 'error';
    default:
      return 'idle';
  }
}

/**
 * React host for the authentic OpenUltron 96k-grain WebGL2 NeuralOrb.
 * Automatically falls back to the 2D neuralSphere filament web when WebGL2
 * float render targets are unavailable.
 */
export const OpenUltronOrbScene: React.FC<OpenUltronOrbSceneProps> = ({
  orbState,
  profile,
  micRmsRef,
  outputRmsRef,
  className = '',
}) => {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef(orbState);
  const profileRef = useRef(profile);
  stateRef.current = orbState;
  profileRef.current = profile;

  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return;

    let orb: NeuralOrb | null = null;
    let mesh: Mesh | null = null;
    let ctx2d: CanvasRenderingContext2D | null = null;

    // Attempt WebGL2 96k-grain neural orb first (gracefully falls back to 2D neuralSphere)
    try {
      const grains = Math.round(72000 * Math.max(0.35, Math.min(1.2, profileRef.current.particleDensity)));
      orb = NeuralOrb.create(canvas, grains);
    } catch {
      orb = null;
    }

    if (!orb) {
      mesh = makeMesh(520, 160, 3, 72);
      ctx2d = canvas.getContext('2d');
    }

    const params = new OrbParams(0.32);
    let rafId = 0;
    let last = performance.now();
    let t = 0;
    let lastState: OrbState = mapToOrbState(stateRef.current);
    let stateSince = 0;
    let lastPulseFire = 0;

    const resize = () => {
      const w = Math.max(wrap.clientWidth, 120);
      const h = Math.max(wrap.clientHeight, 120);
      // neuralOrb.ts renders gl.viewport(0, 0, S, S) using drawingBufferWidth,
      // so a square canvas keeps the orb centered inside the tactical rings on portrait mobile.
      const side = Math.min(w, h);
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      canvas.width = Math.floor(side * dpr);
      canvas.height = Math.floor(side * dpr);
      canvas.style.width = `${side}px`;
      canvas.style.height = `${side}px`;
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(wrap);

    const draw = (now: number) => {
      rafId = requestAnimationFrame(draw);
      if (document.hidden) {
        last = now;
        return;
      }
      const p = profileRef.current;
      const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000)) * p.animationSpeed;
      last = now;
      t += dt;

      const cur = mapToOrbState(stateRef.current);
      if (cur !== lastState) {
        lastState = cur;
        stateSince = t;
        if (mesh) fire(mesh, cur === 'speak' ? 10 : 6, 5);
      }

      const sens = p.audioSensitivity;
      const amp = Math.min(1, outputRmsRef.current * sens * 2.1);
      const listen = Math.min(1, micRmsRef.current * sens * 2.2);
      const accent = p.colorMode === 'cyan' ? '#00E5FF' : '#FF2038';
      const row = params.step(cur, dt);

      if (orb) {
        orb.render({
          t,
          dt,
          params: row,
          stateAge: t - stateSince,
          amp: stateRef.current === 'SPEAKING' ? amp : 0,
          listen: stateRef.current === 'LISTENING' ? listen : 0,
          sinceWake: cur === 'wake' ? t - stateSince : Infinity,
          sinceDone: Infinity,
          accent,
        });
      } else if (ctx2d && mesh) {
        if ((cur === 'speak' || cur === 'normal') && t - lastPulseFire > 0.65) {
          lastPulseFire = t;
          fire(mesh, 4, 4);
        }
        const phase = mapToHudPhase(stateRef.current);
        const level = phase === 'speaking' ? amp : phase === 'listening' ? listen : 0.1;
        const size = Math.min(canvas.width, canvas.height);
        ctx2d.clearRect(0, 0, canvas.width, canvas.height);
        ctx2d.save();
        ctx2d.translate((canvas.width - size) * 0.5, (canvas.height - size) * 0.5);
        drawSphere(ctx2d, mesh, size * 0.5, size * 0.36, t * 1000, level, accent);
        ctx2d.restore();
      }
    };
    rafId = requestAnimationFrame(draw);

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
      orb?.dispose();
    };
  }, [micRmsRef, outputRmsRef]);

  return (
    <div ref={wrapRef} className={`relative w-full h-full flex items-center justify-center overflow-hidden ${className}`}>
      <canvas
        ref={canvasRef}
        className="block shrink-0"
        style={{
          transform: `scale(${profile.scale}) translate(${profile.offsetX}%, ${profile.offsetY}%)`,
          filter: `brightness(${profile.brightness}) contrast(${profile.contrast})`,
        }}
        aria-label="OpenUltron Neural Orb"
      />
    </div>
  );
};
