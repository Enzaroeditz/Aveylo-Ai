import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Cpu,
  ExternalLink,
  Loader2,
  OctagonX,
  Play,
  ShieldCheck,
  Smartphone,
  XCircle,
} from 'lucide-react';
import {
  isAndroidNativeHost,
  openNativeAccessibilitySettings,
  type AutonomousAgentState,
} from '../bridge/moshiNativeBridge';
import { MOSHI_GLASS_PANEL } from '../theme/moshiTheme';

interface PlannedStep {
  step: number;
  caption: string;
  action: string;
  target?: string;
  text?: string;
  direction?: string;
  app?: string;
  reason: string;
  requiresConfirmation: boolean;
}

interface AutomationViewProps {
  agentState: AutonomousAgentState | null;
  onStartAgent: (goal: string) => void;
  onStopAgent: () => void;
  onConfirmAgentStep: (approved: boolean) => void;
  onRunCommand: (commandText: string) => void;
}

const SUPPORTED_WEB_COMMANDS = [
  {
    label: 'Open YouTube',
    command: 'open YouTube',
    note: 'Launch link in web preview / native app on Android',
  },
  {
    label: 'Call Prime Contact #1',
    command: 'call close friend',
    note: 'Resolves Prime Contact #1 with confirmation',
  },
  {
    label: 'SMS Prime Contact #1',
    command: 'sms close friend',
    note: 'Prepares sms: draft link for contact',
  },
  {
    label: 'Increase Voice Volume',
    command: 'volume up',
    note: 'Raises playback or Android media volume',
  },
];

const AGENT_PRESETS = [
  'Open Instagram and scroll down to browse',
  'Read what is on my current screen',
  'Open YouTube and search lo-fi music',
  'Open Settings and check notifications',
];

export const AutomationView: React.FC<AutomationViewProps> = ({
  agentState,
  onStartAgent,
  onStopAgent,
  onConfirmAgentStep,
  onRunCommand,
}) => {
  const isAndroid = useMemo(() => isAndroidNativeHost(), []);
  const [goalInput, setGoalInput] = useState('');
  const [planning, setPlanning] = useState(false);
  const [planError, setPlanError] = useState('');
  const [webPlanSummary, setWebPlanSummary] = useState('');
  const [webPlanSteps, setWebPlanSteps] = useState<PlannedStep[]>([]);

  const handlePlanOrRun = async (goalRaw: string) => {
    const clean = goalRaw.trim();
    if (!clean) return;
    setPlanError('');

    if (isAndroid) {
      onStartAgent(clean);
      return;
    }

    setPlanning(true);
    setWebPlanSummary('');
    setWebPlanSteps([]);
    try {
      const resp = await fetch('/api/agent/plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ goal: clean }),
      });
      const data = (await resp.json()) as {
        summary?: string;
        steps?: PlannedStep[];
        error?: string;
      };
      if (!resp.ok) {
        throw new Error(data.error || 'Could not generate task plan.');
      }
      setWebPlanSummary(data.summary || 'Step plan ready.');
      setWebPlanSteps(Array.isArray(data.steps) ? data.steps : []);
    } catch (err: unknown) {
      setPlanError(err instanceof Error ? err.message : 'Unable to plan task.');
    } finally {
      setPlanning(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void handlePlanOrRun(goalInput);
  };

  const activeCaption =
    agentState?.caption || (planning ? 'PLANNING STEPS' : 'STANDBY');
  const isRunning = Boolean(agentState?.running);
  const progressPct =
    agentState && agentState.maxSteps > 0
      ? Math.min(100, Math.round((agentState.step / agentState.maxSteps) * 100))
      : 0;

  return (
    <div className="w-full max-w-5xl mx-auto px-4 sm:px-6 pt-4 pb-28 md:py-7 space-y-5">
      <header className="moshi-glass-chrome rounded-2xl p-5 flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <p className="text-[10px] tracking-[0.22em] text-[var(--moshi-accent)] uppercase">
            AGENT COMMAND CENTER
          </p>
          <h1
            className="text-xl tracking-[0.06em] text-[var(--moshi-text)] mt-1"
            style={{ fontFamily: 'var(--font-brand)' }}
          >
            Autonomous Control
          </h1>
          <p className="text-xs text-[var(--moshi-muted)] mt-0.5">
            Bounded multi-step screen orchestration with live ticker &amp; tap approvals
          </p>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-auto">
          {isRunning && (
            <button
              type="button"
              onClick={onStopAgent}
              className="min-h-[38px] px-4 rounded-xl bg-[#DC2626]/20 border border-[#DC2626] text-[11px] tracking-[0.14em] uppercase text-[var(--moshi-text)] hover:bg-[#DC2626] hover:text-white inline-flex items-center gap-2 cursor-pointer transition-colors"
            >
              <OctagonX className="w-3.5 h-3.5" />
              <span className="tracking-[0.12em]">EMERGENCY HALT</span>
            </button>
          )}
          {isAndroid && (
            <button
              type="button"
              onClick={() => openNativeAccessibilitySettings()}
              className="min-h-[38px] px-3.5 rounded-xl moshi-glass-accent text-[11px] tracking-[0.14em] uppercase text-[var(--moshi-text)] inline-flex items-center gap-1.5 cursor-pointer transition-opacity hover:opacity-90"
            >
              <Smartphone className="w-3.5 h-3.5 text-[var(--moshi-accent)]" />
              <span>Accessibility</span>
            </button>
          )}
        </div>
      </header>

      {/* Main Agent Console */}
      <section className={`${MOSHI_GLASS_PANEL} p-5 sm:p-6 space-y-5`}>
        {/* Telemetry Readout */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="moshi-glass-subtle rounded-xl px-4 py-3">
            <p className="text-[10px] tracking-[0.18em] text-[var(--moshi-muted)] uppercase">
              AGENT STATE
            </p>
            <p className="text-xs tracking-[0.12em] text-[var(--moshi-accent)] mt-1 uppercase flex items-center gap-2">
              <Cpu className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{activeCaption}</span>
            </p>
          </div>
          <div className="moshi-glass-subtle rounded-xl px-4 py-3">
            <p className="text-[10px] tracking-[0.18em] text-[var(--moshi-muted)] uppercase">
              SCREEN MODE
            </p>
            <p className="text-xs text-[var(--moshi-text)] mt-1 uppercase">
              {isAndroid ? 'ANDROID ACCESSIBILITY' : 'WEB PLANNER PREVIEW'}
            </p>
          </div>
          <div className="moshi-glass-subtle rounded-xl px-4 py-3">
            <p className="text-[10px] tracking-[0.18em] text-[var(--moshi-muted)] uppercase">
              STEP PROGRESS
            </p>
            <div className="flex items-center gap-2.5 mt-1.5">
              <div className="flex-1 h-1.5 rounded-full bg-[var(--moshi-divider)] overflow-hidden">
                <div
                  className="h-full rounded-full bg-[var(--moshi-accent)] transition-all duration-300"
                  style={{ width: `${isRunning ? Math.max(8, progressPct) : 0}%` }}
                />
              </div>
              <span className="text-[11px] tabular-nums text-[var(--moshi-text-soft)]">
                {agentState ? `${agentState.step}/${agentState.maxSteps}` : '0/0'}
              </span>
            </div>
          </div>
        </div>

        {/* Goal Input */}
        <form onSubmit={handleSubmit} className="flex flex-col sm:flex-row gap-2.5">
          <input
            type="text"
            value={goalInput}
            onChange={(e) => setGoalInput(e.target.value)}
            placeholder="Command objective (e.g. Open YouTube and search lo-fi music)..."
            aria-label="Autonomous agent task goal"
            className="flex-1 min-w-0 min-h-[46px] px-4 rounded-xl moshi-glass-input text-sm text-[var(--moshi-text)] placeholder:text-[var(--moshi-subtle)]"
          />
          <button
            type="submit"
            disabled={!goalInput.trim() || planning || isRunning}
            className="moshi-primary-cta min-h-[46px] px-6 rounded-xl text-xs tracking-[0.16em] uppercase disabled:opacity-40 inline-flex items-center justify-center gap-2 cursor-pointer transition-opacity hover:brightness-110 whitespace-nowrap"
          >
            {planning ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Play className="w-3.5 h-3.5 fill-current" />
            )}
            <span>{isAndroid ? 'EXECUTE' : 'PLAN STEPS'}</span>
          </button>
        </form>

        {/* Presets */}
        <div className="flex flex-wrap gap-2">
          {AGENT_PRESETS.map((preset) => (
            <button
              key={preset}
              type="button"
              disabled={isRunning || planning}
              onClick={() => {
                setGoalInput(preset);
                void handlePlanOrRun(preset);
              }}
              className="px-3.5 py-2 rounded-xl moshi-glass-subtle hover:border-[rgba(var(--moshi-accent-rgb),0.5)] text-[11px] text-[var(--moshi-text-soft)] hover:text-[var(--moshi-text)] transition-colors cursor-pointer disabled:opacity-40"
            >
              {preset}
            </button>
          ))}
        </div>

        {/* Inline Sensitive Action Gate */}
        {agentState?.awaitingConfirmation && (
          <div className="rounded-xl bg-[rgba(var(--moshi-accent-rgb),0.12)] border border-[rgba(var(--moshi-accent-rgb),0.45)] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1">
              <p className="text-[10px] uppercase tracking-[0.2em] text-[var(--moshi-accent)]">
                TAP CONFIRMATION REQUIRED
              </p>
              <p className="text-sm text-[var(--moshi-text)]">
                Approve tap on{' '}
                <strong className="text-[var(--moshi-accent)]">
                  &ldquo;{agentState.pendingLabel}&rdquo;
                </strong>
                ?
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => onConfirmAgentStep(true)}
                className="moshi-primary-cta min-h-[40px] px-4 rounded-xl text-[11px] uppercase tracking-[0.14em] cursor-pointer"
              >
                Approve
              </button>
              <button
                type="button"
                onClick={() => onConfirmAgentStep(false)}
                className="min-h-[40px] px-4 rounded-xl bg-[var(--moshi-surface-tint)] border border-[var(--moshi-divider)] text-[11px] uppercase tracking-[0.14em] text-[var(--moshi-muted)] hover:text-[var(--moshi-text)] cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {/* Native Execution Timeline */}
        {agentState && agentState.steps.length > 0 && (
          <div className="moshi-glass-subtle rounded-xl p-4 space-y-2">
            <div className="flex items-center justify-between text-[10px] tracking-[0.18em] text-[var(--moshi-muted)] pb-2 border-b border-[var(--moshi-divider)] uppercase">
              <span>EXECUTION TIMELINE</span>
              <span className="tabular-nums text-[var(--moshi-accent)]">
                STEP {agentState.step}/{agentState.maxSteps}
              </span>
            </div>
            <ul className="divide-y divide-[var(--moshi-divider)] max-h-64 overflow-y-auto moshi-scroll pr-1">
              {agentState.steps.map((entry) => (
                <li
                  key={`${entry.step}-${entry.timestamp}`}
                  className="flex items-start gap-3 text-xs py-2.5"
                >
                  {entry.ok ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-[var(--moshi-accent)] shrink-0 mt-0.5" />
                  ) : (
                    <XCircle className="w-3.5 h-3.5 text-[#DC2626] shrink-0 mt-0.5" />
                  )}
                  <div className="min-w-0">
                    <span className="text-[10px] uppercase tracking-[0.14em] text-[var(--moshi-accent)]">
                      {String(entry.step).padStart(2, '0')} · {entry.caption}
                    </span>
                    <p className="text-[var(--moshi-text-soft)] mt-0.5">{entry.message}</p>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Web Preview Error */}
        {planError && (
          <p className="text-xs aveylo-notice-err rounded-xl border px-4 py-3">
            {planError}
          </p>
        )}

        {/* Web Planner Output */}
        {!isAndroid && webPlanSteps.length > 0 && (
          <div className="moshi-glass-subtle rounded-xl p-4 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[var(--moshi-divider)]">
              <p className="text-xs text-[var(--moshi-text)]">{webPlanSummary}</p>
              <span className="text-[10px] tabular-nums tracking-[0.16em] text-[var(--moshi-accent)] uppercase">
                {webPlanSteps.length} STEPS
              </span>
            </div>
            <ol className="divide-y divide-[var(--moshi-divider)]">
              {webPlanSteps.map((s) => (
                <li key={s.step} className="flex items-start gap-3 py-2.5 text-xs">
                  <span className="tabular-nums text-[var(--moshi-accent)] shrink-0">
                    {String(s.step).padStart(2, '0')}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[11px] uppercase tracking-[0.12em] text-[var(--moshi-text)]">
                        {s.caption}
                      </span>
                      {s.requiresConfirmation && (
                        <span className="text-[10px] uppercase text-[var(--moshi-accent)] tracking-[0.14em]">
                          CONFIRM
                        </span>
                      )}
                    </div>
                    <p className="text-[var(--moshi-muted)] mt-0.5">{s.reason}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        )}

        {/* Safety Policy Footer */}
        <div className="flex items-start gap-2.5 text-xs text-[var(--moshi-muted)] pt-3 border-t border-[var(--moshi-divider)]">
          <ShieldCheck className="w-4 h-4 text-[var(--moshi-accent)] shrink-0 mt-0.5" />
          <p className="leading-relaxed">
            {isAndroid
              ? 'Runs live across apps with bounded steps and floating Notch Island Halt/Approve controls. Password fields are always masked and sensitive actions (Send, Pay, Buy, Delete) always require explicit approval.'
              : 'Web preview generates the real multi-step execution plan via Gemini. Live tapping, typing, scrolling, and the glowing cursor across apps run inside the installed Android APK with Accessibility enabled.'}
          </p>
        </div>
      </section>

      {/* Quick Commands */}
      <section className={`${MOSHI_GLASS_PANEL} p-5 space-y-4`}>
        <div className="flex items-center justify-between gap-3 border-b border-[var(--moshi-divider)] pb-3">
          <div className="flex items-center gap-2.5">
            <ExternalLink className="w-4 h-4 text-[var(--moshi-accent)] shrink-0" />
            <h2 className="text-xs tracking-[0.18em] uppercase text-[var(--moshi-text)]">
              Direct Commands
            </h2>
          </div>
          <span className="text-[10px] tracking-[0.18em] text-[var(--moshi-accent)] uppercase">
            ARMED
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {SUPPORTED_WEB_COMMANDS.map((item) => (
            <button
              key={item.command}
              type="button"
              onClick={() => onRunCommand(item.command)}
              className="w-full min-h-[58px] px-4 py-3 rounded-xl moshi-glass-subtle hover:border-[rgba(var(--moshi-accent-rgb),0.55)] flex items-center justify-between gap-3 text-left transition-colors cursor-pointer"
            >
              <div className="min-w-0">
                <p className="text-xs font-semibold text-[var(--moshi-text)] truncate">
                  {item.label}
                </p>
                <p className="text-[11px] text-[var(--moshi-muted)] truncate mt-0.5">
                  {item.note}
                </p>
              </div>
              <Play className="w-3.5 h-3.5 text-[var(--moshi-accent)] shrink-0" />
            </button>
          ))}
        </div>
      </section>
    </div>
  );
};
