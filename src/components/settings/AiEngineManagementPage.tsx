import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  ClipboardPaste,
  Eye,
  EyeOff,
  Globe,
  KeyRound,
  Mic,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
  Volume2,
  Wifi,
  Zap,
} from 'lucide-react';
import {
  getNativeBridgeState,
  getNativeProviderStatuses,
  isAndroidNativeHost,
  removeNativeProviderKey,
  saveNativeProviderKey,
  subscribeNativeEvent,
  testNativeProviderConnection,
  type NativeProviderKeyStatus,
} from '../../bridge/moshiNativeBridge';
import {
  connectionManager,
  type ConnectionSnapshot,
  type SubsystemStatus,
} from '../../services/connectionManager';
import { MOSHI_GLASS_PANEL, MOSHI_GLASS_SUBTLE } from '../../theme/moshiTheme';

export type ProviderId = 'gemini' | 'openai';

export type CredentialDisplayState =
  | 'INITIALIZING'
  | 'NOT CONFIGURED'
  | 'KEY SAVED'
  | 'VERIFYING'
  | 'VERIFIED'
  | 'INVALID CREDENTIAL'
  | 'MODEL UNAVAILABLE'
  | 'QUOTA EXCEEDED'
  | 'CONNECTION ERROR'
  | 'OFFLINE';

interface ProviderCardDef {
  id: ProviderId;
  sectionNum: '01' | '02';
  name: string;
  short: string;
  tagline: string;
  defaultModel: string;
  models: string[];
  accent: string;
  placeholder: string;
  supportsLiveVoice: boolean;
}

const PROVIDER_DEFS: ProviderCardDef[] = [
  {
    id: 'gemini',
    sectionNum: '01',
    name: 'Google Gemini',
    short: 'GM',
    tagline: 'Primary Live voice engine and reasoning brain (single shared credential).',
    defaultModel: 'gemini-2.5-flash',
    models: ['gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-helium', 'gemini-4-hydrogen'],
    accent: '#3B82F6',
    placeholder: 'AIza...',
    supportsLiveVoice: true,
  },
  {
    id: 'openai',
    sectionNum: '02',
    name: 'OpenAI',
    short: 'OA',
    tagline: 'GPT text reasoning brain. Voice sessions still require Google Gemini.',
    defaultModel: 'gpt-4o-mini',
    models: ['gpt-4o-mini', 'gpt-4o', 'gpt-4.1-mini', 'gpt-4.1'],
    accent: '#10B981',
    placeholder: 'sk-...',
    supportsLiveVoice: false,
  },
];

export const LIVE_VOICE_MODELS = [
  {
    id: 'models/gemini-2.5-flash-native-audio-preview-09-2025',
    label: 'Gemini 2.5 Flash Native Audio (Preview 09-2025)',
  },
  {
    id: 'models/gemini-2.5-flash-native-audio-latest',
    label: 'Gemini 2.5 Flash Native Audio (Latest)',
  },
  {
    id: 'models/gemini-2.5-flash-native-audio-preview-12-2025',
    label: 'Gemini 2.5 Flash Native Audio (Preview 12-2025)',
  },
];

export const DEFAULT_LIVE_VOICE_MODEL = LIVE_VOICE_MODELS[0].id;

interface ProviderRuntimeMeta {
  configured: boolean;
  source: 'vault' | 'env' | 'keystore' | 'none';
  maskedKey: string | null;
  updatedAt: number | null;
  lastVerifiedAt: number | null;
  lastLatencyMs: number | null;
  lastError: string | null;
}

interface ServerProvidersSnapshot {
  config?: {
    slots?: {
      gemini_voice?: { providerId: string; model: string; voiceName?: string };
      primary_brain?: { providerId: string; model: string };
      secondary_brain?: { providerId: string; model: string; enabled?: boolean };
    };
    failover?: {
      autoFailoverEnabled?: boolean;
    };
  };
  providers?: Record<string, ProviderRuntimeMeta>;
  vaultPersistence?: 'encrypted_file' | 'memory_ephemeral';
  activeProviderId?: string | null;
  failoverCount?: number;
}

export interface RoutingPrefs {
  primary: ProviderId;
  secondary: ProviderId | 'none';
  autoFailover: boolean;
  liveVoiceModel: string;
}

export interface AiEngineManagementPageProps {
  onBack?: () => void;
  defaultVoice?: string;
  defaultLanguage?: 'hinglish' | 'hi' | 'en' | 'bn';
  onStatusUpdated?: (snap: ServerProvidersSnapshot) => void;
  onCredentialsChanged?: () => void;
}

export const PREFS_MODELS_KEY = 'aveylo_provider_models_v2';
export const PREFS_ROLES_KEY = 'aveylo_provider_roles_v2';

function emptyMeta(): ProviderRuntimeMeta {
  return {
    configured: false,
    source: 'none',
    maskedKey: null,
    updatedAt: null,
    lastVerifiedAt: null,
    lastLatencyMs: null,
    lastError: null,
  };
}

export function loadSavedRoutingPrefs(): RoutingPrefs {
  try {
    const raw = JSON.parse(localStorage.getItem(PREFS_ROLES_KEY) || '{}') as Partial<RoutingPrefs>;
    const primary: ProviderId = raw.primary === 'openai' ? 'openai' : 'gemini';
    const rawSecondary = raw.secondary;
    let secondary: ProviderId | 'none' =
      rawSecondary === 'none'
        ? 'none'
        : rawSecondary === 'gemini' || rawSecondary === 'openai'
          ? rawSecondary
          : primary === 'gemini'
            ? 'openai'
            : 'gemini';
    if (secondary === primary) {
      secondary = primary === 'gemini' ? 'openai' : 'gemini';
    }
    const liveVoiceModel =
      typeof raw.liveVoiceModel === 'string' && raw.liveVoiceModel.trim()
        ? raw.liveVoiceModel.trim()
        : DEFAULT_LIVE_VOICE_MODEL;
    return {
      primary,
      secondary,
      autoFailover: raw.autoFailover !== false,
      liveVoiceModel,
    };
  } catch {
    return {
      primary: 'gemini',
      secondary: 'openai',
      autoFailover: true,
      liveVoiceModel: DEFAULT_LIVE_VOICE_MODEL,
    };
  }
}

export function deriveCredentialState(
  meta: ProviderRuntimeMeta,
  opts: { initializing: boolean; verifying: boolean; online: boolean }
): CredentialDisplayState {
  if (opts.initializing) return 'INITIALIZING';
  if (opts.verifying) return 'VERIFYING';
  if (!opts.online && !meta.configured) return 'OFFLINE';
  if (meta.lastError) {
    const lower = meta.lastError.toLowerCase();
    if (lower.includes('401') || lower.includes('invalid') || lower.includes('unauth') || lower.includes('api key')) {
      return 'INVALID CREDENTIAL';
    }
    if (lower.includes('404') || lower.includes('model') || lower.includes('not found') || lower.includes('decommission')) {
      return 'MODEL UNAVAILABLE';
    }
    if (lower.includes('429') || lower.includes('402') || lower.includes('quota') || lower.includes('billing') || lower.includes('rate')) {
      return 'QUOTA EXCEEDED';
    }
    if (lower.includes('offline') || lower.includes('network') || lower.includes('timeout')) {
      return 'CONNECTION ERROR';
    }
    return 'CONNECTION ERROR';
  }
  if (meta.lastVerifiedAt) return 'VERIFIED';
  if (meta.configured) return 'KEY SAVED';
  return 'NOT CONFIGURED';
}

function statusPillClass(status: SubsystemStatus | CredentialDisplayState | string): string {
  switch (status) {
    case 'READY':
    case 'VERIFIED':
    case 'CONNECTED':
    case 'ACTIVE':
    case 'LISTENING':
      return 'text-emerald-400 border-emerald-500/40 bg-emerald-500/10';
    case 'KEY SAVED':
    case 'STANDALONE MODE':
      return 'text-sky-300 border-sky-500/40 bg-sky-500/10';
    case 'INITIALIZING':
    case 'VERIFYING':
    case 'CONNECTING':
    case 'RATE LIMITED':
      return 'text-amber-300 border-amber-500/40 bg-amber-500/10';
    case 'INVALID KEY':
    case 'INVALID CREDENTIAL':
    case 'AUTHENTICATION FAILED':
    case 'QUOTA EXCEEDED':
    case 'MODEL UNAVAILABLE':
    case 'PERMISSION DENIED':
    case 'OFFLINE':
      return 'text-red-400 border-red-500/40 bg-red-500/10';
    case 'SERVER UNAVAILABLE':
    case 'CONNECTION ERROR':
      return 'text-orange-300 border-orange-500/40 bg-orange-500/10';
    default:
      return 'text-[var(--moshi-muted)] border-[var(--moshi-divider)] bg-transparent';
  }
}

export const AiEngineManagementPage: React.FC<AiEngineManagementPageProps> = ({
  onBack,
  onStatusUpdated,
  onCredentialsChanged,
}) => {
  const isAndroid = isAndroidNativeHost();
  const [connSnap, setConnSnap] = useState<ConnectionSnapshot>(() => connectionManager.getSnapshot());
  const [initializing, setInitializing] = useState(true);
  const [serverReachable, setServerReachable] = useState<boolean | null>(null);
  const [vaultPersistence, setVaultPersistence] = useState<string>(isAndroid ? 'android_keystore' : 'server_vault');
  const [providerMeta, setProviderMeta] = useState<Record<ProviderId, ProviderRuntimeMeta>>({
    gemini: emptyMeta(),
    openai: emptyMeta(),
  });
  const [verifyingId, setVerifyingId] = useState<ProviderId | null>(null);
  const [keyDrafts, setKeyDrafts] = useState<Record<ProviderId, string>>({ gemini: '', openai: '' });
  const [showKey, setShowKey] = useState<Record<ProviderId, boolean>>({ gemini: false, openai: false });
  const [selectedModels, setSelectedModels] = useState<Record<ProviderId, string>>(() => {
    const defaults: Record<ProviderId, string> = {
      gemini: PROVIDER_DEFS[0].defaultModel,
      openai: PROVIDER_DEFS[1].defaultModel,
    };
    try {
      const saved = JSON.parse(localStorage.getItem(PREFS_MODELS_KEY) || '{}') as Record<string, string>;
      if (saved.gemini) defaults.gemini = saved.gemini;
      if (saved.openai) defaults.openai = saved.openai;
    } catch {
      // ignore
    }
    return defaults;
  });
  const [roles, setRoles] = useState<RoutingPrefs>(() => loadSavedRoutingPrefs());
  const [backendDraft, setBackendDraft] = useState(connectionManager.getRemoteBackendUrl() || '');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [voiceActiveNow, setVoiceActiveNow] = useState(false);

  // Diagnostic microphone meter (standalone test inside Section 03)
  const [micTesting, setMicTesting] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const micStopRef = useRef<(() => void) | null>(null);

  const geminiInputRef = useRef<HTMLInputElement | null>(null);
  const openaiInputRef = useRef<HTMLInputElement | null>(null);

  const showNotice = useCallback((kind: 'ok' | 'err', text: string) => {
    setNotice({ kind, text });
    window.setTimeout(() => {
      setNotice((prev) => (prev?.text === text ? null : prev));
    }, 5500);
  }, []);

  useEffect(() => connectionManager.subscribe(setConnSnap), []);

  useEffect(() => {
    return () => {
      micStopRef.current?.();
      micStopRef.current = null;
    };
  }, []);

  const persistRoles = useCallback((next: RoutingPrefs) => {
    setRoles(next);
    try {
      localStorage.setItem(PREFS_ROLES_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
  }, []);

  const mergeNativeStatuses = useCallback((raw?: Record<string, NativeProviderKeyStatus>) => {
    if (!raw) return;
    setProviderMeta((prev) => {
      const next = { ...prev };
      for (const def of PROVIDER_DEFS) {
        const item = raw[def.id];
        if (!item) continue;
        next[def.id] = {
          configured: Boolean(item.configured),
          source: item.configured ? 'keystore' : 'none',
          maskedKey: item.maskedKey || null,
          updatedAt: item.updatedAt || null,
          lastVerifiedAt: item.lastVerifiedAt || null,
          lastLatencyMs: item.lastLatencyMs ?? null,
          lastError: item.lastError || null,
        };
      }
      return next;
    });
  }, []);

  const mergeServerSnapshot = useCallback(
    (snap: ServerProvidersSnapshot) => {
      if (snap.vaultPersistence) setVaultPersistence(snap.vaultPersistence);
      if (snap.providers) {
        setProviderMeta((prev) => {
          const next = { ...prev };
          for (const def of PROVIDER_DEFS) {
            const p = snap.providers?.[def.id];
            if (!p) continue;
            next[def.id] = {
              configured: Boolean(p.configured),
              source: p.source || 'none',
              maskedKey: p.maskedKey || null,
              updatedAt: p.updatedAt || null,
              lastVerifiedAt: p.lastVerifiedAt || null,
              lastLatencyMs: p.lastLatencyMs ?? null,
              lastError: p.lastError || null,
            };
          }
          return next;
        });
      }
      const pSlot = snap.config?.slots?.primary_brain?.providerId;
      const sSlot = snap.config?.slots?.secondary_brain?.providerId;
      const sEnabled = snap.config?.slots?.secondary_brain?.enabled;
      const autoFo = snap.config?.failover?.autoFailoverEnabled;
      if (pSlot === 'gemini' || pSlot === 'openai') {
        setRoles((prev) => {
          const primary: ProviderId = pSlot;
          let secondary: ProviderId | 'none' =
            sEnabled === false
              ? 'none'
              : sSlot === 'gemini' || sSlot === 'openai'
                ? sSlot
                : prev.secondary;
          if (secondary === primary) {
            secondary = primary === 'gemini' ? 'openai' : 'gemini';
          }
          const next: RoutingPrefs = {
            ...prev,
            primary,
            secondary,
            autoFailover: autoFo !== undefined ? autoFo : prev.autoFailover,
          };
          return next;
        });
      }
      onStatusUpdated?.(snap);
    },
    [onStatusUpdated]
  );

  const refreshAll = useCallback(async () => {
    try {
      if (isAndroid) {
        const bridge = getNativeBridgeState();
        setVoiceActiveNow(Boolean(bridge.nativeVoiceActive));
        const nativeRes = getNativeProviderStatuses();
        if (nativeRes?.ok && nativeRes.providers) {
          mergeNativeStatuses(nativeRes.providers);
          setVaultPersistence('android_keystore');
        }
      }

      const url = connectionManager.resolveApiUrl('/api/providers/status');
      if (!url) {
        setServerReachable(false);
        connectionManager.updateSubsystem(
          'remoteBackend',
          'STANDALONE MODE',
          'Direct HTTPS from Android Keystore — optional backend URL not set'
        );
        return;
      }

      const started = performance.now();
      const res = await fetch(url);
      const latency = Math.round(performance.now() - started);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as ServerProvidersSnapshot;
      setServerReachable(true);
      connectionManager.updateSubsystem('remoteBackend', 'CONNECTED', `Remote backend reachable (${latency}ms)`, latency);
      mergeServerSnapshot(data);
    } catch {
      setServerReachable(false);
      connectionManager.updateSubsystem(
        'remoteBackend',
        'SERVER UNAVAILABLE',
        isAndroid
          ? 'Optional remote backend unreachable — standalone Android Keystore remains active'
          : 'Backend unreachable — verify server status'
      );
    } finally {
      setInitializing(false);
    }
  }, [isAndroid, mergeNativeStatuses, mergeServerSnapshot]);

  useEffect(() => {
    void refreshAll();
  }, [refreshAll]);

  useEffect(() => {
    if (!isAndroid) return;
    const unsubTest = subscribeNativeEvent<{
      ok: boolean;
      providerId: string;
      latencyMs?: number;
      message?: string;
      providers?: Record<string, NativeProviderKeyStatus>;
    }>('onProviderTestResult', (ev) => {
      setBusyId(null);
      setVerifyingId(null);
      if (ev.providers) mergeNativeStatuses(ev.providers);
      if (ev.ok) {
        showNotice('ok', `${ev.providerId === 'gemini' ? 'Google Gemini' : 'OpenAI'} verified (${ev.latencyMs ?? 0}ms).`);
      } else {
        showNotice('err', `${ev.providerId === 'gemini' ? 'Google Gemini' : 'OpenAI'} check failed: ${ev.message || 'Verify key or model.'}`);
      }
      onCredentialsChanged?.();
    });
    const unsubVoice = subscribeNativeEvent<{ running?: boolean; setupComplete?: boolean }>('onLiveServiceState', (ev) => {
      setVoiceActiveNow(Boolean(ev.running && ev.setupComplete));
    });
    return () => {
      unsubTest();
      unsubVoice();
    };
  }, [isAndroid, mergeNativeStatuses, onCredentialsChanged, showNotice]);

  const handleSaveKey = async (providerId: ProviderId) => {
    const rawKey = (keyDrafts[providerId] || '').trim();
    if (!rawKey) {
      showNotice('err', 'Paste an API key before saving.');
      return;
    }
    setBusyId(`save-${providerId}`);
    try {
      if (isAndroid) {
        const ack = saveNativeProviderKey(providerId, rawKey);
        if (!ack.ok) throw new Error(ack.message || 'Failed to save key in Android Keystore.');
        if (ack.providers) mergeNativeStatuses(ack.providers);
        setKeyDrafts((p) => ({ ...p, [providerId]: '' }));
        showNotice('ok', `${providerId === 'gemini' ? 'Google Gemini' : 'OpenAI'} key encrypted in Android Keystore.`);
        onCredentialsChanged?.();
        return;
      }

      const url = connectionManager.resolveApiUrl('/api/providers/credentials');
      if (!url) throw new Error('No backend server configured.');
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ providerId, apiKey: rawKey }),
      });
      const json = (await res.json()) as { ok?: boolean; error?: string; status?: ServerProvidersSnapshot };
      if (!res.ok || !json.ok) throw new Error(json.error || 'Failed to save API key.');
      setKeyDrafts((p) => ({ ...p, [providerId]: '' }));
      if (json.status) mergeServerSnapshot(json.status);
      showNotice('ok', `${providerId === 'gemini' ? 'Google Gemini' : 'OpenAI'} key saved securely.`);
      onCredentialsChanged?.();
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Failed to save API key.');
    } finally {
      setBusyId(null);
    }
  };

  const handleRemoveKey = async (providerId: ProviderId) => {
    setBusyId(`rm-${providerId}`);
    try {
      if (isAndroid) {
        const ack = removeNativeProviderKey(providerId);
        if (ack.providers) mergeNativeStatuses(ack.providers);
        showNotice('ok', `${providerId === 'gemini' ? 'Google Gemini' : 'OpenAI'} key deleted from Android Keystore.`);
        onCredentialsChanged?.();
        return;
      }
      const url = connectionManager.resolveApiUrl(`/api/providers/by-provider/${providerId}`);
      if (!url) throw new Error('No backend server configured.');
      const res = await fetch(url, { method: 'DELETE' });
      const json = (await res.json()) as { ok?: boolean; status?: ServerProvidersSnapshot };
      if (json.status) mergeServerSnapshot(json.status);
      showNotice('ok', `${providerId === 'gemini' ? 'Google Gemini' : 'OpenAI'} key deleted.`);
      onCredentialsChanged?.();
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Failed to delete key.');
    } finally {
      setBusyId(null);
    }
  };

  const handleTestKey = async (providerId: ProviderId) => {
    setBusyId(`test-${providerId}`);
    setVerifyingId(providerId);
    const model = selectedModels[providerId];
    try {
      if (isAndroid) {
        const ack = testNativeProviderConnection(providerId, model);
        if (!ack.ok) {
          setBusyId(null);
          setVerifyingId(null);
          throw new Error(ack.message || 'Could not verify provider.');
        }
        return;
      }
      const url = connectionManager.resolveApiUrl('/api/providers/test');
      if (!url) throw new Error('No backend server configured.');
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ providerId, model }),
      });
      const json = (await res.json()) as { ok?: boolean; error?: string; message?: string; status?: ServerProvidersSnapshot };
      if (json.status) mergeServerSnapshot(json.status);
      if (!res.ok || !json.ok) {
        throw new Error(json.error || 'Verification failed.');
      }
      showNotice('ok', json.message || `${providerId === 'gemini' ? 'Google Gemini' : 'OpenAI'} verified.`);
      onCredentialsChanged?.();
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Verification failed.');
    } finally {
      if (!isAndroid) {
        setBusyId(null);
        setVerifyingId(null);
      }
    }
  };

  const handlePaste = async (providerId: ProviderId) => {
    try {
      const clip = await navigator.clipboard.readText();
      if (clip?.trim()) {
        setKeyDrafts((p) => ({ ...p, [providerId]: clip.trim() }));
        showNotice('ok', 'Pasted from clipboard.');
      }
    } catch {
      showNotice('err', 'Clipboard access denied. Paste manually.');
    }
  };

  const handleModelChange = (providerId: ProviderId, model: string) => {
    setSelectedModels((prev) => {
      const next = { ...prev, [providerId]: model };
      try {
        localStorage.setItem(PREFS_MODELS_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const syncRoleToServer = async (next: RoutingPrefs) => {
    const url = connectionManager.resolveApiUrl('/api/providers/config');
    if (!url || !serverReachable) return;
    try {
      await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          slot: 'primary_brain',
          providerId: next.primary,
          model: selectedModels[next.primary],
          enabled: true,
        }),
      });
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          slot: 'secondary_brain',
          providerId: next.secondary === 'none' ? (next.primary === 'gemini' ? 'openai' : 'gemini') : next.secondary,
          model:
            next.secondary === 'none'
              ? selectedModels[next.primary === 'gemini' ? 'openai' : 'gemini']
              : selectedModels[next.secondary],
          enabled: next.secondary !== 'none',
          failover: { autoFailoverEnabled: next.autoFailover },
        }),
      });
      const json = (await res.json()) as { status?: ServerProvidersSnapshot };
      if (json.status) mergeServerSnapshot(json.status);
    } catch {
      // Local role saved even when backend is offline
    }
  };

  const handleSetPrimary = async (providerId: ProviderId) => {
    const nextSecondary: ProviderId | 'none' =
      roles.secondary === providerId ? 'none' : roles.secondary;
    const next: RoutingPrefs = { ...roles, primary: providerId, secondary: nextSecondary };
    persistRoles(next);
    await syncRoleToServer(next);
    onCredentialsChanged?.();
    showNotice('ok', `${providerId === 'gemini' ? 'Google Gemini' : 'OpenAI'} set as Primary Brain.`);
  };

  const handleSetSecondary = async (providerId: ProviderId | 'none') => {
    if (providerId !== 'none' && providerId === roles.primary) {
      showNotice('err', 'Primary and Secondary Brain cannot be the same provider.');
      return;
    }
    const next: RoutingPrefs = { ...roles, secondary: providerId };
    persistRoles(next);
    await syncRoleToServer(next);
    onCredentialsChanged?.();
    showNotice(
      'ok',
      providerId === 'none'
        ? 'Secondary failover disabled.'
        : `${providerId === 'gemini' ? 'Google Gemini' : 'OpenAI'} set as Secondary Brain.`
    );
  };

  const handleToggleAutoFailover = async () => {
    const next: RoutingPrefs = { ...roles, autoFailover: !roles.autoFailover };
    persistRoles(next);
    await syncRoleToServer(next);
    showNotice('ok', `Auto failover ${next.autoFailover ? 'enabled' : 'disabled'}.`);
  };

  const handleLiveVoiceModelChange = (modelId: string) => {
    const next: RoutingPrefs = { ...roles, liveVoiceModel: modelId };
    persistRoles(next);
    showNotice('ok', 'Live voice model preference saved.');
  };

  const handleSaveBackendUrl = () => {
    const res = connectionManager.setRemoteBackendUrl(backendDraft);
    if (!res.ok) {
      showNotice('err', res.error || 'Invalid HTTPS URL.');
      return;
    }
    showNotice('ok', res.url ? `Remote backend set to ${res.url}.` : 'Switched to standalone Android mode.');
    void refreshAll();
  };

  const toggleMicDiagnostic = async () => {
    if (micTesting) {
      micStopRef.current?.();
      micStopRef.current = null;
      setMicTesting(false);
      setMicLevel(0);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const ctx = new AudioContext();
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);
      setMicTesting(true);
      let raf = 0;
      const tick = () => {
        analyser.getByteTimeDomainData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i++) {
          const v = (data[i] - 128) / 128;
          sum += v * v;
        }
        const rms = Math.min(1, Math.sqrt(sum / data.length) * 3.5);
        setMicLevel(rms);
        raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
      micStopRef.current = () => {
        cancelAnimationFrame(raf);
        stream.getTracks().forEach((t) => t.stop());
        void ctx.close().catch(() => undefined);
      };
    } catch {
      showNotice('err', 'Microphone access denied or busy in another app.');
    }
  };

  const isOnline = typeof navigator === 'undefined' ? true : navigator.onLine !== false;
  const geminiState = deriveCredentialState(providerMeta.gemini, {
    initializing,
    verifying: verifyingId === 'gemini',
    online: isOnline,
  });
  const openaiState = deriveCredentialState(providerMeta.openai, {
    initializing,
    verifying: verifyingId === 'openai',
    online: isOnline,
  });

  const voiceSessionStatus = voiceActiveNow
    ? 'LISTENING'
    : !providerMeta.gemini.configured
      ? 'NOT CONFIGURED'
      : geminiState === 'INVALID CREDENTIAL'
        ? 'INVALID CREDENTIAL'
        : geminiState === 'VERIFIED'
          ? 'READY (IDLE)'
          : geminiState === 'KEY SAVED'
            ? 'KEY SAVED (UNVERIFIED)'
            : geminiState;

  const activeProviderLabel =
    roles.primary === 'gemini'
      ? providerMeta.gemini.configured
        ? 'Google Gemini'
        : roles.secondary === 'openai' && providerMeta.openai.configured
          ? 'OpenAI (Backup)'
          : 'Not configured'
      : providerMeta.openai.configured
        ? 'OpenAI'
        : roles.secondary === 'gemini' && providerMeta.gemini.configured
          ? 'Google Gemini (Backup)'
          : 'Not configured';

  const subsystemList = Object.values(connSnap.subsystems);

  const renderProviderSection = (def: ProviderCardDef) => {
    const meta = providerMeta[def.id];
    const credState = def.id === 'gemini' ? geminiState : openaiState;
    const isPrimary = roles.primary === def.id;
    const isSecondary = roles.secondary === def.id;
    const visible = showKey[def.id];
    const inputRef = def.id === 'gemini' ? geminiInputRef : openaiInputRef;

    return (
      <section
        key={def.id}
        className={`${MOSHI_GLASS_PANEL} p-5 space-y-4 ${
          isPrimary || isSecondary ? 'border-[rgba(var(--moshi-accent-rgb),0.45)]' : ''
        }`}
      >
        <div className="flex items-start justify-between gap-3 border-b border-[var(--moshi-divider)] pb-3">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className="w-10 h-10 rounded-xl flex items-center justify-center text-xs font-bold font-mono text-white shrink-0"
              style={{ backgroundColor: `${def.accent}33`, border: `1px solid ${def.accent}88` }}
            >
              {def.short}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-xs font-mono tracking-[0.18em] uppercase text-[var(--moshi-accent)]">
                  {def.sectionNum} · {def.name}
                </h2>
                {isPrimary && (
                  <span className="text-[9px] font-mono uppercase px-1.5 py-0.5 rounded bg-[rgba(var(--moshi-accent-rgb),0.18)] text-[var(--moshi-accent)]">
                    PRIMARY
                  </span>
                )}
                {isSecondary && (
                  <span className="text-[9px] font-mono uppercase px-1.5 py-0.5 rounded bg-indigo-500/20 text-indigo-300">
                    SECONDARY
                  </span>
                )}
              </div>
              <p className="text-[11px] text-[var(--moshi-muted)] mt-0.5 leading-snug">{def.tagline}</p>
            </div>
          </div>
          <span className={`text-[9px] font-mono uppercase px-2 py-1 rounded border shrink-0 ${statusPillClass(credState)}`}>
            {credState}
          </span>
        </div>

        {/* Secure API key input */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-[10px] font-mono text-[var(--moshi-muted)]">
            <span>
              {meta.configured
                ? `Saved credential: ${meta.maskedKey || 'Encrypted'} (${meta.source})`
                : 'No credential saved'}
            </span>
            <span>
              {meta.lastLatencyMs !== null ? `${meta.lastLatencyMs}ms` : '—'}
              {meta.lastVerifiedAt ? ` · Verified ${new Date(meta.lastVerifiedAt).toLocaleString()}` : ''}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <input
              ref={inputRef}
              type={visible ? 'text' : 'password'}
              autoComplete="off"
              value={keyDrafts[def.id]}
              onChange={(e) => setKeyDrafts((p) => ({ ...p, [def.id]: e.target.value }))}
              placeholder={meta.maskedKey ? `Saved ${meta.maskedKey} — enter new key to replace` : def.placeholder}
              aria-label={`${def.name} API key`}
              className="moshi-glass-input flex-1 min-w-0 min-h-[40px] px-3 rounded-xl text-xs font-mono text-[var(--moshi-text)]"
            />
            <button
              type="button"
              onClick={() => setShowKey((p) => ({ ...p, [def.id]: !p[def.id] }))}
              aria-label={visible ? `Hide ${def.name} key` : `Show ${def.name} key`}
              className={`${MOSHI_GLASS_SUBTLE} w-10 h-10 rounded-xl flex items-center justify-center text-[var(--moshi-muted)] hover:text-[var(--moshi-text)] cursor-pointer shrink-0`}
            >
              {visible ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            </button>
            <button
              type="button"
              onClick={() => void handlePaste(def.id)}
              aria-label={`Paste ${def.name} key`}
              className={`${MOSHI_GLASS_SUBTLE} w-10 h-10 rounded-xl flex items-center justify-center text-[var(--moshi-muted)] hover:text-[var(--moshi-text)] cursor-pointer shrink-0`}
            >
              <ClipboardPaste className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Model selections */}
        <div className={`grid grid-cols-1 ${def.supportsLiveVoice ? 'sm:grid-cols-2' : ''} gap-2.5`}>
          <label className="space-y-1">
            <span className="flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-[0.12em] text-[var(--moshi-muted)]">
              <KeyRound className="w-3 h-3" />
              <span>Reasoning Model</span>
            </span>
            <select
              value={selectedModels[def.id]}
              onChange={(e) => handleModelChange(def.id, e.target.value)}
              aria-label={`${def.name} reasoning model`}
              className="moshi-glass-input w-full min-h-[38px] px-2.5 rounded-lg text-[11px] font-mono text-[var(--moshi-text)]"
            >
              {def.models.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </label>

          {def.supportsLiveVoice && (
            <label className="space-y-1">
              <span className="flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-[0.12em] text-[var(--moshi-muted)]">
                <Volume2 className="w-3 h-3" />
                <span>Live Voice Model</span>
              </span>
              <select
                value={roles.liveVoiceModel}
                onChange={(e) => handleLiveVoiceModelChange(e.target.value)}
                aria-label="Gemini Live voice model"
                className="moshi-glass-input w-full min-h-[38px] px-2.5 rounded-lg text-[11px] font-mono text-[var(--moshi-text)]"
              >
                {LIVE_VOICE_MODELS.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>

        {meta.lastError && (
          <p className="text-[11px] font-mono text-red-400 bg-red-500/10 border border-red-500/25 rounded-lg px-3 py-2 leading-snug">
            {meta.lastError}
          </p>
        )}

        {/* Controls: Save, Test, Replace, Delete, Set Primary, Set Secondary */}
        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[var(--moshi-divider)]">
          <button
            type="button"
            disabled={busyId === `save-${def.id}`}
            onClick={() => void handleSaveKey(def.id)}
            className="moshi-primary-cta min-h-[36px] px-3.5 rounded-lg text-[10px] font-mono font-bold uppercase cursor-pointer"
          >
            {busyId === `save-${def.id}` ? 'Saving…' : 'Save'}
          </button>
          <button
            type="button"
            disabled={busyId === `test-${def.id}` || !meta.configured}
            onClick={() => void handleTestKey(def.id)}
            className="moshi-glass-accent min-h-[36px] px-3.5 rounded-lg text-[10px] font-mono uppercase disabled:opacity-40 cursor-pointer"
          >
            {busyId === `test-${def.id}` ? 'Verifying…' : 'Test'}
          </button>
          <button
            type="button"
            disabled={!meta.configured}
            onClick={() => inputRef.current?.focus()}
            className={`${MOSHI_GLASS_SUBTLE} min-h-[36px] px-3 rounded-lg text-[10px] font-mono uppercase text-[var(--moshi-text-soft)] disabled:opacity-40 cursor-pointer`}
          >
            Replace
          </button>
          <button
            type="button"
            disabled={busyId === `rm-${def.id}` || !meta.configured}
            onClick={() => void handleRemoveKey(def.id)}
            className={`${MOSHI_GLASS_SUBTLE} min-h-[36px] px-2.5 rounded-lg text-[#DC2626] disabled:opacity-40 cursor-pointer inline-flex items-center gap-1 text-[10px] font-mono uppercase`}
            aria-label={`Delete ${def.name} key`}
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Delete</span>
          </button>

          <div className="flex-1" />

          <button
            type="button"
            onClick={() => void handleSetPrimary(def.id)}
            className={`min-h-[32px] px-2.5 rounded-lg text-[9px] font-mono uppercase cursor-pointer ${
              isPrimary
                ? 'bg-[rgba(var(--moshi-accent-rgb),0.22)] text-[var(--moshi-accent)] border border-[rgba(var(--moshi-accent-rgb),0.5)]'
                : `${MOSHI_GLASS_SUBTLE} text-[var(--moshi-muted)] hover:text-[var(--moshi-text)]`
            }`}
          >
            Set Primary
          </button>
          <button
            type="button"
            disabled={isPrimary}
            onClick={() => void handleSetSecondary(isSecondary ? 'none' : def.id)}
            className={`min-h-[32px] px-2.5 rounded-lg text-[9px] font-mono uppercase cursor-pointer disabled:opacity-35 ${
              isSecondary
                ? 'bg-indigo-500/20 text-indigo-300 border border-indigo-400/50'
                : `${MOSHI_GLASS_SUBTLE} text-[var(--moshi-muted)] hover:text-[var(--moshi-text)]`
            }`}
          >
            {isSecondary ? 'Secondary On' : 'Set Secondary'}
          </button>
        </div>
      </section>
    );
  };

  return (
    <div className="space-y-5 pb-24">
      {/* Header */}
      <div className="moshi-glass-chrome rounded-2xl p-5 flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1.5 text-[11px] uppercase tracking-[0.14em] text-[var(--moshi-accent)] hover:underline cursor-pointer mb-1"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back to Config</span>
            </button>
          )}
          <h1
            className="text-lg tracking-[0.06em] text-[var(--moshi-text)]"
            style={{ fontFamily: 'var(--font-brand)' }}
          >
            AI Engine &amp; Routing
          </h1>
          <p className="text-xs text-[var(--moshi-muted)]">
            Two active providers only: Google Gemini &amp; OpenAI. Gemini Live powers voice exclusively using the single Gemini credential.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void refreshAll()}
          className={`${MOSHI_GLASS_SUBTLE} min-h-[38px] px-3.5 rounded-xl inline-flex items-center gap-1.5 text-[11px] uppercase text-[var(--moshi-text-soft)] cursor-pointer`}
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Refresh</span>
        </button>
      </div>

      {notice && (
        <div
          className={`px-4 py-3 rounded-xl text-xs border flex items-center gap-2 ${
            notice.kind === 'ok' ? 'aveylo-notice-ok' : 'aveylo-notice-err'
          }`}
        >
          {notice.kind === 'ok' && <Check className="w-4 h-4 shrink-0" />}
          <span>{notice.text}</span>
        </div>
      )}

      {/* Sections 01 & 02 */}
      {PROVIDER_DEFS.map(renderProviderSection)}

      {/* Section 03 — AI Routing */}
      <section className={`${MOSHI_GLASS_PANEL} p-5 space-y-4`}>
        <div className="flex items-center gap-2 border-b border-[var(--moshi-divider)] pb-2.5">
          <Zap className="w-4 h-4 text-[var(--moshi-accent)]" />
          <h2 className="text-xs font-mono tracking-[0.18em] uppercase text-[var(--moshi-accent)]">
            03 · AI Routing &amp; Diagnostics
          </h2>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="space-y-1.5">
            <span className="text-[10px] font-mono uppercase tracking-[0.14em] text-[var(--moshi-muted)]">
              Primary Brain
            </span>
            <select
              value={roles.primary}
              onChange={(e) => void handleSetPrimary(e.target.value as ProviderId)}
              aria-label="Primary Brain"
              className="moshi-glass-input w-full min-h-[40px] px-3 rounded-xl text-xs font-mono text-[var(--moshi-text)]"
            >
              <option value="gemini">Google Gemini</option>
              <option value="openai">OpenAI</option>
            </select>
          </label>

          <label className="space-y-1.5">
            <span className="text-[10px] font-mono uppercase tracking-[0.14em] text-[var(--moshi-muted)]">
              Secondary Brain (Failover Backup)
            </span>
            <select
              value={roles.secondary}
              onChange={(e) => void handleSetSecondary(e.target.value as ProviderId | 'none')}
              aria-label="Secondary Brain"
              className="moshi-glass-input w-full min-h-[40px] px-3 rounded-xl text-xs font-mono text-[var(--moshi-text)]"
            >
              <option value="none">Disabled (No Backup)</option>
              <option value="gemini" disabled={roles.primary === 'gemini'}>
                Google Gemini {roles.primary === 'gemini' ? '(Primary)' : ''}
              </option>
              <option value="openai" disabled={roles.primary === 'openai'}>
                OpenAI {roles.primary === 'openai' ? '(Primary)' : ''}
              </option>
            </select>
          </label>
        </div>

        {/* Auto Failover Toggle */}
        <button
          type="button"
          onClick={() => void handleToggleAutoFailover()}
          className={`${MOSHI_GLASS_SUBTLE} w-full min-h-[44px] px-3.5 rounded-xl flex items-center justify-between text-xs cursor-pointer`}
        >
          <span className="text-[var(--moshi-text-soft)]">Automatic Failover (Primary → Secondary on outages/429)</span>
          <span className={`font-mono text-[10px] uppercase px-2 py-0.5 rounded border ${roles.autoFailover ? statusPillClass('VERIFIED') : statusPillClass('NOT CONFIGURED')}`}>
            {roles.autoFailover ? 'ON' : 'OFF'}
          </span>
        </button>

        {/* Live Status Strip */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
          <div className={`${MOSHI_GLASS_SUBTLE} rounded-xl p-3.5 space-y-1`}>
            <div className="flex items-center gap-1.5 text-[10px] font-mono uppercase text-[var(--moshi-muted)]">
              <Sparkles className="w-3 h-3 text-[var(--moshi-accent)]" />
              <span>Current Active Provider</span>
            </div>
            <p className="text-sm font-bold text-[var(--moshi-text)]">{activeProviderLabel}</p>
            <p className="text-[10px] font-mono text-[var(--moshi-muted)]">
              Storage: {vaultPersistence === 'android_keystore' ? 'Android Keystore AES-GCM' : vaultPersistence === 'encrypted_file' ? 'Encrypted Vault' : 'Session Vault'}
            </p>
          </div>

          <div className={`${MOSHI_GLASS_SUBTLE} rounded-xl p-3.5 space-y-1`}>
            <div className="flex items-center gap-1.5 text-[10px] font-mono uppercase text-[var(--moshi-muted)]">
              <Volume2 className="w-3 h-3 text-[var(--moshi-accent)]" />
              <span>Voice Engine Status</span>
            </div>
            <span className={`inline-block text-[10px] font-mono uppercase px-2 py-0.5 rounded border ${statusPillClass(voiceSessionStatus)}`}>
              {voiceSessionStatus}
            </span>
            <p className="text-[10px] text-[var(--moshi-muted)] leading-snug">
              {!providerMeta.gemini.configured && providerMeta.openai.configured
                ? 'OpenAI text works, but Gemini key is required for Live voice.'
                : 'Gemini Live credential verification is tracked separately from active sessions.'}
            </p>
          </div>

          <div className={`${MOSHI_GLASS_SUBTLE} rounded-xl p-3.5 space-y-1.5`}>
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 text-[10px] font-mono uppercase text-[var(--moshi-muted)]">
                <Mic className="w-3 h-3 text-[var(--moshi-accent)]" />
                <span>Mic Level Meter</span>
              </span>
              <button
                type="button"
                onClick={() => void toggleMicDiagnostic()}
                className="text-[9px] font-mono uppercase text-[var(--moshi-accent)] hover:underline cursor-pointer"
              >
                {micTesting ? 'Stop' : 'Test Mic'}
              </button>
            </div>
            <div className="h-2.5 w-full rounded-full bg-black/35 overflow-hidden">
              <div
                className="h-full bg-[var(--moshi-accent)] transition-[width] duration-75"
                style={{ width: `${Math.round(micLevel * 100)}%` }}
              />
            </div>
            <p className="text-[10px] font-mono text-[var(--moshi-muted)] tabular-nums">
              {micTesting ? `Input level: ${Math.round(micLevel * 100)}%` : 'Tap Test Mic to inspect input gain'}
            </p>
          </div>
        </div>

        {/* Connection Diagnostics Grid */}
        <div className="space-y-2 pt-2 border-t border-[var(--moshi-divider)]">
          <div className="flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-[0.14em] text-[var(--moshi-muted)]">
            <Wifi className="w-3.5 h-3.5 text-[var(--moshi-accent)]" />
            <span>Connection Diagnostics</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
            {subsystemList.map((s) => (
              <div key={s.key} className={`${MOSHI_GLASS_SUBTLE} rounded-xl p-2.5 space-y-1`}>
                <p className="text-[9px] font-mono uppercase tracking-[0.1em] text-[var(--moshi-muted)] truncate">
                  {s.label}
                </p>
                <span className={`inline-block text-[9px] font-mono uppercase px-1.5 py-0.5 rounded border ${statusPillClass(s.status)}`}>
                  {s.status}
                </span>
                <p className="text-[10px] text-[var(--moshi-text-soft)] line-clamp-2 leading-snug">{s.detail}</p>
              </div>
            ))}
          </div>
        </div>

        {/* Mode A vs Mode B — Optional Remote Backend */}
        <div className="space-y-2 pt-2 border-t border-[var(--moshi-divider)]">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-[0.14em] text-[var(--moshi-muted)]">
              <Globe className="w-3.5 h-3.5 text-[var(--moshi-accent)]" />
              <span>Optional Remote Backend (Mode B)</span>
            </span>
            <span className={`text-[9px] font-mono uppercase px-1.5 py-0.5 rounded border ${statusPillClass(isAndroid && !connectionManager.getRemoteBackendUrl() ? 'STANDALONE MODE' : serverReachable ? 'CONNECTED' : 'SERVER UNAVAILABLE')}`}>
              {isAndroid && !connectionManager.getRemoteBackendUrl()
                ? 'STANDALONE MODE'
                : serverReachable
                  ? 'REMOTE CONNECTED'
                  : 'BACKEND UNREACHABLE'}
            </span>
          </div>
          <p className="text-[11px] text-[var(--moshi-muted)] leading-relaxed">
            Leave empty for standalone Android execution (direct HTTPS from Android Keystore). Only enter an HTTPS backend URL if you host your own Aveylo server.
          </p>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="url"
              value={backendDraft}
              onChange={(e) => setBackendDraft(e.target.value)}
              placeholder="https://your-aveylo-server.example.com"
              className="moshi-glass-input flex-1 min-h-[40px] px-3 rounded-xl text-xs font-mono text-[var(--moshi-text)]"
            />
            <button
              type="button"
              onClick={handleSaveBackendUrl}
              className="moshi-glass-accent min-h-[40px] px-4 rounded-xl text-[11px] font-mono uppercase cursor-pointer whitespace-nowrap"
            >
              Save URL
            </button>
          </div>
        </div>
      </section>

      {/* Security Notice */}
      <div className={`${MOSHI_GLASS_SUBTLE} p-4 rounded-xl flex items-start gap-2.5 text-[11px] text-[var(--moshi-muted)] leading-relaxed`}>
        <ShieldCheck className="w-4 h-4 text-[var(--moshi-accent)] shrink-0 mt-0.5" />
        <p>
          API keys are encrypted in Android Keystore (APK) or the server AES-256-GCM vault (Web). Keys are never hardcoded, never logged, and never exposed in plaintext to JavaScript. Legacy credentials from earlier versions are preserved on disk and never automatically deleted.
        </p>
      </div>
    </div>
  );
};
