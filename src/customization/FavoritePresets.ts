import type { CustomizationSnapshot, FavoritePreset } from './CustomizationTypes';

const PRESETS_STORAGE_KEY = 'aveylo_favorite_presets_v1';

export const BUILTIN_PRESETS: FavoritePreset[] = [
  {
    id: 'builtin-aveylo-default',
    name: 'Aveylo Signature',
    createdAt: 0,
    snapshot: {
      interfaceMode: 'classic',
      accentTone: 'ultron',
      voice: 'Leda',
      voiceStyle: 'cute_warm',
      speechRate: 1.0,
      personality: 'gf',
      preferredLanguage: 'hinglish',
      selectedHologram: 'sentinel_humanoid',
      typographySlots: {
        primary: 'system_default',
        heading: 'les_coteaux',
        body: 'system_default',
        chat: 'system_default',
        button: 'original_moshi',
        brand: 'ut_breado_sans',
        signature: 'ut_breado_script',
        hud: 'openultron_hud',
      },
      typographyScale: 1.0,
    },
  },
  {
    id: 'builtin-beast-hud',
    name: 'Ultron Beast HUD',
    createdAt: 0,
    snapshot: {
      interfaceMode: 'beast',
      accentTone: 'crimson',
      voice: 'Kore',
      voiceStyle: 'default',
      speechRate: 1.05,
      personality: 'professional',
      preferredLanguage: 'en',
      selectedHologram: 'openultron_orb',
      typographySlots: {
        primary: 'system_default',
        heading: 'openultron_hud',
        body: 'system_default',
        chat: 'system_default',
        button: 'openultron_hud',
        brand: 'ut_breado_sans',
        signature: 'ut_breado_script',
        hud: 'openultron_hud',
      },
      typographyScale: 1.0,
    },
  },
  {
    id: 'builtin-sakura-cozy',
    name: 'Sakura Study',
    createdAt: 0,
    snapshot: {
      interfaceMode: 'classic',
      accentTone: 'sakura',
      voice: 'Achernar',
      voiceStyle: 'cute_warm',
      speechRate: 0.95,
      personality: 'assistant',
      preferredLanguage: 'hinglish',
      selectedHologram: 'moshi_reactor',
      typographySlots: {
        primary: 'system_default',
        heading: 'les_coteaux',
        body: 'system_default',
        chat: 'system_default',
        button: 'original_moshi',
        brand: 'ut_breado_sans',
        signature: 'ut_breado_script',
        hud: 'openultron_hud',
      },
      typographyScale: 1.0,
    },
  },
];

/**
 * Loads user presets (never stores API keys or credentials).
 */
export function loadFavoritePresets(): FavoritePreset[] {
  try {
    const raw = window.localStorage.getItem(PRESETS_STORAGE_KEY);
    if (!raw) return [...BUILTIN_PRESETS];
    const parsed = JSON.parse(raw) as FavoritePreset[];
    if (!Array.isArray(parsed)) return [...BUILTIN_PRESETS];
    const userPresets = parsed.filter(
      (p) => p && typeof p.id === 'string' && typeof p.name === 'string' && p.snapshot
    );
    return [...BUILTIN_PRESETS, ...userPresets.slice(0, 12)];
  } catch {
    return [...BUILTIN_PRESETS];
  }
}

export function saveUserPreset(name: string, snapshot: CustomizationSnapshot): FavoritePreset[] {
  const cleanName = name.trim().slice(0, 36);
  if (!cleanName) return loadFavoritePresets();
  const current = loadFavoritePresets().filter((p) => !p.id.startsWith('builtin-'));
  const entry: FavoritePreset = {
    id: `preset-${Date.now()}`,
    name: cleanName,
    createdAt: Date.now(),
    snapshot: {
      interfaceMode: snapshot.interfaceMode,
      accentTone: snapshot.accentTone,
      voice: snapshot.voice,
      voiceStyle: snapshot.voiceStyle,
      speechRate: snapshot.speechRate,
      personality: snapshot.personality,
      preferredLanguage: snapshot.preferredLanguage,
      selectedHologram: snapshot.selectedHologram,
      typographySlots: { ...snapshot.typography.slots },
      typographyScale: snapshot.typography.sizeScale,
    },
  };
  const nextUser = [...current.filter((p) => p.name.toLowerCase() !== cleanName.toLowerCase()), entry].slice(-12);
  try {
    window.localStorage.setItem(PRESETS_STORAGE_KEY, JSON.stringify(nextUser));
  } catch {
    // ignore storage quota errors
  }
  return [...BUILTIN_PRESETS, ...nextUser];
}

export function deleteFavoritePreset(id: string): FavoritePreset[] {
  if (id.startsWith('builtin-')) return loadFavoritePresets();
  const current = loadFavoritePresets().filter((p) => !p.id.startsWith('builtin-') && p.id !== id);
  try {
    window.localStorage.setItem(PRESETS_STORAGE_KEY, JSON.stringify(current));
  } catch {
    // ignore
  }
  return [...BUILTIN_PRESETS, ...current];
}

export function findPresetByName(presets: FavoritePreset[], query: string): FavoritePreset | null {
  const q = query.trim().toLowerCase();
  if (!q) return null;
  return (
    presets.find((p) => p.name.toLowerCase() === q) ??
    presets.find((p) => p.name.toLowerCase().includes(q)) ??
    null
  );
}
