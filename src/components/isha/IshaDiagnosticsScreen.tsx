import React, { useEffect, useState } from 'react';
import { connectionManager } from '../../services/connectionManager';
import { Activity, RefreshCw } from 'lucide-react';
import type { IshaDiagnosticEvent, IshaLatencyMetrics } from '../../types/isha';

import type { SentinelStats } from '../../holograms/sentinel/SentinelTypes';

interface IshaDiagnosticsScreenProps {
  metrics: IshaLatencyMetrics;
  events: IshaDiagnosticEvent[];
  wakeWordSupported: boolean;
  encryptionLabel: string;
  sentinelStats?: SentinelStats | null;
  onClearEvents: () => void;
}

interface HealthResponse {
  ok: boolean;
  hasApiKey: boolean;
  model: string;
  reasoningModel: string;
  liveModel: string;
  supportedLanguages: string[];
}

export const IshaDiagnosticsScreen: React.FC<IshaDiagnosticsScreenProps> = ({
  metrics,
  events,
  wakeWordSupported,
  encryptionLabel,
  sentinelStats,
  onClearEvents,
}) => {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [healthError, setHealthError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);

  const checkHealth = async () => {
    setChecking(true);
    setHealthError(null);
    try {
      const healthUrl = connectionManager.resolveApiUrl('/api/health');
      if (!healthUrl) {
        setHealthError('Standalone Android mode (direct provider APIs active — no server required)');
        return;
      }
      const res = await fetch(healthUrl);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setHealth((await res.json()) as HealthResponse);
    } catch (err) {
      setHealthError(err instanceof Error ? err.message : 'Health check failed');
    } finally {
      setChecking(false);
    }
  };

  useEffect(() => {
    checkHealth();
  }, []);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3 sm:pr-12">
        <div>
          <p className="text-[10px] tracking-[0.22em] text-[var(--moshi-accent)] uppercase">
            SYSTEM TELEMETRY
          </p>
          <h1
            className="text-2xl sm:text-3xl tracking-[0.06em] text-[var(--moshi-text)] mt-1"
            style={{ fontFamily: 'var(--font-brand)' }}
          >
            Diagnostics
          </h1>
          <p className="text-xs text-[var(--moshi-muted)] mt-1">
            Actual measured voice latency, audio engine telemetry &amp; API event log
          </p>
        </div>

        <button
          type="button"
          onClick={checkHealth}
          disabled={checking}
          className="min-h-[42px] px-4 rounded-xl moshi-glass-subtle text-xs text-[var(--moshi-text)] hover:border-[rgba(var(--moshi-accent-rgb),0.55)] flex items-center gap-2 cursor-pointer self-start"
        >
          <RefreshCw className={`w-3.5 h-3.5 text-[var(--moshi-accent)] ${checking ? 'animate-spin' : ''}`} />
          <span>Check server</span>
        </button>
      </div>

      {/* Measured Voice Latency KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          { label: 'Last first audio', value: metrics.lastFirstAudioMs !== null ? `${metrics.lastFirstAudioMs} ms` : 'No call yet' },
          { label: 'Avg first audio', value: metrics.avgFirstAudioMs !== null ? `${metrics.avgFirstAudioMs} ms` : '—' },
          { label: 'Live WS connect', value: metrics.wsConnectMs !== null ? `${metrics.wsConnectMs} ms` : '—' },
          { label: 'Barge-ins / Reconnects', value: `${metrics.bargeInCount} / ${metrics.reconnectCount}` },
        ].map((stat) => (
          <div key={stat.label} className="moshi-glass-subtle rounded-2xl p-4">
            <div className="text-[10px] uppercase tracking-[0.14em] text-[var(--moshi-muted)]">{stat.label}</div>
            <div className="text-lg text-[var(--moshi-text)] tabular-nums mt-1">
              {stat.value}
            </div>
          </div>
        ))}
      </div>

      {/* Backend & Audio Pipeline Status */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section className="moshi-glass-subtle rounded-2xl p-5 space-y-2.5 text-sm">
          <div className="text-xs uppercase tracking-[0.16em] text-[var(--moshi-accent)] flex items-center gap-2 mb-1">
            <Activity className="w-4 h-4" />
            <span>Server &amp; AI Backend</span>
          </div>
          {healthError && <p className="text-xs aveylo-status-err">Error: {healthError}</p>}
          {health ? (
            <div className="space-y-1.5 text-xs text-[var(--moshi-text-soft)]">
              <div>Server: OK</div>
              <div>GEMINI_API_KEY: {health.hasApiKey ? 'Configured' : 'Missing'}</div>
              <div>Fast chat model: {health.model}</div>
              <div>Reasoning model: {health.reasoningModel}</div>
              <div>Live voice model: {health.liveModel}</div>
              <div>Languages: {health.supportedLanguages.join(', ')}</div>
            </div>
          ) : (
            !healthError && <p className="text-xs text-[var(--moshi-muted)]">Checking...</p>
          )}
        </section>

        <section className="moshi-glass-subtle rounded-2xl p-5 space-y-1.5 text-xs text-[var(--moshi-text-soft)]">
          <div className="text-xs uppercase tracking-[0.16em] text-[var(--moshi-accent)] mb-2">Audio Engine &amp; Browser</div>
          <div>Input sample rate: {metrics.inputSampleRate} Hz</div>
          <div>Output sample rate: {metrics.outputSampleRate} Hz</div>
          <div>Echo cancellation: {metrics.echoCancellation ? 'enabled' : 'not started'}</div>
          <div>Noise suppression: {metrics.noiseSuppression ? 'enabled' : 'not started'}</div>
          <div>Auto gain control: {metrics.autoGainControl ? 'enabled' : 'not started'}</div>
          <div>Wake Word API: {wakeWordSupported ? 'available' : 'unsupported'}</div>
          <div>Storage: {encryptionLabel}</div>
          <div>Fonts loaded: {typeof document !== 'undefined' && document.fonts ? document.fonts.size : '—'}</div>
          <div>Hologram WebGL: {sentinelStats ? `${sentinelStats.webglVersion} (${sentinelStats.bustMode})` : 'Idle / standby'}</div>
          <div>Hologram FPS: {sentinelStats?.fps ? `${sentinelStats.fps} FPS` : '—'}</div>
          <div>Particles: {sentinelStats ? sentinelStats.particleCount.toLocaleString() : '—'}</div>
        </section>
      </div>

      {/* Event Log */}
      <section className="moshi-glass-subtle rounded-2xl p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-xs uppercase tracking-[0.16em] text-[var(--moshi-accent)]">Session Event Log</h2>
          {events.length > 0 && (
            <button
              type="button"
              onClick={onClearEvents}
              className="text-xs text-[var(--moshi-muted)] hover:text-[var(--moshi-text)] cursor-pointer"
            >
              Clear log
            </button>
          )}
        </div>
        {events.length === 0 ? (
          <p className="text-xs text-[var(--moshi-muted)]">No events logged yet.</p>
        ) : (
          <div className="max-h-72 overflow-y-auto moshi-scroll space-y-1.5 text-xs">
            {events.map((ev) => (
              <div
                key={ev.id}
                className={`px-3 py-2 rounded-lg border ${
                  ev.level === 'error'
                    ? 'aveylo-notice-err'
                    : ev.level === 'warn'
                      ? 'bg-amber-500/10 border-amber-500/35 aveylo-status-warn'
                      : 'bg-[var(--moshi-surface-tint)] border-[var(--moshi-divider)] text-[var(--moshi-text-soft)]'
                }`}
              >
                <span className="text-[var(--moshi-subtle)] tabular-nums mr-2">
                  {new Date(ev.timestamp).toLocaleTimeString()}
                </span>
                <span className="text-[var(--moshi-accent)] mr-2">[{ev.source}{ev.code ? `:${ev.code}` : ''}]</span>
                <span>{ev.message}</span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
