import {
  isInformationalQuestion,
  isNegatedSegment,
  normalizeCommandText,
  splitCompoundCommand,
} from './CommandNormalizer';
import {
  FONT_REGISTRY,
  FONT_SLOT_KEYWORDS,
  HOLOGRAM_REGISTRY,
  LANGUAGE_REGISTRY,
  MODE_REGISTRY,
  THEME_REGISTRY,
  VOICE_REGISTRY,
} from './CustomizationRegistry';
import type {
  ClarificationPrompt,
  CommandResolution,
  CustomizationCommandAction,
} from './CustomizationTypes';
import type { VoiceName } from '../types/moshi';

function hasAny(text: string, terms: string[]): boolean {
  return terms.some((t) => text.includes(t));
}

function detectSecretVoiceAttempt(text: string): boolean {
  // Never accept raw API keys over voice transcript
  return /\b(sk-[a-z0-9_-]{8,}|xai-[a-z0-9_-]{8,}|aiza[a-z0-9_-]{12,}|gsk_[a-z0-9_-]{8,})\b/i.test(text) ||
    /\b(?:read|tell|repeat|say|speak)\s+(?:my\s+)?(?:api\s*key|secret\s*key)\b/i.test(text) ||
    /\b(?:meri|apni)\s+api\s*key\s+(?:batao|padho|sunao)\b/i.test(text);
}

function detectFontSlot(segment: string): { slot: 'primary' | 'heading' | 'body' | 'chat' | 'button' | 'brand' | 'signature' | 'hud' } {
  for (const item of FONT_SLOT_KEYWORDS) {
    if (item.keywords.some((kw) => new RegExp(`\\b${kw}\\b`, 'i').test(segment))) {
      return { slot: item.slot };
    }
  }
  return { slot: 'primary' };
}

function buildUltronClarification(): ClarificationPrompt {
  return {
    question: 'Do you want the Ultron Prime theme, Ultron Beast Mode, or the OpenUltron Neural Orb hologram?',
    options: [
      {
        id: 'ultron-theme',
        label: 'Ultron Prime Theme',
        action: { type: 'set_theme', value: 'ultron', label: 'Theme: Ultron Prime' },
      },
      {
        id: 'ultron-beast',
        label: 'Ultron Beast Mode',
        action: { type: 'set_interface_mode', value: 'beast', label: 'Mode: Ultron Beast Mode' },
      },
      {
        id: 'ultron-orb',
        label: 'OpenUltron Neural Orb',
        action: { type: 'set_hologram', value: 'openultron_orb', label: 'Hologram: OpenUltron Neural Orb' },
      },
    ],
  };
}

function resolveSingleSegment(
  rawSegment: string,
  currentVoice: VoiceName
): { actions: CustomizationCommandAction[]; clarification?: ClarificationPrompt; requiresLiveReconnect: boolean } {
  const s = normalizeCommandText(rawSegment);
  if (!s) return { actions: [], requiresLiveReconnect: false };

  const actions: CustomizationCommandAction[] = [];
  let requiresLiveReconnect = false;

  // 1. UNDO
  if (
    hasAny(s, [
      'undo last setting',
      'undo setting',
      'undo last change',
      'previous setting',
      'pehle jaisa kar do',
      'pichla setting',
      'wapas pehle jaisa',
      'revert setting',
    ]) ||
    s === 'undo'
  ) {
    actions.push({ type: 'undo_last_setting', label: 'Undo Last Setting' });
    return { actions, requiresLiveReconnect: false };
  }

  // 2. PROVIDER / BRAIN VOICE CONTROLS (never exposes raw API keys)
  if (
    /\b(?:kaunsa|kaun sa|which)\s+(?:brain|provider|model)\s+(?:active|running|chal|use)\b/i.test(s) ||
    /\bwhich\s+ai\s+is\s+(?:active|running|responding)\b/i.test(s) ||
    /\b(?:active|current)\s+(?:brain|provider|model)\b/i.test(s) ||
    /\b(?:primary|secondary|backup)\s+brain\s+(?:status|ready|active)\b/i.test(s)
  ) {
    actions.push({ type: 'provider_status_query', label: 'Check Active AI Brain' });
    return { actions, requiresLiveReconnect: false };
  }

  if (
    hasAny(s, [
      'secondary brain activate',
      'switch to backup',
      'use backup brain',
      'backup brain laga',
      'backup brain activate',
      'use secondary brain',
      'switch to secondary',
    ])
  ) {
    actions.push({ type: 'provider_switch_backup', label: 'Switch to Secondary Brain' });
    return { actions, requiresLiveReconnect: false };
  }

  if (
    hasAny(s, [
      'grok par wapas',
      'return to grok',
      'switch back to primary',
      'back to primary',
      'primary brain par wapas',
      'use primary brain',
      'restore primary',
      'primary brain activate',
    ])
  ) {
    actions.push({ type: 'provider_restore_auto', label: 'Restore Primary Brain (Auto)' });
    return { actions, requiresLiveReconnect: false };
  }

  if (hasAny(s, ['automatic failover on', 'auto failover on', 'enable failover', 'failover chalu', 'failover on'])) {
    actions.push({ type: 'provider_toggle_failover', value: true, label: 'Auto-Failover: ON' });
    return { actions, requiresLiveReconnect: false };
  }
  if (hasAny(s, ['automatic failover off', 'auto failover off', 'disable failover', 'failover band', 'failover off'])) {
    actions.push({ type: 'provider_toggle_failover', value: false, label: 'Auto-Failover: OFF' });
    return { actions, requiresLiveReconnect: false };
  }

  // 3. FAVORITE PRESETS
  const applyPresetMatch = s.match(/^(?:apply|load|activate|use)\s+(?:preset\s+)?["']?([a-z0-9 _-]{2,30})["']?\s+preset$/i) ||
    s.match(/^preset\s+["']?([a-z0-9 _-]{2,30})["']?\s+(?:lagao|laga do|activate|apply)$/i);
  if (applyPresetMatch?.[1]) {
    const presetName = applyPresetMatch[1].trim();
    actions.push({ type: 'apply_preset', target: presetName, label: `Apply Preset: ${presetName}` });
    return { actions, requiresLiveReconnect: true };
  }
  const savePresetMatch = s.match(/^save\s+(?:this\s+)?(?:setup|settings|preset)?\s*(?:as\s+)?["']?([a-z0-9 _-]{2,30})["']?$/i);
  if (savePresetMatch?.[1] && hasAny(s, ['save', 'preset', 'setup'])) {
    const presetName = savePresetMatch[1].trim();
    if (!['file', 'note', 'memory', 'contact', 'message'].includes(presetName)) {
      actions.push({ type: 'save_preset', target: presetName, label: `Save Preset: ${presetName}` });
      return { actions, requiresLiveReconnect: false };
    }
  }

  // 4. AMBIGUOUS "Ultron laga do" / "switch to ultron" without clarifying theme vs Beast Mode vs Neural Orb
  const isAmbiguousUltron =
    /\bultron\b/i.test(s) &&
    !hasAny(s, ['prime', 'beast', 'theme', 'colour', 'color', 'orb', 'neural', 'reactor', 'v2', 'font', 'hud', 'palette']);
  if (
    isAmbiguousUltron &&
    hasAny(s, ['laga', 'lagao', 'mode', 'switch', 'open', 'kholo', 'activate', 'enable', 'set', 'use', 'turn on', 'karo', 'kar do'])
  ) {
    return {
      actions: [],
      clarification: buildUltronClarification(),
      requiresLiveReconnect: false,
    };
  }

  // 5. INTERFACE MODES (Classic / Sentinel / Beast Mode — distinct from Ultron Prime theme!)
  if (
    hasAny(s, ['exit beast mode', 'leave beast mode', 'beast mode off', 'beast mode band', 'close beast mode', 'turn off beast mode'])
  ) {
    actions.push({ type: 'set_interface_mode', value: 'classic', label: 'Mode: Aveylo Classic' });
    return { actions, requiresLiveReconnect: false };
  }
  for (const mode of MODE_REGISTRY) {
    if (
      mode.aliases.some((alias) => s.includes(alias)) &&
      // Do not trigger mode if user specifically said "beast mode theme" — unlikely, guard sentinel hologram below
      !(mode.id === 'sentinel' && hasAny(s, ['hologram', 'bust', 'humanoid']))
    ) {
      actions.push({ type: 'set_interface_mode', value: mode.id, label: `Mode: ${mode.displayName}` });
      break;
    }
  }

  // 6. HOLOGRAM SELECTION & ADJUSTMENTS
  const mentionsHologram = hasAny(s, ['hologram', 'holo', 'bust', 'humanoid', 'neural orb', 'reactor v2', 'globe reactor', 'moshi reactor', 'openultron orb']);
  for (const holo of HOLOGRAM_REGISTRY) {
    if (holo.aliases.some((alias) => s.includes(alias))) {
      // Skip if user already explicitly matched sentinel mode and didn't say hologram/humanoid/bust
      if (holo.id === 'sentinel_humanoid' && actions.some((a) => a.type === 'set_interface_mode' && a.value === 'sentinel') && !hasAny(s, ['hologram', 'humanoid', 'bust'])) {
        continue;
      }
      actions.push({ type: 'set_hologram', value: holo.id, label: `Hologram: ${holo.displayName}` });
      break;
    }
  }

  if (mentionsHologram || hasAny(s, ['glow', 'brightness', 'rotation', 'rotate', 'scale', 'size'])) {
    if (hasAny(s, ['reset hologram', 'hologram reset', 'default hologram'])) {
      actions.push({ type: 'reset_hologram_profile', label: 'Reset Hologram Profile' });
    } else if (hasAny(s, ['increase glow', 'more glow', 'glow badhao', 'glow up', 'boost glow'])) {
      actions.push({ type: 'adjust_hologram_profile', target: 'glowIntensity', delta: 0.2, label: 'Hologram Glow +20%' });
    } else if (hasAny(s, ['decrease glow', 'less glow', 'glow kam', 'dim glow', 'lower glow'])) {
      actions.push({ type: 'adjust_hologram_profile', target: 'glowIntensity', delta: -0.2, label: 'Hologram Glow -20%' });
    } else if (hasAny(s, ['increase brightness', 'brighter', 'brightness badhao', 'zyada bright'])) {
      actions.push({ type: 'adjust_hologram_profile', target: 'brightness', delta: 0.15, label: 'Hologram Brightness +15%' });
    } else if (hasAny(s, ['decrease brightness', 'darker hologram', 'brightness kam', 'dim hologram'])) {
      actions.push({ type: 'adjust_hologram_profile', target: 'brightness', delta: -0.15, label: 'Hologram Brightness -15%' });
    } else if (hasAny(s, ['stop rotation', 'freeze rotation', 'rotation band', 'rotation off'])) {
      actions.push({ type: 'adjust_hologram_profile', target: 'rotationSpeed', value: 0, label: 'Hologram Rotation: Stopped' });
    } else if (hasAny(s, ['start rotation', 'resume rotation', 'rotation chalu', 'rotation on'])) {
      actions.push({ type: 'adjust_hologram_profile', target: 'rotationSpeed', value: 1.0, label: 'Hologram Rotation: Normal' });
    } else if (hasAny(s, ['bigger hologram', 'larger hologram', 'zoom in hologram', 'hologram bada', 'scale up hologram'])) {
      actions.push({ type: 'adjust_hologram_profile', target: 'scale', delta: 0.1, label: 'Hologram Scale +10%' });
    } else if (hasAny(s, ['smaller hologram', 'hologram chhota', 'zoom out hologram', 'scale down hologram'])) {
      actions.push({ type: 'adjust_hologram_profile', target: 'scale', delta: -0.1, label: 'Hologram Scale -10%' });
    } else if (hasAny(s, ['faster hologram', 'speed up hologram', 'animation tez'])) {
      actions.push({ type: 'adjust_hologram_profile', target: 'animationSpeed', delta: 0.25, label: 'Hologram Speed +' });
    } else if (hasAny(s, ['slower hologram', 'slow down hologram', 'animation dheere'])) {
      actions.push({ type: 'adjust_hologram_profile', target: 'animationSpeed', delta: -0.25, label: 'Hologram Speed -' });
    }
  }

  // 7. THEMES (All 8 unique themes)
  const mentionsTheme = hasAny(s, ['theme', 'color', 'colour', 'palette', 'look', 'vibe', 'थीम', 'रंग']);
  for (const theme of THEME_REGISTRY) {
    const matchedAlias = theme.aliases.find((alias) => {
      // Short words like 'red', 'green', 'pink', 'white' require 'theme/color' context to avoid false triggers
      if (alias.length <= 6 && !['sakura', 'diner', 'blood', 'solar', 'ghost', 'crimson'].includes(alias)) {
        return mentionsTheme && new RegExp(`\\b${alias}\\b`, 'i').test(s);
      }
      if (alias === 'ultron prime' || alias === 'ultron prime theme') {
        return s.includes(alias);
      }
      return (mentionsTheme && s.includes(alias)) || s.includes(`${alias} theme`);
    });
    if (matchedAlias) {
      actions.push({ type: 'set_theme', value: theme.id, label: `Theme: ${theme.displayName}` });
      break;
    }
  }

  // 8. VOICES (Leda / Kore / Achernar)
  const mentionsVoice = hasAny(s, ['voice', 'awaaz', 'awaz', 'sound', 'आवाज़', 'आवाज', 'ভয়েস']);
  let voiceSet = false;
  for (const voice of VOICE_REGISTRY) {
    if (new RegExp(`\\b${voice.id.toLowerCase()}\\b`, 'i').test(s) && (mentionsVoice || hasAny(s, ['use', 'switch', 'change', 'set', 'badlo', 'lagao', 'laga']))) {
      actions.push({ type: 'set_voice', value: voice.id, label: `Voice: ${voice.displayName}` });
      requiresLiveReconnect = true;
      voiceSet = true;
      break;
    }
  }
  if (!voiceSet && mentionsVoice && hasAny(s, ['change', 'switch', 'next', 'different', 'badlo', 'badal', 'दूसरी', 'बदलो'])) {
    const order: VoiceName[] = ['Leda', 'Kore', 'Achernar'];
    const nextVoice = order[(order.indexOf(currentVoice) + 1) % order.length];
    actions.push({ type: 'set_voice', value: nextVoice, label: `Voice: Aveylo ${nextVoice}` });
    requiresLiveReconnect = true;
  }

  // 9. VOICE STYLES
  if (hasAny(s, ['vtuber', 'v-tuber', 'playful voice', 'playful style'])) {
    actions.push({ type: 'set_voice_style', value: 'vtuber', label: 'Voice Style: Aveylo Playful (EN)' });
    requiresLiveReconnect = true;
  } else if (hasAny(s, ['japanese girl', 'japanese style', 'japanese accent', 'japanese voice'])) {
    actions.push({ type: 'set_voice_style', value: 'japanese_girl', label: 'Voice Style: Japanese Girl (EN)' });
    requiresLiveReconnect = true;
  } else if (hasAny(s, ['cute and warm', 'cute & warm', 'cute voice', 'warm voice', 'sweet voice', 'pyaari awaaz', 'meethi awaaz'])) {
    actions.push({ type: 'set_voice_style', value: 'cute_warm', label: 'Voice Style: Cute & Warm' });
    requiresLiveReconnect = true;
  } else if (hasAny(s, ['natural style', 'normal style', 'default style', 'normal accent'])) {
    actions.push({ type: 'set_voice_style', value: 'default', label: 'Voice Style: Natural' });
    requiresLiveReconnect = true;
  }

  // 10. TYPOGRAPHY & FONTS
  if (hasAny(s, ['reset font', 'reset typography', 'default typography', 'font reset'])) {
    actions.push({ type: 'reset_typography', label: 'Reset Typography' });
  } else {
    const { slot } = detectFontSlot(s);
    for (const font of FONT_REGISTRY) {
      if (font.aliases.some((alias) => s.includes(alias))) {
        actions.push({ type: 'set_font', value: font.id, slot, label: `Font (${slot}): ${font.displayName}` });
        break;
      }
    }
    if (hasAny(s, ['increase font size', 'bigger font', 'larger text', 'font bada', 'text bada', 'increase text size'])) {
      actions.push({ type: 'set_font_scale', delta: 0.05, label: 'Font Size +5%' });
    } else if (hasAny(s, ['decrease font size', 'smaller font', 'smaller text', 'font chhota', 'text chhota', 'decrease text size'])) {
      actions.push({ type: 'set_font_scale', delta: -0.05, label: 'Font Size -5%' });
    }
  }

  // 11. PERSONALITY
  if (hasAny(s, ['professional mode', 'be professional', 'formal mode', 'office mode', 'work mode'])) {
    actions.push({ type: 'set_personality', value: 'professional', label: 'Personality: Professional' });
    requiresLiveReconnect = true;
  } else if (hasAny(s, ['companion mode', 'caring mode', 'gf mode', 'be caring'])) {
    actions.push({ type: 'set_personality', value: 'gf', label: 'Personality: Companion' });
    requiresLiveReconnect = true;
  } else if (hasAny(s, ['assistant mode', 'balanced mode', 'casual mode'])) {
    actions.push({ type: 'set_personality', value: 'assistant', label: 'Personality: Assistant' });
    requiresLiveReconnect = true;
  }

  // 12. LANGUAGE
  for (const lang of LANGUAGE_REGISTRY) {
    const matched = lang.aliases.some(
      (a) =>
        s.includes(`speak in ${a}`) ||
        s.includes(`${a} mode`) ||
        s.includes(`${a} mein bolo`) ||
        s.includes(`only ${a}`) ||
        s.includes(`switch to ${a}`) ||
        s.includes(`language ${a}`) ||
        (a === 'বাংলা' && s.includes('বাংলা'))
    );
    if (matched) {
      actions.push({ type: 'set_language', value: lang.id, label: `Language: ${lang.displayName}` });
      requiresLiveReconnect = true;
      break;
    }
  }

  // 13. SPEECH RATE
  if (hasAny(s, ['speak slower', 'talk slower', 'dheere bolo', 'slow down', 'dhire bolo'])) {
    actions.push({ type: 'set_speech_rate', delta: -0.15, label: 'Speech Rate Slower' });
  } else if (hasAny(s, ['speak faster', 'talk faster', 'jaldi bolo', 'tez bolo', 'speed up'])) {
    actions.push({ type: 'set_speech_rate', delta: 0.15, label: 'Speech Rate Faster' });
  } else if (hasAny(s, ['normal speed', 'reset speed', 'default speed'])) {
    actions.push({ type: 'set_speech_rate', value: 1.0, label: 'Speech Rate: 1.00x' });
  }

  // 14. RESPONSE LENGTH
  if (hasAny(s, ['short answers', 'concise answers', 'keep it short', 'be brief', 'chhota jawab'])) {
    actions.push({ type: 'set_response_length', value: 'concise', label: 'Response Length: Concise' });
    requiresLiveReconnect = true;
  } else if (hasAny(s, ['detailed answers', 'more detail', 'explain in detail', 'detail mein'])) {
    actions.push({ type: 'set_response_length', value: 'detailed', label: 'Response Length: Detailed' });
    requiresLiveReconnect = true;
  } else if (hasAny(s, ['balanced answers', 'medium length'])) {
    actions.push({ type: 'set_response_length', value: 'balanced', label: 'Response Length: Balanced' });
    requiresLiveReconnect = true;
  }

  // 15. ZEN MODE / MOTION / SFX / REACTOR INTENSITY / PERFORMANCE
  if (hasAny(s, ['zen mode on', 'enable zen', 'turn on zen', 'enter zen', 'hide hud', 'focus mode'])) {
    actions.push({ type: 'set_zen_mode', value: true, label: 'Zen Mode: ON' });
  } else if (hasAny(s, ['zen mode off', 'disable zen', 'turn off zen', 'exit zen', 'show hud'])) {
    actions.push({ type: 'set_zen_mode', value: false, label: 'Zen Mode: OFF' });
  }

  if (hasAny(s, ['reduce motion', 'reduced motion on', 'stop animations', 'less motion'])) {
    actions.push({ type: 'set_reduced_motion', value: true, label: 'Reduced Motion: ON' });
  } else if (hasAny(s, ['reduced motion off', 'full motion', 'restore animations', 'enable animation'])) {
    actions.push({ type: 'set_reduced_motion', value: false, label: 'Reduced Motion: OFF' });
  }

  if (hasAny(s, ['sound effects off', 'disable sound effects', 'sfx off', 'mute sfx', 'no sound effects'])) {
    actions.push({ type: 'set_sound_effects', value: false, label: 'Sound Effects: OFF' });
  } else if (hasAny(s, ['sound effects on', 'enable sound effects', 'sfx on', 'unmute sfx'])) {
    actions.push({ type: 'set_sound_effects', value: true, label: 'Sound Effects: ON' });
  }

  if (hasAny(s, ['overdrive', 'reactor overdrive', 'max energy'])) {
    actions.push({ type: 'set_orb_intensity', value: 'overdrive', label: 'Reactor: Overdrive' });
  } else if (hasAny(s, ['battery saver', 'low power mode', 'battery mode'])) {
    actions.push({ type: 'set_performance', value: 'battery', label: 'Performance: Battery Saver' });
  } else if (hasAny(s, ['ultra performance', 'ultra graphics', 'max quality'])) {
    actions.push({ type: 'set_performance', value: 'ultra', label: 'Performance: Ultra' });
  } else if (hasAny(s, ['balanced performance', 'auto performance'])) {
    actions.push({ type: 'set_performance', value: 'auto', label: 'Performance: Auto' });
  }

  return { actions, requiresLiveReconnect };
}

/**
 * Resolves a single or compound voice/text utterance into safe, deterministic actions.
 * Handles negation, question filtering, ambiguity clarification, and secret-key protection.
 */
export function resolveVoiceCustomizationCommand(
  rawInput: string,
  currentVoice: VoiceName = 'Leda'
): CommandResolution {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { kind: 'no_match', actions: [], ignoredSegments: [], requiresLiveReconnect: false };
  }

  if (detectSecretVoiceAttempt(trimmed)) {
    return {
      kind: 'blocked_secret',
      actions: [{ type: 'provider_blocked_voice_secret', label: 'Protected Credential Guard' }],
      ignoredSegments: [],
      reason: 'For your safety, API keys cannot be spoken, read aloud, or set by voice. Please configure them inside Config → AI Engine & API Management.',
      requiresLiveReconnect: false,
    };
  }

  if (isInformationalQuestion(trimmed)) {
    return {
      kind: 'question',
      actions: [],
      ignoredSegments: [trimmed],
      reason: 'Informational question detected — leaving settings unchanged.',
      requiresLiveReconnect: false,
    };
  }

  const segments = splitCompoundCommand(trimmed);
  const allActions: CustomizationCommandAction[] = [];
  const ignoredSegments: string[] = [];
  let requiresLiveReconnect = false;
  let clarification: ClarificationPrompt | undefined;

  for (const seg of segments) {
    if (isNegatedSegment(seg)) {
      ignoredSegments.push(seg);
      continue;
    }
    const res = resolveSingleSegment(seg, currentVoice);
    if (res.clarification) {
      clarification = res.clarification;
    }
    if (res.actions.length > 0) {
      allActions.push(...res.actions);
      if (res.requiresLiveReconnect) requiresLiveReconnect = true;
    }
  }

  if (allActions.length === 0 && clarification) {
    return {
      kind: 'clarification',
      actions: [],
      ignoredSegments,
      clarification,
      requiresLiveReconnect: false,
    };
  }

  if (allActions.length === 0 && ignoredSegments.length > 0) {
    return {
      kind: 'negated',
      actions: [],
      ignoredSegments,
      reason: 'No setting was changed because your request excluded that change.',
      requiresLiveReconnect: false,
    };
  }

  if (allActions.length === 0) {
    return {
      kind: 'no_match',
      actions: [],
      ignoredSegments,
      requiresLiveReconnect: false,
    };
  }

  return {
    kind: 'actions',
    actions: allActions,
    ignoredSegments,
    clarification,
    requiresLiveReconnect,
  };
}
