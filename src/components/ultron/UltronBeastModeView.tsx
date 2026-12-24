import React, { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Cpu,
  Database,
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  Radio,
  RotateCcw,
  Send,
  SlidersHorizontal,
  Sparkles,
  Square,
  X,
} from 'lucide-react';
import { MoshiOrbCore } from '../MoshiOrbCore';
import { SentinelScene } from '../../holograms/sentinel/SentinelScene';
import { OpenUltronOrbScene } from '../../holograms/openultron/OpenUltronOrbScene';
import { ReactorV2Scene } from '../../holograms/reactor/ReactorV2Scene';
import type { SentinelState, SentinelStats } from '../../holograms/sentinel/SentinelTypes';
import type { IshaOrbState } from '../../types/isha';
import type { AccentTone, ChatMessage, NavSection, OrbIntensity } from '../../types/moshi';
import {
  HOLOGRAM_CATALOG,
  type AppInterfaceMode,
  type HologramProfile,
  type HologramRendererId,
  type PerformanceProfile,
} from '../../utils/hologramSettings';

interface UltronBeastModeViewProps {
  orbState: IshaOrbState;
  amplitude: number;
  isLiveActive: boolean;
  isMuted: boolean;
  isOnline: boolean;
  hasApiKey: boolean | null;
  statusMessage: string;
  liveUserSubtitle: string;
  liveAssistantSubtitle: string;
  messages: ChatMessage[];
  accentTone: AccentTone;
  orbIntensity: OrbIntensity;
  reducedMotion: boolean;
  selectedHologram: HologramRendererId;
  profiles: Record<HologramRendererId, HologramProfile>;
  performance: PerformanceProfile;
  micRmsRef: React.MutableRefObject<number>;
  outputRmsRef: React.MutableRefObject<number>;
  onSelectHologram: (id: HologramRendererId) => void;
  onUpdateProfile: (id: HologramRendererId, patch: Partial<HologramProfile>) => void;
  onResetProfile: (id: HologramRendererId) => void;
  onSwitchMode: (mode: AppInterfaceMode) => void;
  onOpenSection: (section: NavSection) => void;
  onReplayBeastIntro: () => void;
  onToggleLive: () => void;
  onToggleMute: () => void;
  onInterrupt: () => void;
  onSendCommand: (text: string) => void;
  onSentinelStats?: (stats: SentinelStats) => void;
}

function mapToSentinelState(orb: IshaOrbState, isMuted: boolean, isOnline: boolean): SentinelState {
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

export const UltronBeastModeView: React.FC<UltronBeastModeViewProps> = ({
  orbState,
  amplitude,
  isLiveActive,
  isMuted,
  isOnline,
  hasApiKey,
  statusMessage,
  liveUserSubtitle,
  liveAssistantSubtitle,
  messages,
  accentTone,
  orbIntensity,
  reducedMotion,
  selectedHologram,
  profiles,
  performance,
  micRmsRef,
  outputRmsRef,
  onSelectHologram,
  onUpdateProfile,
  onResetProfile,
  onSwitchMode,
  onOpenSection,
  onReplayBeastIntro,
  onToggleLive,
  onToggleMute,
  onInterrupt,
  onSendCommand,
  onSentinelStats,
}) => {
  const [folded, setFolded] = useState({ log: true, sys: true, now: true });
  const [showCustomize, setShowCustomize] = useState(false);
  const [fullScreen, setFullScreen] = useState(false);
  const [quickCmd, setQuickCmd] = useState('');
  const [localStats, setLocalStats] = useState<SentinelStats | null>(null);

  const activeProfile = profiles[selectedHologram];
  const sentinelState = mapToSentinelState(orbState, isMuted, isOnline);
  const accentColor = activeProfile.colorMode === 'cyan' ? '#00E5FF' : '#FF2038';
  const secondaryColor = activeProfile.colorMode === 'cyan' ? '#FF2038' : '#00E5FF';

  const activeMeta = useMemo(
    () => HOLOGRAM_CATALOG.find((h) => h.id === selectedHologram) ?? HOLOGRAM_CATALOG[1],
    [selectedHologram]
  );

  const handleStats = (st: SentinelStats) => {
    setLocalStats(st);
    onSentinelStats?.(st);
  };

  const submitCommand = (e: React.FormEvent) => {
    e.preventDefault();
    const t = quickCmd.trim();
    if (!t) return;
    setQuickCmd('');
    onSendCommand(t);
  };

  return (
    <div
      className="jv-beast relative w-full min-h-[100dvh] h-[100dvh] overflow-hidden flex flex-col justify-between select-none"
      style={{
        ['--jv-acc' as string]: accentColor,
        ['--jv-cyan' as string]: secondaryColor,
      }}
    >
      {/* Subtle tactical background grid (no backdrop-filter over canvas) */}
      <div className="jv-beast-grid absolute inset-0 pointer-events-none z-0" />

      {/* CENTER HOLOGRAM STAGE (full viewport behind HUD perimeter) */}
      <div className="absolute inset-0 z-[1] flex items-center justify-center overflow-hidden">
        {selectedHologram === 'sentinel_humanoid' && (
          <SentinelScene
            state={sentinelState}
            profile={activeProfile}
            quality={performance}
            micRmsRef={micRmsRef}
            outputRmsRef={outputRmsRef}
            onStats={handleStats}
            className="w-full h-full"
          />
        )}

        {selectedHologram === 'openultron_orb' && (
          <div className="w-full h-full max-w-[680px] max-h-[680px] flex items-center justify-center p-4">
            <OpenUltronOrbScene
              orbState={orbState}
              profile={activeProfile}
              micRmsRef={micRmsRef}
              outputRmsRef={outputRmsRef}
              className="w-full h-full"
            />
          </div>
        )}

        {selectedHologram === 'moshi_reactor' && (
          <div className="flex items-center justify-center">
            <MoshiOrbCore
              state={orbState === 'INTERRUPTED' ? 'LISTENING' : orbState}
              amplitude={amplitude}
              accentTone={accentTone}
              orbIntensity={orbIntensity}
              reducedMotion={reducedMotion}
              size={300}
              onClick={onToggleLive}
            />
          </div>
        )}

        {selectedHologram === 'ultron_reactor_v2' && (
          <ReactorV2Scene
            orbState={orbState}
            profile={activeProfile}
            micRmsRef={micRmsRef}
            outputRmsRef={outputRmsRef}
            reducedMotion={reducedMotion}
            className="w-full h-full"
          />
        )}

        {/* Authentic OpenUltron SVG Rings (.r1–.r5) */}
        {activeProfile.showHudRings && !fullScreen && (
          <svg
            viewBox="0 0 400 400"
            className="absolute pointer-events-none w-[min(86vw,430px)] h-[min(86vw,430px)] opacity-45"
            aria-hidden="true"
            style={{ stroke: accentColor, fill: 'none' }}
          >
            <g className="r1" style={{ transformOrigin: '200px 200px' }}>
              <circle cx="200" cy="200" r="192" strokeWidth="8" strokeDasharray="1.4 5.3" opacity="0.55" />
            </g>
            <g className="r1" style={{ transformOrigin: '200px 200px' }}>
              <circle cx="200" cy="200" r="192" strokeWidth="14" strokeDasharray="2.5 98" />
            </g>
            <g className="r2" style={{ transformOrigin: '200px 200px' }}>
              <circle cx="200" cy="200" r="172" strokeWidth="2" strokeDasharray="290 70" />
            </g>
            <g className="r3" style={{ transformOrigin: '200px 200px' }}>
              <circle cx="200" cy="200" r="156" strokeWidth="6" strokeDasharray="38 13" opacity="0.28" />
            </g>
            <g className="r4" style={{ transformOrigin: '200px 200px' }}>
              <circle cx="200" cy="200" r="140" strokeWidth="1.4" strokeDasharray="210 230" stroke={secondaryColor} />
            </g>
            <g className="r5" style={{ transformOrigin: '200px 200px' }}>
              <circle cx="200" cy="200" r="124" strokeWidth="2.5" strokeDasharray="60 120" opacity="0.72" />
            </g>
          </svg>
        )}
      </div>

      {/* TOP BAR (Safe-area aware, no backdrop blur over WebGL) */}
      {!fullScreen && (
        <header
          className="relative z-20 px-3 sm:px-5 pt-2.5 flex items-center justify-between gap-2"
          style={{ paddingTop: 'max(10px, env(safe-area-inset-top))' }}
        >
          <div className="min-w-0 flex items-center gap-2">
            <span
              className="text-xs sm:text-sm tracking-[0.22em] text-white font-semibold truncate"
              style={{ fontFamily: 'var(--font-brand)' }}
            >
              ULTRON BEAST
            </span>
            <span
              className="hidden sm:inline-block text-[10px] tracking-[0.18em] uppercase px-2 py-0.5 border border-white/15 bg-black/70 text-[#00E5FF]"
              style={{ fontFamily: 'var(--font-hud)' }}
            >
              {activeMeta.code} · {activeMeta.name.split(' ')[0]}
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => onSwitchMode('classic')}
              className="min-h-[32px] px-2.5 rounded-lg border border-white/15 bg-[#090D12]/90 hover:border-white/35 text-[10px] tracking-[0.14em] uppercase text-white/85 cursor-pointer whitespace-nowrap"
              style={{ fontFamily: 'var(--font-hud)' }}
            >
              AVEYLO
            </button>
            <button
              type="button"
              onClick={() => onSwitchMode('sentinel')}
              className="min-h-[32px] px-2.5 rounded-lg border border-[#FF2038]/40 bg-[#090D12]/90 hover:border-[#FF2038] text-[10px] tracking-[0.14em] uppercase text-[#FF7B89] cursor-pointer whitespace-nowrap"
              style={{ fontFamily: 'var(--font-hud)' }}
            >
              SENTINEL
            </button>
            <button
              type="button"
              onClick={() => setShowCustomize((v) => !v)}
              aria-label="Customize hologram"
              className="min-h-[32px] min-w-[32px] px-2 rounded-lg border border-white/15 bg-[#090D12]/90 hover:border-[#00E5FF]/60 flex items-center justify-center text-white/85 cursor-pointer"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setFullScreen(true)}
              aria-label="Fullscreen hologram"
              className="min-h-[32px] min-w-[32px] px-2 rounded-lg border border-white/15 bg-[#090D12]/90 hover:border-[#00E5FF]/60 flex items-center justify-center text-white/85 cursor-pointer"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </header>
      )}

      {/* Fullscreen Exit Button */}
      {fullScreen && (
        <button
          type="button"
          onClick={() => setFullScreen(false)}
          className="fixed top-4 right-4 z-40 min-h-[38px] px-3.5 rounded-full border border-white/25 bg-black/80 text-white text-[11px] uppercase tracking-[0.16em] inline-flex items-center gap-1.5 cursor-pointer"
          style={{
            fontFamily: 'var(--font-hud)',
            top: 'max(14px, env(safe-area-inset-top))',
          }}
        >
          <Minimize2 className="w-3.5 h-3.5" />
          <span>Exit</span>
        </button>
      )}

      {/* FOLDABLE SIDE HUD PANELS (Desktop left/right; Mobile compact top chips) */}
      {!fullScreen && (
        <div className="relative z-10 flex-1 flex flex-col lg:flex-row items-stretch lg:items-start justify-between px-3 sm:px-5 py-2 pointer-events-none gap-2">
          {/* Left: Transcript panel */}
          <aside className="pointer-events-auto jv-panel w-full lg:w-[270px] max-w-sm">
            <button
              type="button"
              onClick={() => setFolded((f) => ({ ...f, log: !f.log }))}
              className="w-full flex items-center justify-between text-[11px] tracking-[0.22em] uppercase text-white/90 cursor-pointer"
              style={{ fontFamily: 'var(--font-hud)' }}
            >
              <span style={{ color: accentColor }}>Transcript</span>
              <span className="flex items-center gap-1.5 text-[10px] text-white/60">
                <span>{messages.length}</span>
                {folded.log ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
              </span>
            </button>
            {!folded.log && (
              <div className="mt-2.5 max-h-40 overflow-y-auto isha-scrollbar space-y-2 text-[11px] pr-1">
                {messages.length === 0 ? (
                  <p className="text-white/55">Voice or chat turns appear here.</p>
                ) : (
                  messages.slice(-6).map((m) => (
                    <div key={m.id} className="leading-snug">
                      <span
                        className="text-[9px] uppercase tracking-[0.14em] mr-1.5"
                        style={{ color: m.isUser ? secondaryColor : accentColor, fontFamily: 'var(--font-hud)' }}
                      >
                        {m.isUser ? 'YOU' : 'AVEYLO'}
                      </span>
                      <span className="text-white/85 break-words">{m.text}</span>
                    </div>
                  ))
                )}
              </div>
            )}
          </aside>

          {/* Right: System & Now panels */}
          <div className="pointer-events-auto flex flex-col gap-2 w-full lg:w-[250px] max-w-sm lg:items-end">
            <aside className="jv-panel w-full">
              <button
                type="button"
                onClick={() => setFolded((f) => ({ ...f, sys: !f.sys }))}
                className="w-full flex items-center justify-between text-[11px] tracking-[0.22em] uppercase text-white/90 cursor-pointer"
                style={{ fontFamily: 'var(--font-hud)' }}
              >
                <span style={{ color: accentColor }}>System</span>
                <span className="flex items-center gap-1.5 text-[10px] text-white/60">
                  <span>
                    {!isOnline
                      ? 'OFFLINE'
                      : hasApiKey === null
                        ? 'INITIALIZING'
                        : hasApiKey
                          ? 'ONLINE'
                          : 'NOT CONFIGURED'}
                  </span>
                  {folded.sys ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
                </span>
              </button>
              {!folded.sys && (
                <div
                  className="mt-2.5 space-y-1 text-[10px] tracking-[0.1em] text-white/75"
                  style={{ fontFamily: 'var(--font-hud)' }}
                >
                  <div className="flex justify-between">
                    <span>CORE</span>
                    <span className="text-white">{orbState}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>ENGINE</span>
                    <span className="text-white">{localStats?.webglVersion ?? 'Active'}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>FPS</span>
                    <span className="text-white tabular-nums">{localStats?.fps || '—'}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>RENDER</span>
                    <span className="text-white uppercase">{performance}</span>
                  </div>
                  <button
                    type="button"
                    onClick={onReplayBeastIntro}
                    className="mt-1.5 w-full min-h-[30px] rounded border border-white/15 bg-white/5 text-[9px] tracking-[0.16em] uppercase text-white/80 hover:text-white cursor-pointer"
                  >
                    Replay Beast Intro
                  </button>
                </div>
              )}
            </aside>

            <aside className="jv-panel w-full hidden sm:block">
              <button
                type="button"
                onClick={() => setFolded((f) => ({ ...f, now: !f.now }))}
                className="w-full flex items-center justify-between text-[11px] tracking-[0.22em] uppercase text-white/90 cursor-pointer"
                style={{ fontFamily: 'var(--font-hud)' }}
              >
                <span style={{ color: secondaryColor }}>Now</span>
                {folded.now ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
              </button>
              {!folded.now && (
                <p className="mt-2 text-[11px] text-white/80 leading-snug">
                  {liveAssistantSubtitle || liveUserSubtitle || statusMessage}
                </p>
              )}
            </aside>
          </div>
        </div>
      )}

      {/* LIVE SUBTITLES + VOICE CONTROLS + HOLOGRAM SWITCHER + BOTTOM NAV */}
      {!fullScreen && (
        <div
          className="relative z-20 px-3 sm:px-5 pb-2 space-y-2.5 w-full max-w-3xl mx-auto"
          style={{ paddingBottom: 'max(10px, env(safe-area-inset-bottom))' }}
        >
          {/* Subtitle Ribbon */}
          {(liveUserSubtitle || liveAssistantSubtitle) && (
            <div className="px-3.5 py-2 rounded-xl border border-white/15 bg-black/80 text-center space-y-0.5 max-h-20 overflow-y-auto">
              {liveUserSubtitle && (
                <p className="text-[11px] text-[#00E5FF] truncate">“{liveUserSubtitle}”</p>
              )}
              {liveAssistantSubtitle && (
                <p className="text-xs text-white/95 line-clamp-2">{liveAssistantSubtitle}</p>
              )}
            </div>
          )}

          {/* Hologram Switcher Strip (4 independent renderers) */}
          <div className="flex items-center justify-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
            {HOLOGRAM_CATALOG.map((h) => {
              const active = selectedHologram === h.id;
              return (
                <button
                  key={h.id}
                  type="button"
                  onClick={() => onSelectHologram(h.id)}
                  className={`min-h-[30px] px-2.5 rounded-lg border text-[9px] sm:text-[10px] tracking-[0.12em] uppercase whitespace-nowrap cursor-pointer transition-colors ${
                    active
                      ? 'bg-[#1a0509] border-[#FF2038] text-white font-semibold'
                      : 'bg-[#090D12]/88 border-white/15 text-white/65 hover:text-white'
                  }`}
                  style={{ fontFamily: 'var(--font-hud)' }}
                >
                  {h.code} {h.id === 'sentinel_humanoid' ? 'SENTINEL' : h.id === 'openultron_orb' ? 'ORB' : h.id === 'ultron_reactor_v2' ? 'REACTOR V2' : 'MOSHI'}
                </button>
              );
            })}
          </div>

          {/* Primary Voice Control Dock */}
          <div className="flex items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={onToggleMute}
              disabled={!isLiveActive}
              aria-label={isMuted ? 'Unmute microphone' : 'Mute microphone'}
              className="w-11 h-11 rounded-full border border-white/20 bg-[#090D12]/90 flex items-center justify-center text-white disabled:opacity-40 cursor-pointer shrink-0"
            >
              {isMuted ? <MicOff className="w-4 h-4 text-amber-400" /> : <Mic className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={onToggleLive}
              aria-label={isLiveActive ? 'Stop live voice' : 'Start live voice'}
              className="w-14 h-14 rounded-full flex items-center justify-center text-white cursor-pointer transition-transform active:scale-95 shrink-0"
              style={{
                background: isLiveActive
                  ? `radial-gradient(circle at 35% 30%, ${accentColor}, #720014)`
                  : `radial-gradient(circle at 35% 30%, #FF3B52, #A40016)`,
                border: '1.5px solid rgba(255,255,255,0.5)',
                boxShadow: `0 0 26px ${accentColor}77`,
              }}
            >
              {isLiveActive ? <Square className="w-5 h-5 fill-current" /> : <Mic className="w-6 h-6" />}
            </button>

            <button
              type="button"
              onClick={onInterrupt}
              disabled={!isLiveActive}
              aria-label="Interrupt speaking"
              className="min-h-[40px] px-3 rounded-full border border-white/20 bg-[#090D12]/90 text-[10px] uppercase tracking-[0.14em] text-white/85 disabled:opacity-40 cursor-pointer whitespace-nowrap shrink-0"
              style={{ fontFamily: 'var(--font-hud)' }}
            >
              Halt
            </button>

            <form onSubmit={submitCommand} className="hidden sm:flex flex-1 max-w-xs items-center gap-1.5 border border-white/15 bg-[#090D12]/90 rounded-full px-3 h-10">
              <input
                type="text"
                value={quickCmd}
                onChange={(e) => setQuickCmd(e.target.value)}
                placeholder="Ask Aveylo anything..."
                className="flex-1 min-w-0 bg-transparent text-xs text-white placeholder:text-white/40 focus:outline-none"
              />
              <button type="submit" aria-label="Send command" className="text-[#00E5FF] cursor-pointer">
                <Send className="w-3.5 h-3.5" />
              </button>
            </form>
          </div>

          {/* Dedicated Beast Mode Bottom Nav (CORE / VOICE / MEMORY / AGENT / CONFIG) */}
          <nav
            aria-label="Beast Mode navigation"
            className="grid grid-cols-5 h-[50px] rounded-2xl border border-white/15 bg-[#090D12]/94 overflow-hidden max-w-md mx-auto w-full"
          >
            {[
              { id: 'HOME' as NavSection, label: 'CORE', icon: Radio, active: true },
              { id: 'CHAT' as NavSection, label: 'VOICE', icon: Mic, active: false },
              { id: 'MEMORY' as NavSection, label: 'MEMORY', icon: Database, active: false },
              { id: 'AUTOMATION' as NavSection, label: 'AGENT', icon: Cpu, active: false },
              { id: 'SETTINGS' as NavSection, label: 'CONFIG', icon: SlidersHorizontal, active: false },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    if (item.id === 'HOME') return;
                    onOpenSection(item.id);
                  }}
                  className={`flex flex-col items-center justify-center gap-0.5 text-[9px] tracking-[0.14em] uppercase cursor-pointer transition-colors ${
                    item.active
                      ? 'text-[#FF2038] bg-[#FF2038]/12 font-semibold'
                      : 'text-white/65 hover:text-white'
                  }`}
                  style={{ fontFamily: 'var(--font-hud)' }}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>

          {/* Footer Branding */}
          <footer className="flex items-center justify-center gap-2 text-[10px] text-white/60">
            <span style={{ fontFamily: 'var(--font-hud)', letterSpacing: '0.18em' }}>
              AVEYLO TECH CO.
            </span>
            <span aria-hidden="true">·</span>
            <span
              className="text-lg leading-none text-[#FF2038]"
              style={{ fontFamily: 'var(--font-signature)' }}
            >
              Aveylo
            </span>
          </footer>
        </div>
      )}

      {/* Customize Hologram Slide-Over Drawer */}
      {showCustomize && (
        <div className="fixed inset-x-3 bottom-3 sm:inset-x-auto sm:right-4 sm:top-16 sm:bottom-auto sm:w-80 z-50 rounded-2xl border border-white/20 bg-[#070A0F]/97 p-4 space-y-3 shadow-2xl max-h-[75dvh] overflow-y-auto isha-scrollbar">
          <div className="flex items-center justify-between border-b border-white/10 pb-2">
            <span
              className="text-[11px] uppercase tracking-[0.2em] text-white flex items-center gap-1.5"
              style={{ fontFamily: 'var(--font-hud)' }}
            >
              <Sparkles className="w-3.5 h-3.5 text-[#FF2038]" />
              <span>{activeMeta.name}</span>
            </span>
            <button
              type="button"
              onClick={() => setShowCustomize(false)}
              aria-label="Close customize panel"
              className="text-white/60 hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Color mode */}
          <div className="grid grid-cols-2 gap-2">
            {(['crimson', 'cyan'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => onUpdateProfile(selectedHologram, { colorMode: mode })}
                className={`min-h-[34px] rounded-lg border text-[10px] uppercase tracking-[0.14em] cursor-pointer ${
                  activeProfile.colorMode === mode
                    ? mode === 'cyan'
                      ? 'border-[#00E5FF] bg-[#00E5FF]/15 text-[#00E5FF]'
                      : 'border-[#FF2038] bg-[#FF2038]/15 text-[#FF6476]'
                    : 'border-white/15 text-white/60'
                }`}
                style={{ fontFamily: 'var(--font-hud)' }}
              >
                {mode === 'cyan' ? 'Ultron Cyan' : 'Crimson Core'}
              </button>
            ))}
          </div>

          {/* Real customization sliders */}
          {[
            { key: 'scale' as const, label: 'Scale', min: 0.65, max: 1.5, step: 0.05 },
            { key: 'brightness' as const, label: 'Brightness', min: 0.55, max: 1.6, step: 0.05 },
            { key: 'glowIntensity' as const, label: 'Glow / Bloom', min: 0, max: 1.6, step: 0.05 },
            { key: 'animationSpeed' as const, label: 'Animation Speed', min: 0.4, max: 2.0, step: 0.05 },
            { key: 'audioSensitivity' as const, label: 'Audio Sensitivity', min: 0.4, max: 2.2, step: 0.05 },
          ].map((sl) => (
            <label key={sl.key} className="block space-y-1">
              <div
                className="flex justify-between text-[10px] uppercase tracking-[0.14em] text-white/70"
                style={{ fontFamily: 'var(--font-hud)' }}
              >
                <span>{sl.label}</span>
                <span className="tabular-nums text-white">{activeProfile[sl.key].toFixed(2)}</span>
              </div>
              <input
                type="range"
                min={sl.min}
                max={sl.max}
                step={sl.step}
                value={activeProfile[sl.key]}
                onChange={(e) =>
                  onUpdateProfile(selectedHologram, { [sl.key]: Number(e.target.value) })
                }
                className="ultron-slider w-full cursor-pointer"
              />
            </label>
          ))}

          <div className="grid grid-cols-2 gap-2 pt-1">
            <button
              type="button"
              onClick={() =>
                onUpdateProfile(selectedHologram, { showBackground: !activeProfile.showBackground })
              }
              className={`min-h-[34px] rounded-lg border text-[10px] uppercase tracking-[0.12em] cursor-pointer ${
                activeProfile.showBackground
                  ? 'border-[#00E5FF]/60 bg-[#00E5FF]/10 text-white'
                  : 'border-white/15 text-white/60'
              }`}
              style={{ fontFamily: 'var(--font-hud)' }}
            >
              Mountains: {activeProfile.showBackground ? 'ON' : 'OFF'}
            </button>
            <button
              type="button"
              onClick={() =>
                onUpdateProfile(selectedHologram, { showHudRings: !activeProfile.showHudRings })
              }
              className={`min-h-[34px] rounded-lg border text-[10px] uppercase tracking-[0.12em] cursor-pointer ${
                activeProfile.showHudRings
                  ? 'border-[#00E5FF]/60 bg-[#00E5FF]/10 text-white'
                  : 'border-white/15 text-white/60'
              }`}
              style={{ fontFamily: 'var(--font-hud)' }}
            >
              HUD Rings: {activeProfile.showHudRings ? 'ON' : 'OFF'}
            </button>
          </div>

          <button
            type="button"
            onClick={() => onResetProfile(selectedHologram)}
            className="w-full min-h-[36px] rounded-lg border border-white/15 bg-white/5 hover:bg-white/10 text-[10px] uppercase tracking-[0.16em] text-white/80 flex items-center justify-center gap-1.5 cursor-pointer"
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
