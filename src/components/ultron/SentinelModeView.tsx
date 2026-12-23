import React, { useState } from 'react';
import {
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  RotateCcw,
  SlidersHorizontal,
  Square,
  X,
} from 'lucide-react';
import { SentinelScene } from '../../holograms/sentinel/SentinelScene';
import type { SentinelState, SentinelStats } from '../../holograms/sentinel/SentinelTypes';
import type { IshaOrbState } from '../../types/isha';
import type {
  AppInterfaceMode,
  HologramProfile,
  PerformanceProfile,
} from '../../utils/hologramSettings';

interface SentinelModeViewProps {
  orbState: IshaOrbState;
  isLiveActive: boolean;
  isMuted: boolean;
  isOnline: boolean;
  statusMessage: string;
  liveUserSubtitle: string;
  liveAssistantSubtitle: string;
  profile: HologramProfile;
  performance: PerformanceProfile;
  micRmsRef: React.MutableRefObject<number>;
  outputRmsRef: React.MutableRefObject<number>;
  onUpdateProfile: (patch: Partial<HologramProfile>) => void;
  onResetProfile: () => void;
  onSwitchMode: (mode: AppInterfaceMode) => void;
  onToggleLive: () => void;
  onToggleMute: () => void;
  onInterrupt: () => void;
  onSentinelStats?: (stats: SentinelStats) => void;
}

function mapState(orb: IshaOrbState, isMuted: boolean, isOnline: boolean): SentinelState {
  if (!isOnline) return 'offline';
  if (isMuted) return 'muted';
  switch (orb) {
    case 'LISTENING':
      return 'listening';
    case 'THINKING':
      return 'thinking';
    case 'SPEAKING':
      return 'speaking';
    case 'INTERRUPTED':
      return 'interrupted';
    case 'OFFLINE':
      return 'offline';
    default:
      return 'idle';
  }
}

/**
 * Mode 02 — Dedicated Sentinel Humanoid interface.
 * Renders the supplied procedural 3D humanoid bust full-viewport with live voice sync,
 * touch pinch-zoom / drag-rotate / double-tap reset, and lightweight controls.
 */
export const SentinelModeView: React.FC<SentinelModeViewProps> = ({
  orbState,
  isLiveActive,
  isMuted,
  isOnline,
  statusMessage,
  liveUserSubtitle,
  liveAssistantSubtitle,
  profile,
  performance,
  micRmsRef,
  outputRmsRef,
  onUpdateProfile,
  onResetProfile,
  onSwitchMode,
  onToggleLive,
  onToggleMute,
  onInterrupt,
  onSentinelStats,
}) => {
  const [showControls, setShowControls] = useState(false);
  const [fullScreen, setFullScreen] = useState(false);
  const sentinelState = mapState(orbState, isMuted, isOnline);

  return (
    <div className="relative w-full h-[100dvh] bg-[#030102] overflow-hidden select-none">
      {/* Unobstructed Full-Viewport Three.js Sentinel Humanoid */}
      <SentinelScene
        state={sentinelState}
        profile={profile}
        quality={performance}
        micRmsRef={micRmsRef}
        outputRmsRef={outputRmsRef}
        onStats={onSentinelStats}
        className="w-full h-full"
      />

      {/* Minimal Top Bar */}
      {!fullScreen ? (
        <header
          className="absolute top-0 left-0 right-0 z-20 px-3 sm:px-5 flex items-center justify-between gap-2 pointer-events-none"
          style={{ paddingTop: 'max(10px, env(safe-area-inset-top))' }}
        >
          <div className="pointer-events-auto flex items-center gap-2 min-w-0">
            <span
              className="text-xs sm:text-sm tracking-[0.22em] text-white font-semibold truncate"
              style={{ fontFamily: 'var(--font-brand)' }}
            >
              SENTINEL
            </span>
            <span
              className="text-[10px] uppercase tracking-[0.16em] text-[#FF7B89] hidden sm:inline"
              style={{ fontFamily: 'var(--font-hud)' }}
            >
              {sentinelState}
            </span>
          </div>

          <div className="pointer-events-auto flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => onSwitchMode('classic')}
              className="min-h-[32px] px-2.5 rounded-lg border border-white/15 bg-black/75 text-[10px] uppercase tracking-[0.14em] text-white/85 cursor-pointer"
              style={{ fontFamily: 'var(--font-hud)' }}
            >
              AVEYLO
            </button>
            <button
              type="button"
              onClick={() => onSwitchMode('beast')}
              className="min-h-[32px] px-2.5 rounded-lg border border-[#00E5FF]/45 bg-black/75 text-[10px] uppercase tracking-[0.14em] text-[#00E5FF] cursor-pointer"
              style={{ fontFamily: 'var(--font-hud)' }}
            >
              BEAST
            </button>
            <button
              type="button"
              onClick={() => setShowControls((v) => !v)}
              aria-label="Sentinel controls"
              className="min-h-[32px] min-w-[32px] rounded-lg border border-white/15 bg-black/75 flex items-center justify-center text-white cursor-pointer"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setFullScreen(true)}
              aria-label="Fullscreen Sentinel"
              className="min-h-[32px] min-w-[32px] rounded-lg border border-white/15 bg-black/75 flex items-center justify-center text-white cursor-pointer"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </header>
      ) : (
        <button
          type="button"
          onClick={() => setFullScreen(false)}
          className="fixed top-4 right-4 z-30 min-h-[36px] px-3.5 rounded-full border border-white/25 bg-black/80 text-white text-[10px] uppercase tracking-[0.16em] inline-flex items-center gap-1.5 cursor-pointer"
          style={{ top: 'max(14px, env(safe-area-inset-top))', fontFamily: 'var(--font-hud)' }}
        >
          <Minimize2 className="w-3.5 h-3.5" />
          <span>Exit</span>
        </button>
      )}

      {/* Bottom Voice Trigger & Hint */}
      {!fullScreen && (
        <div
          className="absolute bottom-0 left-0 right-0 z-20 px-4 flex flex-col items-center gap-2 pointer-events-none"
          style={{ paddingBottom: 'max(18px, env(safe-area-inset-bottom))' }}
        >
          {(liveAssistantSubtitle || liveUserSubtitle) && (
            <div className="pointer-events-auto max-w-md w-full px-3.5 py-2 rounded-xl border border-white/15 bg-black/80 text-center">
              {liveUserSubtitle && (
                <p className="text-[11px] text-[#FFB52E] truncate">“{liveUserSubtitle}”</p>
              )}
              {liveAssistantSubtitle && (
                <p className="text-xs text-white line-clamp-2">{liveAssistantSubtitle}</p>
              )}
            </div>
          )}

          <p className="text-[11px] text-white/75 text-center max-w-xs">{statusMessage}</p>

          <div className="pointer-events-auto flex items-center gap-3">
            <button
              type="button"
              onClick={onToggleMute}
              disabled={!isLiveActive}
              aria-label={isMuted ? 'Unmute' : 'Mute'}
              className="w-11 h-11 rounded-full border border-white/20 bg-black/80 flex items-center justify-center text-white disabled:opacity-35 cursor-pointer"
            >
              {isMuted ? <MicOff className="w-4 h-4 text-amber-400" /> : <Mic className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={onToggleLive}
              aria-label={isLiveActive ? 'Stop voice' : 'Start voice'}
              className="w-16 h-16 rounded-full flex items-center justify-center text-white cursor-pointer active:scale-95 transition-transform"
              style={{
                background: 'radial-gradient(circle at 35% 28%, #FF4757, #9E001C)',
                border: '1.5px solid rgba(255,246,204,0.55)',
                boxShadow: '0 0 32px rgba(255, 30, 56, 0.55)',
              }}
            >
              {isLiveActive ? <Square className="w-5 h-5 fill-current" /> : <Mic className="w-6 h-6" />}
            </button>

            <button
              type="button"
              onClick={onInterrupt}
              disabled={!isLiveActive}
              className="min-h-[40px] px-3.5 rounded-full border border-white/20 bg-black/80 text-[10px] uppercase tracking-[0.14em] text-white/85 disabled:opacity-35 cursor-pointer"
              style={{ fontFamily: 'var(--font-hud)' }}
            >
              Halt
            </button>
          </div>

          <p
            className="text-[9px] uppercase tracking-[0.2em] text-white/50 text-center"
            style={{ fontFamily: 'var(--font-hud)' }}
          >
            Drag to rotate · Pinch to zoom · Double-tap reset · Aveylo Tech Co.
          </p>
        </div>
      )}

      {/* Customization Drawer */}
      {showControls && (
        <div className="fixed inset-x-3 bottom-3 sm:inset-x-auto sm:right-4 sm:top-16 sm:bottom-auto sm:w-72 z-40 rounded-2xl border border-white/20 bg-[#090406]/96 p-4 space-y-3 shadow-2xl max-h-[70dvh] overflow-y-auto isha-scrollbar">
          <div className="flex items-center justify-between border-b border-white/10 pb-2">
            <span className="text-[11px] uppercase tracking-[0.18em] text-white" style={{ fontFamily: 'var(--font-hud)' }}>
              Sentinel Tuning
            </span>
            <button
              type="button"
              onClick={() => setShowControls(false)}
              aria-label="Close tuning panel"
              className="text-white/60 hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2">
            {(['crimson', 'cyan'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => onUpdateProfile({ colorMode: m })}
                className={`min-h-[32px] rounded-lg border text-[10px] uppercase tracking-[0.14em] cursor-pointer ${
                  profile.colorMode === m
                    ? m === 'cyan'
                      ? 'border-[#00E5FF] bg-[#00E5FF]/15 text-[#00E5FF]'
                      : 'border-[#FF2038] bg-[#FF2038]/15 text-[#FF7B89]'
                    : 'border-white/15 text-white/60'
                }`}
                style={{ fontFamily: 'var(--font-hud)' }}
              >
                {m === 'cyan' ? 'Cyan' : 'Crimson'}
              </button>
            ))}
          </div>

          {[
            { key: 'scale' as const, label: 'Size', min: 0.65, max: 1.5, step: 0.05 },
            { key: 'cameraDistance' as const, label: 'Zoom Distance', min: 6.2, max: 11.5, step: 0.1 },
            { key: 'brightness' as const, label: 'Brightness', min: 0.55, max: 1.6, step: 0.05 },
            { key: 'bloomStrength' as const, label: 'Bloom', min: 0, max: 1.6, step: 0.05 },
            { key: 'glowIntensity' as const, label: 'Glow', min: 0, max: 1.6, step: 0.05 },
            { key: 'animationSpeed' as const, label: 'Speed', min: 0.4, max: 2.0, step: 0.05 },
            { key: 'audioSensitivity' as const, label: 'Audio Sync', min: 0.4, max: 2.2, step: 0.05 },
          ].map((s) => (
            <label key={s.key} className="block space-y-1">
              <div className="flex justify-between text-[10px] uppercase tracking-[0.12em] text-white/70" style={{ fontFamily: 'var(--font-hud)' }}>
                <span>{s.label}</span>
                <span className="tabular-nums text-white">{profile[s.key].toFixed(2)}</span>
              </div>
              <input
                type="range"
                min={s.min}
                max={s.max}
                step={s.step}
                value={profile[s.key]}
                onChange={(e) => onUpdateProfile({ [s.key]: Number(e.target.value) })}
                className="ultron-slider w-full cursor-pointer"
              />
            </label>
          ))}

          <button
            type="button"
            onClick={() => onUpdateProfile({ showBackground: !profile.showBackground })}
            className={`w-full min-h-[34px] rounded-lg border text-[10px] uppercase tracking-[0.14em] cursor-pointer ${
              profile.showBackground
                ? 'border-[#FF2038]/60 bg-[#FF2038]/12 text-white'
                : 'border-white/15 text-white/60'
            }`}
            style={{ fontFamily: 'var(--font-hud)' }}
          >
            Mountain Background: {profile.showBackground ? 'ON' : 'OFF'}
          </button>

          <button
            type="button"
            onClick={onResetProfile}
            className="w-full min-h-[34px] rounded-lg border border-white/15 bg-white/5 text-[10px] uppercase tracking-[0.14em] text-white/80 flex items-center justify-center gap-1.5 cursor-pointer"
            style={{ fontFamily: 'var(--font-hud)' }}
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Restore Defaults</span>
          </button>
        </div>
      )}
    </div>
  );
};
