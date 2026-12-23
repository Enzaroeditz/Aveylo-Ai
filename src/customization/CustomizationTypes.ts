import type {
  AccentTone,
  OrbIntensity,
  PersonalityMode,
  PreferredLanguage,
  ResponseLength,
  VoiceName,
  VoiceStyle,
} from '../types/moshi';
import type {
  AppInterfaceMode,
  HologramProfile,
  HologramRendererId,
  PerformanceProfile,
} from '../utils/hologramSettings';
import type { FontOptionId, FontSlotId, TypographySettings } from '../utils/typographySettings';

export type CustomizationActionType =
  | 'set_interface_mode'
  | 'set_theme'
  | 'set_voice'
  | 'set_voice_style'
  | 'set_speech_rate'
  | 'set_personality'
  | 'set_language'
  | 'set_response_length'
  | 'set_orb_intensity'
  | 'set_zen_mode'
  | 'set_reduced_motion'
  | 'set_sound_effects'
  | 'set_font'
  | 'set_font_scale'
  | 'reset_typography'
  | 'set_hologram'
  | 'adjust_hologram_profile'
  | 'reset_hologram_profile'
  | 'set_performance'
  | 'undo_last_setting'
  | 'save_preset'
  | 'apply_preset'
  | 'provider_status_query'
  | 'provider_switch_backup'
  | 'provider_restore_auto'
  | 'provider_toggle_failover'
  | 'provider_blocked_voice_secret';

export interface CustomizationCommandAction {
  type: CustomizationActionType;
  target?: string;
  value?: unknown;
  slot?: FontSlotId;
  delta?: number;
  label: string;
}

export interface CustomizationExecutionResult {
  success: boolean;
  action: CustomizationActionType;
  previousValue: unknown;
  appliedValue: unknown;
  displayName: string;
  verified: boolean;
  error?: string;
}

export interface CustomizationSnapshot {
  interfaceMode: AppInterfaceMode;
  accentTone: AccentTone;
  voice: VoiceName;
  voiceStyle: VoiceStyle;
  speechRate: number;
  personality: PersonalityMode;
  preferredLanguage: PreferredLanguage;
  responseLength: ResponseLength;
  orbIntensity: OrbIntensity;
  zenMode: boolean;
  reducedMotion: boolean;
  soundEffects: boolean;
  selectedHologram: HologramRendererId;
  hologramProfiles: Record<HologramRendererId, HologramProfile>;
  typography: TypographySettings;
  performanceProfile: PerformanceProfile;
}

export interface ClarificationPrompt {
  question: string;
  options: Array<{
    id: string;
    label: string;
    action: CustomizationCommandAction;
  }>;
}

export interface CommandResolution {
  kind: 'no_match' | 'question' | 'negated' | 'clarification' | 'actions' | 'blocked_secret';
  actions: CustomizationCommandAction[];
  ignoredSegments: string[];
  clarification?: ClarificationPrompt;
  reason?: string;
  requiresLiveReconnect: boolean;
}

export interface FavoritePreset {
  id: string;
  name: string;
  createdAt: number;
  snapshot: {
    interfaceMode: AppInterfaceMode;
    accentTone: AccentTone;
    voice: VoiceName;
    voiceStyle: VoiceStyle;
    speechRate: number;
    personality: PersonalityMode;
    preferredLanguage: PreferredLanguage;
    selectedHologram: HologramRendererId;
    typographySlots: Record<FontSlotId, FontOptionId>;
    typographyScale: number;
  };
}
