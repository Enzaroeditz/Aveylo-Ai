import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { BackupVoicePipeline } from './ai/backupVoicePipeline';
import { IshaAudioEngine } from './ai/ishaAudioEngine';
import { IshaLiveClient, type IshaLiveConfig } from './ai/ishaLiveClient';
import { IshaWakeWordListener, isWakeWordSupported } from './ai/ishaWakeWord';
import {
  AiConfigurationRequiredError,
  streamMultiBrainResponse,
} from './ai/multiBrainClient';
import {
  GEMINI_KEY_MISSING_MESSAGE,
  resolveAssistantState,
} from './state/assistantStateManager';
import {
  loadGeminiModelConfig,
  saveGeminiModelConfig,
} from './config/geminiConfig';
import { geminiTtsPlayer, splitIntoSpeakableSentences } from './ai/ttsPlayer';
import { customizationEngine, type CustomizationHandlers } from './customization/CustomizationEngine';
import { resolveVoiceCustomizationCommand } from './customization/CommandResolver';
import {
  deleteFavoritePreset,
  findPresetByName,
  loadFavoritePresets,
  saveUserPreset,
} from './customization/FavoritePresets';
import type { ClarificationPrompt, CustomizationSnapshot, FavoritePreset } from './customization/CustomizationTypes';
import { DEFAULT_TYPOGRAPHY_SETTINGS } from './utils/typographySettings';
import {
  confirmNativeAutonomousStep,
  getGeminiConfigNative,
  getGeminiConfigNative,
  getNativeAutonomousTaskState,
  getNativeBridgeState,
  getNativeProviderStatuses,
  isAndroidNativeHost,
  startNativeAutonomousTask,
  startNativeVoicePipeline,
  stopNativeAutonomousTask,
  stopNativeVoicePipeline,
  subscribeNativeEvent,
  type AutonomousAgentState,
} from './bridge/moshiNativeBridge';
import { connectionManager } from './services/connectionManager';
import { AutomationView } from './components/AutomationView';
import { IshaDiagnosticsScreen } from './components/isha/IshaDiagnosticsScreen';
import { MemoryView } from './components/MemoryView';
import { MoshiChat } from './components/MoshiChat';
import { MoshiHome } from './components/MoshiHome';
import { MoshiNavigation } from './components/MoshiNavigation';
import { SettingsModal } from './components/SettingsModal';
import { loadSavedRoutingPrefs } from './components/settings/AiEngineManagementPage';
import { ThemeBackdrop } from './components/ThemeBackdrop';
import { AveyloStartupOverlay } from './components/startup/AveyloStartupOverlay';
import {
  getLastStartupDate,
  getTodayDateKey,
  hasStartupPlayedThisSession,
  markStartupDate,
  markStartupPlayedThisSession,
  shouldPlayStartup,
} from './startup/startupManager';
import { SentinelModeView } from './components/ultron/SentinelModeView';
import { UltronBeastModeView } from './components/ultron/UltronBeastModeView';
import { loadCreatorProfile, PUBLIC_BRANDING } from './config/identity';
import type { SentinelStats } from './holograms/sentinel/SentinelTypes';
import { applyThemeCssVars } from './theme/moshiTheme';
import type {
  IshaDiagnosticEvent,
  IshaLatencyMetrics,
  IshaMemoryItem,
  IshaOrbState,
  IshaSpeakingStyle,
} from './types/isha';
import type {
  AccentTone,
  CharacterState,
  ChatMessage,
  DeviceState,
  MemoryCategory,
  MemoryEntry,
  MoshiSettings,
  NavSection,
  VoiceStyle,
} from './types/moshi';
import { getEncryptionStatus, saveSecureItem } from './utils/cryptoMemory';
import {
  DEFAULT_HOLOGRAM_PROFILES,
  loadHologramProfiles,
  loadInterfaceMode,
  loadPerformanceProfile,
  loadSelectedHologram,
  loadStartupSettings,
  saveHologramProfiles,
  saveInterfaceMode,
  savePerformanceProfile,
  saveSelectedHologram,
  saveStartupSettings,
  type AppInterfaceMode,
  type HologramProfile,
  type HologramRendererId,
  type PerformanceProfile,
  type StartupAnimationStyle,
  type StartupSettings,
} from './utils/hologramSettings';
import { memoryStore } from './utils/memoryStore';
import { loadSettingsWithMeta, saveSettings } from './utils/storage';
import {
  applyTypographyCssVars,
  loadTypographySettings,
  saveTypographySettings,
  type TypographySettings,
} from './utils/typographySettings';

const ENCRYPTED_MEMORIES_KEY = 'isha_memories_enc_v1';

const INITIAL_METRICS: IshaLatencyMetrics = {
  wsConnectMs: null,
  lastFirstAudioMs: null,
  avgFirstAudioMs: null,
  samples: [],
  reconnectCount: 0,
  inputSampleRate: 16000,
  outputSampleRate: 24000,
  echoCancellation: true,
  noiseSuppression: true,
  autoGainControl: true,
  micRms: 0,
  outputRms: 0,
  vadActive: false,
  bargeInCount: 0,
};

function uid(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function mapVoiceStyleToIsha(style: VoiceStyle): IshaSpeakingStyle {
  switch (style) {
    case 'cute_warm':
      return 'gentle';
    case 'japanese_girl':
      return 'warm';
    case 'vtuber':
      return 'playful';
    default:
      return 'warm';
  }
}

function mapMemoryToIsha(entry: MemoryEntry): IshaMemoryItem {
  const cat =
    entry.category === 'contact_note'
      ? 'profile'
      : entry.category === 'preference'
        ? 'preference'
        : entry.category === 'routine'
          ? 'routine'
          : 'fact';
  return {
    id: entry.id,
    key: entry.key,
    value: entry.value,
    category: cat,
    tier: 'long_term',
    createdAt: entry.createdAt,
    updatedAt: entry.updatedAt,
  };
}

function mapOrbToCharacterState(
  orb: IshaOrbState,
  isSleeping: boolean
): CharacterState {
  if (isSleeping) return 'SLEEPING';
  switch (orb) {
    case 'LISTENING':
    case 'INTERRUPTED':
      return 'LISTENING';
    case 'THINKING':
      return 'THINKING';
    case 'SPEAKING':
      return 'SPEAKING';
    case 'OFFLINE':
      return 'OFFLINE';
    default:
      return 'IDLE';
  }
}

function detectLocalModeOrThemeCommand(
  input: string
): { interfaceMode?: AppInterfaceMode; accentTone?: AccentTone; label: string } | null {
  const lower = input.toLowerCase().trim();
  if (/\b(beast mode|ultron mode|enter ultron|open ultron|hologram mode|hud mode)\b/.test(lower)) {
    return { interfaceMode: 'beast', label: 'Switched to AVEYLO — ULTRON BEAST MODE.' };
  }
  if (/\b(sentinel mode|humanoid mode|open sentinel|enter sentinel)\b/.test(lower)) {
    return { interfaceMode: 'sentinel', label: 'Switched to AVEYLO SENTINEL.' };
  }
  if (/\b(aveylo classic|aveylo mode|classic mode|original mode|exit ultron|exit beast|normal mode)\b/.test(lower)) {
    return { interfaceMode: 'classic', label: 'Switched to AVEYLO CLASSIC.' };
  }
  if (/\b(sakura|pink petals|blossom)\b/.test(lower) && /\b(theme|vibe|mode|color|set)\b/.test(lower)) {
    return { accentTone: 'sakura', label: 'Theme set to Sakura Petals.' };
  }
  if (/\b(emerald|botanical|green leaf|forest)\b/.test(lower) && /\b(theme|vibe|mode|color|set)\b/.test(lower)) {
    return { accentTone: 'botanical', label: 'Theme set to Emerald Leaf.' };
  }
  if (/\b(golden feast|diner|burger|pizza|amber)\b/.test(lower) && /\b(theme|vibe|mode|color|set)\b/.test(lower)) {
    return { accentTone: 'diner', label: 'Theme set to Golden Feast.' };
  }
  if (/\b(ultron prime|crimson core|ultron vibe|red theme)\b/.test(lower)) {
    return { accentTone: 'ultron', label: 'Theme set to Ultron Prime.' };
  }
  return null;
}

export function App() {
  // Initial settings & persistent three-mode state
  const initialLoad = useMemo(() => loadSettingsWithMeta(), []);
  const [settings, setSettings] = useState<MoshiSettings>(initialLoad.settings);
  const [migratedFromLegacy] = useState(initialLoad.migratedFromLegacy);
  const [interfaceMode, setInterfaceMode] = useState<AppInterfaceMode>(() => loadInterfaceMode());
  const [typography, setTypography] = useState<TypographySettings>(() => loadTypographySettings());
  const [selectedHologram, setSelectedHologram] = useState<HologramRendererId>(() =>
    loadSelectedHologram()
  );
  const [hologramProfiles, setHologramProfiles] = useState<
    Record<HologramRendererId, HologramProfile>
  >(() => loadHologramProfiles());
  const [startupSettings, setStartupSettings] = useState<StartupSettings>(() =>
    loadStartupSettings()
  );
  const [performanceProfile, setPerformanceProfile] = useState<PerformanceProfile>(() =>
    loadPerformanceProfile()
  );
  const [sentinelStats, setSentinelStats] = useState<SentinelStats | null>(null);
  const [presets, setPresets] = useState<FavoritePreset[]>(() => loadFavoritePresets());
  const [canUndo, setCanUndo] = useState(false);
  const [pendingClarification, setPendingClarification] = useState<ClarificationPrompt | null>(null);
  const initialStartupDecision = useMemo(() => {
    const s = loadStartupSettings();
    const isReducedMotion =
      initialLoad.settings.reducedMotion ||
      (typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    const decision = shouldPlayStartup({
      settings: s,
      isColdLaunch: true,
      lastLaunchDate: getLastStartupDate(),
      todayDate: getTodayDateKey(),
      isReducedMotion,
      hasPlayedThisSession: hasStartupPlayedThisSession(),
    });
    return decision;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [startupOverlay, setStartupOverlay] = useState<'brand' | 'beast' | null>(() => {
    if (!initialStartupDecision.shouldPlay) return null;
    markStartupPlayedThisSession();
    markStartupDate(getTodayDateKey());
    return loadInterfaceMode() === 'beast' ? 'beast' : 'brand';
  });
  const [startupEffectiveStyle, setStartupEffectiveStyle] = useState<StartupAnimationStyle>(() =>
    initialStartupDecision.style === 'skip' ? 'cinematic' : initialStartupDecision.style
  );

  // Restored Moshi navigation & overlays
  const [activeSection, setActiveSection] = useState<NavSection>('HOME');
  const [showDiagnosticsModal, setShowDiagnosticsModal] = useState(false);

  // Connectivity, permissions & memory
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [hasApiKey, setHasApiKey] = useState<boolean | null>(null);
  const [micPermission, setMicPermission] = useState<
    'granted' | 'denied' | 'prompt' | 'unknown'
  >('unknown');
  const [encryptionLabel, setEncryptionLabel] = useState('Web Crypto AES-256-GCM');
  const [memories, setMemories] = useState<MemoryEntry[]>(() => memoryStore.getAll());
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [textInput, setTextInput] = useState('');
  const [isSendingText, setIsSendingText] = useState(false);
  const [settingsNotice, setSettingsNotice] = useState<string | null>(null);
  const [agentState, setAgentState] = useState<AutonomousAgentState | null>(() =>
    isAndroidNativeHost() ? getNativeAutonomousTaskState() : null
  );
  const [deviceState, setDeviceState] = useState<DeviceState>({
    volume: 85,
    flashlightOn: false,
    wifiOn: true,
    bluetoothOn: false,
    activeApp: null,
  });

  // Single shared live voice engine state (survives dual-mode switches uninterrupted!)
  const [orbState, setOrbState] = useState<IshaOrbState>('IDLE');
  const [isLiveActive, setIsLiveActive] = useState(false);
  const [nativeSetupComplete, setNativeSetupComplete] = useState(false);
  const [nativeMicActive, setNativeMicActive] = useState(false);
  const [nativeConnecting, setNativeConnecting] = useState(false);
  const [nativeReconnecting, setNativeReconnecting] = useState(false);
  const [assistantErrorCode, setAssistantErrorCode] = useState<string | null>(null);
  const [assistantErrorText, setAssistantErrorText] = useState<string | null>(null);
  const [isMuted, setIsMuted] = useState(false);
  const [isSleeping, setIsSleeping] = useState(false);
  const [amplitude, setAmplitude] = useState(0);
  const [statusText, setStatusText] = useState('Core armed — speak to Aveylo');
  const [liveUserSubtitle, setLiveUserSubtitle] = useState('');
  const [liveAssistantSubtitle, setLiveAssistantSubtitle] = useState('');
  const [metrics, setMetrics] = useState<IshaLatencyMetrics>(INITIAL_METRICS);
  const [events, setEvents] = useState<IshaDiagnosticEvent[]>([]);
  const [speechSupported] = useState(() =>
    typeof window !== 'undefined' ? isWakeWordSupported() : false
  );

  // Refs for low-latency audio & callbacks without stale closures
  const audioEngineRef = useRef<IshaAudioEngine | null>(null);
  const liveClientRef = useRef<IshaLiveClient | null>(null);
  const wakeListenerRef = useRef<IshaWakeWordListener | null>(null);
  const backupVoiceRef = useRef<BackupVoicePipeline | null>(null);
  const isBackupListeningRef = useRef(false);
  const hasApiKeyRef = useRef<boolean | null>(hasApiKey);
  const sendCommandTextRef = useRef<((raw: string) => Promise<void>) | null>(null);
  const startBackupVoiceRef = useRef<((initialPrompt?: string) => void) | null>(null);
  const micRmsRef = useRef(0);
  const outputRmsRef = useRef(0);
  const orbStateRef = useRef<IshaOrbState>('IDLE');
  const isLiveActiveRef = useRef(false);
  const isMutedRef = useRef(false);
  const isOnlineRef = useRef(isOnline);
  const isSleepingRef = useRef(false);
  const settingsRef = useRef(settings);
  const memoriesRef = useRef(memories);
  const messagesRef = useRef(messages);
  const interfaceModeRef = useRef(interfaceMode);
  const selectedHologramRef = useRef(selectedHologram);
  const hologramProfilesRef = useRef(hologramProfiles);
  const typographyRef = useRef(typography);
  const performanceProfileRef = useRef(performanceProfile);
  const presetsRef = useRef(presets);
  const userTranscriptBufRef = useRef('');
  const assistantTranscriptBufRef = useRef('');
  const interruptedTimerRef = useRef<number | null>(null);
  const chatAbortRef = useRef<AbortController | null>(null);
  const metricsThrottleRef = useRef(0);
  const pointerDownAtRef = useRef(0);
  const longPressTriggeredRef = useRef(false);
  const longPressTimerRef = useRef<number | null>(null);
  const noticeTimerRef = useRef<number | null>(null);

  useEffect(() => {
    orbStateRef.current = orbState;
  }, [orbState]);
  useEffect(() => {
    hasApiKeyRef.current = hasApiKey;
  }, [hasApiKey]);
  useEffect(() => {
    isLiveActiveRef.current = isLiveActive;
  }, [isLiveActive]);
  useEffect(() => {
    isMutedRef.current = isMuted;
  }, [isMuted]);
  useEffect(() => {
    isOnlineRef.current = isOnline;
  }, [isOnline]);
  useEffect(() => {
    isSleepingRef.current = isSleeping;
  }, [isSleeping]);
  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);
  useEffect(() => {
    memoriesRef.current = memories;
  }, [memories]);
  useEffect(() => {
    interfaceModeRef.current = interfaceMode;
  }, [interfaceMode]);
  useEffect(() => {
    selectedHologramRef.current = selectedHologram;
  }, [selectedHologram]);
  useEffect(() => {
    hologramProfilesRef.current = hologramProfiles;
  }, [hologramProfiles]);
  useEffect(() => {
    typographyRef.current = typography;
  }, [typography]);
  useEffect(() => {
    performanceProfileRef.current = performanceProfile;
  }, [performanceProfile]);
  useEffect(() => {
    presetsRef.current = presets;
  }, [presets]);
  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  const showNotice = useCallback((text: string) => {
    setSettingsNotice(text);
    if (noticeTimerRef.current !== null) {
      window.clearTimeout(noticeTimerRef.current);
    }
    noticeTimerRef.current = window.setTimeout(() => setSettingsNotice(null), 3200);
  }, []);

  const addEvent = useCallback(
    (
      level: IshaDiagnosticEvent['level'],
      source: IshaDiagnosticEvent['source'],
      message: string,
      code?: string
    ) => {
      setEvents((prev) =>
        [
          {
            id: uid('evt'),
            timestamp: Date.now(),
            level,
            source,
            code,
            message,
          },
          ...prev,
        ].slice(0, 120)
      );
    },
    []
  );

  // Apply original Moshi CSS theme tokens whenever accentTone changes
  useEffect(() => {
    applyThemeCssVars(settings.accentTone);
  }, [settings.accentTone]);

  // Persist Moshi settings
  useEffect(() => {
    saveSettings(settings);
  }, [settings]);

  // Persist Typography, Hologram profiles, Startup & Performance settings
  useEffect(() => {
    applyTypographyCssVars(typography);
    saveTypographySettings(typography);
  }, [typography]);

  useEffect(() => {
    saveSelectedHologram(selectedHologram);
  }, [selectedHologram]);

  useEffect(() => {
    saveHologramProfiles(hologramProfiles);
  }, [hologramProfiles]);

  useEffect(() => {
    saveStartupSettings(startupSettings);
  }, [startupSettings]);

  useEffect(() => {
    savePerformanceProfile(performanceProfile);
  }, [performanceProfile]);

  // Mirror memories into encrypted Web Crypto storage & check encryption status
  useEffect(() => {
    getEncryptionStatus()
      .then((info) => setEncryptionLabel(info.algorithm))
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    saveSecureItem(ENCRYPTED_MEMORIES_KEY, memories, true).catch(() => undefined);
  }, [memories]);

  // Unified health & single-Gemini credential sync without misreporting standalone/unreachable server as KEY MISSING
  const refreshHealthAndCredentials = useCallback(async () => {
    const routing = loadSavedRoutingPrefs();

    if (isAndroidNativeHost()) {
      const native = getNativeBridgeState();
      const nativeCfg = getGeminiConfigNative();
      if (nativeCfg?.ok && nativeCfg.brainModel && nativeCfg.liveModel) {
        const current = loadGeminiModelConfig();
        if (
          current.brainModel !== nativeCfg.brainModel ||
          current.liveModel !== nativeCfg.liveModel
        ) {
          saveGeminiModelConfig({
            brainModel: nativeCfg.brainModel,
            liveModel: nativeCfg.liveModel,
          });
        }
      }
      const provRes = getNativeProviderStatuses();
      const geminiMeta = provRes?.providers?.gemini;

      const geminiConfigured =
        native.credential.isConfigured ||
        Boolean(geminiMeta?.configured) ||
        Boolean(nativeCfg?.configured);
      const geminiVerified =
        native.credential.isVerified || Boolean(geminiMeta?.lastVerifiedAt);

      connectionManager.updateSubsystem(
        'androidBridge',
        'CONNECTED',
        'Native Android Keystore & voice bridge active'
      );
      connectionManager.updateSubsystem(
        'primaryBrain',
        geminiVerified ? 'VERIFIED' : geminiConfigured ? 'KEY SAVED' : 'NOT CONFIGURED',
        geminiVerified
          ? 'Google Gemini verified'
          : geminiConfigured
            ? 'Google Gemini key saved in Keystore'
            : GEMINI_KEY_MISSING_MESSAGE
      );
      connectionManager.updateSubsystem('secondaryBrain', 'NOT CONFIGURED', 'Single Gemini key mode');

      if (isLiveActiveRef.current && nativeSetupComplete) {
        connectionManager.updateSubsystem(
          'geminiLive',
          'LISTENING',
          'Native Gemini Live voice session active'
        );
      } else {
        connectionManager.updateSubsystem(
          'geminiLive',
          geminiVerified ? 'VERIFIED' : geminiConfigured ? 'KEY SAVED' : 'NOT CONFIGURED',
          geminiVerified
            ? 'Gemini key verified (session idle)'
            : geminiConfigured
              ? 'Gemini key saved in Keystore (session idle)'
              : GEMINI_KEY_MISSING_MESSAGE
        );
      }

      setHasApiKey(geminiConfigured);
      if (geminiConfigured) {
        setAssistantErrorCode((prev) => (prev === 'CONFIGURATION_REQUIRED' ? null : prev));
        setAssistantErrorText((prev) => (prev === GEMINI_KEY_MISSING_MESSAGE ? null : prev));
      } else {
        setAssistantErrorCode('CONFIGURATION_REQUIRED');
        setAssistantErrorText(GEMINI_KEY_MISSING_MESSAGE);
      }
    }

    const healthUrl = connectionManager.resolveApiUrl('/api/health');
    if (!healthUrl) {
      connectionManager.updateSubsystem(
        'remoteBackend',
        'STANDALONE MODE',
        'Standalone Android mode (direct Gemini API)'
      );
      return;
    }

    try {
      const started = performance.now();
      const res = await fetch(healthUrl);
      const latency = Math.round(performance.now() - started);
      if (!res.ok) {
        connectionManager.updateSubsystem('remoteBackend', 'SERVER UNAVAILABLE', `HTTP ${res.status}`);
        return;
      }
      const data = (await res.json()) as {
        hasApiKey?: boolean;
        hasAnyChatProvider?: boolean;
      };
      connectionManager.updateSubsystem('remoteBackend', 'CONNECTED', `Backend online (${latency}ms)`, latency);
      const serverReady = Boolean(data.hasApiKey || data.hasAnyChatProvider);
      if (data.hasApiKey !== undefined || data.hasAnyChatProvider !== undefined) {
        setHasApiKey((prev) => (isAndroidNativeHost() ? Boolean(prev || serverReady) : serverReady));
      }
      if (!isAndroidNativeHost()) {
        let geminiReady = Boolean(data.hasApiKey);
        let geminiVerified = false;
        const statusUrl = connectionManager.resolveApiUrl('/api/providers/status');
        if (statusUrl) {
          try {
            const sr = await fetch(statusUrl);
            if (sr.ok) {
              const sJson = (await sr.json()) as {
                providers?: Record<string, { configured?: boolean; lastVerifiedAt?: number | null }>;
              };
              const gm = sJson.providers?.gemini;
              geminiReady = Boolean(gm?.configured);
              geminiVerified = Boolean(gm?.lastVerifiedAt);
            }
          } catch {
            // Fall back to /api/health flags if /api/providers/status fails
          }
        }

        connectionManager.updateSubsystem(
          'primaryBrain',
          geminiVerified ? 'VERIFIED' : geminiReady ? 'KEY SAVED' : 'NOT CONFIGURED',
          geminiVerified
            ? 'Google Gemini verified via backend'
            : geminiReady
              ? 'Google Gemini key configured via backend'
              : GEMINI_KEY_MISSING_MESSAGE
        );
        connectionManager.updateSubsystem('secondaryBrain', 'NOT CONFIGURED', 'Single Gemini key mode');
        connectionManager.updateSubsystem(
          'geminiLive',
          isLiveActiveRef.current
            ? 'LISTENING'
            : geminiVerified
              ? 'VERIFIED'
              : geminiReady
                ? 'KEY SAVED'
                : 'NOT CONFIGURED',
          isLiveActiveRef.current
            ? 'Live voice session active'
            : geminiVerified
              ? 'Server Gemini key verified (session idle)'
              : geminiReady
                ? `Server Gemini key configured (${routing.liveVoiceModel})`
                : GEMINI_KEY_MISSING_MESSAGE
        );
        if (geminiReady) {
          setAssistantErrorCode((prev) => (prev === 'CONFIGURATION_REQUIRED' ? null : prev));
          setAssistantErrorText((prev) => (prev === GEMINI_KEY_MISSING_MESSAGE ? null : prev));
        }
      }
    } catch {
      // NEVER equate unreachable server with KEY MISSING
      connectionManager.updateSubsystem(
        'remoteBackend',
        'SERVER UNAVAILABLE',
        'Backend unreachable — local Keystore status preserved'
      );
    }
  }, [nativeSetupComplete]);

  useEffect(() => {
    void refreshHealthAndCredentials();

    if (typeof navigator !== 'undefined' && navigator.permissions?.query) {
      navigator.permissions
        .query({ name: 'microphone' as PermissionName })
        .then((status) => {
          setMicPermission(status.state);
          status.onchange = () => setMicPermission(status.state);
        })
        .catch(() => undefined);
    }

    const onOnline = () => {
      setIsOnline(true);
      if (!isLiveActiveRef.current) {
        setOrbState('IDLE');
        setStatusText('Core armed — speak to Aveylo');
      }
      addEvent('info', 'system', 'Network connection restored.');
      void refreshHealthAndCredentials();
    };
    const onOffline = () => {
      setIsOnline(false);
      setOrbState('OFFLINE');
      setStatusText('Offline — local memory remains available.');
      addEvent('warn', 'system', 'Device went offline.');
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [addEvent, refreshHealthAndCredentials]);

  // Subscribe to native Android autonomous agent, credential, voice, TTS, and fallback updates if hosted in APK
  useEffect(() => {
    if (!isAndroidNativeHost()) return;
    const unsubAgent = subscribeNativeEvent<AutonomousAgentState>('onAgentUpdate', (payload) => {
      setAgentState(payload);
    });
    const unsubReady = subscribeNativeEvent('onNativeReady', () => {
      void refreshHealthAndCredentials();
    });
    const unsubCred = subscribeNativeEvent('onCredentialState', () => {
      void refreshHealthAndCredentials();
    });
    const unsubLiveState = subscribeNativeEvent<{
      state?: string;
      status?: string;
      setupComplete?: boolean;
      micActive?: boolean;
      connecting?: boolean;
      reconnecting?: boolean;
      message?: string;
    }>('onLiveServiceState', (payload) => {
      const s = (payload?.state || payload?.status || '').toUpperCase();
      const setupOk = Boolean(payload?.setupComplete || s === 'LISTENING' || s === 'READY' || s === 'CONNECTED' || s === 'SPEAKING');
      const micOn = Boolean(payload?.micActive || s === 'LISTENING');
      const isReconn = Boolean(payload?.reconnecting || s === 'RECONNECTING');
      const isConn = Boolean(payload?.connecting || s === 'CONNECTING');

      setNativeReconnecting(isReconn);
      setNativeConnecting(isConn);
      if (s === 'IDLE' || s === 'STOPPED' || s === 'DISCONNECTED') {
        setNativeSetupComplete(false);
        setNativeMicActive(false);
        setIsLiveActive(false);
        setOrbState(isOnlineRef.current ? 'IDLE' : 'OFFLINE');
        if (payload?.message) setStatusText(payload.message);
        return;
      }
      if (s === 'ERROR') {
        setNativeSetupComplete(false);
        setNativeMicActive(false);
        setIsLiveActive(false);
        setOrbState('IDLE');
        const msg = payload?.message || 'Voice engine error.';
        setAssistantErrorText(msg);
        setStatusText(`Error: ${msg}`);
        return;
      }
      if (setupOk) {
        setNativeSetupComplete(true);
        setIsLiveActive(true);
        setAssistantErrorCode(null);
        setAssistantErrorText(null);
        connectionManager.updateSubsystem('geminiLive', 'LISTENING', 'Gemini Live session ready');
      } else {
        setNativeSetupComplete(false);
      }
      setNativeMicActive(micOn);
      if (s === 'SPEAKING') {
        setOrbState('SPEAKING');
        setStatusText(payload?.message || 'Aveylo is speaking…');
      } else if (s === 'THINKING' || s === 'PROCESSING') {
        setOrbState('THINKING');
        setStatusText(payload?.message || 'Thinking…');
      } else if (micOn && setupOk) {
        setOrbState('LISTENING');
        setStatusText(payload?.message || 'Listening via microphone…');
      } else if (isReconn) {
        setOrbState('THINKING');
        setStatusText(payload?.message || 'Reconnecting Gemini Live…');
      } else if (isConn) {
        setOrbState('THINKING');
        setStatusText(payload?.message || 'Connecting to Gemini Live voice…');
      }
    });
    const unsubAmp = subscribeNativeEvent<{ rms?: number; amplitude?: number }>('onAudioAmplitude', (payload) => {
      const val = typeof payload?.rms === 'number' ? payload.rms : typeof payload?.amplitude === 'number' ? payload.amplitude : 0;
      setAmplitude(Math.min(1, Math.max(0, val)));
    });
    const unsubTranscript = subscribeNativeEvent<{ role?: string; text?: string; isUser?: boolean; final?: boolean }>('onVoiceTranscript', (payload) => {
      const txt = typeof payload?.text === 'string' ? payload.text : '';
      if (!txt) return;
      const isUser = payload?.isUser ?? payload?.role === 'user';
      if (isUser) {
        userTranscriptBufRef.current = payload?.final ? txt : `${userTranscriptBufRef.current} ${txt}`.trim();
        setLiveUserSubtitle(userTranscriptBufRef.current);
      } else {
        assistantTranscriptBufRef.current = payload?.final ? txt : `${assistantTranscriptBufRef.current} ${txt}`.trim();
        setLiveAssistantSubtitle(assistantTranscriptBufRef.current);
      }
    });
    const unsubTurn = subscribeNativeEvent('onVoiceTurnComplete', () => {
      if (userTranscriptBufRef.current.trim()) {
        setMessages((prev) => [
          ...prev.slice(-119),
          { id: uid('msg-u'), text: userTranscriptBufRef.current.trim(), isUser: true, timestamp: Date.now() },
        ]);
        userTranscriptBufRef.current = '';
      }
      if (assistantTranscriptBufRef.current.trim()) {
        setMessages((prev) => [
          ...prev.slice(-119),
          { id: uid('msg-a'), text: assistantTranscriptBufRef.current.trim(), isUser: false, timestamp: Date.now() },
        ]);
        assistantTranscriptBufRef.current = '';
      }
    });
    const unsubVoiceErr = subscribeNativeEvent<{ code?: string; message?: string }>('onVoiceError', (payload) => {
      const code = payload?.code || 'VOICE_ERROR';
      const msg = payload?.message || 'Gemini Live voice error.';
      setNativeSetupComplete(false);
      setNativeMicActive(false);
      setNativeConnecting(false);
      setNativeReconnecting(false);
      setIsLiveActive(false);
      setAssistantErrorCode(code);
      setAssistantErrorText(msg);
      if (code === 'MISSING_API_KEY' || code === 'CONFIGURATION_REQUIRED' || msg.toLowerCase().includes('configure your gemini api key')) {
        setHasApiKey(false);
        setAssistantErrorCode('CONFIGURATION_REQUIRED');
        setAssistantErrorText(GEMINI_KEY_MISSING_MESSAGE);
        setStatusText(GEMINI_KEY_MISSING_MESSAGE);
      } else {
        setStatusText(`Error: ${msg}`);
      }
      addEvent('error', 'voice', msg, code);
      connectionManager.updateSubsystem('geminiLive', 'CONNECTION ERROR', msg);
    });
    const unsubTts = subscribeNativeEvent<{ event?: string; text?: string; error?: string }>('onTtsEvent', (payload) => {
      if (payload?.event === 'error' && payload.error) {
        addEvent('warn', 'audio', `Offline TTS: ${payload.error}`, 'TTS_ERROR');
      }
    });
    const unsubFallback = subscribeNativeEvent<{ event?: string; text?: string; error?: string }>('onSpeechFallbackEvent', (payload) => {
      if (payload?.event === 'result' && payload.text?.trim()) {
        setLiveUserSubtitle(payload.text.trim());
        void sendCommandTextRef.current?.(payload.text.trim());
      } else if (payload?.event === 'error' && payload.error) {
        addEvent('warn', 'voice', `Speech fallback: ${payload.error}`, 'SPEECH_FALLBACK');
      }
    });
    return () => {
      unsubAgent();
      unsubReady();
      unsubCred();
      unsubLiveState();
      unsubAmp();
      unsubTranscript();
      unsubTurn();
      unsubVoiceErr();
      unsubTts();
      unsubFallback();
    };
  }, [addEvent, refreshHealthAndCredentials]);

  const appendMessage = useCallback((msg: ChatMessage) => {
    setMessages((prev) => [...prev.slice(-119), msg]);
  }, []);

  const commitLiveTurnBuffers = useCallback(() => {
    const u = userTranscriptBufRef.current.trim();
    const a = assistantTranscriptBufRef.current.trim();
    if (u) {
      appendMessage({
        id: uid('msg-u'),
        text: u,
        isUser: true,
        timestamp: Date.now(),
      });
      userTranscriptBufRef.current = '';
    }
    if (a) {
      appendMessage({
        id: uid('msg-a'),
        text: a,
        isUser: false,
        timestamp: Date.now(),
      });
      assistantTranscriptBufRef.current = '';
    }
  }, [appendMessage]);

  const buildLiveConfig = useCallback((): IshaLiveConfig => {
    const s = settingsRef.current;
    return {
      userName: s.userName || 'Sir',
      nickname: s.userName || 'Sir',
      voice: s.voice,
      speakingStyle: mapVoiceStyleToIsha(s.voiceStyle),
      preferredLanguage: s.preferredLanguage,
      responseLength: s.responseLength,
      speechRate: s.speechRate,
      expressiveness: s.orbIntensity === 'overdrive' ? 0.95 : s.orbIntensity === 'calm' ? 0.45 : 0.72,
      incognito: false,
      interests: [],
      memories: memoriesRef.current.slice(0, 20).map(mapMemoryToIsha),
      recentHistory: messagesRef.current.slice(-10).map((m) => ({
        role: m.isUser ? 'user' : 'assistant',
        text: m.text.slice(0, 500),
      })),
    };
  }, []);

  const flashInterruptedState = useCallback(() => {
    setOrbState('INTERRUPTED');
    if (interruptedTimerRef.current !== null) {
      window.clearTimeout(interruptedTimerRef.current);
    }
    interruptedTimerRef.current = window.setTimeout(() => {
      if (isLiveActiveRef.current) {
        setOrbState(isMutedRef.current ? 'IDLE' : 'LISTENING');
      } else {
        setOrbState(isOnlineRef.current ? 'IDLE' : 'OFFLINE');
      }
    }, 520);
  }, []);

  // Three-mode seamless switcher — NEVER disconnects voice, loses transcripts, or resets personality
  const switchInterfaceMode = useCallback(
    (nextMode: AppInterfaceMode) => {
      setInterfaceMode((prev) => {
        if (prev === nextMode) return prev;
        saveInterfaceMode(nextMode);
        if (nextMode === 'beast' && startupSettings.beastStartupEnabled) {
          setStartupOverlay('beast');
        }
        return nextMode;
      });
    },
    [startupSettings.beastStartupEnabled]
  );

  const handleUpdateHologramProfile = useCallback(
    (id: HologramRendererId, patch: Partial<HologramProfile>) => {
      setHologramProfiles((prev) => ({
        ...prev,
        [id]: { ...prev[id], ...patch },
      }));
    },
    []
  );

  const handleResetHologramProfile = useCallback((id: HologramRendererId) => {
    setHologramProfiles((prev) => ({
      ...prev,
      [id]: { ...DEFAULT_HOLOGRAM_PROFILES[id] },
    }));
    showNotice(`Reset ${id.replace(/_/g, ' ')} profile.`);
  }, [showNotice]);

  const handleUpdateStartupSettings = useCallback((patch: Partial<StartupSettings>) => {
    setStartupSettings((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleExportData = useCallback(() => {
    const creator = loadCreatorProfile();
    const payload = {
      app: PUBLIC_BRANDING.appName,
      version: PUBLIC_BRANDING.version,
      brand: PUBLIC_BRANDING.brandName,
      exportedAt: new Date().toISOString(),
      interfaceMode,
      selectedHologram,
      performanceProfile,
      startupSettings,
      typography,
      hologramProfiles,
      settings,
      memories,
      creatorProfile: {
        ...creator,
        developerEmail: creator.showContactEmail ? creator.developerEmail : '[hidden]',
      },
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `aveylo-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showNotice('Local data backup exported.');
  }, [
    hologramProfiles,
    interfaceMode,
    memories,
    performanceProfile,
    selectedHologram,
    settings,
    showNotice,
    startupSettings,
    typography,
  ]);

  // Initialize single shared audio engine & live WebSocket client once
  useEffect(() => {
    const engine = new IshaAudioEngine();
    const client = new IshaLiveClient();
    audioEngineRef.current = engine;
    liveClientRef.current = client;

    engine.onAudioChunk = (base64Pcm16k, speechEnd) => {
      if (client.isConnected) {
        client.sendAudioChunk(base64Pcm16k, speechEnd);
      }
    };

    engine.onLevels = (micRms, outputRms, vadActive) => {
      micRmsRef.current = micRms;
      outputRmsRef.current = outputRms;
      const now = Date.now();
      if (now - metricsThrottleRef.current > 75) {
        metricsThrottleRef.current = now;
        const level =
          orbStateRef.current === 'SPEAKING'
            ? outputRms
            : orbStateRef.current === 'LISTENING' || orbStateRef.current === 'INTERRUPTED'
              ? micRms
              : Math.max(micRms * 0.5, outputRms * 0.5);
        setAmplitude(Math.min(1, Math.max(0, level * 1.45)));
        setMetrics((prev) => ({
          ...prev,
          micRms,
          outputRms,
          vadActive,
          inputSampleRate: engine.actualInputSampleRate,
          outputSampleRate: engine.actualOutputSampleRate,
          echoCancellation: engine.appliedEchoCancellation,
          noiseSuppression: engine.appliedNoiseSuppression,
          autoGainControl: engine.appliedAutoGainControl,
        }));
      }
    };

    engine.onBargeIn = () => {
      client.interrupt();
      flashInterruptedState();
      setStatusText('Listening — interrupted naturally.');
      setMetrics((prev) => ({ ...prev, bargeInCount: prev.bargeInCount + 1 }));
      if (settingsRef.current.soundEffects) {
        engine.playChime('halt');
      }
      addEvent('info', 'voice', 'Barge-in interruption detected; playback stopped immediately.');
    };

    engine.onPlaybackEnded = () => {
      if (isLiveActiveRef.current && orbStateRef.current === 'SPEAKING') {
        setOrbState(isMutedRef.current ? 'IDLE' : 'LISTENING');
        setStatusText(isMutedRef.current ? 'Microphone muted.' : 'Listening to you…');
      }
    };

    client.setCallbacks({
      onSetupComplete: ({ connectMs, model, voice }) => {
        setNativeSetupComplete(true);
        setNativeConnecting(false);
        setNativeReconnecting(false);
        setNativeMicActive(!isMutedRef.current);
        setAssistantErrorCode(null);
        setAssistantErrorText(null);
        setOrbState(isMutedRef.current ? 'IDLE' : 'LISTENING');
        const langLabel =
          settingsRef.current.preferredLanguage === 'hinglish'
            ? 'Hinglish'
            : settingsRef.current.preferredLanguage.toUpperCase();
        setStatusText(`Listening (${langLabel}) · ${voice}`);
        setMetrics((prev) => ({ ...prev, wsConnectMs: connectMs }));
        addEvent('info', 'voice', `Live session ready (${model}, ${voice}) in ${connectMs} ms.`);
      },
      onAudioData: (base64Pcm24k, latencyMs) => {
        engine.queueBase64Pcm24k(base64Pcm24k);
        setOrbState('SPEAKING');
        setStatusText('Aveylo is speaking…');
        if (typeof latencyMs === 'number' && latencyMs > 0) {
          setMetrics((prev) => {
            const nextSamples = [...prev.samples.slice(-19), latencyMs];
            const avg = Math.round(
              nextSamples.reduce((a, b) => a + b, 0) / nextSamples.length
            );
            return {
              ...prev,
              lastFirstAudioMs: latencyMs,
              avgFirstAudioMs: avg,
              samples: nextSamples,
            };
          });
        }
      },
      onInputTranscript: (text) => {
        userTranscriptBufRef.current += text;
        setLiveUserSubtitle(userTranscriptBufRef.current.trim());
      },
      onOutputTranscript: (text) => {
        assistantTranscriptBufRef.current += text;
        setLiveAssistantSubtitle(assistantTranscriptBufRef.current.trim());
      },
      onInterrupted: () => {
        engine.clearPlaybackQueue();
        flashInterruptedState();
        assistantTranscriptBufRef.current = '';
      },
      onTurnComplete: () => {
        commitLiveTurnBuffers();
        if (!engine.isPlayingAudio() && isLiveActiveRef.current) {
          setOrbState(isMutedRef.current ? 'IDLE' : 'LISTENING');
          setStatusText(isMutedRef.current ? 'Microphone muted.' : 'Listening to you…');
        }
      },
      onError: ({ code, message, hint }) => {
        addEvent('error', 'voice', `${message}${hint ? ` ${hint}` : ''}`, code);
        if (code === 'MISSING_API_KEY') {
          setHasApiKey(false);
          engine.stopCapture();
          engine.clearPlaybackQueue();
          setIsLiveActive(false);
          startBackupVoiceRef.current?.();
          return;
        }
        setStatusText(`Error: ${message}`);
        if (
          code === 'INVALID_API_KEY' ||
          code === 'BILLING_REQUIRED' ||
          code === 'PERMISSION_DENIED'
        ) {
          engine.stopCapture();
          engine.clearPlaybackQueue();
          setIsLiveActive(false);
          setOrbState('IDLE');
        }
      },
      onReconnecting: (attempt, maxAttempts) => {
        setOrbState('THINKING');
        setStatusText(`Reconnecting voice (${attempt}/${maxAttempts})…`);
        setMetrics((prev) => ({ ...prev, reconnectCount: prev.reconnectCount + 1 }));
        addEvent('warn', 'voice', `Connection dropped; reconnect attempt ${attempt}/${maxAttempts}.`);
      },
      onDisconnected: (reason) => {
        engine.stopCapture();
        engine.clearPlaybackQueue();
        if (!isBackupListeningRef.current) {
          setIsLiveActive(false);
          setAmplitude(0);
          setOrbState(isOnlineRef.current ? 'IDLE' : 'OFFLINE');
          setStatusText(reason || 'Core armed — speak to Aveylo');
        }
        commitLiveTurnBuffers();
      },
    });

    return () => {
      if (interruptedTimerRef.current !== null) window.clearTimeout(interruptedTimerRef.current);
      if (longPressTimerRef.current !== null) window.clearTimeout(longPressTimerRef.current);
      if (noticeTimerRef.current !== null) window.clearTimeout(noticeTimerRef.current);
      chatAbortRef.current?.abort();
      wakeListenerRef.current?.stop();
      backupVoiceRef.current?.stop();
      client.disconnect();
      engine.destroy();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Sync audio volume & rate with user settings
  useEffect(() => {
    const engine = audioEngineRef.current;
    if (!engine) return;
    engine.setVolume(deviceState.volume);
    engine.setPlaybackRate(settings.speechRate);
  }, [deviceState.volume, settings.speechRate]);

  // Update live session context mid-conversation when language/style/length change
  useEffect(() => {
    if (liveClientRef.current?.isSetupComplete) {
      liveClientRef.current.sendContextUpdate({
        preferredLanguage: settings.preferredLanguage,
        speakingStyle: mapVoiceStyleToIsha(settings.voiceStyle),
        responseLength: settings.responseLength,
      });
    }
  }, [settings.preferredLanguage, settings.voiceStyle, settings.responseLength]);

  const startBackupVoiceSession = useCallback(
    (initialPrompt?: string) => {
      if (initialPrompt?.trim()) {
        void sendCommandTextRef.current?.(initialPrompt.trim());
        return;
      }
      if (!backupVoiceRef.current) {
        backupVoiceRef.current = new BackupVoicePipeline();
      }
      const backup = backupVoiceRef.current;
      const lang = settingsRef.current.preferredLanguage || 'hinglish';

      setIsSleeping(false);
      setLiveUserSubtitle('');
      setLiveAssistantSubtitle('');

      const started = backup.start(lang, {
        onStateChange: (state) => {
          if (state === 'LISTENING') {
            isBackupListeningRef.current = true;
            setIsLiveActive(true);
            setIsMuted(false);
            setOrbState('LISTENING');
            setStatusText('Backup Voice active — speak now…');
            connectionManager.updateSubsystem(
              'microphone',
              'CONNECTED',
              'Backup Voice recognition active'
            );
          } else if (state === 'UNDERSTANDING') {
            isBackupListeningRef.current = false;
            setIsLiveActive(false);
            setOrbState('THINKING');
            setStatusText('Processing your command…');
          } else if (state === 'IDLE') {
            isBackupListeningRef.current = false;
            setIsLiveActive(false);
            setOrbState(isOnlineRef.current ? 'IDLE' : 'OFFLINE');
            setStatusText('Backup Voice ready — tap mic to speak or add Gemini key');
          }
        },
        onTranscriptInterim: (interim) => {
          setLiveUserSubtitle(interim);
        },
        onTranscriptFinal: (finalText) => {
          isBackupListeningRef.current = false;
          setIsLiveActive(false);
          setLiveUserSubtitle(finalText);
          void sendCommandTextRef.current?.(finalText);
        },
        onError: (msg) => {
          isBackupListeningRef.current = false;
          setIsLiveActive(false);
          setOrbState('IDLE');
          setStatusText(
            msg.includes('unavailable')
              ? 'Live voice needs a Gemini key — use keyboard or Configure → AI Engine.'
              : msg
          );
          addEvent('warn', 'voice', msg, 'BACKUP_VOICE');
        },
      });

      if (!started) {
        isBackupListeningRef.current = false;
        setIsLiveActive(false);
        setOrbState('IDLE');
        setStatusText('Live voice needs a Gemini key — use keyboard or open AI Engine Setup.');
      }
    },
    [addEvent]
  );

  useEffect(() => {
    startBackupVoiceRef.current = startBackupVoiceSession;
  }, [startBackupVoiceSession]);

  const startLiveSession = useCallback(
    async (initialPrompt?: string) => {
      const engine = audioEngineRef.current;
      const client = liveClientRef.current;
      if (!engine || !client) return;

      if (!isOnlineRef.current) {
        setOrbState('OFFLINE');
        setStatusText('Offline — reconnect to start live voice.');
        return;
      }

      // On Android APK, always route to native Gemini Live PCM pipeline instead of a missing local WebSocket proxy
      if (isAndroidNativeHost()) {
        setIsSleeping(false);
        setLiveUserSubtitle('');
        setLiveAssistantSubtitle('');
        setAssistantErrorCode(null);
        setAssistantErrorText(null);
        setNativeSetupComplete(false);
        setNativeMicActive(false);
        setNativeConnecting(true);
        setOrbState('THINKING');
        setStatusText('Connecting to Gemini Live voice…');
        const routing = loadSavedRoutingPrefs();
        const nativeAck = startNativeVoicePipeline({
          modelId: routing.liveVoiceModel,
          voiceName: settingsRef.current.voice,
          voiceStyle: settingsRef.current.voiceStyle,
          userName: settingsRef.current.userName || 'Friend',
          personality: settingsRef.current.personality || 'gf',
        });
        if (!nativeAck.ok) {
          setNativeConnecting(false);
          if (
            nativeAck.code === 'MISSING_API_KEY' ||
            nativeAck.code === 'CONFIGURATION_REQUIRED' ||
            (nativeAck.message || '').toLowerCase().includes('configure your gemini api key')
          ) {
            setHasApiKey(false);
            setAssistantErrorCode('CONFIGURATION_REQUIRED');
            setAssistantErrorText(GEMINI_KEY_MISSING_MESSAGE);
            setOrbState('IDLE');
            setStatusText(GEMINI_KEY_MISSING_MESSAGE);
            return;
          }
          startBackupVoiceSession(initialPrompt);
          return;
        }
        // Do NOT mark isLiveActive/LIVE until native onLiveServiceState confirms setupComplete === true
        setIsMuted(false);
        connectionManager.updateSubsystem('geminiLive', 'CONNECTING', 'Waiting for Gemini Live setupComplete…');
        return;
      }

      // If no Gemini Live key is configured on the server, switch seamlessly to Backup Voice Mode
      if (hasApiKeyRef.current === false) {
        startBackupVoiceSession(initialPrompt);
        return;
      }

      setIsSleeping(false);
      setLiveUserSubtitle('');
      setLiveAssistantSubtitle('');
      setOrbState('THINKING');
      setStatusText('Connecting live audio to Aveylo…');

      const started = await engine.startCapture();
      if (!started) {
        const errCode = engine.lastErrorCode || 'error';
        if (errCode === 'denied') setMicPermission('denied');
        const msg =
          errCode === 'denied'
            ? 'Microphone permission was denied. Enable mic access in browser settings.'
            : errCode === 'busy'
              ? 'Microphone is busy in another app or tab.'
              : 'Microphone is unavailable on this device.';
        setOrbState('IDLE');
        setStatusText(`Error: ${msg}`);
        addEvent('error', 'audio', msg, `MIC_${errCode.toUpperCase()}`);
        return;
      }

      setMicPermission('granted');
      if (settingsRef.current.soundEffects) {
        engine.playChime('gentle');
      }
      engine.setMuted(false);
      setIsMuted(false);
      setIsLiveActive(true);

      client.connect(buildLiveConfig());
      if (initialPrompt?.trim()) {
        window.setTimeout(() => {
          if (client.isSetupComplete) {
            client.sendText(initialPrompt.trim());
          }
        }, 1200);
      }
    },
    [addEvent, buildLiveConfig, startBackupVoiceSession]
  );

  const endLiveSession = useCallback(() => {
    commitLiveTurnBuffers();
    if (isBackupListeningRef.current) {
      isBackupListeningRef.current = false;
      backupVoiceRef.current?.stop();
    }
    if (isAndroidNativeHost()) {
      stopNativeVoicePipeline();
    }
    audioEngineRef.current?.stopCapture();
    audioEngineRef.current?.clearPlaybackQueue();
    liveClientRef.current?.disconnect();
    setIsLiveActive(false);
    setNativeSetupComplete(false);
    setNativeMicActive(false);
    setNativeConnecting(false);
    setNativeReconnecting(false);
    setAmplitude(0);
    setOrbState(isOnlineRef.current ? 'IDLE' : 'OFFLINE');
    setStatusText('Core armed — speak to Aveylo');
  }, [commitLiveTurnBuffers]);

  const handleToggleMic = useCallback(() => {
    if (isLiveActiveRef.current || isBackupListeningRef.current) {
      endLiveSession();
    } else {
      void startLiveSession();
    }
  }, [endLiveSession, startLiveSession]);

  const handleToggleMute = useCallback(() => {
    const next = !isMutedRef.current;
    setIsMuted(next);
    audioEngineRef.current?.setMuted(next);
    if (isLiveActiveRef.current) {
      setOrbState(next ? 'IDLE' : 'LISTENING');
      setStatusText(next ? 'Microphone muted.' : 'Listening to you…');
    }
  }, []);

  const handleInterrupt = useCallback(() => {
    audioEngineRef.current?.clearPlaybackQueue();
    liveClientRef.current?.interrupt();
    flashInterruptedState();
    setStatusText('Paused — speak anytime.');
  }, [flashInterruptedState]);

  const handleToggleSleep = useCallback(() => {
    setIsSleeping((prev) => {
      const next = !prev;
      if (next && isLiveActiveRef.current) {
        endLiveSession();
      }
      setStatusText(next ? 'Dormant standby — tap to wake Aveylo.' : 'Core armed — speak to Aveylo');
      return next;
    });
  }, [endLiveSession]);

  // Mic tap vs hold-to-interrupt pointer handlers (original Moshi interaction)
  const handleMicPointerDown = useCallback(() => {
    pointerDownAtRef.current = Date.now();
    longPressTriggeredRef.current = false;
    if (longPressTimerRef.current !== null) window.clearTimeout(longPressTimerRef.current);
    longPressTimerRef.current = window.setTimeout(() => {
      if (isLiveActiveRef.current && orbStateRef.current === 'SPEAKING') {
        longPressTriggeredRef.current = true;
        handleInterrupt();
      }
    }, 450);
  }, [handleInterrupt]);

  const handleMicPointerUp = useCallback(() => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    if (!longPressTriggeredRef.current) {
      handleToggleMic();
    }
  }, [handleToggleMic]);

  const handleMicPointerCancel = useCallback(() => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  }, []);

  // Optional wake-word listener
  useEffect(() => {
    if (!speechSupported || !settings.wakeWordEnabled || isLiveActive || isMuted || isSleeping) {
      wakeListenerRef.current?.stop();
      return;
    }
    if (!wakeListenerRef.current) {
      wakeListenerRef.current = new IshaWakeWordListener((phrase, trailing) => {
        addEvent('info', 'voice', `Wake phrase detected: "${phrase}"`);
        setStatusText(`Heard "${phrase}" — waking up…`);
        void startLiveSession(trailing || undefined);
      });
    }
    wakeListenerRef.current.start();
    return () => {
      wakeListenerRef.current?.stop();
    };
  }, [speechSupported, settings.wakeWordEnabled, isLiveActive, isMuted, isSleeping, addEvent, startLiveSession]);

  const getCustomizationSnapshot = useCallback((): CustomizationSnapshot => {
    const s = settingsRef.current;
    return {
      interfaceMode: interfaceModeRef.current,
      accentTone: s.accentTone,
      voice: s.voice,
      voiceStyle: s.voiceStyle,
      speechRate: s.speechRate,
      personality: s.personality,
      preferredLanguage: s.preferredLanguage,
      responseLength: s.responseLength,
      orbIntensity: s.orbIntensity,
      zenMode: s.zenMode,
      reducedMotion: s.reducedMotion,
      soundEffects: s.soundEffects,
      selectedHologram: selectedHologramRef.current,
      hologramProfiles: structuredClone(hologramProfilesRef.current),
      typography: structuredClone(typographyRef.current),
      performanceProfile: performanceProfileRef.current,
    };
  }, []);

  const restoreCustomizationSnapshot = useCallback(
    (snap: CustomizationSnapshot) => {
      switchInterfaceMode(snap.interfaceMode);
      setSettings((prev) => ({
        ...prev,
        accentTone: snap.accentTone,
        voice: snap.voice,
        voiceStyle: snap.voiceStyle,
        speechRate: snap.speechRate,
        personality: snap.personality,
        preferredLanguage: snap.preferredLanguage,
        responseLength: snap.responseLength,
        orbIntensity: snap.orbIntensity,
        zenMode: snap.zenMode,
        reducedMotion: snap.reducedMotion,
        soundEffects: snap.soundEffects,
      }));
      setSelectedHologram(snap.selectedHologram);
      setHologramProfiles(snap.hologramProfiles);
      setTypography(snap.typography);
      setPerformanceProfile(snap.performanceProfile);
    },
    [switchInterfaceMode]
  );

  const handleApplyPresetById = useCallback(
    (presetOrId: FavoritePreset | string): { ok: boolean; label?: string; error?: string } => {
      const target =
        typeof presetOrId === 'string'
          ? presetsRef.current.find((p) => p.id === presetOrId) ?? findPresetByName(presetsRef.current, presetOrId)
          : presetOrId;
      if (!target) return { ok: false, error: 'Preset not found.' };
      const s = target.snapshot;
      customizationEngine.getHistoryStack().push(`Before preset: ${target.name}`, getCustomizationSnapshot());
      setCanUndo(customizationEngine.getHistoryStack().size() > 0);
      switchInterfaceMode(s.interfaceMode);
      setSettings((prev) => ({
        ...prev,
        accentTone: s.accentTone,
        voice: s.voice,
        voiceStyle: s.voiceStyle,
        speechRate: s.speechRate,
        personality: s.personality,
        preferredLanguage: s.preferredLanguage,
      }));
      setSelectedHologram(s.selectedHologram);
      setTypography((prev) => ({
        ...prev,
        slots: { ...s.typographySlots },
        sizeScale: s.typographyScale,
      }));
      showNotice(`Applied preset "${target.name}".`);
      return { ok: true, label: target.name };
    },
    [getCustomizationSnapshot, showNotice, switchInterfaceMode]
  );

  const buildCustomizationHandlers = useCallback(
    (): CustomizationHandlers => ({
      getSnapshot: getCustomizationSnapshot,
      setInterfaceMode: switchInterfaceMode,
      setTheme: (tone) => {
        applyThemeCssVars(tone);
        setSettings((prev) => ({ ...prev, accentTone: tone }));
      },
      patchMoshiSettings: (patch) => {
        setSettings((prev) => ({ ...prev, ...patch }));
      },
      setHologram: (id) => setSelectedHologram(id),
      updateHologramProfile: handleUpdateHologramProfile,
      resetHologramProfile: handleResetHologramProfile,
      setTypography: (next) => setTypography(next),
      resetTypography: () => setTypography({ ...DEFAULT_TYPOGRAPHY_SETTINGS, slots: { ...DEFAULT_TYPOGRAPHY_SETTINGS.slots } }),
      setPerformanceProfile: (p) => setPerformanceProfile(p),
      restoreSnapshot: restoreCustomizationSnapshot,
      savePreset: (name) => {
        const next = saveUserPreset(name, getCustomizationSnapshot());
        setPresets(next);
      },
      applyPreset: (name) => handleApplyPresetById(name),
      queryProviderStatus: async () => {
        const url = connectionManager.resolveApiUrl('/api/providers/status');
        if (!url) return 'Standalone Android mode — manage keys directly in Configure → AI Engine Management.';
        const res = await fetch(url);
        if (!res.ok) return 'Unable to reach provider status endpoint right now.';
        const snap = (await res.json()) as {
          activeBrainSlot: string;
          config: { slots: { primary_brain: { providerId: string; model: string }; secondary_brain: { providerId: string; model: string }; gemini_voice: { voiceName?: string } } };
          health: { primary_brain: { healthState: string }; secondary_brain: { healthState: string }; gemini_voice: { healthState: string } };
        };
        const active = snap.activeBrainSlot === 'secondary_brain' ? snap.config.slots.secondary_brain : snap.config.slots.primary_brain;
        return `Active brain: ${active.providerId} (${active.model}) · Primary: ${snap.health.primary_brain.healthState} · Backup: ${snap.health.secondary_brain.healthState} · Voice: Gemini (${snap.health.gemini_voice.healthState})`;
      },
      switchBackupBrain: async () => {
        const url = connectionManager.resolveApiUrl('/api/providers/route-control');
        if (!url) return { ok: false, message: 'Switch provider roles directly inside AI Engine Management on standalone Android.' };
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'switch_backup' }),
        });
        const json = (await res.json()) as { ok?: boolean; message?: string };
        return { ok: Boolean(json.ok), message: json.message || 'Done.' };
      },
      restorePrimaryBrain: async () => {
        const url = connectionManager.resolveApiUrl('/api/providers/route-control');
        if (!url) return { ok: false, message: 'Switch provider roles directly inside AI Engine Management on standalone Android.' };
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'restore_auto' }),
        });
        const json = (await res.json()) as { ok?: boolean; message?: string };
        return { ok: Boolean(json.ok), message: json.message || 'Done.' };
      },
      toggleAutoFailover: async (enabled) => {
        const url = connectionManager.resolveApiUrl('/api/providers/config');
        if (!url) return { ok: true, message: 'Failover preference noted for standalone mode.' };
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ failover: { autoFailoverEnabled: enabled } }),
        });
        return { ok: res.ok, message: enabled ? 'Automatic failover turned ON.' : 'Automatic failover turned OFF.' };
      },
    }),
    [
      getCustomizationSnapshot,
      handleApplyPresetById,
      handleResetHologramProfile,
      handleUpdateHologramProfile,
      restoreCustomizationSnapshot,
      switchInterfaceMode,
    ]
  );

  const handleUndoLastSetting = useCallback(async () => {
    const res = await customizationEngine.executeActions(
      [{ type: 'undo_last_setting', label: 'Undo Last Setting' }],
      buildCustomizationHandlers()
    );
    setCanUndo(customizationEngine.getHistoryStack().size() > 0);
    const first = res[0];
    if (first) {
      showNotice(first.displayName);
      setStatusText(first.displayName);
    }
  }, [buildCustomizationHandlers, showNotice]);

  // Unified voice/chat command handler with centralized customization + multi-brain failover
  const sendCommandText = useCallback(
    async (raw: string) => {
      const clean = raw.trim();
      if (!clean) return;
      const turnId = `turn-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

      // Cancel any prior TTS playback on new user command (barge-in)
      geminiTtsPlayer.cancel(
        (rms) => {
          outputRmsRef.current = rms;
        },
        (speaking) => {
          if (!isLiveActiveRef.current) setOrbState(speaking ? 'SPEAKING' : 'IDLE');
        }
      );

      // 1. Resolve via centralized multilingual customization engine (negation, compound, question & ambiguity aware)
      const resolution = resolveVoiceCustomizationCommand(clean, settingsRef.current.voice);

      if (resolution.kind === 'blocked_secret') {
        const msg = resolution.reason || 'API keys cannot be spoken or configured via voice.';
        showNotice(msg);
        appendMessage({ id: uid('msg-a'), text: msg, isUser: false, timestamp: Date.now() });
        return;
      }

      if (resolution.kind === 'clarification' && resolution.clarification) {
        setPendingClarification(resolution.clarification);
        appendMessage({
          id: uid('msg-u'),
          text: clean,
          isUser: true,
          timestamp: Date.now(),
        });
        appendMessage({
          id: uid('msg-a'),
          text: resolution.clarification.question,
          isUser: false,
          timestamp: Date.now(),
        });
        setStatusText('Choose an option above to apply.');
        return;
      }

      if (resolution.kind === 'negated') {
        const msg = resolution.reason || 'No setting was changed.';
        showNotice(msg);
        setStatusText(msg);
        return;
      }

      if (resolution.kind === 'actions' && resolution.actions.length > 0) {
        setPendingClarification(null);
        const outcomes = await customizationEngine.executeActions(
          resolution.actions,
          buildCustomizationHandlers(),
          turnId
        );
        setCanUndo(customizationEngine.getHistoryStack().size() > 0);
        const summary = outcomes
          .map((o) => (o.success ? o.displayName : `${o.displayName}${o.error ? ` (${o.error})` : ''}`))
          .join(' · ');
        const fullSummary = resolution.ignoredSegments.length > 0
          ? `${summary} (Skipped negated: ${resolution.ignoredSegments.join(', ')})`
          : summary;
        if (fullSummary) {
          showNotice(fullSummary);
          setStatusText(fullSummary);
          appendMessage({ id: uid('msg-u'), text: clean, isUser: true, timestamp: Date.now() });
          appendMessage({ id: uid('msg-a'), text: fullSummary, isUser: false, timestamp: Date.now() });
        }
        return;
      }

      if (clean.toLowerCase().includes('volume up')) {
        setDeviceState((d) => ({ ...d, volume: Math.min(100, d.volume + 15) }));
        showNotice('Voice volume raised.');
        return;
      }
      if (clean.toLowerCase().includes('volume down')) {
        setDeviceState((d) => ({ ...d, volume: Math.max(10, d.volume - 15) }));
        showNotice('Voice volume lowered.');
        return;
      }

      // If live voice is open and ready, also route into live session
      if (isLiveActiveRef.current && liveClientRef.current?.isSetupComplete) {
        appendMessage({ id: uid('msg-u'), text: clean, isUser: true, timestamp: Date.now() });
        liveClientRef.current.sendText(clean);
        setLiveUserSubtitle(clean);
        return;
      }

      appendMessage({ id: uid('msg-u'), text: clean, isUser: true, timestamp: Date.now() });
      setLiveUserSubtitle(clean);

      if (!isOnlineRef.current) {
        appendMessage({
          id: uid('msg-err'),
          text: 'You appear to be offline right now. Reconnect to chat with Aveylo.',
          isUser: false,
          timestamp: Date.now(),
        });
        return;
      }

      chatAbortRef.current?.abort();
      const abort = new AbortController();
      chatAbortRef.current = abort;

      const assistantId = uid('msg-a');
      appendMessage({ id: assistantId, text: '', isUser: false, timestamp: Date.now() });
      setIsSendingText(true);
      if (!isLiveActiveRef.current) setOrbState('THINKING');
      setStatusText('Thinking…');

      let sentenceBuf = '';
      geminiTtsPlayer.resetFallbackWarning();
      const speakOpts = {
        voice: settingsRef.current.voice,
        language: settingsRef.current.preferredLanguage,
        allowSystemFallback: true,
        onRms: (rms: number) => {
          outputRmsRef.current = rms;
        },
        onSpeakingChange: (speaking: boolean) => {
          if (!isLiveActiveRef.current) {
            setOrbState(speaking ? 'SPEAKING' : isOnlineRef.current ? 'IDLE' : 'OFFLINE');
          }
        },
        onFallbackNotice: (notice: string) => {
          showNotice(notice);
        },
      };

      try {
        const result = await streamMultiBrainResponse({
          message: clean,
          requestId: turnId,
          userName: settingsRef.current.userName || 'Surya',
          preferredLanguage: settingsRef.current.preferredLanguage,
          speakingStyle: mapVoiceStyleToIsha(settingsRef.current.voiceStyle),
          responseLength: settingsRef.current.responseLength,
          signal: abort.signal,
          history: messagesRef.current.slice(-12).map((m) => ({
            role: m.isUser ? 'user' : 'assistant',
            text: m.text.slice(0, 1200),
          })),
          onDelta: (delta, full) => {
            setLiveAssistantSubtitle(full);
            setMessages((prev) =>
              prev.map((m) => (m.id === assistantId ? { ...m, text: full } : m))
            );
            sentenceBuf += delta;
            const split = splitIntoSpeakableSentences(sentenceBuf, false);
            sentenceBuf = split.remainder;
            for (const s of split.ready) {
              geminiTtsPlayer.enqueue(s, speakOpts);
            }
          },
        });

        const finalSplit = splitIntoSpeakableSentences(sentenceBuf, true);
        for (const s of finalSplit.ready) {
          geminiTtsPlayer.enqueue(s, speakOpts);
        }

        if (result.failoverNotice) {
          showNotice(result.failoverNotice);
        } else if (result.recoveryNotice) {
          showNotice(result.recoveryNotice);
        }
        setStatusText(`${result.providerName} · Ready`);
      } catch (err) {
        if ((err as Error)?.name === 'AbortError') return;
        const isCfgErr =
          err instanceof AiConfigurationRequiredError ||
          (err as { code?: string })?.code === 'CONFIGURATION_REQUIRED';
        const msg = isCfgErr
          ? GEMINI_KEY_MISSING_MESSAGE
          : err instanceof Error
            ? err.message
            : 'Unable to reach Aveylo AI providers.';
        setMessages((prev) =>
          prev.map((m) => (m.id === assistantId ? { ...m, text: msg } : m))
        );
        if (isCfgErr) {
          setHasApiKey(false);
          setAssistantErrorCode('CONFIGURATION_REQUIRED');
          setAssistantErrorText(GEMINI_KEY_MISSING_MESSAGE);
          setStatusText(GEMINI_KEY_MISSING_MESSAGE);
          addEvent('warn', 'chat', msg, 'CONFIGURATION_REQUIRED');
        } else {
          setAssistantErrorCode('AI_UNAVAILABLE');
          setAssistantErrorText(msg);
          setStatusText(`Error: ${msg}`);
          addEvent('error', 'chat', msg, 'AI_UNAVAILABLE');
        }
      } finally {
        setIsSendingText(false);
        if (!isLiveActiveRef.current) {
          setOrbState(isOnlineRef.current ? 'IDLE' : 'OFFLINE');
        }
      }
    },
    [addEvent, appendMessage, buildCustomizationHandlers, showNotice]
  );

  useEffect(() => {
    sendCommandTextRef.current = sendCommandText;
  }, [sendCommandText]);

  const handleSendTextForm = useCallback(
    (e: React.FormEvent) => {
      e.preventDefault();
      const val = textInput.trim();
      if (!val) return;
      setTextInput('');
      void sendCommandText(val);
    },
    [sendCommandText, textInput]
  );

  const handleRequestMic = useCallback(async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((t) => t.stop());
      setMicPermission('granted');
      showNotice('Microphone access granted.');
    } catch {
      setMicPermission('denied');
      showNotice('Microphone access denied. Check browser permissions.');
    }
  }, [showNotice]);

  // Memory CRUD wired directly to original Moshi memoryStore
  const handleAddMemory = useCallback(
    (input: { key: string; value: string; category: MemoryCategory }) => {
      memoryStore.upsert({ ...input, source: 'user' });
      setMemories(memoryStore.getAll());
      showNotice(`Saved memory "${input.key}".`);
    },
    [showNotice]
  );

  const handleUpdateMemory = useCallback(
    (id: string, patch: { key?: string; value?: string; category?: MemoryCategory }) => {
      memoryStore.update(id, patch);
      setMemories(memoryStore.getAll());
    },
    []
  );

  const handleDeleteMemory = useCallback((id: string) => {
    memoryStore.remove(id);
    setMemories(memoryStore.getAll());
  }, []);

  const handleClearAllMemories = useCallback(() => {
    memoryStore.clearAll();
    setMemories([]);
    showNotice('All persistent memories cleared.');
  }, [showNotice]);

  const characterState = mapOrbToCharacterState(orbState, isSleeping);
  const liveSetupComplete = nativeSetupComplete || Boolean(liveClientRef.current?.isSetupComplete);
  const authoritativeAssistantState = resolveAssistantState({
    startupActive: startupOverlay !== null,
    isOnline,
    hasGeminiKey: hasApiKey !== false,
    micPermissionDenied: micPermission === 'denied',
    isConnecting: nativeConnecting,
    isReconnecting: nativeReconnecting,
    setupComplete: liveSetupComplete,
    micCaptureActive: nativeMicActive || (isLiveActive && !isMuted && liveSetupComplete),
    isProcessing: isSendingText || orbState === 'THINKING',
    isSpeaking: orbState === 'SPEAKING',
    isInterrupted: orbState === 'INTERRUPTED',
    isLiveSessionActive: isLiveActive,
    errorCode: assistantErrorCode,
    errorMessage: assistantErrorText,
  });
  const liveSetupComplete = nativeSetupComplete || Boolean(liveClientRef.current?.isSetupComplete);
  const authoritativeAssistantState = resolveAssistantState({
    startupActive: startupOverlay !== null,
    isOnline,
    hasGeminiKey: hasApiKey !== false,
    micPermissionDenied: micPermission === 'denied',
    isConnecting: nativeConnecting,
    isReconnecting: nativeReconnecting,
    setupComplete: liveSetupComplete,
    micCaptureActive: nativeMicActive || (isLiveActive && !isMuted && liveSetupComplete),
    isProcessing: isSendingText || orbState === 'THINKING',
    isSpeaking: orbState === 'SPEAKING',
    isInterrupted: orbState === 'INTERRUPTED',
    isLiveSessionActive: isLiveActive,
    errorCode: assistantErrorCode,
    errorMessage: assistantErrorText,
  });

  // MODE 03 — ULTRON BEAST MODE (OpenUltron HUD + Default Sentinel Humanoid Hero)
  if (interfaceMode === 'beast') {
    return (
      <>
        <UltronBeastModeView
          orbState={orbState}
          amplitude={amplitude}
          isLiveActive={isLiveActive}
          isMuted={isMuted}
          isOnline={isOnline}
          hasApiKey={hasApiKey}
          statusMessage={statusText}
          liveUserSubtitle={liveUserSubtitle}
          liveAssistantSubtitle={liveAssistantSubtitle}
          messages={messages}
          accentTone={settings.accentTone}
          orbIntensity={settings.orbIntensity}
          reducedMotion={settings.reducedMotion}
          selectedHologram={selectedHologram}
          profiles={hologramProfiles}
          performance={performanceProfile}
          micRmsRef={micRmsRef}
          outputRmsRef={outputRmsRef}
          onSelectHologram={setSelectedHologram}
          onUpdateProfile={handleUpdateHologramProfile}
          onResetProfile={handleResetHologramProfile}
          onSwitchMode={switchInterfaceMode}
          onOpenSection={(section) => {
            switchInterfaceMode('classic');
            setActiveSection(section);
          }}
          onReplayBeastIntro={() => setStartupOverlay('beast')}
          onToggleLive={handleToggleMic}
          onToggleMute={handleToggleMute}
          onInterrupt={handleInterrupt}
          onSendCommand={(txt) => void sendCommandText(txt)}
          onSentinelStats={setSentinelStats}
        />
        {startupOverlay && (
          <AveyloStartupOverlay
            variant={startupOverlay}
            settings={startupSettings}
            accentTone={settings.accentTone}
            interfaceMode={interfaceMode}
            effectiveStyle={startupEffectiveStyle}
            preferredVoiceName={settings.voice}
            isOnline={isOnline}
            hasApiKey={hasApiKey}
            liveSetupComplete={liveSetupComplete}
            assistantState={authoritativeAssistantState}
            onComplete={() => setStartupOverlay(null)}
          />
        )}
      </>
    );
  }

  // MODE 02 — SENTINEL HUMANOID (Dedicated Full-Viewport Procedural 3D Bust)
  if (interfaceMode === 'sentinel') {
    return (
      <>
        <SentinelModeView
          orbState={orbState}
          isLiveActive={isLiveActive}
          isMuted={isMuted}
          isOnline={isOnline}
          statusMessage={statusText}
          liveUserSubtitle={liveUserSubtitle}
          liveAssistantSubtitle={liveAssistantSubtitle}
          profile={hologramProfiles.sentinel_humanoid}
          performance={performanceProfile}
          micRmsRef={micRmsRef}
          outputRmsRef={outputRmsRef}
          onUpdateProfile={(patch) => handleUpdateHologramProfile('sentinel_humanoid', patch)}
          onResetProfile={() => handleResetHologramProfile('sentinel_humanoid')}
          onSwitchMode={switchInterfaceMode}
          onToggleLive={handleToggleMic}
          onToggleMute={handleToggleMute}
          onInterrupt={handleInterrupt}
          onSentinelStats={setSentinelStats}
        />
        {startupOverlay && (
          <AveyloStartupOverlay
            variant={startupOverlay}
            settings={startupSettings}
            accentTone={settings.accentTone}
            interfaceMode={interfaceMode}
            effectiveStyle={startupEffectiveStyle}
            preferredVoiceName={settings.voice}
            isOnline={isOnline}
            hasApiKey={hasApiKey}
            onComplete={() => setStartupOverlay(null)}
          />
        )}
      </>
    );
  }

  // MODE 01 — ISHA CLASSIC (Restored Original Moshi Liquid-Glass Interface)
  return (
    <div className="moshi-grid-bg min-h-[100dvh] w-full flex flex-col md:flex-row relative overflow-x-hidden">
      <ThemeBackdrop
        accentTone={settings.accentTone}
        isActive={isLiveActive}
        reducedMotion={settings.reducedMotion}
        characterState={characterState}
        amplitude={amplitude}
        orbIntensity={settings.orbIntensity}
      />

      <MoshiNavigation
        activeSection={activeSection}
        onSelect={setActiveSection}
        unreadCount={messages.length}
        interfaceMode={interfaceMode}
        onSwitchMode={switchInterfaceMode}
      />

      <main className="relative z-10 flex-1 min-w-0 min-h-[100dvh] overflow-x-hidden">
        {activeSection === 'HOME' && (
          <MoshiHome
            characterState={characterState}
            amplitude={amplitude}
            statusText={statusText}
            isActive={isLiveActive}
            isMuted={isMuted}
            isOnline={isOnline}
            hasApiKey={hasApiKey}
            liveSetupComplete={liveSetupComplete}
            assistantState={authoritativeAssistantState}
            micPermission={micPermission}
            isSleeping={isSleeping}
            reducedMotion={settings.reducedMotion}
            outfit={settings.outfit}
            characterView={settings.characterView}
            accentTone={settings.accentTone}
            orbIntensity={settings.orbIntensity}
            voiceName={settings.voice}
            zenMode={settings.zenMode}
            volume={deviceState.volume}
            memoriesCount={memories.length}
            messages={messages}
            agentState={agentState}
            settingsNotice={settingsNotice}
            onDismissSettingsNotice={() => setSettingsNotice(null)}
            onToggleZenMode={() => setSettings((prev) => ({ ...prev, zenMode: !prev.zenMode }))}
            onSelectAccentTone={(tone) => setSettings((prev) => ({ ...prev, accentTone: tone }))}
            onSelectOutfit={(outfit) => setSettings((prev) => ({ ...prev, outfit }))}
            onSwitchCharacterView={(characterView) =>
              setSettings((prev) => ({ ...prev, characterView }))
            }
            onSetVolume={(volume) => setDeviceState((d) => ({ ...d, volume }))}
            onSendCommand={(txt) => void sendCommandText(txt)}
            onToggleMic={handleToggleMic}
            onToggleMute={handleToggleMute}
            onInterrupt={handleInterrupt}
            onToggleSleep={handleToggleSleep}
            onOpenChat={() => setActiveSection('CHAT')}
            onOpenAutomation={() => setActiveSection('AUTOMATION')}
            onOpenConfigure={() => setActiveSection('SETTINGS')}
            onMicPointerDown={handleMicPointerDown}
            onMicPointerUp={handleMicPointerUp}
            onMicPointerCancel={handleMicPointerCancel}
            onEnterUltronMode={() => switchInterfaceMode('beast')}
            onEnterSentinelMode={() => switchInterfaceMode('sentinel')}
          />
        )}

        {activeSection === 'CHAT' && (
          <MoshiChat
            characterState={characterState}
            amplitude={amplitude}
            statusText={statusText}
            isActive={isLiveActive}
            isMuted={isMuted}
            isOnline={isOnline}
            hasApiKey={hasApiKey}
            liveSetupComplete={liveSetupComplete}
            assistantState={authoritativeAssistantState}
            messages={messages}
            textInput={textInput}
            isSendingText={isSendingText}
            deviceState={deviceState}
            accentTone={settings.accentTone}
            onOpenConfigure={() => setActiveSection('SETTINGS')}
            onTextChange={setTextInput}
            onSendText={handleSendTextForm}
            onToggleMute={handleToggleMute}
            onInterrupt={handleInterrupt}
            onMicPointerDown={handleMicPointerDown}
            onMicPointerUp={handleMicPointerUp}
            onMicPointerCancel={handleMicPointerCancel}
          />
        )}

        {activeSection === 'MEMORY' && (
          <MemoryView
            messages={messages}
            settings={settings}
            memories={memories}
            migratedFromLegacy={migratedFromLegacy}
            onClearSession={() => {
              setMessages([]);
              setLiveUserSubtitle('');
              setLiveAssistantSubtitle('');
              showNotice('Session buffer purged.');
            }}
            onOpenSettings={() => setActiveSection('SETTINGS')}
            onAddMemory={handleAddMemory}
            onUpdateMemory={handleUpdateMemory}
            onDeleteMemory={handleDeleteMemory}
            onClearAllMemories={handleClearAllMemories}
          />
        )}

        {activeSection === 'AUTOMATION' && (
          <AutomationView
            agentState={agentState}
            onStartAgent={(goal) => {
              startNativeAutonomousTask(goal);
              showNotice(`Agent started: ${goal}`);
            }}
            onStopAgent={() => {
              stopNativeAutonomousTask();
              showNotice('Agent halted.');
            }}
            onConfirmAgentStep={(approved) => confirmNativeAutonomousStep(approved)}
            onRunCommand={(cmd) => {
              setActiveSection('CHAT');
              void sendCommandText(cmd);
            }}
          />
        )}

        {activeSection === 'SETTINGS' && (
          <SettingsModal
            settings={settings}
            micPermission={micPermission}
            speechSupported={speechSupported}
            isOnline={isOnline}
            hasApiKey={hasApiKey}
            onRequestMic={() => void handleRequestMic()}
            onSimulateIncomingCall={(callerName) => {
              const announcement = `Incoming call from ${callerName}.`;
              showNotice(announcement);
              setStatusText(announcement);
              if (liveClientRef.current?.isSetupComplete) {
                liveClientRef.current.sendText(announcement);
              }
            }}
            onSelectTheme={(tone) => setSettings((prev) => ({ ...prev, accentTone: tone }))}
            onSave={(next) => {
              setSettings(next);
              showNotice('Configuration saved.');
            }}
            interfaceMode={interfaceMode}
            onSwitchMode={switchInterfaceMode}
            typographySettings={typography}
            onApplyTypography={setTypography}
            selectedHologram={selectedHologram}
            hologramProfiles={hologramProfiles}
            onSelectHologram={setSelectedHologram}
            onUpdateHologramProfile={handleUpdateHologramProfile}
            onResetHologramProfile={handleResetHologramProfile}
            startupSettings={startupSettings}
            onUpdateStartupSettings={handleUpdateStartupSettings}
            onReplayStartup={(variant) => {
              const previewStyle: StartupAnimationStyle =
                startupSettings.animationStyle === 'instant'
                  ? 'minimal'
                  : startupSettings.animationStyle;
              setStartupEffectiveStyle(previewStyle);
              setStartupOverlay(variant);
            }}
            performanceProfile={performanceProfile}
            onChangePerformance={setPerformanceProfile}
            onExportData={handleExportData}
            onOpenDiagnostics={() => setShowDiagnosticsModal(true)}
            canUndo={canUndo}
            onUndoLastSetting={() => void handleUndoLastSetting()}
            presets={presets}
            onSavePreset={(name) => {
              const next = saveUserPreset(name, getCustomizationSnapshot());
              setPresets(next);
              showNotice(`Saved preset "${name}".`);
            }}
            onApplyPreset={(id) => {
              handleApplyPresetById(id);
            }}
            onDeletePreset={(id) => {
              setPresets(deleteFavoritePreset(id));
              showNotice('Preset deleted.');
            }}
            onCredentialsChanged={() => {
              void refreshHealthAndCredentials();
            }}
          />
        )}
      </main>

      {/* Interactive Ambiguity Clarification Banner (e.g. "Ultron laga do") */}
      {pendingClarification && (
        <div
          className="fixed bottom-20 left-1/2 -translate-x-1/2 z-[90] w-[92vw] max-w-md rounded-2xl moshi-glass border-[rgba(var(--moshi-accent-rgb),0.55)] p-4 text-[var(--moshi-text)] space-y-3"
          role="dialog"
          aria-label="Clarify customization command"
        >
          <div className="flex items-start justify-between gap-2">
            <p className="text-xs leading-relaxed text-[var(--moshi-text-soft)]">{pendingClarification.question}</p>
            <button
              type="button"
              onClick={() => setPendingClarification(null)}
              aria-label="Dismiss clarification"
              className="text-[var(--moshi-muted)] hover:text-[var(--moshi-text)] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            {pendingClarification.options.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={async () => {
                  setPendingClarification(null);
                  const res = await customizationEngine.executeActions(
                    [opt.action],
                    buildCustomizationHandlers()
                  );
                  setCanUndo(customizationEngine.getHistoryStack().size() > 0);
                  if (res[0]) showNotice(res[0].displayName);
                }}
                className="px-3 py-1.5 rounded-xl text-[11px] uppercase moshi-glass-accent hover:brightness-110 text-[var(--moshi-text)] cursor-pointer"
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Dedicated Developer Diagnostics Drawer/Modal (technical stats kept out of main UI) */}
      {showDiagnosticsModal && (
        <div
          className="fixed inset-0 z-[80] bg-black/60 backdrop-blur-md flex items-center justify-center p-3 sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-label="Developer Diagnostics"
        >
          <div className="relative w-full max-w-4xl max-h-[88vh] overflow-y-auto moshi-scroll rounded-3xl moshi-glass p-5 sm:p-6 text-[var(--moshi-text)] shadow-2xl">
            <button
              type="button"
              onClick={() => setShowDiagnosticsModal(false)}
              aria-label="Close Developer Diagnostics"
              className="absolute top-4 right-4 w-9 h-9 rounded-full moshi-glass-subtle hover:border-[rgba(var(--moshi-accent-rgb),0.55)] flex items-center justify-center text-[var(--moshi-text)] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
            <IshaDiagnosticsScreen
              metrics={metrics}
              events={events}
              wakeWordSupported={speechSupported}
              encryptionLabel={encryptionLabel}
              sentinelStats={sentinelStats}
              onClearEvents={() => setEvents([])}
            />
          </div>
        </div>
      )}

      {startupOverlay && (
        <AveyloStartupOverlay
          variant={startupOverlay}
          settings={startupSettings}
          accentTone={settings.accentTone}
          interfaceMode={interfaceMode}
          effectiveStyle={startupEffectiveStyle}
          preferredVoiceName={settings.voice}
          isOnline={isOnline}
          hasApiKey={hasApiKey}
          onComplete={() => setStartupOverlay(null)}
        />
      )}
    </div>
  );
}

export default App;
