import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import {
  executeParsedNativeCommand,
  getNativeBridgeState,
  listNativeMemories,
  parseOfflineNativeCommand,
  saveMoshiPrefsToNative,
  sendNativeVoiceText,
  startNativeVoicePipeline,
  stopNativeVoicePipeline,
  subscribeNativeEvent,
  syncMemoriesToNative,
} from '../src/bridge/moshiNativeBridge';
import { createThreeRuntimeRendererRegistry } from '../src/character/rendererRegistry';

const ROOT = process.cwd();

test('Phase D native bridge wrappers degrade safely on web and dispatch validated Android calls', () => {
  const prevWindow = (globalThis as { window?: unknown }).window;

  try {
    // 1. Plain web browser mode
    delete (globalThis as { window?: unknown }).window;
    const webVoice = startNativeVoicePipeline({ voiceName: 'Aoede' });
    assert.equal(webVoice.ok, false);
    assert.equal(webVoice.code, 'WEB_HOST');

    const webCmd = executeParsedNativeCommand('cmd-1', 'youtube kholo');
    assert.equal(webCmd.ok, false);
    assert.equal(webCmd.code, 'WEB_HOST');

    const webMem = listNativeMemories();
    assert.equal(webMem.ok, false);
    assert.equal(webMem.code, 'WEB_HOST');

    // 2. Simulated Android Phase D WebView host
    const calls: string[] = [];
    const mockHost: {
      MoshiNative: Record<string, (...args: unknown[]) => string>;
      MoshiEvents: Record<string, (p: unknown) => void>;
    } = {
      MoshiNative: {
        getState: () =>
          JSON.stringify({
            platform: 'android',
            phase: 'D',
            origin: 'https://appassets.androidplatform.net',
            characterState: 'LISTENING',
            liveServiceRunning: true,
            nativeVoiceActive: true,
            overlayVisible: false,
            credential: {
              isConfigured: true,
              isVerified: true,
              verifiedModel: 'gemini-2.5-flash',
              providerErrorCode: '',
            },
            permissions: {
              recordAudio: true,
              readContacts: true,
              postNotifications: true,
              overlay: false,
            },
            importedCharacterCount: 0,
            legacySlots: {
              audioEngine: 'active_native_pcm',
              commandParser: 'active_hinglish',
              liveTransport: 'active_bidi_ws',
              memoryStore: 'sqlite_synced',
              accessibility: 'opt_in_disabled',
              callMonitor: 'opt_in_disabled',
            },
          }),
        startNativeVoicePipeline: (cfg) => {
          calls.push(`start:${String(cfg)}`);
          return JSON.stringify({ ok: true, requested: true });
        },
        stopNativeVoicePipeline: () => {
          calls.push('stop');
          return JSON.stringify({ ok: true });
        },
        sendNativeVoiceText: (txt) => {
          calls.push(`text:${String(txt)}`);
          return JSON.stringify({ ok: true });
        },
        parseOfflineCommand: (txt) =>
          JSON.stringify({
            ok: true,
            matched: true,
            type: 'CALL',
            params: { name: String(txt) },
            requiresConfirmation: true,
          }),
        executeParsedCommand: (id, txt) => {
          calls.push(`exec:${String(id)}:${String(txt)}`);
          return JSON.stringify({
            ok: true,
            result: { status: 'delegated_to_mobile_actions', requiresConfirmation: true },
          });
        },
        syncMemoriesFromWeb: (json) => {
          const parsed = JSON.parse(String(json)) as unknown[];
          calls.push(`syncMem:${parsed.length}`);
          return JSON.stringify({ ok: true, syncedCount: parsed.length });
        },
        saveMoshiPrefsNative: (json) => {
          calls.push(`prefs:${String(json).length}`);
          return JSON.stringify({ ok: true });
        },
      },
      MoshiEvents: {},
    };
    (globalThis as { window: unknown }).window = mockHost;

    const state = getNativeBridgeState();
    assert.equal(state.phase, 'D');
    assert.equal(state.legacySlots.audioEngine, 'active_native_pcm');
    assert.equal(state.legacySlots.commandParser, 'active_hinglish');
    assert.equal(state.legacySlots.accessibility, 'opt_in_disabled');

    assert.equal(startNativeVoicePipeline({ userName: 'Aarav', personality: 'gf' }).ok, true);
    assert.equal(sendNativeVoiceText('').code, 'INVALID_TEXT');
    assert.equal(sendNativeVoiceText('Namaste MOSHI').ok, true);
    assert.equal(stopNativeVoicePipeline().ok, true);

    const parsed = parseOfflineNativeCommand('Mom ko call karo');
    assert.equal(parsed.matched, true);
    assert.equal(parsed.requiresConfirmation, true);

    assert.equal(executeParsedNativeCommand('bad id', 'youtube kholo').code, 'INVALID_ACTION_ID');
    assert.equal(executeParsedNativeCommand('cmd-42', 'Mom ko call karo').ok, true);

    const synced = syncMemoriesToNative([
      {
        id: 'm1',
        key: 'tea',
        value: 'Masala chai',
        category: 'preference',
        source: 'user',
        createdAt: 1000,
        updatedAt: 1000,
      },
    ]);
    assert.equal(synced.syncedCount, 1);
    assert.equal(saveMoshiPrefsToNative('{"userName":"Aarav"}').ok, true);

    let lastAmp = -1;
    const unsub = subscribeNativeEvent<{ amplitude: number }>('onAudioAmplitude', (p) => {
      lastAmp = p.amplitude;
    });
    mockHost.MoshiEvents.onAudioAmplitude?.({ amplitude: 0.72 });
    assert.equal(lastAmp, 0.72);
    unsub();

    assert.ok(calls.length >= 6);
  } finally {
    if (prevWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = prevWindow;
    }
  }
});

test('Phase D Android files, OkHttp dependency, tests, and opt-in guardrails exist', () => {
  const requiredFiles = [
    'moshi-android/app/src/main/kotlin/com/moshi/app/audio/NativeAudioEngine.kt',
    'moshi-android/app/src/main/kotlin/com/moshi/app/commands/HinglishCommandParser.kt',
    'moshi-android/app/src/main/kotlin/com/moshi/app/actions/DeviceControlExecutor.kt',
    'moshi-android/app/src/main/kotlin/com/moshi/app/ai/GeminiLiveTransport.kt',
    'moshi-android/app/src/main/kotlin/com/moshi/app/memory/MoshiMemoryDatabase.kt',
    'moshi-android/app/src/main/kotlin/com/moshi/app/voice/MoshiVoiceSessionOrchestrator.kt',
    'moshi-android/app/src/test/kotlin/com/moshi/app/NativeAudioEngineRmsTest.kt',
    'moshi-android/app/src/test/kotlin/com/moshi/app/HinglishCommandParserTest.kt',
    'moshi-android/app/src/test/kotlin/com/moshi/app/GeminiLiveTransportParserTest.kt',
    'moshi-android/app/src/test/kotlin/com/moshi/app/MoshiMemoryLogicTest.kt',
  ];

  for (const rel of requiredFiles) {
    assert.ok(existsSync(resolve(ROOT, rel)), `Missing Phase D file: ${rel}`);
  }

  const gradle = readFileSync(resolve(ROOT, 'moshi-android/app/build.gradle.kts'), 'utf8');
  assert.ok(gradle.includes('com.squareup.okhttp3:okhttp:4.12.0'));

  const manifest = readFileSync(
    resolve(ROOT, 'moshi-android/app/src/main/AndroidManifest.xml'),
    'utf8'
  );
  assert.ok(manifest.includes('ACCESS_NETWORK_STATE'));
  // Opt-in services remain un-registered unless explicitly enabled
  assert.ok(!manifest.includes('AccessibilityHelperService'));
  assert.ok(!manifest.includes('CallMonitorService'));
  assert.ok(!manifest.includes('BootReceiver'));
  assert.ok(!manifest.includes('CALL_PHONE'));

  const liveTransport = readFileSync(
    resolve(ROOT, 'moshi-android/app/src/main/kotlin/com/moshi/app/ai/GeminiLiveTransport.kt'),
    'utf8'
  );
  assert.ok(!liveTransport.includes('BidiGenerateContent?key='), 'Must never pass API key in URL query');
});

test('Three.js runtime renderer registry enables live .glb, .vrm, and .pmx model rendering', () => {
  const registry = createThreeRuntimeRendererRegistry();
  assert.equal(registry.supportsFormat('glb'), true);
  assert.equal(registry.supportsFormat('vrm'), true);
  assert.equal(registry.supportsFormat('pmx'), true);

  const resolved = registry.resolveForRecord({
    id: 'm-pmx',
    displayName: 'companion.pmx',
    format: 'pmx',
    fileSizeBytes: 120_000,
    importedAtMs: 2000,
    renderSupported: true,
    fallbackActive: false,
  });
  assert.equal(resolved.mode, 'custom_adapter');
  assert.equal(resolved.fallbackActive, false);
  assert.equal(resolved.adapterId, 'three_pmx_mmd_loader');
});
