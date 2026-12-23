import React, { useId } from 'react';
import { ACCENT_TONE_STYLES } from '../theme/moshiTheme';
import type { AccentTone, CharacterState } from '../types/moshi';

interface YinYangCatReactorProps {
  state: CharacterState;
  amplitude?: number;
  accentTone?: AccentTone;
  size?: number;
  reducedMotion?: boolean;
}

const SPIN_DURATION_S: Record<CharacterState, number> = {
  IDLE: 11,
  LISTENING: 6.2,
  THINKING: 3.1,
  SPEAKING: 5.0,
  SLEEPING: 22,
  OFFLINE: 0,
};

/**
 * Holographic Yin-Yang twin spirit cats floating reactor.
 * Features curled obsidian (Yin) and pearlescent ivory (Yang) spirit cats with
 * wispy ink-flame tails rotating in classic yin-yang balance inside a 3D
 * prismatic holographic containment field.
 */
export const YinYangCatReactor: React.FC<YinYangCatReactorProps> = ({
  state,
  amplitude = 0,
  accentTone = 'crimson',
  size = 96,
  reducedMotion = false,
}) => {
  const uid = useId().replace(/:/g, '');
  const style = ACCENT_TONE_STYLES[accentTone] ?? ACCENT_TONE_STYLES.crimson;
  const accent = style.primaryHex;
  const energy = style.energyHex;

  const isBusy =
    state === 'LISTENING' || state === 'THINKING' || state === 'SPEAKING';
  const isSleeping = state === 'SLEEPING';
  const isOffline = state === 'OFFLINE';

  const clampedAmp = Math.max(0, Math.min(1, amplitude));
  const scale = isBusy ? 1 + clampedAmp * 0.14 : isSleeping ? 0.94 : 1;
  const spinDuration = SPIN_DURATION_S[state];
  const canAnimate = !reducedMotion && spinDuration > 0;
  const glowStrength = isBusy ? 0.9 : isSleeping ? 0.35 : isOffline ? 0.2 : 0.65;

  const idYinGrad = `yy-yin-${uid}`;
  const idYangGrad = `yy-yang-${uid}`;
  const idFlameDark = `yy-flm-d-${uid}`;
  const idFlameLight = `yy-flm-l-${uid}`;
  const idHoloRim = `yy-rim-${uid}`;
  const idHoloAura = `yy-aura-${uid}`;
  const idGlow = `yy-glow-${uid}`;
  const idEyeGlow = `yy-eye-${uid}`;

  return (
    <div
      aria-hidden="true"
      className="relative inline-flex items-center justify-center select-none pointer-events-none"
      style={{
        width: size,
        height: size,
        transform: `scale(${scale.toFixed(3)})`,
        transition: 'transform 140ms ease-out',
      }}
    >
      <div
        className={`relative w-full h-full inline-flex items-center justify-center ${
          !reducedMotion && !isOffline ? 'moshi-holo-tilt' : ''
        }`}
      >
        {/* Ambient prismatic holographic halo */}
        <span
          className={`absolute inset-[-4%] rounded-full ${
            canAnimate ? 'moshi-holo-prism' : ''
          }`}
          style={{
            background: `radial-gradient(circle, ${accent}44 0%, rgba(124, 240, 255, 0.22) 34%, rgba(212, 114, 255, 0.16) 58%, transparent 74%)`,
            opacity: glowStrength,
            filter: 'blur(5px)',
          }}
        />

        {/* Outer rotating prismatic holographic ring */}
        <span
          className="absolute inset-[-3%] rounded-full"
          style={{
            background: `conic-gradient(from 0deg, transparent 0deg, #6ef3ff 42deg, ${accent} 102deg, transparent 152deg, #d782ff 210deg, ${energy} 274deg, #ffffffaa 312deg, transparent 360deg)`,
            WebkitMask:
              'radial-gradient(farthest-side, transparent calc(100% - 2.5px), #000 calc(100% - 1.5px))',
            mask: 'radial-gradient(farthest-side, transparent calc(100% - 2.5px), #000 calc(100% - 1.5px))',
            opacity: isOffline ? 0.28 : isBusy ? 0.96 : 0.78,
            animation: canAnimate
              ? `moshi-yinyang-spin ${(spinDuration * 0.78).toFixed(2)}s linear infinite`
              : undefined,
          }}
        />

        {/* Counter-rotating precision reticle ring */}
        <svg
          viewBox="0 0 200 200"
          className="absolute inset-0 w-full h-full overflow-visible"
          style={{
            opacity: isOffline ? 0.25 : 0.62,
            animation: canAnimate
              ? `moshi-yinyang-spin ${(spinDuration * 1.65).toFixed(2)}s linear infinite reverse`
              : undefined,
          }}
        >
          <circle
            cx="100"
            cy="100"
            r="91"
            fill="none"
            stroke={energy}
            strokeWidth="1"
            strokeDasharray="3 8"
            strokeOpacity="0.58"
          />
          <path
            d="M 100 6 A 94 94 0 0 1 166 34"
            fill="none"
            stroke="#7ef9ff"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeOpacity="0.72"
          />
          <path
            d="M 100 194 A 94 94 0 0 1 34 166"
            fill="none"
            stroke={accent}
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeOpacity="0.75"
          />
        </svg>

        {/* Prismatic wrapper keeps hue-rotate shimmer independent of SVG spin & drop-shadow */}
        <div
          className={`relative w-[96%] h-[96%] flex items-center justify-center ${
            canAnimate ? 'moshi-holo-prism' : ''
          }`}
        >
          {/* Main rotating Yin-Yang twin spirit cats SVG */}
          <svg
            viewBox="0 0 200 200"
            className="w-full h-full overflow-visible"
            style={{
              animation: canAnimate
                ? `moshi-yinyang-spin ${spinDuration.toFixed(2)}s linear infinite`
                : undefined,
              filter: isOffline
                ? 'grayscale(0.7) opacity(0.65)'
                : `drop-shadow(0 0 7px rgba(126, 249, 255, ${isBusy ? 0.55 : 0.34})) drop-shadow(0 0 11px ${accent}${isBusy ? '99' : '55'})`,
            }}
          >
        <defs>
          {/* Obsidian Yin spirit body gradient */}
          <radialGradient id={idYinGrad} cx="38%" cy="32%" r="72%">
            <stop offset="0%" stopColor="#2c2440" />
            <stop offset="48%" stopColor="#0f0c1a" />
            <stop offset="100%" stopColor="#05050a" />
          </radialGradient>

          {/* Pearl ivory Yang spirit body gradient */}
          <radialGradient id={idYangGrad} cx="62%" cy="62%" r="72%">
            <stop offset="0%" stopColor="#ffffff" />
            <stop offset="56%" stopColor="#eae5f8" />
            <stop offset="86%" stopColor="#c6d6ea" />
            <stop offset="100%" stopColor="#8fa0b8" />
          </radialGradient>

          {/* Ink-flame gradients */}
          <linearGradient id={idFlameDark} x1="50%" y1="0%" x2="50%" y2="100%">
            <stop offset="0%" stopColor="#0d0b16" stopOpacity="0.96" />
            <stop offset="55%" stopColor="#352a4c" stopOpacity="0.82" />
            <stop offset="100%" stopColor="#7ef9ff" stopOpacity="0.22" />
          </linearGradient>
          <linearGradient id={idFlameLight} x1="50%" y1="100%" x2="50%" y2="0%">
            <stop offset="0%" stopColor="#f7f4ff" stopOpacity="0.96" />
            <stop offset="50%" stopColor="#c9bede" stopOpacity="0.82" />
            <stop offset="88%" stopColor="#262038" stopOpacity="0.72" />
            <stop offset="100%" stopColor={accent} stopOpacity="0.25" />
          </linearGradient>

          {/* Holographic iridescent contour gradient */}
          <linearGradient id={idHoloRim} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#8ef9ff" />
            <stop offset="32%" stopColor="#e9b8ff" />
            <stop offset="68%" stopColor={energy} />
            <stop offset="100%" stopColor="#7ef9ff" />
          </linearGradient>

          {/* Subtle translucent core mist */}
          <radialGradient id={idHoloAura} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#7ef9ff" stopOpacity="0.16" />
            <stop offset="58%" stopColor={accent} stopOpacity="0.12" />
            <stop offset="100%" stopColor="#000000" stopOpacity="0" />
          </radialGradient>

          <filter id={idGlow} x="-35%" y="-35%" width="170%" height="170%">
            <feGaussianBlur stdDeviation="2.6" result="b" />
            <feMerge>
              <feMergeNode in="b" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>

          <filter id={idEyeGlow} x="-60%" y="-60%" width="220%" height="220%">
            <feGaussianBlur stdDeviation="1.9" result="b" />
            <feMerge>
              <feMergeNode in="b" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        {/* Soft holographic inner nebula backing */}
        <circle cx="100" cy="100" r="68" fill={`url(#${idHoloAura})`} />

        {/* === YANG (Ivory Spirit Cat) Rising Ink-Flame Tail (Top) === */}
        <g opacity="0.96">
          <path
            d="M 114 70 C 122 54, 118 42, 108 33 C 102 27, 100 20, 106 13 C 100 16, 94 22, 95 30 C 90 25, 86 20, 88 14 C 81 20, 80 31, 88 39 C 95 46, 99 54, 96 66 Z"
            fill={`url(#${idFlameLight})`}
            stroke={`url(#${idHoloRim})`}
            strokeWidth="0.9"
            strokeLinejoin="round"
          />
          <path
            d="M 103 42 C 95 34, 93 26, 98 19"
            fill="none"
            stroke="#1f1930"
            strokeWidth="1.7"
            strokeLinecap="round"
            opacity="0.72"
          />
          {/* Floating ink spirit embers near top plume */}
          <circle cx="82" cy="24" r="1.6" fill="#7ef9ff" opacity="0.85" />
          <circle cx="116" cy="22" r="1.4" fill="#181326" stroke="#c8f7ff" strokeWidth="0.6" />
          <circle cx="127" cy="40" r="1.2" fill={energy} opacity="0.85" />
        </g>

        {/* === YIN (Obsidian Spirit Cat) Descending Ink-Flame Tail (Bottom) === */}
        <g opacity="0.96">
          <path
            d="M 86 130 C 78 146, 82 158, 92 167 C 98 173, 100 180, 94 187 C 100 184, 106 178, 105 170 C 110 175, 114 180, 112 186 C 119 180, 120 169, 112 161 C 105 154, 101 146, 104 134 Z"
            fill={`url(#${idFlameDark})`}
            stroke={`url(#${idHoloRim})`}
            strokeWidth="0.9"
            strokeLinejoin="round"
          />
          <path
            d="M 97 158 C 105 166, 107 174, 102 181"
            fill="none"
            stroke="#e9faff"
            strokeWidth="1.3"
            strokeLinecap="round"
            opacity="0.68"
          />
          {/* Floating embers near bottom plume */}
          <circle cx="118" cy="176" r="1.6" fill={energy} opacity="0.88" />
          <circle cx="84" cy="178" r="1.4" fill="#ffffff" opacity="0.8" />
          <circle cx="72" cy="158" r="1.2" fill="#7ef9ff" opacity="0.82" />
        </g>

        {/* === YANG (Pearlescent White Spirit Cat — Lower-Right Lobe) === */}
        <g>
          {/* Main curled body forming lower-right yin-yang swirl */}
          <path
            d="M 95 62
               C 122 60, 146 80, 145 109
               C 144 132, 126 146, 104 146
               C 85 146, 74 134, 76 118
               C 78 103, 94 98, 104 94
               C 116 89, 114 70, 95 62 Z"
            fill={`url(#${idYangGrad})`}
            stroke={`url(#${idHoloRim})`}
            strokeWidth="1.3"
            strokeLinejoin="round"
          />
          {/* Soft wispy fur contour along right back */}
          <path
            d="M 129 79 C 138 92, 140 110, 134 123 C 138 124, 140 120, 141 116"
            fill="none"
            stroke="#4b425c"
            strokeWidth="1.4"
            strokeLinecap="round"
            opacity="0.58"
          />
          <path
            d="M 122 68 C 128 74, 131 82, 130 92"
            fill="none"
            stroke="#ffffff"
            strokeWidth="1.3"
            strokeLinecap="round"
            opacity="0.72"
          />
          {/* Cute little tucked bottom-right paw */}
          <path
            d="M 114 144 C 120 144, 126 138, 126 131 C 122 135, 116 137, 110 137 Z"
            fill="#2d263a"
            opacity="0.78"
          />
          {/* Cute tucked lower-left ear/paw shadow */}
          <path
            d="M 80 136 C 84 143, 91 146, 98 145 C 94 140, 88 138, 82 134 Z"
            fill="#342d42"
            opacity="0.65"
          />
          {/* Expressive dark ink eye (Upper cheek, echoing Yin eye dot) */}
          <g filter={`url(#${idEyeGlow})`}>
            <path
              d="M 96 106 C 102 103, 108 106, 110 112 C 104 114, 98 112, 96 106 Z"
              fill="#110e1a"
            />
            <circle cx="104.5" cy="108.5" r="1.6" fill="#7ef9ff" />
          </g>
          {/* Serene tucked lower eye / cheek smile */}
          <path
            d="M 87 123 C 91 121.5, 95 122.5, 97 125"
            fill="none"
            stroke="#161224"
            strokeWidth="1.7"
            strokeLinecap="round"
          />
          {/* Subtle holographic nose dot */}
          <circle cx="96" cy="131" r="1.2" fill="#2a223a" opacity="0.75" />
        </g>

        {/* === YIN (Obsidian Shadow Cat — Upper-Left Lobe) === */}
        <g>
          {/* Main curled body forming upper-left yin-yang swirl */}
          <path
            d="M 105 138
               C 78 140, 54 120, 55 91
               C 56 68, 74 54, 96 54
               C 115 54, 126 66, 124 82
               C 122 97, 106 102, 96 106
               C 84 111, 86 130, 105 138 Z"
            fill={`url(#${idYinGrad})`}
            stroke={`url(#${idHoloRim})`}
            strokeWidth="1.35"
            strokeLinejoin="round"
          />

          {/* Pointed Cat Ear 1 (Outer left) */}
          <path
            d="M 59 83 L 52 57 C 59 59, 67 64, 72 70 Z"
            fill={`url(#${idYinGrad})`}
            stroke={`url(#${idHoloRim})`}
            strokeWidth="1.2"
            strokeLinejoin="round"
          />
          {/* Inner ear highlight 1 */}
          <path
            d="M 60 76 L 56.5 63.5 L 66 69.5 Z"
            fill="#8ef9ff"
            opacity="0.28"
          />

          {/* Pointed Cat Ear 2 (Inner upper) */}
          <path
            d="M 76 62 L 82 40 C 88 45, 93 52, 96 58 Z"
            fill={`url(#${idYinGrad})`}
            stroke={`url(#${idHoloRim})`}
            strokeWidth="1.2"
            strokeLinejoin="round"
          />
          {/* Inner ear highlight 2 */}
          <path
            d="M 80 57 L 83 46 L 89 55 Z"
            fill="#f2c4ff"
            opacity="0.3"
          />

          {/* Embracing Shadow Paw curving playfully over Yang cat's brow */}
          <path
            d="M 74 97 C 81 95, 92 98, 95 104 C 97 109, 91 114, 83 112 C 76 110, 72 104, 74 97 Z"
            fill="#0d0a16"
            stroke={`url(#${idHoloRim})`}
            strokeWidth="1.05"
          />

          {/* Delicate rim highlight curving along shadow cat back */}
          <path
            d="M 64 109 C 60 99, 60 88, 63 80"
            fill="none"
            stroke="#8ef9ff"
            strokeWidth="1.2"
            strokeLinecap="round"
            opacity="0.58"
          />

          {/* Luminous glowing white slit eyes (echoing reference tattoo & state!) */}
          <g filter={`url(#${idEyeGlow})`}>
            <ellipse
              cx="79"
              cy="78"
              rx="4.6"
              ry={isSleeping ? '0.9' : isBusy ? '2.5' : '1.9'}
              transform="rotate(24 79 78)"
              fill="#ffffff"
            />
            <ellipse
              cx="94"
              cy="85"
              rx="4.2"
              ry={isSleeping ? '0.9' : isBusy ? '2.3' : '1.8'}
              transform="rotate(14 94 85)"
              fill="#ffffff"
            />
          </g>
        </g>

        {/* Orbiting tiny ink-spirit & holographic dust dots */}
        <g filter={`url(#${idGlow})`}>
          <circle cx="48" cy="112" r="1.5" fill="#7ef9ff" opacity="0.82" />
          <circle cx="152" cy="88" r="1.5" fill={energy} opacity="0.86" />
          <circle cx="144" cy="138" r="1.2" fill="#ffffff" opacity="0.76" />
          <circle cx="56" cy="54" r="1.2" fill="#e59eff" opacity="0.8" />
        </g>
          </svg>
        </div>

        {/* Subtle holographic scanlines clipped to circular field */}
        <span
          className="absolute inset-[6%] rounded-full overflow-hidden pointer-events-none"
          style={{ opacity: isOffline ? 0.1 : 0.34 }}
        >
          <span
            className="absolute inset-0"
            style={{
              backgroundImage:
                'repeating-linear-gradient(0deg, rgba(160,248,255,0.22) 0px, rgba(160,248,255,0.22) 1px, transparent 1px, transparent 4px)',
            }}
          />
          {canAnimate && (
            <span
              className="moshi-holo-scan absolute inset-x-0 h-[38%]"
              style={{
                background:
                  'linear-gradient(180deg, transparent 0%, rgba(168, 248, 255, 0.32) 50%, transparent 100%)',
              }}
            />
          )}
        </span>
      </div>
    </div>
  );
};
