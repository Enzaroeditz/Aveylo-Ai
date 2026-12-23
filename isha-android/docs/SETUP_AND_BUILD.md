# ISHA AI — Android Studio Setup & Build Guide

- **App Name**: ISHA AI
- **Package**: `com.zavirox.isha`
- **Version**: `1.0.0`
- **Brand**: ZAVIROX
- **Target**: Android 8.0+ (API 26–35), tested for Vivo FuntouchOS / OriginOS compatibility notes

## Why No APK Was Built in the Cloud Container
This workspace runs on Linux Node.js 22 without `ANDROID_HOME`, Java JDK, Gradle, or `adb`. The project is ready to open directly in Android Studio on Windows, macOS, or Linux to build your debug/release APK.

## Step-by-Step Build Instructions
1. Open **Android Studio** (Ladybug or newer).
2. Choose **File -> Open** and select the `isha-android/` folder (the original `moshi-android/` folder is preserved untouched as a backup).
3. Wait for Gradle Sync (requires JDK 17 and Android SDK Platform 35).
4. Connect your Android phone (USB debugging enabled) or start an emulator.
5. Click **Run** or run:
   ```bash
   ./gradlew assembleDebug
   ```
   Output APK: `app/build/outputs/apk/debug/app-debug.apk`.

## API Key Security
- Never hardcode `GEMINI_API_KEY` in Kotlin or `build.gradle.kts`.
- Inside the app, open **Settings** and paste your Gemini API key. It is encrypted immediately using **Android Keystore AES-256-GCM**.
- For production multi-user distribution, route traffic through your own HTTPS backend proxy instead of storing user keys on-device.

## Vivo / FuntouchOS Background Settings (Recommended)
To keep `"Hey Isha"` foreground wake-word reliable on Vivo smartphones:
1. Open **Settings -> Apps -> ISHA AI -> Battery -> Background power consumption management** -> select **Don't restrict / High background power usage**.
2. Enable **Autostart** for ISHA AI in **iManager / App Management**.
3. Lock ISHA AI in Recents if you want continuous listening while multitasking.
