# Phase D Integration Status (`OLD MYRA` + `NEW MYRAA RC5` -> `MOSHI`)

Phase D wires OLD MYRA's real-time native Android voice, Hinglish command parser, and persistent memory/preferences directly into MOSHI's Phase C Android foundation (`com.moshi.app`).

## 1. Completed in Phase D

### AudioEngine (`AudioEngineSlot.kt` -> `audio/NativeAudioEngine.kt`)
- Ported OLD MYRA `AudioEngine.kt` (`16 kHz` mono PCM capture / `24 kHz` mono PCM `AudioTrack` playback) into `NativeAudioEngineContract`.
- Added hardware `AcousticEchoCanceler` and `NoiseSuppressor` attachment, bounded playback queue (`250` chunks), `RECORD_AUDIO` runtime guard, and pure JVM-testable `calculateRmsNormalized()`.

### Hinglish Command Parser & Device Controls (`CommandParserSlot.kt` -> `commands/HinglishCommandParser.kt`, `actions/DeviceControlExecutor.kt`)
- Ported OLD MYRA `CommandParser.kt` for English + Hindi/Hinglish intents (`open ...`, `... kholo`, `search youtube ...`, `call ...`, `... ko call karo`, `whatsapp ...`, `sms bhejo ...`, `sound badhao`, `torch on karo`, `wifi/bluetooth ...`, Prime Contacts).
- Every sensitive action (`CALL`, `SMS`, `WHATSAPP_MSG`, `PRIME_CALL`, `PRIME_MSG`) routes through `MobileActions.java` and its mandatory native `AlertDialog` `ConfirmationGate`.
- Verified device controls use official Android APIs (`AudioManager.adjustStreamVolume`, `CameraManager.setTorchMode` with hardware check, `Settings.Panel` for Wi-Fi/Bluetooth) with zero fake state.

### Native Gemini Live Transport (`ai/GeminiLiveTransport.kt`, `voice/MoshiVoiceSessionOrchestrator.kt`)
- Adapted OLD MYRA `GeminiLiveClient.kt` to use Keystore credentials with single-use ephemeral tokens (`GeminiAccess.createLiveToken` on `BidiGenerateContentConstrained`) or native `x-goog-api-key` HTTP headers (never `?key=` in URLs, never exposed to WebView).
- Coordinates `LiveVoiceService`, `NativeAudioEngine`, `VoiceLifecycleCoordinator` (`OFFLINE`/`SPEAKING`/`THINKING`/`LISTENING`/`SLEEPING`/`IDLE`), and throttled `onAudioAmplitude` events for MOSHI's Three.js stage and portrait lip-sync.

### Persistent Memory & Preferences (`memory/MoshiMemoryDatabase.kt`)
- Parameterized Android `SQLiteOpenHelper` (`moshi_android.db`) storing persistent memories (case-insensitive key deduplication, search, max 100 entries) and `moshi_prefs` synced with `src/App.tsx` when running inside the Android WebView.
- Clearing all native memories requires explicit native confirmation (`AlertDialog`).

## 2. Opt-In Components Kept Disabled Until User Opt-In Phase
- `AccessibilityHelperSlot` and `CallMonitorSlot` (`OptInActionGate.kt`) remain un-registered in `AndroidManifest.xml` (`opt_in_disabled`) so MOSHI never enables background accessibility or call monitoring without explicit user setup.
- Custom `.vrm`/`.glb`/`.pmx` 3D rendering remains delegated to `CharacterRendererAdapter` with MOSHI Phase 3 character active as fallback until dedicated 3D format loaders are added.
