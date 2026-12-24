import React, { useEffect, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Download,
  Info,
  KeyRound,
  PhoneIncoming,
  Play,
  Plus,
  RotateCcw,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Trash2,
  Type,
  Undo2,
  X,
  Zap,
} from 'lucide-react';
import {
  checkNativeConnection,
  clearNativeApiKey,
  configureNativeApiKey,
  getNativeBridgeState,
  isAndroidNativeHost,
  openNativeAccessibilitySettings,
  openNativeAppSettings,
  openNativeBatterySettings,
  openNativeOverlaySettings,
  subscribeNativeEvent,
  type MoshiNativeState,
} from '../bridge/moshiNativeBridge';
import {
  applyThemeCssVars,
  MOSHI_GLASS_PANEL,
  MOSHI_GLASS_SUBTLE,
} from '../theme/moshiTheme';
import {
  LANGUAGE_OPTIONS,
  MODEL_OPTIONS,
  ORB_INTENSITY_OPTIONS,
  RESPONSE_LENGTH_OPTIONS,
  THEME_OPTIONS,
  VOICE_OPTIONS,
  VOICE_STYLE_OPTIONS,
  type AccentTone,
  type ModelOption,
  type MoshiSettings,
  type OrbIntensity,
  type PersonalityMode,
  type PreferredLanguage,
  type PrimeContact,
  type ResponseLength,
  type VoiceName,
  type VoiceStyle,
} from '../types/moshi';
import { clampSpeechRate } from '../utils/storage';
import { PUBLIC_BRANDING, THIRD_PARTY_CREDITS } from '../config/identity';
import { HologramStudio } from './studios/HologramStudio';
import { TypographyStudio } from './studios/TypographyStudio';
import {
  restoreDefaultStartupSettings,
  type AppInterfaceMode,
  type HologramProfile,
  type HologramRendererId,
  type PerformanceProfile,
  type StartupSettings,
} from '../utils/hologramSettings';
import type { TypographySettings } from '../utils/typographySettings';
import { AiEngineManagementPage } from './settings/AiEngineManagementPage';
import type { FavoritePreset } from '../customization/CustomizationTypes';

interface SettingsModalProps {
  settings: MoshiSettings;
  micPermission: 'granted' | 'denied' | 'prompt' | 'unknown';
  speechSupported: boolean;
  isOnline: boolean;
  hasApiKey: boolean | null;
  onRequestMic: () => void;
  onSimulateIncomingCall: (callerName: string) => void;
  onSelectTheme?: (tone: AccentTone) => void;
  onSave: (next: MoshiSettings) => void;
  interfaceMode?: AppInterfaceMode;
  onSwitchMode?: (mode: AppInterfaceMode) => void;
  typographySettings?: TypographySettings;
  onApplyTypography?: (next: TypographySettings) => void;
  selectedHologram?: HologramRendererId;
  hologramProfiles?: Record<HologramRendererId, HologramProfile>;
  onSelectHologram?: (id: HologramRendererId) => void;
  onUpdateHologramProfile?: (id: HologramRendererId, patch: Partial<HologramProfile>) => void;
  onResetHologramProfile?: (id: HologramRendererId) => void;
  startupSettings?: StartupSettings;
  onUpdateStartupSettings?: (patch: Partial<StartupSettings>) => void;
  onReplayStartup?: (variant: 'brand' | 'beast') => void;
  performanceProfile?: PerformanceProfile;
  onChangePerformance?: (profile: PerformanceProfile) => void;
  onExportData?: () => void;
  onOpenDiagnostics?: () => void;
  canUndo?: boolean;
  onUndoLastSetting?: () => void;
  presets?: FavoritePreset[];
  onSavePreset?: (name: string) => void;
  onApplyPreset?: (id: string) => void;
  onDeletePreset?: (id: string) => void;
  openAiEngineInitially?: boolean;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  settings,
  micPermission,
  speechSupported,
  isOnline,
  hasApiKey,
  onRequestMic,
  onSimulateIncomingCall,
  onSelectTheme,
  onSave,
  interfaceMode = 'classic',
  onSwitchMode,
  typographySettings,
  onApplyTypography,
  selectedHologram,
  hologramProfiles,
  onSelectHologram,
  onUpdateHologramProfile,
  onResetHologramProfile,
  startupSettings,
  onUpdateStartupSettings,
  onReplayStartup,
  performanceProfile = 'auto',
  onChangePerformance,
  onExportData,
  onOpenDiagnostics,
  canUndo = false,
  onUndoLastSetting,
  presets = [],
  onSavePreset,
  onApplyPreset,
  onDeletePreset,
  openAiEngineInitially = false,
}) => {
  const [showAiEnginePage, setShowAiEnginePage] = useState(openAiEngineInitially);
  const [showPrivateEmail, setShowPrivateEmail] = useState(false);
  const [presetNameInput, setPresetNameInput] = useState('');
  const [openHologramStudio, setOpenHologramStudio] = useState(false);
  const [openTypographyStudio, setOpenTypographyStudio] = useState(false);
  const [userName, setUserName] = useState(settings.userName);
  const [modelOption, setModelOption] = useState<ModelOption>(settings.modelOption);
  const [voice, setVoice] = useState<VoiceName>(settings.voice);
  const [voiceStyle, setVoiceStyle] = useState<VoiceStyle>(settings.voiceStyle);
  const [speechRate, setSpeechRate] = useState<number>(settings.speechRate);
  const [personality, setPersonality] = useState<PersonalityMode>(settings.personality);
  const [preferredLanguage, setPreferredLanguage] = useState<PreferredLanguage>(
    settings.preferredLanguage
  );
  const [responseLength, setResponseLength] = useState<ResponseLength>(
    settings.responseLength
  );
  const [accentTone, setAccentTone] = useState<AccentTone>(settings.accentTone);
  const [orbIntensity, setOrbIntensity] = useState<OrbIntensity>(settings.orbIntensity);
  const [reducedMotion, setReducedMotion] = useState(settings.reducedMotion);
  const [soundEffects, setSoundEffects] = useState(settings.soundEffects);
  const [zenMode, setZenMode] = useState(settings.zenMode);
  const [primeContacts, setPrimeContacts] = useState<PrimeContact[]>(settings.primeContacts);
  const [wakeWordEnabled, setWakeWordEnabled] = useState(settings.wakeWordEnabled);
  const [overlayEnabled, setOverlayEnabled] = useState(settings.overlayEnabled);
  const [savedNotice, setSavedNotice] = useState(false);

  const [showAddDialog, setShowAddDialog] = useState(false);
  const [newName, setNewName] = useState('');
  const [newNumber, setNewNumber] = useState('');

  const androidHost = isAndroidNativeHost();
  const [nativeState, setNativeState] = useState<MoshiNativeState | null>(() =>
    androidHost ? getNativeBridgeState() : null
  );
  const [nativeKeyInput, setNativeKeyInput] = useState('');
  const [nativeKeyNotice, setNativeKeyNotice] = useState('');

  useEffect(() => {
    if (!androidHost) return;
    const refresh = () => setNativeState(getNativeBridgeState());
    const unsubCred = subscribeNativeEvent<{
      ok?: boolean;
      isVerified?: boolean;
      message?: string;
    }>('onCredentialState', (payload) => {
      refresh();
      if (payload.ok && payload.isVerified) {
        setNativeKeyNotice('Key verified and ready.');
      } else if (payload.ok === false) {
        setNativeKeyNotice(payload.message || 'Key verification failed.');
      }
    });
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      unsubCred();
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [androidHost]);

  useEffect(() => {
    setUserName(settings.userName);
    setModelOption(settings.modelOption);
    setVoice(settings.voice);
    setVoiceStyle(settings.voiceStyle);
    setSpeechRate(settings.speechRate);
    setPersonality(settings.personality);
    setPreferredLanguage(settings.preferredLanguage);
    setResponseLength(settings.responseLength);
    setAccentTone(settings.accentTone);
    setOrbIntensity(settings.orbIntensity);
    setReducedMotion(settings.reducedMotion);
    setSoundEffects(settings.soundEffects);
    setZenMode(settings.zenMode);
    setPrimeContacts(settings.primeContacts);
    setWakeWordEnabled(settings.wakeWordEnabled);
    setOverlayEnabled(settings.overlayEnabled);
  }, [settings]);

  const handleAddContact = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = newName.trim();
    const trimmedNumber = newNumber.trim();
    if (!trimmedName || !trimmedNumber) return;
    setPrimeContacts((prev) => [
      ...prev,
      {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        name: trimmedName,
        number: trimmedNumber,
      },
    ]);
    setNewName('');
    setNewNumber('');
    setShowAddDialog(false);
  };

  const handleDeleteContact = (id: string) => {
    setPrimeContacts((prev) => prev.filter((c) => c.id !== id));
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    onSave({
      userName: userName.trim() || 'Sir',
      modelOption,
      voice,
      voiceStyle,
      speechRate: clampSpeechRate(speechRate),
      personality,
      preferredLanguage,
      responseLength,
      accentTone,
      orbIntensity,
      reducedMotion,
      soundEffects,
      zenMode,
      primeContacts,
      wakeWordEnabled,
      overlayEnabled,
      outfit: settings.outfit,
      characterView: settings.characterView,
    });
    setSavedNotice(true);
    window.setTimeout(() => setSavedNotice(false), 2500);
  };

  const toggleRow = (
    label: string,
    active: boolean,
    onToggle: () => void,
    options?: { disabled?: boolean; offLabel?: string; onLabel?: string }
  ) => (
    <button
      type="button"
      disabled={options?.disabled}
      onClick={onToggle}
      className={`w-full min-h-[44px] px-3.5 rounded-xl flex items-center justify-between text-xs transition-all cursor-pointer disabled:opacity-45 ${
        active
          ? 'moshi-glass-accent text-[var(--moshi-text)] font-medium'
          : `${MOSHI_GLASS_SUBTLE} text-[var(--moshi-text-soft)] hover:border-[rgba(var(--moshi-accent-rgb),0.42)]`
      }`}
    >
      <span>{label}</span>
      <span
        className={`font-mono tracking-[0.16em] text-[10px] uppercase ${
          active ? 'text-[var(--moshi-accent)]' : 'text-[var(--moshi-muted)]'
        }`}
      >
        {active ? (options?.onLabel ?? 'ACTIVE') : (options?.offLabel ?? 'OFF')}
      </span>
    </button>
  );

  if (showAiEnginePage) {
    return (
      <div className="w-full max-w-5xl mx-auto px-4 sm:px-6 pt-4 pb-24 md:py-7">
        <AiEngineManagementPage
          onBack={() => setShowAiEnginePage(false)}
          defaultVoice={voice}
          defaultLanguage={preferredLanguage}
        />
      </div>
    );
  }

  return (
    <div className="w-full max-w-5xl mx-auto px-4 sm:px-6 pt-4 pb-24 md:py-7">
      <header className="moshi-glass-chrome rounded-2xl mb-6 p-5 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[10px] tracking-[0.22em] text-[var(--moshi-accent)] uppercase">
            SYSTEM CONFIGURATION
          </p>
          <h1
            className="text-xl tracking-[0.06em] text-[var(--moshi-text)] mt-1"
            style={{ fontFamily: 'var(--font-brand)' }}
          >
            Config Console
          </h1>
          <p className="text-xs text-[var(--moshi-muted)] mt-0.5">
            Synced with voice commands — try saying &ldquo;Ultron Beast Mode on, voice Kore, aur UT Breado Sans lagao&rdquo;
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {onUndoLastSetting && (
            <button
              type="button"
              disabled={!canUndo}
              onClick={onUndoLastSetting}
              className={`${MOSHI_GLASS_SUBTLE} min-h-[36px] px-3 rounded-full inline-flex items-center gap-1.5 text-[10px] uppercase tracking-[0.12em] text-[var(--moshi-text-soft)] disabled:opacity-40 cursor-pointer`}
            >
              <Undo2 className="w-3.5 h-3.5" />
              <span>Undo</span>
            </button>
          )}
          {savedNotice && (
            <span className="moshi-glass-accent inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] tracking-[0.14em] uppercase text-[var(--moshi-text)] shrink-0">
              <Check className="w-3.5 h-3.5 text-[var(--moshi-accent)]" />
              <span>SAVED</span>
            </span>
          )}
        </div>
      </header>

      {/* Dedicated AI Engine & API Management Entry Card */}
      <button
        type="button"
        onClick={() => setShowAiEnginePage(true)}
        className={`${MOSHI_GLASS_PANEL} w-full mb-6 p-4 flex items-center justify-between gap-4 text-left border-[rgba(var(--moshi-accent-rgb),0.45)] hover:border-[rgba(var(--moshi-accent-rgb),0.8)] transition-all cursor-pointer`}
      >
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl moshi-glass-accent flex items-center justify-center shrink-0">
            <Zap className="w-5 h-5 text-[var(--moshi-accent)]" />
          </div>
          <div className="min-w-0">
            <p className="text-xs uppercase tracking-[0.16em] text-[var(--moshi-accent)]">
              AI Engine &amp; API Management
            </p>
            <p className="text-xs text-[var(--moshi-text-soft)] mt-0.5 truncate">
              Gemini Voice · Grok Primary Brain · Secondary Backup · Custom HTTPS Provider · Smart Failover
            </p>
          </div>
        </div>
        <span className="moshi-glass-accent px-3 py-1.5 rounded-full text-[10px] uppercase tracking-[0.12em] text-[var(--moshi-text)] shrink-0">
          Manage →
        </span>
      </button>

      <form onSubmit={handleSave} className="space-y-6">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Column 1: Voice, Personality, Theme & Reactor */}
          <div className="space-y-6">
            {/* Voice Engine & Identity */}
            <section className={`${MOSHI_GLASS_PANEL} p-5 space-y-4`}>
              <h2 className="text-xs font-mono tracking-[0.2em] uppercase text-[var(--moshi-accent)] border-b border-[var(--moshi-divider)] pb-2.5">
                01 · Companion &amp; Voice Engine
              </h2>

              <div>
                <label
                  htmlFor="moshi-user-name"
                  className="block text-[10px] font-mono uppercase tracking-[0.16em] text-[var(--moshi-muted)] mb-1.5"
                >
                  Operator Name
                </label>
                <input
                  id="moshi-user-name"
                  type="text"
                  value={userName}
                  onChange={(e) => setUserName(e.target.value)}
                  placeholder="How Aveylo addresses you"
                  className="moshi-glass-input w-full min-h-[44px] px-3.5 rounded-xl text-sm text-[var(--moshi-text)] placeholder:text-[var(--moshi-subtle)]"
                />
              </div>

              <div>
                <span className="block text-[10px] font-mono uppercase tracking-[0.16em] text-[var(--moshi-muted)] mb-2">
                  AI Model Profile
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {MODEL_OPTIONS.map((opt) => {
                    const active = modelOption === opt.value;
                    const match = opt.label.match(/^(.*?)\s*\((.*?)\)$/);
                    const title = match ? match[1] : opt.label;
                    const subtitle = match ? match[2] : 'Audio Engine';
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setModelOption(opt.value)}
                        className={`min-h-[54px] px-3 py-2 rounded-2xl text-left cursor-pointer flex flex-col justify-center ${
                          active
                            ? 'moshi-glass-control-active text-[var(--moshi-accent-ink)]'
                            : 'moshi-glass-control text-[var(--moshi-text)]'
                        }`}
                      >
                        <span className="text-xs leading-tight flex items-center justify-between gap-1.5">
                          <span className="truncate">{title}</span>
                          <span
                            className={`w-2 h-2 rounded-full shrink-0 transition-all ${
                              active
                                ? 'bg-current shadow-[0_0_10px_rgba(255,255,255,0.8),0_0_14px_rgba(var(--moshi-accent-rgb),0.9)]'
                                : 'border border-[var(--moshi-divider)] bg-[var(--moshi-surface-tint)]'
                            }`}
                          />
                        </span>
                        <span
                          className={`text-[10px] tracking-[0.06em] mt-0.5 truncate ${
                            active ? 'opacity-85' : 'text-[var(--moshi-muted)]'
                          }`}
                        >
                          {subtitle}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="moshi-glass-chamber p-3.5 space-y-3.5">
                {/* Official Female MOSHI Voice Profile cards */}
                <div>
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <span className="text-[10px] font-mono uppercase tracking-[0.16em] text-[var(--moshi-text-soft)]">
                      Official Female Voice
                    </span>
                    <span className="text-[10px] font-mono tracking-[0.12em] uppercase px-2 py-0.5 rounded-full moshi-glass-control text-[var(--moshi-accent)]">
                      {VOICE_OPTIONS.find((v) => v.value === voice)?.label ?? 'Aveylo Leda'}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2">
                    {VOICE_OPTIONS.map((opt) => {
                      const active = voice === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          aria-pressed={active}
                          onClick={() => setVoice(opt.value)}
                          className={`min-h-[60px] px-2.5 py-2 rounded-2xl text-left flex flex-col justify-between cursor-pointer ${
                            active
                              ? 'moshi-glass-control-active text-[var(--moshi-accent-ink)]'
                              : 'moshi-glass-control text-[var(--moshi-text)]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1 w-full">
                            <span className="text-xs leading-snug">
                              {opt.label}
                            </span>
                            <span
                              className={`w-2 h-2 rounded-full shrink-0 transition-all ${
                                active
                                  ? 'bg-current shadow-[0_0_10px_rgba(255,255,255,0.85),0_0_14px_rgba(var(--moshi-accent-rgb),0.9)]'
                                  : 'border border-[var(--moshi-divider)] bg-[var(--moshi-surface-tint)]'
                              }`}
                            />
                          </div>
                          <span
                            className={`text-[10px] uppercase tracking-[0.08em] leading-tight mt-0.5 ${
                              active ? 'opacity-85' : 'text-[var(--moshi-muted)]'
                            }`}
                          >
                            {opt.tone}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Speaking Style / Accent glass cards */}
                <div>
                  <span className="block text-[10px] font-mono uppercase tracking-[0.16em] text-[var(--moshi-text-soft)] mb-2">
                    Speaking Style
                  </span>
                  <div className="grid grid-cols-2 gap-2">
                    {VOICE_STYLE_OPTIONS.map((opt) => {
                      const active = voiceStyle === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          aria-pressed={active}
                          onClick={() => setVoiceStyle(opt.value)}
                          className={`min-h-[44px] px-2.5 py-2 rounded-2xl text-xs flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap ${
                            active
                              ? 'moshi-glass-control-active text-[var(--moshi-accent-ink)]'
                              : 'moshi-glass-control text-[var(--moshi-text-soft)] hover:text-[var(--moshi-text)]'
                          }`}
                        >
                          <span
                            className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                              active
                                ? 'bg-current'
                                : 'bg-[var(--moshi-subtle)]/40'
                            }`}
                          />
                          <span className="truncate">{opt.label}</span>
                        </button>
                      );
                    })}
                  </div>
                  {voiceStyle === 'vtuber' && (
                    <p className="text-[11px] text-[var(--moshi-text-soft)] mt-2 leading-relaxed">
                      Warm, playful, natural pacing — powered live by Gemini audio voice Leda.
                    </p>
                  )}
                  {voiceStyle === 'cute_warm' && (
                    <p className="text-[11px] text-[var(--moshi-text-soft)] mt-2 leading-relaxed">
                      Soft, smiling, natural human cadence — no robotic openers or flat pacing. Works in English, Hindi &amp; Hinglish.
                    </p>
                  )}
                  {voiceStyle === 'japanese_girl' && (
                    <p className="text-[11px] text-[var(--moshi-text-soft)] mt-2 leading-relaxed">
                      Warm, sweet, smiling Japanese-accented English with gentle pauses.
                    </p>
                  )}
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[10px] font-mono uppercase tracking-[0.16em]">
                  <label htmlFor="moshi-speech-rate" className="text-[var(--moshi-muted)]">
                    Speech Rate
                  </label>
                  <span className="tabular-nums text-[var(--moshi-accent)]">
                    {speechRate.toFixed(2)}X
                  </span>
                </div>
                <input
                  id="moshi-speech-rate"
                  type="range"
                  min={0.7}
                  max={1.4}
                  step={0.05}
                  value={speechRate}
                  onChange={(e) => setSpeechRate(Number(e.target.value))}
                  className="moshi-slider w-full cursor-pointer"
                />
              </div>
            </section>

            {/* Personality, Language & Response */}
            <section className={`${MOSHI_GLASS_PANEL} p-5 space-y-4`}>
              <h2 className="text-xs font-mono tracking-[0.2em] uppercase text-[var(--moshi-accent)] border-b border-[var(--moshi-divider)] pb-2.5">
                02 · Behavior &amp; Language
              </h2>

              <div>
                <span className="block text-[10px] font-mono uppercase tracking-[0.16em] text-[var(--moshi-muted)] mb-2">
                  Personality Mode
                </span>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { id: 'gf', label: 'Companion' },
                      { id: 'professional', label: 'Pro' },
                      { id: 'assistant', label: 'Assistant' },
                    ] as { id: PersonalityMode; label: string }[]
                  ).map((mode) => (
                    <button
                      key={mode.id}
                      type="button"
                      onClick={() => setPersonality(mode.id)}
                      className={`min-h-[42px] px-2 rounded-xl text-xs font-medium transition-all cursor-pointer whitespace-nowrap ${
                        personality === mode.id
                          ? 'moshi-glass-accent text-[var(--moshi-text)] font-semibold'
                          : `${MOSHI_GLASS_SUBTLE} text-[var(--moshi-muted)] hover:text-[var(--moshi-text)]`
                      }`}
                    >
                      {mode.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <span className="block text-[10px] font-mono uppercase tracking-[0.16em] text-[var(--moshi-muted)] mb-2">
                  Preferred Language
                </span>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {LANGUAGE_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setPreferredLanguage(opt.value)}
                      className={`min-h-[40px] px-2 rounded-xl text-xs font-medium transition-all cursor-pointer ${
                        preferredLanguage === opt.value
                          ? 'moshi-glass-accent text-[var(--moshi-text)] font-semibold'
                          : `${MOSHI_GLASS_SUBTLE} text-[var(--moshi-muted)] hover:text-[var(--moshi-text)]`
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <span className="block text-[10px] font-mono uppercase tracking-[0.16em] text-[var(--moshi-muted)] mb-2">
                  Response Length
                </span>
                <div className="grid grid-cols-3 gap-2">
                  {RESPONSE_LENGTH_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setResponseLength(opt.value)}
                      className={`min-h-[40px] px-2 rounded-xl text-xs font-medium transition-all cursor-pointer ${
                        responseLength === opt.value
                          ? 'moshi-glass-accent text-[var(--moshi-text)] font-semibold'
                          : `${MOSHI_GLASS_SUBTLE} text-[var(--moshi-muted)] hover:text-[var(--moshi-text)]`
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </section>
          </div>

          {/* Column 2: Visual Reactor, Audio, Contacts & Permissions */}
          <div className="space-y-6">
            {/* Appearance, Reactor & SFX */}
            <section className={`${MOSHI_GLASS_PANEL} p-5 space-y-4`}>
              <h2 className="text-xs font-mono tracking-[0.2em] uppercase text-[var(--moshi-accent)] border-b border-[var(--moshi-divider)] pb-2.5">
                03 · Theme, Reactor &amp; Audio
              </h2>

              <div className="space-y-3">
                {(
                  [
                    { key: 'original', heading: 'Original Themes (4)' },
                    { key: 'aveylo', heading: 'Aveylo Collection (4)' },
                  ] as const
                ).map((group) => (
                  <div key={group.key}>
                    <span className="block text-[10px] font-mono uppercase tracking-[0.16em] text-[var(--moshi-muted)] mb-2">
                      {group.heading}
                    </span>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {THEME_OPTIONS.filter((opt) => opt.collection === group.key).map((opt) => {
                        const active = accentTone === opt.value;
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            aria-pressed={active}
                            onClick={() => {
                              setAccentTone(opt.value);
                              applyThemeCssVars(opt.value);
                              onSelectTheme?.(opt.value);
                            }}
                            className={`min-h-[62px] px-3 py-2.5 rounded-2xl text-left flex items-center gap-3 cursor-pointer ${
                              active
                                ? 'moshi-glass-control-active text-[var(--moshi-accent-ink)]'
                                : 'moshi-glass-control text-[var(--moshi-text)]'
                            }`}
                          >
                            <span
                              className="w-8 h-8 rounded-xl shrink-0 border border-white/40"
                              style={{
                                background: `radial-gradient(circle at 30% 25%, ${opt.energyHex} 0%, ${opt.primaryHex} 55%, ${opt.secondaryHex} 100%)`,
                                boxShadow: active
                                  ? `0 0 18px ${opt.primaryHex}88, inset 0 1px 0 rgba(255,255,255,0.55)`
                                  : `inset 0 1px 0 rgba(255,255,255,0.40)`,
                              }}
                            />
                            <span className="min-w-0 flex-1">
                              <span className="flex items-center justify-between gap-1.5">
                                <span className="text-xs truncate">
                                  {opt.label}
                                </span>
                                <span
                                  className={`w-2 h-2 rounded-full shrink-0 ${
                                    active
                                      ? 'bg-current'
                                      : 'bg-[var(--moshi-subtle)]/35'
                                  }`}
                                />
                              </span>
                              <span
                                className={`block text-[10px] tracking-[0.04em] mt-0.5 truncate ${
                                  active ? 'opacity-85' : 'text-[var(--moshi-muted)]'
                                }`}
                              >
                                {opt.tagline}
                              </span>
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>

              <div>
                <span className="block text-[10px] font-mono uppercase tracking-[0.16em] text-[var(--moshi-muted)] mb-2">
                  Reactor Animation Intensity
                </span>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {ORB_INTENSITY_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setOrbIntensity(opt.value)}
                      className={`min-h-[38px] px-2 rounded-xl text-[11px] font-mono uppercase tracking-[0.08em] transition-all cursor-pointer ${
                        orbIntensity === opt.value
                          ? 'moshi-glass-accent text-[var(--moshi-text)] font-semibold'
                          : `${MOSHI_GLASS_SUBTLE} text-[var(--moshi-muted)] hover:text-[var(--moshi-text)]`
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2 pt-1">
                {toggleRow('Zen Mode (minimal HUD)', zenMode, () => setZenMode((v) => !v))}
                {toggleRow('Sound Effects (cue tones)', soundEffects, () =>
                  setSoundEffects((v) => !v)
                )}
                {toggleRow('Reduced Motion', reducedMotion, () =>
                  setReducedMotion((v) => !v)
                )}
              </div>
            </section>

            {/* Prime Contacts */}
            <section className={`${MOSHI_GLASS_PANEL} p-5 space-y-3.5`}>
              <div className="flex items-center justify-between gap-2 border-b border-[var(--moshi-divider)] pb-2.5">
                <h2 className="text-xs font-mono tracking-[0.2em] uppercase text-[var(--moshi-accent)]">
                  04 · Prime Contacts
                </h2>
                <button
                  type="button"
                  onClick={() => setShowAddDialog(true)}
                  className="moshi-glass-accent inline-flex items-center gap-1.5 min-h-[34px] px-3.5 rounded-full text-[10px] font-mono tracking-[0.14em] uppercase text-[var(--moshi-text)] hover:brightness-105 transition-all cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add</span>
                </button>
              </div>

              {primeContacts.length === 0 ? (
                <p className="text-xs text-[var(--moshi-muted)]">
                  No prime contacts saved. Add entries for voice call, SMS, and
                  WhatsApp quick actions.
                </p>
              ) : (
                <div className={`${MOSHI_GLASS_SUBTLE} divide-y divide-[var(--moshi-divider)] overflow-hidden`}>
                  {primeContacts.map((contact, idx) => (
                    <div
                      key={contact.id}
                      className="flex items-center justify-between px-3.5 py-2.5"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-[var(--moshi-text)] truncate">
                          {contact.name}
                          <span className="ml-2 text-[10px] font-mono text-[var(--moshi-accent)]">
                            #{idx + 1}
                          </span>
                        </p>
                        <p className="text-[11px] font-mono text-[var(--moshi-muted)] tabular-nums mt-0.5">
                          {contact.number}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDeleteContact(contact.id)}
                        aria-label={`Delete ${contact.name}`}
                        className="w-9 h-9 rounded-lg flex items-center justify-center text-[var(--moshi-muted)] hover:text-[#DC2626] hover:bg-[var(--moshi-surface-tint)] transition-colors cursor-pointer shrink-0"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>

        {/* Connectivity, Permissions & Privacy */}
        <section className={`${MOSHI_GLASS_PANEL} p-5 space-y-3`}>
          <h2 className="text-xs font-mono tracking-[0.2em] uppercase text-[var(--moshi-accent)] border-b border-[var(--moshi-divider)] pb-2.5">
            05 · Connectivity, Permissions &amp; Privacy
          </h2>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            <div className={`${MOSHI_GLASS_SUBTLE} w-full min-h-[44px] px-3.5 flex items-center justify-between text-xs`}>
              <span className="text-[var(--moshi-text-soft)]">Server &amp; Uplink</span>
              <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-[var(--moshi-accent)]">
                {!isOnline
                  ? 'OFFLINE'
                  : hasApiKey
                    ? 'CONNECTED'
                    : hasApiKey === false
                      ? 'KEY MISSING'
                      : 'CHECKING'}
              </span>
            </div>

            <button
              type="button"
              onClick={onRequestMic}
              className={`${MOSHI_GLASS_SUBTLE} w-full min-h-[44px] px-3.5 hover:border-[rgba(var(--moshi-accent-rgb),0.45)] flex items-center justify-between text-xs transition-all cursor-pointer`}
            >
              <span className="text-[var(--moshi-text-soft)]">Microphone Access</span>
              <span
                className={`font-mono text-[10px] uppercase tracking-[0.14em] ${
                  micPermission === 'granted'
                    ? 'text-[var(--moshi-accent)]'
                    : 'text-[#EA580C]'
                }`}
              >
                {micPermission === 'granted'
                  ? 'GRANTED'
                  : micPermission === 'denied'
                    ? 'BLOCKED'
                    : 'REQUEST'}
              </span>
            </button>

            {toggleRow('Floating Mini-Reactor Overlay', overlayEnabled, () =>
              setOverlayEnabled((v) => !v)
            )}
            {toggleRow(
              'Wake Word (“Hey Aveylo”)',
              wakeWordEnabled,
              () => speechSupported && setWakeWordEnabled((v) => !v),
              {
                disabled: !speechSupported,
                offLabel: speechSupported ? 'OFF' : 'UNSUPPORTED',
              }
            )}
          </div>

          <button
            type="button"
            onClick={() => {
              const caller = primeContacts[0]?.name || 'Aarav';
              onSimulateIncomingCall(caller);
            }}
            className={`${MOSHI_GLASS_SUBTLE} w-full min-h-[44px] px-3.5 hover:border-[rgba(var(--moshi-accent-rgb),0.45)] flex items-center justify-between text-xs transition-all cursor-pointer`}
          >
            <span className="text-[var(--moshi-text-soft)] inline-flex items-center gap-2">
              <PhoneIncoming className="w-4 h-4 text-[var(--moshi-accent)]" />
              <span>Test Incoming Call Announcement</span>
            </span>
            <span className="text-[10px] font-mono uppercase tracking-[0.14em] text-[var(--moshi-accent)]">
              {primeContacts[0]?.name || 'AARAV'}
            </span>
          </button>

          <div className="pt-2 flex items-start gap-2.5 text-[11px] text-[var(--moshi-muted)] leading-relaxed">
            <ShieldCheck className="w-4 h-4 text-[var(--moshi-accent)] shrink-0 mt-0.5" />
            <span>
              Audio streams only when you activate the microphone or wake word.
              API credentials remain protected on the server or Android Keystore.
            </span>
          </div>
        </section>

        {/* Android Integration */}
        {androidHost && nativeState ? (
          <section className={`${MOSHI_GLASS_PANEL} p-5 space-y-4`}>
            <div className="flex items-center justify-between gap-3 border-b border-[var(--moshi-divider)] pb-2.5">
              <div className="flex items-center gap-2">
                <Smartphone className="w-4 h-4 text-[var(--moshi-accent)]" />
                <h2 className="text-xs font-mono tracking-[0.2em] uppercase text-[var(--moshi-accent)]">
                  06 · Android Native Bridge
                </h2>
              </div>
              <span className="text-[10px] font-mono tracking-[0.14em] uppercase text-[var(--moshi-text-soft)]">
                {nativeState.credential.isVerified
                  ? 'KEY VERIFIED'
                  : nativeState.credential.isConfigured
                    ? 'KEY SAVED'
                    : 'NO KEY'}
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-[10px] font-mono uppercase tracking-[0.12em]">
              {[
                { label: 'Mic', on: nativeState.permissions.recordAudio },
                { label: 'Contacts', on: nativeState.permissions.readContacts },
                { label: 'Alerts', on: nativeState.permissions.postNotifications },
                { label: 'Overlay', on: nativeState.permissions.overlay },
                {
                  label: 'Control',
                  on: Boolean(
                    nativeState.permissions.accessibilityConnected ??
                      nativeState.permissions.accessibility
                  ),
                },
              ].map((item) => (
                <div
                  key={item.label}
                  className={`px-3 py-2 rounded-xl text-center ${
                    item.on
                      ? 'moshi-glass-accent text-[var(--moshi-text)] font-semibold'
                      : `${MOSHI_GLASS_SUBTLE} text-[var(--moshi-muted)]`
                  }`}
                >
                  {item.label}: {item.on ? 'ON' : 'OFF'}
                </div>
              ))}
            </div>
            {nativeState.permissions.accessibility &&
              nativeState.permissions.accessibilityConnected === false && (
                <p className="text-[11px] text-[#DC2626]">
                  Device Control is toggled ON, but Android paused it. Open Device Control and
                  toggle it OFF then back ON.
                </p>
              )}

            <div className="space-y-2 pt-2 border-t border-[var(--moshi-divider)]">
              <div className="flex items-center gap-2 text-xs text-[var(--moshi-text-soft)]">
                <KeyRound className="w-3.5 h-3.5 text-[var(--moshi-accent)]" />
                <span>Gemini API Key (Android Keystore encrypted)</span>
              </div>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="password"
                  autoComplete="off"
                  value={nativeKeyInput}
                  onChange={(e) => setNativeKeyInput(e.target.value)}
                  placeholder="Paste Gemini API key"
                  className="moshi-glass-input flex-1 min-h-[42px] px-3.5 rounded-xl text-sm text-[var(--moshi-text)] placeholder:text-[var(--moshi-subtle)]"
                />
                <button
                  type="button"
                  onClick={() => {
                    const key = nativeKeyInput.trim();
                    if (!key) return;
                    const ack = configureNativeApiKey(key);
                    setNativeKeyInput('');
                    setNativeKeyNotice(
                      ack.ok ? 'Saved to Keystore — verifying...' : ack.message || 'Failed.'
                    );
                    setNativeState(getNativeBridgeState());
                  }}
                  className="moshi-primary-cta min-h-[42px] px-4 rounded-xl text-[11px] font-mono font-bold uppercase tracking-[0.14em] hover:brightness-110 cursor-pointer whitespace-nowrap"
                >
                  Save Key
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const ack = checkNativeConnection();
                    setNativeKeyNotice(
                      ack.ok ? 'Checking connection...' : ack.message || 'No saved key.'
                    );
                  }}
                  className={`${MOSHI_GLASS_SUBTLE} min-h-[42px] px-3.5 text-[11px] font-mono uppercase text-[var(--moshi-text-soft)] hover:border-[rgba(var(--moshi-accent-rgb),0.5)] cursor-pointer whitespace-nowrap`}
                >
                  Verify
                </button>
                <button
                  type="button"
                  onClick={() => {
                    clearNativeApiKey();
                    setNativeKeyNotice('Key cleared from Android Keystore.');
                    setNativeState(getNativeBridgeState());
                  }}
                  className={`${MOSHI_GLASS_SUBTLE} min-h-[42px] px-3.5 text-[11px] font-mono uppercase text-[#DC2626] hover:border-[#DC2626] cursor-pointer whitespace-nowrap`}
                >
                  Clear
                </button>
              </div>
              {nativeKeyNotice && (
                <p className="text-[11px] text-[var(--moshi-accent)]">{nativeKeyNotice}</p>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 pt-2 border-t border-[var(--moshi-divider)]">
              <button
                type="button"
                onClick={() => openNativeAccessibilitySettings()}
                className="moshi-glass-accent min-h-[40px] px-3 rounded-xl text-[11px] font-mono uppercase tracking-[0.1em] text-[var(--moshi-text)] hover:brightness-105 cursor-pointer"
              >
                Device Control
              </button>
              <button
                type="button"
                onClick={() => openNativeOverlaySettings()}
                className={`${MOSHI_GLASS_SUBTLE} min-h-[40px] px-3 text-[11px] font-mono uppercase tracking-[0.1em] text-[var(--moshi-text-soft)] hover:border-[rgba(var(--moshi-accent-rgb),0.5)] cursor-pointer`}
              >
                Overlay
              </button>
              <button
                type="button"
                onClick={() => openNativeBatterySettings()}
                className={`${MOSHI_GLASS_SUBTLE} min-h-[40px] px-3 text-[11px] font-mono uppercase tracking-[0.1em] text-[var(--moshi-text-soft)] hover:border-[rgba(var(--moshi-accent-rgb),0.5)] cursor-pointer`}
              >
                Battery
              </button>
              <button
                type="button"
                onClick={() => openNativeAppSettings()}
                className={`${MOSHI_GLASS_SUBTLE} min-h-[40px] px-3 text-[11px] font-mono uppercase tracking-[0.1em] text-[var(--moshi-text-soft)] hover:border-[rgba(var(--moshi-accent-rgb),0.5)] cursor-pointer`}
              >
                Permissions
              </button>
            </div>
          </section>
        ) : (
          <section className={`${MOSHI_GLASS_PANEL} p-5 space-y-2`}>
            <div className="flex items-center gap-2">
              <Smartphone className="w-4 h-4 text-[var(--moshi-accent)]" />
              <h2 className="text-xs font-mono tracking-[0.2em] uppercase text-[var(--moshi-accent)]">
                06 · Android APK Integration
              </h2>
            </div>
            <p className="text-xs text-[var(--moshi-muted)] leading-relaxed">
              Activates inside the installed APK (
              <span className="font-mono text-[var(--moshi-text)] font-medium">com.aveylo.assistant</span>) on
              your Android device for Keystore secrets,
              Floating Overlay, unrestricted Battery, and Accessibility control.
            </p>
          </section>
        )}

        {/* 07 · Three-Mode Interface Switcher */}
        {onSwitchMode && (
          <section className={`${MOSHI_GLASS_PANEL} p-5 space-y-3`}>
            <h2 className="text-xs font-mono tracking-[0.2em] uppercase text-[var(--moshi-accent)] border-b border-[var(--moshi-divider)] pb-2.5">
              07 · Interface Mode
            </h2>
            <p className="text-[11px] text-[var(--moshi-muted)]">
              Switch instantaneously between all three experiences without disconnecting your live voice session.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {(
                [
                  { id: 'classic', title: 'AVEYLO CLASSIC', sub: 'Restored liquid-glass UI' },
                  { id: 'sentinel', title: 'AVEYLO SENTINEL', sub: '3D procedural hologram bust' },
                  { id: 'beast', title: 'AVEYLO — ULTRON BEAST', sub: 'OpenUltron tactical HUD' },
                ] as { id: AppInterfaceMode; title: string; sub: string }[]
              ).map((m) => {
                const active = interfaceMode === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onSwitchMode(m.id)}
                    className={`min-h-[60px] px-3.5 py-2.5 rounded-2xl text-left flex flex-col justify-center cursor-pointer transition-all ${
                      active
                        ? 'moshi-glass-control-active text-[var(--moshi-accent-ink)]'
                        : `${MOSHI_GLASS_SUBTLE} text-[var(--moshi-text)] hover:border-[rgba(var(--moshi-accent-rgb),0.5)]`
                    }`}
                  >
                    <span className="text-xs tracking-[0.12em]">
                      {m.title}
                    </span>
                    <span
                      className={`text-[10px] mt-0.5 ${
                        active ? 'opacity-85' : 'text-[var(--moshi-muted)]'
                      }`}
                    >
                      {m.sub}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {/* 08 · Hologram Studio */}
        {selectedHologram && hologramProfiles && onSelectHologram && onUpdateHologramProfile && onResetHologramProfile && (
          <section className={`${MOSHI_GLASS_PANEL} p-5 space-y-3`}>
            <button
              type="button"
              onClick={() => setOpenHologramStudio((v) => !v)}
              className="w-full flex items-center justify-between gap-2 text-left cursor-pointer border-b border-[var(--moshi-divider)] pb-2.5"
            >
              <span className="inline-flex items-center gap-2 text-xs font-mono tracking-[0.2em] uppercase text-[var(--moshi-accent)]">
                <Sparkles className="w-3.5 h-3.5" />
                <span>08 · Hologram Studio</span>
              </span>
              <span className="inline-flex items-center gap-1 text-[10px] font-mono uppercase tracking-[0.12em] text-[var(--moshi-muted)]">
                <span>{openHologramStudio ? 'Hide' : 'Open Studio'}</span>
                {openHologramStudio ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
              </span>
            </button>
            {openHologramStudio ? (
              <HologramStudio
                selected={selectedHologram}
                profiles={hologramProfiles}
                onSelect={onSelectHologram}
                onUpdateProfile={onUpdateHologramProfile}
                onResetProfile={onResetHologramProfile}
                onPreviewInMode={onSwitchMode}
              />
            ) : (
              <p className="text-xs text-[var(--moshi-muted)]">
                Active renderer: <span className="font-mono text-[var(--moshi-text)]">{selectedHologram.replace(/_/g, ' ').toUpperCase()}</span> — tap to switch between 4 independent holograms and tune particles, glow, speed, and color.
              </p>
            )}
          </section>
        )}

        {/* 09 · Typography Studio */}
        {typographySettings && onApplyTypography && (
          <section className={`${MOSHI_GLASS_PANEL} p-5 space-y-3`}>
            <button
              type="button"
              onClick={() => setOpenTypographyStudio((v) => !v)}
              className="w-full flex items-center justify-between gap-2 text-left cursor-pointer border-b border-[var(--moshi-divider)] pb-2.5"
            >
              <span className="inline-flex items-center gap-2 text-xs font-mono tracking-[0.2em] uppercase text-[var(--moshi-accent)]">
                <Type className="w-3.5 h-3.5" />
                <span>09 · Typography Studio</span>
              </span>
              <span className="inline-flex items-center gap-1 text-[10px] font-mono uppercase tracking-[0.12em] text-[var(--moshi-muted)]">
                <span>{openTypographyStudio ? 'Hide' : 'Customize Fonts'}</span>
                {openTypographyStudio ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
              </span>
            </button>
            {openTypographyStudio ? (
              <TypographyStudio
                current={typographySettings}
                onApply={onApplyTypography}
                onClose={() => setOpenTypographyStudio(false)}
              />
            ) : (
              <p className="text-xs text-[var(--moshi-muted)]">
                Customize local Aveylo fonts (UT Breado Sans, UT Breado Script, Les Coteaux, and fallbacks) across headings, chat, buttons, HUD, branding, and signature.
              </p>
            )}
          </section>
        )}

        {/* 10 · Startup & Intro Experience */}
        {startupSettings && onUpdateStartupSettings && (
          <section className={`${MOSHI_GLASS_PANEL} p-5 space-y-4`}>
            <h2 className="text-xs font-mono tracking-[0.2em] uppercase text-[var(--moshi-accent)] border-b border-[var(--moshi-divider)] pb-2.5">
              10 · Startup &amp; Intro Experience
            </h2>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {toggleRow('Cinematic Startup', startupSettings.enabled, () =>
                onUpdateStartupSettings({ enabled: !startupSettings.enabled })
              )}
              {toggleRow('Startup Voice Greeting', startupSettings.voiceGreetingEnabled, () =>
                onUpdateStartupSettings({
                  voiceGreetingEnabled: !startupSettings.voiceGreetingEnabled,
                })
              )}
              {toggleRow('Startup Sound Effects', startupSettings.sfxEnabled, () =>
                onUpdateStartupSettings({
                  sfxEnabled: !startupSettings.sfxEnabled,
                  soundEnabled: !startupSettings.sfxEnabled,
                })
              )}
              {toggleRow('Tap to Skip Intro', startupSettings.tapToSkip, () =>
                onUpdateStartupSettings({ tapToSkip: !startupSettings.tapToSkip })
              )}

              <div className={`${MOSHI_GLASS_SUBTLE} px-3.5 py-2 flex items-center justify-between gap-3 text-xs`}>
                <span className="text-[var(--moshi-text-soft)]">Animation Style</span>
                <select
                  aria-label="Startup animation style"
                  value={startupSettings.animationStyle}
                  onChange={(e) =>
                    onUpdateStartupSettings({
                      animationStyle: e.target.value as StartupSettings['animationStyle'],
                    })
                  }
                  className="bg-transparent text-[11px] font-mono uppercase text-[var(--moshi-accent)] outline-none cursor-pointer"
                >
                  <option value="cinematic">Cinematic</option>
                  <option value="minimal">Minimal</option>
                  <option value="instant">Instant</option>
                </select>
              </div>

              <div className={`${MOSHI_GLASS_SUBTLE} px-3.5 py-2 flex items-center justify-between gap-3 text-xs`}>
                <span className="text-[var(--moshi-text-soft)]">Startup Color Mode</span>
                <select
                  aria-label="Startup color mode"
                  value={startupSettings.colorMode}
                  onChange={(e) =>
                    onUpdateStartupSettings({
                      colorMode: e.target.value as StartupSettings['colorMode'],
                    })
                  }
                  className="bg-transparent text-[11px] font-mono uppercase text-[var(--moshi-accent)] outline-none cursor-pointer"
                >
                  <option value="follow_theme">Follow Current Theme</option>
                  <option value="official">Official Aveylo Colors</option>
                </select>
              </div>

              <div className={`${MOSHI_GLASS_SUBTLE} px-3.5 py-2 flex items-center justify-between gap-3 text-xs`}>
                <span className="text-[var(--moshi-text-soft)]">Greeting Voice</span>
                <select
                  aria-label="Startup greeting voice"
                  value={startupSettings.greetingVoice}
                  onChange={(e) =>
                    onUpdateStartupSettings({
                      greetingVoice: e.target.value as StartupSettings['greetingVoice'],
                    })
                  }
                  className="bg-transparent text-[11px] font-mono uppercase text-[var(--moshi-accent)] outline-none cursor-pointer"
                >
                  <option value="follow_selected">Follow Selected Voice</option>
                  <option value="deep_male">Deep Male</option>
                  <option value="soft_female">Soft Female</option>
                  <option value="system">System Voice</option>
                </select>
              </div>

              <div className={`${MOSHI_GLASS_SUBTLE} px-3.5 py-2 flex items-center justify-between gap-3 text-xs`}>
                <span className="text-[var(--moshi-text-soft)]">Particle Quality</span>
                <select
                  aria-label="Startup particle quality"
                  value={startupSettings.particleQuality}
                  onChange={(e) =>
                    onUpdateStartupSettings({
                      particleQuality: e.target.value as StartupSettings['particleQuality'],
                    })
                  }
                  className="bg-transparent text-[11px] font-mono uppercase text-[var(--moshi-accent)] outline-none cursor-pointer"
                >
                  <option value="low">Low</option>
                  <option value="balanced">Balanced</option>
                  <option value="high">High</option>
                  <option value="adaptive">Adaptive</option>
                </select>
              </div>

              <div className={`${MOSHI_GLASS_SUBTLE} px-3.5 py-2 flex items-center justify-between gap-3 text-xs md:col-span-2`}>
                <span className="text-[var(--moshi-text-soft)]">Play Greeting On</span>
                <select
                  aria-label="Play startup greeting frequency"
                  value={startupSettings.playFrequency}
                  onChange={(e) =>
                    onUpdateStartupSettings({
                      playFrequency: e.target.value as StartupSettings['playFrequency'],
                    })
                  }
                  className="bg-transparent text-[11px] font-mono uppercase text-[var(--moshi-accent)] outline-none cursor-pointer"
                >
                  <option value="cold_only">Cold Startup Only</option>
                  <option value="every_launch">Every Explicit App Launch</option>
                  <option value="first_of_day">First Launch of the Day</option>
                  <option value="disabled">Disabled</option>
                </select>
              </div>
            </div>

            <div className="space-y-1.5 pt-1">
              <div className="flex justify-between text-[10px] font-mono uppercase tracking-[0.14em]">
                <span className="text-[var(--moshi-muted)]">Greeting Volume</span>
                <span className="text-[var(--moshi-accent)] tabular-nums">
                  {Math.round(startupSettings.soundVolume * 100)}%
                </span>
              </div>
              <input
                type="range"
                aria-label="Startup greeting volume"
                min={0}
                max={1}
                step={0.05}
                value={startupSettings.soundVolume}
                onChange={(e) =>
                  onUpdateStartupSettings({ soundVolume: Number(e.target.value) })
                }
                className="moshi-slider w-full cursor-pointer"
              />
            </div>

            <div className="flex flex-wrap gap-2 pt-1">
              {onReplayStartup && (
                <button
                  type="button"
                  onClick={() => onReplayStartup('brand')}
                  className={`${MOSHI_GLASS_SUBTLE} min-h-[38px] px-4 rounded-xl inline-flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-[0.1em] text-[var(--moshi-text)] hover:border-[rgba(var(--moshi-accent-rgb),0.55)] cursor-pointer`}
                >
                  <Play className="w-3.5 h-3.5 text-[var(--moshi-accent)]" />
                  <span>Preview Startup Animation</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => onUpdateStartupSettings(restoreDefaultStartupSettings())}
                className={`${MOSHI_GLASS_SUBTLE} min-h-[38px] px-4 rounded-xl inline-flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-[0.1em] text-[var(--moshi-text-soft)] hover:text-[var(--moshi-text)] cursor-pointer`}
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Restore Default Startup Settings</span>
              </button>
            </div>
          </section>
        )}

        {/* 11 · Performance Profile */}
        {onChangePerformance && (
          <section className={`${MOSHI_GLASS_PANEL} p-5 space-y-3`}>
            <h2 className="text-xs font-mono tracking-[0.2em] uppercase text-[var(--moshi-accent)] border-b border-[var(--moshi-divider)] pb-2.5">
              11 · Hologram Performance Profile
            </h2>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
              {(
                [
                  { id: 'auto', label: 'Auto' },
                  { id: 'battery', label: 'Battery' },
                  { id: 'balanced', label: 'Balanced' },
                  { id: 'high', label: 'High' },
                  { id: 'ultra', label: 'Ultra' },
                ] as { id: PerformanceProfile; label: string }[]
              ).map((p) => {
                const active = performanceProfile === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onChangePerformance(p.id)}
                    className={`min-h-[40px] px-2 rounded-xl text-[11px] font-mono uppercase tracking-[0.1em] cursor-pointer transition-all ${
                      active
                        ? 'moshi-glass-accent text-[var(--moshi-text)] font-semibold'
                        : `${MOSHI_GLASS_SUBTLE} text-[var(--moshi-muted)] hover:text-[var(--moshi-text)]`
                    }`}
                  >
                    {p.label}
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {/* 12 · Memory Export & Developer Diagnostics */}
        {(onExportData || onOpenDiagnostics) && (
          <section className={`${MOSHI_GLASS_PANEL} p-5 space-y-3`}>
            <h2 className="text-xs font-mono tracking-[0.2em] uppercase text-[var(--moshi-accent)] border-b border-[var(--moshi-divider)] pb-2.5">
              12 · Data Backup &amp; Developer Diagnostics
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {onExportData && (
                <button
                  type="button"
                  onClick={onExportData}
                  className={`${MOSHI_GLASS_SUBTLE} min-h-[44px] px-4 rounded-xl flex items-center justify-between text-xs hover:border-[rgba(var(--moshi-accent-rgb),0.5)] cursor-pointer`}
                >
                  <span className="inline-flex items-center gap-2 text-[var(--moshi-text)] font-medium">
                    <Download className="w-4 h-4 text-[var(--moshi-accent)]" />
                    <span>Export Local Data (JSON)</span>
                  </span>
                  <span className="font-mono text-[10px] tracking-[0.12em] text-[var(--moshi-accent)]">
                    BACKUP
                  </span>
                </button>
              )}
              {onOpenDiagnostics && (
                <button
                  type="button"
                  onClick={onOpenDiagnostics}
                  className={`${MOSHI_GLASS_SUBTLE} min-h-[44px] px-4 rounded-xl flex items-center justify-between text-xs hover:border-[rgba(var(--moshi-accent-rgb),0.5)] cursor-pointer`}
                >
                  <span className="text-[var(--moshi-text)] font-medium">
                    Developer Diagnostics
                  </span>
                  <span className="font-mono text-[10px] tracking-[0.14em] text-[var(--moshi-accent)]">
                    LATENCY &amp; GL
                  </span>
                </button>
              )}
            </div>
          </section>
        )}

        {/* Favorite Presets (Never Stores API Keys) */}
        {onSavePreset && onApplyPreset && (
          <section className={`${MOSHI_GLASS_PANEL} p-5 space-y-3`}>
            <h2 className="text-xs font-mono tracking-[0.2em] uppercase text-[var(--moshi-accent)] border-b border-[var(--moshi-divider)] pb-2.5">
              12 · Favorite Presets
            </h2>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={presetNameInput}
                onChange={(e) => setPresetNameInput(e.target.value)}
                placeholder="Name current setup (e.g. Night Coding)"
                className="moshi-glass-input flex-1 min-h-[40px] px-3 rounded-xl text-xs text-[var(--moshi-text)]"
              />
              <button
                type="button"
                onClick={() => {
                  const name = presetNameInput.trim();
                  if (!name) return;
                  onSavePreset(name);
                  setPresetNameInput('');
                }}
                className="moshi-glass-accent min-h-[40px] px-4 rounded-xl text-[10px] font-mono uppercase cursor-pointer whitespace-nowrap"
              >
                Save Preset
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {presets.map((preset) => (
                <div key={preset.id} className={`${MOSHI_GLASS_SUBTLE} p-3 rounded-xl flex items-center justify-between gap-2`}>
                  <button
                    type="button"
                    onClick={() => onApplyPreset(preset.id)}
                    className="text-left min-w-0 flex-1 cursor-pointer"
                  >
                    <p className="text-xs font-semibold text-[var(--moshi-text)] truncate">{preset.name}</p>
                    <p className="text-[10px] font-mono text-[var(--moshi-muted)] uppercase truncate">
                      {preset.snapshot.interfaceMode} · {preset.snapshot.accentTone} · {preset.snapshot.voice}
                    </p>
                  </button>
                  {!preset.id.startsWith('builtin-') && onDeletePreset && (
                    <button
                      type="button"
                      onClick={() => onDeletePreset(preset.id)}
                      aria-label={`Delete preset ${preset.name}`}
                      className="text-[var(--moshi-muted)] hover:text-red-400 cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Voice Commands Quick Guide */}
        <section className={`${MOSHI_GLASS_PANEL} p-5 space-y-2.5`}>
          <h2 className="text-xs font-mono tracking-[0.2em] uppercase text-[var(--moshi-accent)] border-b border-[var(--moshi-divider)] pb-2.5">
            13 · Voice Commands Reference
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px] text-[var(--moshi-text-soft)]">
            <p><span className="font-mono text-[var(--moshi-accent)]">Modes:</span> &ldquo;Ultron Beast Mode on&rdquo; · &ldquo;Sentinel mode&rdquo; · &ldquo;Exit Beast Mode&rdquo;</p>
            <p><span className="font-mono text-[var(--moshi-accent)]">Themes (8):</span> &ldquo;Sakura theme&rdquo; · &ldquo;Crimson Core&rdquo; · &ldquo;Solar Ember&rdquo; · &ldquo;Titanium Mono&rdquo;</p>
            <p><span className="font-mono text-[var(--moshi-accent)]">Voice &amp; Language:</span> &ldquo;Voice Kore&rdquo; · &ldquo;Speak in Bengali&rdquo; · &ldquo;Dheere bolo&rdquo;</p>
            <p><span className="font-mono text-[var(--moshi-accent)]">Fonts &amp; Hologram:</span> &ldquo;UT Breado Sans lagao&rdquo; · &ldquo;OpenUltron orb&rdquo; · &ldquo;Glow badhao&rdquo;</p>
            <p><span className="font-mono text-[var(--moshi-accent)]">AI Brains:</span> &ldquo;Kaunsa brain active hai?&rdquo; · &ldquo;Secondary brain activate karo&rdquo;</p>
            <p><span className="font-mono text-[var(--moshi-accent)]">Safety &amp; Undo:</span> &ldquo;Beast Mode mat lagana&rdquo; · &ldquo;Undo last setting&rdquo;</p>
          </div>
        </section>

        {/* 14 · About Aveylo & Developer Profile */}
        <section className={`${MOSHI_GLASS_PANEL} p-5 space-y-3.5`}>
          <div className="flex items-center justify-between gap-2 border-b border-[var(--moshi-divider)] pb-2.5">
            <h2 className="inline-flex items-center gap-2 text-xs font-mono tracking-[0.2em] uppercase text-[var(--moshi-accent)]">
              <Info className="w-3.5 h-3.5" />
              <span>14 · Developer Profile &amp; About {PUBLIC_BRANDING.appName}</span>
            </h2>
            <span className="text-[10px] font-mono uppercase tracking-[0.14em] text-[var(--moshi-muted)]">
              v{PUBLIC_BRANDING.version} · {PUBLIC_BRANDING.packageId}
            </span>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p
                className="text-sm font-semibold text-[var(--moshi-text)] tracking-[0.06em]"
                style={{ fontFamily: 'var(--font-brand)' }}
              >
                {PUBLIC_BRANDING.brandName}
              </p>
              <p className="text-xs text-[var(--moshi-muted)] mt-0.5">
                {PUBLIC_BRANDING.customizationCredit} · Alt Handle: {PUBLIC_BRANDING.alternativeName}
              </p>
              <div className="mt-1.5 flex items-center gap-2 text-[11px] text-[var(--moshi-muted)]">
                <button
                  type="button"
                  onClick={() => setShowPrivateEmail((v) => !v)}
                  className="text-[10px] font-mono uppercase text-[var(--moshi-accent)] hover:underline cursor-pointer"
                >
                  {showPrivateEmail ? 'Hide Contact Email' : 'Show Contact Email'}
                </button>
                {showPrivateEmail && (
                  <span className="font-mono text-[var(--moshi-text-soft)]">aveylo.x@gmail.com</span>
                )}
              </div>
            </div>
            <span
              className="text-2xl text-[var(--moshi-accent)] aveylo-signature-glow select-none"
              style={{ fontFamily: 'var(--font-signature)' }}
            >
              {PUBLIC_BRANDING.developerSignature}
            </span>
          </div>

          <div className="space-y-2 pt-2 border-t border-[var(--moshi-divider)]">
            <p className="text-[10px] font-mono uppercase tracking-[0.16em] text-[var(--moshi-muted)]">
              Third-Party Credits &amp; License Notices
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {THIRD_PARTY_CREDITS.map((credit) => (
                <div
                  key={credit.name}
                  className={`${MOSHI_GLASS_SUBTLE} p-3 rounded-xl space-y-1`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-[var(--moshi-text)]">
                      {credit.name}
                    </span>
                    <span className="text-[9px] font-mono uppercase tracking-[0.08em] text-[var(--moshi-accent)] shrink-0">
                      {credit.license}
                    </span>
                  </div>
                  <p className="text-[10px] text-[var(--moshi-muted)] leading-relaxed">
                    {credit.attribution}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <button
          type="submit"
          className="moshi-primary-cta w-full sm:w-auto min-w-[240px] min-h-[48px] px-8 rounded-full text-xs font-mono font-bold uppercase tracking-[0.2em] hover:brightness-110 transition-all cursor-pointer active:scale-[0.99]"
        >
          Commit Configuration
        </button>
      </form>

      {/* Add Prime Contact Dialog */}
      {showAddDialog && (
        <div
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-md flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Add Prime Contact"
        >
          <form
            onSubmit={handleAddContact}
            className="moshi-glass w-full max-w-sm rounded-3xl p-5 space-y-3.5 border-[rgba(var(--moshi-accent-rgb),0.45)]"
          >
            <div className="flex items-center justify-between mb-1">
              <h2 className="text-xs font-mono tracking-[0.2em] uppercase text-[var(--moshi-text)]">
                Add Prime Contact
              </h2>
              <button
                type="button"
                onClick={() => setShowAddDialog(false)}
                aria-label="Close dialog"
                className="w-9 h-9 rounded-full flex items-center justify-center text-[var(--moshi-muted)] hover:text-[var(--moshi-text)] hover:bg-[var(--moshi-surface-tint)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Name"
              required
              className="moshi-glass-input w-full min-h-[44px] px-3.5 rounded-xl text-sm text-[var(--moshi-text)] placeholder:text-[var(--moshi-subtle)]"
            />
            <input
              type="tel"
              value={newNumber}
              onChange={(e) => setNewNumber(e.target.value)}
              placeholder="Phone Number"
              required
              className="moshi-glass-input w-full min-h-[44px] px-3.5 rounded-xl text-sm text-[var(--moshi-text)] placeholder:text-[var(--moshi-subtle)]"
            />

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowAddDialog(false)}
                className="min-h-[40px] px-4 rounded-full text-[11px] font-mono uppercase text-[var(--moshi-muted)] hover:text-[var(--moshi-text)] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="moshi-primary-cta min-h-[40px] px-5 rounded-full text-[11px] font-mono font-bold uppercase tracking-[0.14em] hover:brightness-110 cursor-pointer"
              >
                Add
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
