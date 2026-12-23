import React from 'react';
import { Check, Eye, RotateCcw, Sparkles } from 'lucide-react';
import {
  HOLOGRAM_CATALOG,
  type AppInterfaceMode,
  type HologramProfile,
  type HologramRendererId,
} from '../../utils/hologramSettings';

interface HologramStudioProps {
  selected: HologramRendererId;
  profiles: Record<HologramRendererId, HologramProfile>;
  onSelect: (id: HologramRendererId) => void;
  onUpdateProfile: (id: HologramRendererId, patch: Partial<HologramProfile>) => void;
  onResetProfile: (id: HologramRendererId) => void;
  onPreviewInMode?: (mode: AppInterfaceMode) => void;
}

/** Lightweight SVG icon previews so we never mount multiple heavy WebGL contexts at once. */
const PreviewGlyph: React.FC<{ id: HologramRendererId; accent: string }> = ({ id, accent }) => {
  if (id === 'sentinel_humanoid') {
    return (
      <svg viewBox="0 0 64 64" className="w-11 h-11 shrink-0" aria-hidden="true">
        <path
          d="M32 10c7 0 11 6 11 14 0 7-4 13-11 14-7-1-11-7-11-14 0-8 4-14 11-14zM14 54c1-9 9-14 18-14s17 5 18 14"
          fill="none"
          stroke={accent}
          strokeWidth="1.8"
        />
        <circle cx="32" cy="24" r="3" fill={accent} opacity="0.9" />
        <path d="M22 22h20M23 28h18M27 33h10" stroke={accent} strokeWidth="0.9" opacity="0.5" />
      </svg>
    );
  }
  if (id === 'openultron_orb') {
    return (
      <svg viewBox="0 0 64 64" className="w-11 h-11 shrink-0" aria-hidden="true">
        <circle cx="32" cy="32" r="21" fill="none" stroke={accent} strokeWidth="1.4" strokeDasharray="3 3" />
        <circle cx="32" cy="32" r="14" fill={accent} opacity="0.18" />
        <circle cx="32" cy="32" r="7" fill={accent} opacity="0.7" />
        <ellipse cx="32" cy="32" rx="22" ry="8" fill="none" stroke={accent} strokeWidth="1" opacity="0.65" transform="rotate(-24 32 32)" />
      </svg>
    );
  }
  if (id === 'ultron_reactor_v2') {
    return (
      <svg viewBox="0 0 64 64" className="w-11 h-11 shrink-0" aria-hidden="true">
        <circle cx="32" cy="32" r="22" fill="none" stroke={accent} strokeWidth="2" strokeDasharray="16 8" />
        <circle cx="32" cy="32" r="15" fill="none" stroke={accent} strokeWidth="1.2" opacity="0.7" />
        <circle cx="32" cy="32" r="6" fill="none" stroke={accent} strokeWidth="2" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 64 64" className="w-11 h-11 shrink-0" aria-hidden="true">
      <circle cx="32" cy="32" r="18" fill={accent} opacity="0.2" stroke={accent} strokeWidth="1.6" />
      <circle cx="32" cy="32" r="9" fill={accent} opacity="0.65" />
    </svg>
  );
};

export const HologramStudio: React.FC<HologramStudioProps> = ({
  selected,
  profiles,
  onSelect,
  onUpdateProfile,
  onResetProfile,
  onPreviewInMode,
}) => {
  const active = profiles[selected];
  const accent = active.colorMode === 'cyan' ? '#00E5FF' : '#FF2038';

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2 border-b border-[var(--moshi-divider)] pb-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <Sparkles className="w-4 h-4 text-[var(--moshi-accent)] shrink-0" />
          <div className="min-w-0">
            <h3 className="text-xs font-mono uppercase tracking-[0.18em] text-[var(--moshi-text)] truncate">
              Hologram Studio
            </h3>
            <p className="text-[10px] text-[var(--moshi-muted)]">
              4 independent renderers · saved per-renderer profiles
            </p>
          </div>
        </div>
        {onPreviewInMode && (
          <button
            type="button"
            onClick={() =>
              onPreviewInMode(selected === 'sentinel_humanoid' ? 'sentinel' : 'beast')
            }
            className="min-h-[32px] px-3 rounded-lg moshi-glass-accent text-[10px] uppercase tracking-[0.12em] text-[var(--moshi-text)] inline-flex items-center gap-1.5 cursor-pointer shrink-0"
          >
            <Eye className="w-3 h-3" />
            <span>Open Live</span>
          </button>
        )}
      </div>

      {/* 4 Renderer Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        {HOLOGRAM_CATALOG.map((item) => {
          const isSelected = selected === item.id;
          const itemAccent = profiles[item.id].colorMode === 'cyan' ? '#00E5FF' : '#FF2038';
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelect(item.id)}
              className={`p-3 rounded-2xl border text-left flex items-center gap-3 cursor-pointer transition-all ${
                isSelected
                  ? 'border-[var(--moshi-accent)] bg-[rgba(var(--moshi-accent-rgb),0.14)] text-[var(--moshi-text)]'
                  : 'border-[var(--moshi-divider)] bg-[var(--moshi-surface-tint)] text-[var(--moshi-text-soft)] hover:border-[rgba(var(--moshi-accent-rgb),0.45)]'
              }`}
            >
              <PreviewGlyph id={item.id} accent={itemAccent} />
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-1.5">
                  <span className="text-[10px] tracking-[0.16em] text-[var(--moshi-accent)]">
                    {item.code}
                  </span>
                  {isSelected && <Check className="w-3.5 h-3.5 text-[var(--moshi-accent)] shrink-0" />}
                </div>
                <p className="text-xs truncate">{item.name}</p>
                <p className="text-[10px] text-[var(--moshi-muted)] truncate mt-0.5">{item.engine}</p>
              </div>
            </button>
          );
        })}
      </div>

      {/* Independent Profile Controls for Selected Renderer */}
      <div className="moshi-glass-subtle rounded-2xl p-3.5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[10px] uppercase tracking-[0.14em] text-[var(--moshi-text-soft)]">
            Customize: {HOLOGRAM_CATALOG.find((h) => h.id === selected)?.name}
          </span>
          <button
            type="button"
            onClick={() => onResetProfile(selected)}
            className="text-[10px] uppercase tracking-[0.1em] text-[var(--moshi-muted)] hover:text-[var(--moshi-text)] inline-flex items-center gap-1 cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Reset</span>
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2">
          {(['crimson', 'cyan'] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => onUpdateProfile(selected, { colorMode: m })}
              className={`min-h-[34px] rounded-lg border text-[10px] uppercase tracking-[0.12em] cursor-pointer ${
                active.colorMode === m
                  ? m === 'cyan'
                    ? 'border-[#00E5FF] bg-[#00E5FF]/15 text-[#0891B2] dark:text-[#00E5FF]'
                    : 'border-[#FF2038] bg-[#FF2038]/15 text-[#DC2626] dark:text-[#FF7B89]'
                  : 'border-[var(--moshi-divider)] text-[var(--moshi-muted)]'
              }`}
            >
              {m === 'cyan' ? 'Ultron Cyan' : 'Crimson Core'}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {[
            { key: 'scale' as const, label: 'Scale', min: 0.65, max: 1.5, step: 0.05 },
            { key: 'brightness' as const, label: 'Brightness', min: 0.55, max: 1.6, step: 0.05 },
            { key: 'bloomStrength' as const, label: 'Bloom', min: 0, max: 1.6, step: 0.05 },
            { key: 'glowIntensity' as const, label: 'Glow', min: 0, max: 1.6, step: 0.05 },
            { key: 'particleDensity' as const, label: 'Particle Density', min: 0.3, max: 1.2, step: 0.05 },
            { key: 'audioSensitivity' as const, label: 'Audio Sensitivity', min: 0.4, max: 2.2, step: 0.05 },
          ].map((sl) => (
            <label key={sl.key} className="space-y-1 block">
              <div className="flex justify-between text-[10px] font-mono uppercase tracking-[0.1em] text-[var(--moshi-muted)]">
                <span>{sl.label}</span>
                <span className="tabular-nums" style={{ color: accent }}>
                  {active[sl.key].toFixed(2)}
                </span>
              </div>
              <input
                type="range"
                min={sl.min}
                max={sl.max}
                step={sl.step}
                value={active[sl.key]}
                onChange={(e) => onUpdateProfile(selected, { [sl.key]: Number(e.target.value) })}
                className="moshi-slider w-full cursor-pointer"
              />
            </label>
          ))}
        </div>
      </div>
    </div>
  );
};
