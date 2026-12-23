import {
  VOICE_OPTIONS,
  type AccentTone,
  type MoshiSettings,
  type OrbIntensity,
  type PersonalityMode,
  type PreferredLanguage,
  type ResponseLength,
  type SettingsPatch,
  type VoiceName,
  type VoiceStyle,
} from '../types/moshi';
import { clampSpeechRate } from '../utils/storage';

export interface SettingsActionResolution {
  matched: boolean;
  patch: SettingsPatch;
  changes: string[];
  warnings: string[];
  summary: string;
  requiresLiveReconnect: boolean;
}

const FEMALE_VOICES: VoiceName[] = VOICE_OPTIONS.map((v) => v.value);

function pickNextVoice(current: VoiceName, pool: VoiceName[]): VoiceName {
  const idx = pool.indexOf(current);
  if (idx === -1) return pool[0];
  return pool[(idx + 1) % pool.length];
}

function hasAny(text: string, patterns: (string | RegExp)[]): boolean {
  return patterns.some((p) => (typeof p === 'string' ? text.includes(p) : p.test(text)));
}

/**
 * Schema-validated, deterministic natural-language settings parser.
 * Supports single & compound commands across English, Hindi, and Hinglish.
 * Never executes arbitrary code; every patch field is validated against MOSHI allowlists.
 */
export function parseVoiceSettingsCommand(
  rawInput: string,
  current: Pick<
    MoshiSettings,
    | 'voice'
    | 'voiceStyle'
    | 'personality'
    | 'accentTone'
    | 'speechRate'
    | 'responseLength'
    | 'preferredLanguage'
    | 'orbIntensity'
    | 'reducedMotion'
    | 'soundEffects'
    | 'zenMode'
  >
): SettingsActionResolution {
  const text = rawInput.trim().toLowerCase();
  if (!text) {
    return {
      matched: false,
      patch: {},
      changes: [],
      warnings: [],
      summary: '',
      requiresLiveReconnect: false,
    };
  }

  const patch: SettingsPatch = {};
  const changes: string[] = [];
  const warnings: string[] = [];
  let requiresLiveReconnect = false;

  // 1a. NAMED VOICE SELECTION
  let voiceMatched = false;
  for (const opt of VOICE_OPTIONS) {
    const lowerName = opt.value.toLowerCase();
    if (
      new RegExp(`\\b${lowerName}\\b`).test(text) &&
      hasAny(text, ['voice', 'awaaz', 'awaz', 'sound', 'use', 'switch', 'change', 'badlo', 'lagao', 'set'])
    ) {
      patch.voice = opt.value;
      changes.push(`Voice set to ${opt.label}`);
      requiresLiveReconnect = true;
      voiceMatched = true;
      break;
    }
  }

  // 1b. VOICE STYLE (VTuber EN, Japanese Girl, Cute & Warm, or back to Natural)
  let voiceStyleMatched = false;
  if (
    hasAny(text, [
      'vtuber',
      'v-tuber',
      'vtuber voice',
      'vtuber style',
      'playful vtuber',
      'anime streamer',
      'streamer girl',
      'talk like a vtuber',
      'sound like a vtuber',
    ])
  ) {
    patch.voiceStyle = 'vtuber' as VoiceStyle;
    changes.push('Voice style set to Aveylo Playful (EN)');
    requiresLiveReconnect = true;
    voiceStyleMatched = true;
  } else if (
    hasAny(text, [
      'japanese girl',
      'japanese style',
      'japanese accent',
      'japanese voice',
      'talk like a japanese',
      'sound like a japanese',
      'anime girl',
      'jp style',
      'jp voice',
    ])
  ) {
    patch.voiceStyle = 'japanese_girl' as VoiceStyle;
    changes.push('Voice style set to Japanese Girl (EN)');
    requiresLiveReconnect = true;
    voiceStyleMatched = true;
  } else if (
    hasAny(text, [
      'cute and warm',
      'cute & warm',
      'cute voice',
      'warm voice',
      'warmer voice',
      'sweet voice',
      'sweeter tone',
      'cozy voice',
      'sound cute',
      'sound warm',
      'sound more human',
      'more human voice',
      'less robotic',
      'not robotic',
      'feels ai',
      'sound natural and warm',
      'pyaari awaaz',
      'pyari awaz',
      'meethi si awaaz',
    ])
  ) {
    patch.voiceStyle = 'cute_warm' as VoiceStyle;
    changes.push('Voice style set to Cute & Warm');
    requiresLiveReconnect = true;
    voiceStyleMatched = true;
  } else if (
    hasAny(text, [
      'normal style',
      'natural style',
      'default style',
      'remove japanese',
      'no japanese accent',
      'normal accent',
    ])
  ) {
    patch.voiceStyle = 'default' as VoiceStyle;
    changes.push('Voice style reset to Natural');
    requiresLiveReconnect = true;
    voiceStyleMatched = true;
  }

  // 1c. GENDERED / CYCLE VOICE SELECTION
  if (!voiceMatched && !voiceStyleMatched) {
    const mentionsVoice = hasAny(text, [
      /\bvoice\b/,
      /\bawaaz\b/,
      /\bawaz\b/,
      /\bआवाज़\b/,
      /\bआवाज\b/,
    ]);

    const directMaleVoice = hasAny(text, [
      'talk like a guy',
      'talk like a man',
      'sound like a guy',
      'sound like a man',
      'man voice',
      'guy voice',
      'masculine',
      'baritone',
      'deeper voice',
      'bhaari awaaz',
      'bhari awaz',
      'bhari awaaz',
    ]);

    const directFemaleVoice = hasAny(text, [
      'talk like a girl',
      'talk like a woman',
      'sound like a girl',
      'sound like a woman',
      'woman voice',
      'girl voice',
      'feminine',
      'sweeter voice',
      'softer voice',
      'patli awaaz',
      'patli awaz',
      'meethi awaaz',
    ]);

    // Honest check for unsupported celebrity/custom voices
    const unsupportedVoiceHint =
      (mentionsVoice || hasAny(text, ['talk like', 'sound like'])) &&
      hasAny(text, [
        'morgan freeman',
        'jarvis',
        'ultron',
        'batman',
        'iron man',
        'robot voice',
        'anime voice',
        'child voice',
        'kid voice',
        'celebrity',
        'darth vader',
      ]);

    if (unsupportedVoiceHint) {
      warnings.push(
        `That custom voice is not available. Aveylo is officially female with voices: ${VOICE_OPTIONS.map((v) => v.label).join(', ')}.`
      );
    } else if (
      directMaleVoice ||
      (mentionsVoice && hasAny(text, ['male', 'man', 'boy', 'guy', 'ladka', 'deep', 'mard', 'पुरुष']))
    ) {
      warnings.push(
        `Aveylo is officially female — male voices have been retired. Available voices: ${VOICE_OPTIONS.map((v) => v.label).join(', ')}.`
      );
    } else if (
      directFemaleVoice ||
      (mentionsVoice && hasAny(text, ['female', 'woman', 'girl', 'ladki', 'soft', 'sweet', 'महिला']))
    ) {
      const nextVoice = pickNextVoice(current.voice, FEMALE_VOICES);
      const label = VOICE_OPTIONS.find((v) => v.value === nextVoice)?.label ?? `Aveylo ${nextVoice}`;
      patch.voice = nextVoice;
      changes.push(`Voice set to ${label}`);
      requiresLiveReconnect = true;
    } else if (
      mentionsVoice &&
      hasAny(text, [
        'change',
        'switch',
        'next',
        'different',
        'badlo',
        'badal',
        'lagao',
        'दूसरी',
        'बदलो',
      ])
    ) {
      const nextVoice = pickNextVoice(current.voice, FEMALE_VOICES);
      const label = VOICE_OPTIONS.find((v) => v.value === nextVoice)?.label ?? `Aveylo ${nextVoice}`;
      patch.voice = nextVoice;
      changes.push(`Voice switched to ${label}`);
      requiresLiveReconnect = true;
    }
  }

  // 2. PERSONALITY MODE
  if (
    hasAny(text, [
      'professional',
      'strictly professional',
      'more formal',
      'formal',
      'business',
      'office mode',
      'work mode',
      'be serious',
      'serious',
      'pro mode',
      'प्रोफेशनल',
    ])
  ) {
    patch.personality = 'professional' as PersonalityMode;
    changes.push('Personality set to Professional');
    requiresLiveReconnect = true;
  } else if (
    hasAny(text, [
      'gf mode',
      'girlfriend',
      'more caring',
      'caring',
      'be warmer',
      'warm mode',
      'be cute',
      'sweet mode',
      'romantic',
      'companion mode',
    ])
  ) {
    patch.personality = 'gf' as PersonalityMode;
    changes.push('Personality set to Companion');
    requiresLiveReconnect = true;
  } else if (
    hasAny(text, [
      'assistant mode',
      'normal assistant',
      'friendly mode',
      'balanced mode',
      'normal mode',
      'casual mode',
      'be casual',
      'more casual',
      'chill mode',
    ])
  ) {
    patch.personality = 'assistant' as PersonalityMode;
    changes.push('Personality set to Assistant');
    requiresLiveReconnect = true;
  }

  // 3. THEME & ACCENT COLOR
  const mentionsTheme = hasAny(text, ['theme', 'color', 'colour', 'interface', 'look', 'ui', 'palette', 'vibe', 'रंग', 'थीम']);
  if (
    (mentionsTheme && hasAny(text, ['sakura', 'pink', 'petal', 'petals', 'blossom', 'cherry', 'rose', 'gulabi'])) ||
    hasAny(text, ['sakura theme', 'pink theme', 'petal theme', 'petals theme', 'cherry blossom', 'gulabi theme'])
  ) {
    patch.accentTone = 'sakura' as AccentTone;
    changes.push('Theme set to Sakura Petals');
  } else if (
    (mentionsTheme && hasAny(text, ['green', 'leaf', 'leaves', 'emerald', 'botanical', 'forest', 'nature', 'jade', 'hara'])) ||
    hasAny(text, ['green theme', 'leaf theme', 'leaves theme', 'emerald theme', 'botanical theme', 'nature theme', 'hara theme'])
  ) {
    patch.accentTone = 'botanical' as AccentTone;
    changes.push('Theme set to Emerald Leaf');
  } else if (
    (mentionsTheme && hasAny(text, ['yellow', 'burger', 'pizza', 'fast food', 'food', 'diner', 'golden', 'feast', 'amber', 'cheese', 'peela'])) ||
    hasAny(text, ['yellow theme', 'food theme', 'burger theme', 'pizza theme', 'golden feast', 'diner theme', 'fast food theme', 'peela theme'])
  ) {
    patch.accentTone = 'diner' as AccentTone;
    changes.push('Theme set to Golden Feast');
  } else if (
    (mentionsTheme && hasAny(text, ['ultron', 'gunmetal', 'iron', 'villain', 'dark crimson', 'crimson prime'])) ||
    hasAny(text, ['ultron theme', 'ultron vibe', 'ultron mode', 'ultron prime'])
  ) {
    patch.accentTone = 'ultron' as AccentTone;
    changes.push('Theme set to Ultron Prime');
  } else if (
    (mentionsTheme && hasAny(text, ['blood', 'dark red', 'darker red', 'maroon', 'burgundy'])) ||
    hasAny(text, ['dark scarlet', 'blood theme', 'darker red'])
  ) {
    patch.accentTone = 'blood' as AccentTone;
    changes.push('Theme set to Dark Scarlet');
  } else if (
    (mentionsTheme && hasAny(text, ['crimson', 'red', 'scarlet', 'laal', 'lal', 'लाल'])) ||
    hasAny(text, ['red theme', 'crimson red', 'crimson theme', 'laal theme', 'scarlet'])
  ) {
    patch.accentTone = 'crimson' as AccentTone;
    changes.push('Theme set to Crimson Core (#FF3030)');
  } else if (
    (mentionsTheme && hasAny(text, ['orange', 'solar', 'ember', 'narangi', 'fire', 'sunset'])) ||
    hasAny(text, ['solar theme', 'orange theme', 'ember theme', 'fire theme', 'sunset theme'])
  ) {
    patch.accentTone = 'solar' as AccentTone;
    changes.push('Theme set to Solar Ember (#FF6A35)');
  } else if (
    (mentionsTheme && hasAny(text, ['white', 'mono', 'monochrome', 'silver', 'grey', 'gray', 'titanium', 'ghost', 'minimal'])) ||
    hasAny(text, ['ghost theme', 'mono theme', 'white theme', 'silver theme', 'minimal theme', 'monochrome'])
  ) {
    patch.accentTone = 'ghost' as AccentTone;
    changes.push('Theme set to Titanium Mono');
  } else if (
    mentionsTheme &&
    hasAny(text, ['blue', 'purple', 'neon', 'violet', 'aqua', 'cyan'])
  ) {
    warnings.push(
      'Themes available are Sakura Petals, Emerald Leaf, Golden Feast, Ultron Prime, Crimson Core, Solar Ember, Dark Scarlet, and Titanium Mono.'
    );
  }

  // 4. SPEECH RATE
  if (
    hasAny(text, [
      'speak slower',
      'speak a little slower',
      'talk slower',
      'talk a bit slower',
      'slow down',
      'slow it down',
      'calm pace',
      'slower voice',
      'dheere bolo',
      'dhire bolo',
      'aahista',
      'slowly',
      'धीरे बोलो',
    ])
  ) {
    const nextRate = clampSpeechRate(current.speechRate - 0.15);
    patch.speechRate = nextRate;
    changes.push(`Speech rate lowered to ${nextRate.toFixed(2)}x`);
  } else if (
    hasAny(text, [
      'speak faster',
      'speak a little faster',
      'talk faster',
      'talk a bit faster',
      'speed up',
      'speed it up',
      'pick up the pace',
      'faster voice',
      'jaldi bolo',
      'tez bolo',
      'fast speech',
      'तेज बोलो',
    ])
  ) {
    const nextRate = clampSpeechRate(current.speechRate + 0.15);
    patch.speechRate = nextRate;
    changes.push(`Speech rate raised to ${nextRate.toFixed(2)}x`);
  } else if (hasAny(text, ['normal speed', 'normal rate', 'reset speed', 'default speed'])) {
    patch.speechRate = 1.0;
    changes.push('Speech rate reset to 1.00x');
  }

  // 5. ORB / REACTOR ANIMATION INTENSITY
  const mentionsOrb = hasAny(text, ['orb', 'core', 'reactor', 'ring', 'animation', 'energy']);
  if (
    (mentionsOrb && hasAny(text, ['overdrive', 'max', 'maximum', 'intense', 'beast', 'hyper', 'wild'])) ||
    hasAny(text, ['boost reactor', 'power up', 'turn up the energy'])
  ) {
    patch.orbIntensity = hasAny(text, ['overdrive', 'max', 'maximum', 'beast', 'hyper', 'wild'])
      ? ('overdrive' as OrbIntensity)
      : ('energetic' as OrbIntensity);
    changes.push(
      patch.orbIntensity === 'overdrive' ? 'Reactor set to Overdrive' : 'Reactor set to Energetic'
    );
  } else if (mentionsOrb && hasAny(text, ['energetic', 'faster', 'more active', 'high', 'tez', 'power'])) {
    patch.orbIntensity = 'energetic' as OrbIntensity;
    changes.push('Reactor set to Energetic');
  } else if (
    (mentionsOrb && hasAny(text, ['calm', 'slow', 'chill', 'subtle', 'minimal', 'quiet', 'dheere', 'shaant'])) ||
    hasAny(text, ['calm down the core'])
  ) {
    patch.orbIntensity = 'calm' as OrbIntensity;
    changes.push('Reactor set to Calm');
  } else if (mentionsOrb && hasAny(text, ['balanced', 'normal', 'default', 'reset'])) {
    patch.orbIntensity = 'balanced' as OrbIntensity;
    changes.push('Reactor set to Balanced');
  }

  // 6. ZEN MODE
  if (
    hasAny(text, [
      'turn on zen',
      'enable zen',
      'enter zen',
      'zen mode on',
      'activate zen',
      'hide ui',
      'hide hud',
      'clean screen',
      'distraction free',
      'minimal hud',
      'focus mode',
      'full screen orb',
    ]) ||
    text === 'zen mode'
  ) {
    patch.zenMode = true;
    changes.push('Zen Mode enabled');
  } else if (
    hasAny(text, [
      'turn off zen',
      'disable zen',
      'exit zen',
      'zen mode off',
      'leave zen',
      'show ui',
      'show hud',
    ])
  ) {
    patch.zenMode = false;
    changes.push('Zen Mode disabled');
  }

  // 7. REDUCED MOTION
  if (
    hasAny(text, [
      'reduce motion',
      'reduced motion on',
      'disable animation',
      'stop animations',
      'less motion',
    ])
  ) {
    patch.reducedMotion = true;
    changes.push('Reduced motion enabled');
  } else if (
    hasAny(text, [
      'enable animation',
      'reduced motion off',
      'full motion',
      'restore animations',
    ])
  ) {
    patch.reducedMotion = false;
    changes.push('Full motion enabled');
  }

  // 8. SOUND EFFECTS
  if (hasAny(text, ['sound effects off', 'disable sound effects', 'sfx off', 'mute sfx', 'no sound effects'])) {
    patch.soundEffects = false;
    changes.push('Sound effects disabled');
  } else if (hasAny(text, ['sound effects on', 'enable sound effects', 'sfx on', 'unmute sfx'])) {
    patch.soundEffects = true;
    changes.push('Sound effects enabled');
  }

  // 9. RESPONSE LENGTH
  if (
    hasAny(text, [
      'short answers',
      'be brief',
      'briefly',
      'in short',
      'one line',
      'two lines',
      'tldr',
      'concise answers',
      'keep it short',
      'chhota jawab',
    ])
  ) {
    patch.responseLength = 'concise' as ResponseLength;
    changes.push('Response length set to Concise');
    requiresLiveReconnect = true;
  } else if (
    hasAny(text, [
      'detailed answers',
      'more detail',
      'longer answers',
      'explain more',
      'explain in detail',
      'go deeper',
      'detail mein',
    ])
  ) {
    patch.responseLength = 'detailed' as ResponseLength;
    changes.push('Response length set to Detailed');
    requiresLiveReconnect = true;
  } else if (hasAny(text, ['balanced answers', 'medium length', 'normal length'])) {
    patch.responseLength = 'balanced' as ResponseLength;
    changes.push('Response length set to Balanced');
    requiresLiveReconnect = true;
  }

  // 10. PREFERRED LANGUAGE
  if (hasAny(text, ['speak in hindi', 'hindi mode', 'only hindi', 'hindi mein bolo'])) {
    patch.preferredLanguage = 'hi' as PreferredLanguage;
    changes.push('Language set to Hindi');
    requiresLiveReconnect = true;
  } else if (hasAny(text, ['speak in english', 'english mode', 'english only', 'only english'])) {
    patch.preferredLanguage = 'en' as PreferredLanguage;
    changes.push('Language set to English');
    requiresLiveReconnect = true;
  } else if (hasAny(text, ['hinglish mode', 'speak in hinglish', 'mix hindi english'])) {
    patch.preferredLanguage = 'hinglish' as PreferredLanguage;
    changes.push('Language set to Hinglish');
    requiresLiveReconnect = true;
  } else if (hasAny(text, ['speak in bengali', 'bengali mode', 'bangla mode', 'bangla mein bolo', 'bengali mein bolo', 'বাংলায় বলো', 'বাংলা'])) {
    patch.preferredLanguage = 'bn' as PreferredLanguage;
    changes.push('Language set to Bengali');
    requiresLiveReconnect = true;
  }

  const matched = changes.length > 0 || warnings.length > 0;
  const parts: string[] = [];
  if (changes.length > 0) {
    parts.push(`Updated: ${changes.join(' · ')}.`);
  }
  if (warnings.length > 0) {
    parts.push(warnings.join(' '));
  }

  return {
    matched,
    patch,
    changes,
    warnings,
    summary: parts.join(' '),
    requiresLiveReconnect,
  };
}
