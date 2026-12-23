# MOSHI Unified Android (`com.moshi.app`)

Standalone Android app unifying **MOSHI** (companion UI, 3D/portrait character, Notch Island visualizer, voice & memory), **NEW MYRAA RC5** security & mobile action architecture, and **OLD MYRA** native audio/command modules (`minSdk = 26`, `targetSdk = 35`, tested for Android 16 / OriginOS 6 on **vivo T3x 5G `V2338`**).

## Prerequisites

- **Node.js 22+** (to bundle the React/Vite WebView UI)
- **JDK 17** (`temurin` recommended)
- **Android SDK** (`compileSdk 35`, `build-tools 35.x`)
- **Gradle 8.9** or Android Studio Ladybug / Meerkat+

## Quick Build & Run

1. **Bundle the MOSHI web interface into Android assets** (from the repository root):
   ```bash
   npm install
   npm run build:android-web
   ```
   This builds `dist/` with relative asset paths (`--base=./`) and syncs it into `moshi-android/app/src/main/assets/web/` (excluding unused reference media in `public/assets/aistudio/`). If `assets/web/` is missing, `MainActivity` loads `assets/web-fallback/index.html`.

2. **Initialize the Gradle wrapper** (first time on a machine with Gradle installed, or simply open `moshi-android/` in Android Studio):
   ```bash
   cd moshi-android
   gradle wrapper --gradle-version 8.9
   ```

3. **Run JVM unit tests & build Debug APK**:
   ```bash
   ./gradlew testDebugUnitTest
   ./gradlew assembleDebug
   ```
   Output APK: `moshi-android/app/build/outputs/apk/debug/app-debug.apk`.
   You can also trigger `.github/workflows/android-ci.yml` on GitHub to build and download `moshi-android-debug-apk` directly without installing Android Studio.

## Setup on vivo T3x 5G (OriginOS 6 / Android 16)

1. Install `app-debug.apk`.
2. Open **MOSHI → Settings → Android Device Control & Keystore**:
   - Save your **Gemini API key** (stored encrypted in Android Keystore; never exposed to JavaScript).
   - Tap **App Permissions** to grant Microphone, Contacts, and Notifications.
   - Tap **Floating Overlay** to enable the expandable top-center Notch Island over other apps.
   - Tap **Battery (OriginOS)** to allow unrestricted background execution.
   - Tap **Enable Device Control** to turn on **MOSHI Device Control** in Accessibility Settings.
     - *If OriginOS greys out the toggle for a sideloaded APK:* open **Phone Settings → Apps → MOSHI → ⋮ (top right) → Allow restricted settings**, then enable Accessibility.

## Opt-In Accessibility Guardrails

`MoshiAccessibilityService` stays off until explicitly enabled by the user:
- Global navigation: Home, Back, Recents, Notifications, Quick Settings, Screenshot, Lock Screen, Power Dialog, Split Screen.
- On-demand interactive screen control: `read screen`, `scroll up/down/left/right`, `tap <label>`, `type <text> in <field>`, and gesture fallback.
- Privacy & safety: zero background keylogging, password fields masked as `[password hidden]`, and native confirmation dialogs before tapping sensitive labels (`Send`, `Pay`, `Buy`, `Delete`, `Transfer`).

## Project Layout

- `app/src/main/kotlin/com/moshi/app/MainActivity.kt` — Edge-to-edge activity, cutout/IME insets, SAF model picker, runtime permission callbacks, WebView lifecycle.
- `app/src/main/kotlin/com/moshi/app/accessibility/MoshiAccessibilityService.kt` — Opt-in interactive screen control & navigation service.
- `app/src/main/kotlin/com/moshi/app/actions/DeviceControlExecutor.kt` & `java/.../MobileActions.java` — Allowlisted Android intents, volume/torch/settings panels, confirmation gates.
- `app/src/main/kotlin/com/moshi/app/security/KeystoreCredentialStore.kt` & `java/.../GeminiAccess.java` — AES-GCM Keystore storage & Live ephemeral token minting.
- `app/src/main/java/com/moshi/app/voice/LiveVoiceService.java` — Foreground voice service with expandable MOSHI Notch Island overlay.
- `app/src/main/kotlin/com/moshi/app/bridge/MoshiWebViewHost.kt` & `MoshiNativeBridge.kt` — Origin-locked WebView and validated JS bridge.
- `app/src/main/kotlin/com/moshi/app/character/CharacterModelManager.kt` — SAF `.vrm`/`.glb`/`.pmx` validator & private storage.
- `app/src/main/res/mipmap-anydpi-v26/` & `res/drawable/` — Adaptive vector MOSHI launcher icons.
- `app/src/main/res/xml/network_security_config.xml` — Strict HTTPS-only network policy.
