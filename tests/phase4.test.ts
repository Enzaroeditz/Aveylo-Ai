import assert from 'node:assert/strict';
import test from 'node:test';
import { WebSocket } from 'ws';
import { buildManagedConversationContext, appendToolExecutionRound } from '../server/contextManager';
import { createRateLimiter } from '../server/rateLimiter';
import { createDefaultToolRegistry, type ToolExecutionContext } from '../server/toolRegistry';
import {
  resolveCharacterState,
  resolvePostOperationActivity,
} from '../src/utils/characterState';
import { createMemoryStore, type StorageLike } from '../src/utils/memoryStore';
import { loadSettingsWithMeta, saveSettings } from '../src/utils/storage';

function createMockStorage(initial: Record<string, string> = {}): StorageLike {
  const map = new Map<string, string>(Object.entries(initial));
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

const BASE_CONTEXT: ToolExecutionContext = {
  primeContacts: [
    { id: 'c1', name: 'Mom', number: '+919876543210' },
    { id: 'c2', name: 'Alex', number: '+15551234567' },
  ],
  deviceState: {
    volume: 70,
    flashlightOn: false,
    wifiOn: true,
    bluetoothOn: false,
    activeApp: 'YouTube',
  },
  memories: [
    {
      id: 'm1',
      key: 'favorite_drink',
      value: 'Masala chai',
      category: 'preference',
      source: 'user',
      createdAt: 1000,
      updatedAt: 1000,
    },
  ],
};

test('ToolRegistry validates inputs, rejects unknown tools, and masks contact numbers', async () => {
  const registry = createDefaultToolRegistry();
  assert.equal(registry.getDeclarations().length, 13);

  const unknown = await registry.invoke('eval_js', { code: 'process.exit()' }, BASE_CONTEXT);
  assert.equal(unknown.status, 'failed');
  assert.equal(unknown.executionMode, 'unavailable');

  const badVol = await registry.invoke('adjust_volume', { level: 150 }, BASE_CONTEXT);
  assert.equal(badVol.status, 'failed');

  const badToggle = await registry.invoke(
    'set_device_toggle',
    { setting: 'camera', enabled: true },
    BASE_CONTEXT
  );
  assert.equal(badToggle.status, 'failed');

  const badPhone = await registry.invoke(
    'initiate_phone_call',
    { phone_number: 'javascript:alert(1)' },
    BASE_CONTEXT
  );
  assert.equal(badPhone.status, 'failed');

  const badApp = await registry.invoke('open_web_app', { app_name: 'malicious_app' }, BASE_CONTEXT);
  assert.equal(badApp.status, 'failed');

  const goodVol = await registry.invoke('adjust_volume', { direction: 'up' }, BASE_CONTEXT);
  assert.equal(goodVol.status, 'executed');
  assert.equal(goodVol.executionMode, 'simulated');
  assert.deepEqual(goodVol.deviceStatePatch, { volume: 85 });

  const contacts = await registry.invoke('list_prime_contacts', {}, BASE_CONTEXT);
  assert.equal(contacts.status, 'executed');
  const serialized = JSON.stringify(contacts.data);
  assert.ok(!serialized.includes('9876543210'), 'Raw phone number must be masked');
  assert.ok(serialized.includes('3210'), 'Masked suffix should remain visible');
});

test('ToolRegistry enforces explicit single-use confirmation on sensitive tools', async () => {
  const registry = createDefaultToolRegistry();

  // 1. Sensitive phone call requires confirmation
  const callReq = await registry.invoke(
    'initiate_phone_call',
    { contact_name: 'Mom' },
    BASE_CONTEXT
  );
  assert.equal(callReq.status, 'requires_confirmation');
  assert.ok(callReq.pendingConfirmation?.confirmationId);
  assert.equal(callReq.actionUrl, undefined, 'Action URL must not exist before approval');

  // Cancelling denies action and consumes token
  const callDeny = await registry.resolveConfirmation(
    callReq.pendingConfirmation!.confirmationId,
    false,
    BASE_CONTEXT
  );
  assert.equal(callDeny.status, 'denied');

  // Replaying same token must fail
  const replay = await registry.resolveConfirmation(
    callReq.pendingConfirmation!.confirmationId,
    true,
    BASE_CONTEXT
  );
  assert.equal(replay.status, 'failed');

  // 2. Approving a fresh confirmation returns safe tel: link and consumes token
  const smsReq = await registry.invoke(
    'compose_sms_message',
    { contact_name: 'Alex', message: 'Running 5 mins late' },
    BASE_CONTEXT
  );
  assert.equal(smsReq.status, 'requires_confirmation');
  const smsApprove = await registry.resolveConfirmation(
    smsReq.pendingConfirmation!.confirmationId,
    true,
    BASE_CONTEXT
  );
  assert.equal(smsApprove.status, 'executed');
  assert.ok(smsApprove.actionUrl?.startsWith('sms:+15551234567'));

  // 3. Destructive memory wipe requires confirmation
  const wipeReq = await registry.invoke('clear_user_memories', {}, BASE_CONTEXT);
  assert.equal(wipeReq.status, 'requires_confirmation');
  const wipeApprove = await registry.resolveConfirmation(
    wipeReq.pendingConfirmation!.confirmationId,
    true,
    BASE_CONTEXT
  );
  assert.equal(wipeApprove.status, 'executed');
  assert.deepEqual(wipeApprove.memoryPatches, [{ action: 'clear' }]);
});

test('ContextManager bounds conversation growth and isolates tool rounds', () => {
  const longHistory = Array.from({ length: 30 }, (_, i) => ({
    isUser: i % 2 === 0,
    text: `Turn ${i}: ${'x'.repeat(300)}`,
  }));

  const managed = buildManagedConversationContext(longHistory, 'Latest question', {
    maxTurns: 10,
    maxTotalChars: 2000,
  });

  assert.ok(managed.historyContents.length <= 10);
  assert.ok(managed.truncatedTurns >= 20);
  assert.ok(managed.totalChars <= 2000);
  assert.equal(managed.currentUserTurn.role, 'user');

  const withTools = appendToolExecutionRound(
    managed.allContents,
    { role: 'model', parts: [{ functionCall: { name: 'get_current_time', args: {} } }] },
    [{ functionResponse: { name: 'get_current_time', response: { ok: true } } }]
  );
  assert.equal(withTools.length, managed.allContents.length + 2);
  assert.equal(withTools[withTools.length - 2].role, 'model');
  assert.equal(withTools[withTools.length - 1].role, 'user');
});

test('MemoryStore supports CRUD, search, deduplication, and corruption fallback', () => {
  const storage = createMockStorage();
  const store = createMemoryStore(storage);

  const created = store.upsert({
    key: 'favorite_drink',
    value: 'Cold brew',
    category: 'preference',
    source: 'user',
  });
  assert.equal(created.key, 'favorite_drink');

  // Case-insensitive deduplication updates existing record
  store.upsert({
    key: 'Favorite_Drink',
    value: 'Masala chai',
    category: 'preference',
    source: 'assistant',
  });
  assert.equal(store.getAll().length, 1);
  assert.equal(store.getAll()[0].value, 'Masala chai');

  store.upsert({
    key: 'morning_alarm',
    value: '07:00 AM',
    category: 'routine',
    source: 'user',
  });
  assert.equal(store.search('chai').length, 1);
  assert.equal(store.search('routine').length, 1);

  const updated = store.update(created.id, { value: 'Ginger chai' });
  assert.equal(updated?.value, 'Ginger chai');

  assert.equal(store.remove(created.id), true);
  assert.equal(store.getAll().length, 1);

  store.clearAll();
  assert.equal(store.getAll().length, 0);

  // Corrupted JSON resilience
  const corruptStorage = createMockStorage({ moshi_memories_v1: '{broken-json' });
  const corruptStore = createMemoryStore(corruptStorage);
  assert.deepEqual(corruptStore.getAll(), []);
});

test('Settings storage preserves moshi_prefs and safely migrates myra_prefs', () => {
  const prevWindow = (globalThis as { window?: unknown }).window;
  const mockLocal = createMockStorage({
    myra_prefs: JSON.stringify({
      userName: 'Aarav',
      voice: 'Kore',
      personality: 'assistant',
      primeContacts: [{ id: '1', name: 'Mom', number: '+919999999999' }],
    }),
  });
  (globalThis as { window: { localStorage: StorageLike } }).window = {
    localStorage: mockLocal,
  };

  try {
    const firstLoad = loadSettingsWithMeta();
    assert.equal(firstLoad.migratedFromLegacy, true);
    assert.equal(firstLoad.settings.userName, 'Aarav');
    assert.equal(firstLoad.settings.voice, 'Kore');
    assert.equal(firstLoad.settings.primeContacts.length, 1);
    assert.equal(firstLoad.settings.outfit, 'casual');

    saveSettings({ ...firstLoad.settings, outfit: 'cyber', characterView: 'portrait' });
    const secondLoad = loadSettingsWithMeta();
    assert.equal(secondLoad.migratedFromLegacy, false);
    assert.equal(secondLoad.settings.outfit, 'cyber');
    assert.equal(secondLoad.settings.characterView, 'portrait');
    assert.equal(secondLoad.settings.primeContacts.length, 1);
  } finally {
    if (prevWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = prevWindow;
    }
  }
});

test('Character state resolver enforces all 6 states without flicker', () => {
  assert.equal(
    resolveCharacterState({
      isOnline: false,
      activityState: 'SPEAKING',
      isActive: true,
      isMuted: false,
      isSleeping: true,
    }),
    'OFFLINE'
  );
  assert.equal(
    resolveCharacterState({
      isOnline: true,
      activityState: 'SPEAKING',
      isActive: true,
      isMuted: false,
      isSleeping: false,
    }),
    'SPEAKING'
  );
  assert.equal(
    resolveCharacterState({
      isOnline: true,
      activityState: 'THINKING',
      isActive: true,
      isMuted: false,
      isSleeping: false,
    }),
    'THINKING'
  );
  assert.equal(
    resolveCharacterState({
      isOnline: true,
      activityState: 'IDLE',
      isActive: true,
      isMuted: false,
      isSleeping: false,
    }),
    'LISTENING'
  );
  assert.equal(
    resolveCharacterState({
      isOnline: true,
      activityState: 'IDLE',
      isActive: false,
      isMuted: false,
      isSleeping: true,
    }),
    'SLEEPING'
  );
  assert.equal(
    resolveCharacterState({
      isOnline: true,
      activityState: 'IDLE',
      isActive: true,
      isMuted: true,
      isSleeping: false,
    }),
    'IDLE'
  );
  assert.equal(resolvePostOperationActivity(true), 'LISTENING');
  assert.equal(resolvePostOperationActivity(false), 'IDLE');
});

test('RateLimiter allows within quota and throttles excess requests', () => {
  const limiter = createRateLimiter({ windowMs: 10_000, maxRequests: 2 });
  assert.equal(limiter.check('127.0.0.1', 1000).allowed, true);
  assert.equal(limiter.check('127.0.0.1', 1001).allowed, true);
  const blocked = limiter.check('127.0.0.1', 1002);
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterSec >= 1);
  // Resets after window expires
  assert.equal(limiter.check('127.0.0.1', 12_000).allowed, true);
});

test('Live HTTP endpoints & /ws/live regression pass on port 3000', async () => {
  const baseUrl = 'http://localhost:3000';

  // 1. Health check
  const healthRes = await fetch(`${baseUrl}/api/health`);
  assert.equal(healthRes.status, 200);
  const health = (await healthRes.json()) as {
    ok: boolean;
    hasApiKey: boolean;
    model: string;
    liveModel: string;
    toolsCount: number;
  };
  assert.equal(health.ok, true);
  assert.equal(health.toolsCount, 13);

  // 2. Tools list endpoint
  const toolsRes = await fetch(`${baseUrl}/api/tools`);
  assert.equal(toolsRes.status, 200);
  const toolsJson = (await toolsRes.json()) as { tools: { name: string }[] };
  assert.equal(toolsJson.tools.length, 13);

  // 3. Invalid JSON & validation errors on /api/chat
  const badJsonRes = await fetch(`${baseUrl}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{"message": ',
  });
  assert.equal(badJsonRes.status, 400);

  const emptyMsgRes = await fetch(`${baseUrl}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ message: '   ' }),
  });
  assert.equal(emptyMsgRes.status, 400);

  const missingConfirmRes = await fetch(`${baseUrl}/api/tools/confirm`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ confirmationId: 'non-existent-id', approved: true }),
  });
  assert.equal(missingConfirmRes.status, 404);

  // 4. Real Gemini /api/chat request when API key is configured
  if (health.hasApiKey) {
    const chatRes = await fetch(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: 'Say hello in 5 words.',
        userName: 'TestUser',
        personality: 'professional',
        history: [{ isUser: true, text: 'Hi MOSHI' }],
        primeContacts: BASE_CONTEXT.primeContacts,
        deviceState: BASE_CONTEXT.deviceState,
        memories: BASE_CONTEXT.memories,
      }),
    });
    assert.ok(
      chatRes.status === 200 || chatRes.status === 429 || chatRes.status === 504,
      `Expected 200, 429, or 504 from /api/chat, got ${chatRes.status}`
    );
    if (chatRes.status === 200) {
      const chatData = (await chatRes.json()) as {
        text: string;
        toolResults: { toolName: string; status: string }[];
        contextMeta: { usedTurns: number };
      };
      assert.ok(chatData.text.length > 0);
      assert.equal(chatData.contextMeta.usedTurns, 1);
    } else {
      const errData = (await chatRes.json()) as { error: string; code: string };
      assert.ok(errData.error.length > 0);
      assert.ok(
        errData.code === 'UPSTREAM_RATE_LIMIT' || errData.code === 'TIMEOUT'
      );
    }
  }

  // 5. WebSocket /ws/live regression test
  await new Promise<void>((resolve, reject) => {
    const ws = new WebSocket('ws://localhost:3000/ws/live');
    const seenTypes: string[] = [];
    const timer = setTimeout(() => {
      ws.close();
      reject(new Error(`WS test timed out. Seen events: ${seenTypes.join(', ')}`));
    }, 15_000);

    ws.on('open', () => {
      // Send malformed JSON first to confirm resilient handling
      ws.send('not-valid-json');
      ws.send(
        JSON.stringify({
          type: 'connect',
          config: {
            modelOption: 'native_audio',
            voice: 'Aoede',
            userName: 'Tester',
            personality: 'professional',
          },
        })
      );
    });

    ws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString()) as { type: string; message?: string };
      seenTypes.push(msg.type);

      if (msg.type === 'setupComplete') {
        ws.send(JSON.stringify({ type: 'interrupt' }));
      } else if (msg.type === 'interrupted') {
        ws.send(JSON.stringify({ type: 'disconnect' }));
      } else if (msg.type === 'closed') {
        clearTimeout(timer);
        ws.close();
        assert.ok(seenTypes.includes('error'), 'Malformed WS message should produce error event');
        assert.ok(seenTypes.includes('setupComplete'));
        assert.ok(seenTypes.includes('interrupted'));
        assert.ok(seenTypes.includes('closed'));
        resolve();
      } else if (msg.type === 'error' && !health.hasApiKey && seenTypes.length >= 2) {
        clearTimeout(timer);
        ws.close();
        resolve();
      }
    });

    ws.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
});
