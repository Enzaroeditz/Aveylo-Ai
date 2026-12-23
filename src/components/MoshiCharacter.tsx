import React, { useEffect, useState } from 'react';
import { Box } from 'lucide-react';
import {
  ALL_CHARACTER_IMAGE_URLS,
  ALL_FULLBODY_IMAGE_URLS,
  MOSHI_BLINK_FRAME,
  MOSHI_CHARACTER_ASSETS,
  MOSHI_FULLBODY_OUTFITS,
  MOSHI_SPEAK_CLOSED_FRAME,
  MOSHI_SPEAK_OPEN_FRAME,
} from '../assets/moshiCharacterAssets';
import { CHARACTER_STATE_META } from '../theme/moshiTheme';
import type {
  AccentTone,
  CharacterAssetConfig,
  CharacterState,
  CharacterViewMode,
  OutfitId,
} from '../types/moshi';
import { Moshi3DStage } from './Moshi3DStage';

interface MoshiCharacterProps {
  state: CharacterState;
  amplitude?: number;
  assetConfig?: CharacterAssetConfig;
  variant?: 'stage' | 'compact';
  viewMode?: CharacterViewMode;
  outfit?: OutfitId;
  accentTone?: AccentTone;
  reducedMotion?: boolean;
  onSelectOutfit?: (outfit: OutfitId) => void;
  onSwitchViewMode?: (mode: CharacterViewMode) => void;
  onClick?: () => void;
  className?: string;
}

export const MoshiCharacter: React.FC<MoshiCharacterProps> = ({
  state,
  amplitude = 0,
  assetConfig,
  variant = 'stage',
  viewMode = 'full3d',
  outfit = 'casual',
  accentTone = 'teal',
  reducedMotion = false,
  onSelectOutfit,
  onSwitchViewMode,
  onClick,
  className = '',
}) => {
  const meta = CHARACTER_STATE_META[state];
  const [isBlinking, setIsBlinking] = useState(false);
  const [speechPhase, setSpeechPhase] = useState(0);

  // Preload expression frames & outfit textures so swaps never flicker
  useEffect(() => {
    for (const src of [...ALL_CHARACTER_IMAGE_URLS, ...ALL_FULLBODY_IMAGE_URLS]) {
      const img = new Image();
      img.src = src;
    }
  }, []);

  // Natural randomized blink cadence when awake and online
  useEffect(() => {
    if (reducedMotion || state === 'SLEEPING' || state === 'OFFLINE') {
      setIsBlinking(false);
      return;
    }

    let blinkTimer = 0;
    let reopenTimer = 0;
    let cancelled = false;

    const scheduleNextBlink = () => {
      const delay = 3200 + Math.random() * 2400;
      blinkTimer = window.setTimeout(() => {
        if (cancelled) return;
        setIsBlinking(true);
        reopenTimer = window.setTimeout(() => {
          if (cancelled) return;
          setIsBlinking(false);
          scheduleNextBlink();
        }, 140);
      }, delay);
    };

    scheduleNextBlink();
    return () => {
      cancelled = true;
      window.clearTimeout(blinkTimer);
      window.clearTimeout(reopenTimer);
    };
  }, [state, reducedMotion]);

  // Smooth syllable cadence while speaking so lip-sync modulates naturally with amplitude
  useEffect(() => {
    if (state !== 'SPEAKING' || reducedMotion) {
      setSpeechPhase(0);
      return;
    }

    let rafId = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const elapsed = now - start;
      const wave = 0.5 + 0.5 * Math.sin((elapsed / 1000) * Math.PI * 2 * 3.8);
      setSpeechPhase(wave);
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [state, reducedMotion]);

  const customBaseUrl = assetConfig?.baseImageUrl;
  const customLayers = assetConfig?.layers;
  const hasCustomLayers = Boolean(customLayers && customLayers.length > 0);

  // Render Live 3D Full-Body Stage when in stage + full3d mode
  if (variant === 'stage' && viewMode === 'full3d' && !hasCustomLayers && !customBaseUrl) {
    return (
      <Moshi3DStage
        state={state}
        amplitude={amplitude}
        outfit={outfit}
        accentTone={accentTone}
        reducedMotion={reducedMotion}
        onSelectOutfit={(nextOutfit) => onSelectOutfit?.(nextOutfit)}
        onSwitchViewMode={(nextMode) => onSwitchViewMode?.(nextMode)}
        onCharacterTap={() => onClick?.()}
        className={className}
      />
    );
  }

  const primarySrc = customBaseUrl || MOSHI_CHARACTER_ASSETS[state];
  const isSpeaking = state === 'SPEAKING';

  const rawLipLevel =
    assetConfig?.lipSyncLevel ??
    (isSpeaking
      ? Math.min(1, Math.max(0.25, amplitude * 1.15) * (0.45 + 0.55 * speechPhase))
      : 0);

  const ampScale =
    !reducedMotion && (isSpeaking || state === 'LISTENING')
      ? 1 + Math.min(0.035, amplitude * 0.04)
      : 1;

  const breathingClass =
    reducedMotion || state === 'OFFLINE'
      ? ''
      : state === 'SLEEPING'
        ? 'moshi-anim-sleep'
        : 'moshi-anim-breathe';

  const offlineFilterClass =
    state === 'OFFLINE' ? 'grayscale-[35%] brightness-75' : '';

  const renderCharacterLayers = (isCompact: boolean) => {
    const imgPosition = 'object-cover object-top';

    if (hasCustomLayers) {
      return (
        <>
          {customBaseUrl && (
            <img
              src={customBaseUrl}
              alt="MOSHI anime companion"
              referrerPolicy="no-referrer"
              className={`w-full h-full ${imgPosition} select-none`}
            />
          )}
          {[...(customLayers ?? [])]
            .sort((a, b) => (a.zIndex ?? 0) - (b.zIndex ?? 0))
            .map((layer) => (
              <img
                key={layer.id}
                src={layer.src}
                alt=""
                aria-hidden="true"
                referrerPolicy="no-referrer"
                style={{ opacity: layer.opacity ?? 1 }}
                className={`absolute inset-0 w-full h-full ${imgPosition} pointer-events-none select-none`}
              />
            ))}
        </>
      );
    }

    // Compact overlay reflects the chosen full-body outfit when in full3d mode
    if (isCompact && viewMode === 'full3d') {
      return (
        <div
          className={`relative w-full h-full ${breathingClass} ${offlineFilterClass} transition-[filter] duration-300`}
          style={{ transform: `scale(${ampScale.toFixed(3)})` }}
        >
          <img
            src={MOSHI_FULLBODY_OUTFITS[outfit]}
            alt={`MOSHI companion (${meta.label})`}
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover object-top select-none"
          />
        </div>
      );
    }

    return (
      <div
        className={`relative w-full h-full ${breathingClass} ${offlineFilterClass} transition-[filter] duration-300`}
        style={{ transform: `scale(${ampScale.toFixed(3)})` }}
      >
        {/* Base expression frame */}
        <img
          src={isSpeaking ? MOSHI_SPEAK_CLOSED_FRAME : primarySrc}
          alt={`MOSHI companion (${meta.label})`}
          referrerPolicy="no-referrer"
          className={`w-full h-full ${imgPosition} select-none transition-opacity duration-200`}
        />

        {/* Amplitude-driven lip-sync overlay when speaking */}
        {isSpeaking && !customBaseUrl && (
          <img
            src={MOSHI_SPEAK_OPEN_FRAME}
            alt=""
            aria-hidden="true"
            referrerPolicy="no-referrer"
            style={{ opacity: rawLipLevel }}
            className={`absolute inset-0 w-full h-full ${imgPosition} pointer-events-none select-none transition-opacity duration-75`}
          />
        )}

        {/* Natural blink frame */}
        {isBlinking && !customBaseUrl && (
          <img
            src={MOSHI_BLINK_FRAME}
            alt=""
            aria-hidden="true"
            referrerPolicy="no-referrer"
            className={`absolute inset-0 w-full h-full ${imgPosition} pointer-events-none select-none`}
          />
        )}
      </div>
    );
  };

  if (variant === 'compact') {
    return (
      <button
        type="button"
        onClick={onClick}
        aria-label={`MOSHI companion (${meta.label})`}
        className={`relative w-[104px] h-[104px] rounded-full bg-[#060A0F] border ${meta.ringBorderClass} overflow-hidden transition-transform active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-400 cursor-pointer ${className}`}
      >
        {renderCharacterLayers(true)}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#060A0F]/65 via-transparent to-transparent"
        />
        <span
          className={`pointer-events-none absolute bottom-1.5 left-1/2 -translate-x-1/2 text-[10px] font-medium ${meta.textClass}`}
        >
          {meta.label}
        </span>
      </button>
    );
  }

  return (
    <div
      className={`relative w-full max-w-[380px] sm:max-w-[420px] aspect-[3/4] max-h-[500px] rounded-3xl bg-[#060A0F] border ${meta.ringBorderClass} overflow-hidden flex flex-col justify-between transition-colors duration-300 shadow-[0_20px_50px_rgba(0,0,0,0.55)] ${className}`}
      data-character-state={state}
      data-character-view="portrait"
      data-expression={assetConfig?.expression ?? state.toLowerCase()}
      data-lipsync={rawLipLevel.toFixed(2)}
    >
      {/* Interactive Character Portrait Canvas */}
      <button
        type="button"
        onClick={onClick}
        aria-label={`Interact with MOSHI (${meta.label})`}
        className="relative flex-1 w-full h-full overflow-hidden focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-400 cursor-pointer"
      >
        {renderCharacterLayers(false)}

        {/* Ambient state rim aura */}
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute inset-0 bg-gradient-to-b ${meta.glowClass} mix-blend-screen transition-opacity duration-300`}
          style={{
            opacity: state === 'SLEEPING' ? 0.2 : state === 'OFFLINE' ? 0.15 : 0.45,
          }}
        />

        {/* Measured readability scrims */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-20 bg-gradient-to-b from-[#060A0F]/75 to-transparent"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-[#060A0F]/90 via-[#060A0F]/45 to-transparent"
        />
      </button>

      {/* Top Overlay Metadata + Switch Back to Live 3D Full Body */}
      <div className="pointer-events-none absolute top-0 inset-x-0 z-10 px-4 pt-3.5 flex items-center justify-between text-xs">
        <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-[#09111A]/85 border border-white/10">
          <span className="font-semibold tracking-wider text-slate-100">
            MOSHI
          </span>
          <span className="text-slate-500" aria-hidden="true">
            ·
          </span>
          <span className={`font-mono ${meta.textClass}`}>{meta.label}</span>
        </div>

        {onSwitchViewMode && (
          <button
            type="button"
            onClick={() => onSwitchViewMode('full3d')}
            className="pointer-events-auto min-h-[34px] px-3 rounded-full bg-[#09111A]/90 border border-teal-400/30 hover:border-teal-300 text-[11px] font-medium text-teal-200 inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Box className="w-3.5 h-3.5 text-teal-300" />
            <span>Live 3D Full Body</span>
          </button>
        )}
      </div>

      {/* Bottom Stage Caption */}
      <div className="pointer-events-none absolute bottom-0 inset-x-0 z-10 px-5 pb-4 text-center">
        <p className="text-xs text-slate-200 truncate">{meta.subtitle}</p>
      </div>
    </div>
  );
};
