# ISHA AI — Android Architecture Summary

## Key Upgrade From `moshi-android/` Backup
1. **Repository Discovery**: The original `moshi-android/` wrapper connected to Gemini Live (`gemini-4-live` on `v1beta` `BidiGenerateContent`) inside a WebView, NOT local Kyutai Moshi 7B weights.
2. **Root Cause of Broken Interruption**: `NativeAudioEngine.kt` suppressed microphone reads during playback (`echoSuppressed`). `IshaAudioEngine.kt` removes that lock and streams 16 kHz mono PCM continuously with hardware `AcousticEchoCanceler`, `NoiseSuppressor`, and `AutomaticGainControl` plus RMS barge-in detection.
3. **Native Jetpack Compose UI**: Replaced the WebView shell with pure Kotlin + Jetpack Compose + Material 3 (`IshaComposeApp.kt`, `IshaOrbView.kt`, `IshaTheme.kt`) styled in AMOLED black (`#050508`) with lavender/violet/pink/cyan accents.

## Core Modules (`com.zavirox.isha`)
- `audio/IshaAudioEngine.kt` — Continuous 16 kHz capture, 24 kHz streaming `AudioTrack`, barge-in flushing, Bluetooth SCO / wired / speaker / earpiece switching.
- `ai/IshaLiveClient.kt` — OkHttp WebSocket client to Gemini Live `v1beta` with latency measurement and structured HTTP error mapping (`429`, `403`, `402`, `400`, `404`).
- `personality/IshaPersonality.kt` — Original female ISHA persona supporting Hinglish (default), Hindi, English, and Bengali.
- `memory/IshaMemoryStore.kt` — Android Keystore `AES-256-GCM` encryption for memories and API keys.
- `actions/IshaDeviceController.kt` — Apps, URLs, Maps navigation, flashlight (`CameraManager`), volume, alarms/timers, and confirmation-gated dialer/SMS intents.
- `wakeword/IshaWakeWordEngine.kt` — Foreground wake-word service with persistent notification and cooldown.
