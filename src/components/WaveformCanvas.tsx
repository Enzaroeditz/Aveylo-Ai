import React, { useEffect, useRef } from 'react';

interface WaveformCanvasProps {
  amplitude: number;
  active: boolean;
  width?: number;
  height?: number;
  accentRgb?: string;
}

const BAR_COUNT = 20;

export const WaveformCanvas: React.FC<WaveformCanvasProps> = ({
  amplitude,
  active,
  width = 200,
  height = 40,
  accentRgb = '45, 212, 191',
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const ampRef = useRef<number>(amplitude);
  const activeRef = useRef<boolean>(active);
  const accentRef = useRef<string>(accentRgb);

  useEffect(() => {
    ampRef.current = amplitude;
  }, [amplitude]);

  useEffect(() => {
    activeRef.current = active;
  }, [active]);

  useEffect(() => {
    accentRef.current = accentRgb;
  }, [accentRgb]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    canvas.width = width * dpr;
    canvas.height = height * dpr;

    const barHeights = new Float32Array(BAR_COUNT);
    const targetHeights = new Float32Array(BAR_COUNT);

    let rafId = 0;

    const draw = () => {
      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, width, height);

      const barWidth = width / (BAR_COUNT * 1.5);
      const spacing = barWidth * 0.5;
      const maxHeight = height * 0.9;
      const centerY = height / 2;

      const currentAmp = activeRef.current ? ampRef.current : 0;

      for (let i = 0; i < BAR_COUNT; i++) {
        if (currentAmp > 0.005) {
          const noise = (Math.random() - 0.5) * 0.35;
          const base = currentAmp * maxHeight;
          targetHeights[i] = Math.max(3, Math.min(maxHeight, base + noise * maxHeight));
        } else if (activeRef.current) {
          // Subtle idle breath line when listening silently
          targetHeights[i] = 3 + Math.sin(performance.now() * 0.004 + i * 0.5) * 1.5;
        } else {
          targetHeights[i] = 0;
        }
        barHeights[i] += (targetHeights[i] - barHeights[i]) * 0.3;
      }

      for (let i = 0; i < BAR_COUNT; i++) {
        const h = barHeights[i];
        if (h < 0.5) continue;
        const x = i * (barWidth + spacing) + spacing;
        const y = centerY - h / 2;
        const r = barWidth / 2;
        const alpha = Math.min(1, Math.max(0.58, (150 + (h / maxHeight) * 105) / 255));

        ctx.fillStyle = `rgba(${accentRef.current}, ${alpha.toFixed(2)})`;
        ctx.beginPath();
        ctx.roundRect(x, y, barWidth, h, r);
        ctx.fill();
      }

      ctx.restore();
      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, [width, height]);

  return (
    <canvas
      ref={canvasRef}
      style={{ width, height }}
      className="block"
      aria-hidden="true"
    />
  );
};
