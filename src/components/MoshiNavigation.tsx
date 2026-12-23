import React from 'react';
import {
  Cpu,
  Database,
  Mic,
  Radio,
  SlidersHorizontal,
} from 'lucide-react';
import type { NavSection } from '../types/moshi';

import type { AppInterfaceMode } from '../utils/hologramSettings';

interface MoshiNavigationProps {
  activeSection: NavSection;
  onSelect: (section: NavSection) => void;
  unreadCount?: number;
  interfaceMode?: AppInterfaceMode;
  onSwitchMode?: (mode: AppInterfaceMode) => void;
}

const NAV_ITEMS: {
  id: NavSection;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: 'HOME', label: 'CORE', icon: Radio },
  { id: 'CHAT', label: 'VOICE', icon: Mic },
  { id: 'MEMORY', label: 'MEMORY', icon: Database },
  { id: 'AUTOMATION', label: 'AGENT', icon: Cpu },
  { id: 'SETTINGS', label: 'CONFIG', icon: SlidersHorizontal },
];

export const MoshiNavigation: React.FC<MoshiNavigationProps> = ({
  activeSection,
  onSelect,
  unreadCount = 0,
  interfaceMode = 'classic',
  onSwitchMode,
}) => {
  return (
    <>
      {/* Desktop Frosted-Glass Side Rail */}
      <aside
        aria-label="Primary navigation"
        className="hidden md:flex md:w-52 md:shrink-0 md:flex-col md:justify-between moshi-glass border-y-0 border-l-0 rounded-none p-4 z-30"
      >
        <div>
          <div className="px-2.5 pt-2 pb-6 border-b border-[var(--moshi-divider)] mb-5">
            <div className="flex items-baseline gap-2">
              <span
                className="text-base tracking-[0.2em] text-[var(--moshi-text)]"
                style={{ fontFamily: 'var(--font-brand)' }}
              >
                AVEYLO
              </span>
            </div>
            <p
              className="text-[10px] tracking-[0.18em] text-[var(--moshi-muted)] mt-1.5 uppercase"
              style={{ fontFamily: 'var(--font-hud)' }}
            >
              AVEYLO TECH CO.
            </p>
          </div>

          <nav className="space-y-1.5">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = activeSection === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelect(item.id)}
                  aria-current={active ? 'page' : undefined}
                  className={`w-full min-h-[42px] px-3.5 rounded-xl flex items-center justify-between text-[11px] tracking-[0.16em] transition-all duration-200 cursor-pointer whitespace-nowrap ${
                    active
                      ? 'moshi-glass-accent text-[var(--moshi-text)]'
                      : 'text-[var(--moshi-muted)] hover:text-[var(--moshi-text)] hover:bg-[var(--moshi-surface-tint)] border border-transparent'
                  }`}
                  style={{ fontFamily: 'var(--font-button)' }}
                >
                  <span className="flex items-center gap-3">
                    <Icon
                      className={`w-4 h-4 shrink-0 ${
                        active ? 'text-[var(--moshi-accent)]' : ''
                      }`}
                    />
                    <span>{item.label}</span>
                  </span>
                  {item.id === 'CHAT' && unreadCount > 0 && (
                    <span className="text-[10px] tabular-nums text-[var(--moshi-accent)]">
                      {unreadCount}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="space-y-2.5 pt-4 border-t border-[var(--moshi-divider)]">
          {onSwitchMode && (
            <div className="space-y-1.5">
              <p
                className="px-1 text-[10px] tracking-[0.16em] text-[var(--moshi-subtle)] uppercase"
                style={{ fontFamily: 'var(--font-hud)' }}
              >
                Interface Mode
              </p>
              <div className="grid grid-cols-3 gap-1">
                {(
                  [
                    { id: 'classic' as AppInterfaceMode, label: 'CLASSIC' },
                    { id: 'sentinel' as AppInterfaceMode, label: 'SENT' },
                    { id: 'beast' as AppInterfaceMode, label: 'BEAST' },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => onSwitchMode(m.id)}
                    className={`min-h-[30px] rounded-lg border text-[10px] tracking-[0.08em] uppercase cursor-pointer transition-colors ${
                      interfaceMode === m.id
                        ? 'border-[var(--moshi-accent)] bg-[rgba(var(--moshi-accent-rgb),0.18)] text-[var(--moshi-text)]'
                        : 'border-[var(--moshi-divider)] text-[var(--moshi-muted)] hover:text-[var(--moshi-text)]'
                    }`}
                    style={{ fontFamily: 'var(--font-button)' }}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>
          )}
          <p
            className="px-2 text-xl leading-none text-[var(--moshi-accent)]"
            style={{ fontFamily: 'var(--font-signature)' }}
          >
            Aveylo
          </p>
        </div>
      </aside>

      {/* Mobile Floating Frosted-Glass Bottom Dock */}
      <div
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 px-3 pointer-events-none"
        style={{ paddingBottom: 'max(10px, env(safe-area-inset-bottom))' }}
      >
        <nav
          aria-label="Mobile navigation"
          className="pointer-events-auto moshi-glass-chrome rounded-2xl max-w-md mx-auto grid grid-cols-5 h-[58px] items-center px-1"
        >
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelect(item.id)}
                aria-current={active ? 'page' : undefined}
                className={`relative min-h-[44px] h-[46px] mx-0.5 rounded-xl flex flex-col items-center justify-center gap-1 transition-all duration-200 cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-[rgba(var(--moshi-accent-rgb),0.18)] border border-[rgba(var(--moshi-accent-rgb),0.45)] text-[var(--moshi-text)]'
                    : 'text-[var(--moshi-muted)] border border-transparent hover:text-[var(--moshi-text)]'
                }`}
              >
                <Icon
                  className={`w-[17px] h-[17px] shrink-0 ${
                    active ? 'text-[var(--moshi-accent)]' : ''
                  }`}
                />
                <span className="text-[10px] tracking-[0.1em] leading-none">
                  {item.label}
                </span>
              </button>
            );
          })}
        </nav>
      </div>
    </>
  );
};
