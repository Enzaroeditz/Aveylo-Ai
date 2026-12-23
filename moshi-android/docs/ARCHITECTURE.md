# MOSHI Android Architecture (Phase C)

## 1. Unified Architecture Overview

MOSHI Android (`com.moshi.app`) is an Android-first native container + bundled WebView architecture with **zero runtime dependency on an external PC or desktop server**:

```
┌───────────────────────────────────────────────────────────────────┐
│ Android App Process (com.moshi.app, minSdk 26 / targetSdk 35)     │
│                                                                   │
│  MainActivity (Kotlin)                                            │
│   ├── KeystoreCredentialStore  (AES/GCM/NoPadding, Keystore v1)   │
│   ├── GeminiAccess (Java, RC5) (verify + /v1beta/auth_tokens)     │
│   ├── LiveVoiceService (Java)  (FGS microphone|mediaPlayback)     │
│   ├── MobileActions (Java)     (allowlisted, confirmation-gated)  │
│   ├── CharacterModelManager    (SAF .vrm/.glb/.pmx + Phase 3 fb)  │
│   ├── Legacy Slots (Kotlin)    (Phase D AudioEngine/Parser/OptIn) │
│   └── MoshiWebViewHost + MoshiNativeBridge                        │
│         ▲                                                         │
│         │ HTTPS origin-locked: https://appassets.androidplatform.net
│         ▼                                                         │
│  Bundled MOSHI React + Three.js WebView (assets/web/index.html)   │
└───────────────────────────────────────────────────────────────────┘
```

## 2. Source Reuse & Isolation Decisions

| Source | Reused / Ported in Phase C | Deferred to Phase D / Future |
|---|---|---|
| **NEW MYRAA RC5** | `GeminiAccess.java`, `LiveVoiceService.java`, `MobileActions.java`, AES-GCM Keystore pattern, origin-locked `WebViewAssetLoader` host | Full live WebRTC/WebSocket Gemini audio session transport |
| **OLD MYRA** | Clean interface slots: `AudioEngineSlot.kt`, `CommandParserSlot.kt`, `VoiceLifecycleCoordinator.kt`, `OptInActionGate.kt` | `AudioEngine.kt` 16kHz/24kHz PCM I/O, `CommandParser.kt` Hindi/Hinglish intents, opt-in `AccessibilityHelperService` / `CallMonitorService` |
| **MOSHI Phase 1–4** | Existing React glassmorphic UI, Three.js Phase 3 volumetric character + 4 outfits, 6 character states, `moshi_prefs`, Phase 4 tool contracts | Android-local SQLite/Room persistence bridge synced with Phase 4 `MemoryStoreInterface` |

## 3. Character Model & Fallback Design

- Users can import `.vrm`, `.glb`, or `.pmx` files via Android's Storage Access Framework (`ActivityResultContracts.OpenDocument`).
- Both Kotlin (`CharacterFileValidator`) and TypeScript (`src/character/modelValidator.ts`) enforce extension allowlisting, 64B–64MB size bounds, and binary magic headers (`glTF` v2 for `.glb`/`.vrm`, `"PMX "` for `.pmx`).
- Imported files live exclusively in `context.filesDir/characters/<id>/`.
- Until dedicated `.vrm`/`.glb`/`.pmx` 3D runtimes are activated, `CharacterRendererRegistry` and `PhaseCPlaceholderRendererAdapter` surface clear status messages and keep MOSHI's Phase 3 character active as the fallback.

## 4. State Synchronization

`VoiceLifecycleCoordinator` enforces deterministic priority matching `src/utils/characterState.ts`:
`OFFLINE` > `SPEAKING` > `THINKING` > `LISTENING` > `SLEEPING` > `IDLE`.
