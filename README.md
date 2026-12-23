# MOSHI 2.0 — Voice-First AI Companion

MOSHI 2.0 is a cinematic, voice-first AI companion built with React 19, TypeScript, Express, Three.js, and the Google Gemini Live API (`@google/genai`), packaged for both web and Android WebView (`com.moshi.app`, targeting vivo T3x 5G / Android 16).

## Features

- **3D Holographic Reactor (`MoshiOrbCore`)** — Interactive dotted-globe reactor with Fresnel smoked-glass sheen, gyroscopic rings, live waveform ring, state-reactive data arcs, adaptive mobile GPU budgeting, selective bloom, and inertial quaternion drag rotation (no snap-back)
- **Gemini Live Voice & Context Continuity** — Low-latency bidirectional audio over WebSocket (`/ws/live`) with 16kHz PCM capture, 24kHz PCM playback, and seamless memory + recent conversation context carried across live voice reconnects
- **Self-Configuring Voice Settings** — Switch by gender (`Female`: `Kore`, `Leda`, `Achernar`; `Male`: `Charon`, `Fenrir`, `Puck`, `Orus`), speaking style (`Natural`, `Japanese Girl (EN)`), personality (`gf`, `professional`, `assistant`), language (`hinglish`, `en`, `hi`), speech rate, response length, theme, Zen Mode, and reactor energy with natural English/Hindi/Hinglish voice commands
- **Smoked-Glass Mobile UI** — Unified translucent smoked-glass surfaces across Home Stage, Chat & Voice, Agent Command Center, Memory, Settings, Navigation, and Floating Mini-Reactor Overlay
- **Agent Planner & Tool Safety** — Server-side `/api/agent/plan` and `/api/chat` tool calling with confirmation gates for calls, SMS, WhatsApp links, and destructive memory actions
- **Memory & Prime Contacts** — Persistent user memory store and quick-contact resolution (`"call close friend"`, `"sms my love"`)
- **Wake Word Detection** — Optional `"Hey MOSHI"` listener via browser Web Speech API (where supported)
- **Android WebView Integration** — Native bridge (`moshiNativeBridge`) with Keystore credential storage, Accessibility-based automation support, and synced web assets in `moshi-android/app/src/main/assets/web`

## Tech Stack

- **Frontend:** React 19, TypeScript, Tailwind CSS v4, Three.js (WebGL2/WebGL with mobile-safe GLSL), Web Audio API
- **Backend:** Node.js, Express, `ws` WebSocket bridge, `@google/genai`
- **Mobile Shell:** Android WebView (`moshi-android`, package `com.moshi.app`)

## Development & Verification

1. Ensure `GEMINI_API_KEY` is configured in the environment.
2. Install dependencies: `npm install`
3. Start dev server on port 3000: `npm run dev`
4. Lint & build: `npm run lint && npm run build`
5. Run tests: `npx tsx --test tests/reactorMath.test.ts tests/settingsActions.test.ts tests/phaseC.test.ts tests/phaseD.test.ts`
6. Sync Android WebView bundle: `npm run build:android-web`
