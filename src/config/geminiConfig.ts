/**
 * Centralized Google Gemini configuration manager for Aveylo AI.
 * Single source of truth for verified Brain (text/reasoning) and Live (real-time audio)
 * models, role compatibility validation, and safe diagnostic redaction.
 */

export interface GeminiModelOption {
  id: string;
  label: string;
  description: string;
  role: 'brain' | 'live';
  verified: boolean;
}

export interface GeminiModelConfig {
  brainModel: string;
  liveModel: string;
  lastRefreshedAt?: string;
}

export const DEFAULT_BRAIN_MODEL = 'gemini-2.5-flash';
export const DEFAULT_LIVE_MODEL = 'models/gemini-2.5-flash-native-audio-preview-12-2025';

export const VERIFIED_BRAIN_MODELS: GeminiModelOption[] = [
  {
    id: 'gemini-2.5-flash',
    label: 'Gemini 2.5 Flash',
    description: 'Recommended — fast reasoning, chat, agent, and memory.',
    role: 'brain',
    verified: true,
  },
  {
    id: 'gemini-2.5-pro',
    label: 'Gemini 2.5 Pro',
    description: 'Deep reasoning and complex multi-step tasks.',
    role: 'brain',
    verified: true,
  },
  {
    id: 'gemini-2.5-flash-lite',
    label: 'Gemini 2.5 Flash-Lite',
    description: 'Lowest-latency lightweight text responses.',
    role: 'brain',
    verified: true,
  },
  {
    id: 'gemini-2.0-flash',
    label: 'Gemini 2.0 Flash',
    description: 'Broad compatibility fallback text model.',
    role: 'brain',
    verified: true,
  },
];

export const VERIFIED_LIVE_MODELS: GeminiModelOption[] = [
  {
    id: 'models/gemini-2.5-flash-native-audio-preview-12-2025',
    label: 'Gemini 2.5 Flash Native Audio (Dec 2025)',
    description: 'Recommended — bidirectional real-time voice & interruption.',
    role: 'live',
    verified: true,
  },
  {
    id: 'models/gemini-2.5-flash-native-audio-preview-09-2025',
    label: 'Gemini 2.5 Flash Native Audio (Sep 2025)',
    description: 'Alternative native audio Live API model.',
    role: 'live',
    verified: true,
  },
  {
    id: 'models/gemini-2.5-flash-native-audio-latest',
    label: 'Gemini 2.5 Flash Native Audio (Latest)',
    description: 'Latest rolling native audio Live API alias.',
    role: 'live',
    verified: true,
  },
];

export const GEMINI_CONFIG_STORAGE_KEY = 'aveylo.gemini.modelConfig.v1';
export const GEMINI_MODELS_CACHE_KEY = 'aveylo.gemini.modelsCache.v1';

/**
 * Strip optional leading `models/` prefix for loose comparison while preserving canonical form.
 */
export function stripModelPrefix(modelId: string): string {
  return modelId.trim().replace(/^models\//i, '');
}

/**
 * Ensure Live API model IDs include the canonical `models/` prefix required by BidiGenerateContent.
 */
export function normalizeLiveModelId(modelId: string): string {
  const clean = stripModelPrefix(modelId);
  if (!clean) return DEFAULT_LIVE_MODEL;
  return `models/${clean}`;
}

/**
 * Brain model IDs for REST `generateContent` omit the `models/` prefix.
 */
export function normalizeBrainModelId(modelId: string): string {
  const clean = stripModelPrefix(modelId);
  if (!clean) return DEFAULT_BRAIN_MODEL;
  return clean;
}

const EXCLUDED_TEXT_SUBSTRINGS = [
  'embedding',
  'aqa',
  'imagen',
  'veo',
  'lyria',
  'tts',
  'native-audio',
  'whisper',
  'medlm',
  'robotics',
  'computer-use',
];

const LIVE_AUDIO_MARKERS = ['native-audio', 'live', 'bidi'];

/**
 * Strictly reject non-Gemini, audio-only, embedding, or legacy placeholder IDs as Brain models.
 */
export function isValidBrainModelId(modelId: string): boolean {
  const lower = stripModelPrefix(modelId).toLowerCase();
  if (!lower.startsWith('gemini-')) return false;
  if (lower.includes('gemini-4-') || lower.includes('helium') || lower.includes('hydrogen')) {
    return false;
  }
  return !EXCLUDED_TEXT_SUBSTRINGS.some((token) => lower.includes(token));
}

/**
 * Strictly block plain text models from being selected as Live Voice models.
 */
export function isValidLiveModelId(modelId: string): boolean {
  const lower = stripModelPrefix(modelId).toLowerCase();
  if (!lower.startsWith('gemini-')) return false;
  if (lower.includes('gemini-4-live')) return false;
  return LIVE_AUDIO_MARKERS.some((token) => lower.includes(token));
}

export interface DiscoveredGeminiModels {
  brainModels: GeminiModelOption[];
  liveModels: GeminiModelOption[];
  source: 'api' | 'fallback';
  fetchedAt: string;
  warning?: string;
}

/**
 * Categorize raw Gemini `/v1beta/models` entries into verified Brain and Live dropdown options.
 * Always falls back to the verified compatibility lists if a role would be empty.
 */
export function categorizeGeminiModels(
  rawModels: Array<{
    name?: string;
    displayName?: string;
    description?: string;
    supportedGenerationMethods?: string[];
  }>,
  fetchedAt = new Date().toISOString()
): DiscoveredGeminiModels {
  const brainMap = new Map<string, GeminiModelOption>();
  const liveMap = new Map<string, GeminiModelOption>();

  for (const entry of rawModels) {
    const rawName = typeof entry?.name === 'string' ? entry.name.trim() : '';
    if (!rawName) continue;
    const cleanId = stripModelPrefix(rawName);
    const methods = Array.isArray(entry?.supportedGenerationMethods)
      ? entry.supportedGenerationMethods.map((m) => String(m))
      : [];

    const supportsBidi = methods.some((m) => m.toLowerCase() === 'bidigeneratecontent');
    const supportsGenerate = methods.some((m) => m.toLowerCase() === 'generatecontent');
    const displayLabel = entry.displayName?.trim() || cleanId;
    const desc =
      entry.description?.trim().slice(0, 120) ||
      (supportsBidi ? 'Discovered real-time audio model.' : 'Discovered Gemini text model.');

    if ((supportsBidi || isValidLiveModelId(cleanId)) && isValidLiveModelId(cleanId)) {
      const canonical = normalizeLiveModelId(cleanId);
      liveMap.set(canonical, {
        id: canonical,
        label: displayLabel,
        description: desc,
        role: 'live',
        verified: true,
      });
    } else if (supportsGenerate && isValidBrainModelId(cleanId)) {
      brainMap.set(cleanId, {
        id: cleanId,
        label: displayLabel,
        description: desc,
        role: 'brain',
        verified: true,
      });
    }
  }

  // Ensure verified compatibility defaults remain selectable.
  for (const fallback of VERIFIED_BRAIN_MODELS) {
    if (!brainMap.has(fallback.id)) {
      brainMap.set(fallback.id, fallback);
    }
  }
  for (const fallback of VERIFIED_LIVE_MODELS) {
    if (!liveMap.has(fallback.id)) {
      liveMap.set(fallback.id, fallback);
    }
  }

  const sortPreferred = (list: GeminiModelOption[], preferredId: string) =>
    [...list].sort((a, b) => {
      if (a.id === preferredId) return -1;
      if (b.id === preferredId) return 1;
      return a.label.localeCompare(b.label);
    });

  return {
    brainModels: sortPreferred(Array.from(brainMap.values()), DEFAULT_BRAIN_MODEL),
    liveModels: sortPreferred(Array.from(liveMap.values()), DEFAULT_LIVE_MODEL),
    source: rawModels.length > 0 ? 'api' : 'fallback',
    fetchedAt,
  };
}

export function loadGeminiModelConfig(): GeminiModelConfig {
  try {
    const raw = globalThis.localStorage?.getItem(GEMINI_CONFIG_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<GeminiModelConfig>;
      const brainModel =
        parsed.brainModel && isValidBrainModelId(parsed.brainModel)
          ? normalizeBrainModelId(parsed.brainModel)
          : DEFAULT_BRAIN_MODEL;
      const liveModel =
        parsed.liveModel && isValidLiveModelId(parsed.liveModel)
          ? normalizeLiveModelId(parsed.liveModel)
          : DEFAULT_LIVE_MODEL;
      return {
        brainModel,
        liveModel,
        lastRefreshedAt: parsed.lastRefreshedAt,
      };
    }
  } catch {
    // Ignore storage errors in restricted contexts.
  }
  return {
    brainModel: DEFAULT_BRAIN_MODEL,
    liveModel: DEFAULT_LIVE_MODEL,
  };
}

export function saveGeminiModelConfig(config: Partial<GeminiModelConfig>): GeminiModelConfig {
  const current = loadGeminiModelConfig();
  const next: GeminiModelConfig = {
    brainModel:
      config.brainModel && isValidBrainModelId(config.brainModel)
        ? normalizeBrainModelId(config.brainModel)
        : current.brainModel,
    liveModel:
      config.liveModel && isValidLiveModelId(config.liveModel)
        ? normalizeLiveModelId(config.liveModel)
        : current.liveModel,
    lastRefreshedAt: config.lastRefreshedAt ?? current.lastRefreshedAt,
  };
  try {
    globalThis.localStorage?.setItem(GEMINI_CONFIG_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage errors.
  }
  return next;
}

export function loadCachedGeminiModels(): DiscoveredGeminiModels {
  try {
    const raw = globalThis.localStorage?.getItem(GEMINI_MODELS_CACHE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<DiscoveredGeminiModels>;
      if (Array.isArray(parsed.brainModels) && Array.isArray(parsed.liveModels)) {
        const brainModels = parsed.brainModels.filter((m) => m && isValidBrainModelId(m.id));
        const liveModels = parsed.liveModels.filter((m) => m && isValidLiveModelId(m.id));
        if (brainModels.length > 0 && liveModels.length > 0) {
          return {
            brainModels,
            liveModels,
            source: parsed.source === 'api' ? 'api' : 'fallback',
            fetchedAt: parsed.fetchedAt || new Date().toISOString(),
            warning: parsed.warning,
          };
        }
      }
    }
  } catch {
    // Ignore cache read failures.
  }
  return {
    brainModels: VERIFIED_BRAIN_MODELS,
    liveModels: VERIFIED_LIVE_MODELS,
    source: 'fallback',
    fetchedAt: new Date().toISOString(),
  };
}

export function saveCachedGeminiModels(models: DiscoveredGeminiModels): void {
  try {
    globalThis.localStorage?.setItem(GEMINI_MODELS_CACHE_KEY, JSON.stringify(models));
  } catch {
    // Ignore storage errors.
  }
}

/**
 * Redact API keys, Bearer tokens, and query-string secrets from diagnostic payloads or error strings.
 */
export function redactSecrets(input: string): string {
  if (!input) return '';
  return input
    .replace(/AIza[0-9A-Za-z\-_]{12,}/g, '[REDACTED_GEMINI_KEY]')
    .replace(/sk-[0-9A-Za-z\-_]{12,}/g, '[REDACTED_API_KEY]')
    .replace(/([?&]key=)[^&\s"']+/gi, '$1[REDACTED]')
    .replace(/(Bearer\s+)[A-Za-z0-9\-._~+/]+=*/gi, '$1[REDACTED]')
    .replace(/(x-goog-api-key["']?\s*[:=]\s*["']?)[^\s"',}]+/gi, '$1[REDACTED]');
}

export function maskApiKeyPreview(key: string): string {
  const clean = key.trim();
  if (clean.length < 10) return clean ? '••••••••' : '';
  return `${clean.slice(0, 6)}••••${clean.slice(-4)}`;
}
