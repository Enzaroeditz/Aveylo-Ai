import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  Check,
  ClipboardPaste,
  Eye,
  EyeOff,
  Globe,
  KeyRound,
  RefreshCw,
  ServerOff,
  ShieldCheck,
  Sparkles,
  Trash2,
  Volume2,
  Wifi,
  Zap,
} from 'lucide-react';
import {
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

export type ProviderId =
  | 'groq'
  | 'openrouter'
  | 'gemini'
  | 'openai'
  | 'anthropic'
  | 'xai_grok'
  | 'deepseek'
  | 'mistral';

interface ProviderCardDef {
  id: ProviderId;
  name: string;
  short: string;
  tagline: string;
  defaultModel: string;
  models: string[];
  accent: string;
  placeholder: string;
  recommendedRole?: 'PRIMARY BRAIN' | 'SECONDARY BRAIN' | 'PRIMARY VOICE';
}

const PROVIDER_DEFS: ProviderCardDef[] = [
  {
    id: 'groq',
    name: 'Groq',
    short: 'GQ',
    tagline: 'Ultra-fast default primary reasoning brain (separate from xAI Grok).',
    defaultModel: 'llama-3.3-70b-versatile',
    models: ['llama-3.3-70b-versatile', 'llama-3.1-8b-instant', 'qwen-qwq-32b'],
    accent: '#F97316',
    placeholder: 'gsk_...',
    recommendedRole: 'PRIMARY BRAIN',
  },
  {
    id: 'openrouter',
    name: 'OpenRouter',
    short: 'OR',
    tagline: 'Default secondary failover brain with multi-model routing.',
    defaultModel: 'openai/gpt-4o-mini',
    models: ['openai/gpt-4o-mini', 'anthropic/claude-3.5-haiku', 'meta-llama/llama-3.3-70b-instruct'],
    accent: '#6366F1',
    placeholder: 'sk-or-...',
    recommendedRole: 'SECONDARY BRAIN',
  },
  {
    id: 'gemini',
    name: 'Google Gemini',
    short: 'GM',
    tagline: 'Primary Live audio voice engine & optional reasoning provider.',
    defaultModel: 'gemini-2.5-flash',
    models: ['gemini-2.5-flash', 'gemini-helium', 'gemini-4-hydrogen'],
    accent: '#3B82F6',
    placeholder: 'AIza...',
    recommendedRole: 'PRIMARY VOICE',
  },
  {
    id: 'openai',
    name: 'OpenAI',
    short: 'OA',
    tagline: 'GPT models via OpenAI Chat Completions API.',
    defaultModel: 'gpt-4o-mini',
    models: ['gpt-4o-mini', 'gpt-4o', 'gpt-4.1-mini', 'gpt-4.1'],
    accent: '#10B981',
    placeholder: 'sk-...',
  },
  {
    id: 'anthropic',
    name: 'Anthropic Claude',
    short: 'CL',
    tagline: 'Claude models via Anthropic Messages API.',
    defaultModel: 'claude-3-5-haiku-latest',
    models: ['claude-3-5-haiku-latest', 'claude-3-7-sonnet-latest', 'claude-sonnet-4-20250514'],
    accent: '#D97706',
    placeholder: 'sk-ant-...',
  },
  {
    id: 'xai_grok',
    name: 'xAI Grok',
    short: 'XK',
    tagline: 'xAI reasoning models (distinct from Groq Cloud).',
    defaultModel: 'grok-3-mini',
    models: ['grok-3-mini', 'grok-3', 'grok-2-latest'],
    accent: '#A1A1AA',
    placeholder: 'xai-...',
  },
  {
    id: 'deepseek',
    name: 'DeepSeek',
    short: 'DS',
    tagline: 'DeepSeek Chat & Reasoner OpenAI-compatible API.',
    defaultModel: 'deepseek-chat',
    models: ['deepseek-chat', 'deepseek-reasoner'],
    accent: '#0EA5E9',
    placeholder: 'sk-...',
  },
  {
    id: 'mistral',
    name: 'Mistral AI',
    short: 'MS',
    tagline: 'Mistral models via La Plateforme API.',
    defaultModel: 'mistral-small-latest',
    models: ['mistral-small-latest', 'mistral-medium-latest', 'mistral-large-latest'],
    accent: '#EC4899',
    placeholder: 'mistral key...',
  },
];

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
      secondary_brain?: { providerId: string; model: string };
    };
  };
  providers?: Record<string, ProviderRuntimeMeta>;
  vaultPersistence?: 'encrypted_file' | 'memory_ephemeral';
  activeProviderId?: string | null;
  failoverCount?: number;
}

export interface AiEngineManagementPageProps {
  onBack?: () => void;
  defaultVoice?: string;
  defaultLanguage?: 'hinglish' | 'hi' | 'en' | 'bn';
  onStatusUpdated?: (snap: ServerProvidersSnapshot) => void;
}

const PREFS_MODELS_KEY = 'aveylo_provider_models_v1';
const PREFS_ROLES_KEY = 'aveylo_provider_roles_v1';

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

function statusPillClass(status: SubsystemStatus | string): string {
  switch (status) {
    case 'READY':
    case 'CONNECTED':
    case 'ACTIVE':
      return 'text-emerald-400 border-emerald-500/40 bg-emerald-500/10';
    case 'CONNECTING':
    case 'RATE LIMITED':
    case 'DEGRADED':
      return 'text-amber-300 border-amber-500/40 bg-amber-500/10';
    case 'INVALID KEY':
    case 'AUTHENTICATION FAILED':
    case 'QUOTA EXCEEDED':
    case 'OFFLINE':
      return 'text-red-400 border-red-500/40 bg-red-500/10';
    case 'SERVER UNAVAILABLE':
      return 'text-orange-300 border-orange-500/40 bg-orange-500/10';
    default:
      return 'text-[var(--moshi-muted)] border-[var(--moshi-divider)] bg-transparent';
  }
}

export const AiEngineManagementPage: React.FC<AiEngineManagementPageProps> = ({
  onBack,
  onStatusUpdated,
}) => {
  const isAndroid = isAndroidNativeHost();
  const [connSnap, setConnSnap] = useState<ConnectionSnapshot>(() => connectionManager.getSnapshot());
  const [serverReachable, setServerReachable] = useState<boolean | null>(null);
  const [vaultPersistence, setVaultPersistence] = useState<string>(isAndroid ? 'android_keystore' : 'server_vault');
  const [providerMeta, setProviderMeta] = useState<Record<ProviderId, ProviderRuntimeMeta>>(() => {
    const out = {} as Record<ProviderId, ProviderRuntimeMeta>;
    for (const p of PROVIDER_DEFS) out[p.id] = emptyMeta();
    return out;
  });

  // UI state (keys are write-only and cleared immediately after save)
  const [keyDrafts, setKeyDrafts] = useState<Record<ProviderId, string>>(() => {
    const out = {} as Record<ProviderId, string>;
    for (const p of PROVIDER_DEFS) out[p.id] = '';
    return out;
  });
  const [showKey, setShowKey] = useState<Record<string, boolean>>({});
  const [selectedModels, setSelectedModels] = useState<Record<ProviderId, string>>(() => {
    const defaults = {} as Record<ProviderId, string>;
    for (const p of PROVIDER_DEFS) defaults[p.id] = p.defaultModel;
    try {
      const saved = JSON.parse(localStorage.getItem(PREFS_MODELS_KEY) || '{}') as Record<string, string>;
      for (const p of PROVIDER_DEFS) {
        if (saved[p.id]) defaults[p.id] = saved[p.id];
      }
    } catch {
      // ignore
    }
    return defaults;
  });
  const [roles, setRoles] = useState<{ primary: ProviderId; secondary: ProviderId; backupVoice: boolean }>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(PREFS_ROLES_KEY) || '{}') as {
        primary?: ProviderId;
        secondary?: ProviderId;
        backupVoice?: boolean;
      };
      return {
        primary: saved.primary || 'groq',
        secondary: saved.secondary || 'openrouter',
        backupVoice: saved.backupVoice !== false,
      };
    } catch {
      return { primary: 'groq', secondary: 'openrouter', backupVoice: true };
    }
  });

  const [backendDraft, setBackendDraft] = useState(connectionManager.getRemoteBackendUrl() || '');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const showNotice = useCallback((kind: 'ok' | 'err', text: string) => {
    setNotice({ kind, text });
    window.setTimeout(() => {
      setNotice((prev) => (prev?.text === text ? null : prev));
    }, 5500);
  }, []);

  useEffect(() => connectionManager.subscribe(setConnSnap), []);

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
      if (snap.config?.slots?.primary_brain?.providerId || snap.config?.slots?.secondary_brain?.providerId) {
        const pId = snap.config?.slots?.primary_brain?.providerId as ProviderId | undefined;
        const sId = snap.config?.slots?.secondary_brain?.providerId as ProviderId | undefined;
        setRoles((prev) => {
          const next = {
            ...prev,
            ...(pId && PROVIDER_DEFS.some((d) => d.id === pId) ? { primary: pId } : {}),
            ...(sId && PROVIDER_DEFS.some((d) => d.id === sId) ? { secondary: sId } : {}),
          };
          return next;
        });
      }
      onStatusUpdated?.(snap);
    },
    [onStatusUpdated]
  );

  const refreshAll = useCallback(async () => {
    // 1. Always load Android Keystore metadata immediately if on APK
    if (isAndroid) {
      const nativeRes = getNativeProviderStatuses();
      if (nativeRes?.ok && nativeRes.providers) {
        mergeNativeStatuses(nativeRes.providers);
        setVaultPersistence('android_keystore');
      }
    }

    // 2. Probe Express/remote backend if URL is available — never lock UI if unreachable
    const url = connectionManager.resolveApiUrl('/api/providers/status');
    if (!url) {
      setServerReachable(false);
      connectionManager.updateSubsystem(
        'remoteBackend',
        'NOT CONFIGURED',
        'Standalone Android mode — keys saved directly in Android Keystore'
      );
      return;
    }

    try {
      const started = performance.now();
      const res = await fetch(url);
      const latency = Math.round(performance.now() - started);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as ServerProvidersSnapshot;
      setServerReachable(true);
      connectionManager.updateSubsystem('remoteBackend', 'CONNECTED', `Backend reachable (${latency}ms)`, latency);
      mergeServerSnapshot(data);
    } catch {
      setServerReachable(false);
      connectionManager.updateSubsystem(
        'remoteBackend',
        'SERVER UNAVAILABLE',
        'Backend unreachable — local provider management remains available'
      );
    }
  }, [isAndroid, mergeNativeStatuses, mergeServerSnapshot]);

  useEffect(() => {
    void refreshAll();
  }, [refreshAll]);

  useEffect(() => {
    if (!isAndroid) return;
    return subscribeNativeEvent<{
      ok: boolean;
      providerId: string;
      latencyMs?: number;
      message?: string;
      providers?: Record<string, NativeProviderKeyStatus>;
    }>('onProviderTestResult', (ev) => {
      setBusyId(null);
      if (ev.providers) mergeNativeStatuses(ev.providers);
      if (ev.ok) {
        showNotice('ok', `${ev.providerId} verified (${ev.latencyMs ?? 0}ms).`);
      } else {
        showNotice('err', `${ev.providerId} test failed: ${ev.message || 'Check key or network.'}`);
      }
    });
  }, [isAndroid, mergeNativeStatuses, showNotice]);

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
        if (!ack.ok) {
          throw new Error(ack.message || 'Failed to save key in Android Keystore.');
        }
        if (ack.providers) mergeNativeStatuses(ack.providers);
        setKeyDrafts((p) => ({ ...p, [providerId]: '' }));
        showNotice('ok', `${providerId} key encrypted in Android Keystore.`);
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
      showNotice('ok', `${providerId} key saved securely in server vault.`);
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
        showNotice('ok', `${providerId} key removed from Android Keystore.`);
        return;
      }
      const url = connectionManager.resolveApiUrl(`/api/providers/by-provider/${providerId}`);
      if (!url) throw new Error('No backend server configured.');
      const res = await fetch(url, { method: 'DELETE' });
      const json = (await res.json()) as { ok?: boolean; status?: ServerProvidersSnapshot };
      if (json.status) mergeServerSnapshot(json.status);
      showNotice('ok', `${providerId} key removed.`);
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Failed to remove key.');
    } finally {
      setBusyId(null);
    }
  };

  const handleTestKey = async (providerId: ProviderId) => {
    setBusyId(`test-${providerId}`);
    const model = selectedModels[providerId];
    try {
      if (isAndroid) {
        const ack = testNativeProviderConnection(providerId, model);
        if (!ack.ok) {
          setBusyId(null);
          throw new Error(ack.message || 'Could not test provider.');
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
        throw new Error(json.error || 'Connection test failed.');
      }
      showNotice('ok', json.message || `${providerId} connected successfully.`);
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Connection test failed.');
    } finally {
      if (!isAndroid) setBusyId(null);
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
      showNotice('err', 'Clipboard access denied. Paste manually in the field.');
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

  const handleAssignRole = async (slot: 'primary' | 'secondary', providerId: ProviderId) => {
    setRoles((prev) => {
      const next = { ...prev, [slot]: providerId };
      try {
        localStorage.setItem(PREFS_ROLES_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });

    const url = connectionManager.resolveApiUrl('/api/providers/config');
    if (url && serverReachable) {
      try {
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            slot: slot === 'primary' ? 'primary_brain' : 'secondary_brain',
            providerId,
            model: selectedModels[providerId],
          }),
        });
        const json = (await res.json()) as { ok?: boolean; status?: ServerProvidersSnapshot };
        if (json.status) mergeServerSnapshot(json.status);
      } catch {
        // Local role saved even if server offline
      }
    }
    showNotice('ok', `${providerId} assigned as ${slot === 'primary' ? 'Primary' : 'Secondary'} Brain.`);
  };

  const handleSaveBackendUrl = () => {
    const res = connectionManager.setRemoteBackendUrl(backendDraft);
    if (!res.ok) {
      showNotice('err', res.error || 'Invalid URL.');
      return;
    }
    showNotice('ok', res.url ? `Remote backend set to ${res.url}.` : 'Switched to standalone Android mode.');
    void refreshAll();
  };

  const subsystemList = Object.values(connSnap.subsystems);

  return (
    <div className="space-y-5">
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
            AI Engine &amp; API Key Management
          </h1>
          <p className="text-xs text-[var(--moshi-muted)]">
            Default routing: Groq (Primary Brain) → OpenRouter (Backup Brain) · Gemini Live (Primary Voice) → {isAndroid ? 'Android TTS' : 'Browser Speech'} (Backup Voice)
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

      {/* Offline / Standalone Banner — never hides key management */}
      {serverReachable === false && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 flex items-start gap-3 text-xs text-amber-100">
          <ServerOff className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-semibold">
              {isAndroid ? 'Standalone Android Mode Active' : 'Remote Backend Unavailable'}
            </p>
            <p className="text-[11px] text-amber-200/90 leading-relaxed">
              {isAndroid
                ? 'Keys below are encrypted locally inside Android Keystore and sent directly over HTTPS. A separate server is optional.'
                : 'Could not reach the backend API right now. All provider cards remain accessible below.'}
            </p>
          </div>
        </div>
      )}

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

      {/* Active Failover Priority Strip */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <div className={`${MOSHI_GLASS_PANEL} p-4 space-y-1`}>
          <div className="flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-[0.14em] text-[var(--moshi-muted)]">
            <Zap className="w-3.5 h-3.5 text-[var(--moshi-accent)]" />
            <span>Primary Brain (Priority #1)</span>
          </div>
          <p className="text-sm font-bold text-[var(--moshi-text)]">
            {PROVIDER_DEFS.find((d) => d.id === roles.primary)?.name}
          </p>
          <p className="text-[11px] font-mono text-[var(--moshi-muted)] truncate">{selectedModels[roles.primary]}</p>
        </div>

        <div className={`${MOSHI_GLASS_PANEL} p-4 space-y-1`}>
          <div className="flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-[0.14em] text-[var(--moshi-muted)]">
            <Sparkles className="w-3.5 h-3.5 text-[var(--moshi-accent)]" />
            <span>Secondary Brain (Priority #2)</span>
          </div>
          <p className="text-sm font-bold text-[var(--moshi-text)]">
            {PROVIDER_DEFS.find((d) => d.id === roles.secondary)?.name}
          </p>
          <p className="text-[11px] font-mono text-[var(--moshi-muted)] truncate">{selectedModels[roles.secondary]}</p>
        </div>

        <div className={`${MOSHI_GLASS_PANEL} p-4 space-y-1`}>
          <div className="flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-[0.14em] text-[var(--moshi-muted)]">
            <Volume2 className="w-3.5 h-3.5 text-[var(--moshi-accent)]" />
            <span>Voice Pipeline</span>
          </div>
          <p className="text-sm font-bold text-[var(--moshi-text)]">Google Gemini Live</p>
          <p className="text-[11px] font-mono text-[var(--moshi-muted)]">
            Backup: {isAndroid ? 'Android TTS' : 'Browser Speech'} ({roles.backupVoice ? 'ON' : 'OFF'})
          </p>
        </div>
      </div>

      {/* 10 Separate Subsystem Status Indicators */}
      <section className={`${MOSHI_GLASS_PANEL} p-5 space-y-3`}>
        <div className="flex items-center gap-2 border-b border-[var(--moshi-divider)] pb-2.5">
          <Wifi className="w-4 h-4 text-[var(--moshi-accent)]" />
          <h2 className="text-xs font-mono uppercase tracking-[0.18em] text-[var(--moshi-accent)]">
            System &amp; Connection Diagnostics (10 Independent Subsystems)
          </h2>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
          {subsystemList.map((s) => (
            <div key={s.key} className={`${MOSHI_GLASS_SUBTLE} rounded-xl p-3 space-y-1`}>
              <p className="text-[10px] font-mono uppercase tracking-[0.12em] text-[var(--moshi-muted)] truncate">
                {s.label}
              </p>
              <span className={`inline-block text-[9px] font-mono uppercase px-1.5 py-0.5 rounded border ${statusPillClass(s.status)}`}>
                {s.status}
              </span>
              <p className="text-[10px] text-[var(--moshi-text-soft)] line-clamp-2 leading-snug">{s.detail}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Independent Provider Cards (All 8 Providers Always Accessible) */}
      <section className="space-y-3">
        <div className="flex items-center justify-between px-1">
          <h2 className="text-xs font-mono uppercase tracking-[0.18em] text-[var(--moshi-accent)]">
            Provider API Keys (Independent · Unused Keys Not Required)
          </h2>
          <span className="text-[10px] font-mono uppercase text-[var(--moshi-muted)]">
            Storage: {vaultPersistence === 'android_keystore' ? 'Android Keystore AES-GCM' : vaultPersistence === 'encrypted_file' ? 'Encrypted Vault' : 'Session Vault'}
          </span>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          {PROVIDER_DEFS.map((def) => {
            const meta = providerMeta[def.id] || emptyMeta();
            const isPrimary = roles.primary === def.id;
            const isSecondary = roles.secondary === def.id;
            const visible = Boolean(showKey[def.id]);
            const statusText = meta.lastError
              ? 'INVALID KEY'
              : meta.lastVerifiedAt
                ? 'CONNECTED'
                : meta.configured
                  ? 'READY'
                  : 'NOT CONFIGURED';

            return (
              <div
                key={def.id}
                className={`${MOSHI_GLASS_PANEL} p-4 space-y-3 ${
                  isPrimary || isSecondary ? 'border-[rgba(var(--moshi-accent-rgb),0.5)]' : ''
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div
                      className="w-9 h-9 rounded-xl flex items-center justify-center text-xs font-bold font-mono text-white shrink-0"
                      style={{ backgroundColor: `${def.accent}33`, border: `1px solid ${def.accent}88` }}
                    >
                      {def.short}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="text-sm font-bold text-[var(--moshi-text)]">{def.name}</h3>
                        {isPrimary && (
                          <span className="text-[9px] font-mono uppercase px-1.5 py-0.5 rounded bg-[rgba(var(--moshi-accent-rgb),0.18)] text-[var(--moshi-accent)]">
                            PRIMARY
                          </span>
                        )}
                        {isSecondary && (
                          <span className="text-[9px] font-mono uppercase px-1.5 py-0.5 rounded bg-indigo-500/20 text-indigo-300">
                            BACKUP
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-[var(--moshi-muted)] leading-snug">{def.tagline}</p>
                    </div>
                  </div>
                  <span className={`text-[9px] font-mono uppercase px-1.5 py-0.5 rounded border shrink-0 ${statusPillClass(statusText)}`}>
                    {statusText}
                  </span>
                </div>

                {/* Masked Input + Show/Hide + Paste */}
                <div className="flex items-center gap-1.5">
                  <input
                    type={visible ? 'text' : 'password'}
                    autoComplete="off"
                    value={keyDrafts[def.id] || ''}
                    onChange={(e) => setKeyDrafts((p) => ({ ...p, [def.id]: e.target.value }))}
                    placeholder={meta.maskedKey ? `Saved ${meta.maskedKey} — enter to replace` : def.placeholder}
                    aria-label={`${def.name} API key`}
                    className="moshi-glass-input flex-1 min-w-0 min-h-[38px] px-3 rounded-xl text-xs font-mono text-[var(--moshi-text)]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowKey((p) => ({ ...p, [def.id]: !p[def.id] }))}
                    aria-label={visible ? `Hide ${def.name} key` : `Show ${def.name} key`}
                    className={`${MOSHI_GLASS_SUBTLE} w-9 h-9 rounded-xl flex items-center justify-center text-[var(--moshi-muted)] hover:text-[var(--moshi-text)] cursor-pointer shrink-0`}
                  >
                    {visible ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handlePaste(def.id)}
                    aria-label={`Paste ${def.name} key`}
                    className={`${MOSHI_GLASS_SUBTLE} w-9 h-9 rounded-xl flex items-center justify-center text-[var(--moshi-muted)] hover:text-[var(--moshi-text)] cursor-pointer shrink-0`}
                  >
                    <ClipboardPaste className="w-3.5 h-3.5" />
                  </button>
                </div>

                {/* Model Selector */}
                <div className="flex items-center gap-2">
                  <KeyRound className="w-3.5 h-3.5 text-[var(--moshi-muted)] shrink-0" />
                  <select
                    value={selectedModels[def.id]}
                    onChange={(e) => handleModelChange(def.id, e.target.value)}
                    aria-label={`${def.name} model`}
                    className="moshi-glass-input flex-1 min-h-[34px] px-2.5 rounded-lg text-[11px] font-mono text-[var(--moshi-text)]"
                  >
                    {def.models.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Metadata row */}
                <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono text-[var(--moshi-muted)]">
                  <span>
                    {meta.configured
                      ? `Key: ${meta.maskedKey || 'Stored'} (${meta.source})`
                      : 'Not configured'}
                  </span>
                  <span>
                    {meta.lastLatencyMs !== null ? `${meta.lastLatencyMs}ms` : '—'}
                    {meta.lastVerifiedAt ? ` · Verified ${new Date(meta.lastVerifiedAt).toLocaleTimeString()}` : ''}
                  </span>
                </div>

                {meta.lastError && (
                  <p className="text-[10px] font-mono text-red-400 bg-red-500/10 border border-red-500/25 rounded-lg px-2.5 py-1.5 leading-snug">
                    {meta.lastError}
                  </p>
                )}

                {/* Actions */}
                <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-[var(--moshi-divider)]">
                  <button
                    type="button"
                    disabled={busyId === `save-${def.id}`}
                    onClick={() => void handleSaveKey(def.id)}
                    className="moshi-primary-cta min-h-[34px] px-3 rounded-lg text-[10px] font-mono font-bold uppercase cursor-pointer"
                  >
                    {busyId === `save-${def.id}` ? 'Saving…' : 'Save'}
                  </button>
                  <button
                    type="button"
                    disabled={busyId === `test-${def.id}` || !meta.configured}
                    onClick={() => void handleTestKey(def.id)}
                    className="moshi-glass-accent min-h-[34px] px-3 rounded-lg text-[10px] font-mono uppercase disabled:opacity-40 cursor-pointer"
                  >
                    {busyId === `test-${def.id}` ? 'Testing…' : 'Test'}
                  </button>
                  <button
                    type="button"
                    disabled={busyId === `rm-${def.id}` || !meta.configured}
                    onClick={() => void handleRemoveKey(def.id)}
                    className={`${MOSHI_GLASS_SUBTLE} min-h-[34px] px-2.5 rounded-lg text-[#DC2626] disabled:opacity-40 cursor-pointer`}
                    aria-label={`Remove ${def.name} key`}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                  <div className="flex-1" />
                  {def.id !== 'gemini' || true ? (
                    <>
                      <button
                        type="button"
                        onClick={() => void handleAssignRole('primary', def.id)}
                        className={`min-h-[30px] px-2 rounded-lg text-[9px] font-mono uppercase cursor-pointer ${
                          isPrimary
                            ? 'bg-[rgba(var(--moshi-accent-rgb),0.22)] text-[var(--moshi-accent)] border border-[rgba(var(--moshi-accent-rgb),0.5)]'
                            : `${MOSHI_GLASS_SUBTLE} text-[var(--moshi-muted)] hover:text-[var(--moshi-text)]`
                        }`}
                      >
                        Primary
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleAssignRole('secondary', def.id)}
                        className={`min-h-[30px] px-2 rounded-lg text-[9px] font-mono uppercase cursor-pointer ${
                          isSecondary
                            ? 'bg-indigo-500/20 text-indigo-300 border border-indigo-400/50'
                            : `${MOSHI_GLASS_SUBTLE} text-[var(--moshi-muted)] hover:text-[var(--moshi-text)]`
                        }`}
                      >
                        Backup
                      </button>
                    </>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Optional Remote Backend URL (for Android APK connecting to self-hosted Express server) */}
      <section className={`${MOSHI_GLASS_PANEL} p-5 space-y-3`}>
        <div className="flex items-center gap-2 border-b border-[var(--moshi-divider)] pb-2.5">
          <Globe className="w-4 h-4 text-[var(--moshi-accent)]" />
          <h2 className="text-xs font-mono uppercase tracking-[0.18em] text-[var(--moshi-accent)]">
            Optional Remote Backend Server
          </h2>
        </div>
        <p className="text-[11px] text-[var(--moshi-muted)] leading-relaxed">
          Leave empty for standalone Android execution (keys stored in Android Keystore and called directly over HTTPS). Enter your own HTTPS backend URL if you host Aveylo server remotely.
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
      </section>

      {/* Security Guarantee */}
      <div className={`${MOSHI_GLASS_SUBTLE} p-4 rounded-xl flex items-start gap-2.5 text-[11px] text-[var(--moshi-muted)] leading-relaxed`}>
        <ShieldCheck className="w-4 h-4 text-[var(--moshi-accent)] shrink-0 mt-0.5" />
        <p>
          API keys are encrypted in Android Keystore (APK) or the server AES-256-GCM vault (Web). Keys are never hardcoded, never bundled inside APK assets, never written to logs, and never returned in plaintext to JavaScript.
        </p>
      </div>
    </div>
  );
};
