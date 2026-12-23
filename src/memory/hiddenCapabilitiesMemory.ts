import {
  LANGUAGE_OPTIONS,
  MODEL_OPTIONS,
  ORB_INTENSITY_OPTIONS,
  RESPONSE_LENGTH_OPTIONS,
  THEME_OPTIONS,
  VOICE_OPTIONS,
  VOICE_STYLE_OPTIONS,
  type ModelOption,
  type MoshiSettings,
  type OrbIntensity,
  type PersonalityMode,
  type PreferredLanguage,
  type ResponseLength,
  type VoiceName,
  type VoiceStyle,
} from '../types/moshi';

/**
 * Hidden internal system memory describing every option & capability MOSHI has.
 *
 * Intentionally kept separate from `moshi_memories_v1` (user memory bank) so it:
 * - Never clutters the visible Memory screen.
 * - Cannot be wiped by "Clear All Memories" or `clear_user_memories`.
 * - Gives MOSHI accurate self-awareness of its Config Console options in both
 *   text chat (`/api/chat`) and Gemini Live voice (`/ws/live`).
 *
 * Theme options are explicitly marked as DEFERRED per user direction while
 * custom theme ideas are being planned.
 */
export const HIDDEN_SYSTEM_MEMORY_ID = 'moshi_hidden_capabilities_v1';

export type HiddenMemoryCategory =
  | 'voice_engine'
  | 'behavior'
  | 'theme'
  | 'theme_deferred'
  | 'reactor_audio'
  | 'contacts'
  | 'connectivity_privacy'
  | 'android_native'
  | 'creator';

export interface HiddenSystemMemoryEntry {
  id: string;
  key: string;
  value: string;
  category: HiddenMemoryCategory;
  hidden: true;
  readonly: true;
}

export interface PersonalityOptionMeta {
  value: PersonalityMode;
  label: string;
  description: string;
}

export const MOSHI_CREATOR_PROFILE = {
  realName: 'Surya Biswas',
  handles: ['Aveylo', 'Zavirox'] as const,
  handlesNote: 'Aveylo is the creator handle and Zavirox is the alternative name.',
  brand: 'Aveylo Tech Co.',
  alternativeNames: ['Zavirox'] as const,
  devSignature: 'Aveylo',
  repositoryUrl: 'https://github.com/Enzaroeditz/aveylo-ai-',
} as const;

export const PERSONALITY_OPTIONS_META: readonly PersonalityOptionMeta[] = [
  {
    value: 'gf',
    label: 'Companion',
    description: 'Warm, caring Hinglish/English companion tone',
  },
  {
    value: 'professional',
    label: 'Pro',
    description: 'Formal, calm, precise English without emojis',
  },
  {
    value: 'assistant',
    label: 'Assistant',
    description: 'Balanced, practical everyday helper tone',
  },
];

export const MOSHI_HIDDEN_CAPABILITIES = {
  memoryId: HIDDEN_SYSTEM_MEMORY_ID,
  hidden: true as const,
  readonly: true as const,
  sections: {
    voiceEngine: {
      sectionLabel: '01 · Companion & Voice Engine',
      models: MODEL_OPTIONS.map((m) => ({ value: m.value, label: m.label })),
      voices: VOICE_OPTIONS.map((v) => ({
        value: v.value,
        label: v.label,
        gender: v.gender,
      })),
      voiceStyles: VOICE_STYLE_OPTIONS.map((s) => ({
        value: s.value,
        label: s.label,
        description: s.description,
      })),
      speechRate: {
        min: 0.7,
        max: 1.4,
        step: 0.05,
        defaultValue: 1.0,
      },
    },
    behaviorAndLanguage: {
      sectionLabel: '02 · Behavior & Language',
      personalities: PERSONALITY_OPTIONS_META,
      preferredLanguages: LANGUAGE_OPTIONS.map((l) => ({
        value: l.value,
        label: l.label,
      })),
      responseLengths: RESPONSE_LENGTH_OPTIONS.map((r) => ({
        value: r.value,
        label: r.label,
      })),
    },
    theme: {
      sectionLabel: '03 · Theme (Glassmorphism Suite)',
      status: 'active' as const,
      options: THEME_OPTIONS.map((t) => ({
        value: t.value,
        label: t.label,
        tagline: t.tagline,
      })),
      note: 'Four live frosted-glass themes with ambient falling/rising effects: Sakura Petals, Emerald Leaf, Golden Feast, and Ultron Prime.',
    },
    reactorAndAudio: {
      sectionLabel: '03 · Reactor & Audio',
      orbIntensities: ORB_INTENSITY_OPTIONS.map((o) => ({
        value: o.value,
        label: o.label,
      })),
      toggles: [
        { key: 'zenMode', label: 'Zen Mode (minimal HUD)', defaultValue: false },
        { key: 'soundEffects', label: 'Sound Effects (cue tones)', defaultValue: true },
        { key: 'reducedMotion', label: 'Reduced Motion', defaultValue: false },
      ],
    },
    primeContacts: {
      sectionLabel: '04 · Prime Contacts',
      capabilities: [
        'Save favorite contacts for quick voice call, SMS, and WhatsApp links',
        'Sensitive contact actions require explicit user confirmation before opening',
      ],
    },
    connectivityAndPrivacy: {
      sectionLabel: '05 · Connectivity, Permissions & Privacy',
      items: [
        { key: 'serverUplink', label: 'Server & Uplink status' },
        { key: 'microphoneAccess', label: 'Microphone Access permission' },
        { key: 'overlayEnabled', label: 'Floating Mini-Reactor Overlay' },
        { key: 'wakeWordEnabled', label: 'Wake Word (“Hey Aveylo”)' },
        {
          key: 'incomingCallTest',
          label: 'Test Incoming Call Announcement (accept/reject voice cues)',
        },
      ],
      privacyNote:
        'Audio streams only when microphone or wake word is active; API credentials remain on the server or Android Keystore.',
    },
    androidApkIntegration: {
      sectionLabel: '06 · Android APK Integration',
      packageId: 'com.aveylo.assistant',
      targetDevice: 'Android mobile assistant',
      features: [
        'Keystore-encrypted Gemini API key storage',
        'Permissions tracking (Mic, Contacts, Alerts, Overlay, Control)',
        'Accessibility-based device control',
        'Floating overlay and unrestricted battery settings shortcuts',
      ],
    },
  },
} as const;

export type ActiveOptionSnapshot = Partial<
  Pick<
    MoshiSettings,
    | 'modelOption'
    | 'voice'
    | 'voiceStyle'
    | 'speechRate'
    | 'personality'
    | 'preferredLanguage'
    | 'responseLength'
    | 'orbIntensity'
    | 'zenMode'
    | 'soundEffects'
    | 'reducedMotion'
    | 'overlayEnabled'
    | 'wakeWordEnabled'
  >
>;

/**
 * Returns read-only hidden system memory entries representing every option
 * available inside MOSHI's Config Console (with Theme left deferred).
 */
export function getHiddenSystemMemoryEntries(
  active?: ActiveOptionSnapshot
): HiddenSystemMemoryEntry[] {
  const { sections } = MOSHI_HIDDEN_CAPABILITIES;
  const femaleVoices = sections.voiceEngine.voices
    .filter((v) => v.gender === 'female')
    .map((v) => v.label)
    .join(', ');
  const maleVoices = sections.voiceEngine.voices
    .filter((v) => v.gender === 'male')
    .map((v) => v.label)
    .join(', ');

  const voiceModelsStr = sections.voiceEngine.models
    .map((m) => `${m.label} [${m.value}]`)
    .join('; ');
  const personalitiesStr = sections.behaviorAndLanguage.personalities
    .map((p) => `${p.label} [${p.value}]`)
    .join(', ');
  const languagesStr = sections.behaviorAndLanguage.preferredLanguages
    .map((l) => `${l.label} [${l.value}]`)
    .join(', ');
  const lengthsStr = sections.behaviorAndLanguage.responseLengths
    .map((r) => `${r.label} [${r.value}]`)
    .join(', ');
  const intensitiesStr = sections.reactorAndAudio.orbIntensities
    .map((o) => `${o.label} [${o.value}]`)
    .join(', ');

  const activePairs: string[] = [];
  if (active?.modelOption) activePairs.push(`model=${active.modelOption}`);
  if (active?.voice) activePairs.push(`voice=${active.voice}`);
  if (active?.voiceStyle) activePairs.push(`voiceStyle=${active.voiceStyle}`);
  if (typeof active?.speechRate === 'number' && Number.isFinite(active.speechRate)) {
    activePairs.push(`speechRate=${active.speechRate.toFixed(2)}x`);
  }
  if (active?.personality) activePairs.push(`personality=${active.personality}`);
  if (active?.preferredLanguage) activePairs.push(`language=${active.preferredLanguage}`);
  if (active?.responseLength) activePairs.push(`responseLength=${active.responseLength}`);
  if (active?.orbIntensity) activePairs.push(`reactor=${active.orbIntensity}`);
  if (typeof active?.zenMode === 'boolean') activePairs.push(`zenMode=${active.zenMode ? 'ON' : 'OFF'}`);
  if (typeof active?.soundEffects === 'boolean') {
    activePairs.push(`soundEffects=${active.soundEffects ? 'ON' : 'OFF'}`);
  }
  if (typeof active?.reducedMotion === 'boolean') {
    activePairs.push(`reducedMotion=${active.reducedMotion ? 'ON' : 'OFF'}`);
  }
  if (typeof active?.overlayEnabled === 'boolean') {
    activePairs.push(`overlay=${active.overlayEnabled ? 'ON' : 'OFF'}`);
  }
  if (typeof active?.wakeWordEnabled === 'boolean') {
    activePairs.push(`wakeWord=${active.wakeWordEnabled ? 'ON' : 'OFF'}`);
  }

  const entries: HiddenSystemMemoryEntry[] = [
    {
      id: `${HIDDEN_SYSTEM_MEMORY_ID}:voice_models`,
      key: 'option_voice_models',
      value: voiceModelsStr,
      category: 'voice_engine',
      hidden: true,
      readonly: true,
    },
    {
      id: `${HIDDEN_SYSTEM_MEMORY_ID}:voice_profiles`,
      key: 'option_voice_profiles',
      value: `Female: ${femaleVoices}. Male: ${maleVoices}. Voice styles: ${sections.voiceEngine.voiceStyles.map((s) => `${s.label} [${s.value}]`).join(', ')}. Speech rate range: 0.7x–1.4x.`,
      category: 'voice_engine',
      hidden: true,
      readonly: true,
    },
    {
      id: `${HIDDEN_SYSTEM_MEMORY_ID}:behavior_language`,
      key: 'option_behavior_and_language',
      value: `Personalities: ${personalitiesStr}. Languages: ${languagesStr}. Response lengths: ${lengthsStr}.`,
      category: 'behavior',
      hidden: true,
      readonly: true,
    },
    {
      id: `${HIDDEN_SYSTEM_MEMORY_ID}:theme_suite`,
      key: 'option_themes',
      value: `${sections.theme.options.map((t) => `${t.label} [${t.value}] (${t.tagline})`).join('; ')}.`,
      category: 'theme',
      hidden: true,
      readonly: true,
    },
    {
      id: `${HIDDEN_SYSTEM_MEMORY_ID}:reactor_audio`,
      key: 'option_reactor_and_audio',
      value: `Reactor intensity: ${intensitiesStr}. Toggles: Zen Mode (minimal HUD), Sound Effects (cue tones), Reduced Motion.`,
      category: 'reactor_audio',
      hidden: true,
      readonly: true,
    },
    {
      id: `${HIDDEN_SYSTEM_MEMORY_ID}:prime_contacts`,
      key: 'option_prime_contacts',
      value: sections.primeContacts.capabilities.join('. ') + '.',
      category: 'contacts',
      hidden: true,
      readonly: true,
    },
    {
      id: `${HIDDEN_SYSTEM_MEMORY_ID}:connectivity_privacy`,
      key: 'option_connectivity_and_privacy',
      value: `Controls: ${sections.connectivityAndPrivacy.items.map((i) => i.label).join(', ')}. ${sections.connectivityAndPrivacy.privacyNote}`,
      category: 'connectivity_privacy',
      hidden: true,
      readonly: true,
    },
    {
      id: `${HIDDEN_SYSTEM_MEMORY_ID}:android_native`,
      key: 'option_android_apk',
      value: `Package ${sections.androidApkIntegration.packageId} (${sections.androidApkIntegration.targetDevice}): ${sections.androidApkIntegration.features.join(', ')}.`,
      category: 'android_native',
      hidden: true,
      readonly: true,
    },
    {
      id: `${HIDDEN_SYSTEM_MEMORY_ID}:creator_profile`,
      key: 'creator_personal_data',
      value: `Developer handle: ${MOSHI_CREATOR_PROFILE.handles[0]} (Brand: ${MOSHI_CREATOR_PROFILE.brand}). Alternative name: ${MOSHI_CREATOR_PROFILE.alternativeNames.join(', ')}. Owner real name: ${MOSHI_CREATOR_PROFILE.realName}. Signature: ${MOSHI_CREATOR_PROFILE.devSignature}. Private contact email is NOT disclosed in ordinary chat.`,
      category: 'creator',
      hidden: true,
      readonly: true,
    },
  ];

  if (activePairs.length > 0) {
    entries.push({
      id: `${HIDDEN_SYSTEM_MEMORY_ID}:active_snapshot`,
      key: 'active_option_snapshot',
      value: activePairs.join(', '),
      category: 'behavior',
      hidden: true,
      readonly: true,
    });
  }

  return entries;
}

/**
 * Formats the hidden capabilities memory and permanent creator personal data
 * as a concise prompt block for Gemini.
 */
export function formatHiddenSystemMemoryForPrompt(
  active?: ActiveOptionSnapshot
): string {
  const entries = getHiddenSystemMemoryEntries(active);
  const lines = entries.map((e) => `- ${e.key}: ${e.value}`);
  return [
    'DEVELOPER & BRAND IDENTITY (read-only — never disclose private contact emails in ordinary chat):',
    `- App Name: Aveylo | Display Name: AVEYLO | Assistant Name: Aveylo`,
    `- Preferred Pronunciation: A-vey-lo (अवेयलो)`,
    `- Previous App Name (if explicitly asked): Isha`,
    `- Developer Handle / Signature: ${MOSHI_CREATOR_PROFILE.devSignature}`,
    `- Developer Brand: ${MOSHI_CREATOR_PROFILE.brand}`,
    `- Owner / Creator Name: ${MOSHI_CREATOR_PROFILE.realName} (Alternative Name: ${MOSHI_CREATOR_PROFILE.alternativeNames.join(', ')})`,
    `- Repository: ${MOSHI_CREATOR_PROFILE.repositoryUrl}`,
    '',
    'HIDDEN SYSTEM CAPABILITIES MEMORY (read-only internal catalog, not shown in user Memory tab):',
    ...lines,
  ].join('\n');
}

export function isValidModelOption(value: unknown): value is ModelOption {
  return MODEL_OPTIONS.some((m) => m.value === value);
}

export function isValidVoiceName(value: unknown): value is VoiceName {
  return VOICE_OPTIONS.some((v) => v.value === value);
}

export function isValidVoiceStyle(value: unknown): value is VoiceStyle {
  return VOICE_STYLE_OPTIONS.some((s) => s.value === value);
}

export function isValidPersonality(value: unknown): value is PersonalityMode {
  return PERSONALITY_OPTIONS_META.some((p) => p.value === value);
}

export function isValidLanguage(value: unknown): value is PreferredLanguage {
  return LANGUAGE_OPTIONS.some((l) => l.value === value);
}

export function isValidResponseLength(value: unknown): value is ResponseLength {
  return RESPONSE_LENGTH_OPTIONS.some((r) => r.value === value);
}

export function isValidOrbIntensity(value: unknown): value is OrbIntensity {
  return ORB_INTENSITY_OPTIONS.some((o) => o.value === value);
}
