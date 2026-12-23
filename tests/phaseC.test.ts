import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import {
  getNativeBridgeState,
  invokeNativeMobileAction,
  isAndroidNativeHost,
  requestNativeLiveToken,
  subscribeNativeEvent,
} from '../src/bridge/moshiNativeBridge';
import {
  CHARACTER_MAX_BYTES,
  detectCharacterFormat,
  validateCharacterModelHeader,
} from '../src/character/modelValidator';
import { createDefaultCharacterRendererRegistry } from '../src/character/rendererRegistry';

const ROOT = process.cwd();

function makeGlbWithJson(jsonPayload: Record<string, unknown>): Uint8Array {
  const raw = new TextEncoder().encode(JSON.stringify(jsonPayload));
  const paddedLen = (raw.length + 3) & ~3;
  const totalLen = 12 + 8 + paddedLen;
  const buf = new Uint8Array(totalLen);
  const view = new DataView(buf.buffer);
  view.setUint32(0, 0x46546c67, true); // "glTF"
  view.setUint32(4, 2, true);          // version 2
  view.setUint32(8, totalLen, true);
  view.setUint32(12, paddedLen, true);
  view.setUint32(16, 0x4e4f534a, true); // "JSON"
  buf.set(raw, 20);
  for (let i = raw.length; i < paddedLen; i += 1) {
    buf[20 + i] = 0x20;
  }
  return buf;
}

function makeGlbHeader(): Uint8Array {
  return makeGlbWithJson({ asset: { version: '2.0' } });
}

function makeVrm0Header(): Uint8Array {
  return makeGlbWithJson({ asset: { version: '2.0' }, extensions: { VRM: { specVersion: '0.0' } } });
}

function makeVrm1Header(): Uint8Array {
  return makeGlbWithJson({ asset: { version: '2.0' }, extensionsUsed: ['VRMC_vrm'] });
}

function makePmxHeader(): Uint8Array {
  return new Uint8Array([0x50, 0x4d, 0x58, 0x20, 0x00, 0x00, 0x00, 0x40, 0, 0, 0, 0]);
}

test('TypeScript character model validator handles .vrm, .glb, .pmx and rejects invalid files', () => {
  assert.equal(detectCharacterFormat('Moshi.VRM'), 'vrm');
  assert.equal(detectCharacterFormat('avatar.glb'), 'glb');
  assert.equal(detectCharacterFormat('character.pmx'), 'pmx');
  assert.equal(detectCharacterFormat('malware.apk'), null);

  const validVrm0 = validateCharacterModelHeader('Moshi.vrm', 4096, makeVrm0Header());
  assert.equal(validVrm0.valid, true);
  if (validVrm0.valid) {
    assert.equal(validVrm0.format, 'vrm');
    assert.equal(validVrm0.safeName, 'Moshi.vrm');
  }

  const validVrm1 = validateCharacterModelHeader('Moshi1.vrm', 4096, makeVrm1Header());
  assert.equal(validVrm1.valid, true);

  const plainGlbAsVrm = validateCharacterModelHeader('renamed.vrm', 4096, makeGlbHeader());
  assert.equal(plainGlbAsVrm.valid, false);
  if (!plainGlbAsVrm.valid) assert.equal(plainGlbAsVrm.code, 'INVALID_FILE_SIGNATURE');

  const validPmx = validateCharacterModelHeader('companion.pmx', 4096, makePmxHeader());
  assert.equal(validPmx.valid, true);

  const badExt = validateCharacterModelHeader('evil.js', 512, makeGlbHeader());
  assert.equal(badExt.valid, false);
  if (!badExt.valid) assert.equal(badExt.code, 'UNSUPPORTED_FORMAT');

  const tooSmall = validateCharacterModelHeader('tiny.glb', 16, makeGlbHeader());
  assert.equal(tooSmall.valid, false);
  if (!tooSmall.valid) assert.equal(tooSmall.code, 'FILE_TOO_SMALL');

  const tooLarge = validateCharacterModelHeader(
    'giant.glb',
    CHARACTER_MAX_BYTES + 1,
    makeGlbHeader()
  );
  assert.equal(tooLarge.valid, false);
  if (!tooLarge.valid) assert.equal(tooLarge.code, 'FILE_TOO_LARGE');

  const spoofedSig = validateCharacterModelHeader('spoof.vrm', 2048, makePmxHeader());
  assert.equal(spoofedSig.valid, false);
  if (!spoofedSig.valid) assert.equal(spoofedSig.code, 'INVALID_FILE_SIGNATURE');
});

test('CharacterRendererRegistry preserves MOSHI Phase 3 fallback for Phase C imports', () => {
  const registry = createDefaultCharacterRendererRegistry();
  assert.equal(registry.supportsFormat('vrm'), false);
  assert.equal(registry.supportsFormat('glb'), false);
  assert.equal(registry.supportsFormat('pmx'), false);

  const noModel = registry.resolveForRecord(null);
  assert.equal(noModel.mode, 'moshi_phase3_fallback');
  assert.equal(noModel.fallbackActive, true);

  const importedVrm = registry.resolveForRecord({
    id: 'm1',
    displayName: 'custom.vrm',
    format: 'vrm',
    fileSizeBytes: 8192,
    importedAtMs: 1000,
    renderSupported: false,
    fallbackActive: true,
  });
  assert.equal(importedVrm.mode, 'moshi_phase3_fallback');
  assert.equal(importedVrm.fallbackActive, true);
  assert.ok(importedVrm.message.includes('Phase 3 character'));
});

test('Native bridge wrapper degrades cleanly on web and routes validated calls on Android WebView', () => {
  const prevWindow = (globalThis as { window?: unknown }).window;

  try {
    // 1. Plain web browser mode (no window.MoshiNative)
    delete (globalThis as { window?: unknown }).window;
    assert.equal(isAndroidNativeHost(), false);
    const webState = getNativeBridgeState();
    assert.equal(webState.platform, 'web');
    assert.equal(requestNativeLiveToken().code, 'WEB_HOST');

    // 2. Simulated Android WebView host
    const calls: string[] = [];
    const mockHost: {
      MoshiNative: Record<string, (...args: string[]) => string>;
      MoshiEvents: Record<string, (p: unknown) => void>;
    } = {
      MoshiNative: {
        getState: () =>
          JSON.stringify({
            platform: 'android',
            phase: 'C',
            origin: 'https://appassets.androidplatform.net',
            characterState: 'IDLE',
            liveServiceRunning: false,
            overlayVisible: false,
            credential: {
              isConfigured: true,
              isVerified: true,
              verifiedModel: 'gemini-2.5-flash',
              providerErrorCode: '',
            },
            permissions: {
              recordAudio: true,
              readContacts: false,
              postNotifications: true,
              overlay: false,
            },
            importedCharacterCount: 0,
            legacySlots: {
              audioEngine: 'phase_d_pending',
              commandParser: 'phase_d_pending',
              accessibility: 'opt_in_disabled',
              callMonitor: 'opt_in_disabled',
            },
          }),
        mobileAction: (id, name, argsJson) => {
          calls.push(`${id}:${name}:${argsJson}`);
          return JSON.stringify({ ok: true, accepted: true, id });
        },
        mintLiveToken: () => JSON.stringify({ ok: true, pending: true, requestId: 'req1' }),
      },
      MoshiEvents: {},
    };
    (globalThis as { window: unknown }).window = mockHost;

    assert.equal(isAndroidNativeHost(), true);
    assert.equal(getNativeBridgeState().platform, 'android');

    const badId = invokeNativeMobileAction('bad id!', { action: 'open_app', app: 'YouTube' });
    assert.equal(badId.ok, false);
    assert.equal(badId.code, 'INVALID_ACTION_ID');

    const validAction = invokeNativeMobileAction('act-1', { action: 'open_app', app: 'YouTube' });
    assert.equal(validAction.ok, true);
    assert.equal(calls.length, 1);

    let receivedToken = '';
    const unsub = subscribeNativeEvent<{ ok: boolean; token: string }>('onLiveToken', (p) => {
      if (p.ok) receivedToken = p.token;
    });
    mockHost.MoshiEvents.onLiveToken?.({ ok: true, token: 'auth_tokens/ephemeral-demo' });
    assert.equal(receivedToken, 'auth_tokens/ephemeral-demo');
    unsub();
  } finally {
    if (prevWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = prevWindow;
    }
  }
});

test('Phase C Android project files, security defaults, CI workflow, and docs exist', () => {
  const requiredFiles = [
    'moshi-android/settings.gradle.kts',
    'moshi-android/build.gradle.kts',
    'moshi-android/gradle.properties',
    'moshi-android/gradle/wrapper/gradle-wrapper.properties',
    'moshi-android/app/build.gradle.kts',
    'moshi-android/app/proguard-rules.pro',
    'moshi-android/app/src/main/AndroidManifest.xml',
    'moshi-android/app/src/main/kotlin/com/moshi/app/MainActivity.kt',
    'moshi-android/app/src/main/kotlin/com/moshi/app/security/KeystoreCredentialStore.kt',
    'moshi-android/app/src/main/kotlin/com/moshi/app/bridge/MoshiWebViewHost.kt',
    'moshi-android/app/src/main/kotlin/com/moshi/app/bridge/MoshiNativeBridge.kt',
    'moshi-android/app/src/main/kotlin/com/moshi/app/character/CharacterModelManager.kt',
    'moshi-android/app/src/main/kotlin/com/moshi/app/legacy/AudioEngineSlot.kt',
    'moshi-android/app/src/main/kotlin/com/moshi/app/legacy/CommandParserSlot.kt',
    'moshi-android/app/src/main/kotlin/com/moshi/app/legacy/VoiceLifecycleCoordinator.kt',
    'moshi-android/app/src/main/kotlin/com/moshi/app/legacy/OptInActionGate.kt',
    'moshi-android/app/src/main/java/com/moshi/app/ai/GeminiAccess.java',
    'moshi-android/app/src/main/java/com/moshi/app/voice/LiveVoiceService.java',
    'moshi-android/app/src/main/java/com/moshi/app/actions/MobileActions.java',
    'moshi-android/app/src/test/java/com/moshi/app/GeminiAccessTest.java',
    'moshi-android/app/src/test/java/com/moshi/app/MobileActionsValidationTest.java',
    'moshi-android/app/src/test/kotlin/com/moshi/app/CharacterModelValidatorTest.kt',
    'moshi-android/app/src/test/kotlin/com/moshi/app/VoiceLifecycleCoordinatorTest.kt',
    'moshi-android/README.md',
    'moshi-android/docs/ARCHITECTURE.md',
    'moshi-android/docs/SECURITY.md',
    'moshi-android/docs/PHASE-D-INTEGRATION.md',
    '.github/workflows/android-ci.yml',
  ];

  for (const rel of requiredFiles) {
    assert.ok(existsSync(resolve(ROOT, rel)), `Missing required Phase C artifact: ${rel}`);
  }

  const appGradle = readFileSync(resolve(ROOT, 'moshi-android/app/build.gradle.kts'), 'utf8');
  assert.ok(appGradle.includes('applicationId = "com.moshi.app"'));
  assert.ok(appGradle.includes('minSdk = 26'));
  assert.ok(appGradle.includes('targetSdk = 35'));

  const manifest = readFileSync(
    resolve(ROOT, 'moshi-android/app/src/main/AndroidManifest.xml'),
    'utf8'
  );
  assert.ok(manifest.includes('android:allowBackup="false"'));
  assert.ok(manifest.includes('android:usesCleartextTraffic="false"'));
  assert.ok(!manifest.includes('AccessibilityHelperService'));
  assert.ok(!manifest.includes('CallMonitorService'));
  assert.ok(
    !existsSync(resolve(ROOT, 'moshi-android/app/src/main/assets/web/assets/aistudio')),
    'Android assets/web must exclude unused public/assets/aistudio reference media'
  );

  // Android 16 (API 36) / OriginOS 6 (vivo T3x 5G V2338) safeguards
  assert.ok(manifest.includes('android:enableOnBackInvokedCallback="true"'));
  assert.ok(manifest.includes('smallestScreenSize'));
  const html = readFileSync(resolve(ROOT, 'index.html'), 'utf8');
  assert.ok(html.includes('viewport-fit=cover'));
  const mainActivity = readFileSync(
    resolve(ROOT, 'moshi-android/app/src/main/kotlin/com/moshi/app/MainActivity.kt'),
    'utf8'
  );
  assert.ok(mainActivity.includes('enableEdgeToEdge('));
  assert.ok(mainActivity.includes('displayCutout()'));
  assert.ok(mainActivity.includes('OnBackPressedCallback'));
  const liveSvc = readFileSync(
    resolve(ROOT, 'moshi-android/app/src/main/java/com/moshi/app/voice/LiveVoiceService.java'),
    'utf8'
  );
  assert.ok(liveSvc.includes('catch (SecurityException | IllegalStateException'));
  assert.ok(liveSvc.includes('statusBarClearancePx()'));
  assert.ok(liveSvc.includes('FOREGROUND_SERVICE_IMMEDIATE'));

  // Opt-in MoshiAccessibilityService must require BIND_ACCESSIBILITY_SERVICE and mask passwords
  assert.ok(manifest.includes('.accessibility.MoshiAccessibilityService'));
  assert.ok(manifest.includes('android.permission.BIND_ACCESSIBILITY_SERVICE'));
  const accXml = readFileSync(
    resolve(ROOT, 'moshi-android/app/src/main/res/xml/moshi_accessibility_service.xml'),
    'utf8'
  );
  assert.ok(accXml.includes('android:canRetrieveWindowContent="true"'));
  assert.ok(accXml.includes('android:canPerformGestures="true"'));
  const accSvc = readFileSync(
    resolve(ROOT, 'moshi-android/app/src/main/kotlin/com/moshi/app/accessibility/MoshiAccessibilityService.kt'),
    'utf8'
  );
  assert.ok(accSvc.includes('[password hidden]'));
  assert.ok(accSvc.includes('isSensitiveLabel'));
});
