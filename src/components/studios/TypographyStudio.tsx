import React, { useState } from 'react';
import { AlignCenter, AlignLeft, AlignRight, Check, RotateCcw, Type, X } from 'lucide-react';
import {
  DEFAULT_TYPOGRAPHY_SETTINGS,
  FONT_CATALOG,
  FONT_SLOT_META,
  applyTypographyCssVars,
  cloneTypography,
  getFontItem,
  saveTypographySettings,
  type FontOptionId,
  type FontSlotId,
  type TextAlignOption,
  type TypographySettings,
} from '../../utils/typographySettings';

interface TypographyStudioProps {
  current: TypographySettings;
  onApply: (next: TypographySettings) => void;
  onClose?: () => void;
}

export const TypographyStudio: React.FC<TypographyStudioProps> = ({
  current,
  onApply,
  onClose,
}) => {
  const [draft, setDraft] = useState<TypographySettings>(() => cloneTypography(current));
  const [activeSlot, setActiveSlot] = useState<FontSlotId>('brand');
  const [appliedFlash, setAppliedFlash] = useState(false);

  const previewFont = (slot: FontSlotId) => getFontItem(draft.slots[slot]).familyCss;

  const setSlotFont = (slot: FontSlotId, fontId: FontOptionId) => {
    setDraft((prev) => ({
      ...prev,
      slots: { ...prev.slots, [slot]: fontId },
    }));
  };

  const handleApply = () => {
    applyTypographyCssVars(draft);
    saveTypographySettings(draft);
    onApply(cloneTypography(draft));
    setAppliedFlash(true);
    window.setTimeout(() => setAppliedFlash(false), 1800);
  };

  const handleRestore = () => {
    const def = cloneTypography(DEFAULT_TYPOGRAPHY_SETTINGS);
    setDraft(def);
    applyTypographyCssVars(def);
    saveTypographySettings(def);
    onApply(def);
  };

  const handleCancel = () => {
    setDraft(cloneTypography(current));
    onClose?.();
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2 border-b border-[var(--moshi-divider)] pb-3">
        <div className="flex items-center gap-2 min-w-0">
          <Type className="w-4 h-4 text-[var(--moshi-accent)] shrink-0" />
          <div className="min-w-0">
            <h3 className="text-xs font-mono uppercase tracking-[0.18em] text-[var(--moshi-text)] truncate">
              Typography Studio
            </h3>
            <p className="text-[10px] text-[var(--moshi-muted)]">
              Assign local custom fonts per slot with live preview
            </p>
          </div>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={handleCancel}
            aria-label="Close Typography Studio"
            className="w-8 h-8 rounded-full moshi-glass-subtle hover:border-[rgba(var(--moshi-accent-rgb),0.5)] flex items-center justify-center text-[var(--moshi-muted)] hover:text-[var(--moshi-text)] cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Live Preview Canvas */}
      <div
        className="moshi-glass-subtle rounded-2xl p-4 space-y-2.5 overflow-hidden"
        style={{ textAlign: draft.alignment }}
      >
        <div className="flex items-center justify-between gap-2 text-[10px] uppercase tracking-[0.16em] text-[var(--moshi-muted)]">
          <span style={{ fontFamily: previewFont('hud') }}>LIVE PREVIEW · 0123456789</span>
          <span style={{ fontFamily: previewFont('hud') }}>{Math.round(draft.sizeScale * 100)}%</span>
        </div>

        <div
          className="text-2xl sm:text-3xl tracking-wide text-[var(--moshi-text)] break-words"
          style={{
            fontFamily: previewFont('brand'),
            fontWeight: draft.weight,
            letterSpacing: `${draft.letterSpacingEm}em`,
            lineHeight: draft.lineHeight,
          }}
        >
          AVEYLO · Aveylo Tech Co.
        </div>

        <div
          className="text-3xl leading-tight text-[var(--moshi-accent)]"
          style={{ fontFamily: previewFont('signature') }}
        >
          Aveylo
        </div>

        <div
          className="text-sm text-[var(--moshi-text)]"
          style={{
            fontFamily: previewFont('heading'),
            letterSpacing: `${draft.letterSpacingEm}em`,
          }}
        >
          ULTRON BEAST MODE
        </div>

        <p
          className="text-xs sm:text-sm text-[var(--moshi-text-soft)] break-words"
          style={{
            fontFamily: previewFont('chat'),
            fontWeight: draft.weight,
            letterSpacing: `${draft.letterSpacingEm}em`,
            lineHeight: draft.lineHeight,
          }}
        >
          {draft.previewText}
        </p>

        <input
          type="text"
          value={draft.previewText}
          onChange={(e) => setDraft((prev) => ({ ...prev, previewText: e.target.value }))}
          placeholder="Type custom preview text..."
          maxLength={120}
          className="w-full min-h-[36px] px-3 rounded-lg moshi-glass-input text-xs text-[var(--moshi-text)]"
        />
      </div>

      {/* Element Slot Selector */}
      <div className="space-y-2">
        <span className="text-[10px] font-mono uppercase tracking-[0.16em] text-[var(--moshi-muted)] block">
          Target UI Element
        </span>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
          {FONT_SLOT_META.map((slot) => {
            const active = activeSlot === slot.id;
            return (
              <button
                key={slot.id}
                type="button"
                onClick={() => setActiveSlot(slot.id)}
                className={`min-h-[36px] px-2.5 rounded-xl text-[10px] uppercase tracking-[0.08em] text-left cursor-pointer border transition-colors ${
                  active
                    ? 'moshi-glass-accent text-[var(--moshi-text)]'
                    : 'bg-[var(--moshi-surface-tint)] border-[var(--moshi-divider)] text-[var(--moshi-muted)] hover:text-[var(--moshi-text)]'
                }`}
              >
                <span className="block truncate">{slot.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Font Picker Cards for Active Slot */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        {FONT_CATALOG.map((font) => {
          const selected = draft.slots[activeSlot] === font.id;
          return (
            <button
              key={font.id}
              type="button"
              onClick={() => setSlotFont(activeSlot, font.id)}
              className={`min-h-[60px] px-3 py-2 rounded-xl border text-left transition-all cursor-pointer ${
                selected
                  ? 'border-[var(--moshi-accent)] bg-[rgba(var(--moshi-accent-rgb),0.16)] text-[var(--moshi-text)]'
                  : 'border-[var(--moshi-divider)] bg-[var(--moshi-surface-tint)] text-[var(--moshi-text-soft)] hover:border-[rgba(var(--moshi-accent-rgb),0.45)]'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm truncate" style={{ fontFamily: font.familyCss }}>
                  {font.label}
                </span>
                {selected && <Check className="w-3.5 h-3.5 text-[var(--moshi-accent)] shrink-0" />}
              </div>
              <span className="block text-[10px] text-[var(--moshi-muted)] truncate mt-0.5">
                {font.shortNote} · {font.licenseNote}
              </span>
            </button>
          );
        })}
      </div>

      {/* Fine Typography Controls */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
        <label className="space-y-1">
          <div className="flex justify-between text-[10px] font-mono uppercase tracking-[0.12em] text-[var(--moshi-muted)]">
            <span>Size Scale</span>
            <span className="tabular-nums text-[var(--moshi-accent)]">
              {Math.round(draft.sizeScale * 100)}%
            </span>
          </div>
          <input
            type="range"
            min={0.85}
            max={1.25}
            step={0.05}
            value={draft.sizeScale}
            onChange={(e) => setDraft((p) => ({ ...p, sizeScale: Number(e.target.value) }))}
            className="moshi-slider w-full cursor-pointer"
          />
        </label>

        <label className="space-y-1">
          <div className="flex justify-between text-[10px] font-mono uppercase tracking-[0.12em] text-[var(--moshi-muted)]">
            <span>Letter Spacing</span>
            <span className="tabular-nums text-[var(--moshi-accent)]">
              {draft.letterSpacingEm.toFixed(2)}em
            </span>
          </div>
          <input
            type="range"
            min={-0.02}
            max={0.12}
            step={0.01}
            value={draft.letterSpacingEm}
            onChange={(e) => setDraft((p) => ({ ...p, letterSpacingEm: Number(e.target.value) }))}
            className="moshi-slider w-full cursor-pointer"
          />
        </label>

        <label className="space-y-1">
          <div className="flex justify-between text-[10px] font-mono uppercase tracking-[0.12em] text-[var(--moshi-muted)]">
            <span>Line Height</span>
            <span className="tabular-nums text-[var(--moshi-accent)]">
              {draft.lineHeight.toFixed(2)}
            </span>
          </div>
          <input
            type="range"
            min={1.2}
            max={1.8}
            step={0.05}
            value={draft.lineHeight}
            onChange={(e) => setDraft((p) => ({ ...p, lineHeight: Number(e.target.value) }))}
            className="moshi-slider w-full cursor-pointer"
          />
        </label>

        <div className="space-y-1">
          <span className="text-[10px] font-mono uppercase tracking-[0.12em] text-[var(--moshi-muted)] block">
            Weight &amp; Alignment
          </span>
          <div className="flex items-center gap-1.5 flex-wrap">
            {([400, 500, 600, 700] as const).map((w) => (
              <button
                key={w}
                type="button"
                onClick={() => setDraft((p) => ({ ...p, weight: w }))}
                className={`min-h-[30px] px-2 rounded-lg text-[10px] border cursor-pointer ${
                  draft.weight === w
                    ? 'border-[var(--moshi-accent)] text-[var(--moshi-text)] bg-[rgba(var(--moshi-accent-rgb),0.18)]'
                    : 'border-[var(--moshi-divider)] text-[var(--moshi-muted)]'
                }`}
              >
                {w}
              </button>
            ))}
            {(
              [
                { id: 'left' as TextAlignOption, Icon: AlignLeft },
                { id: 'center' as TextAlignOption, Icon: AlignCenter },
                { id: 'right' as TextAlignOption, Icon: AlignRight },
              ] as const
            ).map(({ id, Icon }) => (
              <button
                key={id}
                type="button"
                aria-label={`Align ${id}`}
                onClick={() => setDraft((p) => ({ ...p, alignment: id }))}
                className={`w-8 h-[30px] rounded-lg border flex items-center justify-center cursor-pointer ${
                  draft.alignment === id
                    ? 'border-[var(--moshi-accent)] text-[var(--moshi-text)] bg-[rgba(var(--moshi-accent-rgb),0.18)]'
                    : 'border-[var(--moshi-divider)] text-[var(--moshi-muted)]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Actions */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--moshi-divider)]">
        <button
          type="button"
          onClick={handleRestore}
          className="min-h-[38px] px-3.5 rounded-xl moshi-glass-subtle hover:border-[rgba(var(--moshi-accent-rgb),0.5)] text-[11px] uppercase tracking-[0.12em] text-[var(--moshi-text-soft)] inline-flex items-center gap-1.5 cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>Restore</span>
        </button>

        <div className="flex items-center gap-2">
          {onClose && (
            <button
              type="button"
              onClick={handleCancel}
              className="min-h-[38px] px-3.5 rounded-xl moshi-glass-subtle text-[11px] uppercase tracking-[0.12em] text-[var(--moshi-muted)] hover:text-[var(--moshi-text)] cursor-pointer"
            >
              Cancel
            </button>
          )}
          <button
            type="button"
            onClick={handleApply}
            className="moshi-primary-cta min-h-[38px] px-5 rounded-xl text-[11px] font-mono uppercase tracking-[0.16em] inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Check className="w-3.5 h-3.5" />
            <span>{appliedFlash ? 'Applied' : 'Apply Typography'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
