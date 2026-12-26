import test from 'node:test';
import assert from 'node:assert/strict';
import {
  detectRuntimeMode,
  mapProviderErrorCodeToStatus,
  normalizeRemoteBackendUrl,
  resolveApiUrl,
  resolveWebSocketUrl,
} from '../src/services/connectionManager';
import {
  classifyVoiceError,
  computeBackoffWithJitterMs,
  VoiceStateMachine,
} from '../src/ai/voiceStateMachine';
import { classifyGoalDomain, parseProductivityGoal } from '../src/agent/agentHub';
import { ProviderFailoverRouter } from '../server/providers/failoverRouter';

test('connectionManager distinguishes Android standalone, remote backend, and Web Express cleanly', () => {
  assert.equal(
    detectRuntimeMode({ isAndroidHost: true, origin: 'https://appassets.androidplatform.net' }),
    'android_standalone'
  );
  assert.equal(
    detectRuntimeMode({
      isAndroidHost: true,
      origin: 'https://appassets.androidplatform.net',
      remoteBackendUrl: 'https://aveylo.example.com/',
    }),
    'android_remote_backend'
  );
  assert.equal(
    detectRuntimeMode({ isAndroidHost: false, origin: 'https://ais-dev.run.app' }),
    'web_express'
  );

  // Standalone Android must never try to resolve relative /api or wss://appassets URLs
  assert.equal(resolveApiUrl('/api/health', 'android_standalone', null), null);
  assert.equal(resolveWebSocketUrl('/ws/live', 'android_standalone', null), null);

  // Remote backend mode resolves HTTPS and WSS cleanly
  assert.equal(
    resolveApiUrl('/api/health', 'android_remote_backend', 'https://aveylo.example.com/'),
    'https://aveylo.example.com/api/health'
  );
  assert.equal(
    resolveWebSocketUrl('/ws/live', 'android_remote_backend', 'https://aveylo.example.com/'),
    'wss://aveylo.example.com/ws/live'
  );

  // Reject unsafe non-HTTPS non-local remote backend URLs
  assert.equal(normalizeRemoteBackendUrl('http://evil.example.com'), null);
  assert.equal(normalizeRemoteBackendUrl('javascript:alert(1)'), null);
  assert.equal(normalizeRemoteBackendUrl('https://aveylo.example.com/'), 'https://aveylo.example.com');
});

test('error code mapping never reports server failure as NOT CONFIGURED', () => {
  assert.equal(mapProviderErrorCodeToStatus('SERVER_ERROR', 503), 'SERVER UNAVAILABLE');
  assert.equal(mapProviderErrorCodeToStatus('AUTH_ERROR', 401), 'AUTHENTICATION FAILED');
  assert.equal(mapProviderErrorCodeToStatus('INVALID_API_KEY'), 'INVALID KEY');
  assert.equal(mapProviderErrorCodeToStatus('QUOTA_EXCEEDED'), 'QUOTA EXCEEDED');
  assert.equal(mapProviderErrorCodeToStatus('RATE_LIMITED', 429), 'RATE LIMITED');
  assert.equal(mapProviderErrorCodeToStatus('MODEL_NOT_FOUND'), 'UNSUPPORTED');
  assert.equal(mapProviderErrorCodeToStatus('MISSING_API_KEY'), 'NOT CONFIGURED');
});

test('voice error classifier halts infinite retries on permanent failures and offers Backup Voice', () => {
  for (const code of ['MISSING_API_KEY', 'INVALID_API_KEY', 'QUOTA_EXCEEDED', 'MODEL_NOT_FOUND', 'STANDALONE_NO_BACKEND']) {
    const c = classifyVoiceError(code);
    assert.equal(c.permanent, true, `Expected ${code} to be permanent`);
    assert.ok(c.actions.includes('USE_BACKUP_VOICE'), `Expected Backup Voice action for ${code}`);
  }

  const transient = classifyVoiceError('RATE_LIMITED', '429 rate limit');
  assert.equal(transient.permanent, false);

  const backoff1 = computeBackoffWithJitterMs(1, { baseMs: 600, maxMs: 8000, random: () => 0.5 });
  const backoff4 = computeBackoffWithJitterMs(4, { baseMs: 600, maxMs: 8000, random: () => 0.5 });
  assert.equal(backoff1, 600);
  assert.equal(backoff4, 4800);
  assert.ok(computeBackoffWithJitterMs(20, { baseMs: 600, maxMs: 8000, random: () => 1 }) <= 8000);

  const sm = new VoiceStateMachine();
  assert.equal(sm.getState(), 'IDLE');
  sm.transition('VALIDATING');
  sm.transition('CONNECTING');
  sm.transition('LISTENING');
  assert.equal(sm.getState(), 'LISTENING');
});

test('failoverRouter defaults to Gemini primary and disabled Gemini backup slot', () => {
  const router = new ProviderFailoverRouter();
  const cfg = router.getConfig();
  assert.equal(cfg.slots.primary_brain.providerId, 'gemini');
  assert.equal(cfg.slots.secondary_brain.providerId, 'gemini');
  assert.equal(cfg.slots.secondary_brain.enabled, false);
  assert.equal(cfg.slots.gemini_voice.providerId, 'gemini');
});

test('agentHub classifies goals across all 6 domains cleanly', () => {
  assert.equal(classifyGoalDomain('Switch theme to Titanium Mono'), 'customization');
  assert.equal(classifyGoalDomain('Remember that my favorite color is crimson'), 'memory');
  assert.equal(classifyGoalDomain('Remind me to call Surya at 6pm'), 'productivity');
  assert.equal(classifyGoalDomain('Send WhatsApp message to Rohan'), 'communication');
  assert.equal(classifyGoalDomain('Research latest React performance tips'), 'research');
  assert.equal(classifyGoalDomain('Open YouTube and scroll down'), 'device_control');

  assert.equal(parseProductivityGoal('Set alarm for 7am').kind, 'alarm');
  assert.equal(parseProductivityGoal('Remind me to drink water').kind, 'reminder');
  assert.equal(parseProductivityGoal('Take a note: buy milk').kind, 'note');
});
