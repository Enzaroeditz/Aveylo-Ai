import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveVoiceCustomizationCommand } from '../src/customization/CommandResolver';
import { splitIntoSpeakableSentences } from '../src/ai/ttsPlayer';
import { SettingsHistoryStack } from '../src/customization/SettingsHistory';
import { DEFAULT_HOLOGRAM_PROFILES } from '../src/utils/hologramSettings';
import { DEFAULT_TYPOGRAPHY_SETTINGS } from '../src/utils/typographySettings';
import type { CustomizationSnapshot } from '../src/customization/CustomizationTypes';

function makeSnapshot(overrides: Partial<CustomizationSnapshot> = {}): CustomizationSnapshot {
  return {
    interfaceMode: 'classic',
    accentTone: 'ultron',
    voice: 'Leda',
    voiceStyle: 'default',
    speechRate: 1.0,
    personality: 'gf',
    preferredLanguage: 'hinglish',
    responseLength: 'concise',
    orbIntensity: 'balanced',
    zenMode: false,
    reducedMotion: false,
    soundEffects: true,
    selectedHologram: 'sentinel_humanoid',
    hologramProfiles: structuredClone(DEFAULT_HOLOGRAM_PROFILES),
    typography: structuredClone(DEFAULT_TYPOGRAPHY_SETTINGS),
    performanceProfile: 'auto',
    ...overrides,
  };
}

test('resolves all 8 unique themes accurately', () => {
  const cases: Array<[string, string]> = [
    ['set sakura theme', 'sakura'],
    ['emerald leaf theme lagao', 'botanical'],
    ['golden feast theme', 'diner'],
    ['ultron prime theme', 'ultron'],
    ['crimson core theme', 'crimson'],
    ['solar ember theme', 'solar'],
    ['dark scarlet theme', 'blood'],
    ['titanium mono theme', 'ghost'],
  ];
  for (const [input, expected] of cases) {
    const res = resolveVoiceCustomizationCommand(input, 'Leda');
    assert.equal(res.kind, 'actions', `Expected action for "${input}"`);
    const themeAction = res.actions.find((a) => a.type === 'set_theme');
    assert.equal(themeAction?.value, expected, `Expected ${expected} for "${input}"`);
  }
});

test('distinguishes Ultron Beast Mode from Ultron Prime theme and clarifies ambiguous "Ultron laga do"', () => {
  const beast = resolveVoiceCustomizationCommand('Ultron Beast Mode on', 'Leda');
  assert.equal(beast.kind, 'actions');
  assert.equal(beast.actions[0].type, 'set_interface_mode');
  assert.equal(beast.actions[0].value, 'beast');

  const prime = resolveVoiceCustomizationCommand('Ultron Prime theme lagao', 'Leda');
  assert.equal(prime.kind, 'actions');
  assert.equal(prime.actions[0].type, 'set_theme');
  assert.equal(prime.actions[0].value, 'ultron');

  const ambig = resolveVoiceCustomizationCommand('Ultron laga do', 'Leda');
  assert.equal(ambig.kind, 'clarification');
  assert.ok(ambig.clarification);
  assert.equal(ambig.clarification!.options.length, 3);
});

test('handles negation across Hinglish, Hindi, and English', () => {
  const r1 = resolveVoiceCustomizationCommand('Beast Mode mat lagana', 'Leda');
  assert.equal(r1.kind, 'negated');
  assert.equal(r1.actions.length, 0);

  const r2 = resolveVoiceCustomizationCommand('Voice change nahi karna', 'Leda');
  assert.equal(r2.kind, 'negated');

  const r3 = resolveVoiceCustomizationCommand("don't switch to sakura theme", 'Leda');
  assert.equal(r3.kind, 'negated');
});

test('filters informational comparison questions without mutating settings', () => {
  const q1 = resolveVoiceCustomizationCommand('Kore aur Leda mein difference kya hai?', 'Leda');
  assert.equal(q1.kind, 'question');
  assert.equal(q1.actions.length, 0);

  const q2 = resolveVoiceCustomizationCommand('Ultron Prime aur Beast Mode mein kya farak hai?', 'Leda');
  assert.equal(q2.kind, 'question');
  assert.equal(q2.actions.length, 0);
});

test('executes compound commands while respecting negated segments', () => {
  const res = resolveVoiceCustomizationCommand(
    'Ultron Beast Mode on, voice Kore, aur UT Breado Sans lagao',
    'Leda'
  );
  assert.equal(res.kind, 'actions');
  assert.ok(res.actions.some((a) => a.type === 'set_interface_mode' && a.value === 'beast'));
  assert.ok(res.actions.some((a) => a.type === 'set_voice' && a.value === 'Kore'));
  assert.ok(res.actions.some((a) => a.type === 'set_font' && a.value === 'ut_breado_sans'));

  const mixed = resolveVoiceCustomizationCommand(
    'voice Kore karo aur Beast Mode mat lagana',
    'Leda'
  );
  assert.equal(mixed.kind, 'actions');
  assert.ok(mixed.actions.some((a) => a.type === 'set_voice' && a.value === 'Kore'));
  assert.ok(!mixed.actions.some((a) => a.type === 'set_interface_mode'));
  assert.equal(mixed.ignoredSegments.length, 1);
});

test('supports Bengali language, hologram controls, provider controls, and voice secret guard', () => {
  const bn = resolveVoiceCustomizationCommand('speak in bengali', 'Leda');
  assert.equal(bn.actions[0]?.type, 'set_language');
  assert.equal(bn.actions[0]?.value, 'bn');

  const holo = resolveVoiceCustomizationCommand('OpenUltron orb and increase glow', 'Leda');
  assert.ok(holo.actions.some((a) => a.type === 'set_hologram' && a.value === 'openultron_orb'));
  assert.ok(holo.actions.some((a) => a.type === 'adjust_hologram_profile' && a.target === 'glowIntensity'));

  const status = resolveVoiceCustomizationCommand('kaunsa brain active hai?', 'Leda');
  assert.equal(status.kind, 'actions');
  assert.equal(status.actions[0].type, 'provider_status_query');

  const backup = resolveVoiceCustomizationCommand('secondary brain activate karo', 'Leda');
  assert.equal(backup.actions[0].type, 'provider_switch_backup');

  const restore = resolveVoiceCustomizationCommand('Grok par wapas aa jao', 'Leda');
  assert.equal(restore.actions[0].type, 'provider_restore_auto');

  const secret = resolveVoiceCustomizationCommand('my key is sk-1234567890abcdef', 'Leda');
  assert.equal(secret.kind, 'blocked_secret');

  const readSecret = resolveVoiceCustomizationCommand('read my API key aloud', 'Leda');
  assert.equal(readSecret.kind, 'blocked_secret');
});

test('undo history stack pushes and pops snapshots cleanly', () => {
  const stack = new SettingsHistoryStack();
  assert.equal(stack.size(), 0);
  stack.push('Theme change', makeSnapshot({ accentTone: 'sakura' }));
  stack.push('Mode change', makeSnapshot({ interfaceMode: 'beast' }));
  assert.equal(stack.size(), 2);
  const top = stack.pop();
  assert.equal(top?.snapshot.interfaceMode, 'beast');
  const next = stack.pop();
  assert.equal(next?.snapshot.accentTone, 'sakura');
  assert.equal(stack.pop(), null);
});

test('TTS sentence splitter respects abbreviations, decimals, Hindi purna viram, and code blocks', () => {
  const r1 = splitIntoSpeakableSentences('Dr. Smith checked version 3.14 today. Ready for more? ', false);
  assert.deepEqual(r1.ready, ['Dr. Smith checked version 3.14 today.', 'Ready for more?']);
  assert.equal(r1.remainder, '');

  const r2 = splitIntoSpeakableSentences('नमस्ते सूर्य। आज क्या करना है? ', false);
  assert.deepEqual(r2.ready, ['नमस्ते सूर्य।', 'आज क्या करना है?']);

  const r3 = splitIntoSpeakableSentences('Here is code:\n```js\nconsole.log(1)\n```\nDone.', true);
  assert.ok(r3.ready.some((s) => s.includes('code snippet shown on screen')));
  assert.ok(!r3.ready.some((s) => s.includes('console.log')));
});
