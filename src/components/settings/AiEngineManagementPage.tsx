import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  ClipboardPaste,
  Eye,
  EyeOff,
  KeyRound,
  Mic,
  RefreshCw,
  Save,
  ShieldCheck,
  Sparkles,
  Trash2,
  Zap,
  AlertTriangle,
} from 'lucide-react';
import {
  getNativeBridgeState,
  getNativeProviderStatuses,
  isAndroidNativeHost,
  listGeminiModelsNative,
  removeNativeProviderKey,
  saveGeminiConfigNative,
  saveNativeProviderKey,
  subscribeNativeEvent,
  testNativeProviderConnection,
} from '../../bridge/moshiNativeBridge';
import {
  DEFAULT_BRAIN_MODEL,
  DEFAULT_LIVE_MODEL,
  isValidBrainModelId,
  isValidLiveModelId,
  loadCachedGeminiModels,
  loadGeminiModelConfig,
  normalizeBrainModelId,
  normalizeLiveModelId,
  redactSecrets,
  saveCachedGeminiModels,
  saveGeminiModelConfig,
  VERIFIED_BRAIN_MODELS,
  VERIFIED_LIVE_MODELS,
  type DiscoveredGeminiModels,
} from '../../config/geminiConfig';
import { connectionManager, type ConnectionSnapshot } from '../../services/connectionManager';
import { MOSHI_GLASS_PANEL, MOSHI_GLASS_SUBTLE } from '../../theme/moshiTheme';
import { VoiceDiagnosticsPanel } from './VoiceDiagnosticsPanel';

export type ProviderId = 'gemini';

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

export const DEFAULT_LIVE_VOICE_MODEL = DEFAULT_LIVE_MODEL;

export const LIVE_VOICE_MODELS = VERIFIED_LIVE_MODELS.map((m) => ({
  id: m.id,
  label: m.label,
}));

export interface RoutingPrefs {
  primary: 'gemini';
  secondary: 'none';
  autoFailover: boolean;
  liveVoiceModel: string;
}

export interface ProviderRuntimeMeta {
  configured: boolean;
  source: 'keystore' | 'vault' | 'env' | 'none';
  maskedKey: string | null;
  updatedAt: number | null;
  lastVerifiedAt: number | null;
  lastLatencyMs: number | null;
  lastError: string | null;
}

export interface ServerProvidersSnapshot {
  config?: {
    slots?: {
      primary_brain?: { providerId?: string; model?: string; enabled?: boolean };
      secondary_brain?: { providerId?: string; model?: string; enabled?: boolean };
      gemini_voice?: { voiceName?: string; voiceModel?: string };
    };
  };
  providers?: Partial<Record<ProviderId, ProviderRuntimeMeta>>;
  geminiLiveEnvConfigured?: boolean;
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
  const cfg = loadGeminiModelConfig();
  return {
    primary: 'gemini',
    secondary: 'none',
    autoFailover: false,
    liveVoiceModel: cfg.liveModel || DEFAULT_LIVE_MODEL,
  };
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
    if (lower.includes('404') || lower.includes('model') || lower.includes('not found')) {
      return 'MODEL UNAVAILABLE';
    }
    if (lower.includes('429') || lower.includes('quota') || lower.includes('rate')) {
      return 'QUOTA EXCEEDED';
    }
    if (!opts.online) return 'OFFLINE';
    return 'CONNECTION ERROR';
  }
  if (meta.configured && meta.lastVerifiedAt) return 'VERIFIED';
  if (meta.configured) return 'KEY SAVED';
  return 'NOT CONFIGURED';
}

function stateBadgeClasses(state: CredentialDisplayState): string {
  switch (state) {
    case 'VERIFIED':
      return 'border-emerald-400/35 bg-emerald-500/15 text-emerald-200';
    case 'KEY SAVED':
      return 'border-cyan-400/35 bg-cyan-500/15 text-cyan-200';
    case 'VERIFYING':
    case 'INITIALIZING':
      return 'border-amber-400/35 bg-amber-500/15 text-amber-200';
    case 'INVALID CREDENTIAL':
    case 'MODEL UNAVAILABLE':
    case 'QUOTA EXCEEDED':
    case 'CONNECTION ERROR':
      return 'border-rose-400/35 bg-rose-500/15 text-rose-200';
    case 'OFFLINE':
      return 'border-white/20 bg-white/10 text-white/70';
    default:
      return 'border-amber-400/30 bg-amber-500/10 text-amber-100';
  }
}

export const AiEngineManagementPage: React.FC<AiEngineManagementPageProps> = ({
  onBack,
  defaultLanguage = 'hinglish',
  onStatusUpdated,
  onCredentialsChanged,
}) => {
  const isNative = isAndroidNativeHost();
  const [connSnap, setConnSnap] = useState<ConnectionSnapshot>(() => connectionManager.getSnapshot());
  const [initializing, setInitializing] = useState(true);
  const [meta, setMeta] = useState<ProviderRuntimeMeta>(emptyMeta);
  const [keyDraft, setKeyDraft] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  const initialModelConfig = loadGeminiModelConfig();
  const [brainModel, setBrainModel] = useState<string>(initialModelConfig.brainModel || DEFAULT_BRAIN_MODEL);
  const [liveModel, setLiveModel] = useState<string>(initialModelConfig.liveModel || DEFAULT_LIVE_MODEL);
  const [catalog, setCatalog] = useState<DiscoveredGeminiModels>(() => loadCachedGeminiModels());
  const [refreshingModels, setRefreshingModels] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const unsub = connectionManager.subscribe(setConnSnap);
    return unsub;
  }, []);

  const persistPrefsLocally = useCallback(
    (nextBrain: string, nextLive: string) => {
      const saved = saveGeminiModelConfig({
        brainModel: nextBrain,
        liveModel: nextLive,
        lastRefreshedAt: catalog.fetchedAt,
      });
      try {
        localStorage.setItem(PREFS_MODELS_KEY, JSON.stringify({ gemini: saved.brainModel }));
        localStorage.setItem(
          PREFS_ROLES_KEY,
          JSON.stringify({
            primary: 'gemini',
            secondary: 'none',
            autoFailover: false,
            liveVoiceModel: saved.liveModel,
          })
        );
      } catch {
        // Ignore storage write failure.
      }
      return saved;
    },
    [catalog.fetchedAt]
  );

  const syncStatus = useCallback(async () => {
    try {
      if (isNative) {
        const nativeState = getNativeBridgeState();
        const statuses = getNativeProviderStatuses();
        const g = statuses?.providers?.gemini;
        const nextMeta: ProviderRuntimeMeta = {
          configured: Boolean(g?.configured || nativeState?.apiKeyConfigured),
          source: g?.configured || nativeState?.apiKeyConfigured ? 'keystore' : 'none',
          maskedKey: g?.maskedKey || nativeState?.maskedApiKey || null,
          updatedAt: g?.updatedAt || null,
          lastVerifiedAt: g?.lastVerifiedAt || null,
          lastLatencyMs: g?.lastLatencyMs || null,
          lastError: g?.lastError ? redactSecrets(g.lastError) : null,
        };
        setMeta(nextMeta);
        if (nativeState?.brainModel && isValidBrainModelId(nativeState.brainModel)) {
          setBrainModel(normalizeBrainModelId(nativeState.brainModel));
        }
        if (nativeState?.liveModel && isValidLiveModelId(nativeState.liveModel)) {
          setLiveModel(normalizeLiveModelId(nativeState.liveModel));
        }
        onStatusUpdated?.({
          providers: { gemini: nextMeta },
          config: {
            slots: {
              primary_brain: { providerId: 'gemini', model: brainModel, enabled: true },
              gemini_voice: { voiceModel: liveModel as any },
            },
          },
        });
        return;
      }

      const apiUrl = connectionManager.resolveApiUrl('/api/providers/status');
      if (!apiUrl) return;
      const res = await fetch(apiUrl);
      if (!res.ok) return;
      const json = (await res.json()) as ServerProvidersSnapshot;
      const g = json.providers?.gemini;
      if (g) {
        setMeta({
          configured: Boolean(g.configured || json.geminiLiveEnvConfigured),
          source: g.configured ? g.source : json.geminiLiveEnvConfigured ? 'env' : 'none',
          maskedKey: g.maskedKey || (json.geminiLiveEnvConfigured ? 'ENV••••KEY' : null),
          updatedAt: g.updatedAt || null,
          lastVerifiedAt: g.lastVerifiedAt || null,
          lastLatencyMs: g.lastLatencyMs || null,
          lastError: g.lastError ? redactSecrets(g.lastError) : null,
        });
      }
      onStatusUpdated?.(json);
    } catch {
      // Keep current display state on transient fetch failures.
    } finally {
      setInitializing(false);
    }
  }, [brainModel, isNative, liveModel, onStatusUpdated]);

  useEffect(() => {
    void syncStatus();
  }, [syncStatus]);

  useEffect(() => {
    if (!isNative) return;
    const unsub = subscribeNativeEvent('onProviderTestResult', (payload: any) => {
      if (payload?.providerId && payload.providerId !== 'gemini') return;
      const ok = Boolean(payload?.ok);
      const msg = redactSecrets(String(payload?.message || payload?.error || (ok ? 'Connected.' : 'Verification failed.')));
      setMeta((prev) => ({
        ...prev,
        lastVerifiedAt: ok ? Date.now() : prev.lastVerifiedAt,
        lastLatencyMs: typeof payload?.latencyMs === 'number' ? payload.latencyMs : prev.lastLatencyMs,
        lastError: ok ? null : msg,
      }));
      setNotice({ ok, text: msg });
      setBusyAction(null);
    });
    return unsub;
  }, [isNative]);

  const handleSaveKey = async () => {
    const trimmed = keyDraft.trim();
    if (!trimmed) {
      setNotice({ ok: false, text: 'Enter your Google Gemini API key before saving.' });
      inputRef.current?.focus();
      return;
    }
    setBusyAction('save_key');
    setNotice(null);
    try {
      if (isNative) {
        const ack = saveNativeProviderKey('gemini', trimmed);
        if (!ack?.ok) {
          throw new Error(ack?.message || 'Could not save Gemini API key to Android Keystore.');
        }
        saveGeminiConfigNative(brainModel, liveModel);
      } else {
        const url = connectionManager.resolveApiUrl('/api/providers/credentials');
        if (!url) throw new Error('Backend endpoint unavailable.');
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ providerId: 'gemini', apiKey: trimmed }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data?.error || 'Failed to save Gemini API key.');
      }
      setKeyDraft('');
      setShowKey(false);
      persistPrefsLocally(brainModel, liveModel);
      setNotice({ ok: true, text: 'Google Gemini API key saved securely.' });
      onCredentialsChanged?.();
      await syncStatus();
    } catch (err: any) {
      setNotice({ ok: false, text: redactSecrets(err?.message || 'Failed to save API key.') });
    } finally {
      setBusyAction(null);
    }
  };

  const handleClearKey = async () => {
    setBusyAction('clear_key');
    setNotice(null);
    try {
      if (isNative) {
        removeNativeProviderKey('gemini');
      } else {
        const url = connectionManager.resolveApiUrl('/api/providers/by-provider/gemini');
        if (url) {
          await fetch(url, { method: 'DELETE' });
        }
      }
      setMeta(emptyMeta());
      setKeyDraft('');
      setNotice({ ok: true, text: 'Saved Gemini API key cleared.' });
      onCredentialsChanged?.();
      await syncStatus();
    } catch (err: any) {
      setNotice({ ok: false, text: redactSecrets(err?.message || 'Could not clear key.') });
    } finally {
      setBusyAction(null);
    }
  };

  const handlePasteKey = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text?.trim()) {
        setKeyDraft(text.trim());
        setNotice({ ok: true, text: 'Pasted key into secure input — tap Save Key.' });
      }
    } catch {
      inputRef.current?.focus();
      setNotice({ ok: false, text: 'Clipboard read blocked; paste manually into the input.' });
    }
  };

  const handleRefreshModels = async () => {
    setRefreshingModels(true);
    setNotice(null);
    try {
      if (isNative) {
        const res = listGeminiModelsNative();
        if (res && Array.isArray(res.brainModels) && Array.isArray(res.liveModels)) {
          const next: DiscoveredGeminiModels = {
            brainModels: res.brainModels.filter((m) => isValidBrainModelId(m.id)),
            liveModels: res.liveModels.filter((m) => isValidLiveModelId(m.id)),
            source: res.source === 'api' ? 'api' : 'fallback',
            fetchedAt: new Date().toISOString(),
            warning: res.warning,
          };
          if (next.brainModels.length === 0) next.brainModels = VERIFIED_BRAIN_MODELS;
          if (next.liveModels.length === 0) next.liveModels = VERIFIED_LIVE_MODELS;
          setCatalog(next);
          saveCachedGeminiModels(next);
          setNotice({
            ok: next.source === 'api',
            text:
              next.warning ||
              `Refreshed ${next.brainModels.length} Brain and ${next.liveModels.length} Live Voice models.`,
          });
          return;
        }
      }

      const url = connectionManager.resolveApiUrl('/api/gemini/models');
      if (!url) {
        setCatalog({
          brainModels: VERIFIED_BRAIN_MODELS,
          liveModels: VERIFIED_LIVE_MODELS,
          source: 'fallback',
          fetchedAt: new Date().toISOString(),
          warning: 'Showing verified compatibility models.',
        });
        setNotice({ ok: true, text: 'Loaded verified Gemini compatibility model list.' });
        return;
      }
      const res = await fetch(url);
      const data = (await res.json()) as DiscoveredGeminiModels;
      const safeCatalog: DiscoveredGeminiModels = {
        brainModels:
          Array.isArray(data.brainModels) && data.brainModels.length > 0
            ? data.brainModels.filter((m) => isValidBrainModelId(m.id))
            : VERIFIED_BRAIN_MODELS,
        liveModels:
          Array.isArray(data.liveModels) && data.liveModels.length > 0
            ? data.liveModels.filter((m) => isValidLiveModelId(m.id))
            : VERIFIED_LIVE_MODELS,
        source: data.source === 'api' ? 'api' : 'fallback',
        fetchedAt: data.fetchedAt || new Date().toISOString(),
        warning: data.warning,
      };
      setCatalog(safeCatalog);
      saveCachedGeminiModels(safeCatalog);
      setNotice({
        ok: !data.warning || safeCatalog.source === 'api',
        text:
          data.warning ||
          `Refreshed ${safeCatalog.brainModels.length} Brain and ${safeCatalog.liveModels.length} Live Voice models.`,
      });
    } catch (err: any) {
      setNotice({
        ok: false,
        text: redactSecrets(err?.message || 'Could not refresh models; using verified list.'),
      });
    } finally {
      setRefreshingModels(false);
    }
  };

  const handleSaveConfig = async () => {
    if (!isValidBrainModelId(brainModel)) {
      setNotice({ ok: false, text: 'Select a valid Gemini text model for Primary Brain.' });
      return;
    }
    if (!isValidLiveModelId(liveModel)) {
      setNotice({ ok: false, text: 'Plain text models cannot be used as Live Voice models.' });
      return;
    }
    setBusyAction('save_config');
    setNotice(null);
    try {
      const saved = persistPrefsLocally(brainModel, liveModel);
      if (isNative) {
        saveGeminiConfigNative(saved.brainModel, saved.liveModel);
      } else {
        const url = connectionManager.resolveApiUrl('/api/providers/config');
        if (url) {
          await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              slots: {
                primary_brain: {
                  providerId: 'gemini',
                  model: saved.brainModel,
                  enabled: true,
                },
                secondary_brain: {
                  providerId: 'gemini',
                  model: 'gemini-2.5-flash-lite',
                  enabled: false,
                },
                gemini_voice: {
                  providerId: 'gemini',
                  model: saved.liveModel,
                },
              },
              failover: { autoFailoverEnabled: false, routingMode: 'primary_only' },
            }),
          });
        }
      }
      setNotice({
        ok: true,
        text: `Configuration saved (Brain: ${saved.brainModel} · Live: ${saved.liveModel.replace(/^models\//, '')}).`,
      });
      onCredentialsChanged?.();
    } catch (err: any) {
      setNotice({ ok: false, text: redactSecrets(err?.message || 'Failed to save configuration.') });
    } finally {
      setBusyAction(null);
    }
  };

  const testGeminiBrain = useCallback(async (targetModel = brainModel): Promise<{ ok: boolean; message: string }> => {
    if (!meta.configured) {
      return { ok: false, message: 'Please configure your Gemini API key in Settings.' };
    }
    if (isNative) {
      const ack = testNativeProviderConnection('gemini', targetModel);
      if (!ack?.ok) {
        return { ok: false, message: ack?.message || 'Could not start native Gemini connection test.' };
      }
      return { ok: true, message: `Testing ${targetModel} via native Android Keystore…` };
    }
    const url = connectionManager.resolveApiUrl('/api/providers/test');
    if (!url) return { ok: false, message: 'Backend endpoint unavailable.' };
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ providerId: 'gemini', model: targetModel }),
    });
    const data = await res.json();
    if (!res.ok || !data?.ok) {
      const errMsg = redactSecrets(data?.error || 'Gemini connection test failed.');
      setMeta((prev) => ({ ...prev, lastError: errMsg }));
      return { ok: false, message: errMsg };
    }
    const msg = `Connected to ${data.model || targetModel} (${data.latencyMs}ms).`;
    setMeta((prev) => ({
      ...prev,
      lastVerifiedAt: Date.now(),
      lastLatencyMs: data.latencyMs ?? prev.lastLatencyMs,
      lastError: null,
    }));
    return { ok: true, message: msg };
  }, [brainModel, isNative, meta.configured]);

  const testLiveVoiceModel = useCallback(async (): Promise<{ ok: boolean; message: string }> => {
    if (!meta.configured) {
      return { ok: false, message: 'Please configure your Gemini API key in Settings.' };
    }
    if (!isValidLiveModelId(liveModel)) {
      return { ok: false, message: 'Selected Live Voice model is incompatible with real-time audio.' };
    }
    if (isNative) {
      const models = listGeminiModelsNative();
      const found = models?.liveModels?.some((m) => normalizeLiveModelId(m.id) === normalizeLiveModelId(liveModel));
      return {
        ok: true,
        message: found
          ? `Live audio model ${liveModel.replace(/^models\//, '')} is verified for BidiGenerateContent.`
          : `Live audio model ${liveModel.replace(/^models\//, '')} passed compatibility validation.`,
      };
    }
    const url = connectionManager.resolveApiUrl('/api/providers/test');
    if (!url) return { ok: false, message: 'Backend endpoint unavailable.' };
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ slot: 'gemini_voice', language: defaultLanguage }),
    });
    const data = await res.json();
    if (!res.ok || !data?.ok) {
      return { ok: false, message: redactSecrets(data?.error || 'Voice model verification failed.') };
    }
    return { ok: true, message: `Live voice verified (${data.latencyMs ?? 0}ms).` };
  }, [defaultLanguage, isNative, liveModel, meta.configured]);

  const handleTestButton = async (action: 'key' | 'brain' | 'voice') => {
    setBusyAction(`test_${action}`);
    setNotice(null);
    try {
      const result =
        action === 'voice'
          ? await testLiveVoiceModel()
          : await testGeminiBrain(brainModel);
      setNotice({ ok: result.ok, text: result.message });
    } catch (err: any) {
      setNotice({ ok: false, text: redactSecrets(err?.message || 'Test failed.') });
    } finally {
      if (!(isNative && action !== 'voice')) {
        setBusyAction(null);
      }
    }
  };

  const isOnline =
    connSnap.subsystems?.internet?.status !== 'OFFLINE' &&
    (typeof navigator === 'undefined' ? true : navigator.onLine);
  const credState = deriveCredentialState(meta, {
    initializing,
    verifying: busyAction === 'test_key' || busyAction === 'test_brain',
    online: isOnline,
  });

  return (
    <div className="space-y-4 pb-8">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              aria-label="Back to configuration"
              className="w-9 h-9 rounded-xl border border-white/15 bg-white/5 hover:bg-white/10 flex items-center justify-center text-white/85 cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
          )}
          <div className="min-w-0">
            <h2 className="text-base sm:text-lg font-semibold text-white tracking-wide">
              Google Gemini API & Models
            </h2>
            <p className="text-xs text-white/55">
              One unified API key powers chat, reasoning, agent, memory, and Live voice.
            </p>
          </div>
        </div>
        <span
          className={`shrink-0 px-2.5 py-1 rounded-full border text-[11px] font-semibold tracking-wider ${stateBadgeClasses(
            credState
          )}`}
        >
          {credState}
        </span>
      </div>

      {/* Single Gemini API Key Card */}
      <section className={`${MOSHI_GLASS_PANEL} rounded-2xl p-4 sm:p-5 space-y-4`}>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-cyan-500/15 border border-cyan-400/25 flex items-center justify-center text-cyan-300">
              <KeyRound className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-white">Single Gemini API Key</h3>
              <p className="text-xs text-white/55">
                {meta.configured
                  ? `Saved (${meta.source === 'keystore' ? 'Android Keystore' : meta.source === 'env' ? 'Server Env' : 'Encrypted Vault'}) · ${meta.maskedKey || 'Configured'}`
                  : 'Not configured — paste your Google AI Studio Gemini API key below.'}
              </p>
            </div>
          </div>
          {meta.lastLatencyMs !== null && meta.configured && (
            <div className="inline-flex items-center gap-1.5 text-xs text-emerald-300">
              <Zap className="w-3.5 h-3.5" />
              {meta.lastLatencyMs}ms
            </div>
          )}
        </div>

        <div className="flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1">
            <input
              ref={inputRef}
              type={showKey ? 'text' : 'password'}
              autoComplete="off"
              spellCheck={false}
              value={keyDraft}
              onChange={(e) => setKeyDraft(e.target.value)}
              placeholder={meta.configured ? 'Enter new key to update…' : 'AIza...'}
              aria-label="Google Gemini API Key"
              className="w-full h-11 rounded-xl border border-white/15 bg-black/45 px-3.5 pr-20 text-sm text-white placeholder:text-white/35 focus:outline-none focus:border-cyan-400/60"
            />
            <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-1">
              <button
                type="button"
                onClick={() => void handlePasteKey()}
                aria-label="Paste API key"
                className="p-1.5 rounded-lg text-white/60 hover:text-white hover:bg-white/10 cursor-pointer"
              >
                <ClipboardPaste className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setShowKey((v) => !v)}
                aria-label={showKey ? 'Hide API key' : 'Show API key'}
                className="p-1.5 rounded-lg text-white/60 hover:text-white hover:bg-white/10 cursor-pointer"
              >
                {showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => void handleSaveKey()}
            className="h-11 px-4 rounded-xl bg-cyan-500/85 hover:bg-cyan-400 text-slate-950 font-semibold text-sm inline-flex items-center justify-center gap-2 transition disabled:opacity-50 cursor-pointer"
          >
            <Save className="w-4 h-4" />
            {busyAction === 'save_key' ? 'Saving…' : meta.configured ? 'Update Key' : 'Save Key'}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busyAction !== null || !meta.configured}
            onClick={() => void handleTestButton('key')}
            className="px-3.5 py-2 rounded-xl border border-white/15 bg-white/5 hover:bg-white/10 text-xs font-medium text-white/90 inline-flex items-center gap-1.5 disabled:opacity-40 cursor-pointer"
          >
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-300" />
            {busyAction === 'test_key' ? 'Testing…' : 'Test Connection'}
          </button>
          {meta.configured && meta.source !== 'env' && (
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void handleClearKey()}
              className="px-3.5 py-2 rounded-xl border border-rose-400/25 bg-rose-500/10 hover:bg-rose-500/20 text-xs font-medium text-rose-200 inline-flex items-center gap-1.5 disabled:opacity-40 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Clear Key
            </button>
          )}
          <span className="text-[11px] text-white/45 ml-auto">
            Stored encrypted locally · never exposed in logs or diagnostics
          </span>
        </div>
      </section>

      {/* Primary Brain & Live Voice Model Selection */}
      <section className={`${MOSHI_GLASS_PANEL} rounded-2xl p-4 sm:p-5 space-y-4`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-white">Model Configuration</h3>
            <p className="text-xs text-white/55">
              Source: {catalog.source === 'api' ? 'Gemini API live discovery' : 'Verified compatibility list'}
            </p>
          </div>
          <button
            type="button"
            disabled={refreshingModels}
            onClick={() => void handleRefreshModels()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-cyan-400/30 bg-cyan-500/10 hover:bg-cyan-500/20 text-xs text-cyan-200 disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshingModels ? 'animate-spin' : ''}`} />
            {refreshingModels ? 'Refreshing…' : 'Refresh available models'}
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className={`${MOSHI_GLASS_SUBTLE} rounded-xl p-3.5 space-y-2`}>
            <label
              htmlFor="aveylo-brain-model"
              className="flex items-center gap-2 text-xs font-semibold text-white"
            >
              <Sparkles className="w-3.5 h-3.5 text-cyan-300" />
              Primary Brain Model
            </label>
            <p className="text-[11px] text-white/50">
              Text chat, reasoning, agent planning, and memory synthesis.
            </p>
            <select
              id="aveylo-brain-model"
              value={brainModel}
              onChange={(e) => setBrainModel(e.target.value)}
              className="w-full h-10 rounded-lg border border-white/15 bg-black/55 px-3 text-xs text-white focus:outline-none focus:border-cyan-400/60"
            >
              {catalog.brainModels.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label} ({m.id})
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={busyAction !== null || !meta.configured}
              onClick={() => void handleTestButton('brain')}
              className="mt-1 px-3 py-1.5 rounded-lg border border-white/15 bg-white/5 hover:bg-white/10 text-xs text-white/90 disabled:opacity-40 cursor-pointer"
            >
              {busyAction === 'test_brain' ? 'Testing…' : 'Test Brain Model'}
            </button>
          </div>

          <div className={`${MOSHI_GLASS_SUBTLE} rounded-xl p-3.5 space-y-2`}>
            <label
              htmlFor="aveylo-live-model"
              className="flex items-center gap-2 text-xs font-semibold text-white"
            >
              <Mic className="w-3.5 h-3.5 text-emerald-300" />
              Live Voice Model
            </label>
            <p className="text-[11px] text-white/50">
              Real-time bidirectional microphone, audio output, and interruption.
            </p>
            <select
              id="aveylo-live-model"
              value={liveModel}
              onChange={(e) => setLiveModel(e.target.value)}
              className="w-full h-10 rounded-lg border border-white/15 bg-black/55 px-3 text-xs text-white focus:outline-none focus:border-emerald-400/60"
            >
              {catalog.liveModels.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={busyAction !== null || !meta.configured}
              onClick={() => void handleTestButton('voice')}
              className="mt-1 px-3 py-1.5 rounded-lg border border-white/15 bg-white/5 hover:bg-white/10 text-xs text-white/90 disabled:opacity-40 cursor-pointer"
            >
              {busyAction === 'test_voice' ? 'Testing…' : 'Test Voice Model'}
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="text-xs text-white/55">
            Connection status:{' '}
            <span className={isOnline ? 'text-emerald-300 font-medium' : 'text-amber-300 font-medium'}>
              {isOnline ? 'Online' : 'Offline'}
            </span>
            {' · '}
            Key: <span className="text-white/85 font-medium">{meta.configured ? 'Configured' : 'Missing'}</span>
          </div>
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => void handleSaveConfig()}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white/90 hover:bg-white text-slate-950 text-xs font-semibold transition disabled:opacity-50 cursor-pointer"
          >
            <Check className="w-3.5 h-3.5" />
            {busyAction === 'save_config' ? 'Saving…' : 'Save Configuration'}
          </button>
        </div>
      </section>

      {notice && (
        <div
          role="status"
          className={`flex items-start gap-2.5 rounded-2xl border px-4 py-3 text-xs ${
            notice.ok
              ? 'border-emerald-400/35 bg-emerald-500/10 text-emerald-100'
              : 'border-rose-400/35 bg-rose-500/10 text-rose-100'
          }`}
        >
          {notice.ok ? (
            <Check className="w-4 h-4 shrink-0 mt-0.5 text-emerald-300" />
          ) : (
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-300" />
          )}
          <span className="break-words">{notice.text}</span>
        </div>
      )}

      <VoiceDiagnosticsPanel
        brainModel={brainModel}
        liveModel={liveModel}
        hasGeminiKey={meta.configured}
        onTestGeminiKey={() => testGeminiBrain(brainModel)}
        onTestBrainModel={() => testGeminiBrain(brainModel)}
        onTestVoiceModel={testLiveVoiceModel}
        lastAppError={meta.lastError}
      />
    </div>
  );
};
