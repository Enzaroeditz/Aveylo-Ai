/**
 * Unified Aveylo Global Design System & Core Theme Tokens.
 * Serves as the single visual source of truth across Core, Voice, Memory, Agent, and Configure.
 */

export const AVEYLO_CORE_BACKGROUND_HEX = '#0C0E13';

/** Crisp smoked-glass panel surface matching Aveylo Core (no heavy nested blur smearing). */
export const AVEYLO_SURFACE_PANEL = 'moshi-glass rounded-2xl';

/** Secondary card surface inside panels, using crisp translucent rim & clean contrast. */
export const AVEYLO_SURFACE_CARD = 'moshi-glass-subtle rounded-xl';

/** Elevated chrome bar / dock / floating overlay surface from Aveylo Core. */
export const AVEYLO_SURFACE_CHROME = 'moshi-glass-chrome rounded-2xl';

/** Accent-highlighted interactive surface (active tabs, selected states, confirmations). */
export const AVEYLO_SURFACE_ACCENT = 'moshi-glass-accent rounded-xl';

/** Unified form input / select / textarea surface. */
export const AVEYLO_INPUT_SURFACE = 'moshi-glass-input rounded-xl';

/** Unified primary call-to-action button style. */
export const AVEYLO_PRIMARY_CTA = 'moshi-primary-cta';

/** Unified label style for section headers and compact metadata (legible, sharp, no blur). */
export const AVEYLO_EYEBROW_TEXT =
  'text-[11px] tracking-[0.16em] uppercase text-[var(--moshi-accent)]';

export const AVEYLO_SECTION_TITLE =
  'text-xs tracking-[0.16em] uppercase text-[var(--moshi-accent)]';

export const AVEYLO_META_LABEL =
  'text-[10px] tracking-[0.12em] uppercase text-[var(--moshi-muted)]';

/** Base font stack shared across the entire Aveylo UI (custom bundled font + crisp geometric/Indic fallbacks). */
export const AVEYLO_CUSTOM_FONT_STACK =
  '"UT Breado Sans Demo", "Rajdhani", "Noto Sans Devanagari", "Noto Sans Bengali", system-ui, -apple-system, sans-serif, "Apple Color Emoji", "Segoe UI Emoji"';

/** Expressive signature mark stack (used strictly for the Aveylo developer signature). */
export const AVEYLO_SIGNATURE_FONT_STACK =
  '"UT Breado Script Demo", cursive, "UT Breado Sans Demo", system-ui, sans-serif';
