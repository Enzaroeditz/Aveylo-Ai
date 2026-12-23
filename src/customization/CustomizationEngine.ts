import type {
  CustomizationCommandAction,
  CustomizationExecutionResult,
  CustomizationSnapshot,
} from './CustomizationTypes';
import type { AccentTone, OrbIntensity, PersonalityMode, PreferredLanguage, ResponseLength, VoiceName, VoiceStyle } from '../types/moshi';
import type { AppInterfaceMode, HologramProfile, HologramRendererId, PerformanceProfile } from '../utils/hologramSettings';
import type { FontOptionId, TypographySettings } from '../utils/typographySettings';
import { clampSpeechRate } from '../utils/storage';
import { SettingsHistoryStack } from './SettingsHistory';

export interface CustomizationHandlers {
  getSnapshot: () => CustomizationSnapshot;
  setInterfaceMode: (mode: AppInterfaceMode) => void;
  setTheme: (tone: AccentTone) => void;
  patchMoshiSettings: (patch: {
    voice?: VoiceName;
    voiceStyle?: VoiceStyle;
    speechRate?: number;
    personality?: PersonalityMode;
    preferredLanguage?: PreferredLanguage;
    responseLength?: ResponseLength;
    orbIntensity?: OrbIntensity;
    zenMode?: boolean;
    reducedMotion?: boolean;
    soundEffects?: boolean;
  }) => void;
  setHologram: (id: HologramRendererId) => void;
  updateHologramProfile: (id: HologramRendererId, patch: Partial<HologramProfile>) => void;
  resetHologramProfile: (id: HologramRendererId) => void;
  setTypography: (next: TypographySettings) => void;
  resetTypography: () => void;
  setPerformanceProfile: (profile: PerformanceProfile) => void;
  restoreSnapshot: (snapshot: CustomizationSnapshot) => void;
  savePreset?: (name: string) => void;
  applyPreset?: (name: string) => { ok: boolean; label?: string; error?: string };
  queryProviderStatus?: () => Promise<string>;
  switchBackupBrain?: () => Promise<{ ok: boolean; message: string }>;
  restorePrimaryBrain?: () => Promise<{ ok: boolean; message: string }>;
  toggleAutoFailover?: (enabled: boolean) => Promise<{ ok: boolean; message: string }>;
}

const CLAMP_RANGES: Partial<Record<keyof HologramProfile, [number, number]>> = {
  scale: [0.65, 1.5],
  brightness: [0.55, 1.6],
  contrast: [0.75, 1.4],
  bloomStrength: [0, 1.6],
  glowIntensity: [0, 1.6],
  particleDensity: [0.3, 1.2],
  animationSpeed: [0.4, 2.0],
  rotationSpeed: [0, 2.0],
  audioSensitivity: [0.4, 2.2],
};

export class CustomizationEngine {
  private readonly history = new SettingsHistoryStack();
  private readonly executedTurnIds = new Set<string>();

  public getHistoryStack(): SettingsHistoryStack {
    return this.history;
  }

  public hasExecutedTurn(turnId: string): boolean {
    return this.executedTurnIds.has(turnId);
  }

  public async executeActions(
    actions: CustomizationCommandAction[],
    handlers: CustomizationHandlers,
    turnId?: string
  ): Promise<CustomizationExecutionResult[]> {
    if (turnId) {
      if (this.executedTurnIds.has(turnId)) return [];
      this.executedTurnIds.add(turnId);
      if (this.executedTurnIds.size > 120) {
        const first = this.executedTurnIds.values().next().value;
        if (first) this.executedTurnIds.delete(first);
      }
    }

    const results: CustomizationExecutionResult[] = [];
    const mutating = actions.some(
      (a) =>
        a.type !== 'undo_last_setting' &&
        a.type !== 'provider_status_query' &&
        a.type !== 'provider_blocked_voice_secret'
    );

    if (mutating) {
      this.history.push(
        actions.map((a) => a.label).join(' · ').slice(0, 80),
        handlers.getSnapshot()
      );
    }

    for (const action of actions) {
      const before = handlers.getSnapshot();
      try {
        switch (action.type) {
          case 'set_interface_mode': {
            const next = action.value as AppInterfaceMode;
            handlers.setInterfaceMode(next);
            results.push({
              success: true,
              action: action.type,
              previousValue: before.interfaceMode,
              appliedValue: next,
              displayName: action.label,
              verified: true,
            });
            break;
          }
          case 'set_theme': {
            const next = action.value as AccentTone;
            handlers.setTheme(next);
            results.push({
              success: true,
              action: action.type,
              previousValue: before.accentTone,
              appliedValue: next,
              displayName: action.label,
              verified: true,
            });
            break;
          }
          case 'set_voice': {
            const next = action.value as VoiceName;
            handlers.patchMoshiSettings({ voice: next });
            results.push({
              success: true,
              action: action.type,
              previousValue: before.voice,
              appliedValue: next,
              displayName: action.label,
              verified: true,
            });
            break;
          }
          case 'set_voice_style': {
            const next = action.value as VoiceStyle;
            handlers.patchMoshiSettings({ voiceStyle: next });
            results.push({
              success: true,
              action: action.type,
              previousValue: before.voiceStyle,
              appliedValue: next,
              displayName: action.label,
              verified: true,
            });
            break;
          }
          case 'set_speech_rate': {
            const next =
              typeof action.value === 'number'
                ? clampSpeechRate(action.value)
                : clampSpeechRate(before.speechRate + (action.delta ?? 0));
            handlers.patchMoshiSettings({ speechRate: next });
            results.push({
              success: true,
              action: action.type,
              previousValue: before.speechRate,
              appliedValue: next,
              displayName: `Speech Rate: ${next.toFixed(2)}x`,
              verified: true,
            });
            break;
          }
          case 'set_personality': {
            const next = action.value as PersonalityMode;
            handlers.patchMoshiSettings({ personality: next });
            results.push({
              success: true,
              action: action.type,
              previousValue: before.personality,
              appliedValue: next,
              displayName: action.label,
              verified: true,
            });
            break;
          }
          case 'set_language': {
            const next = action.value as PreferredLanguage;
            handlers.patchMoshiSettings({ preferredLanguage: next });
            results.push({
              success: true,
              action: action.type,
              previousValue: before.preferredLanguage,
              appliedValue: next,
              displayName: action.label,
              verified: true,
            });
            break;
          }
          case 'set_response_length': {
            const next = action.value as ResponseLength;
            handlers.patchMoshiSettings({ responseLength: next });
            results.push({
              success: true,
              action: action.type,
              previousValue: before.responseLength,
              appliedValue: next,
              displayName: action.label,
              verified: true,
            });
            break;
          }
          case 'set_orb_intensity': {
            const next = action.value as OrbIntensity;
            handlers.patchMoshiSettings({ orbIntensity: next });
            results.push({
              success: true,
              action: action.type,
              previousValue: before.orbIntensity,
              appliedValue: next,
              displayName: action.label,
              verified: true,
            });
            break;
          }
          case 'set_zen_mode': {
            const next = Boolean(action.value);
            handlers.patchMoshiSettings({ zenMode: next });
            results.push({
              success: true,
              action: action.type,
              previousValue: before.zenMode,
              appliedValue: next,
              displayName: action.label,
              verified: true,
            });
            break;
          }
          case 'set_reduced_motion': {
            const next = Boolean(action.value);
            handlers.patchMoshiSettings({ reducedMotion: next });
            results.push({
              success: true,
              action: action.type,
              previousValue: before.reducedMotion,
              appliedValue: next,
              displayName: action.label,
              verified: true,
            });
            break;
          }
          case 'set_sound_effects': {
            const next = Boolean(action.value);
            handlers.patchMoshiSettings({ soundEffects: next });
            results.push({
              success: true,
              action: action.type,
              previousValue: before.soundEffects,
              appliedValue: next,
              displayName: action.label,
              verified: true,
            });
            break;
          }
          case 'set_hologram': {
            const next = action.value as HologramRendererId;
            handlers.setHologram(next);
            results.push({
              success: true,
              action: action.type,
              previousValue: before.selectedHologram,
              appliedValue: next,
              displayName: action.label,
              verified: true,
            });
            break;
          }
          case 'adjust_hologram_profile': {
            const field = action.target as keyof HologramProfile | undefined;
            if (!field) break;
            const currentProfile = before.hologramProfiles[before.selectedHologram];
            const prevVal = currentProfile[field];
            if (typeof prevVal === 'number') {
              const rawNext = typeof action.value === 'number' ? action.value : prevVal + (action.delta ?? 0);
              const bounds = CLAMP_RANGES[field] ?? [0, 2];
              const clamped = Math.round(Math.max(bounds[0], Math.min(bounds[1], rawNext)) * 100) / 100;
              handlers.updateHologramProfile(before.selectedHologram, { [field]: clamped } as Partial<HologramProfile>);
              results.push({
                success: true,
                action: action.type,
                previousValue: prevVal,
                appliedValue: clamped,
                displayName: action.label,
                verified: true,
              });
            }
            break;
          }
          case 'reset_hologram_profile': {
            handlers.resetHologramProfile(before.selectedHologram);
            results.push({
              success: true,
              action: action.type,
              previousValue: before.hologramProfiles[before.selectedHologram],
              appliedValue: 'default',
              displayName: 'Hologram Reset to Default',
              verified: true,
            });
            break;
          }
          case 'set_font': {
            const slot = action.slot ?? 'primary';
            const fontId = action.value as FontOptionId;
            const nextTypo: TypographySettings = {
              ...before.typography,
              slots: {
                ...before.typography.slots,
                [slot]: fontId,
              },
            };
            handlers.setTypography(nextTypo);
            results.push({
              success: true,
              action: action.type,
              previousValue: before.typography.slots[slot],
              appliedValue: fontId,
              displayName: action.label,
              verified: true,
            });
            break;
          }
          case 'set_font_scale': {
            const nextScale = Math.round(Math.max(0.85, Math.min(1.25, before.typography.sizeScale + (action.delta ?? 0))) * 100) / 100;
            handlers.setTypography({ ...before.typography, sizeScale: nextScale });
            results.push({
              success: true,
              action: action.type,
              previousValue: before.typography.sizeScale,
              appliedValue: nextScale,
              displayName: `Font Scale: ${Math.round(nextScale * 100)}%`,
              verified: true,
            });
            break;
          }
          case 'reset_typography': {
            handlers.resetTypography();
            results.push({
              success: true,
              action: action.type,
              previousValue: before.typography,
              appliedValue: 'default',
              displayName: 'Typography Reset',
              verified: true,
            });
            break;
          }
          case 'set_performance': {
            const next = action.value as PerformanceProfile;
            handlers.setPerformanceProfile(next);
            results.push({
              success: true,
              action: action.type,
              previousValue: before.performanceProfile,
              appliedValue: next,
              displayName: action.label,
              verified: true,
            });
            break;
          }
          case 'undo_last_setting': {
            const prev = this.history.pop();
            if (!prev) {
              results.push({
                success: false,
                action: action.type,
                previousValue: null,
                appliedValue: null,
                displayName: 'Nothing to undo yet',
                verified: false,
                error: 'No previous setting change found.',
              });
            } else {
              handlers.restoreSnapshot(prev.snapshot);
              results.push({
                success: true,
                action: action.type,
                previousValue: before,
                appliedValue: prev.label,
                displayName: `Undid: ${prev.label}`,
                verified: true,
              });
            }
            break;
          }
          case 'save_preset': {
            const name = action.target || 'My Setup';
            handlers.savePreset?.(name);
            results.push({
              success: true,
              action: action.type,
              previousValue: null,
              appliedValue: name,
              displayName: `Saved preset "${name}"`,
              verified: true,
            });
            break;
          }
          case 'apply_preset': {
            const name = action.target || '';
            const res = handlers.applyPreset?.(name) ?? { ok: false, error: 'Presets unavailable.' };
            results.push({
              success: res.ok,
              action: action.type,
              previousValue: before.accentTone,
              appliedValue: res.label || name,
              displayName: res.ok ? `Applied preset "${res.label || name}"` : res.error || 'Preset not found',
              verified: res.ok,
              error: res.error,
            });
            break;
          }
          case 'provider_status_query': {
            const statusText = (await handlers.queryProviderStatus?.()) ?? 'Provider status unavailable.';
            results.push({
              success: true,
              action: action.type,
              previousValue: null,
              appliedValue: statusText,
              displayName: statusText,
              verified: true,
            });
            break;
          }
          case 'provider_switch_backup': {
            const res = (await handlers.switchBackupBrain?.()) ?? { ok: false, message: 'Backup switch unavailable.' };
            results.push({
              success: res.ok,
              action: action.type,
              previousValue: null,
              appliedValue: res.message,
              displayName: res.message,
              verified: res.ok,
              error: res.ok ? undefined : res.message,
            });
            break;
          }
          case 'provider_restore_auto': {
            const res = (await handlers.restorePrimaryBrain?.()) ?? { ok: false, message: 'Primary restore unavailable.' };
            results.push({
              success: res.ok,
              action: action.type,
              previousValue: null,
              appliedValue: res.message,
              displayName: res.message,
              verified: res.ok,
              error: res.ok ? undefined : res.message,
            });
            break;
          }
          case 'provider_toggle_failover': {
            const enabled = Boolean(action.value);
            const res = (await handlers.toggleAutoFailover?.(enabled)) ?? { ok: false, message: 'Failover toggle unavailable.' };
            results.push({
              success: res.ok,
              action: action.type,
              previousValue: null,
              appliedValue: res.message,
              displayName: res.message,
              verified: res.ok,
              error: res.ok ? undefined : res.message,
            });
            break;
          }
          case 'provider_blocked_voice_secret': {
            results.push({
              success: false,
              action: action.type,
              previousValue: null,
              appliedValue: null,
              displayName: 'Credential voice guard triggered',
              verified: true,
              error: 'API keys cannot be spoken or set over voice.',
            });
            break;
          }
        }
      } catch (err: unknown) {
        results.push({
          success: false,
          action: action.type,
          previousValue: null,
          appliedValue: null,
          displayName: action.label,
          verified: false,
          error: err instanceof Error ? err.message : 'Setting update failed.',
        });
      }
    }

    return results;
  }
}

export const customizationEngine = new CustomizationEngine();
