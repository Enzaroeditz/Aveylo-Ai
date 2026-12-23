import { ThinkingLevel, type Content, type Part } from '@google/genai';
import type {
  DeviceState,
  MemoryEntry,
  MemoryPatch,
  ModelOption,
  OrbIntensity,
  PendingToolConfirmation,
  PersonalityMode,
  PreferredLanguage,
  PrimeContact,
  ResponseLength,
  SettingsPatch,
  ToolExecutionSummary,
  VoiceStyle,
} from '../src/types/moshi';
import {
  AI_MODEL_CONFIG,
  buildMoshiSystemPrompt,
  getGeminiApiKey,
  getSharedAi,
} from './aiConfig';
import {
  appendToolExecutionRound,
  buildManagedConversationContext,
} from './contextManager';
import type { ToolInvocationResult, ToolRegistry } from './toolRegistry';

export interface ChatRequestPayload {
  message: string;
  userName?: string;
  modelOption?: ModelOption;
  voice?: string;
  voiceStyle?: VoiceStyle;
  personality?: PersonalityMode;
  preferredLanguage?: PreferredLanguage;
  responseLength?: ResponseLength;
  speechRate?: number;
  orbIntensity?: OrbIntensity;
  zenMode?: boolean;
  soundEffects?: boolean;
  reducedMotion?: boolean;
  overlayEnabled?: boolean;
  wakeWordEnabled?: boolean;
  history?: unknown;
  primeContacts?: PrimeContact[];
  deviceState?: Partial<DeviceState>;
  memories?: MemoryEntry[];
}

export interface ChatResponsePayload {
  text: string;
  toolResults: ToolExecutionSummary[];
  pendingConfirmation?: PendingToolConfirmation;
  memoryPatches: MemoryPatch[];
  deviceStatePatch?: Partial<DeviceState>;
  settingsPatch?: SettingsPatch;
  actionUrl?: string;
  actionLabel?: string;
  openSettings?: boolean;
  contextMeta: {
    usedTurns: number;
    truncatedTurns: number;
    toolRounds: number;
  };
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`${label} timed out after ${Math.round(timeoutMs / 1000)}s`));
    }, timeoutMs);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

export function sanitizePrimeContacts(raw: unknown): PrimeContact[] {
  if (!Array.isArray(raw)) return [];
  const clean: PrimeContact[] = [];
  for (const item of raw.slice(0, 20)) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Partial<PrimeContact>;
    const id = typeof r.id === 'string' ? r.id.slice(0, 64) : String(clean.length);
    const name = typeof r.name === 'string' ? r.name.trim().slice(0, 80) : '';
    const number = typeof r.number === 'string' ? r.number.trim().slice(0, 32) : '';
    if (!name || !number) continue;
    clean.push({ id, name, number });
  }
  return clean;
}

export function sanitizeDeviceState(raw: unknown): DeviceState {
  const rec = raw && typeof raw === 'object' ? (raw as Partial<DeviceState>) : {};
  return {
    volume:
      typeof rec.volume === 'number' && Number.isFinite(rec.volume)
        ? Math.min(100, Math.max(0, Math.round(rec.volume)))
        : 85,
    flashlightOn: Boolean(rec.flashlightOn),
    wifiOn: rec.wifiOn === undefined ? true : Boolean(rec.wifiOn),
    bluetoothOn: Boolean(rec.bluetoothOn),
    activeApp: typeof rec.activeApp === 'string' ? rec.activeApp.slice(0, 60) : null,
  };
}

export function sanitizeMemories(raw: unknown): MemoryEntry[] {
  if (!Array.isArray(raw)) return [];
  const clean: MemoryEntry[] = [];
  for (const item of raw.slice(0, 40)) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Partial<MemoryEntry>;
    const key = typeof r.key === 'string' ? r.key.trim().slice(0, 80) : '';
    const value = typeof r.value === 'string' ? r.value.trim().slice(0, 300) : '';
    if (!key || !value) continue;
    const cat =
      r.category === 'preference' ||
      r.category === 'fact' ||
      r.category === 'contact_note' ||
      r.category === 'routine'
        ? r.category
        : 'fact';
    clean.push({
      id: typeof r.id === 'string' ? r.id.slice(0, 64) : `m-${clean.length}`,
      key,
      value,
      category: cat,
      source: r.source === 'assistant' ? 'assistant' : 'user',
      createdAt: typeof r.createdAt === 'number' ? r.createdAt : Date.now(),
      updatedAt: typeof r.updatedAt === 'number' ? r.updatedAt : Date.now(),
    });
  }
  return clean;
}

export async function runMoshiChatWithTools(
  payload: ChatRequestPayload,
  registry: ToolRegistry
): Promise<ChatResponsePayload> {
  if (!getGeminiApiKey()) {
    throw Object.assign(
      new Error('Gemini API key is not configured in environment secrets.'),
      { statusCode: 503 }
    );
  }

  const primeContacts = sanitizePrimeContacts(payload.primeContacts);
  const deviceState = sanitizeDeviceState(payload.deviceState);
  const memories = sanitizeMemories(payload.memories);

  const systemInstruction = buildMoshiSystemPrompt({
    userName: payload.userName,
    modelOption: payload.modelOption,
    voice: payload.voice,
    voiceStyle: payload.voiceStyle,
    personality: payload.personality,
    preferredLanguage: payload.preferredLanguage,
    responseLength: payload.responseLength,
    speechRate: payload.speechRate,
    orbIntensity: payload.orbIntensity,
    zenMode: payload.zenMode,
    soundEffects: payload.soundEffects,
    reducedMotion: payload.reducedMotion,
    overlayEnabled: payload.overlayEnabled,
    wakeWordEnabled: payload.wakeWordEnabled,
    memories,
    mode: 'chat_with_tools',
  });

  const managed = buildManagedConversationContext(payload.history, payload.message, {
    maxTurns: AI_MODEL_CONFIG.maxHistoryTurns,
    maxTotalChars: AI_MODEL_CONFIG.maxHistoryTotalChars,
  });

  let contents: Content[] = managed.allContents;
  const declarations = registry.getDeclarations();
  const toolResults: ToolExecutionSummary[] = [];
  const memoryPatches: MemoryPatch[] = [];
  let deviceStatePatch: Partial<DeviceState> | undefined;
  let settingsPatch: SettingsPatch | undefined;
  let pendingConfirmation: PendingToolConfirmation | undefined;
  let actionUrl: string | undefined;
  let actionLabel: string | undefined;
  let openSettings = false;
  let toolRounds = 0;

  let finalText = '';

  for (let round = 0; round <= AI_MODEL_CONFIG.maxToolRounds; round++) {
    const response = await withTimeout(
      getSharedAi().models.generateContent({
        model: AI_MODEL_CONFIG.textModel,
        contents,
        config: {
          systemInstruction,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          tools: [{ functionDeclarations: declarations }],
        },
      }),
      AI_MODEL_CONFIG.chatTimeoutMs,
      'Gemini chat generation'
    );

    const functionCalls = response.functionCalls;
    const candidateContent = response.candidates?.[0]?.content;

    if (!functionCalls || functionCalls.length === 0 || !candidateContent) {
      finalText = (response.text ?? '').trim();
      break;
    }

    toolRounds += 1;
    const responseParts: Part[] = [];

    for (const call of functionCalls) {
      const toolName = call.name ?? 'unknown';
      const outcome: ToolInvocationResult = await registry.invoke(
        toolName,
        call.args ?? {},
        {
          primeContacts,
          deviceState: { ...deviceState, ...deviceStatePatch },
          memories,
        }
      );

      toolResults.push({
        toolName: outcome.toolName,
        status: outcome.status,
        executionMode: outcome.executionMode,
        message: outcome.message,
        actionUrl: outcome.actionUrl,
        actionLabel: outcome.actionLabel,
        openSettings: outcome.openSettings,
        deviceStatePatch: outcome.deviceStatePatch,
      });

      if (outcome.pendingConfirmation && !pendingConfirmation) {
        pendingConfirmation = outcome.pendingConfirmation;
      }
      if (outcome.deviceStatePatch) {
        deviceStatePatch = { ...deviceStatePatch, ...outcome.deviceStatePatch };
      }
      if (outcome.settingsPatch) {
        settingsPatch = { ...settingsPatch, ...outcome.settingsPatch };
      }
      if (outcome.memoryPatches?.length) {
        memoryPatches.push(...outcome.memoryPatches);
      }
      if (outcome.actionUrl) {
        actionUrl = outcome.actionUrl;
        actionLabel = outcome.actionLabel;
      }
      if (outcome.openSettings) {
        openSettings = true;
      }

      responseParts.push({
        functionResponse: {
          id: call.id,
          name: toolName,
          response: {
            status: outcome.status,
            executionMode: outcome.executionMode,
            message: outcome.message,
            ...(outcome.data ? { data: outcome.data } : {}),
            ...(outcome.pendingConfirmation
              ? {
                  requiresConfirmation: true,
                  confirmationTitle: outcome.pendingConfirmation.title,
                }
              : {}),
          },
        },
      });
    }

    contents = appendToolExecutionRound(contents, candidateContent, responseParts);

    // On final allowed round, request concise natural summary if no text yet
    if (round === AI_MODEL_CONFIG.maxToolRounds) {
      const summaryResponse = await withTimeout(
        getSharedAi().models.generateContent({
          model: AI_MODEL_CONFIG.textModel,
          contents,
          config: {
            systemInstruction,
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          },
        }),
        AI_MODEL_CONFIG.chatTimeoutMs,
        'Gemini tool follow-up'
      );
      finalText = (summaryResponse.text ?? '').trim();
    }
  }

  if (!finalText && toolResults.length > 0) {
    finalText = toolResults.map((r) => r.message).join(' ');
  }

  return {
    text: finalText || 'Main sun rahi hoon, bataiye kya madad karun?',
    toolResults,
    ...(pendingConfirmation ? { pendingConfirmation } : {}),
    memoryPatches,
    ...(deviceStatePatch ? { deviceStatePatch } : {}),
    ...(settingsPatch ? { settingsPatch } : {}),
    ...(actionUrl ? { actionUrl, actionLabel } : {}),
    ...(openSettings ? { openSettings: true } : {}),
    contextMeta: {
      usedTurns: managed.historyContents.length,
      truncatedTurns: managed.truncatedTurns,
      toolRounds,
    },
  };
}
