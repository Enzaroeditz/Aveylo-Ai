import React, { useRef, useState } from 'react';
import { X } from 'lucide-react';
import type {
  AccentTone,
  CharacterState,
  CharacterViewMode,
  OutfitId,
} from '../types/moshi';
import { YinYangCatReactor } from './YinYangCatReactor';

interface FloatingOrbOverlayProps {
  characterState: CharacterState;
  amplitude: number;
  accentTone?: AccentTone;
  outfit?: OutfitId;
  characterView?: CharacterViewMode;
  reducedMotion?: boolean;
  onActivate: () => void;
  onClose: () => void;
}

export const FloatingOrbOverlay: React.FC<FloatingOrbOverlayProps> = ({
  characterState,
  amplitude,
  accentTone = 'crimson',
  reducedMotion = false,
  onActivate,
  onClose,
}) => {
  const [position, setPosition] = useState({ x: 20, y: 88 });
  const dragRef = useRef<{
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    moved: boolean;
  } | null>(null);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button[data-close-overlay="true"]')) {
      return;
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origX: position.x,
      origY: position.y,
      moved: false,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current) return;
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    if (Math.abs(dx) > 6 || Math.abs(dy) > 6) {
      dragRef.current.moved = true;
    }
    const maxX = Math.max(12, window.innerWidth - 64);
    const maxY = Math.max(12, window.innerHeight - 64);
    setPosition({
      x: Math.min(maxX, Math.max(12, dragRef.current.origX + dx)),
      y: Math.min(maxY, Math.max(12, dragRef.current.origY + dy)),
    });
  };

  const handlePointerUp = () => {
    if (dragRef.current && !dragRef.current.moved) {
      onActivate();
    }
    dragRef.current = null;
  };

  return (
    <div
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      style={{
        transform: `translate3d(${position.x}px, ${position.y}px, 0)`,
      }}
      className="moshi-glass fixed top-0 left-0 z-50 w-[52px] h-[52px] rounded-full border-[rgba(126,249,255,0.42)] shadow-[0_8px_20px_rgba(0,0,0,0.55),0_0_12px_rgba(var(--moshi-accent-rgb),0.24),inset_0_0_10px_rgba(126,249,255,0.12)] select-none touch-none cursor-grab active:cursor-grabbing flex items-center justify-center"
      role="dialog"
      aria-label="MOSHI Floating Reactor"
    >
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-[3px] rounded-full border border-[rgba(255,255,255,0.16)]"
      />
      <YinYangCatReactor
        state={characterState}
        amplitude={amplitude}
        accentTone={accentTone}
        size={42}
        reducedMotion={reducedMotion}
      />
      <button
        type="button"
        data-close-overlay="true"
        onClick={(e) => {
          e.stopPropagation();
          onClose();
        }}
        aria-label="Close overlay"
        className="moshi-glass-chrome absolute -top-1 -right-1 w-[18px] h-[18px] rounded-full text-[var(--moshi-text)] hover:text-[var(--moshi-accent)] hover:border-[rgba(var(--moshi-accent-rgb),0.7)] flex items-center justify-center transition-colors cursor-pointer"
      >
        <X className="w-2.5 h-2.5" />
      </button>
    </div>
  );
};
