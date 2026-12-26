import type { MemoryEntry } from '../types/moshi';

export type NativeEventName =
  | 'onNativeReady'
  | 'onCredentialState'
  | 'onLiveToken'
  | 'onMobileActionResult'
  | 'onLiveServiceState'
  | 'onCharacterState'
  | 'onCharacterImportResult'
  | 'onPermissionResult'
  | 'onSecurityNotice'
  | 'onAudioAmplitude'
  | 'onVoiceTranscript'
  | 'onVoiceTurnComplete'
  | 'onVoiceError'
  | 'onMemoriesCleared'
  | 'onAgentUpdate'
  | 'onNativeChatResult'
  | 'onProviderTestResult'
  | 'onTtsEvent'
  | 'onSpeechFallbackEvent';

export interface MoshiNativeState {
  platform: 'android' | 'web';
  phase: 'C' | 'D';
  origin: string;
  characterState: string;
  liveServiceRunning: boolean;
  nativeVoiceActive?: boolean;
  nativeVoiceSetupComplete?: boolean;
  overlayVisible: boolean;
  brainModel?: string;
  liveModel?: string;
  apiKeyConfigured?: boolean;
  maskedApiKey?: string;
  brainModel?: string;
  liveModel?: string;
  apiKeyConfigured?: boolean;
  maskedApiKey?: string;
  credential: {
    isConfigured: boolean;
    isVerified: boolean;
    verifiedModel: string;
    providerErrorCode: string;
  };
  permissions: {
    recordAudio: boolean;
    readContacts: boolean;
    postNotifications: boolean;
    overlay: boolean;
    accessibility?: boolean;
    accessibilityConnected?: boolean;
  };
  importedCharacterCount: number;
  legacySlots: {
    audioEngine: string;
    commandParser: string;
    liveTransport?: string;
    memoryStore?: string;
    accessibility: string;
    callMonitor: string;
  };
}

export interface BridgeAck {
  ok: boolean;
  pending?: boolean;
  accepted?: boolean;
  requested?: boolean;
  muted?: boolean;
  deleted?: boolean;
  syncedCount?: number;
  requestId?: string;
  id?: string;
  code?: string;
  message?: string;
  pickerLaunched?: boolean;
  pendingConfirmation?: boolean;
  matched?: boolean;
  type?: string;
  params?: Record<string, string>;
  requiresConfirmation?: boolean;
  memories?: MemoryEntry[];
  result?: Record<string, unknown>;
}

export interface NativeVoiceSessionConfig {
  modelId?: string;
  voiceName?: string;
  voiceStyle?: string;
  userName?: string;
  personality?: string;
}

interface RawMoshiNativeInterface {
  getState?: () => string;
  configureKey?: (key: string, model: string) => string;
  checkConnection?: (model: string) => string;
  clearKey?: () => string;
  saveProviderKey?: (providerId: string, key: string) => string;
  removeProviderKey?: (providerId: string) => string;
  getProviderStatuses?: () => string;
  testProviderConnection?: (providerId: string, model: string) => string;
  sendMultiBrainChat?: (requestId: string, payloadJson: string) => string;
  mintLiveToken?: () => string;
  sendNativeChat?: (requestId: string, payloadJson: string) => string;
  mobileAction?: (id: string, name: string, argsJson: string) => string;
  cancelMobileAction?: (id: string) => string;
  startLiveSession?: () => string;
  stopLiveSession?: () => string;
  startNativeVoicePipeline?: (configJson: string) => string;
  stopNativeVoicePipeline?: () => string;
  setNativeVoiceMuted?: (muted: boolean) => string;
  sendNativeVoiceText?: (text: string) => string;
  interruptNativeVoice?: () => string;
  speakNativeText?: (text: string, language: string, speechRate: number) => string;
  stopNativeSpeech?: () => string;
  getGeminiConfig?: () => string;
  saveGeminiConfig?: (brainModel: string, liveModel: string) => string;
  listGeminiModels?: () => string;
  getVoiceDiagnostics?: () => string;
  testSpeaker?: () => string;
  testMicrophone?: (durationMs: number) => string;
  testWelcomeVoice?: (text: string) => string;
  restartVoiceEngine?: () => string;
  reconnectGeminiLive?: () => string;
  startSpeechFallback?: (languageTag: string) => string;
  stopSpeechFallback?: () => string;
  parseOfflineCommand?: (text: string) => string;
  executeParsedCommand?: (id: string, text: string) => string;
  listNativeMemories?: () => string;
  upsertNativeMemory?: (key: string, value: string, category: string, source: string) => string;
  deleteNativeMemory?: (id: string) => string;
  clearNativeMemories?: () => string;
  syncMemoriesFromWeb?: (rawJson: string) => string;
  saveMoshiPrefsNative?: (rawJson: string) => string;
  loadMoshiPrefsNative?: () => string;
  requestCharacterImport?: () => string;
  listImportedCharacters?: () => string;
  deleteImportedCharacter?: (id: string) => string;
  openAppSettings?: () => string;
  openOverlaySettings?: () => string;
  openBatterySettings?: () => string;
  openAccessibilitySettings?: () => string;
  getScreenContext?: () => string;
  startAutonomousTask?: (goal: string) => string;
  stopAutonomousTask?: () => string;
  confirmAutonomousStep?: (approved: boolean) => string;
  getAutonomousTaskState?: () => string;
}

export interface MoshiBridgeHostWindow {
  MoshiNative?: RawMoshiNativeInterface;
  MoshiEvents?: Partial<Record<NativeEventName, (payload: unknown) => void>>;
}

function getHostWindow(): MoshiBridgeHostWindow | null {
  if (typeof globalThis === 'undefined') return null;
  const candidate = (globalThis as { window?: MoshiBridgeHostWindow }).window;
  return candidate ?? null;
}

function parseAck(raw: string | undefined, fallbackError: string): BridgeAck {
  if (!raw) {
    return { ok: false, code: 'UNAVAILABLE', message: fallbackError };
  }
  try {
    return JSON.parse(raw) as BridgeAck;
  } catch {
    return { ok: false, code: 'INVALID_BRIDGE_RESPONSE', message: 'Malformed native bridge JSON.' };
  }
}

export function isAndroidNativeHost(): boolean {
  const host = getHostWindow();
  return Boolean(host?.MoshiNative && typeof host.MoshiNative.getState === 'function');
}

export function getNativeBridgeState(): MoshiNativeState {
  const host = getHostWindow();
  if (host?.MoshiNative?.getState) {
    try {
      return JSON.parse(host.MoshiNative.getState()) as MoshiNativeState;
    } catch {
      // Fall through to safe web baseline
    }
  }
  return {
    platform: 'web',
    phase: 'D',
    origin: typeof globalThis !== 'undefined' && 'location' in globalThis
      ? String((globalThis as { location?: { origin?: string } }).location?.origin ?? 'web')
      : 'web',
    characterState: 'IDLE',
    liveServiceRunning: false,
    nativeVoiceActive: false,
    overlayVisible: false,
    credential: {
      isConfigured: false,
      isVerified: false,
      verifiedModel: '',
      providerErrorCode: '',
    },
    permissions: {
      recordAudio: false,
      readContacts: false,
      postNotifications: false,
      overlay: false,
    },
    importedCharacterCount: 0,
    legacySlots: {
      audioEngine: 'web_audio_engine',
      commandParser: 'server_tool_registry',
      liveTransport: 'web_ws_proxy',
      memoryStore: 'local_storage',
      accessibility: 'unavailable_on_web',
      callMonitor: 'unavailable_on_web',
    },
  };
}

export function subscribeNativeEvent<T = Record<string, unknown>>(
  eventName: NativeEventName,
  handler: (payload: T) => void
): () => void {
  const host = getHostWindow();
  if (!host) return () => {};
  host.MoshiEvents = host.MoshiEvents ?? {};
  const previous = host.MoshiEvents[eventName];
  host.MoshiEvents[eventName] = (payload: unknown) => {
    if (previous) previous(payload);
    handler(payload as T);
  };
  return () => {
    if (host.MoshiEvents) {
      if (previous) {
        host.MoshiEvents[eventName] = previous;
      } else {
        delete host.MoshiEvents[eventName];
      }
    }
  };
}

export function invokeNativeMobileAction(
  id: string,
  args: Record<string, unknown>
): BridgeAck {
  if (!/^[A-Za-z0-9-]{1,80}$/.test(id)) {
    return { ok: false, code: 'INVALID_ACTION_ID', message: 'Invalid native action identifier.' };
  }
  const serialized = JSON.stringify(args);
  if (serialized.length > 8192) {
    return { ok: false, code: 'PAYLOAD_TOO_LARGE', message: 'Action payload exceeds 8 KB bridge limit.' };
  }
  const host = getHostWindow();
  if (!host?.MoshiNative?.mobileAction) {
    return { ok: false, code: 'WEB_HOST', message: 'Native Android mobile actions are unavailable in a web browser.' };
  }
  return parseAck(
    host.MoshiNative.mobileAction(id, 'mobile_action', serialized),
    'Native mobileAction call failed.'
  );
}

export function requestNativeLiveToken(): BridgeAck {
  const host = getHostWindow();
  if (!host?.MoshiNative?.mintLiveToken) {
    return { ok: false, code: 'WEB_HOST', message: 'Ephemeral native token minting requires Android host.' };
  }
  return parseAck(host.MoshiNative.mintLiveToken(), 'Native mintLiveToken call failed.');
}

export function sendNativeChat(
  requestId: string,
  payload: {
    message: string;
    model?: string;
    systemPrompt?: string;
    history?: Array<{ isUser: boolean; text: string }>;
  }
): BridgeAck {
  const host = getHostWindow();
  if (!host?.MoshiNative?.sendNativeChat) {
    return {
      ok: false,
      code: 'WEB_HOST',
      message: 'Native Gemini chat requires the Android APK.',
    };
  }
  return parseAck(
    host.MoshiNative.sendNativeChat(requestId, JSON.stringify(payload)),
    'Native chat call failed.'
  );
}

export function requestNativeCharacterImport(): BridgeAck {
  const host = getHostWindow();
  if (!host?.MoshiNative?.requestCharacterImport) {
    return { ok: false, code: 'WEB_HOST', message: 'Native SAF picker requires Android host.' };
  }
  return parseAck(host.MoshiNative.requestCharacterImport(), 'Native character picker failed.');
}

export function startNativeLiveSession(): BridgeAck {
  const host = getHostWindow();
  if (!host?.MoshiNative?.startLiveSession) {
    return { ok: false, code: 'WEB_HOST', message: 'LiveVoiceService requires Android host.' };
  }
  return parseAck(host.MoshiNative.startLiveSession(), 'Native LiveVoiceService start failed.');
}

export function stopNativeLiveSession(): BridgeAck {
  const host = getHostWindow();
  if (!host?.MoshiNative?.stopLiveSession) {
    return { ok: false, code: 'WEB_HOST', message: 'LiveVoiceService requires Android host.' };
  }
  return parseAck(host.MoshiNative.stopLiveSession(), 'Native LiveVoiceService stop failed.');
}

export function startNativeVoicePipeline(config: NativeVoiceSessionConfig = {}): BridgeAck {
  const host = getHostWindow();
  if (!host?.MoshiNative?.startNativeVoicePipeline) {
    return { ok: false, code: 'WEB_HOST', message: 'Native PCM audio pipeline requires Android host.' };
  }
  return parseAck(
    host.MoshiNative.startNativeVoicePipeline(JSON.stringify(config)),
    'Failed to start native voice pipeline.'
  );
}

export function stopNativeVoicePipeline(): BridgeAck {
  const host = getHostWindow();
  if (!host?.MoshiNative?.stopNativeVoicePipeline) {
    return { ok: false, code: 'WEB_HOST', message: 'Native PCM audio pipeline requires Android host.' };
  }
  return parseAck(host.MoshiNative.stopNativeVoicePipeline(), 'Failed to stop native voice pipeline.');
}

export function setNativeVoiceMuted(muted: boolean): BridgeAck {
  const host = getHostWindow();
  if (!host?.MoshiNative?.setNativeVoiceMuted) {
    return { ok: false, code: 'WEB_HOST', message: 'Native mute toggle requires Android host.' };
  }
  return parseAck(host.MoshiNative.setNativeVoiceMuted(muted), 'Failed to update native mute.');
}

export function sendNativeVoiceText(text: string): BridgeAck {
  const clean = text.trim();
  if (!clean || clean.length > 2000) {
    return { ok: false, code: 'INVALID_TEXT', message: 'Text must be between 1 and 2000 characters.' };
  }
  const host = getHostWindow();
  if (!host?.MoshiNative?.sendNativeVoiceText) {
    return { ok: false, code: 'WEB_HOST', message: 'Native Live text requires Android host.' };
  }
  return parseAck(host.MoshiNative.sendNativeVoiceText(clean), 'Failed to send text to native Live.');
}

export function interruptNativeVoice(): BridgeAck {
  const host = getHostWindow();
  if (!host?.MoshiNative?.interruptNativeVoice) {
    return { ok: false, code: 'WEB_HOST', message: 'Native Live interrupt requires Android host.' };
  }
  return parseAck(host.MoshiNative.interruptNativeVoice(), 'Failed to interrupt native Live.');
}

export function speakNativeText(
  text: string,
  options?: { language?: string; speechRate?: number }
): BridgeAck {
  const clean = text.trim();
  if (!clean) {
    return { ok: false, code: 'INVALID_TEXT', message: 'Speech text cannot be empty.' };
  }
  const host = getHostWindow();
  if (!host?.MoshiNative?.speakNativeText) {
    return { ok: false, code: 'WEB_HOST', message: 'Native Android TTS requires Android host.' };
  }
  const lang = options?.language || 'hinglish';
  const rate =
    typeof options?.speechRate === 'number' && Number.isFinite(options.speechRate)
      ? Math.min(1.4, Math.max(0.7, options.speechRate))
      : 1.0;
  return parseAck(
    host.MoshiNative.speakNativeText(clean, lang, rate),
    'Failed to speak reply aloud.'
  );
}

export function stopNativeSpeech(): BridgeAck {
  const host = getHostWindow();
  if (!host?.MoshiNative?.stopNativeSpeech) {
    return { ok: false, code: 'WEB_HOST', message: 'Native Android TTS requires Android host.' };
  }
  return parseAck(host.MoshiNative.stopNativeSpeech(), 'Failed to stop native speech.');
}

export function parseOfflineNativeCommand(text: string): BridgeAck {
  const host = getHostWindow();
  if (!host?.MoshiNative?.parseOfflineCommand) {
    return { ok: false, code: 'WEB_HOST', message: 'Native Hinglish command parser requires Android host.' };
  }
  return parseAck(host.MoshiNative.parseOfflineCommand(text), 'Offline command parser call failed.');
}

export function executeParsedNativeCommand(id: string, text: string): BridgeAck {
  if (!/^[A-Za-z0-9-]{1,80}$/.test(id)) {
    return { ok: false, code: 'INVALID_ACTION_ID', message: 'Invalid command action ID.' };
  }
  const host = getHostWindow();
  if (!host?.MoshiNative?.executeParsedCommand) {
    return { ok: false, code: 'WEB_HOST', message: 'Native device executor requires Android host.' };
  }
  return parseAck(host.MoshiNative.executeParsedCommand(id, text), 'Offline command execution failed.');
}

export function listNativeMemories(): BridgeAck {
  const host = getHostWindow();
  if (!host?.MoshiNative?.listNativeMemories) {
    return { ok: false, code: 'WEB_HOST', message: 'Native SQLite memories require Android host.' };
  }
  return parseAck(host.MoshiNative.listNativeMemories(), 'Failed to load native memories.');
}

export function syncMemoriesToNative(memories: MemoryEntry[]): BridgeAck {
  const host = getHostWindow();
  if (!host?.MoshiNative?.syncMemoriesFromWeb) {
    return { ok: false, code: 'WEB_HOST', message: 'Native SQLite sync requires Android host.' };
  }
  return parseAck(
    host.MoshiNative.syncMemoriesFromWeb(JSON.stringify(memories)),
    'Failed to sync memories to Android SQLite.'
  );
}

export function saveMoshiPrefsToNative(prefsJson: string): BridgeAck {
  const host = getHostWindow();
  if (!host?.MoshiNative?.saveMoshiPrefsNative) {
    return { ok: false, code: 'WEB_HOST', message: 'Native preferences sync requires Android host.' };
  }
  return parseAck(host.MoshiNative.saveMoshiPrefsNative(prefsJson), 'Failed to persist moshi_prefs natively.');
}

export function configureNativeApiKey(apiKey: string, model = 'gemini-2.5-flash'): BridgeAck {
  const host = getHostWindow();
  if (!host?.MoshiNative?.configureKey) {
    return { ok: false, code: 'WEB_HOST', message: 'Android Keystore storage requires Android host.' };
  }
  return parseAck(host.MoshiNative.configureKey(apiKey, model), 'Failed to store Gemini API key.');
}

export function checkNativeConnection(model = 'gemini-2.5-flash'): BridgeAck {
  const host = getHostWindow();
  if (!host?.MoshiNative?.checkConnection) {
    return { ok: false, code: 'WEB_HOST', message: 'Connection check requires Android host.' };
  }
  return parseAck(host.MoshiNative.checkConnection(model), 'Failed to verify Gemini API key.');
}

export function clearNativeApiKey(): BridgeAck {
  const host = getHostWindow();
  if (!host?.MoshiNative?.clearKey) {
    return { ok: false, code: 'WEB_HOST', message: 'Clearing Keystore credentials requires Android host.' };
  }
  return parseAck(host.MoshiNative.clearKey(), 'Failed to clear Gemini API key.');
}

export interface NativeProviderKeyStatus {
  providerId: string;
  configured: boolean;
  source: 'keystore' | 'none';
  maskedKey: string | null;
  updatedAt: number | null;
  lastVerifiedAt: number | null;
  lastLatencyMs: number | null;
  lastError: string | null;
}

export function saveNativeProviderKey(providerId: string, apiKey: string): BridgeAck & {
  providers?: Record<string, NativeProviderKeyStatus>;
} {
  const host = getHostWindow();
  if (!host?.MoshiNative?.saveProviderKey) {
    return { ok: false, code: 'WEB_HOST', message: 'Android Keystore requires Android host.' };
  }
  return parseAck(host.MoshiNative.saveProviderKey(providerId, apiKey), 'Failed to save provider key.') as BridgeAck & {
    providers?: Record<string, NativeProviderKeyStatus>;
  };
}

export function removeNativeProviderKey(providerId: string): BridgeAck & {
  providers?: Record<string, NativeProviderKeyStatus>;
} {
  const host = getHostWindow();
  if (!host?.MoshiNative?.removeProviderKey) {
    return { ok: false, code: 'WEB_HOST', message: 'Android Keystore requires Android host.' };
  }
  return parseAck(host.MoshiNative.removeProviderKey(providerId), 'Failed to remove provider key.') as BridgeAck & {
    providers?: Record<string, NativeProviderKeyStatus>;
  };
}

export function getNativeProviderStatuses(): (BridgeAck & {
  storage?: string;
  providers?: Record<string, NativeProviderKeyStatus>;
}) | null {
  const host = getHostWindow();
  if (!host?.MoshiNative?.getProviderStatuses) return null;
  return parseAck(host.MoshiNative.getProviderStatuses(), 'Failed to load native provider statuses.') as BridgeAck & {
    storage?: string;
    providers?: Record<string, NativeProviderKeyStatus>;
  };
}

export function testNativeProviderConnection(providerId: string, model = ''): BridgeAck {
  const host = getHostWindow();
  if (!host?.MoshiNative?.testProviderConnection) {
    return { ok: false, code: 'WEB_HOST', message: 'Native provider test requires Android host.' };
  }
  return parseAck(
    host.MoshiNative.testProviderConnection(providerId, model),
    'Failed to start provider connection test.'
  );
}

export function sendNativeMultiBrainChat(
  requestId: string,
  payload: {
    message: string;
    systemPrompt?: string;
    priority?: string[];
    models?: Record<string, string>;
    history?: Array<{ isUser?: boolean; role?: string; text: string }>;
  }
): BridgeAck {
  const host = getHostWindow();
  if (!host?.MoshiNative?.sendMultiBrainChat) {
    return { ok: false, code: 'WEB_HOST', message: 'Native multi-brain chat requires Android host.' };
  }
  return parseAck(
    host.MoshiNative.sendMultiBrainChat(requestId, JSON.stringify(payload)),
    'Failed to start native multi-brain chat.'
  );
}

export function openNativeAppSettings(): BridgeAck {
  const host = getHostWindow();
  if (!host?.MoshiNative?.openAppSettings) {
    return { ok: false, code: 'WEB_HOST', message: 'Android app settings require Android host.' };
  }
  return parseAck(host.MoshiNative.openAppSettings(), 'Failed to open app settings.');
}

export function openNativeOverlaySettings(): BridgeAck {
  const host = getHostWindow();
  if (!host?.MoshiNative?.openOverlaySettings) {
    return { ok: false, code: 'WEB_HOST', message: 'Overlay settings require Android host.' };
  }
  return parseAck(host.MoshiNative.openOverlaySettings(), 'Failed to open overlay settings.');
}

export function openNativeBatterySettings(): BridgeAck {
  const host = getHostWindow();
  if (!host?.MoshiNative?.openBatterySettings) {
    return { ok: false, code: 'WEB_HOST', message: 'Battery settings require Android host.' };
  }
  return parseAck(host.MoshiNative.openBatterySettings(), 'Failed to open battery settings.');
}

export function openNativeAccessibilitySettings(): BridgeAck {
  const host = getHostWindow();
  if (!host?.MoshiNative?.openAccessibilitySettings) {
    return { ok: false, code: 'WEB_HOST', message: 'Accessibility settings require Android host.' };
  }
  return parseAck(
    host.MoshiNative.openAccessibilitySettings(),
    'Failed to open Accessibility settings.'
  );
}

export function getNativeScreenContext(): BridgeAck & {
  packageName?: string;
  summary?: string;
  clickableCount?: number;
  editableCount?: number;
  elements?: Array<{
    label: string;
    clickable: boolean;
    editable: boolean;
    password: boolean;
  }>;
} {
  const host = getHostWindow();
  if (!host?.MoshiNative?.getScreenContext) {
    return {
      ok: false,
      code: 'WEB_HOST',
      message: 'Screen reading requires the Android app with Accessibility enabled.',
    };
  }
  return parseAck(
    host.MoshiNative.getScreenContext(),
    'Failed to read active Android screen.'
  ) as BridgeAck & {
    packageName?: string;
    summary?: string;
    clickableCount?: number;
    editableCount?: number;
    elements?: Array<{
      label: string;
      clickable: boolean;
      editable: boolean;
      password: boolean;
    }>;
  };
}

export interface AutonomousAgentStepLog {
  step: number;
  caption: string;
  action: string;
  message: string;
  ok: boolean;
  timestamp: number;
}

export interface AutonomousAgentState {
  running: boolean;
  status: string;
  goal: string;
  step: number;
  maxSteps: number;
  caption: string;
  awaitingConfirmation: boolean;
  pendingLabel: string;
  steps: AutonomousAgentStepLog[];
}

export function startNativeAutonomousTask(goal: string): BridgeAck {
  const host = getHostWindow();
  if (!host?.MoshiNative?.startAutonomousTask) {
    return {
      ok: false,
      code: 'WEB_HOST',
      message: 'Autonomous cross-app control requires the installed Android APK.',
    };
  }
  return parseAck(
    host.MoshiNative.startAutonomousTask(goal),
    'Failed to start autonomous agent.'
  );
}

export function stopNativeAutonomousTask(): BridgeAck {
  const host = getHostWindow();
  if (!host?.MoshiNative?.stopAutonomousTask) {
    return { ok: false, code: 'WEB_HOST', message: 'Requires Android host.' };
  }
  return parseAck(host.MoshiNative.stopAutonomousTask(), 'Failed to stop autonomous agent.');
}

export function confirmNativeAutonomousStep(approved: boolean): BridgeAck {
  const host = getHostWindow();
  if (!host?.MoshiNative?.confirmAutonomousStep) {
    return { ok: false, code: 'WEB_HOST', message: 'Requires Android host.' };
  }
  return parseAck(
    host.MoshiNative.confirmAutonomousStep(approved),
    'Failed to send confirmation to autonomous agent.'
  );
}

export function getNativeAutonomousTaskState(): AutonomousAgentState | null {
  const host = getHostWindow();
  if (!host?.MoshiNative?.getAutonomousTaskState) return null;
  try {
    return JSON.parse(host.MoshiNative.getAutonomousTaskState()) as AutonomousAgentState;
  } catch {
    return null;
  }
}

export function getGeminiConfigNative(): {
  ok: boolean;
  brainModel?: string;
  liveModel?: string;
  configured?: boolean;
} | null {
  const host = getHostWindow();
  if (!host?.MoshiNative?.getGeminiConfig) return null;
  try {
    return JSON.parse(host.MoshiNative.getGeminiConfig());
  } catch {
    return null;
  }
}

export function saveGeminiConfigNative(brainModel: string, liveModel: string): BridgeAck {
  const host = getHostWindow();
  if (!host?.MoshiNative?.saveGeminiConfig) {
    return { ok: false, code: 'WEB_HOST', message: 'Native config requires Android host.' };
  }
  return parseAck(host.MoshiNative.saveGeminiConfig(brainModel, liveModel), 'Failed to save Gemini config.');
}

export function listGeminiModelsNative(): {
  brainModels: Array<{ id: string; label: string; description: string; role: 'brain' | 'live'; verified: boolean }>;
  liveModels: Array<{ id: string; label: string; description: string; role: 'brain' | 'live'; verified: boolean }>;
  source: 'api' | 'fallback';
  warning?: string;
} | null {
  const host = getHostWindow();
  if (!host?.MoshiNative?.listGeminiModels) return null;
  try {
    return JSON.parse(host.MoshiNative.listGeminiModels());
  } catch {
    return null;
  }
}

export function getVoiceDiagnosticsNative(): Record<string, unknown> | null {
  const host = getHostWindow();
  if (!host?.MoshiNative?.getVoiceDiagnostics) return null;
  try {
    return JSON.parse(host.MoshiNative.getVoiceDiagnostics()) as Record<string, unknown>;
  } catch {
    return null;
  }
}

export function testSpeakerNative(): { ok: boolean; message?: string } | null {
  const host = getHostWindow();
  if (!host?.MoshiNative?.testSpeaker) return null;
  try {
    return JSON.parse(host.MoshiNative.testSpeaker());
  } catch {
    return null;
  }
}

export function testMicrophoneNative(durationMs = 1000): {
  ok: boolean;
  message?: string;
  rms?: number;
  frames?: number;
} | null {
  const host = getHostWindow();
  if (!host?.MoshiNative?.testMicrophone) return null;
  try {
    return JSON.parse(host.MoshiNative.testMicrophone(durationMs));
  } catch {
    return null;
  }
}

export function testWelcomeVoiceNative(text = 'Welcome sir, how can I help you?'): {
  ok: boolean;
  message?: string;
} | null {
  const host = getHostWindow();
  if (!host?.MoshiNative?.testWelcomeVoice) return null;
  try {
    return JSON.parse(host.MoshiNative.testWelcomeVoice(text));
  } catch {
    return null;
  }
}

export function restartVoiceEngineNative(): { ok: boolean; message?: string } | null {
  const host = getHostWindow();
  if (!host?.MoshiNative?.restartVoiceEngine) return null;
  try {
    return JSON.parse(host.MoshiNative.restartVoiceEngine());
  } catch {
    return null;
  }
}

export function reconnectGeminiLiveNative(): { ok: boolean; message?: string } | null {
  const host = getHostWindow();
  if (!host?.MoshiNative?.reconnectGeminiLive) return null;
  try {
    return JSON.parse(host.MoshiNative.reconnectGeminiLive());
  } catch {
    return null;
  }
}

export function startSpeechFallbackNative(languageTag = 'en-IN'): BridgeAck {
  const host = getHostWindow();
  if (!host?.MoshiNative?.startSpeechFallback) {
    return { ok: false, code: 'WEB_HOST', message: 'Speech fallback requires Android host.' };
  }
  return parseAck(host.MoshiNative.startSpeechFallback(languageTag), 'Failed to start Speech fallback.');
}

export function stopSpeechFallbackNative(): BridgeAck {
  const host = getHostWindow();
  if (!host?.MoshiNative?.stopSpeechFallback) {
    return { ok: false, code: 'WEB_HOST', message: 'Speech fallback requires Android host.' };
  }
  return parseAck(host.MoshiNative.stopSpeechFallback(), 'Failed to stop Speech fallback.');
}

export function getGeminiConfigNative(): {
  ok: boolean;
  brainModel?: string;
  liveModel?: string;
  configured?: boolean;
} | null {
  const host = getHostWindow();
  if (!host?.MoshiNative?.getGeminiConfig) return null;
  try {
    return JSON.parse(host.MoshiNative.getGeminiConfig());
  } catch {
    return null;
  }
}

export function saveGeminiConfigNative(brainModel: string, liveModel: string): BridgeAck {
  const host = getHostWindow();
  if (!host?.MoshiNative?.saveGeminiConfig) {
    return { ok: false, code: 'WEB_HOST', message: 'Native config requires Android host.' };
  }
  return parseAck(host.MoshiNative.saveGeminiConfig(brainModel, liveModel), 'Failed to save Gemini config.');
}

export function listGeminiModelsNative(): {
  brainModels: Array<{ id: string; label: string; description: string; role: 'brain' | 'live'; verified: boolean }>;
  liveModels: Array<{ id: string; label: string; description: string; role: 'brain' | 'live'; verified: boolean }>;
  source: 'api' | 'fallback';
  warning?: string;
} | null {
  const host = getHostWindow();
  if (!host?.MoshiNative?.listGeminiModels) return null;
  try {
    return JSON.parse(host.MoshiNative.listGeminiModels());
  } catch {
    return null;
  }
}

export function getVoiceDiagnosticsNative(): Record<string, unknown> | null {
  const host = getHostWindow();
  if (!host?.MoshiNative?.getVoiceDiagnostics) return null;
  try {
    return JSON.parse(host.MoshiNative.getVoiceDiagnostics()) as Record<string, unknown>;
  } catch {
    return null;
  }
}

export function testSpeakerNative(): { ok: boolean; message?: string } | null {
  const host = getHostWindow();
  if (!host?.MoshiNative?.testSpeaker) return null;
  try {
    return JSON.parse(host.MoshiNative.testSpeaker());
  } catch {
    return null;
  }
}

export function testMicrophoneNative(durationMs = 1000): {
  ok: boolean;
  message?: string;
  rms?: number;
  frames?: number;
} | null {
  const host = getHostWindow();
  if (!host?.MoshiNative?.testMicrophone) return null;
  try {
    return JSON.parse(host.MoshiNative.testMicrophone(durationMs));
  } catch {
    return null;
  }
}

export function testWelcomeVoiceNative(text = 'Welcome sir, how can I help you?'): {
  ok: boolean;
  message?: string;
} | null {
  const host = getHostWindow();
  if (!host?.MoshiNative?.testWelcomeVoice) return null;
  try {
    return JSON.parse(host.MoshiNative.testWelcomeVoice(text));
  } catch {
    return null;
  }
}

export function restartVoiceEngineNative(): { ok: boolean; message?: string } | null {
  const host = getHostWindow();
  if (!host?.MoshiNative?.restartVoiceEngine) return null;
  try {
    return JSON.parse(host.MoshiNative.restartVoiceEngine());
  } catch {
    return null;
  }
}

export function reconnectGeminiLiveNative(): { ok: boolean; message?: string } | null {
  const host = getHostWindow();
  if (!host?.MoshiNative?.reconnectGeminiLive) return null;
  try {
    return JSON.parse(host.MoshiNative.reconnectGeminiLive());
  } catch {
    return null;
  }
}

export function startSpeechFallbackNative(languageTag = 'en-IN'): BridgeAck {
  const host = getHostWindow();
  if (!host?.MoshiNative?.startSpeechFallback) {
    return { ok: false, code: 'WEB_HOST', message: 'Speech fallback requires Android host.' };
  }
  return parseAck(host.MoshiNative.startSpeechFallback(languageTag), 'Failed to start Speech fallback.');
}

export function stopSpeechFallbackNative(): BridgeAck {
  const host = getHostWindow();
  if (!host?.MoshiNative?.stopSpeechFallback) {
    return { ok: false, code: 'WEB_HOST', message: 'Speech fallback requires Android host.' };
  }
  return parseAck(host.MoshiNative.stopSpeechFallback(), 'Failed to stop Speech fallback.');
}
