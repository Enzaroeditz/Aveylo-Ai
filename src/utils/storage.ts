import {
  MODEL_OPTIONS,
  OUTFIT_OPTIONS,
  VOICE_OPTIONS,
  type AccentTone,
  type CharacterViewMode,
  type ModelOption,
  type MoshiSettings,
  type OrbIntensity,
  type OutfitId,
  type PersonalityMode,
  type PreferredLanguage,
  type PrimeContact,
  type ResponseLength,
  type VoiceName,
  type VoiceStyle,
} from '../types/moshi';

const MOSHI_STORAGE_KEY = 'moshi_prefs';
const LEGACY_MYRA_STORAGE_KEY = 'myra_prefs';

const VALID_MODELS = new Set<ModelOption>(MODEL_OPTIONS.map((m) => m.value));
const VALID_VOICES = new Set<VoiceName>(VOICE_OPTIONS.map((v) => v.value));
const VALID_VOICE_STYLES = new Set<VoiceStyle>([
  'default',
  'cute_warm',
  'japanese_girl',
  'vtuber',
]);
const VALID_PERSONALITIES = new Set<PersonalityMode>([
  'gf',
  'professional',
  'assistant',
]);
const VALID_ACCENTS = new Set<AccentTone>([
  'sakura',
  'botanical',
  'diner',
  'ultron',
  'crimson',
  'solar',
  'blood',
  'ghost',
  'teal',
  'cyan',
  'ice',
]);
const VALID_OUTFITS = new Set<OutfitId>(OUTFIT_OPTIONS.map((o) => o.value));
const VALID_CHARACTER_VIEWS = new Set<CharacterViewMode>(['full3d', 'portrait']);
const VALID_LENGTHS = new Set<ResponseLength>(['concise', 'balanced', 'detailed']);
const VALID_LANGUAGES = new Set<PreferredLanguage>(['en', 'hi', 'hinglish', 'bn']);
const VALID_INTENSITIES = new Set<OrbIntensity>([
  'calm',
  'balanced',
  'energetic',
  'overdrive',
]);

export const DEFAULT_SETTINGS: MoshiSettings = {
  userName: 'Sir',
  modelOption: 'native_audio',
  voice: 'Leda',
  voiceStyle: 'vtuber',
  personality: 'gf',
  primeContacts: [],
  wakeWordEnabled: false,
  overlayEnabled: false,
  accentTone: 'ultron',
  reducedMotion: false,
  speechRate: 1.0,
  responseLength: 'concise',
  preferredLanguage: 'hinglish',
  orbIntensity: 'balanced',
  soundEffects: true,
  zenMode: false,
  outfit: 'casual',
  characterView: 'full3d',
};

export interface StorageLoadResult {
  settings: MoshiSettings;
  migratedFromLegacy: boolean;
}

function sanitizeContacts(raw: unknown): PrimeContact[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const clean: PrimeContact[] = [];

  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const record = item as Partial<PrimeContact>;
    const name = typeof record.name === 'string' ? record.name.trim() : '';
    const number = typeof record.number === 'string' ? record.number.trim() : '';
    if (!name || !number) continue;

    const dedupeKey = `${name.toLowerCase()}::${number.replace(/\s+/g, '')}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    clean.push({
      id:
        typeof record.id === 'string' && record.id.trim()
          ? record.id
          : `${Date.now()}-${clean.length}`,
      name,
      number,
    });
  }
  return clean;
}

export function clampSpeechRate(raw: unknown): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) {
    return DEFAULT_SETTINGS.speechRate;
  }
  return Math.round(Math.max(0.7, Math.min(1.4, raw)) * 20) / 20;
}

function normalizeAccentTone(raw: unknown): AccentTone {
  const candidate = raw as AccentTone;
  if (!VALID_ACCENTS.has(candidate)) return DEFAULT_SETTINGS.accentTone;
  // Migrate legacy 1.0 aqua accents to MOSHI 2.0 Crimson Reactor default
  if (candidate === 'teal' || candidate === 'cyan' || candidate === 'ice') {
    return 'crimson';
  }
  return candidate;
}

export function normalizeSettings(raw: unknown): MoshiSettings {
  if (!raw || typeof raw !== 'object') return DEFAULT_SETTINGS;
  const parsed = raw as Partial<MoshiSettings> & Record<string, unknown>;

  const modelOption = VALID_MODELS.has(parsed.modelOption as ModelOption)
    ? (parsed.modelOption as ModelOption)
    : DEFAULT_SETTINGS.modelOption;

  const voice = VALID_VOICES.has(parsed.voice as VoiceName)
    ? (parsed.voice as VoiceName)
    : DEFAULT_SETTINGS.voice;

  const voiceStyle = VALID_VOICE_STYLES.has(parsed.voiceStyle as VoiceStyle)
    ? (parsed.voiceStyle as VoiceStyle)
    : DEFAULT_SETTINGS.voiceStyle;

  const personality = VALID_PERSONALITIES.has(parsed.personality as PersonalityMode)
    ? (parsed.personality as PersonalityMode)
    : DEFAULT_SETTINGS.personality;

  const accentTone = normalizeAccentTone(parsed.accentTone);

  const outfit = VALID_OUTFITS.has(parsed.outfit as OutfitId)
    ? (parsed.outfit as OutfitId)
    : DEFAULT_SETTINGS.outfit;

  const characterView = VALID_CHARACTER_VIEWS.has(
    parsed.characterView as CharacterViewMode
  )
    ? (parsed.characterView as CharacterViewMode)
    : DEFAULT_SETTINGS.characterView;

  const responseLength = VALID_LENGTHS.has(parsed.responseLength as ResponseLength)
    ? (parsed.responseLength as ResponseLength)
    : DEFAULT_SETTINGS.responseLength;

  const preferredLanguage = VALID_LANGUAGES.has(
    parsed.preferredLanguage as PreferredLanguage
  )
    ? (parsed.preferredLanguage as PreferredLanguage)
    : DEFAULT_SETTINGS.preferredLanguage;

  const orbIntensity = VALID_INTENSITIES.has(parsed.orbIntensity as OrbIntensity)
    ? (parsed.orbIntensity as OrbIntensity)
    : DEFAULT_SETTINGS.orbIntensity;

  return {
    userName:
      typeof parsed.userName === 'string' && parsed.userName.trim()
        ? parsed.userName.trim().slice(0, 48)
        : DEFAULT_SETTINGS.userName,
    modelOption,
    voice,
    voiceStyle,
    personality,
    primeContacts: sanitizeContacts(parsed.primeContacts),
    wakeWordEnabled: Boolean(parsed.wakeWordEnabled),
    overlayEnabled: Boolean(parsed.overlayEnabled),
    accentTone,
    reducedMotion: Boolean(parsed.reducedMotion),
    speechRate: clampSpeechRate(parsed.speechRate),
    responseLength,
    preferredLanguage,
    orbIntensity,
    soundEffects:
      parsed.soundEffects === undefined
        ? DEFAULT_SETTINGS.soundEffects
        : Boolean(parsed.soundEffects),
    zenMode: Boolean(parsed.zenMode),
    outfit,
    characterView,
  };
}

export function loadSettingsWithMeta(): StorageLoadResult {
  try {
    const moshiRaw = window.localStorage.getItem(MOSHI_STORAGE_KEY);
    if (moshiRaw) {
      const parsed = JSON.parse(moshiRaw) as unknown;
      return {
        settings: normalizeSettings(parsed),
        migratedFromLegacy: false,
      };
    }

    const legacyRaw = window.localStorage.getItem(LEGACY_MYRA_STORAGE_KEY);
    if (legacyRaw) {
      const parsedLegacy = JSON.parse(legacyRaw) as unknown;
      const migrated = normalizeSettings(parsedLegacy);
      try {
        window.localStorage.setItem(MOSHI_STORAGE_KEY, JSON.stringify(migrated));
      } catch {
        // Non-fatal if storage write fails
      }
      return {
        settings: migrated,
        migratedFromLegacy: true,
      };
    }

    return {
      settings: DEFAULT_SETTINGS,
      migratedFromLegacy: false,
    };
  } catch {
    return {
      settings: DEFAULT_SETTINGS,
      migratedFromLegacy: false,
    };
  }
}

export function loadSettings(): MoshiSettings {
  return loadSettingsWithMeta().settings;
}

export function saveSettings(settings: MoshiSettings): void {
  try {
    const normalized = normalizeSettings(settings);
    window.localStorage.setItem(MOSHI_STORAGE_KEY, JSON.stringify(normalized));
  } catch (err) {
    console.error('[MOSHI storage] Failed to persist settings:', err);
  }
}
