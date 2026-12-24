import React, { useEffect, useMemo, useState } from 'react';
import {
  Brain,
  CheckCircle2,
  Cpu,
  Globe,
  History,
  ListTodo,
  Loader2,
  OctagonX,
  Palette,
  Pause,
  Play,
  RotateCcw,
  Send,
  ShieldCheck,
  Smartphone,
  Trash2,
  XCircle,
} from 'lucide-react';
import {
  AGENT_DOMAINS,
  classifyGoalDomain,
  loadAgentHistory,
  loadProductivityItems,
  parseProductivityGoal,
  saveAgentHistory,
  saveProductivityItems,
  type AgentDomainId,
  type AgentRunStatus,
  type AgentTaskHistoryEntry,
  type AgentTimelineItem,
  type ProductivityItem,
} from '../agent/agentHub';
import {
  getNativeBridgeState,
  isAndroidNativeHost,
  openNativeAccessibilitySettings,
  openNativeOverlaySettings,
  type AutonomousAgentState,
} from '../bridge/moshiNativeBridge';
import { connectionManager } from '../services/connectionManager';
import { MOSHI_GLASS_PANEL, MOSHI_GLASS_SUBTLE } from '../theme/moshiTheme';

interface AutomationViewProps {
  agentState: AutonomousAgentState | null;
  onStartAgent: (goal: string) => void;
  onStopAgent: () => void;
  onConfirmAgentStep: (approved: boolean) => void;
  onRunCommand: (commandText: string) => void;
}

const DOMAIN_ICONS: Record<AgentDomainId, React.ComponentType<{ className?: string }>> = {
  device_control: Smartphone,
  communication: Send,
  productivity: ListTodo,
  research: Globe,
  memory: Brain,
  customization: Palette,
};

export const AutomationView: React.FC<AutomationViewProps> = ({
  agentState,
  onStartAgent,
  onStopAgent,
  onConfirmAgentStep,
  onRunCommand,
}) => {
  const isAndroid = useMemo(() => isAndroidNativeHost(), []);
  const nativeState = useMemo(() => getNativeBridgeState(), []);
  const [selectedDomain, setSelectedDomain] = useState<AgentDomainId>('device_control');
  const [goalInput, setGoalInput] = useState('');
  const [runStatus, setRunStatus] = useState<AgentRunStatus>('IDLE');
  const [activeGoal, setActiveGoal] = useState('');
  const [timeline, setTimeline] = useState<AgentTimelineItem[]>([]);
  const [planError, setPlanError] = useState('');
  const [history, setHistory] = useState<AgentTaskHistoryEntry[]>(() => loadAgentHistory());
  const [productivity, setProductivity] = useState<ProductivityItem[]>(() => loadProductivityItems());
  const [activeModelLabel, setActiveModelLabel] = useState('Groq → OpenRouter');

  useEffect(() => {
    const snap = connectionManager.getSnapshot();
    setActiveModelLabel(
      snap.subsystems.primaryBrain.status === 'READY' || snap.subsystems.primaryBrain.status === 'CONNECTED'
        ? snap.subsystems.primaryBrain.label
        : 'Local Rule Engine + Groq/OpenRouter'
    );
  }, []);

  const recordHistory = (domain: AgentDomainId, goal: string, status: AgentRunStatus, summary: string, stepsCount: number) => {
    setHistory((prev) => {
      const next: AgentTaskHistoryEntry[] = [
        { id: `hist-${Date.now()}`, domain, goal, status, summary, stepsCount, timestamp: Date.now() },
        ...prev,
      ].slice(0, 30);
      saveAgentHistory(next);
      return next;
    });
  };

  const executeGoal = async (goalRaw: string) => {
    const clean = goalRaw.trim();
    if (!clean) return;
    const domain = classifyGoalDomain(clean);
    setSelectedDomain(domain);
    setActiveGoal(clean);
    setPlanError('');
    setTimeline([]);
    setRunStatus('PLANNING');

    // 1. Personal Productivity Agent executes directly & persists locally
    if (domain === 'productivity') {
      const parsed = parseProductivityGoal(clean);
      const item: ProductivityItem = {
        id: `prod-${Date.now()}`,
        kind: parsed.kind,
        text: parsed.text,
        done: false,
        createdAt: Date.now(),
      };
      setProductivity((prev) => {
        const next = [item, ...prev].slice(0, 60);
        saveProductivityItems(next);
        return next;
      });
      setTimeline([
        {
          id: `t-${Date.now()}-1`,
          step: 1,
          caption: `SAVED ${parsed.kind.toUpperCase()}`,
          detail: `Stored locally: "${parsed.text}"`,
          status: 'ok',
          timestamp: Date.now(),
        },
      ]);
      setRunStatus('COMPLETED');
      recordHistory(domain, clean, 'COMPLETED', `Saved ${parsed.kind} locally`, 1);
      return;
    }

    // 2. App Customization & Memory Agents dispatch through real app command handler
    if (domain === 'customization' || domain === 'memory' || domain === 'communication') {
      onRunCommand(clean);
      setTimeline([
        {
          id: `t-${Date.now()}-1`,
          step: 1,
          caption: 'DISPATCHED TO AVEYLO',
          detail: `Routed "${clean}" to the ${AGENT_DOMAINS.find((d) => d.id === domain)?.title} module.`,
          status: 'ok',
          timestamp: Date.now(),
        },
      ]);
      setRunStatus('COMPLETED');
      recordHistory(domain, clean, 'COMPLETED', 'Dispatched to live app handler', 1);
      return;
    }

    // 3. Android native screen agent execution
    if (isAndroid && domain === 'device_control') {
      setRunStatus('RUNNING');
      onStartAgent(clean);
      recordHistory(domain, clean, 'RUNNING', 'Started on Android Accessibility Agent', 1);
      return;
    }

    // 4. Web / remote backend planner
    const planUrl = connectionManager.resolveApiUrl('/api/agent/plan');
    if (!planUrl) {
      setPlanError('Backend planner is not configured in standalone mode. Use quick local commands or add a Remote Backend URL in AI Engine Management.');
      setRunStatus('FAILED');
      recordHistory(domain, clean, 'FAILED', 'Standalone mode — backend planner unavailable', 0);
      return;
    }

    try {
      const resp = await fetch(planUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ goal: clean }),
      });
      const data = (await resp.json()) as {
        summary?: string;
        steps?: Array<{ step: number; caption: string; reason: string; requiresConfirmation?: boolean }>;
        error?: string;
      };
      if (!resp.ok) throw new Error(data.error || 'Could not generate task plan.');
      const steps = Array.isArray(data.steps) ? data.steps : [];
      setTimeline(
        steps.map((s) => ({
          id: `s-${s.step}-${Date.now()}`,
          step: s.step,
          caption: s.caption,
          detail: s.reason,
          status: s.requiresConfirmation ? 'pending' : 'ok',
          timestamp: Date.now(),
        }))
      );
      setRunStatus('COMPLETED');
      recordHistory(domain, clean, 'COMPLETED', data.summary || `Generated ${steps.length} steps`, steps.length);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to plan task.';
      setPlanError(msg);
      setRunStatus('FAILED');
      recordHistory(domain, clean, 'FAILED', msg, 0);
    }
  };

  const handleTogglePause = () => {
    setRunStatus((prev) => (prev === 'PAUSED' ? 'RUNNING' : 'PAUSED'));
  };

  const handleCancel = () => {
    if (agentState?.running) onStopAgent();
    setRunStatus('CANCELLED');
    if (activeGoal) recordHistory(selectedDomain, activeGoal, 'CANCELLED', 'Cancelled by user', timeline.length);
  };

  const handleRetry = () => {
    if (activeGoal) void executeGoal(activeGoal);
  };

  const toggleProdDone = (id: string) => {
    setProductivity((prev) => {
      const next = prev.map((it) => (it.id === id ? { ...it, done: !it.done } : it));
      saveProductivityItems(next);
      return next;
    });
  };

  const deleteProdItem = (id: string) => {
    setProductivity((prev) => {
      const next = prev.filter((it) => it.id !== id);
      saveProductivityItems(next);
      return next;
    });
  };

  const isRunning = Boolean(agentState?.running) || runStatus === 'PLANNING' || runStatus === 'RUNNING';
  const displayedStatus = agentState?.running
    ? agentState.caption || 'RUNNING'
    : runStatus;
  const progressPct = agentState?.running && agentState.maxSteps > 0
    ? Math.min(100, Math.round((agentState.step / agentState.maxSteps) * 100))
    : runStatus === 'COMPLETED'
      ? 100
      : runStatus === 'PLANNING' || runStatus === 'RUNNING'
        ? 45
        : 0;

  return (
    <div className="w-full max-w-5xl mx-auto px-4 sm:px-6 pt-4 pb-28 md:py-7 space-y-5">
      {/* Header */}
      <header className="moshi-glass-chrome rounded-2xl p-5 flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <p className="text-[10px] tracking-[0.22em] text-[var(--moshi-accent)] uppercase font-mono">
            AVEYLO · 6-MODULE AGENT COMMAND CENTER
          </p>
          <h1
            className="text-xl tracking-[0.06em] text-[var(--moshi-text)] mt-1"
            style={{ fontFamily: 'var(--font-brand)' }}
          >
            Autonomous Operations
          </h1>
          <p className="text-xs text-[var(--moshi-muted)] mt-0.5">
            Online Status: {navigator.onLine ? 'ONLINE' : 'OFFLINE'} · Active Brain: {activeModelLabel}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isRunning && (
            <button
              type="button"
              onClick={handleTogglePause}
              className={`${MOSHI_GLASS_SUBTLE} min-h-[36px] px-3 rounded-xl text-[10px] font-mono uppercase inline-flex items-center gap-1.5 text-[var(--moshi-text)] cursor-pointer`}
            >
              <Pause className="w-3.5 h-3.5" />
              <span>{runStatus === 'PAUSED' ? 'Resume' : 'Pause'}</span>
            </button>
          )}
          {(isRunning || runStatus === 'PAUSED') && (
            <button
              type="button"
              onClick={handleCancel}
              className="min-h-[36px] px-3.5 rounded-xl bg-[#DC2626]/20 border border-[#DC2626] text-[10px] font-mono uppercase text-[var(--moshi-text)] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <OctagonX className="w-3.5 h-3.5" />
              <span>Cancel</span>
            </button>
          )}
          {activeGoal && !isRunning && (
            <button
              type="button"
              onClick={handleRetry}
              className={`${MOSHI_GLASS_SUBTLE} min-h-[36px] px-3 rounded-xl text-[10px] font-mono uppercase inline-flex items-center gap-1.5 text-[var(--moshi-accent)] cursor-pointer`}
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Retry</span>
            </button>
          )}
        </div>
      </header>

      {/* 6 Functional Agent Domain Cards */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
        {AGENT_DOMAINS.map((domain) => {
          const Icon = DOMAIN_ICONS[domain.id];
          const selected = selectedDomain === domain.id;
          return (
            <button
              key={domain.id}
              type="button"
              onClick={() => {
                setSelectedDomain(domain.id);
                setGoalInput(domain.sampleGoal);
              }}
              className={`rounded-2xl p-4 text-left transition-colors cursor-pointer space-y-1.5 ${
                selected ? 'moshi-glass-accent' : MOSHI_GLASS_SUBTLE
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Icon className="w-4 h-4 text-[var(--moshi-accent)] shrink-0" />
                  <span className="text-xs font-bold text-[var(--moshi-text)]">{domain.title}</span>
                </div>
                <span className="text-[9px] font-mono uppercase text-emerald-400">READY</span>
              </div>
              <p className="text-[11px] text-[var(--moshi-muted)] leading-snug">{domain.subtitle}</p>
              {domain.requiresPermission && (
                <p className="text-[9px] font-mono uppercase text-[var(--moshi-subtle)]">{domain.requiresPermission}</p>
              )}
            </button>
          );
        })}
      </section>

      {/* Command Console & Progress */}
      <section className={`${MOSHI_GLASS_PANEL} p-5 space-y-4`}>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className={`${MOSHI_GLASS_SUBTLE} rounded-xl px-4 py-3`}>
            <p className="text-[10px] font-mono uppercase text-[var(--moshi-muted)]">STATUS</p>
            <p className="text-xs font-mono text-[var(--moshi-accent)] mt-1 flex items-center gap-1.5 uppercase">
              <Cpu className="w-3.5 h-3.5" />
              <span className="truncate">{displayedStatus}</span>
            </p>
          </div>
          <div className={`${MOSHI_GLASS_SUBTLE} rounded-xl px-4 py-3`}>
            <p className="text-[10px] font-mono uppercase text-[var(--moshi-muted)]">ACTIVE MODULE</p>
            <p className="text-xs text-[var(--moshi-text)] mt-1 font-semibold">
              {AGENT_DOMAINS.find((d) => d.id === selectedDomain)?.title}
            </p>
          </div>
          <div className={`${MOSHI_GLASS_SUBTLE} rounded-xl px-4 py-3`}>
            <p className="text-[10px] font-mono uppercase text-[var(--moshi-muted)]">PROGRESS</p>
            <div className="flex items-center gap-2 mt-1.5">
              <div className="flex-1 h-1.5 rounded-full bg-[var(--moshi-divider)] overflow-hidden">
                <div
                  className="h-full rounded-full bg-[var(--moshi-accent)] transition-all duration-300"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
              <span className="text-[11px] font-mono tabular-nums text-[var(--moshi-text-soft)]">{progressPct}%</span>
            </div>
          </div>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void executeGoal(goalInput);
          }}
          className="flex flex-col sm:flex-row gap-2.5"
        >
          <input
            type="text"
            value={goalInput}
            onChange={(e) => setGoalInput(e.target.value)}
            placeholder="Give Aveylo an objective (e.g. Remind me to drink water, Switch theme to Titanium Mono)..."
            className="moshi-glass-input flex-1 min-h-[44px] px-4 rounded-xl text-sm text-[var(--moshi-text)]"
          />
          <button
            type="submit"
            disabled={!goalInput.trim() || runStatus === 'PLANNING'}
            className="moshi-primary-cta min-h-[44px] px-6 rounded-xl text-xs font-mono uppercase tracking-[0.14em] disabled:opacity-40 inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            {runStatus === 'PLANNING' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-3.5 h-3.5 fill-current" />}
            <span>Execute</span>
          </button>
        </form>

        {/* Pending Confirmation Gate */}
        {agentState?.awaitingConfirmation && (
          <div className="rounded-xl bg-[rgba(var(--moshi-accent-rgb),0.14)] border border-[rgba(var(--moshi-accent-rgb),0.5)] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <p className="text-[10px] font-mono uppercase text-[var(--moshi-accent)]">CONFIRMATION REQUIRED</p>
              <p className="text-sm text-[var(--moshi-text)]">
                Approve action on <strong>&ldquo;{agentState.pendingLabel}&rdquo;</strong>?
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onConfirmAgentStep(true)}
                className="moshi-primary-cta min-h-[38px] px-4 rounded-xl text-[11px] font-mono uppercase cursor-pointer"
              >
                Approve
              </button>
              <button
                type="button"
                onClick={() => onConfirmAgentStep(false)}
                className={`${MOSHI_GLASS_SUBTLE} min-h-[38px] px-4 rounded-xl text-[11px] font-mono uppercase cursor-pointer`}
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {planError && (
          <p className="text-xs aveylo-notice-err rounded-xl border px-4 py-3">{planError}</p>
        )}

        {/* Step Timeline */}
        {(timeline.length > 0 || (agentState && agentState.steps.length > 0)) && (
          <div className={`${MOSHI_GLASS_SUBTLE} rounded-xl p-4 space-y-2`}>
            <p className="text-[10px] font-mono uppercase tracking-[0.16em] text-[var(--moshi-muted)] border-b border-[var(--moshi-divider)] pb-2">
              Step-by-Step Execution Timeline
            </p>
            <ul className="divide-y divide-[var(--moshi-divider)] max-h-52 overflow-y-auto">
              {(agentState && agentState.steps.length > 0
                ? agentState.steps.map((s) => ({
                    id: `${s.step}-${s.timestamp}`,
                    step: s.step,
                    caption: s.caption,
                    detail: s.message,
                    status: s.ok ? 'ok' : 'failed',
                  }))
                : timeline
              ).map((entry) => (
                <li key={entry.id} className="flex items-start gap-2.5 py-2 text-xs">
                  {entry.status === 'failed' ? (
                    <XCircle className="w-3.5 h-3.5 text-red-400 shrink-0 mt-0.5" />
                  ) : (
                    <CheckCircle2 className="w-3.5 h-3.5 text-[var(--moshi-accent)] shrink-0 mt-0.5" />
                  )}
                  <div>
                    <span className="text-[10px] font-mono uppercase text-[var(--moshi-accent)]">
                      {String(entry.step).padStart(2, '0')} · {entry.caption}
                    </span>
                    <p className="text-[var(--moshi-text-soft)]">{entry.detail}</p>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {/* Productivity Items + Permission Manager + History */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section className={`${MOSHI_GLASS_PANEL} p-5 space-y-3`}>
          <div className="flex items-center justify-between border-b border-[var(--moshi-divider)] pb-2">
            <h2 className="text-xs font-mono uppercase tracking-[0.16em] text-[var(--moshi-accent)]">
              Personal Productivity Queue
            </h2>
            <span className="text-[10px] font-mono text-[var(--moshi-muted)]">{productivity.length} items</span>
          </div>
          {productivity.length === 0 ? (
            <p className="text-xs text-[var(--moshi-muted)]">
              No reminders, tasks, alarms, or notes yet. Select Personal Productivity above to add one.
            </p>
          ) : (
            <ul className="space-y-2 max-h-56 overflow-y-auto">
              {productivity.map((item) => (
                <li key={item.id} className={`${MOSHI_GLASS_SUBTLE} rounded-xl px-3 py-2 flex items-center justify-between gap-2`}>
                  <button
                    type="button"
                    onClick={() => toggleProdDone(item.id)}
                    className="flex items-center gap-2 min-w-0 text-left cursor-pointer"
                  >
                    <CheckCircle2 className={`w-4 h-4 shrink-0 ${item.done ? 'text-emerald-400' : 'text-[var(--moshi-muted)]'}`} />
                    <div className="min-w-0">
                      <p className={`text-xs truncate ${item.done ? 'line-through text-[var(--moshi-muted)]' : 'text-[var(--moshi-text)]'}`}>
                        {item.text}
                      </p>
                      <span className="text-[9px] font-mono uppercase text-[var(--moshi-accent)]">{item.kind}</span>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteProdItem(item.id)}
                    aria-label="Delete item"
                    className="text-[var(--moshi-muted)] hover:text-red-400 cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className={`${MOSHI_GLASS_PANEL} p-5 space-y-3`}>
          <div className="flex items-center gap-2 border-b border-[var(--moshi-divider)] pb-2">
            <ShieldCheck className="w-4 h-4 text-[var(--moshi-accent)]" />
            <h2 className="text-xs font-mono uppercase tracking-[0.16em] text-[var(--moshi-accent)]">
              Permission Manager &amp; History
            </h2>
          </div>

          <div className="grid grid-cols-2 gap-2 text-[10px] font-mono">
            <div className={`${MOSHI_GLASS_SUBTLE} rounded-lg p-2.5 flex justify-between`}>
              <span className="text-[var(--moshi-muted)]">MIC</span>
              <span className={nativeState.permissions.recordAudio ? 'text-emerald-400' : 'text-[var(--moshi-text-soft)]'}>
                {isAndroid ? (nativeState.permissions.recordAudio ? 'GRANTED' : 'PROMPT') : 'BROWSER'}
              </span>
            </div>
            <div className={`${MOSHI_GLASS_SUBTLE} rounded-lg p-2.5 flex justify-between`}>
              <span className="text-[var(--moshi-muted)]">ACCESSIBILITY</span>
              <span className={nativeState.permissions.accessibilityConnected ? 'text-emerald-400' : 'text-[var(--moshi-text-soft)]'}>
                {isAndroid ? (nativeState.permissions.accessibilityConnected ? 'ACTIVE' : 'OFF') : 'APK ONLY'}
              </span>
            </div>
          </div>

          {isAndroid && (
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => openNativeAccessibilitySettings()}
                className={`${MOSHI_GLASS_SUBTLE} px-3 py-1.5 rounded-lg text-[10px] font-mono uppercase text-[var(--moshi-accent)] cursor-pointer`}
              >
                Open Accessibility
              </button>
              <button
                type="button"
                onClick={() => openNativeOverlaySettings()}
                className={`${MOSHI_GLASS_SUBTLE} px-3 py-1.5 rounded-lg text-[10px] font-mono uppercase text-[var(--moshi-accent)] cursor-pointer`}
              >
                Open Overlay
              </button>
            </div>
          )}

          <div className="pt-2 border-t border-[var(--moshi-divider)] space-y-1.5">
            <p className="text-[10px] font-mono uppercase text-[var(--moshi-muted)] flex items-center gap-1.5">
              <History className="w-3 h-3" />
              <span>Recent Task History ({history.length})</span>
            </p>
            {history.length === 0 ? (
              <p className="text-[11px] text-[var(--moshi-muted)]">No tasks executed yet.</p>
            ) : (
              <ul className="space-y-1 max-h-36 overflow-y-auto text-[11px]">
                {history.slice(0, 8).map((h) => (
                  <li key={h.id} className="flex items-center justify-between gap-2 text-[var(--moshi-text-soft)]">
                    <span className="truncate">{h.goal}</span>
                    <span className="text-[9px] font-mono uppercase text-[var(--moshi-accent)] shrink-0">{h.status}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
