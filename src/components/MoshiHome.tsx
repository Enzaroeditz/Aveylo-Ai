import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  Keyboard,
  Mic,
  MicOff,
  Moon,
  Send,
  Square,
  Sun,
  X,
} from 'lucide-react';
import type { AutonomousAgentState } from '../bridge/moshiNativeBridge';
import {
  getAssistantStatePresentation,
  GEMINI_KEY_MISSING_MESSAGE,
  type AssistantState,
} from '../state/assistantStateManager';
import {
  getAssistantStatePresentation,
  GEMINI_KEY_MISSING_MESSAGE,
  type AssistantState,
} from '../state/assistantStateManager';
import {
  ACCENT_TONE_STYLES,
  hexToRgbTuple,
  REACTOR_STATE_META,
} from '../theme/moshiTheme';
import type {
  AccentTone,
  CharacterState,
  CharacterViewMode,
  ChatMessage,
  OrbIntensity,
  OutfitId,
  ReactorVisualState,
  VoiceName,
} from '../types/moshi';
import { MoshiOrbCore } from './MoshiOrbCore';
import { WaveformCanvas } from './WaveformCanvas';

interface MoshiHomeProps {
  characterState: CharacterState;
  amplitude: number;
  statusText: string;
  isActive: boolean;
  isMuted: boolean;
  isOnline: boolean;
  hasApiKey: boolean | null;
  liveSetupComplete?: boolean;
  assistantState?: AssistantState;
  micPermission: 'granted' | 'denied' | 'prompt' | 'unknown';
  isSleeping: boolean;
  reducedMotion: boolean;
  outfit: OutfitId;
  characterView: CharacterViewMode;
  accentTone: AccentTone;
  orbIntensity: OrbIntensity;
  voiceName: VoiceName;
  zenMode: boolean;
  volume: number;
  memoriesCount: number;
  messages: ChatMessage[];
  agentState?: AutonomousAgentState | null;
  settingsNotice?: string | null;
  onDismissSettingsNotice?: () => void;
  onToggleZenMode: () => void;
  onSelectAccentTone?: (tone: AccentTone) => void;
  onSelectOutfit: (outfit: OutfitId) => void;
  onSwitchCharacterView: (mode: CharacterViewMode) => void;
  onSetVolume: (volume: number) => void;
  onSendCommand: (text: string) => void;
  onToggleMic: () => void;
  onToggleMute: () => void;
  onInterrupt: () => void;
  onToggleSleep: () => void;
  onOpenChat: () => void;
  onOpenAutomation: () => void;
  onOpenConfigure?: () => void;
  onMicPointerDown: () => void;
  onMicPointerUp: () => void;
  onMicPointerCancel: () => void;
  onEnterUltronMode?: () => void;
  onEnterSentinelMode?: () => void;
}

function formatClock(d: Date): string {
  return d.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

export const MoshiHome: React.FC<MoshiHomeProps> = ({
  characterState,
  amplitude,
  statusText,
  isActive,
  isMuted,
  isOnline,
  hasApiKey,
  assistantState,
  isSleeping,
  reducedMotion,
  accentTone,
  orbIntensity,
  voiceName,
  zenMode,
  messages,
  agentState,
  settingsNotice,
  onDismissSettingsNotice,
  onToggleZenMode,
  onSendCommand,
  onToggleMic,
  onToggleMute,
  onInterrupt,
  onToggleSleep,
  onOpenChat,
  onOpenAutomation,
  onOpenConfigure,
  onMicPointerDown,
  onMicPointerUp,
  onMicPointerCancel,
  onEnterUltronMode,
  onEnterSentinelMode,
}) => {
  const [clock, setClock] = useState(() => formatClock(new Date()));
  const [showTextBar, setShowTextBar] = useState(false);
  const [quickText, setQuickText] = useState('');

  useEffect(() => {
    const id = window.setInterval(() => setClock(formatClock(new Date())), 1000);
    return () => window.clearInterval(id);
  }, []);

  const presentation = assistantState ? getAssistantStatePresentation(assistantState) : null;
  const isConfigRequired =
    assistantState === 'CONFIGURATION_REQUIRED' ||
    hasApiKey === false ||
    statusText.toLowerCase().includes('configure your gemini api key') ||
    statusText.toLowerCase().includes('backend server is not configured');
  const hasError =
    assistantState === 'ERROR' ||
    (!presentation && statusText.toLowerCase().startsWith('error:'));
  const reactorState: ReactorVisualState = agentState?.running
    ? 'EXECUTING'
    : presentation
      ? presentation.orbState === 'alert'
        ? 'ERROR'
        : presentation.orbState === 'listening'
          ? 'LISTENING'
          : presentation.orbState === 'speaking'
            ? 'SPEAKING'
            : presentation.orbState === 'thinking'
              ? 'THINKING'
              : 'IDLE'
      : isConfigRequired
        ? 'IDLE'
        : hasError
          ? 'ERROR'
          : characterState;

  const meta = REACTOR_STATE_META[reactorState];
  const stateLabel = presentation ? presentation.label : isConfigRequired ? 'SETUP REQUIRED' : meta.label;
  const displayStatusText = isConfigRequired ? GEMINI_KEY_MISSING_MESSAGE : statusText;
  const themeStyle = ACCENT_TONE_STYLES[accentTone] ?? ACCENT_TONE_STYLES.crimson;
  const waveRgb = hexToRgbTuple(
    reactorState === 'LISTENING' || reactorState === 'SPEAKING'
      ? themeStyle.energyHex
      : themeStyle.primaryHex
  );
  const latestMsg = messages.length > 0 ? messages[messages.length - 1] : undefined;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = quickText.trim();
    if (!clean) return;
    setQuickText('');
    setShowTextBar(false);
    onSendCommand(clean);
  };

  return (
    <div className="relative w-full min-h-[calc(100dvh-3.5rem)] flex flex-col justify-between overflow-x-hidden px-4 sm:px-6 lg:px-10 pt-2 pb-24 md:pb-6">
      {/* Top Smoked-Glass Chrome Bar (no backdrop-filter over active WebGL canvas) */}
      {!zenMode ? (
        <header className="relative z-20 flex items-center justify-between gap-2 moshi-glass-chrome rounded-2xl px-3 py-2 max-w-2xl w-full mx-auto overflow-hidden">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className="text-xs tracking-[0.2em] text-[var(--moshi-text)] whitespace-nowrap"
              style={{ fontFamily: 'var(--font-brand)' }}
            >
              AVEYLO
            </span>
            <span className="hidden sm:inline text-[var(--moshi-divider)]" aria-hidden="true">
              |
            </span>
            <span
              className="hidden sm:inline text-[11px] tabular-nums text-[var(--moshi-muted)]"
              style={{ fontFamily: 'var(--font-hud)' }}
            >
              {clock}
            </span>
            {(!isOnline || hasApiKey === false) && (
              <span className="hidden md:inline text-[10px] tracking-[0.12em] text-[var(--moshi-accent)] truncate">
                {!isOnline ? 'OFFLINE' : 'NOT CONFIGURED'}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {onEnterSentinelMode && (
              <button
                type="button"
                onClick={onEnterSentinelMode}
                className="min-h-[30px] px-2.5 rounded-xl bg-[#190408]/90 border border-[#FF2038]/55 hover:border-[#FF2038] flex items-center text-[10px] tracking-[0.12em] text-[#FF7B89] transition-colors cursor-pointer whitespace-nowrap"
                style={{ fontFamily: 'var(--font-hud)' }}
              >
                SENTINEL
              </button>
            )}
            {onEnterUltronMode && (
              <button
                type="button"
                onClick={onEnterUltronMode}
                className="min-h-[30px] px-2.5 rounded-xl bg-[#020508]/90 border border-[#00E5FF]/55 hover:border-[#00E5FF] flex items-center text-[10px] tracking-[0.12em] text-[#00E5FF] transition-colors cursor-pointer whitespace-nowrap"
                style={{ fontFamily: 'var(--font-hud)' }}
              >
                BEAST
              </button>
            )}

            <button
              type="button"
              onClick={onOpenAutomation}
              className="hidden sm:inline-flex min-h-[30px] px-2.5 rounded-xl bg-[var(--moshi-surface-tint)] border border-[var(--moshi-divider)] hover:border-[var(--moshi-accent)]/60 items-center gap-1 text-[10px] tracking-[0.12em] text-[var(--moshi-text)] transition-colors cursor-pointer whitespace-nowrap"
              style={{ fontFamily: 'var(--font-hud)' }}
            >
              <span className="text-[var(--moshi-muted)]">AGENT</span>
              <ArrowRight className="w-3 h-3 text-[var(--moshi-accent)]" />
            </button>

            <button
              type="button"
              onClick={onToggleZenMode}
              className="min-h-[30px] px-2.5 rounded-xl bg-[var(--moshi-surface-tint)] border border-[var(--moshi-divider)] hover:border-[var(--moshi-accent)]/45 text-[10px] tracking-[0.12em] text-[var(--moshi-muted)] hover:text-[var(--moshi-text)] transition-colors cursor-pointer hidden md:inline-flex items-center whitespace-nowrap"
              style={{ fontFamily: 'var(--font-hud)' }}
            >
              ZEN
            </button>
          </div>
        </header>
      ) : (
        <div className="relative z-20 flex justify-end">
          <button
            type="button"
            onClick={onToggleZenMode}
            className="min-h-[32px] px-3.5 rounded-xl moshi-glass-chrome text-[10px] tracking-[0.18em] text-[var(--moshi-muted)] hover:text-[var(--moshi-text)] cursor-pointer"
          >
            EXIT ZEN
          </button>
        </div>
      )}

      {/* Voice Settings Confirmation Toast */}
      {settingsNotice && (
        <div
          role="status"
          aria-live="polite"
          className="relative z-30 self-center mt-2.5 max-w-lg w-full moshi-glass-chrome border-[rgba(var(--moshi-accent-rgb),0.55)] rounded-xl px-4 py-2.5 flex items-center justify-between gap-3"
        >
          <p className="text-xs tracking-[0.04em] text-[var(--moshi-text)] leading-snug">
            {settingsNotice}
          </p>
          {onDismissSettingsNotice && (
            <button
              type="button"
              onClick={onDismissSettingsNotice}
              aria-label="Dismiss notification"
              className="text-[var(--moshi-muted)] hover:text-[var(--moshi-text)] cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}

      {/* Center Unobstructed 3D Liquid-Glass AI Energy Reactor */}
      <div className="relative z-10 flex-1 flex flex-col items-center justify-center my-1">
        <MoshiOrbCore
          state={reactorState}
          amplitude={amplitude}
          accentTone={accentTone}
          orbIntensity={orbIntensity}
          reducedMotion={reducedMotion}
          caption={agentState?.running ? agentState.caption : undefined}
          size={348}
          onClick={() => {
            if (isSleeping) onToggleSleep();
            else onToggleMic();
          }}
        />

        {!zenMode && (
          <div className="mt-2.5 flex flex-col items-center gap-1.5 max-w-md w-full px-2">
            <WaveformCanvas
              amplitude={
                isActive || reactorState === 'SPEAKING'
                  ? Math.max(0.14, amplitude)
                  : 0
              }
              active={
                !reducedMotion && (isActive || reactorState === 'SPEAKING')
              }
              width={220}
              height={24}
              accentRgb={waveRgb}
            />
            <p className="text-xs text-[var(--moshi-text-soft)] text-center tracking-wide leading-relaxed break-words">
              {displayStatusText}
            </p>
            {isConfigRequired && onOpenConfigure && (
              <button
                type="button"
                onClick={onOpenConfigure}
                className="mt-1 min-h-[36px] px-4 rounded-full border border-[rgba(var(--moshi-accent-rgb),0.55)] bg-[rgba(var(--moshi-accent-rgb),0.16)] hover:bg-[rgba(var(--moshi-accent-rgb),0.26)] text-[11px] tracking-[0.14em] uppercase text-[var(--moshi-text)] transition-colors cursor-pointer"
              >
                Open Settings
              </button>
            )}
            <p className="text-[10px] tracking-[0.18em] text-[var(--moshi-muted)]">
              {voiceName.toUpperCase()} · {orbIntensity.toUpperCase()} · DRAG TO SPIN 3D
            </p>
          </div>
        )}
      </div>

      {/* Bottom Smoked-Glass Voice Command Dock */}
      {!zenMode && (
        <div className="relative z-20 flex flex-col items-center gap-3 w-full max-w-md mx-auto">
          {/* Floating transcript preview strip */}
          {latestMsg && !showTextBar && (
            <button
              type="button"
              onClick={onOpenChat}
              className="w-full px-4 py-2.5 moshi-glass-chrome rounded-2xl hover:border-[rgba(var(--moshi-accent-rgb),0.5)] text-left flex items-start justify-between gap-3 transition-colors cursor-pointer"
            >
              <span className="text-xs text-[var(--moshi-text)] leading-snug line-clamp-2 break-words">
                <span className="text-[10px] tracking-[0.16em] text-[var(--moshi-accent)] mr-2 uppercase">
                  {latestMsg.isUser ? 'YOU' : 'AVEYLO'}
                </span>
                {latestMsg.text.includes('Backend server is not configured')
                  ? GEMINI_KEY_MISSING_MESSAGE
                  : latestMsg.text}
              </span>
              <ArrowRight className="w-3.5 h-3.5 text-[var(--moshi-muted)] shrink-0 mt-0.5" />
            </button>
          )}

          {/* Optional secondary text input drawer */}
          {showTextBar && (
            <form
              onSubmit={handleSubmit}
              className="w-full flex items-center gap-2 moshi-glass-chrome rounded-2xl px-2.5 py-2"
            >
              <label htmlFor="moshi-stage-command" className="sr-only">
                Type a message or voice setting command
              </label>
              <input
                id="moshi-stage-command"
                type="text"
                autoFocus
                value={quickText}
                onChange={(e) => setQuickText(e.target.value)}
                placeholder="Type command (e.g. pink petals theme, Ultron vibe)..."
                className="flex-1 min-w-0 min-h-[38px] px-2 bg-transparent text-xs text-[var(--moshi-text)] placeholder:text-[var(--moshi-subtle)] focus:outline-none"
              />
              <button
                type="submit"
                disabled={!quickText.trim()}
                aria-label="Send command"
                className="w-9 h-9 rounded-xl moshi-primary-cta disabled:opacity-35 flex items-center justify-center shrink-0 cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setShowTextBar(false)}
                aria-label="Close text input"
                className="w-9 h-9 rounded-xl text-[var(--moshi-muted)] hover:text-[var(--moshi-text)] flex items-center justify-center shrink-0 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </form>
          )}

          {/* Unified Frosted-Glass Primary Voice Control Cluster */}
          <div className="moshi-glass-chrome rounded-full px-4 py-2 flex items-center justify-center gap-3.5">
            {/* Sleep / Wake Toggle */}
            <button
              type="button"
              onClick={onToggleSleep}
              aria-label={isSleeping ? 'Wake reactor' : 'Enter dormant mode'}
              className="w-11 h-11 rounded-full bg-[var(--moshi-surface-tint)] border border-[var(--moshi-divider)] hover:border-[var(--moshi-accent)]/50 text-[var(--moshi-muted)] hover:text-[var(--moshi-text)] flex items-center justify-center transition-colors cursor-pointer"
            >
              {isSleeping ? (
                <Sun className="w-4 h-4 text-[var(--moshi-accent)]" />
              ) : (
                <Moon className="w-4 h-4" />
              )}
            </button>

            {isActive && (
              <button
                type="button"
                onClick={onToggleMute}
                aria-label={isMuted ? 'Unmute microphone' : 'Mute microphone'}
                className={`w-11 h-11 rounded-full border flex items-center justify-center transition-colors cursor-pointer ${
                  isMuted
                    ? 'bg-amber-500/20 border-amber-500/70 aveylo-status-warn'
                    : 'bg-[var(--moshi-surface-tint)] border-[var(--moshi-divider)] text-[var(--moshi-text)] hover:border-[var(--moshi-accent)]'
                }`}
              >
                {isMuted ? (
                  <MicOff className="w-4 h-4" />
                ) : (
                  <Mic className="w-4 h-4" />
                )}
              </button>
            )}

            {/* Dominant Luminous Liquid-Glass Voice Trigger */}
            <button
              type="button"
              onPointerDown={onMicPointerDown}
              onPointerUp={onMicPointerUp}
              onPointerCancel={onMicPointerCancel}
              onContextMenu={(e) => {
                e.preventDefault();
                onInterrupt();
              }}
              aria-label={isActive ? 'Stop listening' : 'Tap to speak'}
              className="w-[68px] h-[68px] rounded-full flex items-center justify-center transition-transform duration-150 active:scale-95 cursor-pointer text-white"
              style={{
                background: isActive
                  ? `radial-gradient(circle at 34% 26%, ${themeStyle.energyHex} 0%, ${themeStyle.primaryHex} 60%, ${themeStyle.secondaryHex} 100%)`
                  : `radial-gradient(circle at 34% 26%, ${themeStyle.energyHex}D8 0%, ${themeStyle.primaryHex}E8 62%, ${themeStyle.secondaryHex} 100%)`,
                border: '1.5px solid rgba(255,255,255,0.68)',
                boxShadow: isActive
                  ? `inset 0 2px 3px rgba(255,255,255,0.6), 0 0 42px ${themeStyle.primaryHex}99`
                  : `inset 0 2px 3px rgba(255,255,255,0.5), 0 12px 28px ${themeStyle.primaryHex}55`,
              }}
            >
              <Mic className="w-6 h-6" />
            </button>

            {isActive && (
              <button
                type="button"
                onClick={onInterrupt}
                aria-label="Interrupt Aveylo"
                className="w-11 h-11 rounded-full bg-[var(--moshi-surface-tint)] border border-[var(--moshi-divider)] text-[var(--moshi-text)] hover:border-[var(--moshi-accent)] hover:text-[var(--moshi-accent)] flex items-center justify-center transition-colors cursor-pointer"
              >
                <Square className="w-4 h-4 fill-current" />
              </button>
            )}

            {/* Optional Text Toggle */}
            <button
              type="button"
              onClick={() => setShowTextBar((v) => !v)}
              aria-label="Toggle text command bar"
              className={`w-11 h-11 rounded-full border flex items-center justify-center transition-colors cursor-pointer ${
                showTextBar
                  ? 'bg-[rgba(var(--moshi-accent-rgb),0.2)] border-[var(--moshi-accent)] text-[var(--moshi-text)]'
                  : 'bg-[var(--moshi-surface-tint)] border-[var(--moshi-divider)] text-[var(--moshi-muted)] hover:text-[var(--moshi-text)] hover:border-[var(--moshi-accent)]/45'
              }`}
            >
              <Keyboard className="w-4 h-4" />
            </button>
          </div>

          <p className="text-[10px] tracking-[0.2em] text-[var(--moshi-muted)] text-center uppercase">
            {stateLabel} · {isActive ? 'TAP TO STOP · HOLD TO INTERRUPT' : isConfigRequired ? 'CONFIGURE GEMINI KEY' : 'TAP TO SPEAK'}
          </p>
        </div>
      )}
    </div>
  );
};
