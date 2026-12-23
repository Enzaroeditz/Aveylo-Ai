import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildMoshiSystemPrompt } from '../server/aiConfig';
import {
  formatHiddenSystemMemoryForPrompt,
  getHiddenSystemMemoryEntries,
  MOSHI_HIDDEN_CAPABILITIES,
} from '../src/memory/hiddenCapabilitiesMemory';
import { createMemoryStore, type StorageLike } from '../src/utils/memoryStore';

function createMockStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
    removeItem: (k) => {
      map.delete(k);
    },
  };
}

test('hidden capabilities memory catalogs every Config Console option with theme deferred', () => {
  assert.equal(MOSHI_HIDDEN_CAPABILITIES.hidden, true);
  assert.equal(MOSHI_HIDDEN_CAPABILITIES.readonly, true);
  assert.equal(MOSHI_HIDDEN_CAPABILITIES.sections.theme.status, 'active');
  assert.deepEqual(
    MOSHI_HIDDEN_CAPABILITIES.sections.theme.options.map((t) => t.value),
    ['sakura', 'botanical', 'diner', 'ultron']
  );

  assert.deepEqual(
    MOSHI_HIDDEN_CAPABILITIES.sections.voiceEngine.models.map((m) => m.value),
    ['native_audio', 'flash_live', 'pro_audio']
  );
  assert.equal(MOSHI_HIDDEN_CAPABILITIES.sections.voiceEngine.voices.length, 3);
  assert.deepEqual(
    MOSHI_HIDDEN_CAPABILITIES.sections.voiceEngine.voices
      .filter((v) => v.gender === 'female')
      .map((v) => v.value),
    ['Leda', 'Kore', 'Achernar']
  );
  assert.deepEqual(
    MOSHI_HIDDEN_CAPABILITIES.sections.voiceEngine.voices.filter((v) => v.gender === 'male'),
    []
  );
  assert.deepEqual(
    MOSHI_HIDDEN_CAPABILITIES.sections.voiceEngine.voiceStyles.map((s) => s.value),
    ['vtuber', 'cute_warm', 'japanese_girl', 'default']
  );
  assert.deepEqual(
    MOSHI_HIDDEN_CAPABILITIES.sections.behaviorAndLanguage.personalities.map((p) => p.value),
    ['gf', 'professional', 'assistant']
  );
  assert.deepEqual(
    MOSHI_HIDDEN_CAPABILITIES.sections.behaviorAndLanguage.preferredLanguages.map((l) => l.value),
    ['hinglish', 'en', 'hi']
  );
  assert.deepEqual(
    MOSHI_HIDDEN_CAPABILITIES.sections.behaviorAndLanguage.responseLengths.map((r) => r.value),
    ['concise', 'balanced', 'detailed']
  );
  assert.deepEqual(
    MOSHI_HIDDEN_CAPABILITIES.sections.reactorAndAudio.orbIntensities.map((o) => o.value),
    ['calm', 'balanced', 'energetic', 'overdrive']
  );
  assert.equal(MOSHI_HIDDEN_CAPABILITIES.sections.androidApkIntegration.packageId, 'com.moshi.app');
});

test('hidden system memory entries stay marked hidden and separate from user memoryStore', () => {
  const store = createMemoryStore(createMockStorage());
  assert.equal(store.getAll().length, 0);

  const entries = getHiddenSystemMemoryEntries({
    modelOption: 'pro_audio',
    voice: 'Kore',
    personality: 'gf',
    preferredLanguage: 'hinglish',
    responseLength: 'detailed',
    orbIntensity: 'overdrive',
    zenMode: false,
    soundEffects: true,
    reducedMotion: false,
  });

  assert.ok(entries.length >= 9);
  for (const entry of entries) {
    assert.equal(entry.hidden, true);
    assert.equal(entry.readonly, true);
  }

  const themeEntry = entries.find((e) => e.category === 'theme');
  assert.ok(themeEntry);
  assert.match(themeEntry.value, /Sakura Petals/);
  assert.match(themeEntry.value, /Ultron Prime/);

  const activeEntry = entries.find((e) => e.key === 'active_option_snapshot');
  assert.ok(activeEntry);
  assert.match(activeEntry.value, /model=pro_audio/);
  assert.match(activeEntry.value, /voice=Kore/);
  assert.match(activeEntry.value, /reactor=overdrive/);

  // Calling formatHiddenSystemMemoryForPrompt must never pollute user memoryStore
  const formatted = formatHiddenSystemMemoryForPrompt({ voice: 'Kore' });
  assert.match(formatted, /HIDDEN SYSTEM CAPABILITIES MEMORY/);
  assert.equal(store.getAll().length, 0);
});

test('buildMoshiSystemPrompt embeds hidden capabilities memory and active snapshot', () => {
  const prompt = buildMoshiSystemPrompt({
    userName: 'Alex',
    modelOption: 'flash_live',
    voice: 'Leda',
    voiceStyle: 'japanese_girl',
    personality: 'assistant',
    preferredLanguage: 'en',
    responseLength: 'balanced',
    speechRate: 1.1,
    orbIntensity: 'energetic',
    zenMode: true,
    soundEffects: false,
    reducedMotion: false,
    overlayEnabled: true,
    wakeWordEnabled: true,
    mode: 'live_voice',
  });

  assert.match(prompt, /HIDDEN SYSTEM CAPABILITIES MEMORY/);
  assert.match(prompt, /option_voice_models:.*pro_audio/);
  assert.match(prompt, /option_themes:.*sakura.*botanical.*diner.*ultron/);
  assert.match(prompt, /SPEAKING STYLE \(JAPANESE GIRL — WARM & CUTE ENGLISH\)/);
  assert.match(prompt, /voiceStyle=japanese_girl/);
  assert.match(prompt, /model=flash_live/);
  assert.match(prompt, /reactor=energetic/);
  assert.match(prompt, /zenMode=ON/);
  assert.match(prompt, /overlay=ON/);
  assert.match(prompt, /wakeWord=ON/);
});
