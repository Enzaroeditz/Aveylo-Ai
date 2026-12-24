/**
 * Pure, unit-testable startup lifecycle, 7-scene cinematic timeline,
 * theme-aware orb palette, and greeting speech-amplitude envelope.
 */

import type { AccentTone } from '../types/moshi';
import type {
  AppInterfaceMode,
  StartupAnimationStyle,
  StartupColorMode,
  StartupParticleQuality,
  StartupSettings,
} from '../utils/hologramSettings';

export const STARTUP_GREETING_TEXT = 'Welcome, Sir. How can I help you?';
export const STARTUP_GREETING_PART_1 = 'Welcome, Sir.';
export const STARTUP_GREETING_PART_2 = 'How can I help you?';
export const STARTUP_GREETING_PAUSE_MS = 320;

export const CINEMATIC_TOTAL_MS = 7000;
export const MINIMAL_TOTAL_MS = 1850;

export const SCENE_BOUNDS_MS = {
  s1End: 350, // Absolute darkness & atmospheric glow
  s2End: 1250, // Signature logo popup (A first, wordmark +150ms)
  s3End: 2050, // Ribbon energy activation sweep
  s4End: 2950, // Camera zoom into the A opening
  s5End: 3750, // AI orb formation
  s6End: 6200, // Personal voice greeting
  s7End: 7000, // Seamless home transition
} as const;

export interface StartupDecisionInput {
  settings: StartupSettings;
  isColdLaunch: boolean;
  lastLaunchDate: string | null;
  todayDate: string;
  isReducedMotion: boolean;
  hasPlayedThisSession: boolean;
  isPreview?: boolean;
}

export interface StartupDecision {
  shouldPlay: boolean;
  style: StartupAnimationStyle | 'skip';
  reason: string;
}

export function shouldPlayStartup(input: StartupDecisionInput): StartupDecision {
  const {
    settings,
    isColdLaunch,
    lastLaunchDate,
    todayDate,
    isReducedMotion,
    hasPlayedThisSession,
    isPreview = false,
  } = input;

  if (isPreview) {
    const previewStyle: StartupAnimationStyle =
      settings.animationStyle === 'instant' ? 'minimal' : settings.animationStyle;
    return { shouldPlay: true, style: previewStyle, reason: 'manual_preview' };
  }

  if (!settings.enabled || settings.playFrequency === 'disabled') {
    return { shouldPlay: false, style: 'skip', reason: 'disabled' };
  }

  if (settings.animationStyle === 'instant') {
    return { shouldPlay: false, style: 'skip', reason: 'instant_style' };
  }

  if (hasPlayedThisSession) {
    return { shouldPlay: false, style: 'skip', reason: 'already_played_session' };
  }

  if (settings.playFrequency === 'cold_only' && !isColdLaunch) {
    return { shouldPlay: false, style: 'skip', reason: 'not_cold_launch' };
  }

  if (settings.playFrequency === 'first_of_day' && lastLaunchDate === todayDate) {
    return { shouldPlay: false, style: 'skip', reason: 'already_played_today' };
  }

  if (isReducedMotion) {
    return { shouldPlay: true, style: 'minimal', reason: 'reduced_motion' };
  }

  return {
    shouldPlay: true,
    style: settings.animationStyle,
    reason: 'allowed',
  };
}

export function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

export function easeOutCubic(t: number): number {
  const x = clamp01(t);
  return 1 - Math.pow(1 - x, 3);
}

export function easeInOutCubic(t: number): number {
  const x = clamp01(t);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

export function easeInCubic(t: number): number {
  const x = clamp01(t);
  return x * x * x;
}

/**
 * Spring-like scale curve matching 0.65 -> 1.04 -> 1.00.
 */
export function logoSpringScale(progress: number): number {
  const p = clamp01(progress);
  if (p < 0.68) {
    const k = easeOutCubic(p / 0.68);
    return 0.65 + (1.04 - 0.65) * k;
  }
  const k = easeInOutCubic((p - 0.68) / 0.32);
  return 1.04 + (1.0 - 1.04) * k;
}

export interface StartupSceneState {
  scene: 1 | 2 | 3 | 4 | 5 | 6 | 7;
  totalMs: number;
  elapsedMs: number;
  overallProgress: number;
  done: boolean;
  // Ambient background glow
  ambientGlow: number;
  // Scene 2: Logo popup
  logoOpacity: number;
  logoScale: number;
  wordmarkOpacity: number;
  wordmarkOffsetY: number;
  // Scene 3: Energy sweep along exact A-ribbon
  energySweep: number;
  energyIntensity: number;
  // Scene 4: Camera zoom through central opening of A
  zoomProgress: number;
  zoomScale: number;
  tunnelStrength: number;
  // Scene 5: AI Orb formation
  orbOpacity: number;
  orbScale: number;
  orbFormation: number; // 0 = scattered particles, 1 = cohesive orb
  orbPulse: number; // 0..1 completion shockwave
  // Scene 6: Voice greeting phase
  greetingActive: boolean;
  // Scene 7: Transition to home reactor
  homeTransition: number; // 0..1
  overlayOpacity: number; // 1 -> 0 smoothly
}

export function getStartupTotalMs(style: StartupAnimationStyle): number {
  if (style === 'instant') return 0;
  if (style === 'minimal') return MINIMAL_TOTAL_MS;
  return CINEMATIC_TOTAL_MS;
}

export function getStartupSceneState(
  rawElapsedMs: number,
  style: StartupAnimationStyle
): StartupSceneState {
  const totalMs = getStartupTotalMs(style);
  if (totalMs <= 0) {
    return {
      scene: 7,
      totalMs: 0,
      elapsedMs: 0,
      overallProgress: 1,
      done: true,
      ambientGlow: 0,
      logoOpacity: 0,
      logoScale: 1,
      wordmarkOpacity: 0,
      wordmarkOffsetY: 0,
      energySweep: 1,
      energyIntensity: 0,
      zoomProgress: 1,
      zoomScale: 1,
      tunnelStrength: 0,
      orbOpacity: 0,
      orbScale: 0.4,
      orbFormation: 1,
      orbPulse: 0,
      greetingActive: false,
      homeTransition: 1,
      overlayOpacity: 0,
    };
  }

  // Minimal style: calm logo reveal -> soft fade into home (no zoom tunnel)
  if (style === 'minimal') {
    const t = Math.max(0, Math.min(totalMs, rawElapsedMs));
    const overall = clamp01(t / totalMs);
    const inP = clamp01(t / 550);
    const wordP = clamp01((t - 180) / 420);
    const outP = clamp01((t - 1300) / 550);
    return {
      scene: t < 200 ? 1 : t < 750 ? 2 : t < 1300 ? 3 : 7,
      totalMs,
      elapsedMs: t,
      overallProgress: overall,
      done: t >= totalMs,
      ambientGlow: easeOutCubic(inP) * (1 - outP * 0.8),
      logoOpacity: easeOutCubic(inP) * (1 - easeInCubic(outP)),
      logoScale: 0.9 + 0.1 * easeOutCubic(inP) + 0.05 * easeInCubic(outP),
      wordmarkOpacity: easeOutCubic(wordP) * (1 - easeInCubic(outP)),
      wordmarkOffsetY: (1 - easeOutCubic(wordP)) * 10,
      energySweep: clamp01((t - 450) / 750),
      energyIntensity: t >= 450 && t <= 1300 ? Math.sin(clamp01((t - 450) / 850) * Math.PI) * 0.65 : 0,
      zoomProgress: 0,
      zoomScale: 1,
      tunnelStrength: 0,
      orbOpacity: 0,
      orbScale: 1,
      orbFormation: 0,
      orbPulse: 0,
      greetingActive: t >= 600 && t < 1650,
      homeTransition: easeInOutCubic(outP),
      overlayOpacity: 1 - easeInOutCubic(outP),
    };
  }

  // Full 7-scene cinematic timeline
  const t = Math.max(0, Math.min(CINEMATIC_TOTAL_MS, rawElapsedMs));
  const B = SCENE_BOUNDS_MS;

  let scene: 1 | 2 | 3 | 4 | 5 | 6 | 7 = 1;
  if (t >= B.s6End) scene = 7;
  else if (t >= B.s5End) scene = 6;
  else if (t >= B.s4End) scene = 5;
  else if (t >= B.s3End) scene = 4;
  else if (t >= B.s2End) scene = 3;
  else if (t >= B.s1End) scene = 2;

  const ambientGlow =
    t < B.s1End
      ? 0.2 + 0.55 * easeOutCubic(t / B.s1End)
      : t < B.s6End
        ? 0.75 + 0.25 * Math.sin((t - B.s1End) * 0.0018)
        : 0.75 * (1 - easeInOutCubic((t - B.s6End) / (B.s7End - B.s6End)));

  // Scene 2: A-symbol popup at 350ms, wordmark +150ms later (500ms)
  const logoInP = clamp01((t - B.s1End) / 680);
  const wordmarkInP = clamp01((t - (B.s1End + 150)) / 560);
  const wordmarkFadeOut = clamp01((t - B.s3End) / 340);

  // Scene 3: Energy sweep 1250 -> 2050ms
  const energySweep = clamp01((t - B.s2End) / (B.s3End - B.s2End));
  const energyIntensity =
    t >= B.s2End && t < B.s4End
      ? t < B.s3End
        ? Math.sin(energySweep * Math.PI) * 0.92 + 0.12
        : 0.45 * (1 - clamp01((t - B.s3End) / 420))
      : 0;

  // Scene 4: Camera zoom into central opening of A (2050 -> 2950ms)
  const zoomProgress = clamp01((t - B.s3End) / (B.s4End - B.s3End));
  const easedZoom = easeInCubic(zoomProgress);
  const zoomScale = 1 + easedZoom * 7.8;
  const logoZoomFade = t < B.s3End ? 1 : 1 - easeInOutCubic(clamp01((zoomProgress - 0.38) / 0.62));
  const tunnelStrength =
    t >= B.s3End && t < B.s5End
      ? t < B.s4End
        ? Math.sin(zoomProgress * Math.PI)
        : (1 - clamp01((t - B.s4End) / 480)) * 0.65
      : 0;

  // Scene 5: Orb formation (2950 -> 3750ms)
  const orbFormP = clamp01((t - (B.s4End - 180)) / (B.s5End - (B.s4End - 180)));
  const orbPulseWindow = clamp01((t - (B.s5End - 260)) / 520);
  const orbPulse = t >= B.s5End - 260 && t <= B.s5End + 260 ? Math.sin(orbPulseWindow * Math.PI) : 0;

  // Scene 6: Personal voice greeting (3750 -> 6200ms)
  const greetingActive = t >= B.s5End && t < B.s6End;

  // Scene 7: Seamless home transition (6200 -> 7000ms)
  const homeTransition = easeInOutCubic(clamp01((t - B.s6End) / (B.s7End - B.s6End)));

  const orbOpacity =
    t < B.s4End - 180
      ? 0
      : t < B.s6End
        ? easeOutCubic(clamp01((t - (B.s4End - 180)) / 460))
        : 1 - homeTransition;

  const orbScale =
    t < B.s6End
      ? 0.42 + 0.58 * easeOutCubic(orbFormP)
      : 1 - homeTransition * 0.42;

  return {
    scene,
    totalMs: CINEMATIC_TOTAL_MS,
    elapsedMs: t,
    overallProgress: clamp01(t / CINEMATIC_TOTAL_MS),
    done: t >= CINEMATIC_TOTAL_MS,
    ambientGlow,
    logoOpacity: easeOutCubic(logoInP) * logoZoomFade,
    logoScale: logoSpringScale(logoInP) * zoomScale,
    wordmarkOpacity: easeOutCubic(wordmarkInP) * (1 - easeInCubic(wordmarkFadeOut)),
    wordmarkOffsetY: (1 - easeOutCubic(wordmarkInP)) * 12,
    energySweep,
    energyIntensity,
    zoomProgress,
    zoomScale,
    tunnelStrength,
    orbOpacity,
    orbScale,
    orbFormation: easeOutCubic(orbFormP),
    orbPulse,
    greetingActive,
    homeTransition,
    overlayOpacity: 1 - easeInOutCubic(clamp01((t - (B.s6End + 120)) / (B.s7End - (B.s6End + 120)))),
  };
}

export interface StartupPalette {
  cyan: string;
  blue: string;
  violet: string;
  themePrimary: string;
  themeSecondary: string;
  themeEnergy: string;
}

export const OFFICIAL_AVEYLO_PALETTE = {
  cyan: '#00F0FF',
  blue: '#2D7BFF',
  violet: '#8B3DFF',
} as const;

const THEME_ACCENT_MAP: Record<AccentTone, { primary: string; secondary: string; energy: string }> = {
  crimson: { primary: '#FF3030', secondary: '#A30D18', energy: '#FF6A35' },
  solar: { primary: '#FF6A35', secondary: '#B8330D', energy: '#FFB020' },
  blood: { primary: '#D91E2A', secondary: '#6E0710', energy: '#FF4545' },
  ghost: { primary: '#E5E5E5', secondary: '#525252', energy: '#A3B8CC' },
  sakura: { primary: '#FF6BA0', secondary: '#C2386E', energy: '#FFA6C9' },
  botanical: { primary: '#10B981', secondary: '#0F766E', energy: '#34D399' },
  diner: { primary: '#F59E0B', secondary: '#D9480F', energy: '#FCD34D' },
  ultron: { primary: '#FF2424', secondary: '#6E0D14', energy: '#FF5E3A' },
  teal: { primary: '#14B8A6', secondary: '#0F766E', energy: '#2DD4BF' },
  cyan: { primary: '#00E5FF', secondary: '#0284C7', energy: '#38BDF8' },
  ice: { primary: '#7DD3FC', secondary: '#0369A1', energy: '#E0F2FE' },
};

export function getStartupOrbPalette(
  accentTone: AccentTone,
  interfaceMode: AppInterfaceMode,
  colorMode: StartupColorMode
): StartupPalette {
  if (colorMode === 'official') {
    return {
      ...OFFICIAL_AVEYLO_PALETTE,
      themePrimary: OFFICIAL_AVEYLO_PALETTE.cyan,
      themeSecondary: OFFICIAL_AVEYLO_PALETTE.blue,
      themeEnergy: OFFICIAL_AVEYLO_PALETTE.violet,
    };
  }

  if (interfaceMode === 'beast') {
    return {
      ...OFFICIAL_AVEYLO_PALETTE,
      themePrimary: '#FF2038',
      themeSecondary: '#7A0B18',
      themeEnergy: '#FF6A35',
    };
  }

  if (interfaceMode === 'sentinel') {
    return {
      ...OFFICIAL_AVEYLO_PALETTE,
      themePrimary: '#FF2A3A',
      themeSecondary: '#00E5FF',
      themeEnergy: '#FF7043',
    };
  }

  const mapped = THEME_ACCENT_MAP[accentTone] ?? THEME_ACCENT_MAP.crimson;
  return {
    ...OFFICIAL_AVEYLO_PALETTE,
    themePrimary: mapped.primary,
    themeSecondary: mapped.secondary,
    themeEnergy: mapped.energy,
  };
}

/**
 * Phrase-aligned audio amplitude envelope for "Welcome, Sir. [pause] How can I help you?"
 * Used when Android TTS or SpeechSynthesis plays (no raw PCM analyser access).
 */
export function getGreetingEnvelopeAmplitude(speechElapsedMs: number): number {
  const t = speechElapsedMs;
  if (t < 0 || t > 2650) return 0;

  // "Welcome" (0 - 480ms): gentle smooth expand
  if (t < 480) {
    const p = t / 480;
    const base = Math.sin(p * Math.PI);
    const syll = 0.72 + 0.28 * Math.sin(p * Math.PI * 2);
    return clamp01(base * syll * 0.74);
  }
  // short comma dip (480 - 560ms)
  if (t < 560) {
    return 0.08;
  }
  // "Sir" (560 - 860ms): subtle confident pulse
  if (t < 860) {
    const p = (t - 560) / 300;
    return clamp01(Math.sin(p * Math.PI) * 0.68);
  }
  // Natural pause (860 - 1180ms): calm breathing
  if (t < 1180) {
    const p = (t - 860) / 320;
    return 0.06 + 0.04 * Math.sin(p * Math.PI * 2);
  }
  // "How can I help you?" (1180 - 2360ms): dynamic layered waves
  if (t < 2360) {
    const p = (t - 1180) / 1180;
    const env = Math.sin(p * Math.PI);
    const wave1 = Math.abs(Math.sin(p * Math.PI * 5.0));
    const wave2 = 0.5 + 0.5 * Math.sin(p * Math.PI * 9.0 + 0.7);
    return clamp01(env * (0.38 + 0.42 * wave1 + 0.2 * wave2) * 0.92);
  }
  // Soft tail settle (2360 - 2650ms)
  const tail = 1 - (t - 2360) / 290;
  return clamp01(tail * 0.22);
}

export function getParticleBudget(
  quality: StartupParticleQuality,
  viewportWidth: number,
  isLowMemory: boolean
): number {
  const small = viewportWidth < 520;
  switch (quality) {
    case 'low':
      return small ? 42 : 58;
    case 'balanced':
      return small ? 84 : 112;
    case 'high':
      return small ? 136 : 196;
    case 'adaptive':
    default:
      if (isLowMemory) return small ? 48 : 64;
      return small ? 88 : 132;
  }
}

export function getTodayDateKey(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

const SESSION_PLAYED_KEY = 'aveylo_startup_played_session_v1';
const LAST_LAUNCH_DATE_KEY = 'aveylo_startup_last_date_v1';

let memoryPlayedThisSession = false;

export function hasStartupPlayedThisSession(): boolean {
  if (memoryPlayedThisSession) return true;
  try {
    return window.sessionStorage.getItem(SESSION_PLAYED_KEY) === '1';
  } catch {
    return false;
  }
}

export function markStartupPlayedThisSession(): void {
  memoryPlayedThisSession = true;
  try {
    window.sessionStorage.setItem(SESSION_PLAYED_KEY, '1');
  } catch {
    // ignore storage errors
  }
}

export function getLastStartupDate(): string | null {
  try {
    return window.localStorage.getItem(LAST_LAUNCH_DATE_KEY);
  } catch {
    return null;
  }
}

export function markStartupDate(dateKey: string = getTodayDateKey()): void {
  try {
    window.localStorage.setItem(LAST_LAUNCH_DATE_KEY, dateKey);
  } catch {
    // ignore storage errors
  }
}
