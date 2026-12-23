import type { AccentTone, CharacterState, ReactorVisualState } from '../types/moshi';

export interface CharacterStateTheme {
  label: string;
  subtitle: string;
  accentHex: string;
  glowClass: string;
  ringBorderClass: string;
  textClass: string;
}

export const CHARACTER_STATE_META: Record<CharacterState, CharacterStateTheme> = {
  IDLE: {
    label: 'STANDBY',
    subtitle: 'Core armed — speak to Aveylo',
    accentHex: '#FF3030',
    glowClass: 'from-red-600/20 via-red-950/15 to-transparent',
    ringBorderClass: 'border-red-500/40',
    textClass: 'text-[#FF3030]',
  },
  LISTENING: {
    label: 'LISTENING',
    subtitle: 'Capturing live voice input',
    accentHex: '#FF6A35',
    glowClass: 'from-orange-500/30 via-red-700/15 to-transparent',
    ringBorderClass: 'border-[#FF6A35]/80',
    textClass: 'text-[#FF6A35]',
  },
  THINKING: {
    label: 'PROCESSING',
    subtitle: 'Synthesizing response',
    accentHex: '#FF3030',
    glowClass: 'from-red-500/35 via-red-900/20 to-transparent',
    ringBorderClass: 'border-[#FF3030]/80',
    textClass: 'text-[#FF4D4D]',
  },
  SPEAKING: {
    label: 'TRANSMITTING',
    subtitle: 'Live audio output active',
    accentHex: '#FF6A35',
    glowClass: 'from-[#FF3030]/35 via-[#FF6A35]/15 to-transparent',
    ringBorderClass: 'border-[#FF6A35]/75',
    textClass: 'text-[#FF7849]',
  },
  SLEEPING: {
    label: 'DORMANT',
    subtitle: 'Low power state — tap core to wake',
    accentHex: '#5A1B1E',
    glowClass: 'from-red-950/20 via-black/10 to-transparent',
    ringBorderClass: 'border-red-900/40',
    textClass: 'text-[#8C6A6A]',
  },
  OFFLINE: {
    label: 'OFFLINE',
    subtitle: 'No uplink detected',
    accentHex: '#A30D18',
    glowClass: 'from-red-900/25 via-black/15 to-transparent',
    ringBorderClass: 'border-[#A30D18]/70',
    textClass: 'text-[#FF8C66]',
  },
};

export const REACTOR_STATE_META: Record<
  ReactorVisualState,
  { label: string; colorHex: string; textClass: string }
> = {
  IDLE: { label: 'STANDBY', colorHex: '#FF3030', textClass: 'text-[#FF3030]' },
  LISTENING: { label: 'LISTENING', colorHex: '#FF6A35', textClass: 'text-[#FF6A35]' },
  THINKING: { label: 'PROCESSING', colorHex: '#FF3030', textClass: 'text-[#FF4D4D]' },
  SPEAKING: { label: 'SPEAKING', colorHex: '#FF6A35', textClass: 'text-[#FF7849]' },
  EXECUTING: { label: 'EXECUTING', colorHex: '#FF5722', textClass: 'text-[#FF6A35]' },
  ERROR: { label: 'ALERT', colorHex: '#FF9933', textClass: 'text-amber-400' },
  SLEEPING: { label: 'DORMANT', colorHex: '#5A1B1E', textClass: 'text-[var(--moshi-muted)]' },
  OFFLINE: { label: 'OFFLINE', colorHex: '#A30D18', textClass: 'text-[#CC4444]' },
};

export interface AccentToneStyle {
  name: string;
  scheme: 'light' | 'dark';
  bgHex: string;
  primaryHex: string;
  secondaryHex: string;
  energyHex: string;
  primaryText: string;
  primaryBg: string;
  primaryBorder: string;
  ringColor: string;
}

export const ACCENT_TONE_STYLES: Record<AccentTone, AccentToneStyle> = {
  sakura: {
    name: 'Sakura Petals',
    scheme: 'light',
    bgHex: '#EBA8BF',
    primaryHex: '#E11D64',
    secondaryHex: '#C2386E',
    energyHex: '#FF85B3',
    primaryText: 'text-[var(--moshi-accent)]',
    primaryBg: 'bg-[var(--moshi-accent)]',
    primaryBorder: 'border-[var(--moshi-accent)]/45',
    ringColor: 'focus-visible:ring-[var(--moshi-accent)]',
  },
  botanical: {
    name: 'Emerald Leaf',
    scheme: 'light',
    bgHex: '#BFE4D3',
    primaryHex: '#059669',
    secondaryHex: '#0F766E',
    energyHex: '#34D399',
    primaryText: 'text-[var(--moshi-accent)]',
    primaryBg: 'bg-[var(--moshi-accent)]',
    primaryBorder: 'border-[var(--moshi-accent)]/45',
    ringColor: 'focus-visible:ring-[var(--moshi-accent)]',
  },
  diner: {
    name: 'Golden Feast',
    scheme: 'light',
    bgHex: '#F9D976',
    primaryHex: '#D9480F',
    secondaryHex: '#D97706',
    energyHex: '#F59E0B',
    primaryText: 'text-[var(--moshi-accent)]',
    primaryBg: 'bg-[var(--moshi-accent)]',
    primaryBorder: 'border-[var(--moshi-accent)]/45',
    ringColor: 'focus-visible:ring-[var(--moshi-accent)]',
  },
  ultron: {
    name: 'Ultron Prime',
    scheme: 'dark',
    bgHex: '#0C0E13',
    primaryHex: '#FF2424',
    secondaryHex: '#6E0D14',
    energyHex: '#FF5E3A',
    primaryText: 'text-[var(--moshi-accent)]',
    primaryBg: 'bg-[var(--moshi-accent)]',
    primaryBorder: 'border-[var(--moshi-accent)]/45',
    ringColor: 'focus-visible:ring-[var(--moshi-accent)]',
  },
  crimson: {
    name: 'Crimson Core',
    scheme: 'dark',
    bgHex: '#030303',
    primaryHex: '#FF3030',
    secondaryHex: '#A30D18',
    energyHex: '#FF6A35',
    primaryText: 'text-[var(--moshi-accent)]',
    primaryBg: 'bg-[var(--moshi-accent)]',
    primaryBorder: 'border-[var(--moshi-accent)]/45',
    ringColor: 'focus-visible:ring-[var(--moshi-accent)]',
  },
  solar: {
    name: 'Solar Ember',
    scheme: 'dark',
    bgHex: '#090503',
    primaryHex: '#FF6A35',
    secondaryHex: '#B8330D',
    energyHex: '#FFB020',
    primaryText: 'text-[var(--moshi-accent)]',
    primaryBg: 'bg-[var(--moshi-accent)]',
    primaryBorder: 'border-[var(--moshi-accent)]/45',
    ringColor: 'focus-visible:ring-[var(--moshi-accent)]',
  },
  blood: {
    name: 'Dark Scarlet',
    scheme: 'dark',
    bgHex: '#060203',
    primaryHex: '#D91E2A',
    secondaryHex: '#6E0710',
    energyHex: '#FF4545',
    primaryText: 'text-[var(--moshi-accent)]',
    primaryBg: 'bg-[var(--moshi-accent)]',
    primaryBorder: 'border-[var(--moshi-accent)]/45',
    ringColor: 'focus-visible:ring-[var(--moshi-accent)]',
  },
  ghost: {
    name: 'Titanium Mono',
    scheme: 'dark',
    bgHex: '#08080A',
    primaryHex: '#E5E5E5',
    secondaryHex: '#525252',
    energyHex: '#FFFFFF',
    primaryText: 'text-[var(--moshi-accent)]',
    primaryBg: 'bg-[var(--moshi-accent)]',
    primaryBorder: 'border-[var(--moshi-accent)]/45',
    ringColor: 'focus-visible:ring-[var(--moshi-accent)]',
  },
  teal: {
    name: 'Ultron Prime',
    scheme: 'dark',
    bgHex: '#0C0E13',
    primaryHex: '#FF2424',
    secondaryHex: '#6E0D14',
    energyHex: '#FF5E3A',
    primaryText: 'text-[var(--moshi-accent)]',
    primaryBg: 'bg-[var(--moshi-accent)]',
    primaryBorder: 'border-[var(--moshi-accent)]/45',
    ringColor: 'focus-visible:ring-[var(--moshi-accent)]',
  },
  cyan: {
    name: 'Ultron Prime',
    scheme: 'dark',
    bgHex: '#0C0E13',
    primaryHex: '#FF2424',
    secondaryHex: '#6E0D14',
    energyHex: '#FF5E3A',
    primaryText: 'text-[var(--moshi-accent)]',
    primaryBg: 'bg-[var(--moshi-accent)]',
    primaryBorder: 'border-[var(--moshi-accent)]/45',
    ringColor: 'focus-visible:ring-[var(--moshi-accent)]',
  },
  ice: {
    name: 'Ultron Prime',
    scheme: 'dark',
    bgHex: '#0C0E13',
    primaryHex: '#FF2424',
    secondaryHex: '#6E0D14',
    energyHex: '#FF5E3A',
    primaryText: 'text-[var(--moshi-accent)]',
    primaryBg: 'bg-[var(--moshi-accent)]',
    primaryBorder: 'border-[var(--moshi-accent)]/45',
    ringColor: 'focus-visible:ring-[var(--moshi-accent)]',
  },
};

export function applyThemeCssVars(tone: AccentTone): void {
  if (typeof document === 'undefined') return;
  const style = ACCENT_TONE_STYLES[tone] ?? ACCENT_TONE_STYLES.ultron;
  const root = document.documentElement;
  root.dataset.moshiTheme = tone;
  root.dataset.moshiScheme = style.scheme;
  root.style.setProperty('--moshi-bg', style.bgHex);
  root.style.setProperty('--moshi-accent', style.primaryHex);
  root.style.setProperty('--moshi-accent-rgb', hexToRgbTuple(style.primaryHex));
  root.style.setProperty('--moshi-secondary', style.secondaryHex);
  root.style.setProperty('--moshi-secondary-rgb', hexToRgbTuple(style.secondaryHex));
  root.style.setProperty('--moshi-energy', style.energyHex);
  root.style.setProperty('--moshi-energy-rgb', hexToRgbTuple(style.energyHex));
}

export function hexToRgbTuple(hex: string): string {
  const clean = hex.replace('#', '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean;
  const num = parseInt(full, 16);
  const r = (num >> 16) & 255;
  const g = (num >> 8) & 255;
  const b = num & 255;
  return `${r}, ${g}, ${b}`;
}

export * from './aveyloTheme';

import { AVEYLO_SURFACE_CARD, AVEYLO_SURFACE_PANEL } from './aveyloTheme';

export const MOSHI_GLASS_PANEL = AVEYLO_SURFACE_PANEL;

export const MOSHI_GLASS_SUBTLE = AVEYLO_SURFACE_CARD;
