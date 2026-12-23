# ISHA AI — Verification & Physical Device Checklist

## Verified in Cloud Workspace (Web / Express Full-Stack)
- TypeScript compilation & Vite production build (`npm run build`)
- ESLint / syntax validation (`npm run lint`)
- Backend API health and voice profile endpoints (`/api/health`, `/api/voices`)
- True full-duplex streaming architecture in `server.ts`, `ishaAudioEngine.ts`, and `ishaLiveClient.ts`
- Encrypted browser storage (`AES-256-GCM` via Web Crypto + non-extractable IndexedDB key)

## Requires Android Studio / Physical Android Device (Not Testable in Cloud Container)
- Gradle compilation & APK installation (`./gradlew assembleDebug`)
- Hardware `AcousticEchoCanceler` + `NoiseSuppressor` + `AutomaticGainControl` tuning on Vivo microphones
- Live barge-in interruption over Bluetooth TWS earbuds, wired earphones, speakerphone, and earpiece
- Foreground wake-word reliability under Vivo FuntouchOS / OriginOS battery management
- Native `CameraManager` flashlight, `AlarmClock` timers, and dialer/SMS confirmation handoffs
