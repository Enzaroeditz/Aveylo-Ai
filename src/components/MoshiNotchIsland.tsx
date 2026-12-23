import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Bell,
  Brain,
  Camera,
  ChevronUp,
  Eye,
  Flashlight,
  Home,
  Lock,
  MessageSquare,
  Mic,
  MicOff,
  Phone,
  Play,
  Send,
  Settings2,
  SlidersHorizontal,
  Smartphone,
  Square,
  Volume2,
  VolumeX,
  Wifi,
} from 'lucide-react';
import {
  isAndroidNativeHost,
  type AutonomousAgentState,
} from '../bridge/moshiNativeBridge';
import { CHARACTER_STATE_META } from '../theme/moshiTheme';
import {
  THEME_OPTIONS,
  type AccentTone,
  type CharacterState,
  type ChatMessage,
  type DeviceState,
  type MemoryEntry,
  type NavSection,
  type OutfitId,
} from '../types/moshi';
import { MoshiMiniOrb } from './MoshiMiniOrb';
import { WaveformCanvas } from './WaveformCanvas';

type NotchTab = 'assistant' | 'actions' | 'audio' | 'memory';

interface MoshiNotchIslandProps {
  characterState: CharacterState;
  amplitude: number;
  statusText: string;
  isActive: boolean;
  isMuted: boolean;
  isOnline: boolean;
  isSendingText: boolean;
  outfit: OutfitId;
  accentTone?: AccentTone;
  deviceState: DeviceState;
  messages: ChatMessage[];
  memories: MemoryEntry[];
  reducedMotion: boolean;
  resolvingConfirmationId?: string | null;
  agentState?: AutonomousAgentState | null;
  onStopAgent?: () => void;
  onConfirmAgentStep?: (approved: boolean) => void;
  onToggleMic: () => void;
  onToggleMute: () => void;
  onInterrupt: () => void;
  onSendCommand: (text: string) => void;
  onSetVolume: (volume: number) => void;
  onSelectAccentTone?: (tone: AccentTone) => void;
  onSelectOutfit: (outfit: OutfitId) => void;
  onConfirmTool: (confirmationId: string, approved: boolean) => void;
  onNavigate: (section: NavSection) => void;
}

const STATE_WAVE_RGB: Record<CharacterState, string> = {
  IDLE: '255, 48, 48',
  LISTENING: '255, 106, 53',
  THINKING: '255, 48, 48',
  SPEAKING: '255, 120, 73',
  SLEEPING: '90, 27, 30',
  OFFLINE: '255, 153, 51',
};

const QUICK_ACTIONS = [
  { label: 'YouTube', command: 'open YouTube', icon: Play, androidOnly: false },
  { label: 'Volume +', command: 'volume up', icon: Volume2, androidOnly: false },
  { label: 'Mute', command: 'mute phone', icon: VolumeX, androidOnly: true },
  { label: 'Torch', command: 'flashlight on', icon: Flashlight, androidOnly: true },
  { label: 'Wi-Fi', command: 'open wifi', icon: Wifi, androidOnly: true },
  { label: 'Call #1', command: 'call close friend', icon: Phone, androidOnly: false },
  { label: 'SMS Draft', command: 'sms close friend', icon: MessageSquare, androidOnly: false },
];

const ACCESSIBILITY_ACTIONS = [
  { label: 'Home', command: 'home jao', icon: Home },
  { label: 'Back', command: 'back jao', icon: ArrowLeft },
  { label: 'Alerts', command: 'notifications kholo', icon: Bell },
  { label: 'Panel', command: 'quick settings kholo', icon: Settings2 },
  { label: 'Shot', command: 'screenshot lo', icon: Camera },
  { label: 'Lock', command: 'lock screen', icon: Lock },
  { label: 'Read', command: 'read screen', icon: Eye },
  { label: 'Up', command: 'scroll up', icon: ArrowUp },
  { label: 'Down', command: 'scroll down', icon: ArrowDown },
];

function formatClock(now: Date): string {
  return now.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

export const MoshiNotchIsland: React.FC<MoshiNotchIslandProps> = ({
  characterState,
  amplitude,
  statusText,
  isActive,
  isMuted,
  isOnline,
  isSendingText,
  accentTone = 'crimson',
  deviceState,
  messages,
  memories,
  reducedMotion,
  resolvingConfirmationId,
  agentState,
  onStopAgent,
  onConfirmAgentStep,
  onToggleMic,
  onToggleMute,
  onInterrupt,
  onSendCommand,
  onSetVolume,
  onSelectAccentTone,
  onConfirmTool,
  onNavigate,
}) => {
  const [expanded, setExpanded] = useState(false);
  const [activeTab, setActiveTab] = useState<NotchTab>('assistant');
  const [clockText, setClockText] = useState(() => formatClock(new Date()));
  const [commandInput, setCommandInput] = useState('');
  const [memoryQuery, setMemoryQuery] = useState('');
  const [manualCollapsed, setManualCollapsed] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const isAndroid = useMemo(() => isAndroidNativeHost(), []);
  const meta = CHARACTER_STATE_META[characterState];
  const waveRgb = STATE_WAVE_RGB[characterState];
  const isBusy =
    characterState === 'LISTENING' ||
    characterState === 'THINKING' ||
    characterState === 'SPEAKING';

  const latestMessage =
    messages.length > 0 ? messages[messages.length - 1] : undefined;
  const pendingConfirmMessage = useMemo(
    () =>
      [...messages]
        .reverse()
        .find(
          (m) =>
            m.pendingConfirmation &&
            Boolean(m.pendingConfirmation.confirmationId) &&
            (!m.pendingConfirmation.status ||
              m.pendingConfirmation.status === 'pending')
        ),
    [messages]
  );

  useEffect(() => {
    const id = window.setInterval(
      () => setClockText(formatClock(new Date())),
      15000
    );
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (pendingConfirmMessage) {
      setExpanded(true);
      setActiveTab('assistant');
      setManualCollapsed(false);
      return;
    }
    if (isBusy && !manualCollapsed) {
      setExpanded(true);
      setActiveTab('assistant');
    } else if (!isBusy) {
      setManualCollapsed(false);
    }
  }, [isBusy, manualCollapsed, pendingConfirmMessage]);

  useEffect(() => {
    if (!expanded) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setExpanded(false);
        setManualCollapsed(true);
      }
    };
    const onPointerDown = (e: PointerEvent) => {
      if (
        containerRef.current &&
        e.target instanceof Node &&
        !containerRef.current.contains(e.target)
      ) {
        setExpanded(false);
        setManualCollapsed(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('pointerdown', onPointerDown);
    };
  }, [expanded]);

  const filteredMemories = useMemo(() => {
    const q = memoryQuery.trim().toLowerCase();
    const list = q
      ? memories.filter(
          (m) =>
            m.key.toLowerCase().includes(q) ||
            m.value.toLowerCase().includes(q) ||
            m.category.toLowerCase().includes(q)
        )
      : memories;
    return list.slice(0, 5);
  }, [memories, memoryQuery]);

  const availableQuickActions = useMemo(
    () => QUICK_ACTIONS.filter((a) => !a.androidOnly || isAndroid),
    [isAndroid]
  );

  const handleToggleOpen = () => {
    setExpanded((prev) => {
      const next = !prev;
      setManualCollapsed(!next);
      return next;
    });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = commandInput.trim();
    if (!clean || isSendingText) return;
    setCommandInput('');
    setActiveTab('assistant');
    onSendCommand(clean);
  };

  const handleRunAction = (command: string) => {
    setActiveTab('assistant');
    onSendCommand(command);
  };

  const pillCaption = agentState?.running
    ? agentState.caption
    : isBusy
      ? meta.label
      : !isOnline
        ? 'OFFLINE'
        : clockText;

  return (
    <div
      ref={containerRef}
      className="fixed left-1/2 -translate-x-1/2 z-50 flex flex-col items-center pointer-events-none"
      style={{ top: 'max(8px, env(safe-area-inset-top))' }}
    >
      {/* Compact Smoked-Glass Crimson Notch Pill */}
      <button
        type="button"
        onClick={handleToggleOpen}
        aria-expanded={expanded}
        aria-label={
          expanded ? 'Collapse AVEYLO Notch Island' : 'Expand AVEYLO Notch Island'
        }
        className={`pointer-events-auto moshi-glass-chrome h-9 min-w-[168px] max-w-[calc(100vw-24px)] px-2.5 rounded-full flex items-center justify-between gap-2.5 cursor-pointer transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--moshi-accent)] ${
          isBusy || agentState?.running
            ? 'border-[rgba(var(--moshi-accent-rgb),0.72)] shadow-[0_10px_32px_rgba(0,0,0,0.8),0_0_24px_rgba(var(--moshi-accent-rgb),0.28)]'
            : 'hover:border-[rgba(var(--moshi-accent-rgb),0.55)]'
        }`}
      >
        <span className="flex items-center gap-2 min-w-0">
          <MoshiMiniOrb
            state={characterState}
            amplitude={amplitude}
            accentTone={accentTone}
            size={22}
            reducedMotion={reducedMotion}
          />
          <span
            className={`text-[11px] tabular-nums tracking-[0.08em] whitespace-nowrap truncate ${
              isBusy ? meta.textClass : 'text-[var(--moshi-text)]'
            }`}
          >
            {pillCaption}
          </span>
        </span>

        <span className="shrink-0 flex items-center justify-end w-[46px] h-5">
          {!reducedMotion && (isBusy || isActive) ? (
            <WaveformCanvas
              amplitude={isBusy ? Math.max(0.18, amplitude) : 0.08}
              active={true}
              width={46}
              height={20}
              accentRgb={waveRgb}
            />
          ) : (
            <span className="flex items-center gap-[3px] pr-1" aria-hidden="true">
              <span className="w-[3px] h-1.5 bg-[var(--moshi-accent)]/45" />
              <span className="w-[3px] h-3 bg-[var(--moshi-accent)]/80" />
              <span className="w-[3px] h-2 bg-[var(--moshi-accent)]/60" />
              <span className="w-[3px] h-1.5 bg-[var(--moshi-accent)]/45" />
            </span>
          )}
        </span>
      </button>

      {/* Expanded Floating Tactical Notch Panel */}
      <div
        aria-hidden={!expanded}
        className={`mt-2 w-[356px] sm:w-[436px] max-w-[calc(100vw-24px)] origin-top transition-[transform,opacity] duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] ${
          expanded
            ? 'pointer-events-auto opacity-100 scale-100 translate-y-0'
            : 'pointer-events-none opacity-0 scale-95 -translate-y-2 h-0 overflow-hidden'
        }`}
      >
        <section
          aria-label="AVEYLO Notch Control Panel"
          className="moshi-glass rounded-3xl p-4 space-y-3.5 border-[rgba(var(--moshi-accent-rgb),0.28)]"
        >
          {/* Tabs */}
          <div className="flex items-center justify-between gap-2">
            <div
              role="tablist"
              aria-label="Notch views"
              className="moshi-glass-subtle flex items-center gap-1 p-1 rounded-full flex-1 min-w-0"
            >
              {(
                [
                  { id: 'assistant', label: 'CORE' },
                  { id: 'actions', label: 'OPS' },
                  { id: 'audio', label: 'AUDIO' },
                  { id: 'memory', label: 'MEM' },
                ] as const
              ).map((tab) => {
                const selected = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    onClick={() => setActiveTab(tab.id)}
                    className={`flex-1 min-h-[30px] px-2 rounded-full text-[10px] font-mono tracking-[0.14em] whitespace-nowrap transition-all cursor-pointer ${
                      selected
                        ? 'moshi-glass-accent text-[var(--moshi-text)] font-semibold'
                        : 'text-[var(--moshi-muted)] hover:text-[var(--moshi-text)] border border-transparent'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => {
                setExpanded(false);
                setManualCollapsed(true);
              }}
              aria-label="Collapse notch"
              className="moshi-glass-subtle w-9 h-9 rounded-full hover:border-[rgba(var(--moshi-accent-rgb),0.55)] text-[var(--moshi-muted)] hover:text-[var(--moshi-text)] flex items-center justify-center shrink-0 cursor-pointer transition-colors"
            >
              <ChevronUp className="w-4 h-4" />
            </button>
          </div>

          {/* Tab 1: Live Core & Commands */}
          {activeTab === 'assistant' && (
            <div className="space-y-3">
              <div className="flex items-center gap-3.5">
                <div className="moshi-glass-subtle w-14 h-14 rounded-2xl flex items-center justify-center shrink-0">
                  <MoshiMiniOrb
                    state={characterState}
                    amplitude={amplitude}
                    accentTone={accentTone}
                    size={42}
                    reducedMotion={reducedMotion}
                  />
                </div>

                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <p
                      className={`text-xs tracking-[0.12em] font-bold ${meta.textClass} truncate`}
                    >
                      AVEYLO · {meta.label}
                    </p>
                    <span className="text-[10px] tabular-nums text-[var(--moshi-subtle)] shrink-0">
                      {clockText}
                    </span>
                  </div>
                  <p className="text-xs text-[var(--moshi-muted)] truncate mt-0.5">
                    {isSendingText ? 'Processing request...' : statusText}
                  </p>
                  <div className="mt-1.5">
                    <WaveformCanvas
                      amplitude={isBusy ? Math.max(0.16, amplitude) : 0}
                      active={!reducedMotion && (isBusy || isActive)}
                      width={220}
                      height={22}
                      accentRgb={waveRgb}
                    />
                  </div>
                </div>
              </div>

              {/* Active Agent Banner */}
              {agentState?.running && (
                <div className="moshi-glass-accent rounded-2xl p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-mono uppercase tracking-[0.16em] text-[var(--moshi-text)] truncate">
                      {agentState.caption} · {agentState.step}/{agentState.maxSteps}
                    </span>
                    <button
                      type="button"
                      onClick={() => onStopAgent?.()}
                      className="px-2.5 py-1 rounded-full bg-[#DC2626]/20 border border-[#DC2626] text-[10px] font-mono uppercase text-[var(--moshi-text)] cursor-pointer shrink-0"
                    >
                      HALT
                    </button>
                  </div>
                  {agentState.awaitingConfirmation && (
                    <div className="space-y-2 pt-1.5 border-t border-[var(--moshi-divider)]">
                      <p className="text-xs text-[var(--moshi-accent)]">
                        Approve tap on &ldquo;{agentState.pendingLabel}&rdquo;?
                      </p>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onConfirmAgentStep?.(true)}
                          className="moshi-primary-cta flex-1 min-h-[34px] rounded-xl text-[11px] font-mono uppercase cursor-pointer"
                        >
                          Approve
                        </button>
                        <button
                          type="button"
                          onClick={() => onConfirmAgentStep?.(false)}
                          className="moshi-glass-subtle flex-1 min-h-[34px] rounded-xl text-[11px] font-mono uppercase text-[var(--moshi-muted)] cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Pending Confirmation or Latest Transcript */}
              {pendingConfirmMessage?.pendingConfirmation ? (
                <div className="moshi-glass-accent rounded-2xl p-3 space-y-2.5 border-[rgba(var(--moshi-energy-rgb),0.55)]">
                  <p className="text-xs text-[var(--moshi-text)] leading-relaxed">
                    {pendingConfirmMessage.pendingConfirmation.summary}
                  </p>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={
                        resolvingConfirmationId ===
                        pendingConfirmMessage.pendingConfirmation.confirmationId
                      }
                      onClick={() =>
                        onConfirmTool(
                          pendingConfirmMessage.pendingConfirmation!
                            .confirmationId,
                          true
                        )
                      }
                      className="moshi-primary-cta flex-1 min-h-[36px] rounded-xl text-[11px] font-mono font-bold uppercase hover:brightness-110 cursor-pointer disabled:opacity-45"
                    >
                      Approve
                    </button>
                    <button
                      type="button"
                      disabled={
                        resolvingConfirmationId ===
                        pendingConfirmMessage.pendingConfirmation.confirmationId
                      }
                      onClick={() =>
                        onConfirmTool(
                          pendingConfirmMessage.pendingConfirmation!
                            .confirmationId,
                          false
                        )
                      }
                      className="moshi-glass-subtle flex-1 min-h-[36px] rounded-xl text-[11px] font-mono uppercase text-[var(--moshi-muted)] hover:text-[var(--moshi-text)] cursor-pointer disabled:opacity-45"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <div className="moshi-glass-subtle rounded-2xl border-l-2 border-l-[var(--moshi-accent)] px-3.5 py-2.5">
                  <p className="text-[10px] tracking-[0.18em] uppercase text-[var(--moshi-accent)] mb-0.5">
                    {latestMessage
                      ? latestMessage.isUser
                        ? 'YOU'
                        : 'AVEYLO'
                      : 'COMMAND LINK'}
                  </p>
                  <p className="text-xs text-[var(--moshi-text-soft)] leading-relaxed line-clamp-3">
                    {latestMessage
                      ? latestMessage.text
                      : 'Speak or type a command — change voice, theme, volume, or control apps.'}
                  </p>
                </div>
              )}

              {/* Command Input */}
              <form onSubmit={handleSubmit} className="flex items-center gap-2">
                <input
                  ref={inputRef}
                  type="text"
                  value={commandInput}
                  onChange={(e) => setCommandInput(e.target.value)}
                  placeholder="Speak or enter command..."
                  aria-label="Ask AVEYLO or run a command"
                  className="moshi-glass-input flex-1 min-w-0 min-h-[40px] px-3.5 rounded-full text-xs text-[var(--moshi-text)] placeholder:text-[var(--moshi-subtle)]"
                />
                <button
                  type="submit"
                  disabled={!commandInput.trim() || isSendingText}
                  aria-label="Send command"
                  className="moshi-primary-cta w-[40px] h-[40px] rounded-full hover:brightness-110 disabled:opacity-35 flex items-center justify-center shrink-0 cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                </button>
              </form>

              {/* Controls */}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onToggleMic}
                  className={`flex-1 min-h-[40px] px-3 rounded-full text-[11px] font-mono uppercase tracking-[0.14em] flex items-center justify-center gap-2 transition-all cursor-pointer whitespace-nowrap ${
                    isActive
                      ? 'moshi-primary-cta'
                      : 'moshi-glass-subtle text-[var(--moshi-text)] hover:border-[rgba(var(--moshi-accent-rgb),0.55)]'
                  }`}
                >
                  <Mic className="w-3.5 h-3.5" />
                  <span>{isActive ? 'Stop' : 'Speak'}</span>
                </button>

                {isActive && (
                  <>
                    <button
                      type="button"
                      onClick={onToggleMute}
                      aria-label={isMuted ? 'Unmute microphone' : 'Mute microphone'}
                      className={`w-[40px] h-[40px] rounded-full flex items-center justify-center shrink-0 cursor-pointer transition-all ${
                        isMuted
                          ? 'bg-amber-500/20 border border-amber-500/70 text-amber-600 dark:text-amber-300'
                          : 'moshi-glass-subtle text-[var(--moshi-text)] hover:border-[rgba(var(--moshi-accent-rgb),0.55)]'
                      }`}
                    >
                      {isMuted ? (
                        <MicOff className="w-3.5 h-3.5" />
                      ) : (
                        <Mic className="w-3.5 h-3.5" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={onInterrupt}
                      aria-label="Interrupt response"
                      className="moshi-glass-subtle w-[40px] h-[40px] rounded-full text-[var(--moshi-text)] hover:border-[rgba(var(--moshi-accent-rgb),0.55)] flex items-center justify-center shrink-0 cursor-pointer transition-colors"
                    >
                      <Square className="w-3.5 h-3.5 fill-current" />
                    </button>
                  </>
                )}

                <button
                  type="button"
                  onClick={() => {
                    onNavigate('CHAT');
                    setExpanded(false);
                    setManualCollapsed(true);
                  }}
                  className="moshi-glass-subtle min-h-[40px] px-3.5 rounded-full text-[10px] font-mono uppercase tracking-[0.12em] text-[var(--moshi-muted)] hover:text-[var(--moshi-text)] hover:border-[rgba(var(--moshi-accent-rgb),0.5)] transition-colors cursor-pointer whitespace-nowrap"
                >
                  Comms
                </button>
              </div>
            </div>
          )}

          {/* Tab 2: Quick Ops */}
          {activeTab === 'actions' && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {availableQuickActions.map((action) => {
                  const Icon = action.icon;
                  return (
                    <button
                      key={action.command}
                      type="button"
                      onClick={() => handleRunAction(action.command)}
                      className="moshi-glass-subtle min-h-[44px] px-3 py-2 rounded-xl hover:border-[rgba(var(--moshi-accent-rgb),0.55)] flex items-center gap-2 text-left text-xs text-[var(--moshi-text)] transition-all cursor-pointer"
                    >
                      <Icon className="w-3.5 h-3.5 text-[var(--moshi-accent)] shrink-0" />
                      <span className="truncate">{action.label}</span>
                    </button>
                  );
                })}
              </div>

              {isAndroid ? (
                <div className="space-y-2 pt-2 border-t border-[var(--moshi-divider)]">
                  <p className="text-[10px] font-mono uppercase tracking-[0.14em] text-[var(--moshi-muted)] flex items-center gap-1.5">
                    <Smartphone className="w-3.5 h-3.5 text-[var(--moshi-accent)]" />
                    <span>Android Controls</span>
                  </p>
                  <div className="grid grid-cols-3 gap-1.5">
                    {ACCESSIBILITY_ACTIONS.map((action) => {
                      const Icon = action.icon;
                      return (
                        <button
                          key={action.command}
                          type="button"
                          onClick={() => handleRunAction(action.command)}
                          className="moshi-glass-subtle min-h-[42px] px-2 rounded-xl hover:border-[rgba(var(--moshi-accent-rgb),0.55)] flex flex-col items-center justify-center gap-1 text-[10px] text-[var(--moshi-text-soft)] transition-all cursor-pointer"
                        >
                          <Icon className="w-3.5 h-3.5 text-[var(--moshi-accent)]" />
                          <span className="truncate max-w-full">
                            {action.label}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <p className="text-[11px] text-[var(--moshi-muted)] leading-relaxed pt-2 border-t border-[var(--moshi-divider)]">
                  Hardware toggles unlock automatically inside the Android APK.
                </p>
              )}

              <button
                type="button"
                onClick={() => {
                  onNavigate('AUTOMATION');
                  setExpanded(false);
                  setManualCollapsed(true);
                }}
                className="moshi-primary-cta w-full min-h-[38px] rounded-full text-[10px] font-mono uppercase tracking-[0.16em] hover:brightness-110 transition-all cursor-pointer"
              >
                Open Agent Console
              </button>
            </div>
          )}

          {/* Tab 3: Audio & Theme Switcher */}
          {activeTab === 'audio' && (
            <div className="space-y-3.5">
              <div className="moshi-glass-subtle rounded-2xl p-3 flex flex-col items-center gap-2">
                <div className="w-full flex items-center justify-between text-[10px] font-mono uppercase tracking-[0.16em]">
                  <span className="text-[var(--moshi-muted)] inline-flex items-center gap-1.5">
                    <SlidersHorizontal className="w-3.5 h-3.5 text-[var(--moshi-accent)]" />
                    <span>Signal Level</span>
                  </span>
                  <span className="tabular-nums text-[var(--moshi-accent)]">
                    {Math.round((isBusy ? amplitude : 0) * 100)}%
                  </span>
                </div>
                <WaveformCanvas
                  amplitude={isBusy ? Math.max(0.14, amplitude) : 0}
                  active={!reducedMotion && (isBusy || isActive)}
                  width={310}
                  height={40}
                  accentRgb={waveRgb}
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[10px] font-mono uppercase tracking-[0.16em]">
                  <label htmlFor="notch-volume" className="text-[var(--moshi-muted)]">
                    Output Volume
                  </label>
                  <span className="tabular-nums text-[var(--moshi-text)]">
                    {Math.round(deviceState.volume)}%
                  </span>
                </div>
                <input
                  id="notch-volume"
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={Math.round(deviceState.volume)}
                  onChange={(e) => onSetVolume(Number(e.target.value))}
                  className="moshi-slider w-full cursor-pointer"
                />
              </div>

              <div className="space-y-2 pt-2 border-t border-[var(--moshi-divider)]">
                <p className="text-[10px] font-mono uppercase tracking-[0.16em] text-[var(--moshi-muted)]">
                  Reactor Theme
                </p>
                <div className="grid grid-cols-2 gap-1.5">
                  {THEME_OPTIONS.map((item) => {
                    const selected = accentTone === item.value;
                    return (
                      <button
                        key={item.value}
                        type="button"
                        onClick={() => onSelectAccentTone?.(item.value)}
                        className={`min-h-[36px] px-2.5 rounded-xl text-[11px] flex items-center gap-2 transition-all cursor-pointer ${
                          selected
                            ? 'moshi-glass-accent text-[var(--moshi-text)] font-semibold'
                            : 'moshi-glass-subtle text-[var(--moshi-muted)] hover:text-[var(--moshi-text)]'
                        }`}
                      >
                        <span
                          className="w-2 h-2 rounded-full shrink-0 shadow-[0_0_8px_currentColor]"
                          style={{ backgroundColor: item.primaryHex, color: item.primaryHex }}
                        />
                        <span className="truncate">{item.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* Tab 4: Memory Snapshot */}
          {activeTab === 'memory' && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between text-[10px] font-mono uppercase tracking-[0.16em]">
                <span className="text-[var(--moshi-text-soft)] inline-flex items-center gap-1.5">
                  <Brain className="w-3.5 h-3.5 text-[var(--moshi-accent)]" />
                  <span>Memory Bank</span>
                </span>
                <span className="tabular-nums text-[var(--moshi-accent)]">
                  {memories.length}
                </span>
              </div>

              <input
                type="text"
                value={memoryQuery}
                onChange={(e) => setMemoryQuery(e.target.value)}
                placeholder="Filter memories..."
                aria-label="Filter memories"
                className="moshi-glass-input w-full min-h-[36px] px-3.5 rounded-full text-xs text-[var(--moshi-text)] placeholder:text-[var(--moshi-subtle)]"
              />

              {filteredMemories.length > 0 ? (
                <ul className="moshi-glass-subtle rounded-2xl divide-y divide-[var(--moshi-divider)] max-h-40 overflow-y-auto moshi-scroll">
                  {filteredMemories.map((entry) => (
                    <li key={entry.id} className="px-3.5 py-2 text-xs">
                      <p className="font-mono text-[var(--moshi-accent)] truncate">
                        {entry.key}
                      </p>
                      <p className="text-[var(--moshi-text-soft)] line-clamp-1 mt-0.5">
                        {entry.value}
                      </p>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-[var(--moshi-muted)] py-3 text-center">
                  {memories.length === 0
                    ? 'No memories saved yet.'
                    : 'No matching memories.'}
                </p>
              )}

              <button
                type="button"
                onClick={() => {
                  onNavigate('MEMORY');
                  setExpanded(false);
                  setManualCollapsed(true);
                }}
                className="moshi-primary-cta w-full min-h-[38px] rounded-full text-[10px] font-mono uppercase tracking-[0.16em] hover:brightness-110 transition-all cursor-pointer"
              >
                Manage Memory
              </button>
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
