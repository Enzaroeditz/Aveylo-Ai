# MOSHI Android Security Model (Phase C)

## 1. Credential Protection

- **Keystore Encryption**: `KeystoreCredentialStore` generates a non-exportable `AES/GCM/NoPadding` key (`moshi.mobile.gemini.v1`) inside `AndroidKeyStore`.
- **No JS Exposure**: `@JavascriptInterface` (`MoshiNativeBridge`) never exposes decrypted API keys to WebView JavaScript. `getState()` returns metadata flags (`isConfigured`, `isVerified`, `verifiedModel`, `providerErrorCode`) only.
- **Ephemeral Live Tokens**: When Live voice sessions request authentication, `MoshiNativeBridge.mintLiveToken()` calls `GeminiAccess.createLiveToken(...)` natively and returns a single-use `auth_tokens/...` token (`uses: 1`, 60-second session start window).
- **Backup Disabled**: `AndroidManifest.xml` sets `android:allowBackup="false"` and `android:usesCleartextTraffic="false"`.

## 2. Origin-Locked WebView Hardening

`MoshiWebViewHost` configures the WebView with strict isolation:
- Assets load exclusively from `https://appassets.androidplatform.net/assets/...` via `WebViewAssetLoader`.
- `shouldOverrideUrlLoading` blocks navigation to any origin other than `https://appassets.androidplatform.net`.
- `allowFileAccess`, `allowContentAccess`, `allowFileAccessFromFileURLs`, `allowUniversalAccessFromFileURLs`, cookies, third-party cookies, and multiple windows are all disabled.
- `mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW`.
- `onPermissionRequest` denies every resource except `RESOURCE_AUDIO_CAPTURE`, and only grants that when both the origin equals `https://appassets.androidplatform.net` and `RECORD_AUDIO` runtime permission has been granted by Android.
- `MoshiNativeBridge.emitEvent(...)` verifies `MoshiWebViewHost.isTrustedAppUrl(view.url)` before invoking `evaluateJavascript`.

## 3. Native Bridge & Action Gating

- Every `@JavascriptInterface` method validates IDs, model identifiers, and payload sizes (`<= 8192` bytes).
- `MobileActions.java` enforces an explicit action allowlist (`open_app`, `search_youtube`, `search_web`, `whatsapp_message`, `call_phone_dial`, `sms_draft`).
- Sensitive actions (`whatsapp_message`, `call_phone_dial`, `sms_draft`, `delete_memory`, `purchase_intent`) always require explicit native `AlertDialog` confirmation (`ConfirmationGate`) before launching Android intents (`ACTION_VIEW` / `ACTION_DIAL`).
- MOSHI never auto-sends WhatsApp messages, never places silent background calls (`CALL_PHONE` is not requested in Phase C), and never executes arbitrary JS or shell commands.

## 4. Storage & Permissions Least Privilege

- Broad permissions such as `READ_EXTERNAL_STORAGE`, `WRITE_EXTERNAL_STORAGE`, `MANAGE_EXTERNAL_STORAGE`, `BIND_ACCESSIBILITY_SERVICE`, `READ_CALL_LOG`, `PROCESS_OUTGOING_CALLS`, and `RECEIVE_BOOT_COMPLETED` are **not** included in Phase C.
- Character import uses Android Storage Access Framework (`OpenDocument`), granting access solely to the single file chosen by the user.
