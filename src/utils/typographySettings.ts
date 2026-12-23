/**
 * Typography Studio settings & CSS variable engine.
 * Supports independent font assignment across UI slots with Indic/Bengali/emoji fallbacks.
 */

export type FontOptionId =
  | 'original_moshi'
  | 'system_default'
  | 'ut_breado_script'
  | 'ut_breado_sans'
  | 'les_coteaux'
  | 'openultron_hud';

export type FontSlotId =
  | 'primary'
  | 'heading'
  | 'body'
  | 'chat'
  | 'button'
  | 'brand'
  | 'signature'
  | 'hud';

export type TextAlignOption = 'left' | 'center' | 'right';

export interface FontCatalogItem {
  id: FontOptionId;
  label: string;
  familyCss: string;
  shortNote: string;
  licenseNote: string;
  isScriptOrDisplay?: boolean;
}

const FALLBACK_STACK =
  '"Rajdhani", "Noto Sans Devanagari", "Noto Sans Bengali", "Segoe UI", system-ui, -apple-system, sans-serif, "Apple Color Emoji", "Segoe UI Emoji"';

const MONO_FALLBACK_STACK =
  '"Rajdhani", "Noto Sans Devanagari", "Noto Sans Bengali", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';

export const FONT_CATALOG: readonly FontCatalogItem[] = [
  {
    id: 'ut_breado_sans',
    label: 'UT Breado Sans (Aveylo)',
    familyCss: `"UT Breado Sans Demo", ${FALLBACK_STACK}`,
    shortNote: 'Primary unified Aveylo font',
    licenseNote: 'Bundled Aveylo asset',
  },
  {
    id: 'system_default',
    label: 'System Default Font',
    familyCss: `system-ui, -apple-system, ${FALLBACK_STACK}`,
    shortNote: 'Clean OS native fallback',
    licenseNote: 'OS native',
  },
  {
    id: 'original_moshi',
    label: 'Original Moshi Display',
    familyCss: `'Maximum Voltage', 'Rajdhani', ${FALLBACK_STACK}`,
    shortNote: 'Legacy stylized display font',
    licenseNote: 'Bundled legacy asset',
    isScriptOrDisplay: true,
  },
  {
    id: 'ut_breado_script',
    label: 'UT Breado Script',
    familyCss: `"UT Breado Script Demo", cursive, "UT Breado Sans Demo", ${FALLBACK_STACK}`,
    shortNote: 'Developer signature accent',
    licenseNote: 'Bundled Aveylo asset',
    isScriptOrDisplay: true,
  },
  {
    id: 'les_coteaux',
    label: 'Les Coteaux de la Dordogne',
    familyCss: `"Les Coteaux de la Dordogne", Georgia, serif, ${FALLBACK_STACK}`,
    shortNote: 'Editorial script headings',
    licenseNote: 'Free personal use (BlackFridayFont FMF)',
    isScriptOrDisplay: true,
  },
  {
    id: 'openultron_hud',
    label: 'Geometric HUD / Tech',
    familyCss: `'Rajdhani', 'Orbitron', ${MONO_FALLBACK_STACK}`,
    shortNote: 'Crisp numeric & telemetry option',
    licenseNote: 'System / Google Fonts',
  },
] as const;

export const FONT_SLOT_META: readonly {
  id: FontSlotId;
  label: string;
  cssVar: string;
  hint: string;
}[] = [
  { id: 'primary', label: 'Primary Font', cssVar: '--font-primary', hint: 'Global default across app' },
  { id: 'heading', label: 'Headings', cssVar: '--font-heading', hint: 'Titles & section headers' },
  { id: 'body', label: 'Body Text', cssVar: '--font-body', hint: 'Paragraphs & descriptions' },
  { id: 'chat', label: 'Chat Messages', cssVar: '--font-chat', hint: 'Voice & chat transcripts' },
  { id: 'button', label: 'Buttons & Nav', cssVar: '--font-button', hint: 'Controls, forms & dock labels' },
  { id: 'brand', label: 'Brand Name', cssVar: '--font-brand', hint: 'AVEYLO & Aveylo Tech Co.' },
  { id: 'signature', label: 'Dev Signature', cssVar: '--font-signature', hint: 'Aveylo signature mark' },
  { id: 'hud', label: 'HUD / Status / Tech', cssVar: '--font-hud', hint: 'Telemetry, timers & counters' },
] as const;

export interface TypographySettings {
  slots: Record<FontSlotId, FontOptionId>;
  sizeScale: number; // 0.85 .. 1.25
  weight: 400 | 500 | 600 | 700;
  letterSpacingEm: number; // -0.02 .. 0.12
  lineHeight: number; // 1.2 .. 1.8
  alignment: TextAlignOption;
  previewText: string;
}

export const DEFAULT_TYPOGRAPHY_SETTINGS: TypographySettings = {
  slots: {
    primary: 'ut_breado_sans',
    heading: 'ut_breado_sans',
    body: 'ut_breado_sans',
    chat: 'ut_breado_sans',
    button: 'ut_breado_sans',
    brand: 'ut_breado_sans',
    signature: 'ut_breado_script',
    hud: 'ut_breado_sans',
  },
  sizeScale: 1.0,
  weight: 400,
  letterSpacingEm: 0.01,
  lineHeight: 1.48,
  alignment: 'left',
  previewText: 'Hello Surya, how can I help you?',
};

export const TYPOGRAPHY_STORAGE_KEY = 'aveylo_typography_settings_v3';

export function getFontItem(id: FontOptionId): FontCatalogItem {
  return FONT_CATALOG.find((f) => f.id === id) ?? FONT_CATALOG[0];
}

export function loadTypographySettings(): TypographySettings {
  try {
    const raw = window.localStorage.getItem(TYPOGRAPHY_STORAGE_KEY);
    if (!raw) return cloneTypography(DEFAULT_TYPOGRAPHY_SETTINGS);
    const parsed = JSON.parse(raw) as Partial<TypographySettings>;
    const validIds = new Set<FontOptionId>(FONT_CATALOG.map((f) => f.id));
    const slots = { ...DEFAULT_TYPOGRAPHY_SETTINGS.slots };
    if (parsed.slots && typeof parsed.slots === 'object') {
      for (const meta of FONT_SLOT_META) {
        const candidate = parsed.slots[meta.id];
        if (candidate && validIds.has(candidate)) {
          slots[meta.id] = candidate;
        }
      }
    }
    const weight =
      parsed.weight === 500 || parsed.weight === 600 || parsed.weight === 700
        ? parsed.weight
        : 400;
    const alignment: TextAlignOption =
      parsed.alignment === 'center' || parsed.alignment === 'right'
        ? parsed.alignment
        : 'left';
    return {
      slots,
      sizeScale:
        typeof parsed.sizeScale === 'number' && Number.isFinite(parsed.sizeScale)
          ? Math.max(0.85, Math.min(1.25, parsed.sizeScale))
          : 1.0,
      weight,
      letterSpacingEm:
        typeof parsed.letterSpacingEm === 'number' && Number.isFinite(parsed.letterSpacingEm)
          ? Math.max(-0.02, Math.min(0.12, parsed.letterSpacingEm))
          : 0.01,
      lineHeight:
        typeof parsed.lineHeight === 'number' && Number.isFinite(parsed.lineHeight)
          ? Math.max(1.2, Math.min(1.8, parsed.lineHeight))
          : 1.48,
      alignment,
      previewText:
        typeof parsed.previewText === 'string' && parsed.previewText.trim()
          ? parsed.previewText.slice(0, 120)
          : DEFAULT_TYPOGRAPHY_SETTINGS.previewText,
    };
  } catch {
    return cloneTypography(DEFAULT_TYPOGRAPHY_SETTINGS);
  }
}

export function saveTypographySettings(settings: TypographySettings): void {
  try {
    window.localStorage.setItem(TYPOGRAPHY_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // ignore storage quota errors
  }
}

export function cloneTypography(src: TypographySettings): TypographySettings {
  return {
    ...src,
    slots: { ...src.slots },
  };
}

export function applyTypographyCssVars(settings: TypographySettings): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  for (const meta of FONT_SLOT_META) {
    root.style.setProperty(meta.cssVar, getFontItem(settings.slots[meta.id]).familyCss);
  }
  const primaryCss = getFontItem(settings.slots.primary).familyCss;
  const bodyCss = getFontItem(settings.slots.body).familyCss;
  const headingCss = getFontItem(settings.slots.heading).familyCss;
  const hudCss = getFontItem(settings.slots.hud).familyCss;
  // Sync Tailwind @theme aliases dynamically so font-sans, font-display, font-mono, and font-hud stay unified
  root.style.setProperty('--font-sans', bodyCss || primaryCss);
  root.style.setProperty('--font-display', headingCss || primaryCss);
  root.style.setProperty('--font-mono', hudCss || primaryCss);
  root.style.setProperty('--font-scale', settings.sizeScale.toFixed(2));
  root.style.setProperty('--font-weight-base', String(settings.weight));
  root.style.setProperty('--font-tracking-base', `${settings.letterSpacingEm.toFixed(3)}em`);
  root.style.setProperty('--font-leading-base', settings.lineHeight.toFixed(2));
  root.style.setProperty('--font-align-base', settings.alignment);
  root.style.fontSize = `${Math.round(settings.sizeScale * 16 * 100) / 100}px`;
}
