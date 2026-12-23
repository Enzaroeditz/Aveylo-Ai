import React, { useEffect, useRef, useState } from 'react';
import type { StartupSettings } from '../../utils/hologramSettings';

interface AveyloStartupOverlayProps {
  variant: 'brand' | 'beast';
  settings: StartupSettings;
  isOnline: boolean;
  hasApiKey: boolean | null;
  onComplete: () => void;
}

/**
 * Optional Web Audio API synthesizer for subtle sci-fi startup hum & chime.
 * Only plays when settings.soundEnabled === true and browser allows audio.
 */
function playStartupChime(variant: 'brand' | 'beast', volume: number): void {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.01, volume * 0.25), now + 0.25);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 1.85);
    gain.connect(ctx.destination);

    const osc = ctx.createOscillator();
    osc.type = variant === 'beast' ? 'sawtooth' : 'sine';
    osc.frequency.setValueAtTime(variant === 'beast' ? 78 : 220, now);
    osc.frequency.exponentialRampToValueAtTime(variant === 'beast' ? 142 : 440, now + 1.2);
    osc.connect(gain);
    osc.start(now);
    osc.stop(now + 1.9);

    window.setTimeout(() => ctx.close().catch(() => undefined), 2200);
  } catch {
    // autoplay blocked or Web Audio unavailable
  }
}

export const AveyloStartupOverlay: React.FC<AveyloStartupOverlayProps> = ({
  variant,
  settings,
  isOnline,
  hasApiKey,
  onComplete,
}) => {
  const [stage, setStage] = useState(0);
  const doneRef = useRef(false);

  const finish = () => {
    if (doneRef.current) return;
    doneRef.current = true;
    try {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    } catch {
      // ignore
    }
    onComplete();
  };

  useEffect(() => {
    const speed = Math.max(0.75, Math.min(1.5, settings.speed || 1));
    const totalMs = Math.round(3000 / speed);

    if (settings.soundEnabled) {
      playStartupChime(variant, settings.soundVolume);
      try {
        if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
          window.speechSynthesis.cancel();
          const utter = new SpeechSynthesisUtterance(
            variant === 'beast'
              ? 'Hello Surya, Aveylo is ready.'
              : 'Hello Surya, main Aveylo hoon. Bolo, aaj kya karna hai?'
          );
          utter.volume = Math.max(0, Math.min(1, settings.soundVolume));
          utter.rate = 1.02;
          utter.pitch = 1.05;
          utter.lang = variant === 'beast' ? 'en-IN' : 'hi-IN';
          window.speechSynthesis.speak(utter);
        }
      } catch {
        // ignore speech synthesis restrictions
      }
    }

    const t1 = window.setTimeout(() => setStage(1), Math.round(totalMs * 0.16));
    const t2 = window.setTimeout(() => setStage(2), Math.round(totalMs * 0.36));
    const t3 = window.setTimeout(() => setStage(3), Math.round(totalMs * 0.60));
    const t4 = window.setTimeout(() => setStage(4), Math.round(totalMs * 0.80));
    const t5 = window.setTimeout(finish, totalMs);

    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.clearTimeout(t3);
      window.clearTimeout(t4);
      window.clearTimeout(t5);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const accentHex =
    settings.visualStyle === 'cyber_cyan'
      ? '#00E5FF'
      : settings.visualStyle === 'minimal_gold'
        ? '#FFB52E'
        : '#FF2038';

  const statusLine =
    variant === 'beast'
      ? isOnline && hasApiKey === true
        ? 'SYSTEM ONLINE'
        : !isOnline
          ? 'OFFLINE STANDBY'
          : 'VOICE CORE READY · KEY UNSET'
      : 'Customized by Aveylo';

  return (
    <div
      className="fixed inset-0 z-[120] bg-[#020305] flex flex-col items-center justify-center px-6 overflow-hidden select-none"
      role="dialog"
      aria-modal="true"
      aria-label={variant === 'beast' ? 'Ultron Beast Mode Startup' : 'Aveylo Tech Co. Startup'}
      onClick={finish}
    >
      {/* Ambient radial light & scanline */}
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background: `radial-gradient(circle at 50% 48%, ${accentHex}24 0%, #090306 42%, #020305 78%)`,
        }}
      />
      <div
        className="absolute left-0 right-0 h-[1.5px] opacity-60 pointer-events-none"
        style={{
          background: `linear-gradient(90deg, transparent, ${accentHex}, transparent)`,
          transform: stage >= 1 ? 'scaleX(1)' : 'scaleX(0)',
          transition: 'transform 650ms cubic-bezier(0.22, 1, 0.36, 1)',
        }}
      />

      {/* Beast Mode decorative rotating ring */}
      {variant === 'beast' && (
        <svg
          viewBox="0 0 320 320"
          className="absolute w-[min(78vw,340px)] h-[min(78vw,340px)] pointer-events-none opacity-45"
          aria-hidden="true"
        >
          <circle
            cx="160"
            cy="160"
            r="146"
            fill="none"
            stroke={accentHex}
            strokeWidth="1.5"
            strokeDasharray="18 26"
            className="ultron-ring-cw"
            style={{ transformOrigin: '160px 160px' }}
          />
          <circle
            cx="160"
            cy="160"
            r="122"
            fill="none"
            stroke="#00E5FF"
            strokeWidth="1"
            strokeDasharray="90 50"
            className="ultron-ring-ccw"
            style={{ transformOrigin: '160px 160px' }}
          />
        </svg>
      )}

      {/* Center Typography Sequence */}
      <div className="relative z-10 flex flex-col items-center text-center max-w-md space-y-3">
        <p
          className="text-xs sm:text-sm tracking-[0.38em] uppercase transition-all duration-500"
          style={{
            fontFamily: 'var(--font-brand)',
            color: accentHex,
            opacity: stage >= 0 ? 1 : 0,
            transform: stage >= 0 ? 'translateY(0)' : 'translateY(8px)',
          }}
        >
          {variant === 'beast' ? 'AVEYLO TECH CO. · BEAST PROTOCOL' : 'AVEYLO TECH CO.'}
        </p>

        <p
          className="text-[11px] tracking-[0.34em] uppercase text-white/60 transition-all duration-500"
          style={{
            fontFamily: 'var(--font-hud)',
            opacity: stage >= 1 ? 1 : 0,
          }}
        >
          {variant === 'beast' ? 'INITIALIZING SENTINEL CORE' : 'PRESENTS'}
        </p>

        <h1
          className="text-4xl sm:text-5xl tracking-[0.22em] text-white transition-all duration-500"
          style={{
            fontFamily: 'var(--font-brand)',
            textShadow: `0 0 28px ${accentHex}70`,
            opacity: stage >= 2 ? 1 : 0,
            transform: stage >= 2 ? 'scale(1)' : 'scale(0.94)',
          }}
        >
          {variant === 'beast' ? 'AVEYLO · ULTRON BEAST' : 'AVEYLO'}
        </h1>

        <p
          className="text-[11px] sm:text-xs tracking-[0.34em] uppercase text-white/70 transition-all duration-500"
          style={{
            fontFamily: 'var(--font-hud)',
            opacity: stage >= 2 ? 1 : 0,
          }}
        >
          PERSONAL AI ASSISTANT
        </p>

        <p
          className="text-4xl sm:text-5xl leading-none transition-all duration-700 pt-1"
          style={{
            fontFamily: 'var(--font-signature)',
            color: accentHex,
            textShadow: `0 0 18px ${accentHex}66`,
            opacity: stage >= 3 ? 1 : 0,
            transform: stage >= 3 ? 'translateY(0)' : 'translateY(10px)',
          }}
        >
          Aveylo
        </p>

        <p
          className="text-[11px] tracking-[0.26em] uppercase text-white/75 pt-2 transition-opacity duration-500"
          style={{
            fontFamily: 'var(--font-hud)',
            opacity: stage >= 4 ? 1 : 0,
          }}
        >
          {statusLine}
        </p>
      </div>

      {/* Skip Button (always accessible) */}
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          finish();
        }}
        className="absolute bottom-8 right-6 min-h-[36px] px-4 rounded-full border border-white/20 bg-white/5 hover:bg-white/10 text-[11px] uppercase tracking-[0.2em] text-white/80 cursor-pointer"
        style={{
          fontFamily: 'var(--font-hud)',
          bottom: 'max(28px, env(safe-area-inset-bottom))',
        }}
      >
        Skip
      </button>
    </div>
  );
};
