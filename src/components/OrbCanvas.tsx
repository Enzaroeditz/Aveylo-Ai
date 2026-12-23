import React, { useEffect, useRef } from 'react';
import type { OrbState } from '../types/myra';

interface OrbCanvasProps {
  state: OrbState;
  size?: number;
  amplitude?: number;
  onClick?: () => void;
  className?: string;
}

interface Particle {
  angle: number;
  radius: number;
  speed: number;
  size: number;
}

function getColorsForState(state: OrbState): [string, string, string, string] {
  // Returns [startHex, endHex, startRgb, endRgb]
  switch (state) {
    case 'IDLE':
      return ['#B71C1C', '#880E4F', '183, 28, 28', '136, 14, 79'];
    case 'LISTENING':
    case 'ACTIVE':
      return ['#FF1744', '#D500F9', '255, 23, 68', '213, 0, 249'];
    case 'SPEAKING':
      return ['#E040FB', '#FF1744', '224, 64, 251', '255, 23, 68'];
    case 'THINKING':
      return ['#40C4FF', '#00B0FF', '64, 196, 255', '0, 176, 255'];
  }
}

export const OrbCanvas: React.FC<OrbCanvasProps> = ({
  state,
  size = 260,
  amplitude = 0,
  onClick,
  className = '',
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef<OrbState>(state);
  const ampRef = useRef<number>(amplitude);

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  useEffect(() => {
    ampRef.current = amplitude;
  }, [amplitude]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    canvas.width = size * dpr;
    canvas.height = size * dpr;

    const particles: Particle[] = Array.from({ length: 12 }, (_, index) => ({
      angle: (index * 30 * Math.PI) / 180,
      radius: 0.6 + (index % 3) * 0.15,
      speed: 0.5 + (index % 4) * 0.2,
      size: (3 + (index % 3) * 1.5) * (size / 260),
    }));

    const startTime = performance.now();
    let rafId = 0;

    const render = (now: number) => {
      const elapsed = now - startTime;
      const currentState = stateRef.current;
      const ampBoost = Math.min(0.18, ampRef.current * 0.18);

      // Pulse (1500ms reverse cycle)
      const pulsePhase = (elapsed % 3000) / 1500;
      const rawT = pulsePhase <= 1 ? pulsePhase : 2 - pulsePhase;
      const smoothT = 0.5 - 0.5 * Math.cos(rawT * Math.PI);
      const pulseScale = 1 + smoothT * 0.15 + ampBoost;
      const glowAlpha = (120 + smoothT * 100) / 255;

      const rotationAngle = ((elapsed % 8000) / 8000) * Math.PI * 2;
      const waveOffset = ((elapsed % 3000) / 3000) * Math.PI * 2;
      const thinkingAngle = ((elapsed % 1500) / 1500) * Math.PI * 2;

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, size, size);

      const cx = size / 2;
      const cy = size / 2;
      const radius = (size / 2) * 0.58 * pulseScale;

      const [startHex, endHex, startRgb, endRgb] = getColorsForState(currentState);

      // 1. Radial glow
      const glowRadius = radius * 1.6;
      const glowGrad = ctx.createRadialGradient(cx, cy, 0, cx, cy, glowRadius);
      glowGrad.addColorStop(0, `rgba(${startRgb}, ${glowAlpha.toFixed(3)})`);
      glowGrad.addColorStop(0.5, `rgba(${endRgb}, ${(glowAlpha * 0.5).toFixed(3)})`);
      glowGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = glowGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, glowRadius, 0, Math.PI * 2);
      ctx.fill();

      // 2. Core orb
      const coreGrad = ctx.createRadialGradient(cx, cy, radius * 0.25, cx, cy, radius);
      coreGrad.addColorStop(0, startHex);
      coreGrad.addColorStop(1, endHex);
      ctx.fillStyle = coreGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.fill();

      // 3. Rotating dashed rings (when active/listening/speaking/thinking)
      if (currentState !== 'IDLE') {
        ctx.save();
        ctx.lineWidth = Math.max(1.25, 2 * (size / 260));
        for (let i = 0; i < 3; i++) {
          const ringRadius = radius * (0.6 + i * 0.2);
          const dashLen = (2 * Math.PI * ringRadius) / 8;
          ctx.strokeStyle = `rgba(${startRgb}, ${((80 + i * 40) / 255).toFixed(2)})`;
          ctx.setLineDash([dashLen, dashLen]);
          ctx.lineDashOffset = -rotationAngle * ringRadius * (i + 1) * 0.25;
          ctx.beginPath();
          ctx.arc(cx, cy, ringRadius, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.restore();
      }

      // 4. Sine-wave ring
      if (currentState !== 'IDLE') {
        ctx.save();
        ctx.strokeStyle = `rgba(${endRgb}, 0.42)`;
        ctx.lineWidth = Math.max(1.5, 2 * (size / 260));
        const waveRadius = radius * 0.5;
        const waveAmp = (6 + ampRef.current * 8) * (size / 260);
        ctx.beginPath();
        for (let a = 0; a <= 360; a += 5) {
          const rad = (a * Math.PI) / 180;
          const wave = Math.sin(rad * 3 + waveOffset) * waveAmp;
          const x = cx + Math.cos(rad) * (waveRadius + wave);
          const y = cy + Math.sin(rad) * (waveRadius + wave);
          if (a === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.closePath();
        ctx.stroke();
        ctx.restore();
      }

      // 5. Thinking arcs
      if (currentState === 'THINKING') {
        ctx.save();
        ctx.strokeStyle = '#00B0FF';
        ctx.lineWidth = Math.max(2.5, 4 * (size / 260));
        ctx.lineCap = 'round';
        const thinkRadius = radius * 0.72;
        const sweep = (120 * Math.PI) / 180;
        ctx.beginPath();
        ctx.arc(cx, cy, thinkRadius, thinkingAngle, thinkingAngle + sweep);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(
          cx,
          cy,
          thinkRadius,
          thinkingAngle + Math.PI,
          thinkingAngle + Math.PI + sweep
        );
        ctx.stroke();
        ctx.restore();
      }

      // 6. Orbiting particles
      if (currentState === 'ACTIVE' || currentState === 'SPEAKING') {
        ctx.fillStyle = `rgba(${startRgb}, 0.72)`;
        for (const p of particles) {
          p.angle += p.speed * 0.02;
          const px = cx + Math.cos(p.angle) * radius * p.radius;
          const py = cy + Math.sin(p.angle) * radius * p.radius;
          ctx.beginPath();
          ctx.arc(px, py, p.size, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // 7. Inner specular highlight
      const hlGrad = ctx.createRadialGradient(
        cx - radius * 0.2,
        cy - radius * 0.2,
        0,
        cx - radius * 0.2,
        cy - radius * 0.2,
        radius * 0.5
      );
      hlGrad.addColorStop(0, 'rgba(255, 255, 255, 0.24)');
      hlGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = hlGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
  }, [size]);

  return (
    <button
      type="button"
      onClick={onClick}
      aria-label="MOSHI voice orb"
      className={`relative flex items-center justify-center rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-[#FF1744] ${onClick ? 'cursor-pointer' : 'cursor-default'} ${className}`}
      style={{ width: size, height: size }}
    >
      <canvas
        ref={canvasRef}
        style={{ width: size, height: size }}
        className="block"
      />
    </button>
  );
};
