import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  Check,
  KeyRound,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Volume2,
  Zap,
} from 'lucide-react';
import { MOSHI_GLASS_PANEL, MOSHI_GLASS_SUBTLE } from '../../theme/moshiTheme';
import { geminiTtsPlayer } from '../../ai/ttsPlayer';
import { VOICE_OPTIONS } from '../../types/moshi';

export type ProviderHealthState =
  | 'UNCONFIGURED'
  | 'READY'
  | 'ACTIVE'
  | 'DEGRADED'
  | 'RATE_LIMITED'
  | 'UNAVAILABLE'
  | 'RECOVERING'
  | 'AUTH_ERROR'
  | 'BILLING_ERROR'
  | 'DISABLED';

type SlotId = 'gemini_voice' | 'primary_brain' | 'secondary_brain';

interface ProviderMeta {
  id: string;
  displayName: string;
  shortName: string;
  description: string;
  defaultBaseUrl: string;
  defaultModel: string;
  suggestedModels: string[];
  supportsModelListing: boolean;
  requiresCustomUrl: boolean;
  roleHints: string[];
}

interface SlotConfig {
  providerId: string;
  model: string;
  temperature: number;
  timeoutMs: number;
  enabled: boolean;
  voiceName?: string;
  voiceModel?: 'gemini-3.8-flash-lite-tts' | 'gemini-3.8-flash-tts';
  customEndpoint?: {
    name: string;
    baseUrl: string;
    model: string;
    apiFormat: 'openai_chat_completions';
  };
}

interface CredInfo {
  slot: SlotId;
  configured: boolean;
  source: 'vault' | 'env' | 'shared_ref' | 'none';
  sharedFromSlot?: SlotId;
  maskedKey: string | null;
  providerId: string;
  updatedAt: number | null;
  lastVerifiedAt: number | null;
}

interface SlotHealth {
  slot: SlotId;
  providerId: string;
  model: string;
  healthState: ProviderHealthState;
  lastError: string | null;
  lastStatusCode: number | null;
  lastLatencyMs: number | null;
  avgLatencyMs: number | null;
  totalRequests: number;
  successfulRequests: number;
  failedRequests: number;
  tokensUsed: number;
}

interface FailoverEvent {
  id: string;
  timestamp: number;
  fromProvider: string;
  toProvider: string;
  reason: string;
  recovered?: boolean;
}

interface ProvidersStatus {
  config: {
    slots: Record<SlotId, SlotConfig>;
    failover: {
      autoFailoverEnabled: boolean;
      routingMode: 'auto_failover' | 'primary_only' | 'backup_only';
      timeoutMs: number;
      maxRetriesPerProvider: number;
      failureThreshold: number;
      recoveryCooldownMs: number;
      autoRecoverPrimary: boolean;
      crossProviderConsent: boolean;
      voiceFallbackToSystemTts: boolean;
      voiceFallbackToTextOnly: boolean;
    };
  };
  credentials: Record<SlotId, CredInfo>;
  health: Record<SlotId, SlotHealth>;
  activeBrainSlot: 'primary_brain' | 'secondary_brain' | 'none';
  failoverCount: number;
  recentFailovers: FailoverEvent[];
  catalog: ProviderMeta[];
  vaultPersistence: 'encrypted_file' | 'memory_ephemeral';
  geminiLiveEnvConfigured: boolean;
}

interface AiEngineManagementPageProps {
  onBack?: () => void;
  defaultVoice?: string;
  defaultLanguage?: 'hinglish' | 'hi' | 'en' | 'bn';
  onStatusUpdated?: (snap: ProvidersStatus) => void;
}

function getHealthBadge(state: ProviderHealthState): { dot: string; text: string; label: string } {
  switch (state) {
    case 'ACTIVE':
      return { dot: 'bg-emerald-500 shadow-[0_0_8px_#10b981]', text: 'aveylo-status-ok', label: 'ACTIVE' };
    case 'READY':
      return { dot: 'bg-emerald-500', text: 'aveylo-status-ok', label: 'READY' };
    case 'RECOVERING':
      return { dot: 'bg-amber-500 animate-pulse', text: 'aveylo-status-warn', label: 'RECOVERING' };
    case 'DEGRADED':
      return { dot: 'bg-amber-500', text: 'aveylo-status-warn', label: 'DEGRADED' };
    case 'RATE_LIMITED':
      return { dot: 'bg-amber-500', text: 'aveylo-status-warn', label: 'RATE LIMITED' };
    case 'UNAVAILABLE':
      return { dot: 'bg-red-500', text: 'aveylo-status-err', label: 'UNAVAILABLE' };
    case 'AUTH_ERROR':
      return { dot: 'bg-red-500', text: 'aveylo-status-err', label: 'AUTH ERROR' };
    case 'BILLING_ERROR':
      return { dot: 'bg-red-500', text: 'aveylo-status-err', label: 'BILLING ERROR' };
    case 'DISABLED':
      return { dot: 'bg-zinc-500', text: 'text-[var(--moshi-muted)]', label: 'DISABLED' };
    default:
      return { dot: 'bg-zinc-500/70', text: 'text-[var(--moshi-muted)]', label: 'UNCONFIGURED' };
  }
}

export const AiEngineManagementPage: React.FC<AiEngineManagementPageProps> = ({
  onBack,
  defaultVoice = 'Leda',
  defaultLanguage = 'hinglish',
  onStatusUpdated,
}) => {
  const [status, setStatus] = useState<ProvidersStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [busySlot, setBusySlot] = useState<string | null>(null);

  // Write-only credential inputs (cleared immediately after save)
  const [keyInputs, setKeyInputs] = useState<Record<SlotId, string>>({
    gemini_voice: '',
    primary_brain: '',
    secondary_brain: '',
  });
  const [modelLists, setModelLists] = useState<Record<string, string[]>>({});
  const [voiceTestPhrase, setVoiceTestPhrase] = useState(
    'Hello Surya, main Aveylo hoon. Bolo, aaj kya karna hai?'
  );

  // Custom endpoint form state
  const [customName, setCustomName] = useState('Custom OpenAI-Compatible');
  const [customUrl, setCustomUrl] = useState('');
  const [customModel, setCustomModel] = useState('');

  const showNotice = (kind: 'ok' | 'err', text: string) => {
    setNotice({ kind, text });
    window.setTimeout(() => {
      setNotice((prev) => (prev?.text === text ? null : prev));
    }, 5500);
  };

  const applyStatus = useCallback(
    (data: ProvidersStatus) => {
      setStatus(data);
      onStatusUpdated?.(data);
      const ce = data.config.slots.secondary_brain.customEndpoint;
      if (ce) {
        setCustomName(ce.name || 'Custom OpenAI-Compatible');
        setCustomUrl(ce.baseUrl || '');
        setCustomModel(ce.model || '');
      }
    },
    [onStatusUpdated]
  );

  const fetchStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/providers/status');
      if (!res.ok) throw new Error('Unable to load provider status.');
      const data = (await res.json()) as ProvidersStatus;
      applyStatus(data);
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Failed to reach server.');
    } finally {
      setLoading(false);
    }
  }, [applyStatus]);

  useEffect(() => {
    void fetchStatus();
  }, [fetchStatus]);

  const saveCredential = async (slot: SlotId, providerId: string, shareFromSlot?: SlotId) => {
    const rawKey = keyInputs[slot].trim();
    if (!shareFromSlot && !rawKey) {
      showNotice('err', 'Paste an API key before saving.');
      return;
    }
    setBusySlot(`save-${slot}`);
    try {
      const res = await fetch('/api/providers/credentials', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          shareFromSlot ? { slot, providerId, shareFromSlot } : { slot, providerId, apiKey: rawKey }
        ),
      });
      const json = (await res.json()) as { ok?: boolean; error?: string; status?: ProvidersStatus };
      if (!res.ok || !json.ok) {
        throw new Error(json.error || 'Failed to save API key.');
      }
      setKeyInputs((prev) => ({ ...prev, [slot]: '' }));
      if (json.status) applyStatus(json.status);
      showNotice('ok', 'Credential saved securely in the server vault.');
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Failed to save credential.');
    } finally {
      setBusySlot(null);
    }
  };

  const clearCredential = async (slot: SlotId) => {
    setBusySlot(`clear-${slot}`);
    try {
      const res = await fetch(`/api/providers/credentials/${slot}`, { method: 'DELETE' });
      const json = (await res.json()) as { ok?: boolean; status?: ProvidersStatus };
      if (json.status) applyStatus(json.status);
      showNotice('ok', 'Credential removed from vault.');
    } catch {
      showNotice('err', 'Could not clear credential.');
    } finally {
      setBusySlot(null);
    }
  };

  const updateSlotConfig = async (slot: SlotId, patch: Partial<SlotConfig>) => {
    setBusySlot(`cfg-${slot}`);
    try {
      const res = await fetch('/api/providers/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ slot, ...patch }),
      });
      const json = (await res.json()) as { ok?: boolean; error?: string; status?: ProvidersStatus };
      if (!res.ok || !json.ok) throw new Error(json.error || 'Failed to update configuration.');
      if (json.status) applyStatus(json.status);
      showNotice('ok', 'Configuration updated.');
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Configuration update failed.');
    } finally {
      setBusySlot(null);
    }
  };

  const updateFailoverPolicy = async (patch: Partial<ProvidersStatus['config']['failover']>) => {
    try {
      const res = await fetch('/api/providers/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ failover: patch }),
      });
      const json = (await res.json()) as { ok?: boolean; status?: ProvidersStatus };
      if (json.status) applyStatus(json.status);
    } catch {
      showNotice('err', 'Could not update failover policy.');
    }
  };

  const testSlot = async (slot: SlotId) => {
    setBusySlot(`test-${slot}`);
    try {
      const res = await fetch('/api/providers/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          slot === 'gemini_voice'
            ? { slot, text: voiceTestPhrase, voice: status?.config.slots.gemini_voice.voiceName || defaultVoice, language: defaultLanguage }
            : { slot }
        ),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        message?: string;
        error?: string;
        audioBase64?: string;
        status?: ProvidersStatus;
      };
      if (json.status) applyStatus(json.status);
      if (!res.ok || !json.ok) {
        throw new Error(json.error || 'Connection test failed.');
      }
      if (slot === 'gemini_voice' && json.audioBase64) {
        await geminiTtsPlayer.playTestWavBase64(json.audioBase64);
      }
      showNotice('ok', json.message || 'Connection test passed.');
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Test failed.');
    } finally {
      setBusySlot(null);
    }
  };

  const loadModelsForSlot = async (slot: SlotId, providerId: string) => {
    setBusySlot(`models-${slot}`);
    try {
      const res = await fetch('/api/providers/models', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ slot, providerId }),
      });
      const json = (await res.json()) as { models?: string[]; source?: string };
      if (Array.isArray(json.models) && json.models.length > 0) {
        setModelLists((prev) => ({ ...prev, [`${slot}:${providerId}`]: json.models! }));
        showNotice('ok', `Loaded ${json.models.length} models (${json.source === 'live' ? 'live API' : 'supported catalog'}).`);
      }
    } catch {
      showNotice('err', 'Could not fetch model list.');
    } finally {
      setBusySlot(null);
    }
  };

  const runRouteControl = async (action: 'switch_backup' | 'restore_auto' | 'clear_diagnostics') => {
    setBusySlot(`route-${action}`);
    try {
      const res = await fetch('/api/providers/route-control', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      });
      const json = (await res.json()) as { ok?: boolean; message?: string; status?: ProvidersStatus };
      if (json.status) applyStatus(json.status);
      showNotice(json.ok ? 'ok' : 'err', json.message || 'Done.');
    } catch {
      showNotice('err', 'Action failed.');
    } finally {
      setBusySlot(null);
    }
  };

  if (loading && !status) {
    return (
      <div className={`${MOSHI_GLASS_PANEL} p-6 text-center text-xs text-[var(--moshi-muted)]`}>
        Loading AI Engine &amp; API Management…
      </div>
    );
  }

  if (!status) {
    return (
      <div className={`${MOSHI_GLASS_PANEL} p-6 space-y-3`}>
        <p className="text-xs aveylo-status-err">Could not load provider status.</p>
        <button
          type="button"
          onClick={() => void fetchStatus()}
          className="moshi-glass-accent px-4 py-2 rounded-xl text-xs font-mono uppercase cursor-pointer"
        >
          Retry
        </button>
      </div>
    );
  }

  const catalog = status.catalog;
  const brainCatalog = catalog.filter((p) => p.roleHints.includes('primary') || p.roleHints.includes('secondary'));
  const voiceCfg = status.config.slots.gemini_voice;
  const primaryCfg = status.config.slots.primary_brain;
  const secondaryCfg = status.config.slots.secondary_brain;
  const voiceCred = status.credentials.gemini_voice;
  const primaryCred = status.credentials.primary_brain;
  const secondaryCred = status.credentials.secondary_brain;
  const voiceHealth = status.health.gemini_voice;
  const primaryHealth = status.health.primary_brain;
  const secondaryHealth = status.health.secondary_brain;

  const getProviderName = (id: string) => catalog.find((c) => c.id === id)?.displayName || id;
  const getModels = (slot: SlotId, providerId: string) => {
    const fetched = modelLists[`${slot}:${providerId}`];
    if (fetched && fetched.length > 0) return fetched;
    return catalog.find((c) => c.id === providerId)?.suggestedModels || [];
  };

  const canShareGeminiWithSecondary =
    secondaryCfg.providerId === 'gemini' && voiceCred.configured && voiceCred.source !== 'shared_ref';
  const canSharePrimaryWithSecondary =
    secondaryCfg.providerId === primaryCfg.providerId && primaryCred.configured && primaryCred.source !== 'shared_ref';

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
            AI Engine &amp; API Management
          </h1>
          <p className="text-xs text-[var(--moshi-muted)]">
            Independent voice &amp; reasoning architecture: Gemini speaks · Grok thinks · Secondary brain backs up automatically.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void fetchStatus()}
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

      {/* AI Provider Dashboard Overview */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        {(
          [
            {
              title: 'Voice Output Engine',
              subtitle: getProviderName(voiceCfg.providerId),
              model: voiceCfg.voiceModel || 'gemini-3.8-flash-lite-tts',
              health: voiceHealth,
              cred: voiceCred,
              isActive: voiceHealth.healthState === 'READY' || voiceHealth.healthState === 'ACTIVE',
            },
            {
              title: 'Primary Brain',
              subtitle: getProviderName(primaryCfg.providerId),
              model: primaryCfg.model,
              health: primaryHealth,
              cred: primaryCred,
              isActive: status.activeBrainSlot === 'primary_brain',
            },
            {
              title: 'Secondary Backup Brain',
              subtitle: getProviderName(secondaryCfg.providerId),
              model: secondaryCfg.model,
              health: secondaryHealth,
              cred: secondaryCred,
              isActive: status.activeBrainSlot === 'secondary_brain',
            },
          ] as const
        ).map((card) => {
          const badge = getHealthBadge(card.health.healthState);
          return (
            <div
              key={card.title}
              className={`${MOSHI_GLASS_PANEL} p-4 space-y-2 ${
                card.isActive ? 'border-[rgba(var(--moshi-accent-rgb),0.55)]' : ''
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-mono uppercase tracking-[0.14em] text-[var(--moshi-muted)]">
                  {card.title}
                </span>
                <span className={`inline-flex items-center gap-1.5 text-[10px] font-mono uppercase ${badge.text}`}>
                  <span className={`w-2 h-2 rounded-full ${badge.dot}`} />
                  {badge.label}
                </span>
              </div>
              <p className="text-sm font-bold text-[var(--moshi-text)] truncate">{card.subtitle}</p>
              <p className="text-[11px] font-mono text-[var(--moshi-text-soft)] truncate">{card.model}</p>
              <div className="flex items-center justify-between text-[10px] font-mono text-[var(--moshi-muted)] pt-1 border-t border-[var(--moshi-divider)]">
                <span>{card.cred.configured ? card.cred.maskedKey || 'Configured' : 'No key'}</span>
                <span>{card.health.lastLatencyMs !== null ? `${card.health.lastLatencyMs}ms` : '—'}</span>
              </div>
              {card.health.lastError && (
                <p className="text-[10px] aveylo-status-err leading-snug">{card.health.lastError}</p>
              )}
            </div>
          );
        })}
      </div>

      {/* 1. Primary Voice Engine: Google Gemini TTS */}
      <section className={`${MOSHI_GLASS_PANEL} p-5 space-y-4`}>
        <div className="flex items-center justify-between gap-2 border-b border-[var(--moshi-divider)] pb-2.5">
          <div className="flex items-center gap-2">
            <Volume2 className="w-4 h-4 text-[var(--moshi-accent)]" />
            <h2 className="text-xs font-mono tracking-[0.18em] uppercase text-[var(--moshi-accent)]">
              1 · Gemini Voice Engine (Primary Speaking Voice)
            </h2>
          </div>
          <span className="text-[10px] font-mono text-[var(--moshi-muted)] uppercase">
            {voiceCred.source === 'env' ? 'ENV KEY' : voiceCred.source === 'vault' ? 'VAULT KEY' : 'NO KEY'}
          </span>
        </div>

        <p className="text-[11px] text-[var(--moshi-muted)]">
          Speaks responses generated by Grok or your selected backup brain using Google Gemini TTS. Gemini Live native audio remains available independently when active.
        </p>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div>
            <label className="block text-[10px] font-mono uppercase tracking-[0.14em] text-[var(--moshi-muted)] mb-1">
              TTS Voice Profile
            </label>
            <select
              value={voiceCfg.voiceName || defaultVoice}
              onChange={(e) => void updateSlotConfig('gemini_voice', { voiceName: e.target.value })}
              className="moshi-glass-input w-full min-h-[42px] px-3 rounded-xl text-xs text-[var(--moshi-text)]"
            >
              {VOICE_OPTIONS.map((v) => (
                <option key={v.value} value={v.value}>
                  {v.label} ({v.tone})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[10px] font-mono uppercase tracking-[0.14em] text-[var(--moshi-muted)] mb-1">
              Gemini TTS Model
            </label>
            <select
              value={voiceCfg.voiceModel || 'gemini-3.8-flash-lite-tts'}
              onChange={(e) =>
                void updateSlotConfig('gemini_voice', {
                  voiceModel: e.target.value as 'gemini-3.8-flash-lite-tts' | 'gemini-3.8-flash-tts',
                })
              }
              className="moshi-glass-input w-full min-h-[42px] px-3 rounded-xl text-xs text-[var(--moshi-text)]"
            >
              <option value="gemini-3.8-flash-lite-tts">gemini-3.8-flash-lite-tts (Fast Default)</option>
              <option value="gemini-3.8-flash-tts">gemini-3.8-flash-tts (Expressive)</option>
            </select>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-2">
          <input
            type="password"
            autoComplete="off"
            value={keyInputs.gemini_voice}
            onChange={(e) => setKeyInputs((p) => ({ ...p, gemini_voice: e.target.value }))}
            placeholder={voiceCred.maskedKey ? `Saved (${voiceCred.maskedKey}) — paste to replace` : 'Paste Gemini API key (write-only)'}
            className="moshi-glass-input flex-1 min-h-[42px] px-3.5 rounded-xl text-xs text-[var(--moshi-text)]"
          />
          <button
            type="button"
            disabled={busySlot === 'save-gemini_voice'}
            onClick={() => void saveCredential('gemini_voice', 'gemini')}
            className="moshi-primary-cta min-h-[42px] px-4 rounded-xl text-[11px] font-mono font-bold uppercase cursor-pointer"
          >
            Save Key
          </button>
          <button
            type="button"
            disabled={busySlot === 'clear-gemini_voice' || !voiceCred.configured}
            onClick={() => void clearCredential('gemini_voice')}
            className={`${MOSHI_GLASS_SUBTLE} min-h-[42px] px-3 rounded-xl text-[#DC2626] disabled:opacity-40 cursor-pointer`}
            aria-label="Clear Gemini Voice key"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>

        <div className="flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            value={voiceTestPhrase}
            onChange={(e) => setVoiceTestPhrase(e.target.value)}
            aria-label="Voice test phrase"
            className="moshi-glass-input flex-1 min-h-[40px] px-3 rounded-xl text-xs text-[var(--moshi-text)]"
          />
          <button
            type="button"
            disabled={busySlot === 'test-gemini_voice'}
            onClick={() => void testSlot('gemini_voice')}
            className="moshi-glass-accent min-h-[40px] px-4 rounded-xl text-[11px] font-mono uppercase cursor-pointer whitespace-nowrap"
          >
            {busySlot === 'test-gemini_voice' ? 'Testing…' : 'Test Voice'}
          </button>
        </div>
      </section>

      {/* 2. Primary AI Brain (Default: xAI Grok) */}
      <section className={`${MOSHI_GLASS_PANEL} p-5 space-y-4`}>
        <div className="flex items-center justify-between gap-2 border-b border-[var(--moshi-divider)] pb-2.5">
          <div className="flex items-center gap-2">
            <Zap className="w-4 h-4 text-[var(--moshi-accent)]" />
            <h2 className="text-xs font-mono tracking-[0.18em] uppercase text-[var(--moshi-accent)]">
              2 · Primary Intelligence Brain (Default: xAI Grok)
            </h2>
          </div>
          <span className="text-[10px] font-mono text-[var(--moshi-muted)] uppercase">
            {primaryCred.configured ? primaryCred.maskedKey : 'NOT CONFIGURED'}
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div>
            <label className="block text-[10px] font-mono uppercase tracking-[0.14em] text-[var(--moshi-muted)] mb-1">
              Primary Provider
            </label>
            <select
              value={primaryCfg.providerId}
              onChange={(e) => void updateSlotConfig('primary_brain', { providerId: e.target.value })}
              className="moshi-glass-input w-full min-h-[42px] px-3 rounded-xl text-xs text-[var(--moshi-text)]"
            >
              {brainCatalog.filter((p) => !p.requiresCustomUrl).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.displayName}
                </option>
              ))}
            </select>
          </div>
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-[10px] font-mono uppercase tracking-[0.14em] text-[var(--moshi-muted)]">
                Model
              </label>
              <button
                type="button"
                onClick={() => void loadModelsForSlot('primary_brain', primaryCfg.providerId)}
                className="text-[10px] font-mono text-[var(--moshi-accent)] hover:underline cursor-pointer"
              >
                Fetch Models
              </button>
            </div>
            <input
              list="primary-models-list"
              value={primaryCfg.model}
              onChange={(e) => void updateSlotConfig('primary_brain', { model: e.target.value })}
              className="moshi-glass-input w-full min-h-[42px] px-3 rounded-xl text-xs text-[var(--moshi-text)]"
            />
            <datalist id="primary-models-list">
              {getModels('primary_brain', primaryCfg.providerId).map((m) => (
                <option key={m} value={m} />
              ))}
            </datalist>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-2">
          <input
            type="password"
            autoComplete="off"
            value={keyInputs.primary_brain}
            onChange={(e) => setKeyInputs((p) => ({ ...p, primary_brain: e.target.value }))}
            placeholder={
              primaryCred.maskedKey
                ? `Saved (${primaryCred.maskedKey}) — paste to replace`
                : `Paste ${getProviderName(primaryCfg.providerId)} API key`
            }
            className="moshi-glass-input flex-1 min-h-[42px] px-3.5 rounded-xl text-xs text-[var(--moshi-text)]"
          />
          <button
            type="button"
            disabled={busySlot === 'save-primary_brain'}
            onClick={() => void saveCredential('primary_brain', primaryCfg.providerId)}
            className="moshi-primary-cta min-h-[42px] px-4 rounded-xl text-[11px] font-mono font-bold uppercase cursor-pointer"
          >
            Save Key
          </button>
          <button
            type="button"
            disabled={busySlot === 'test-primary_brain'}
            onClick={() => void testSlot('primary_brain')}
            className="moshi-glass-accent min-h-[42px] px-3.5 rounded-xl text-[11px] font-mono uppercase cursor-pointer whitespace-nowrap"
          >
            {busySlot === 'test-primary_brain' ? 'Testing…' : 'Test Primary'}
          </button>
          <button
            type="button"
            disabled={busySlot === 'clear-primary_brain' || !primaryCred.configured}
            onClick={() => void clearCredential('primary_brain')}
            className={`${MOSHI_GLASS_SUBTLE} min-h-[42px] px-3 rounded-xl text-[#DC2626] disabled:opacity-40 cursor-pointer`}
            aria-label="Clear Primary Brain key"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      </section>

      {/* 3. Secondary Backup Brain (User-Selectable) */}
      <section className={`${MOSHI_GLASS_PANEL} p-5 space-y-4`}>
        <div className="flex items-center justify-between gap-2 border-b border-[var(--moshi-divider)] pb-2.5">
          <div className="flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-[var(--moshi-accent)]" />
            <h2 className="text-xs font-mono tracking-[0.18em] uppercase text-[var(--moshi-accent)]">
              3 · Secondary Backup Brain (Automatic Failover)
            </h2>
          </div>
          <span className="text-[10px] font-mono text-[var(--moshi-muted)] uppercase">
            {secondaryCred.configured ? secondaryCred.maskedKey : 'NOT CONFIGURED'}
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div>
            <label className="block text-[10px] font-mono uppercase tracking-[0.14em] text-[var(--moshi-muted)] mb-1">
              Backup Provider (xAI Grok ≠ Groq Cloud)
            </label>
            <select
              value={secondaryCfg.providerId}
              onChange={(e) => void updateSlotConfig('secondary_brain', { providerId: e.target.value })}
              className="moshi-glass-input w-full min-h-[42px] px-3 rounded-xl text-xs text-[var(--moshi-text)]"
            >
              {brainCatalog.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.displayName}
                </option>
              ))}
            </select>
          </div>
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-[10px] font-mono uppercase tracking-[0.14em] text-[var(--moshi-muted)]">
                Model
              </label>
              <button
                type="button"
                onClick={() => void loadModelsForSlot('secondary_brain', secondaryCfg.providerId)}
                className="text-[10px] font-mono text-[var(--moshi-accent)] hover:underline cursor-pointer"
              >
                Fetch Models
              </button>
            </div>
            <input
              list="secondary-models-list"
              value={secondaryCfg.model}
              onChange={(e) => void updateSlotConfig('secondary_brain', { model: e.target.value })}
              className="moshi-glass-input w-full min-h-[42px] px-3 rounded-xl text-xs text-[var(--moshi-text)]"
            />
            <datalist id="secondary-models-list">
              {getModels('secondary_brain', secondaryCfg.providerId).map((m) => (
                <option key={m} value={m} />
              ))}
            </datalist>
          </div>
        </div>

        {secondaryCfg.providerId === 'custom_openai_compat' && (
          <div className={`${MOSHI_GLASS_SUBTLE} p-3.5 rounded-xl space-y-2.5`}>
            <p className="text-[10px] font-mono uppercase tracking-[0.14em] text-[var(--moshi-accent)]">
              Custom OpenAI-Compatible HTTPS Endpoint
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <input
                type="text"
                value={customName}
                onChange={(e) => setCustomName(e.target.value)}
                placeholder="Display Name"
                className="moshi-glass-input min-h-[38px] px-3 rounded-xl text-xs text-[var(--moshi-text)]"
              />
              <input
                type="url"
                value={customUrl}
                onChange={(e) => setCustomUrl(e.target.value)}
                placeholder="https://api.example.com/v1"
                className="moshi-glass-input min-h-[38px] px-3 rounded-xl text-xs text-[var(--moshi-text)]"
              />
              <input
                type="text"
                value={customModel}
                onChange={(e) => setCustomModel(e.target.value)}
                placeholder="model-name"
                className="moshi-glass-input min-h-[38px] px-3 rounded-xl text-xs text-[var(--moshi-text)]"
              />
            </div>
            <button
              type="button"
              onClick={() =>
                void updateSlotConfig('secondary_brain', {
                  model: customModel.trim() || secondaryCfg.model,
                  customEndpoint: {
                    name: customName.trim() || 'Custom Provider',
                    baseUrl: customUrl.trim(),
                    model: customModel.trim(),
                    apiFormat: 'openai_chat_completions',
                  },
                })
              }
              className="moshi-glass-accent px-3.5 py-2 rounded-xl text-[10px] font-mono uppercase cursor-pointer"
            >
              Validate &amp; Save Custom Endpoint
            </button>
          </div>
        )}

        <div className="flex flex-col sm:flex-row gap-2">
          <input
            type="password"
            autoComplete="off"
            value={keyInputs.secondary_brain}
            onChange={(e) => setKeyInputs((p) => ({ ...p, secondary_brain: e.target.value }))}
            placeholder={
              secondaryCred.maskedKey
                ? `Saved (${secondaryCred.maskedKey}) — paste to replace`
                : `Paste ${getProviderName(secondaryCfg.providerId)} API key`
            }
            className="moshi-glass-input flex-1 min-h-[42px] px-3.5 rounded-xl text-xs text-[var(--moshi-text)]"
          />
          <button
            type="button"
            disabled={busySlot === 'save-secondary_brain'}
            onClick={() => void saveCredential('secondary_brain', secondaryCfg.providerId)}
            className="moshi-primary-cta min-h-[42px] px-4 rounded-xl text-[11px] font-mono font-bold uppercase cursor-pointer"
          >
            Save Key
          </button>
          <button
            type="button"
            disabled={busySlot === 'test-secondary_brain'}
            onClick={() => void testSlot('secondary_brain')}
            className="moshi-glass-accent min-h-[42px] px-3.5 rounded-xl text-[11px] font-mono uppercase cursor-pointer whitespace-nowrap"
          >
            {busySlot === 'test-secondary_brain' ? 'Testing…' : 'Test Backup'}
          </button>
          <button
            type="button"
            disabled={busySlot === 'clear-secondary_brain' || !secondaryCred.configured}
            onClick={() => void clearCredential('secondary_brain')}
            className={`${MOSHI_GLASS_SUBTLE} min-h-[42px] px-3 rounded-xl text-[#DC2626] disabled:opacity-40 cursor-pointer`}
            aria-label="Clear Secondary Brain key"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>

        {(canShareGeminiWithSecondary || canSharePrimaryWithSecondary) && (
          <div className="flex flex-wrap gap-2">
            {canShareGeminiWithSecondary && (
              <button
                type="button"
                onClick={() => void saveCredential('secondary_brain', 'gemini', 'gemini_voice')}
                className={`${MOSHI_GLASS_SUBTLE} px-3 py-1.5 rounded-xl text-[10px] font-mono text-[var(--moshi-accent)] cursor-pointer`}
              >
                Use same key as Gemini Voice Engine
              </button>
            )}
            {canSharePrimaryWithSecondary && (
              <button
                type="button"
                onClick={() => void saveCredential('secondary_brain', secondaryCfg.providerId, 'primary_brain')}
                className={`${MOSHI_GLASS_SUBTLE} px-3 py-1.5 rounded-xl text-[10px] font-mono text-[var(--moshi-accent)] cursor-pointer`}
              >
                Use same key as Primary Brain
              </button>
            )}
          </div>
        )}

        <div className="flex flex-wrap gap-2 pt-2 border-t border-[var(--moshi-divider)]">
          <button
            type="button"
            onClick={() => void runRouteControl('switch_backup')}
            className={`${MOSHI_GLASS_SUBTLE} px-3.5 py-2 rounded-xl text-[10px] font-mono uppercase text-[var(--moshi-text)] cursor-pointer`}
          >
            Set Backup as Active
          </button>
          <button
            type="button"
            onClick={() => void runRouteControl('restore_auto')}
            className={`${MOSHI_GLASS_SUBTLE} px-3.5 py-2 rounded-xl text-[10px] font-mono uppercase text-[var(--moshi-accent)] cursor-pointer`}
          >
            Restore Auto (Primary First)
          </button>
        </div>
      </section>

      {/* 4. Smart Failover Policy & Cross-Provider Consent */}
      <section className={`${MOSHI_GLASS_PANEL} p-5 space-y-3.5`}>
        <h2 className="text-xs font-mono tracking-[0.18em] uppercase text-[var(--moshi-accent)] border-b border-[var(--moshi-divider)] pb-2.5">
          4 · Smart Failover &amp; Auto-Recovery Policy
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
          {[
            { key: 'autoFailoverEnabled', label: 'Automatic Failover (Primary → Backup)' },
            { key: 'autoRecoverPrimary', label: 'Auto-Recover Primary After Cooldown' },
            { key: 'crossProviderConsent', label: 'Allow Context Transfer to Backup on Failover' },
            { key: 'voiceFallbackToSystemTts', label: 'Fallback to Device Voice if Gemini TTS Fails' },
          ].map((item) => {
            const k = item.key as keyof ProvidersStatus['config']['failover'];
            const on = Boolean(status.config.failover[k]);
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => void updateFailoverPolicy({ [k]: !on })}
                className={`min-h-[42px] px-3.5 rounded-xl flex items-center justify-between text-xs cursor-pointer ${
                  on ? 'moshi-glass-accent text-[var(--moshi-text)] font-medium' : `${MOSHI_GLASS_SUBTLE} text-[var(--moshi-muted)]`
                }`}
              >
                <span className="truncate">{item.label}</span>
                <span className="font-mono text-[10px] uppercase ml-2">{on ? 'ON' : 'OFF'}</span>
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2">
          <div className={`${MOSHI_GLASS_SUBTLE} p-3 rounded-xl text-center`}>
            <p className="text-[10px] font-mono uppercase text-[var(--moshi-muted)]">Routing</p>
            <p className="text-xs font-bold text-[var(--moshi-text)] mt-0.5 uppercase">
              {status.config.failover.routingMode.replace('_', ' ')}
            </p>
          </div>
          <div className={`${MOSHI_GLASS_SUBTLE} p-3 rounded-xl text-center`}>
            <p className="text-[10px] font-mono uppercase text-[var(--moshi-muted)]">Failovers</p>
            <p className="text-xs font-bold text-[var(--moshi-text)] mt-0.5 tabular-nums">{status.failoverCount}</p>
          </div>
          <div className={`${MOSHI_GLASS_SUBTLE} p-3 rounded-xl text-center`}>
            <p className="text-[10px] font-mono uppercase text-[var(--moshi-muted)]">Primary Reqs</p>
            <p className="text-xs font-bold text-[var(--moshi-text)] mt-0.5 tabular-nums">
              {primaryHealth.successfulRequests}/{primaryHealth.totalRequests}
            </p>
          </div>
          <div className={`${MOSHI_GLASS_SUBTLE} p-3 rounded-xl text-center`}>
            <p className="text-[10px] font-mono uppercase text-[var(--moshi-muted)]">Backup Reqs</p>
            <p className="text-xs font-bold text-[var(--moshi-text)] mt-0.5 tabular-nums">
              {secondaryHealth.successfulRequests}/{secondaryHealth.totalRequests}
            </p>
          </div>
        </div>

        {status.recentFailovers.length > 0 && (
          <div className="space-y-1.5 pt-2 border-t border-[var(--moshi-divider)]">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-mono uppercase text-[var(--moshi-muted)]">Recent Failover Events</span>
              <button
                type="button"
                onClick={() => void runRouteControl('clear_diagnostics')}
                className="text-[10px] font-mono text-[var(--moshi-accent)] hover:underline cursor-pointer"
              >
                Clear
              </button>
            </div>
            <div className="space-y-1 max-h-32 overflow-y-auto">
              {status.recentFailovers.slice().reverse().map((ev) => (
                <p key={ev.id} className="text-[11px] font-mono text-[var(--moshi-text-soft)]">
                  [{new Date(ev.timestamp).toLocaleTimeString()}] {ev.recovered ? 'RECOVERED' : 'FAILOVER'}: {ev.fromProvider} → {ev.toProvider} ({ev.reason})
                </p>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Privacy & Vault Info */}
      <div className={`${MOSHI_GLASS_SUBTLE} p-4 rounded-xl flex items-start gap-2.5 text-[11px] text-[var(--moshi-muted)] leading-relaxed`}>
        <ShieldCheck className="w-4 h-4 text-[var(--moshi-accent)] shrink-0 mt-0.5" />
        <div>
          <p className="font-semibold text-[var(--moshi-text-soft)]">
            Protected Credential Vault ({status.vaultPersistence === 'encrypted_file' ? 'Encrypted Server Storage' : 'Session Memory Vault'})
          </p>
          <p className="mt-0.5">
            API keys are write-only, never stored in browser storage, never included in exported presets or AI prompts, and cannot be viewed or set by voice.
            When failover occurs, only the conversation context needed for continuity is sent to your approved backup provider.
          </p>
        </div>
      </div>
    </div>
  );
};
