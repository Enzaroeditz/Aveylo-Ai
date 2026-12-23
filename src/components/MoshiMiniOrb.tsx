import React from 'react';
import { ACCENT_TONE_STYLES } from '../theme/moshiTheme';
import type { AccentTone, CharacterState } from '../types/moshi';

interface MoshiMiniOrbProps {
  state: CharacterState;
  amplitude?: number;
  accentTone?: AccentTone;
  size?: number;
  reducedMotion?: boolean;
}

/**
 * Miniature liquid-glass crimson reactor indicator matching the 3D MoshiOrbCore.
 */
export const MoshiMiniOrb: React.FC<MoshiMiniOrbProps> = ({
  state,
  amplitude = 0,
  accentTone = 'crimson',
  size = 24,
  reducedMotion = false,
}) => {
  const isBusy =
    state === 'LISTENING' || state === 'THINKING' || state === 'SPEAKING';
  const style = ACCENT_TONE_STYLES[accentTone] ?? ACCENT_TONE_STYLES.crimson;
  const primary =
    state === 'SLEEPING'
      ? '#5C1116'
      : state === 'OFFLINE'
        ? '#7A1C1C'
        : style.primaryHex;
  const energy =
    state === 'SLEEPING'
      ? '#7A2A20'
      : state === 'OFFLINE'
        ? '#D96A3A'
        : style.energyHex;

  const scale = isBusy ? 1 + Math.min(0.16, amplitude * 0.2) : 1;

  return (
    <span
      aria-hidden="true"
      className="relative inline-flex items-center justify-center rounded-full shrink-0"
      style={{
        width: size,
        height: size,
        transform: `scale(${scale.toFixed(3)})`,
        transition: 'transform 100ms ease-out',
      }}
    >
      {/* Revolving crimson containment ring */}
      <span
        className={`absolute inset-0 rounded-full ${!reducedMotion ? 'moshi-spin-slow' : ''}`}
        style={{
          background: `conic-gradient(from 0deg, transparent 0deg, ${primary} 80deg, ${energy} 135deg, transparent 210deg, ${primary}66 300deg, transparent 360deg)`,
          opacity: state === 'SLEEPING' ? 0.35 : 0.9,
        }}
      />
      {/* Smoked liquid-glass core sphere */}
      <span
        className="absolute rounded-full overflow-hidden"
        style={{
          inset: Math.max(1.5, Math.round(size * 0.1)),
          background: `radial-gradient(circle at 42% 40%, #FFEFE6 0%, ${energy} 24%, ${primary} 56%, #160204 92%)`,
          boxShadow: `0 0 ${Math.round(size * 0.5)}px ${primary}88, inset 0 1px 2px rgba(255,255,255,0.45)`,
        }}
      >
        {/* Curved top specular glass highlight */}
        <span
          className="absolute rounded-full"
          style={{
            top: '12%',
            left: '18%',
            width: '44%',
            height: '28%',
            background:
              'linear-gradient(180deg, rgba(255,255,255,0.68) 0%, rgba(255,255,255,0) 100%)',
            transform: 'rotate(-20deg)',
          }}
        />
      </span>
    </span>
  );
};
