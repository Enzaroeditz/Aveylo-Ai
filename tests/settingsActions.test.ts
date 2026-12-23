import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildMoshiSystemPrompt } from '../server/aiConfig';
import { parseVoiceSettingsCommand } from '../src/ai/settingsActionEngine';
import { VOICE_OPTIONS } from '../src/types/moshi';
import { clampSpeechRate, DEFAULT_SETTINGS, normalizeSettings } from '../src/utils/storage';

test('MOSHI is officially female with Moshi Leda VTuber as default', () => {
  assert.equal(DEFAULT_SETTINGS.voice, 'Leda');
  assert.equal(DEFAULT_SETTINGS.voiceStyle, 'vtuber');
  assert.deepEqual(
    VOICE_OPTIONS.map((v) => ({ value: v.value, label: v.label, gender: v.gender })),
    [
      { value: 'Leda', label: 'Moshi Leda', gender: 'female' },
      { value: 'Kore', label: 'Moshi Kore', gender: 'female' },
      { value: 'Achernar', label: 'Moshi Achernar', gender: 'female' },
    ]
  );
});

test('honestly declines male voice requests because MOSHI is officially female', () => {
  const res = parseVoiceSettingsCommand(
    'MOSHI, change your voice to a male voice.',
    DEFAULT_SETTINGS
  );
  assert.equal(res.matched, true);
  assert.equal(res.patch.voice, undefined);
  assert.equal(res.warnings.length, 1);
  assert.match(res.summary, /officially female/i);
  assert.match(res.summary, /Moshi Leda/i);
});

test('executes compound Hinglish command across voice, personality, and theme', () => {
  const res = parseVoiceSettingsCommand(
    'MOSHI, apni voice change karo, thoda professional bano aur red theme laga do.',
    DEFAULT_SETTINGS
  );
  assert.equal(res.matched, true);
  assert.ok(res.patch.voice && res.patch.voice !== DEFAULT_SETTINGS.voice);
  assert.equal(res.patch.personality, 'professional');
  assert.equal(res.patch.accentTone, 'crimson');
  assert.equal(res.changes.length, 3);
  assert.equal(res.requiresLiveReconnect, true);
});

test('honestly reports unavailable celebrity/custom voice without faking success', () => {
  const res = parseVoiceSettingsCommand(
    'Change your voice to Morgan Freeman voice',
    DEFAULT_SETTINGS
  );
  assert.equal(res.matched, true);
  assert.equal(res.patch.voice, undefined);
  assert.equal(res.warnings.length, 1);
  assert.match(res.summary, /not available/i);
});

test('honestly reports unavailable theme colors without faking success', () => {
  const res = parseVoiceSettingsCommand('Set purple theme', DEFAULT_SETTINGS);
  assert.equal(res.matched, true);
  assert.equal(res.patch.accentTone, undefined);
  assert.equal(res.warnings.length, 1);
  assert.match(res.summary, /Sakura Petals/i);
});

test('supports all 4 new glassmorphism themes and VTuber default voice style', () => {
  assert.equal(DEFAULT_SETTINGS.voiceStyle, 'vtuber');
  assert.equal(DEFAULT_SETTINGS.accentTone, 'ultron');

  assert.equal(parseVoiceSettingsCommand('set pink petals theme', DEFAULT_SETTINGS).patch.accentTone, 'sakura');
  assert.equal(parseVoiceSettingsCommand('switch to green leaf theme', DEFAULT_SETTINGS).patch.accentTone, 'botanical');
  assert.equal(parseVoiceSettingsCommand('yellow burger pizza theme', DEFAULT_SETTINGS).patch.accentTone, 'diner');
  assert.equal(parseVoiceSettingsCommand('give me ultron vibe', DEFAULT_SETTINGS).patch.accentTone, 'ultron');
});

test('clamps speech rate safely and handles slower/faster commands', () => {
  assert.equal(clampSpeechRate(0.2), 0.7);
  assert.equal(clampSpeechRate(2.5), 1.4);
  assert.equal(clampSpeechRate(Number.NaN), 1.0);

  const slower = parseVoiceSettingsCommand('Speak slower', {
    ...DEFAULT_SETTINGS,
    speechRate: 0.75,
  });
  assert.equal(slower.patch.speechRate, 0.7);

  const faster = parseVoiceSettingsCommand('tez bolo', {
    ...DEFAULT_SETTINGS,
    speechRate: 1.0,
  });
  assert.equal(faster.patch.speechRate, 1.15);
});

test('handles Zen Mode, orb intensity, reduced motion, language, and response length', () => {
  const zen = parseVoiceSettingsCommand('Turn on Zen Mode', DEFAULT_SETTINGS);
  assert.equal(zen.patch.zenMode, true);

  const orb = parseVoiceSettingsCommand(
    'Make your orb more energetic and reduce motion',
    DEFAULT_SETTINGS
  );
  assert.equal(orb.patch.orbIntensity, 'energetic');
  assert.equal(orb.patch.reducedMotion, true);

  const lang = parseVoiceSettingsCommand(
    'Speak in Hindi with short answers',
    DEFAULT_SETTINGS
  );
  assert.equal(lang.patch.preferredLanguage, 'hi');
  assert.equal(lang.patch.responseLength, 'concise');
});

test('migrates legacy accents and retired male/removed voices cleanly to Moshi Leda', () => {
  const migrated = normalizeSettings({
    accentTone: 'cyan',
    voice: 'Charon',
    outfit: 'cyber',
    characterView: 'portrait',
    speechRate: 9,
  });
  assert.equal(migrated.accentTone, 'crimson');
  assert.equal(migrated.voice, 'Leda');
  assert.equal(migrated.outfit, 'cyber');
  assert.equal(migrated.characterView, 'portrait');
  assert.equal(migrated.speechRate, 1.4);

  assert.equal(normalizeSettings({ voice: 'Aoede' }).voice, 'Leda');
  assert.equal(normalizeSettings({ voice: 'Fenrir' }).voice, 'Leda');
  assert.equal(normalizeSettings({ voice: 'Zephyr' }).voice, 'Leda');
});

test('live_voice prompt informs AI of official female Moshi voices and forbids refusing valid voice switches', () => {
  const prompt = buildMoshiSystemPrompt({
    userName: 'Alex',
    voice: 'Leda',
    personality: 'professional',
    preferredLanguage: 'en',
    responseLength: 'concise',
    mode: 'live_voice',
  });
  assert.match(prompt, /Current active voice: Leda/);
  assert.match(prompt, /officially female/i);
  assert.match(prompt, /Moshi Leda/);
  assert.match(prompt, /Moshi Kore/);
  assert.match(prompt, /Moshi Achernar/);
  assert.match(prompt, /NEVER say you cannot change your voice/i);
});

test('chat_with_tools prompt instructs AI to call update_moshi_settings for voice changes', () => {
  const prompt = buildMoshiSystemPrompt({
    userName: 'Alex',
    voice: 'Kore',
    personality: 'gf',
    preferredLanguage: 'hinglish',
    responseLength: 'concise',
    mode: 'chat_with_tools',
  });
  assert.match(prompt, /Current active voice: Kore/);
  assert.match(prompt, /ALWAYS call update_moshi_settings/i);
  assert.match(prompt, /NEVER claim "I cannot change my voice"/i);
});

test('handles natural conversational phrasing for voice, theme, pace, mode, and Zen', () => {
  const guyVoice = parseVoiceSettingsCommand('talk like a guy', DEFAULT_SETTINGS);
  assert.equal(guyVoice.patch.voice, undefined);
  assert.match(guyVoice.summary, /officially female/i);

  const womanVoice = parseVoiceSettingsCommand('sound like a woman', {
    ...DEFAULT_SETTINGS,
    voice: 'Kore',
  });
  assert.ok(['Kore', 'Leda', 'Achernar'].includes(womanVoice.patch.voice ?? ''));

  const slower = parseVoiceSettingsCommand('talk a bit slower', {
    ...DEFAULT_SETTINGS,
    speechRate: 1.0,
  });
  assert.equal(slower.patch.speechRate, 0.85);

  const work = parseVoiceSettingsCommand('work mode please', DEFAULT_SETTINGS);
  assert.equal(work.patch.personality, 'professional');

  const zen = parseVoiceSettingsCommand('go distraction free', DEFAULT_SETTINGS);
  assert.equal(zen.patch.zenMode, true);

  const darkRed = parseVoiceSettingsCommand('switch to darker red theme', DEFAULT_SETTINGS);
  assert.equal(darkRed.patch.accentTone, 'blood');

  const boost = parseVoiceSettingsCommand('boost reactor', DEFAULT_SETTINGS);
  assert.equal(boost.patch.orbIntensity, 'energetic');
});

test('live_voice prompt includes sanitized recentHistory turns for reconnect continuity', () => {
  const prompt = buildMoshiSystemPrompt({
    userName: 'Alex',
    voice: 'Leda',
    personality: 'professional',
    preferredLanguage: 'en',
    responseLength: 'concise',
    mode: 'live_voice',
    recentHistory: [
      { role: 'user', text: 'Let us plan\n  my morning   workout.' },
      { role: 'assistant', text: 'Sure, let us start with a 10-minute warm-up.' },
    ],
  });
  assert.match(prompt, /Recent conversation context/);
  assert.match(prompt, /User: Let us plan my morning workout\./);
  assert.match(prompt, /MOSHI: Sure, let us start with a 10-minute warm-up\./);
});

test('supports Japanese Girl (EN), Cute & Warm, and Moshi VTuber (EN) voice styles', () => {
  const jp = parseVoiceSettingsCommand('talk like a japanese girl', DEFAULT_SETTINGS);
  assert.equal(jp.patch.voiceStyle, 'japanese_girl');
  assert.equal(jp.requiresLiveReconnect, true);

  const namedNew = parseVoiceSettingsCommand('switch voice to Achernar', DEFAULT_SETTINGS);
  assert.equal(namedNew.patch.voice, 'Achernar');

  const cute = parseVoiceSettingsCommand('I want a cute and warm voice', DEFAULT_SETTINGS);
  assert.equal(cute.patch.voiceStyle, 'cute_warm');

  const vtuber = parseVoiceSettingsCommand('switch to vtuber voice style', {
    ...DEFAULT_SETTINGS,
    voiceStyle: 'default',
  });
  assert.equal(vtuber.patch.voiceStyle, 'vtuber');
  assert.equal(vtuber.requiresLiveReconnect, true);

  const prompt = buildMoshiSystemPrompt({
    userName: 'Alex',
    voice: 'Leda',
    voiceStyle: 'vtuber',
    personality: 'gf',
    preferredLanguage: 'en',
    mode: 'live_voice',
  });
  assert.match(prompt, /Current voice style: vtuber/);
  assert.match(prompt, /SPEAKING STYLE \(ENGLISH VTUBER — BRIGHT, PLAYFUL & CHEEKY\)/);
  assert.match(prompt, /Preferred language: English/);
});
