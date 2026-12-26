import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_BRAIN_MODEL,
  DEFAULT_LIVE_MODEL,
  categorizeGeminiModels,
  isValidBrainModelId,
  isValidLiveModelId,
  maskApiKeyPreview,
  redactSecrets,
} from '../src/config/geminiConfig';

test('geminiConfig validates Brain vs Live models strictly', () => {
  assert.equal(isValidBrainModelId(DEFAULT_BRAIN_MODEL), true);
  assert.equal(isValidBrainModelId('gemini-2.5-flash'), true);
  assert.equal(isValidBrainModelId('gemini-4-hydrogen'), false);
  assert.equal(isValidBrainModelId('gemini-helium'), false);

  assert.equal(isValidLiveModelId(DEFAULT_LIVE_MODEL), true);
  assert.equal(isValidLiveModelId('models/gemini-2.5-flash-native-audio-preview-12-2025'), true);
  // Text-only models must never pass Live Voice validation
  assert.equal(isValidLiveModelId('gemini-2.5-flash'), false);
  assert.equal(isValidLiveModelId('gemini-4-live'), false);
});

test('categorizeGeminiModels separates text/reasoning models from native-audio Live models', () => {
  const result = categorizeGeminiModels([
    {
      name: 'models/gemini-2.5-flash',
      displayName: 'Gemini 2.5 Flash',
      description: 'Fast multimodal reasoning',
      supportedGenerationMethods: ['generateContent'],
    },
    {
      name: 'models/gemini-2.5-flash-native-audio-preview-12-2025',
      displayName: 'Gemini 2.5 Flash Native Audio',
      description: 'Realtime native audio Live',
      supportedGenerationMethods: ['bidiGenerateContent'],
    },
    {
      name: 'models/text-embedding-004',
      displayName: 'Embedding',
      supportedGenerationMethods: ['embedContent'],
    },
  ]);

  assert.ok(result.brainModels.some((m) => m.id === 'gemini-2.5-flash'));
  assert.ok(!result.brainModels.some((m) => m.id.includes('embedding')));
  assert.ok(result.liveModels.some((m) => m.id.includes('native-audio')));
  assert.ok(!result.liveModels.some((m) => m.id === 'gemini-2.5-flash'));
});

test('maskApiKeyPreview and redactSecrets protect Google Gemini keys', () => {
  const fakeKey = 'AIzaSyTestFakeKeyValueForUnitTest9876';
  const masked = maskApiKeyPreview(fakeKey);
  assert.ok(masked.includes('9876'));
  assert.ok(!masked.includes('TestFakeKeyValue'));

  const cleaned = redactSecrets(`Error calling ?key=${fakeKey} with x-goog-api-key: ${fakeKey}`);
  assert.ok(!cleaned.includes(fakeKey));
  assert.ok(!cleaned.includes('TestFakeKeyValue'));
});
