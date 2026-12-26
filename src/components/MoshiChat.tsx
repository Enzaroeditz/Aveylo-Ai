import React from 'react';
import { Mic, MicOff, Send, Square } from 'lucide-react';
import {
  ACCENT_TONE_STYLES,
  CHARACTER_STATE_META,
  hexToRgbTuple,
  MOSHI_GLASS_PANEL,
} from '../theme/moshiTheme';
import type {
  AccentTone,
  CharacterState,
  ChatMessage,
  DeviceState,
} from '../types/moshi';
import { Wifi, WifiOff, AlertCircle, Settings } from 'lucide-react';
import {
  getAssistantStatePresentation,
  GEMINI_KEY_MISSING_MESSAGE,
  type AssistantState,
} from '../state/assistantStateManager';
import { Wifi, WifiOff, AlertCircle, Settings } from 'lucide-react';
import {
  getAssistantStatePresentation,
  GEMINI_KEY_MISSING_MESSAGE,
  type AssistantState,
} from '../state/assistantStateManager';
import { ChatFeed } from './ChatFeed';
import { WaveformCanvas } from './WaveformCanvas';

interface MoshiChatProps {
  characterState: CharacterState;
  amplitude: number;
  statusText: string;
  isActive: boolean;
  isMuted: boolean;
  isOnline: boolean;
  hasApiKey?: boolean | null;
  liveSetupComplete?: boolean;
  assistantState?: AssistantState;
  messages: ChatMessage[];
  textInput: string;
  isSendingText: boolean;
  deviceState: DeviceState;
  accentTone?: AccentTone;
  resolvingConfirmationId?: string | null;
  onConfirmTool?: (confirmationId: string, approved: boolean) => void;
  onOpenConfigure?: () => void;
  onTextChange: (val: string) => void;
  onSendText: (e: React.FormEvent) => void;
  onToggleMute: () => void;
  onInterrupt: () => void;
  onMicPointerDown: () => void;
  onMicPointerUp: () => void;
  onMicPointerCancel: () => void;
}

export const MoshiChat: React.FC<MoshiChatProps> = ({
  characterState,
  amplitude,
  statusText,
  isActive,
  isMuted,
  isOnline,
  hasApiKey,
  liveSetupComplete = false,
  assistantState,
  messages,
  textInput,
  isSendingText,
  deviceState,
  accentTone = 'crimson',
  resolvingConfirmationId,
  onConfirmTool,
  onOpenConfigure,
  onTextChange,
  onSendText,
  onToggleMute,
  onInterrupt,
  onMicPointerDown,
  onMicPointerUp,
  onMicPointerCancel,
}) => {
  const meta = CHARACTER_STATE_META[characterState];
  const theme = ACCENT_TONE_STYLES[accentTone] ?? ACCENT_TONE_STYLES.crimson;
  const waveRgb = hexToRgbTuple(
    characterState === 'LISTENING' || characterState === 'SPEAKING'
      ? theme.energyHex
      : theme.primaryHex
  );

  const presentation = assistantState ? getAssistantStatePresentation(assistantState) : null;
  const badgeText = presentation
    ? presentation.badgeText
    : !isOnline
      ? 'OFFLINE'
      : hasApiKey === false
        ? 'KEY NEEDED'
        : liveSetupComplete
          ? 'LIVE'
          : 'READY';
  const isVerifiedLive = presentation ? presentation.isLiveVerified : isOnline && liveSetupComplete;
  const isConfigRequired =
    assistantState === 'CONFIGURATION_REQUIRED' ||
    hasApiKey === false ||
    statusText.toLowerCase().includes('configure your gemini api key');

  return (
    <div
      className="w-full max-w-4xl mx-auto px-4 sm:px-6 pt-3 md:py-5 h-[calc(100dvh-3.5rem)] flex flex-col gap-3"
      style={{ paddingBottom: 'max(6.2rem, calc(env(safe-area-inset-bottom) + 5.2rem))' }}
    >
      {/* Smoked-Glass Header */}
      <header className="moshi-glass-chrome rounded-2xl px-4 py-3 flex items-center justify-between gap-4 shrink-0">
        <div className="min-w-0">
          <h1
            className="text-xs tracking-[0.22em] text-[var(--moshi-text)] uppercase"
            style={{ fontFamily: 'var(--font-brand)' }}
          >
            VOICE &amp; COMMS
          </h1>
          <p className="text-[11px] text-[var(--moshi-muted)] mt-0.5 break-words">
            <span className={`tracking-[0.14em] ${meta.textClass}`}>
              {presentation ? presentation.label : meta.label}
            </span>
            {!isConfigRequired && (
              <>
                <span className="mx-1.5 text-[var(--moshi-divider)]" aria-hidden="true">
                  /
                </span>
                <span>{statusText}</span>
              </>
            )}
          </p>
        </div>

        <span
          className={`inline-flex items-center gap-1.5 text-[10px] tracking-[0.16em] uppercase shrink-0 ${
            !isOnline || badgeText === 'ERROR' || badgeText === 'KEY NEEDED'
              ? 'aveylo-status-warn'
              : isVerifiedLive
                ? 'text-emerald-400'
                : 'text-[var(--moshi-accent)]'
          }`}
        >
          {!isOnline ? (
            <WifiOff className="w-3.5 h-3.5" />
          ) : badgeText === 'ERROR' || badgeText === 'KEY NEEDED' ? (
            <AlertCircle className="w-3.5 h-3.5" />
          ) : (
            <Wifi className="w-3.5 h-3.5" />
          )}
          <span>{badgeText}</span>
        </span>
      </header>

      {isConfigRequired && (
        <div className="shrink-0 moshi-glass-chrome border border-amber-500/45 rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-[var(--moshi-text)] leading-snug">
            {GEMINI_KEY_MISSING_MESSAGE}
          </p>
          {onOpenConfigure && (
            <button
              type="button"
              onClick={onOpenConfigure}
              className="inline-flex items-center gap-1.5 min-h-[34px] px-3.5 rounded-xl bg-amber-500/20 border border-amber-400/60 hover:bg-amber-500/30 text-[11px] tracking-[0.1em] uppercase text-[var(--moshi-text)] cursor-pointer shrink-0"
            >
              <Settings className="w-3.5 h-3.5" />
              <span>Open Settings</span>
            </button>
          )}
        </div>
      )}

      {/* Active simulated states strip */}
      {(deviceState.flashlightOn ||
        !deviceState.wifiOn ||
        deviceState.bluetoothOn ||
        deviceState.activeApp) && (
        <div className="flex flex-wrap items-center gap-3 text-[10px] tracking-[0.14em] uppercase text-[var(--moshi-muted)] shrink-0 px-1">
          {deviceState.activeApp && (
            <span className="text-[var(--moshi-text)]">APP: {deviceState.activeApp}</span>
          )}
          {deviceState.flashlightOn && <span>TORCH: ON (SIM)</span>}
          {!deviceState.wifiOn && <span>WI-FI: OFF (SIM)</span>}
          {deviceState.bluetoothOn && <span>BT: ON (SIM)</span>}
        </div>
      )}

      {/* Translucent Smoked-Glass Transcript Panel */}
      <div className={`${MOSHI_GLASS_PANEL} flex-1 min-h-0 p-3 sm:p-4 flex flex-col`}>
        <ChatFeed
          messages={messages}
          fillHeight
          onConfirmTool={onConfirmTool}
          resolvingConfirmationId={resolvingConfirmationId}
        />
      </div>

      {/* Floating Smoked-Glass Voice Control + Secondary Text Bar */}
      <div className="shrink-0 space-y-2.5">
        <div className="moshi-glass rounded-full px-4 py-2 flex items-center justify-center gap-3.5 max-w-md mx-auto w-full">
          {isActive && (
            <button
              type="button"
              onClick={onToggleMute}
              aria-label={isMuted ? 'Unmute microphone' : 'Mute microphone'}
              className={`w-10 h-10 rounded-full border flex items-center justify-center transition-colors cursor-pointer ${
                isMuted
                  ? 'bg-amber-500/20 border-amber-500/70 aveylo-status-warn'
                  : 'bg-[var(--moshi-surface-tint)] border-[var(--moshi-divider)] text-[var(--moshi-text)] hover:border-[var(--moshi-accent)]'
              }`}
            >
              {isMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            </button>
          )}

          <div className="hidden sm:flex items-center">
            <WaveformCanvas
              amplitude={isActive || characterState === 'SPEAKING' ? Math.max(0.12, amplitude) : 0}
              active={isActive || characterState === 'SPEAKING'}
              width={92}
              height={24}
              accentRgb={waveRgb}
            />
          </div>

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
            className="moshi-primary-cta w-14 h-14 rounded-full flex items-center justify-center transition-transform active:scale-95 hover:brightness-110 cursor-pointer shrink-0"
            style={
              isActive
                ? {
                    boxShadow: `inset 0 1.5px 0 rgba(255,255,255,0.6), 0 0 30px ${theme.primaryHex}88`,
                  }
                : undefined
            }
          >
            <Mic className="w-5 h-5" />
          </button>

          <div className="hidden sm:flex items-center">
            <WaveformCanvas
              amplitude={isActive || characterState === 'SPEAKING' ? Math.max(0.12, amplitude) : 0}
              active={isActive || characterState === 'SPEAKING'}
              width={92}
              height={24}
              accentRgb={waveRgb}
            />
          </div>

          {isActive && (
            <button
              type="button"
              onClick={onInterrupt}
              aria-label="Interrupt Aveylo"
              className="w-10 h-10 rounded-full bg-[var(--moshi-surface-tint)] border border-[var(--moshi-divider)] text-[var(--moshi-text)] hover:border-[var(--moshi-accent)] hover:text-[var(--moshi-accent)] flex items-center justify-center transition-colors cursor-pointer"
            >
              <Square className="w-3.5 h-3.5 fill-current" />
            </button>
          )}
        </div>

        {/* Secondary Text Input */}
        <form onSubmit={onSendText} className="moshi-glass rounded-2xl p-1.5 flex items-center gap-2">
          <input
            type="text"
            value={textInput}
            onChange={(e) => onTextChange(e.target.value)}
            placeholder="Ask Aveylo anything..."
            className="flex-1 min-w-0 min-h-[40px] px-3 bg-transparent text-xs text-[var(--moshi-text)] placeholder:text-[var(--moshi-subtle)] focus:outline-none"
          />
          <button
            type="submit"
            disabled={!textInput.trim() || isSendingText}
            aria-label="Send message"
            className="moshi-primary-cta min-w-[40px] min-h-[40px] rounded-xl disabled:opacity-35 flex items-center justify-center transition-opacity cursor-pointer shrink-0"
          >
            <Send className="w-4 h-4" />
          </button>
        </form>
      </div>
    </div>
  );
};
