import React from 'react';
import type { AccentTone } from '../types/moshi';
import { ACCENT_TONE_STYLES } from '../theme/moshiTheme';

interface ThemeBackdropProps {
  accentTone: AccentTone;
  isActive: boolean;
  reducedMotion: boolean;
}

interface ParticleSpec {
  id: number;
  left: string;
  size: number;
  duration: number;
  delay: number;
  sway: number;
  drift: number;
  opacity: number;
  blur: number;
  variant: number;
  staticTop: number;
  staticRotate: number;
}

function buildParticles(
  count: number,
  seedOffset: number,
  minSize: number,
  maxSize: number,
  minDur: number,
  maxDur: number,
  opts?: { blurMax?: number; minOpacity?: number; maxOpacity?: number; driftBias?: number }
): ParticleSpec[] {
  const items: ParticleSpec[] = [];
  const blurMax = opts?.blurMax ?? 0;
  const minOp = opts?.minOpacity ?? 0.34;
  const maxOp = opts?.maxOpacity ?? 0.78;
  const driftBias = opts?.driftBias ?? 0;

  for (let i = 0; i < count; i++) {
    const a = Math.sin((i + 1 + seedOffset) * 12.9898) * 43758.5453;
    const b = Math.sin((i + 1 + seedOffset) * 78.233) * 19283.1234;
    const c = Math.sin((i + 1 + seedOffset) * 45.164) * 29384.5678;
    const r1 = a - Math.floor(a);
    const r2 = b - Math.floor(b);
    const r3 = c - Math.floor(c);

    // First ~22% are large soft foreground bokeh; next ~25% are tiny blurred far plane; rest crisp midground
    const isForeground = blurMax > 0 && i % 5 === 0;
    const isFar = blurMax > 0 && i % 4 === 1 && !isForeground;
    const sizeScale = isForeground ? 1.65 : isFar ? 0.58 : 1;
    const blur = isForeground ? blurMax : isFar ? Math.max(1, blurMax * 0.35) : 0;

    items.push({
      id: i,
      left: `${(r1 * 96 + 2).toFixed(1)}%`,
      size: Math.round((minSize + r2 * (maxSize - minSize)) * sizeScale),
      duration: Number(((minDur + r3 * (maxDur - minDur)) * (isForeground ? 0.72 : isFar ? 1.28 : 1)).toFixed(2)),
      delay: Number((-(r2 * maxDur)).toFixed(2)),
      sway: Math.round((r3 > 0.5 ? 1 : -1) * (30 + r1 * 56)),
      drift: Math.round((r2 - 0.3) * 110 + driftBias),
      opacity: Number((isForeground ? maxOp * 0.78 : isFar ? minOp : minOp + r3 * (maxOp - minOp)).toFixed(2)),
      blur,
      variant: i % 4,
      staticTop: Math.round(6 + r2 * 86),
      staticRotate: Math.round(r3 * 360),
    });
  }
  return items;
}

const SAKURA_PARTICLES = buildParticles(26, 11, 16, 28, 8.5, 16, {
  blurMax: 4.5,
  minOpacity: 0.42,
  maxOpacity: 0.88,
  driftBias: 55,
});
const LEAF_PARTICLES = buildParticles(22, 37, 20, 34, 9.5, 18, {
  blurMax: 4,
  minOpacity: 0.38,
  maxOpacity: 0.84,
  driftBias: 35,
});
const SUN_MOTES = buildParticles(14, 59, 4, 8, 8, 15, {
  minOpacity: 0.35,
  maxOpacity: 0.7,
  driftBias: 24,
});
const FOOD_PARTICLES = buildParticles(18, 73, 28, 44, 10, 19, {
  blurMax: 3,
  minOpacity: 0.42,
  maxOpacity: 0.86,
  driftBias: -14,
});
const ULTRON_SPARKS = buildParticles(24, 109, 3, 7, 4.5, 10, {
  minOpacity: 0.36,
  maxOpacity: 0.85,
  driftBias: 70,
});
const ULTRON_ASH = buildParticles(14, 141, 10, 20, 6.5, 13, {
  blurMax: 2.5,
  minOpacity: 0.34,
  maxOpacity: 0.74,
  driftBias: 90,
});

/* ---- Corner Sakura Blossom Clusters (mirrors user's reference corner framing) ---- */
function SakuraFlower({
  cx,
  cy,
  r,
  rotate = 0,
  tint = 'light',
}: {
  cx: number;
  cy: number;
  r: number;
  rotate?: number;
  tint?: 'light' | 'blush' | 'deep';
}) {
  const fill =
    tint === 'deep' ? '#F472A6' : tint === 'blush' ? '#FFC2D8' : '#FFF1F6';
  const stroke =
    tint === 'deep' ? '#D6457E' : tint === 'blush' ? '#F59BB9' : '#FBCFE0';
  return (
    <g transform={`translate(${cx} ${cy}) rotate(${rotate})`}>
      {[0, 72, 144, 216, 288].map((deg) => (
        <path
          key={deg}
          transform={`rotate(${deg})`}
          d={`M0 0 C ${-r * 0.42} ${-r * 0.32}, ${-r * 0.56} ${-r * 0.86}, ${-r * 0.14} ${-r} L 0 ${-r * 0.84} L ${r * 0.14} ${-r} C ${r * 0.56} ${-r * 0.86}, ${r * 0.42} ${-r * 0.32}, 0 0 Z`}
          fill={fill}
          stroke={stroke}
          strokeWidth="0.6"
          fillOpacity="0.94"
        />
      ))}
      <circle cx="0" cy="0" r={r * 0.22} fill="#BE185D" fillOpacity="0.68" />
      {[0, 45, 90, 135, 180, 225, 270, 315].map((deg) => {
        const rad = (deg * Math.PI) / 180;
        const x = Math.cos(rad) * r * 0.38;
        const y = Math.sin(rad) * r * 0.38;
        return (
          <g key={deg}>
            <line x1="0" y1="0" x2={x} y2={y} stroke="#9D174D" strokeWidth="0.55" strokeOpacity="0.65" />
            <circle cx={x} cy={y} r={r * 0.055} fill="#FDE047" />
          </g>
        );
      })}
    </g>
  );
}

function SakuraCornerBranches({ reducedMotion }: { reducedMotion: boolean }) {
  return (
    <>
      {/* Top-Left Arching Cherry Blossom Branch */}
      <svg
        viewBox="0 0 420 380"
        fill="none"
        className={`pointer-events-none fixed -top-4 -left-4 w-[280px] sm:w-[390px] lg:w-[460px] opacity-95 ${
          reducedMotion ? '' : 'moshi-branch-sway'
        }`}
        aria-hidden="true"
      >
        <defs>
          <radialGradient id="sakura-tl-halo" cx="32%" cy="28%" r="55%">
            <stop offset="0%" stopColor="#FFF5F8" stopOpacity="0.62" />
            <stop offset="100%" stopColor="#F9A8D4" stopOpacity="0" />
          </radialGradient>
        </defs>
        <circle cx="130" cy="110" r="145" fill="url(#sakura-tl-halo)" />
        {/* Woody twigs */}
        <path
          d="M-12 24 C 58 58, 128 96, 198 118 C 244 132, 286 122, 336 96"
          stroke="#5C2A3B"
          strokeWidth="9"
          strokeLinecap="round"
        />
        <path
          d="M72 64 C 98 116, 108 168, 92 246"
          stroke="#6A3346"
          strokeWidth="6"
          strokeLinecap="round"
        />
        <path
          d="M158 106 C 184 74, 212 46, 260 22"
          stroke="#6A3346"
          strokeWidth="5"
          strokeLinecap="round"
        />
        <path
          d="M18 118 C 52 138, 74 166, 98 206"
          stroke="#5C2A3B"
          strokeWidth="4.5"
          strokeLinecap="round"
        />
        {/* Fresh green sepals / tiny leaves */}
        <ellipse cx="144" cy="96" rx="14" ry="6" transform="rotate(-32 144 96)" fill="#65A30D" fillOpacity="0.65" />
        <ellipse cx="222" cy="116" rx="12" ry="5" transform="rotate(24 222 116)" fill="#4D7C0F" fillOpacity="0.58" />
        <ellipse cx="78" cy="150" rx="13" ry="5.5" transform="rotate(42 78 150)" fill="#65A30D" fillOpacity="0.58" />
        {/* Blossom clusters */}
        <SakuraFlower cx={56} cy={42} r={34} rotate={12} tint="light" />
        <SakuraFlower cx={116} cy={52} r={28} rotate={34} tint="blush" />
        <SakuraFlower cx={98} cy={104} r={32} rotate={-18} tint="light" />
        <SakuraFlower cx={38} cy={112} r={26} rotate={42} tint="blush" />
        <SakuraFlower cx={162} cy={76} r={30} rotate={8} tint="blush" />
        <SakuraFlower cx={206} cy={126} r={27} rotate={-25} tint="light" />
        <SakuraFlower cx={256} cy={98} r={22} rotate={18} tint="deep" />
        <SakuraFlower cx={312} cy={96} r={19} rotate={44} tint="blush" />
        <SakuraFlower cx={236} cy={38} r={24} rotate={-12} tint="light" />
        <SakuraFlower cx={92} cy={186} r={28} rotate={22} tint="light" />
        <SakuraFlower cx={54} cy={166} r={22} rotate={-36} tint="deep" />
        <SakuraFlower cx={102} cy={238} r={20} rotate={10} tint="blush" />
        {/* Unopened rosebuds */}
        <ellipse cx="288" cy="70" rx="9" ry="13" transform="rotate(35 288 70)" fill="#EC4899" fillOpacity="0.88" />
        <ellipse cx="132" cy="212" rx="7" ry="11" transform="rotate(-24 132 212)" fill="#F43F80" fillOpacity="0.84" />
        <ellipse cx="342" cy="96" rx="7" ry="10" transform="rotate(64 342 96)" fill="#DB2777" fillOpacity="0.82" />
      </svg>

      {/* Bottom-Right Arching Cherry Blossom Branch */}
      <svg
        viewBox="0 0 420 380"
        fill="none"
        className={`pointer-events-none fixed -bottom-4 -right-4 w-[280px] sm:w-[390px] lg:w-[460px] opacity-95 ${
          reducedMotion ? '' : 'moshi-branch-sway-br'
        }`}
        aria-hidden="true"
      >
        <defs>
          <radialGradient id="sakura-br-halo" cx="72%" cy="72%" r="55%">
            <stop offset="0%" stopColor="#FFF5F8" stopOpacity="0.56" />
            <stop offset="100%" stopColor="#EC4899" stopOpacity="0" />
          </radialGradient>
        </defs>
        <circle cx="300" cy="270" r="150" fill="url(#sakura-br-halo)" />
        <path
          d="M432 344 C 352 308, 286 270, 212 248 C 166 234, 126 244, 82 272"
          stroke="#5C2A3B"
          strokeWidth="9"
          strokeLinecap="round"
        />
        <path
          d="M342 300 C 314 238, 294 182, 314 114"
          stroke="#6A3346"
          strokeWidth="6"
          strokeLinecap="round"
        />
        <path
          d="M256 260 C 228 296, 198 326, 152 354"
          stroke="#6A3346"
          strokeWidth="5"
          strokeLinecap="round"
        />
        <ellipse cx="272" cy="272" rx="14" ry="6" transform="rotate(28 272 272)" fill="#65A30D" fillOpacity="0.62" />
        <ellipse cx="326" cy="212" rx="12" ry="5" transform="rotate(-48 326 212)" fill="#4D7C0F" fillOpacity="0.58" />
        <SakuraFlower cx={366} cy={326} r={34} rotate={-14} tint="light" />
        <SakuraFlower cx={304} cy={312} r={29} rotate={20} tint="blush" />
        <SakuraFlower cx={322} cy={258} r={32} rotate={-32} tint="light" />
        <SakuraFlower cx={376} cy={246} r={25} rotate={14} tint="blush" />
        <SakuraFlower cx={256} cy={276} r={28} rotate={-6} tint="blush" />
        <SakuraFlower cx={210} cy={238} r={25} rotate={28} tint="light" />
        <SakuraFlower cx={162} cy={254} r={22} rotate={-20} tint="deep" />
        <SakuraFlower cx={114} cy={262} r={18} rotate={34} tint="blush" />
        <SakuraFlower cx={312} cy={176} r={27} rotate={16} tint="light" />
        <SakuraFlower cx={344} cy={150} r={21} rotate={-40} tint="deep" />
        <SakuraFlower cx={196} cy={334} r={24} rotate={12} tint="light" />
        <ellipse cx="312" cy="122" rx="8" ry="12" transform="rotate(14 312 122)" fill="#EC4899" fillOpacity="0.88" />
        <ellipse cx="86" cy="272" rx="7" ry="10" transform="rotate(-55 86 272)" fill="#DB2777" fillOpacity="0.82" />
      </svg>
    </>
  );
}

/* ---- Corner Botanical Foliage (mirrors sunlit white-flower garden live wallpaper vibe) ---- */
function BotanicalCornerFoliage({ reducedMotion }: { reducedMotion: boolean }) {
  return (
    <>
      {/* Diagonal warm sunlight shafts */}
      <div
        className="pointer-events-none fixed inset-0 opacity-45"
        style={{
          background:
            'linear-gradient(125deg, rgba(255,255,232,0.52) 0%, transparent 32%, rgba(255,255,232,0.22) 48%, transparent 66%)',
        }}
      />
      {/* Top-Left lush leaf canopy */}
      <svg
        viewBox="0 0 380 340"
        fill="none"
        className={`pointer-events-none fixed -top-4 -left-4 w-[260px] sm:w-[360px] lg:w-[420px] opacity-90 ${
          reducedMotion ? '' : 'moshi-branch-sway'
        }`}
        aria-hidden="true"
      >
        <path d="M-10 30 C 70 72, 160 112, 260 98" stroke="#14532D" strokeWidth="7" strokeLinecap="round" strokeOpacity="0.72" />
        <path d="M40 58 C 72 126, 78 192, 58 268" stroke="#14532D" strokeWidth="5" strokeLinecap="round" strokeOpacity="0.65" />
        {[
          { d: 'M62 66 C 42 18, 86 -6, 134 14 C 122 54, 96 76, 62 66 Z', c: '#16A34A', o: 0.78 },
          { d: 'M122 86 C 142 36, 198 16, 240 42 C 216 84, 174 102, 122 86 Z', c: '#10B981', o: 0.82 },
          { d: 'M186 102 C 214 64, 274 58, 308 92 C 276 122, 228 124, 186 102 Z', c: '#059669', o: 0.78 },
          { d: 'M46 112 C 4 98, -12 146, 18 190 C 56 172, 68 140, 46 112 Z', c: '#22C55E', o: 0.74 },
          { d: 'M62 152 C 110 132, 148 164, 142 208 C 98 214, 68 190, 62 152 Z', c: '#0D9488', o: 0.72 },
          { d: 'M58 214 C 18 220, 8 264, 38 296 C 74 282, 82 246, 58 214 Z', c: '#15803D', o: 0.68 },
          { d: 'M144 104 C 142 144, 176 176, 218 170 C 212 128, 184 106, 144 104 Z', c: '#34D399', o: 0.75 },
        ].map((l, idx) => (
          <path key={idx} d={l.d} fill={l.c} fillOpacity={l.o} stroke="#DCFCE7" strokeOpacity="0.45" strokeWidth="1" />
        ))}
        {/* Soft white garden blossoms peeking in */}
        <circle cx="88" cy="96" r="10" fill="#FFFFFF" fillOpacity="0.72" />
        <circle cx="154" cy="64" r="8" fill="#FEF9C3" fillOpacity="0.75" />
        <circle cx="118" cy="140" r="7" fill="#FFFFFF" fillOpacity="0.68" />
      </svg>

      {/* Bottom-Right lush botanical spray */}
      <svg
        viewBox="0 0 380 340"
        fill="none"
        className={`pointer-events-none fixed -bottom-4 -right-4 w-[260px] sm:w-[360px] lg:w-[420px] opacity-90 ${
          reducedMotion ? '' : 'moshi-branch-sway-br'
        }`}
        aria-hidden="true"
      >
        <path d="M390 310 C 310 264, 224 226, 124 242" stroke="#0F766E" strokeWidth="7" strokeLinecap="round" strokeOpacity="0.72" />
        {[
          { d: 'M324 274 C 344 322, 300 348, 250 326 C 264 286, 290 264, 324 274 Z', c: '#0F766E', o: 0.8 },
          { d: 'M262 252 C 242 302, 186 322, 144 294 C 170 252, 212 234, 262 252 Z', c: '#059669', o: 0.78 },
          { d: 'M198 236 C 170 274, 110 280, 76 246 C 108 216, 156 214, 198 236 Z', c: '#10B981', o: 0.76 },
          { d: 'M336 226 C 378 240, 394 192, 364 148 C 326 166, 314 198, 336 226 Z', c: '#16A34A', o: 0.78 },
          { d: 'M316 184 C 268 202, 232 172, 238 128 C 282 122, 310 146, 316 184 Z', c: '#34D399', o: 0.72 },
          { d: 'M236 234 C 238 194, 204 162, 162 168 C 168 210, 196 232, 236 234 Z', c: '#22C55E', o: 0.72 },
        ].map((l, idx) => (
          <path key={idx} d={l.d} fill={l.c} fillOpacity={l.o} stroke="#DCFCE7" strokeOpacity="0.45" strokeWidth="1" />
        ))}
        <circle cx="294" cy="242" r="9" fill="#FFFFFF" fillOpacity="0.7" />
        <circle cx="222" cy="272" r="7" fill="#FEF9C3" fillOpacity="0.72" />
      </svg>
    </>
  );
}

/* ---- Particle SVGs ---- */
function SakuraPetalSvg({ variant, size }: { variant: number; size: number }) {
  const fills = ['#FF9EC4', '#FF6FA8', '#FFE4EE', '#F472B6'];
  const core = fills[variant % fills.length];
  const tip = variant % 2 === 0 ? '#FFFFFF' : '#FFD1E3';
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id={`p-grad-${variant}`} x1="6" y1="2" x2="26" y2="30" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={tip} stopOpacity="0.98" />
          <stop offset="65%" stopColor={core} stopOpacity="0.92" />
          <stop offset="100%" stopColor="#BE185D" stopOpacity="0.72" />
        </linearGradient>
      </defs>
      <path
        d="M16 2.5C11.8 6 5.8 12.6 6.8 20.6C7.7 26.5 12.4 28.6 15.2 26.2C15.7 25.8 16.3 25.8 16.8 26.2C19.6 28.6 24.3 26.5 25.2 20.6C26.2 12.6 20.2 6 16 2.5Z"
        fill={`url(#p-grad-${variant})`}
      />
      <path d="M16 8V22.5" stroke="#FFFFFF" strokeOpacity="0.52" strokeWidth="1" strokeLinecap="round" />
    </svg>
  );
}

function LeafSvg({ variant, size }: { variant: number; size: number }) {
  const palettes = [
    { a: '#BBF7D0', b: '#16A34A', c: '#14532D' },
    { a: '#A7F3D0', b: '#059669', c: '#064E3B' },
    { a: '#D9F99D', b: '#22C55E', c: '#166534' },
    { a: '#99F6E4', b: '#0D9488', c: '#115E59' },
  ];
  const p = palettes[variant % palettes.length];
  if (variant === 1) {
    return (
      <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden="true">
        <defs>
          <linearGradient id={`l-grad-${variant}`} x1="4" y1="4" x2="28" y2="28" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor={p.a} stopOpacity="0.96" />
            <stop offset="56%" stopColor={p.b} stopOpacity="0.9" />
            <stop offset="100%" stopColor={p.c} stopOpacity="0.86" />
          </linearGradient>
        </defs>
        <path
          d="M27.5 4.8C18.2 4.6 9.2 9.4 6.2 17.8C4.8 21.6 5.2 25 6.4 27C8.4 27.8 12.2 27.4 16 25.4C23.8 21.4 27.8 13.6 27.5 4.8Z"
          fill={`url(#l-grad-${variant})`}
        />
        <path d="M6.8 26L22.5 9.8" stroke="#ECFDF5" strokeOpacity="0.6" strokeWidth="1.1" strokeLinecap="round" />
        <path d="M12.5 20L10.8 14.5M17.2 15.2L16 10.6M16.5 16L22 16.8" stroke="#ECFDF5" strokeOpacity="0.38" strokeWidth="0.9" strokeLinecap="round" />
      </svg>
    );
  }
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id={`l-grad-${variant}`} x1="16" y1="2" x2="16" y2="30" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={p.a} stopOpacity="0.96" />
          <stop offset="60%" stopColor={p.b} stopOpacity="0.9" />
          <stop offset="100%" stopColor={p.c} stopOpacity="0.84" />
        </linearGradient>
      </defs>
      <path
        d="M16 2.8C10 8 6.8 14.4 7.6 20.8C8.3 25.4 12.2 27.8 16 29C19.8 27.8 23.7 25.4 24.4 20.8C25.2 14.4 22 8 16 2.8Z"
        fill={`url(#l-grad-${variant})`}
      />
      <path d="M16 6V28" stroke="#ECFDF5" strokeOpacity="0.56" strokeWidth="1.1" strokeLinecap="round" />
      <path d="M16 13L11.5 16M16 18L20.5 15M16 22L12 24" stroke="#ECFDF5" strokeOpacity="0.35" strokeWidth="0.9" strokeLinecap="round" />
    </svg>
  );
}

function FastFoodSvg({ variant, size }: { variant: number; size: number }) {
  if (variant === 0) {
    // Classic Gourmet Burger
    return (
      <svg width={size} height={size} viewBox="0 0 36 36" fill="none" aria-hidden="true">
        <path d="M6.5 16.5C6.5 10.5 11.8 6.5 18 6.5C24.2 6.5 29.5 10.5 29.5 16.5H6.5Z" fill="#D97706" />
        <path d="M8.5 15C8.5 10.8 12.8 8 18 8C23.2 8 27.5 10.8 27.5 15" fill="#F59E0B" />
        <ellipse cx="14" cy="11.2" rx="1.2" ry="0.7" fill="#FEF3C7" />
        <ellipse cx="19.5" cy="9.8" rx="1.2" ry="0.7" fill="#FEF3C7" />
        <ellipse cx="23.5" cy="12.8" rx="1.1" ry="0.65" fill="#FEF3C7" />
        <path d="M5 18.4C6.8 16.8 8.8 19.4 10.6 17.8C12.4 16.4 14.4 19 16.2 17.8C18 16.4 20 19 21.8 17.8C23.6 16.4 25.4 19 27.2 17.8C29 16.8 30.2 18.5 31 18.2" stroke="#16A34A" strokeWidth="2.6" strokeLinecap="round" />
        <path d="M6 20.5H30L26.2 24.4L22.5 20.5H13.5L10.2 23.8L7 20.5Z" fill="#FACC15" />
        <rect x="5.8" y="21.2" width="24.4" height="4.4" rx="2.2" fill="#78350F" />
        <path d="M6.8 26.6H29.2C29.2 28.9 27 30.3 24.4 30.3H11.6C9 30.3 6.8 28.9 6.8 26.6Z" fill="#B45309" />
      </svg>
    );
  }
  if (variant === 1) {
    // Pepperoni Pizza Slice
    return (
      <svg width={size} height={size} viewBox="0 0 36 36" fill="none" aria-hidden="true">
        <path d="M18 31L6 10.5C13.6 6.4 22.4 6.4 30 10.5L18 31Z" fill="#FACC15" stroke="#D97706" strokeWidth="1" />
        <path d="M5.4 10.5C13.4 6 22.6 6 30.6 10.5" stroke="#B45309" strokeWidth="4.6" strokeLinecap="round" />
        <path d="M6.8 10.5C14 6.8 22 6.8 29.2 10.5" stroke="#F59E0B" strokeWidth="2" strokeLinecap="round" />
        <circle cx="14.5" cy="14.8" r="2.5" fill="#DC2626" />
        <circle cx="21.6" cy="15.8" r="2.3" fill="#B91C1C" />
        <circle cx="18" cy="22" r="2.4" fill="#DC2626" />
        <circle cx="13.2" cy="19.6" r="1.1" fill="#FEF9C3" />
        <circle cx="23" cy="12.2" r="1" fill="#FEF9C3" />
      </svg>
    );
  }
  if (variant === 2) {
    // Crispy Golden Fries
    return (
      <svg width={size} height={size} viewBox="0 0 36 36" fill="none" aria-hidden="true">
        <rect x="10.5" y="6.8" width="3.2" height="12.4" rx="1.3" transform="rotate(-10 10.5 6.8)" fill="#FDE047" stroke="#D97706" strokeWidth="0.6" />
        <rect x="15" y="5" width="3.3" height="14" rx="1.3" fill="#FACC15" stroke="#D97706" strokeWidth="0.6" />
        <rect x="19.5" y="6.2" width="3.2" height="12.8" rx="1.3" transform="rotate(6 19.5 6.2)" fill="#FDE047" stroke="#D97706" strokeWidth="0.6" />
        <rect x="23" y="8.8" width="3" height="10.2" rx="1.2" transform="rotate(14 23 8.8)" fill="#F59E0B" stroke="#B45309" strokeWidth="0.6" />
        <path d="M9 16H27L24.8 29.8C24.6 31 23.5 31.8 22.3 31.8H13.7C12.5 31.8 11.4 31 11.2 29.8L9 16Z" fill="#DC2626" stroke="#991B1B" strokeWidth="0.8" />
        <path d="M12.2 16C14 19.2 22 19.2 23.8 16" fill="#FACC15" />
      </svg>
    );
  }
  // Glazed Golden Donut Ring
  return (
    <svg width={size} height={size} viewBox="0 0 36 36" fill="none" aria-hidden="true">
      <circle cx="18" cy="18" r="10.8" stroke="#B45309" strokeWidth="6.6" />
      <circle cx="18" cy="18" r="10.8" stroke="#FDE047" strokeWidth="3.8" strokeDasharray="13 5" strokeLinecap="round" />
      <circle cx="13.5" cy="10" r="1.2" fill="#EF4444" />
      <circle cx="24" cy="12" r="1.1" fill="#FB7185" />
      <circle cx="25" cy="23.5" r="1.2" fill="#FFFFFF" />
      <circle cx="12" cy="24.5" r="1.2" fill="#22C55E" />
    </svg>
  );
}

export const ThemeBackdrop: React.FC<ThemeBackdropProps> = ({
  accentTone,
  isActive,
  reducedMotion,
}) => {
  const activeTheme =
    ACCENT_TONE_STYLES[accentTone] ?? ACCENT_TONE_STYLES.ultron;

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 overflow-hidden z-0"
    >
      {/* Primary luminous core glow behind frosted glass & 3D orb */}
      <div
        className={`absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[780px] h-[780px] rounded-full blur-3xl transition-opacity duration-500 ${
          isActive ? 'opacity-95' : 'opacity-70'
        }`}
        style={{
          background:
            activeTheme.scheme === 'light'
              ? `radial-gradient(circle, rgba(255,255,255,0.62) 0%, ${activeTheme.energyHex}36 38%, transparent 74%)`
              : `radial-gradient(circle, ${activeTheme.primaryHex}30 0%, ${activeTheme.secondaryHex}1C 44%, transparent 74%)`,
        }}
      />

      {/* 1. SAKURA PETALS — Corner cherry blossom branches + 3-plane falling petals */}
      {accentTone === 'sakura' && (
        <>
          <SakuraCornerBranches reducedMotion={reducedMotion} />
          {SAKURA_PARTICLES.map((p) => (
            <div
              key={p.id}
              style={
                reducedMotion
                  ? {
                      position: 'absolute',
                      left: p.left,
                      top: `${p.staticTop}%`,
                      opacity: p.opacity * 0.7,
                      filter: p.blur > 0 ? `blur(${p.blur}px)` : undefined,
                      transform: `rotate(${p.staticRotate}deg)`,
                    }
                  : ({
                      position: 'absolute',
                      left: p.left,
                      top: '-6%',
                      filter: p.blur > 0 ? `blur(${p.blur}px)` : undefined,
                      '--p-sway': `${p.sway}px`,
                      '--p-drift': `${p.drift}px`,
                      '--p-opacity': p.opacity,
                      animation: `moshi-petal-fall ${p.duration}s ease-in-out ${p.delay}s infinite`,
                      willChange: 'transform, opacity',
                    } as React.CSSProperties)
              }
            >
              <SakuraPetalSvg variant={p.variant} size={p.size} />
            </div>
          ))}
        </>
      )}

      {/* 2. EMERALD LEAF — Sunlit garden foliage + falling leaves + golden pollen motes */}
      {accentTone === 'botanical' && (
        <>
          <BotanicalCornerFoliage reducedMotion={reducedMotion} />
          {LEAF_PARTICLES.map((p) => (
            <div
              key={p.id}
              style={
                reducedMotion
                  ? {
                      position: 'absolute',
                      left: p.left,
                      top: `${p.staticTop}%`,
                      opacity: p.opacity * 0.65,
                      filter: p.blur > 0 ? `blur(${p.blur}px)` : undefined,
                      transform: `rotate(${p.staticRotate}deg)`,
                    }
                  : ({
                      position: 'absolute',
                      left: p.left,
                      top: '-6%',
                      filter: p.blur > 0 ? `blur(${p.blur}px)` : undefined,
                      '--p-sway': `${p.sway}px`,
                      '--p-drift': `${p.drift}px`,
                      '--p-opacity': p.opacity,
                      animation: `moshi-leaf-fall ${p.duration}s ease-in-out ${p.delay}s infinite`,
                      willChange: 'transform, opacity',
                    } as React.CSSProperties)
              }
            >
              <LeafSvg variant={p.variant} size={p.size} />
            </div>
          ))}
          {!reducedMotion &&
            SUN_MOTES.map((m) => (
              <div
                key={`mote-${m.id}`}
                style={
                  {
                    position: 'absolute',
                    left: m.left,
                    top: `${m.staticTop}%`,
                    width: `${m.size}px`,
                    height: `${m.size}px`,
                    borderRadius: '999px',
                    background: 'radial-gradient(circle, #FFFFFF 0%, #FEF08A 65%, transparent 100%)',
                    boxShadow: '0 0 12px rgba(255,255,220,0.85)',
                    '--p-drift': `${Math.round(m.drift * 0.3)}px`,
                    '--p-opacity': m.opacity,
                    animation: `moshi-mote-float ${m.duration}s ease-in-out ${m.delay}s infinite`,
                    willChange: 'transform, opacity',
                  } as React.CSSProperties
                }
              />
            ))}
        </>
      )}

      {/* 3. GOLDEN FEAST — Dreamy sunny cloud glow + falling burgers, pizza, fries & rings */}
      {accentTone === 'diner' && (
        <>
          {/* Soft layered sunny clouds framing bottom horizon */}
          <div
            className="absolute -bottom-24 -left-16 w-[520px] h-[280px] rounded-full blur-3xl opacity-65"
            style={{ background: 'radial-gradient(circle, #FFF8DC 0%, rgba(254,240,138,0.4) 55%, transparent 78%)' }}
          />
          <div
            className="absolute -bottom-20 -right-12 w-[560px] h-[300px] rounded-full blur-3xl opacity-60"
            style={{ background: 'radial-gradient(circle, #FFF4C2 0%, rgba(251,191,36,0.34) 58%, transparent 78%)' }}
          />
          <div
            className="absolute -top-20 left-1/4 w-[440px] h-[220px] rounded-full blur-3xl opacity-55"
            style={{ background: 'radial-gradient(circle, #FFFFFF 0%, rgba(254,243,199,0.2) 65%, transparent 80%)' }}
          />
          {FOOD_PARTICLES.map((p) => (
            <div
              key={p.id}
              style={
                reducedMotion
                  ? {
                      position: 'absolute',
                      left: p.left,
                      top: `${p.staticTop}%`,
                      opacity: p.opacity * 0.6,
                      filter: p.blur > 0 ? `blur(${p.blur}px)` : undefined,
                      transform: `rotate(${p.staticRotate}deg)`,
                    }
                  : ({
                      position: 'absolute',
                      left: p.left,
                      top: '-8%',
                      filter: p.blur > 0 ? `blur(${p.blur}px)` : undefined,
                      '--p-sway': `${p.sway}px`,
                      '--p-drift': `${p.drift}px`,
                      '--p-opacity': p.opacity,
                      animation: `moshi-food-fall ${p.duration}s linear ${p.delay}s infinite`,
                      willChange: 'transform, opacity',
                    } as React.CSSProperties)
              }
            >
              <FastFoodSvg variant={p.variant} size={p.size} />
            </div>
          ))}
        </>
      )}

      {/* 4. ULTRON PRIME — Misty slate atmospheric fog + crimson horizon visor + wind-blown embers/ash */}
      {accentTone === 'ultron' && (
        <>
          {/* Overcast atmospheric mist clouds (Reference 2 mood) */}
          <div
            className="absolute inset-x-0 -top-16 h-[320px] blur-3xl opacity-45"
            style={{
              background:
                'radial-gradient(ellipse 70% 100% at 50% 0%, rgba(148,163,184,0.34) 0%, rgba(71,85,105,0.16) 52%, transparent 80%)',
            }}
          />
          <div
            className="absolute inset-x-0 bottom-0 h-[260px] blur-3xl opacity-40"
            style={{
              background:
                'linear-gradient(0deg, rgba(127,29,29,0.28) 0%, rgba(30,41,59,0.22) 55%, transparent 100%)',
            }}
          />
          {/* Machined angular corner frame hairlines */}
          <div
            className="absolute inset-x-0 top-0 h-[1.5px] opacity-80"
            style={{
              background:
                'linear-gradient(90deg, transparent 4%, rgba(255,36,36,0.9) 50%, transparent 96%)',
              boxShadow: '0 0 22px rgba(255,36,36,0.6)',
            }}
          />
          {!reducedMotion && (
            <div
              className="absolute inset-x-0 top-0 h-[2px]"
              style={{
                background:
                  'linear-gradient(90deg, transparent 0%, rgba(255,36,36,0.18) 28%, rgba(255,94,58,0.72) 50%, rgba(255,36,36,0.18) 72%, transparent 100%)',
                boxShadow: '0 0 28px rgba(255,36,36,0.45)',
                animation: 'moshi-ultron-scan 9s linear infinite',
                willChange: 'transform, opacity',
              }}
            />
          )}
          {/* Diagonal wind-blown crimson shards / scarf-ember feel */}
          {ULTRON_ASH.map((a) => (
            <div
              key={`ash-${a.id}`}
              style={
                reducedMotion
                  ? {
                      position: 'absolute',
                      left: a.left,
                      top: `${a.staticTop}%`,
                      width: `${a.size}px`,
                      height: `${Math.max(3, Math.round(a.size * 0.28))}px`,
                      borderRadius: '999px',
                      opacity: a.opacity * 0.5,
                      background: 'linear-gradient(90deg, #7F1D1D, #EF4444)',
                      transform: `rotate(${a.staticRotate}deg)`,
                    }
                  : ({
                      position: 'absolute',
                      left: a.left,
                      top: `${Math.round(a.staticTop * 0.7)}%`,
                      width: `${a.size}px`,
                      height: `${Math.max(3, Math.round(a.size * 0.26))}px`,
                      borderRadius: '999px',
                      background: 'linear-gradient(90deg, rgba(153,27,27,0.85), rgba(255,70,58,0.9))',
                      boxShadow: '0 0 12px rgba(255,36,36,0.55)',
                      filter: a.blur > 0 ? `blur(${a.blur}px)` : undefined,
                      '--p-opacity': a.opacity,
                      animation: `moshi-ultron-ash ${a.duration}s linear ${a.delay}s infinite`,
                      willChange: 'transform, opacity',
                    } as React.CSSProperties)
              }
            />
          ))}
          {ULTRON_SPARKS.map((p) => (
            <div
              key={p.id}
              style={
                reducedMotion
                  ? {
                      position: 'absolute',
                      left: p.left,
                      top: `${p.staticTop}%`,
                      width: `${Math.max(2, p.size - 1)}px`,
                      height: `${p.size * 2.6}px`,
                      borderRadius: '999px',
                      opacity: p.opacity * 0.45,
                      background: 'linear-gradient(180deg, #FFE2D6 0%, #FF2424 100%)',
                      boxShadow: '0 0 10px rgba(255,36,36,0.65)',
                    }
                  : ({
                      position: 'absolute',
                      left: p.left,
                      bottom: '-4%',
                      width: `${Math.max(2, p.size - 2)}px`,
                      height: `${p.size * 3.1}px`,
                      borderRadius: '999px',
                      background: 'linear-gradient(180deg, #FFD2C2 0%, #FF2424 62%, transparent 100%)',
                      boxShadow: '0 0 12px rgba(255,36,36,0.78)',
                      '--p-drift': `${Math.round(p.drift * 0.7)}px`,
                      '--p-opacity': p.opacity,
                      animation: `moshi-ultron-spark ${p.duration}s linear ${p.delay}s infinite`,
                      willChange: 'transform, opacity',
                    } as React.CSSProperties)
              }
            />
          ))}
        </>
      )}
      {/* 5–8. DARK CORE VARIANTS — Crimson Core, Solar Ember, Dark Scarlet, Titanium Mono */}
      {(accentTone === 'crimson' ||
        accentTone === 'solar' ||
        accentTone === 'blood' ||
        accentTone === 'ghost') && (
        <>
          <div
            className="absolute inset-x-0 -top-16 h-[280px] blur-3xl opacity-35"
            style={{
              background: `radial-gradient(ellipse 70% 100% at 50% 0%, ${activeTheme.primaryHex}36 0%, ${activeTheme.secondaryHex}18 55%, transparent 82%)`,
            }}
          />
          <div
            className="absolute inset-x-0 bottom-0 h-[240px] blur-3xl opacity-30"
            style={{
              background: `linear-gradient(0deg, ${activeTheme.secondaryHex}30 0%, transparent 100%)`,
            }}
          />
          <div
            className="absolute inset-x-0 top-0 h-[1.5px] opacity-75"
            style={{
              background: `linear-gradient(90deg, transparent 4%, ${activeTheme.primaryHex} 50%, transparent 96%)`,
              boxShadow: `0 0 20px ${activeTheme.primaryHex}77`,
            }}
          />
          {!reducedMotion && (
            <div
              className="absolute inset-x-0 top-0 h-[2px]"
              style={{
                background: `linear-gradient(90deg, transparent 0%, ${activeTheme.primaryHex}26 28%, ${activeTheme.energyHex}AA 50%, ${activeTheme.primaryHex}26 72%, transparent 100%)`,
                boxShadow: `0 0 24px ${activeTheme.primaryHex}66`,
                animation: 'moshi-ultron-scan 11s linear infinite',
                willChange: 'transform, opacity',
              }}
            />
          )}
        </>
      )}
    </div>
  );
};
