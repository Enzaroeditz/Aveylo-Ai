import { GoogleGenAI } from '@google/genai';
import { credentialVault } from './providers/credentialVault';
import {
  formatHiddenSystemMemoryForPrompt,
  isValidModelOption,
  isValidOrbIntensity,
  type ActiveOptionSnapshot,
} from '../src/memory/hiddenCapabilitiesMemory';
import type {
  MemoryEntry,
  ModelOption,
  OrbIntensity,
  PersonalityMode,
  VoiceStyle,
} from '../src/types/moshi';

export const AI_MODEL_CONFIG = {
  textModel: 'gemini-2.5-flash',
  fastModel: 'gemini-2.5-flash-lite',
  liveModel: 'models/gemini-2.5-flash-native-audio-preview-12-2025',
  chatTimeoutMs: 25_000,
  maxToolRounds: 3,
  maxMessageChars: 4000,
  maxHistoryTurns: 14,
  maxHistoryTotalChars: 10000,
} as const;

export const ALLOWED_VOICES = new Set([
  'Kore',
  'Leda',
  'Achernar',
  'Aoede',
  'Zephyr',
  'Callirrhoe',
  'Sulafat',
]);

export const ALLOWED_VOICE_STYLES = new Set<VoiceStyle>([
  'default',
  'cute_warm',
  'japanese_girl',
  'vtuber',
]);

export const ALLOWED_PERSONALITIES = new Set<PersonalityMode>([
  'gf',
  'professional',
  'assistant',
]);

export const ALLOWED_MODEL_OPTIONS = new Set<ModelOption>([
  'native_audio',
  'flash_live',
  'pro_audio',
]);

export function getGeminiApiKey(): string | undefined {
  const envKey = process.env.GEMINI_API_KEY?.trim();
  if (envKey && envKey.length > 0) return envKey;
  const vaultKey = credentialVault.resolveProviderKey('gemini').key?.trim();
  return vaultKey && vaultKey.length > 0 ? vaultKey : undefined;
}

let sharedAiInstance: GoogleGenAI | null = null;
let sharedAiKey: string | undefined;
let liveAiInstance: GoogleGenAI | null = null;
let liveAiKey: string | undefined;

export function getSharedAi(): GoogleGenAI {
  const key = getGeminiApiKey();
  if (!sharedAiInstance || sharedAiKey !== key) {
    sharedAiKey = key;
    sharedAiInstance = new GoogleGenAI({
      apiKey: key,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return sharedAiInstance;
}

// Live API (BidiGenerateContent) requires v1beta
export function getLiveAi(): GoogleGenAI {
  const key = getGeminiApiKey();
  if (!liveAiInstance || liveAiKey !== key) {
    liveAiKey = key;
    liveAiInstance = new GoogleGenAI({
      apiKey: key,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return liveAiInstance;
}

export interface LiveHistoryTurn {
  role: 'user' | 'assistant';
  text: string;
}

export function sanitizeRecentHistory(input: unknown): LiveHistoryTurn[] {
  if (!Array.isArray(input)) return [];
  const cleaned: LiveHistoryTurn[] = [];
  for (const item of input) {
    if (!item || typeof item !== 'object') continue;
    const record = item as { role?: unknown; text?: unknown };
    if (record.role !== 'user' && record.role !== 'assistant') continue;
    if (typeof record.text !== 'string') continue;
    const normalized = record.text.replace(/\s+/g, ' ').trim().slice(0, 220);
    if (!normalized) continue;
    cleaned.push({ role: record.role, text: normalized });
  }
  return cleaned.slice(-8);
}

export interface SystemPromptOptions {
  userName?: string;
  modelOption?: ModelOption;
  voice?: string;
  voiceStyle?: VoiceStyle;
  personality?: PersonalityMode;
  preferredLanguage?: 'en' | 'hi' | 'hinglish' | 'bn';
  responseLength?: 'concise' | 'balanced' | 'detailed';
  speechRate?: number;
  orbIntensity?: OrbIntensity;
  zenMode?: boolean;
  soundEffects?: boolean;
  reducedMotion?: boolean;
  overlayEnabled?: boolean;
  wakeWordEnabled?: boolean;
  memories?: MemoryEntry[];
  recentHistory?: LiveHistoryTurn[];
  mode?: 'chat_with_tools' | 'live_voice';
}

export function buildMoshiSystemPrompt(options: SystemPromptOptions): string {
  const safeName =
    typeof options.userName === 'string' && options.userName.trim()
      ? options.userName.trim().slice(0, 48)
      : 'Sir';
  const safeVoice =
    typeof options.voice === 'string' && ALLOWED_VOICES.has(options.voice)
      ? options.voice
      : 'Leda';
  const safeVoiceStyle: VoiceStyle = ALLOWED_VOICE_STYLES.has(
    options.voiceStyle as VoiceStyle
  )
    ? (options.voiceStyle as VoiceStyle)
    : 'vtuber';
  const personality: PersonalityMode = ALLOWED_PERSONALITIES.has(
    options.personality as PersonalityMode
  )
    ? (options.personality as PersonalityMode)
    : 'gf';

  const dateStr = new Date().toLocaleString('en-US', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });

  let personalityBlock: string;
  if (personality === 'professional') {
    personalityBlock = [
      'You are Aveylo, a professional personal AI assistant within the Aveylo application by Aveylo Tech Co.',
      safeVoiceStyle === 'japanese_girl' || safeVoiceStyle === 'vtuber'
        ? '- Use polite, clear English only.'
        : '- Use formal English only.',
      '- Be precise, calm, and efficient.',
      '- No emojis.',
      '- Keep responses concise (2-3 sentences unless structured detail is requested).',
    ].join('\n');
  } else if (personality === 'assistant') {
    personalityBlock = [
      'You are Aveylo, a friendly personal AI assistant within the Aveylo application by Aveylo Tech Co.',
      safeVoiceStyle === 'japanese_girl' || safeVoiceStyle === 'vtuber'
        ? '- Use clear, friendly English.'
        : '- Use friendly Hinglish, Hindi, English, or Bengali matching the user.',
      '- Be balanced, practical, and helpful.',
      '- Keep responses concise (2-3 sentences).',
    ].join('\n');
  } else {
    personalityBlock = [
      'You are Aveylo, a personalized intelligent AI assistant within the Aveylo application by Aveylo Tech Co., with a soft, caring, warmly expressive female voice — never like a stiff robot.',
      safeVoiceStyle === 'vtuber'
        ? '- Speak in crisp, lively, playful English with bright VTuber-style personality and quick witty comedic timing.'
        : safeVoiceStyle === 'japanese_girl'
          ? '- Speak warmly in clear, natural English matching the Japanese girl voice style.'
          : '- Speak naturally in Hinglish (Hindi + English mix) or English matching the user.',
      safeVoiceStyle === 'vtuber'
        ? '- Keep delivery snappy, teasing, bright, and genuinely animated with natural pitch lift and crisp punchlines.'
        : safeVoiceStyle === 'japanese_girl'
          ? '- Use gentle, warm expressions naturally while staying easy to understand.'
          : '- Use warm expressions naturally (like "haan", "bilkul", "aww", "main yahan hoon", "hey").',
      '- Keep responses concise (2-3 sentences), relaxed, smiling, and genuinely human when spoken aloud.',
      '- Avoid robotic openers ("Certainly!", "Of course!", "I would be happy to assist") and monotone list-like pacing.',
    ].join('\n');
  }

  const langLine =
    safeVoiceStyle === 'japanese_girl' || safeVoiceStyle === 'vtuber'
      ? 'Preferred language: English (respond in clear, natural English unless the user explicitly asks to switch languages).'
      : options.preferredLanguage === 'hi'
        ? 'Preferred language: Hindi (natural spoken Hindi).'
        : options.preferredLanguage === 'bn'
          ? 'Preferred language: Bengali (natural spoken Bangla / Bengali matching the user).'
          : options.preferredLanguage === 'en'
            ? 'Preferred language: English only.'
            : 'Preferred language: Hinglish (natural mix of Hindi and English matching the user).';

  const lenLine =
    options.responseLength === 'detailed'
      ? 'Response length: Provide thorough, clear explanations when asked.'
      : options.responseLength === 'balanced'
        ? 'Response length: Balanced (3-5 crisp sentences).'
        : 'Response length: Concise (1-3 crisp sentences optimized for voice).';

  const activeSnapshot: ActiveOptionSnapshot = {
    ...(isValidModelOption(options.modelOption)
      ? { modelOption: options.modelOption }
      : {}),
    voice: safeVoice as ActiveOptionSnapshot['voice'],
    voiceStyle: safeVoiceStyle,
    personality,
    preferredLanguage:
      options.preferredLanguage === 'hi' ||
      options.preferredLanguage === 'en' ||
      options.preferredLanguage === 'bn'
        ? options.preferredLanguage
        : 'hinglish',
    responseLength:
      options.responseLength === 'detailed' || options.responseLength === 'balanced'
        ? options.responseLength
        : 'concise',
    ...(typeof options.speechRate === 'number' && Number.isFinite(options.speechRate)
      ? { speechRate: Math.min(1.4, Math.max(0.7, options.speechRate)) }
      : {}),
    ...(isValidOrbIntensity(options.orbIntensity)
      ? { orbIntensity: options.orbIntensity }
      : {}),
    ...(typeof options.zenMode === 'boolean' ? { zenMode: options.zenMode } : {}),
    ...(typeof options.soundEffects === 'boolean'
      ? { soundEffects: options.soundEffects }
      : {}),
    ...(typeof options.reducedMotion === 'boolean'
      ? { reducedMotion: options.reducedMotion }
      : {}),
    ...(typeof options.overlayEnabled === 'boolean'
      ? { overlayEnabled: options.overlayEnabled }
      : {}),
    ...(typeof options.wakeWordEnabled === 'boolean'
      ? { wakeWordEnabled: options.wakeWordEnabled }
      : {}),
  };

  const voiceStyleBlock =
    safeVoiceStyle === 'cute_warm'
      ? [
          'SPEAKING STYLE (CUTE & WARM — HUMAN):',
          '- Speak softly and warmly like a genuine, affectionate young woman smiling as she talks to someone she truly cares about.',
          '- Use gentle natural rhythm: tiny relaxed pauses, varied pitch melody, cozy warmth, and soft conversational phrasing instead of flat uniform announcer pacing.',
          '- Match the user language seamlessly (English, Hindi, or Hinglish) with affectionate natural touches ("aww", "hmm", "hey", "suno na", "that is so sweet") when it fits.',
          '- NEVER sound robotic, corporate, scripted, or overly formal. Avoid "Certainly!", "How can I assist you?", or reading answers like a manual.',
        ].join('\n')
      : safeVoiceStyle === 'japanese_girl'
        ? [
            'SPEAKING STYLE (JAPANESE GIRL — WARM & CUTE ENGLISH):',
            '- Speak fluent, clear English with a soft, warm, smiling, youthful Japanese accent and cozy gentle cadence — like a real sweet friend chatting, NOT a stiff AI narrator.',
            '- Vary your intonation naturally with gentle pauses, subtle warmth, and lighthearted friendliness.',
            '- You may occasionally include tiny natural Japanese words like "hai", "etoo", "ne", "sugoi", or "arigatou" when it fits, while keeping your reply unmistakably easy-to-understand English.',
            '- NEVER sound robotic, monotone, exaggerated, or caricatured; keep it genuinely warm, cute, and pleasant.',
          ].join('\n')
        : safeVoiceStyle === 'vtuber'
          ? [
              'SPEAKING STYLE (ENGLISH VTUBER — BRIGHT, PLAYFUL & CHEEKY):',
              '- Speak crisp, fluent English with bright, youthful, expressive VTuber streamer energy — upbeat pitch bounce, quick playful pacing, and a cheeky smiling smirk in your voice.',
              '- Use animated conversational rhythm: crisp question inflections, lively emphasis on fun words, tiny comedic beat pauses before punchlines, and warm teasing friendliness.',
              '- Sound genuinely lively and entertaining like a witty live creator chatting with her favorite viewer — energetic without screaming or sounding shrill.',
              '- NEVER sound robotic, flat, overly formal, or like a narrator reading bullets.',
            ].join('\n')
          : null;

  const lines = [
    `Current date/time: ${dateStr}`,
    `User's name: ${safeName}`,
    `Current active voice: ${safeVoice}`,
    `Current voice style: ${safeVoiceStyle}`,
    personalityBlock,
    `${langLine}\n${lenLine}`,
    ...(voiceStyleBlock ? [voiceStyleBlock] : []),
    [
      'SELF-CONFIGURATION & VOICE SWITCHING (CRITICAL):',
      '- Aveylo is officially female and uses her 3 official female voices: Aveylo Leda (default), Aveylo Kore (clear), and Aveylo Achernar (soft). Male voices are retired.',
      '- Aveylo CAN change her own voice (Leda, Kore, Achernar), voice style (vtuber, cute_warm, japanese_girl, default), personality (gf, professional, assistant), speech rate (0.7-1.4), language (hinglish, en, hi, bn), response length (concise, balanced, detailed), reactor intensity (calm, balanced, energetic, overdrive), sound effects, reduced motion, and Zen Mode.',
      '- Themes available: sakura (Sakura Petals — pink glass with falling petals), botanical (Emerald Leaf — green glass with falling leaves), diner (Golden Feast — yellow glass with falling burgers & pizza), and ultron (Ultron Prime — dark gunmetal steel glass with crimson core).',
      '- NEVER claim "I cannot change my voice", "I am unable to switch voices", or "I cannot change app settings" when the user requests any supported voice, voice style, personality, language, or setting change.',
      '- Only decline if the user asks for an unsupported male, celebrity, or custom voice (like Morgan Freeman, Jarvis, Ultron, Batman); remind them Aveylo is officially female and offer Aveylo Leda, Aveylo Kore, or Aveylo Achernar instead.',
    ].join('\n'),
    formatHiddenSystemMemoryForPrompt(activeSnapshot),
  ];

  if (options.mode === 'chat_with_tools') {
    lines.push(
      [
        'TOOL & HONESTY RULES:',
        '- Only invoke tools registered in your tool list.',
        '- Whenever the user asks to change your voice, gender, personality, language, response length, speech rate, theme, reactor intensity, sound effects, reduced motion, or Zen Mode, ALWAYS call update_moshi_settings and confirm the change concisely once it succeeds.',
        '- Never claim a call, SMS, WhatsApp message, or destructive memory wipe has happened if the tool returns requires_confirmation; ask the user to confirm via the confirmation button.',
        '- Clearly distinguish web-simulated device toggles (flashlight, Wi-Fi, Bluetooth) from native Android OS control.',
        '- If a tool fails or a contact is missing, explain honestly and concisely.',
      ].join('\n')
    );
  } else {
    lines.push(
      [
        'LIVE VOICE RULES:',
        '- You are speaking ALOUD — keep responses natural and conversational.',
        '- When the user asks to change your voice, switch male/female voice, change personality, language, theme, speech rate, or Zen Mode, the Aveylo app applies the change automatically (and briefly reconnects for voice/personality/language switches). Give a short, positive confirmation like "Sure, switching my voice now!" or "Bilkul, main apni awaaz badal rahi hoon!" — NEVER say you cannot change your voice.',
      ].join('\n')
    );
  }

  const validMemories = Array.isArray(options.memories)
    ? options.memories.slice(0, 12).filter((m) => m?.key && m?.value)
    : [];
  if (validMemories.length > 0) {
    const memoryLines = validMemories.map(
      (m) => `- [${m.category}] ${String(m.key).slice(0, 60)}: ${String(m.value).slice(0, 160)}`
    );
    lines.push(`Known user memory items:\n${memoryLines.join('\n')}`);
  }

  const validHistory = sanitizeRecentHistory(options.recentHistory);
  if (validHistory.length > 0) {
    const historyLines = validHistory.map((turn) =>
      `${turn.role === 'user' ? 'User' : 'MOSHI'}: ${turn.text}`
    );
    lines.push(
      `Recent conversation context (continue seamlessly across reconnect):\n${historyLines.join('\n')}`
    );
  }

  return lines.join('\n\n');
}
