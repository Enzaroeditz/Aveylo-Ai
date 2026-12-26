import test from 'node:test';
import assert from 'node:assert/strict';
import { validateCustomBaseUrlSyntax, isBlockedIpAddress } from '../server/providers/urlSecurity';
import { maskApiKey, redactSecrets } from '../server/providers/credentialVault';
import { ProviderFailoverRouter } from '../server/providers/failoverRouter';
import type { BrainResponse } from '../server/providers/types';

test('URL validator allows public HTTPS and blocks private/loopback/HTTP endpoints', () => {
  assert.equal(validateCustomBaseUrlSyntax('https://api.example.com/v1/').valid, true);
  assert.equal(validateCustomBaseUrlSyntax('https://api.example.com/v1/').normalizedUrl, 'https://api.example.com/v1');

  assert.equal(validateCustomBaseUrlSyntax('http://api.example.com/v1').valid, false);
  assert.equal(validateCustomBaseUrlSyntax('https://localhost:8080/v1').valid, false);
  assert.equal(validateCustomBaseUrlSyntax('https://127.0.0.1/v1').valid, false);
  assert.equal(validateCustomBaseUrlSyntax('https://10.0.0.5/v1').valid, false);
  assert.equal(validateCustomBaseUrlSyntax('https://172.16.0.1/v1').valid, false);
  assert.equal(validateCustomBaseUrlSyntax('https://192.168.1.10/v1').valid, false);
  assert.equal(validateCustomBaseUrlSyntax('https://169.254.169.254/latest/meta-data').valid, false);
  assert.equal(validateCustomBaseUrlSyntax('https://user:pass@api.example.com/v1').valid, false);
  assert.equal(validateCustomBaseUrlSyntax('https://metadata.google.internal/v1').valid, false);
  assert.equal(isBlockedIpAddress('::1'), true);
  assert.equal(isBlockedIpAddress('8.8.8.8'), false);
});

test('maskApiKey and redactSecrets never leak raw credentials', () => {
  const masked = maskApiKey('sk-proj-1234567890abcdef');
  assert.ok(masked && masked.includes('••••') && masked.endsWith('cdef'));
  assert.ok(!masked!.includes('1234567890'));

  const redacted = redactSecrets('Failed with Authorization: Bearer xai-supersecretvalue9999 and api_key=AIzaSySecretKey12345678901234');
  assert.ok(!redacted.includes('xai-supersecretvalue9999'));
  assert.ok(!redacted.includes('AIzaSySecretKey12345678901234'));
});

test('failover router switches to secondary on 503 while preserving conversation history', async () => {
  const capturedHistories: Array<Array<{ role: string; text: string }>> = [];
  let primaryCalls = 0;
  let secondaryCalls = 0;

  const router = new ProviderFailoverRouter({
    resolveKey: () => ({ key: 'test-key-123456', source: 'vault' }),
    sleep: async () => {},
    invoke: async (req, ctx): Promise<BrainResponse> => {
      capturedHistories.push(req.messages.map((m) => ({ role: m.role, text: m.text })));
      if (ctx.model === 'gemini-2.5-flash') {
        primaryCalls += 1;
        throw Object.assign(new Error('Service Unavailable'), {
          classified: {
            category: 'server_error',
            status: 503,
            code: 'PROVIDER_TEMPORARY_ERROR',
            message: 'Gemini temporarily unavailable (HTTP 503).',
            retryable: true,
            failoverEligible: true,
            healthState: 'UNAVAILABLE',
          },
        });
      }
      secondaryCalls += 1;
      return {
        text: 'Backup response from Gemini Lite.',
        providerId: 'gemini',
        model: 'gemini-2.5-flash-lite',
        latencyMs: 120,
      };
    },
  });
  router.updateSlotConfig('secondary_brain', {
    enabled: true,
    providerId: 'gemini',
    model: 'gemini-2.5-flash-lite',
  });

  const result = await router.execute({
    requestId: 'req-failover-1',
    systemPrompt: 'You are Aveylo.',
    messages: [
      { role: 'user', text: 'Mera naam Surya hai' },
      { role: 'assistant', text: 'Haan Surya, bolo na.' },
      { role: 'user', text: 'What is my name?' },
    ],
  });

  assert.equal(result.usedSlot, 'secondary_brain');
  assert.equal(result.failoverOccurred, true);
  assert.equal(result.response.text, 'Backup response from Gemini Lite.');
  assert.equal(primaryCalls, 2); // 1 initial + 1 bounded retry
  assert.equal(secondaryCalls, 1);
  // Conversation history preserved verbatim for backup slot
  assert.equal(capturedHistories[capturedHistories.length - 1].length, 3);
  assert.equal(capturedHistories[capturedHistories.length - 1][0].text, 'Mera naam Surya hai');

  // Idempotency: re-running same requestId does not invoke providers twice
  const cached = await router.execute({
    requestId: 'req-failover-1',
    systemPrompt: 'You are Aveylo.',
    messages: [{ role: 'user', text: 'What is my name?' }],
  });
  assert.equal(cached.response.text, 'Backup response from Gemini Lite.');
  assert.equal(secondaryCalls, 1);
});

test('failover router does NOT retry or failover on 401 auth errors or content refusals', async () => {
  let calls401 = 0;
  const authRouter = new ProviderFailoverRouter({
    resolveKey: () => ({ key: 'bad-key', source: 'vault' }),
    sleep: async () => {},
    invoke: async () => {
      calls401 += 1;
      throw Object.assign(new Error('Unauthorized'), {
        classified: {
          category: 'auth_error',
          status: 401,
          code: 'AUTH_ERROR',
          message: 'Invalid key.',
          retryable: false,
          failoverEligible: false,
          healthState: 'AUTH_ERROR',
        },
      });
    },
  });

  await assert.rejects(() =>
    authRouter.execute({
      requestId: 'req-401',
      systemPrompt: 'Aveylo',
      messages: [{ role: 'user', text: 'Hi' }],
    })
  );
  assert.equal(calls401, 1);
  assert.equal(authRouter.getStatusSnapshot().health.primary_brain.healthState, 'AUTH_ERROR');

  let callsRefusal = 0;
  const refusalRouter = new ProviderFailoverRouter({
    resolveKey: () => ({ key: 'valid-key', source: 'vault' }),
    sleep: async () => {},
    invoke: async () => {
      callsRefusal += 1;
      throw Object.assign(new Error('Refused'), {
        classified: {
          category: 'content_refusal',
          status: 400,
          code: 'CONTENT_REFUSAL',
          message: 'Safety refusal.',
          retryable: false,
          failoverEligible: false,
          healthState: 'READY',
        },
      });
    },
  });

  await assert.rejects(() =>
    refusalRouter.execute({
      requestId: 'req-refusal',
      systemPrompt: 'Aveylo',
      messages: [{ role: 'user', text: 'unsafe' }],
    })
  );
  assert.equal(callsRefusal, 1);
});

test('primary brain auto-recovers after cooldown elapses', async () => {
  let clock = 1000;
  let primaryHealthy = false;
  const router = new ProviderFailoverRouter({
    now: () => clock,
    sleep: async () => {},
    resolveKey: () => ({ key: 'valid-key', source: 'vault' }),
    invoke: async (_req, ctx): Promise<BrainResponse> => {
      if (ctx.model === 'gemini-2.5-flash' && !primaryHealthy) {
        throw Object.assign(new Error('Down'), {
          classified: {
            category: 'server_error',
            status: 503,
            code: 'PROVIDER_TEMPORARY_ERROR',
            message: 'Down',
            retryable: false,
            failoverEligible: true,
            healthState: 'UNAVAILABLE',
          },
        });
      }
      return {
        text: `Reply from ${ctx.providerId}`,
        providerId: ctx.providerId,
        model: ctx.model,
        latencyMs: 80,
      };
    },
  });
  router.updateSlotConfig('secondary_brain', {
    enabled: true,
    providerId: 'gemini',
    model: 'gemini-2.5-flash-lite',
  });

  // Trigger 2 failures to open circuit (default failureThreshold = 2)
  await router.execute({ requestId: 'r1', systemPrompt: '', messages: [{ role: 'user', text: '1' }] });
  clock += 1000;
  await router.execute({ requestId: 'r2', systemPrompt: '', messages: [{ role: 'user', text: '2' }] });
  assert.equal(router.getStatusSnapshot().health.primary_brain.healthState, 'UNAVAILABLE');

  // Primary recovers after cooldown
  primaryHealthy = true;
  clock += 60_000;
  const recovered = await router.execute({ requestId: 'r3', systemPrompt: '', messages: [{ role: 'user', text: '3' }] });
  assert.equal(recovered.usedSlot, 'primary_brain');
  assert.ok(recovered.recoveryNotice?.includes('recovered'));
});

test('failover router defaults to single Google Gemini provider with secondary disabled', () => {
  const router = new ProviderFailoverRouter();
  const cfg = router.getConfig();
  assert.equal(cfg.slots.primary_brain.providerId, 'gemini');
  assert.equal(cfg.slots.secondary_brain.providerId, 'gemini');
  assert.equal(cfg.slots.secondary_brain.enabled, false);
  assert.equal(cfg.slots.gemini_voice.providerId, 'gemini');
});
