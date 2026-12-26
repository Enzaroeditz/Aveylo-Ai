package com.moshi.app.bridge

import android.Manifest
import android.app.Activity
import android.app.AlertDialog
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.core.content.ContextCompat
import com.moshi.app.accessibility.MoshiAccessibilityService
import com.moshi.app.actions.DeviceControlExecutor
import com.moshi.app.actions.MobileActions
import com.moshi.app.agent.MoshiScreenAgent
import com.moshi.app.ai.GeminiAccess
import com.moshi.app.ai.LiveSessionConfig
import com.moshi.app.audio.MoshiTtsSpeaker
import com.moshi.app.character.CharacterModelManager
import com.moshi.app.commands.HinglishCommandParser
import com.moshi.app.legacy.VoiceLifecycleCoordinator
import com.moshi.app.memory.MoshiMemoryDatabase
import com.moshi.app.security.KeystoreCredentialStore
import com.moshi.app.voice.LiveVoiceService
import com.moshi.app.voice.MoshiVoiceSessionOrchestrator
import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors

/**
 * Validated JavaScript-to-Native bridge exposed ONLY inside the origin-locked MOSHI WebView.
 * Phase D wires NativeAudioEngine, GeminiLiveTransport, HinglishCommandParser, and SQLite memory
 * while preserving Phase C credential boundaries and confirmation gates.
 */
class MoshiNativeBridge(
    private val activity: Activity,
    private val webViewProvider: () -> WebView?,
    private val credentialStore: KeystoreCredentialStore,
    private val geminiAccess: GeminiAccess,
    private val mobileActions: MobileActions,
    private val deviceControlExecutor: DeviceControlExecutor,
    private val commandParser: HinglishCommandParser,
    private val memoryDatabase: MoshiMemoryDatabase,
    private val voiceOrchestrator: MoshiVoiceSessionOrchestrator,
    private val ttsSpeaker: MoshiTtsSpeaker,
    private val screenAgent: MoshiScreenAgent,
    private val characterModelManager: CharacterModelManager,
    private val lifecycleCoordinator: VoiceLifecycleCoordinator,
    private val activeModelProvider: () -> String,
    private val onRequestCharacterPicker: () -> Unit,
    private val onStartLiveSession: (LiveSessionConfig?) -> Boolean,
    private val onStopLiveSession: () -> Unit
) {
    private val ioExecutor: ExecutorService = Executors.newSingleThreadExecutor()
    private val nativeProviderClient = com.moshi.app.ai.NativeProviderClient()
    private val speechFallback = com.moshi.app.voice.NativeSpeechFallback(activity) { type, payload ->
        emitEvent(
            "onSpeechFallbackEvent",
            JSONObject().put("type", type).put("text", payload)
        )
    }
    private val speechFallback = com.moshi.app.voice.NativeSpeechFallback(activity) { type, payload ->
        emitEvent(
            "onSpeechFallbackEvent",
            JSONObject().put("type", type).put("text", payload)
        )
    }

    @JavascriptInterface
    fun getState(): String {
        val activeModel = activeModelProvider()
        val credMeta = credentialStore.metadata(activeModel)
        val models = characterModelManager.listModels()
        return JSONObject()
            .put("platform", "android")
            .put("phase", "D")
            .put("origin", MoshiWebViewHost.ALLOWED_ORIGIN)
            .put("characterState", lifecycleCoordinator.getState().name)
            .put("liveServiceRunning", LiveVoiceService.running)
            .put("nativeVoiceActive", voiceOrchestrator.isSessionActive)
            .put("nativeVoiceSetupComplete", voiceOrchestrator.isSetupComplete)
            .put("overlayVisible", LiveVoiceService.overlayVisible)
            .put("brainModel", credentialStore.getBrainModel())
            .put("liveModel", credentialStore.getLiveModel())
            .put("apiKeyConfigured", credMeta.isConfigured)
            .put("maskedApiKey", credentialStore.getAllProviderMetadataJson().optJSONObject("gemini")?.optString("maskedKey").orEmpty())
            .put("brainModel", credentialStore.getBrainModel())
            .put("liveModel", credentialStore.getLiveModel())
            .put("apiKeyConfigured", credMeta.isConfigured)
            .put("maskedApiKey", credentialStore.getAllProviderMetadataJson().optJSONObject("gemini")?.optString("maskedKey").orEmpty())
            .put(
                "credential",
                JSONObject()
                    .put("isConfigured", credMeta.isConfigured)
                    .put("isVerified", credMeta.isVerified)
                    .put("verifiedModel", credMeta.verifiedModel)
                    .put("providerErrorCode", credMeta.providerErrorCode)
            )
            .put(
                "permissions",
                JSONObject()
                    .put("recordAudio", hasPermission(Manifest.permission.RECORD_AUDIO))
                    .put("readContacts", hasPermission(Manifest.permission.READ_CONTACTS))
                    .put(
                        "postNotifications",
                        Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU ||
                            hasPermission(Manifest.permission.POST_NOTIFICATIONS)
                    )
                    .put("overlay", Settings.canDrawOverlays(activity))
                    .put("accessibility", MoshiAccessibilityService.isEnabled(activity))
                    .put("accessibilityConnected", MoshiAccessibilityService.isRunning())
            )
            .put("importedCharacterCount", models.size)
            .put(
                "legacySlots",
                JSONObject()
                    .put("audioEngine", "active_native_pcm")
                    .put("commandParser", "active_hinglish")
                    .put("liveTransport", "active_bidi_ws")
                    .put("memoryStore", "sqlite_synced")
                    .put(
                        "accessibility",
                        when {
                            MoshiAccessibilityService.isRunning() -> "enabled_interactive"
                            MoshiAccessibilityService.isEnabled(activity) -> "enabled_unbound"
                            else -> "opt_in_disabled"
                        }
                    )
                    .put("callMonitor", "opt_in_disabled")
            )
            .toString()
    }

    @JavascriptInterface
    fun configureKey(rawKey: String?, rawModel: String?): String {
        val trimmedKey = rawKey?.trim().orEmpty()
        val model = rawModel?.trim().orEmpty().ifEmpty { activeModelProvider() }
        if (!trimmedKey.matches(KeystoreCredentialStore.KEY_PATTERN)) {
            return errorJson("KEY_FORMAT_INVALID", "Enter a complete Gemini API key without spaces.")
        }
        if (!model.matches(MODEL_PATTERN)) {
            return errorJson("MODEL_FORMAT_INVALID", "Invalid Gemini model identifier.")
        }

        return try {
            credentialStore.saveApiKey(trimmedKey)
            val requestId = UUID.randomUUID().toString().take(12)
            ioExecutor.execute {
                try {
                    geminiAccess.verify(trimmedKey, model, null)
                    credentialStore.markVerified(model)
                    emitEvent(
                        "onCredentialState",
                        JSONObject()
                            .put("requestId", requestId)
                            .put("ok", true)
                            .put("isConfigured", true)
                            .put("isVerified", true)
                            .put("verifiedModel", model)
                    )
                } catch (e: GeminiAccess.Failure) {
                    credentialStore.recordProviderError(e.code, clearVerification = true)
                    emitEvent(
                        "onCredentialState",
                        JSONObject()
                            .put("requestId", requestId)
                            .put("ok", false)
                            .put("code", e.code)
                            .put("message", e.message ?: "Key verification failed.")
                    )
                } catch (e: Exception) {
                    credentialStore.recordProviderError("NETWORK_ERROR", clearVerification = false)
                    emitEvent(
                        "onCredentialState",
                        JSONObject()
                            .put("requestId", requestId)
                            .put("ok", false)
                            .put("code", "NETWORK_ERROR")
                            .put("message", e.message ?: "Network error during verification.")
                    )
                }
            }
            JSONObject()
                .put("ok", true)
                .put("pending", true)
                .put("requestId", requestId)
                .toString()
        } catch (e: Exception) {
            errorJson("KEYSTORE_WRITE_FAILED", e.message ?: "Failed to encrypt key.")
        }
    }

    @JavascriptInterface
    fun checkConnection(rawModel: String?): String {
        val model = rawModel?.trim().orEmpty().ifEmpty { activeModelProvider() }
        if (!model.matches(MODEL_PATTERN)) {
            return errorJson("MODEL_FORMAT_INVALID", "Invalid Gemini model identifier.")
        }
        val read = credentialStore.readApiKey()
        if (read !is KeystoreCredentialStore.ReadResult.Present) {
            val code = if (read is KeystoreCredentialStore.ReadResult.Corrupted) "KEY_CORRUPTED" else "KEY_MISSING"
            val msg = if (read is KeystoreCredentialStore.ReadResult.Corrupted) read.reason else "No Gemini API key configured."
            return errorJson(code, msg)
        }
        val requestId = UUID.randomUUID().toString().take(12)
        ioExecutor.execute {
            try {
                geminiAccess.verify(read.apiKey, model, null)
                credentialStore.markVerified(model)
                emitEvent(
                    "onCredentialState",
                    JSONObject()
                        .put("requestId", requestId)
                        .put("ok", true)
                        .put("isConfigured", true)
                        .put("isVerified", true)
                        .put("verifiedModel", model)
                )
            } catch (e: GeminiAccess.Failure) {
                credentialStore.recordProviderError(e.code, clearVerification = true)
                emitEvent(
                    "onCredentialState",
                    JSONObject()
                        .put("requestId", requestId)
                        .put("ok", false)
                        .put("code", e.code)
                        .put("message", e.message ?: "Verification failed.")
                )
            } catch (e: Exception) {
                emitEvent(
                    "onCredentialState",
                    JSONObject()
                        .put("requestId", requestId)
                        .put("ok", false)
                        .put("code", "NETWORK_ERROR")
                        .put("message", e.message ?: "Network error.")
                )
            }
        }
        return JSONObject().put("ok", true).put("pending", true).put("requestId", requestId).toString()
    }

    @JavascriptInterface
    fun clearKey(): String {
        val cleared = credentialStore.clear()
        return JSONObject().put("ok", cleared).toString()
    }

    @JavascriptInterface
    fun saveProviderKey(providerId: String?, rawKey: String?): String {
        val pid = providerId?.trim()?.lowercase().orEmpty()
        val key = rawKey?.trim().orEmpty()
        if (pid !in KeystoreCredentialStore.SUPPORTED_PROVIDERS) {
            return errorJson("INVALID_PROVIDER", "Unsupported provider: $pid")
        }
        if (!key.matches(KeystoreCredentialStore.KEY_PATTERN)) {
            return errorJson("KEY_FORMAT_INVALID", "Enter a valid API key without spaces.")
        }
        return try {
            credentialStore.saveProviderKey(pid, key)
            JSONObject()
                .put("ok", true)
                .put("providerId", pid)
                .put("providers", credentialStore.getAllProviderMetadataJson())
                .toString()
        } catch (e: Exception) {
            errorJson("KEYSTORE_WRITE_FAILED", e.message ?: "Failed to store encrypted API key.")
        }
    }

    @JavascriptInterface
    fun removeProviderKey(providerId: String?): String {
        val pid = providerId?.trim()?.lowercase().orEmpty()
        if (pid !in KeystoreCredentialStore.SUPPORTED_PROVIDERS) {
            return errorJson("INVALID_PROVIDER", "Unsupported provider: $pid")
        }
        val cleared = credentialStore.clearProviderKey(pid)
        return JSONObject()
            .put("ok", cleared)
            .put("providerId", pid)
            .put("providers", credentialStore.getAllProviderMetadataJson())
            .toString()
    }

    @JavascriptInterface
    fun getProviderStatuses(): String {
        return JSONObject()
            .put("ok", true)
            .put("storage", "android_keystore")
            .put("providers", credentialStore.getAllProviderMetadataJson())
            .toString()
    }

    @JavascriptInterface
    fun testProviderConnection(providerId: String?, model: String?): String {
        val pid = providerId?.trim()?.lowercase().orEmpty()
        if (pid !in KeystoreCredentialStore.SUPPORTED_PROVIDERS) {
            return errorJson("INVALID_PROVIDER", "Unsupported provider: $pid")
        }
        val read = credentialStore.readProviderKey(pid)
        if (read !is KeystoreCredentialStore.ReadResult.Present) {
            val code = if (read is KeystoreCredentialStore.ReadResult.Corrupted) "KEY_CORRUPTED" else "MISSING_KEY"
            val msg = if (read is KeystoreCredentialStore.ReadResult.Corrupted) read.reason else "No API key stored for $pid."
            return errorJson(code, msg)
        }
        val requestId = UUID.randomUUID().toString().take(12)
        ioExecutor.execute {
            val res = nativeProviderClient.testConnection(pid, read.apiKey, model)
            credentialStore.recordProviderProbe(pid, res.ok, res.latencyMs, if (res.ok) null else res.message)
            emitEvent(
                "onProviderTestResult",
                JSONObject()
                    .put("requestId", requestId)
                    .put("ok", res.ok)
                    .put("providerId", pid)
                    .put("model", res.model)
                    .put("latencyMs", res.latencyMs)
                    .put("code", res.code)
                    .put("message", res.message)
                    .put("providers", credentialStore.getAllProviderMetadataJson())
            )
        }
        return JSONObject().put("ok", true).put("pending", true).put("requestId", requestId).toString()
    }

    @JavascriptInterface
    fun sendMultiBrainChat(requestId: String?, payloadJson: String?): String {
        val reqId = requestId?.trim().orEmpty()
        if (!reqId.matches(ACTION_ID_PATTERN)) {
            return errorJson("INVALID_REQUEST_ID", "Invalid chat request ID.")
        }
        val parsed = try {
            JSONObject(payloadJson.orEmpty())
        } catch (_: Exception) {
            return errorJson("INVALID_PAYLOAD", "Malformed multi-brain chat payload.")
        }
        val message = parsed.optString("message").trim()
        if (message.isEmpty() || message.length > 4000) {
            return errorJson("INVALID_MESSAGE", "Message must be between 1 and 4000 characters.")
        }
        val systemPrompt = parsed.optString("systemPrompt")
        val priorityArr = parsed.optJSONArray("priority")
        val order = mutableListOf<String>()
        if (priorityArr != null) {
            for (i in 0 until priorityArr.length()) {
                val p = priorityArr.optString(i).trim().lowercase()
                if (p in KeystoreCredentialStore.SUPPORTED_PROVIDERS && p !in order) order.add(p)
            }
        }
        if (order.isEmpty()) {
            order.add("gemini")
        }
        val histList = mutableListOf<Pair<String, String>>()
        val histArr = parsed.optJSONArray("history")
        if (histArr != null) {
            for (i in 0 until histArr.length()) {
                val item = histArr.optJSONObject(i) ?: continue
                val role = if (item.optBoolean("isUser", false) || item.optString("role") == "user") "user" else "assistant"
                val text = item.optString("text").trim()
                if (text.isNotEmpty()) histList.add(Pair(role, text))
            }
        }
        histList.add(Pair("user", message))

        val modelOverrides = parsed.optJSONObject("models")
        ioExecutor.execute {
            val errors = mutableListOf<String>()
            for (pid in order) {
                val read = credentialStore.readProviderKey(pid)
                if (read !is KeystoreCredentialStore.ReadResult.Present) continue
                val overrideModel = modelOverrides?.optString(pid)?.takeIf { it.isNotBlank() }
                val res = nativeProviderClient.chat(pid, read.apiKey, overrideModel, systemPrompt, histList)
                if (res.ok && res.text.isNotBlank()) {
                    emitEvent(
                        "onNativeChatResult",
                        JSONObject()
                            .put("requestId", reqId)
                            .put("ok", true)
                            .put("providerId", pid)
                            .put("model", res.model)
                            .put("latencyMs", res.latencyMs)
                            .put("text", res.text)
                    )
                    return@execute
                }
                errors.add("$pid: ${res.message}")
            }
            emitEvent(
                "onNativeChatResult",
                JSONObject()
                    .put("requestId", reqId)
                    .put("ok", false)
                    .put("code", if (errors.isEmpty()) "NO_PROVIDER_CONFIGURED" else "ALL_PROVIDERS_FAILED")
                    .put(
                        "message",
                        if (errors.isEmpty()) "Please configure your Gemini API key in Settings."
                        else errors.joinToString(" | ").take(300)
                    )
            )
        }
        return JSONObject().put("ok", true).put("pending", true).put("requestId", reqId).toString()
    }

    @JavascriptInterface
    fun mintLiveToken(): String {
        val read = credentialStore.readApiKey()
        if (read !is KeystoreCredentialStore.ReadResult.Present) {
            val code = if (read is KeystoreCredentialStore.ReadResult.Corrupted) "KEY_CORRUPTED" else "KEY_MISSING"
            val msg = if (read is KeystoreCredentialStore.ReadResult.Corrupted) read.reason else "Configure a Gemini API key first."
            return errorJson(code, msg)
        }
        val requestId = UUID.randomUUID().toString().take(12)
        ioExecutor.execute {
            try {
                val token = geminiAccess.createLiveToken(read.apiKey, null)
                emitEvent(
                    "onLiveToken",
                    JSONObject()
                        .put("requestId", requestId)
                        .put("ok", true)
                        .put("token", token)
                )
            } catch (e: GeminiAccess.Failure) {
                credentialStore.recordProviderError(e.code, clearVerification = e.status == 401 || e.status == 403)
                emitEvent(
                    "onLiveToken",
                    JSONObject()
                        .put("requestId", requestId)
                        .put("ok", false)
                        .put("code", e.code)
                        .put("message", e.message ?: "Failed to mint Live API token.")
                )
            } catch (e: Exception) {
                emitEvent(
                    "onLiveToken",
                    JSONObject()
                        .put("requestId", requestId)
                        .put("ok", false)
                        .put("code", "TOKEN_MINT_ERROR")
                        .put("message", e.message ?: "Could not mint Live API token.")
                )
            }
        }
        return JSONObject().put("ok", true).put("pending", true).put("requestId", requestId).toString()
    }

    @JavascriptInterface
    fun sendNativeChat(requestId: String?, payloadJson: String?): String {
        val reqId = requestId?.trim().orEmpty()
        if (!reqId.matches(ACTION_ID_PATTERN)) {
            return errorJson("INVALID_REQUEST_ID", "Invalid chat request ID.")
        }
        val raw = payloadJson.orEmpty()
        if (raw.isBlank() || raw.length > MAX_SYNC_BYTES) {
            return errorJson("INVALID_PAYLOAD", "Chat payload missing or too large.")
        }
        val parsed = try {
            JSONObject(raw)
        } catch (_: Exception) {
            return errorJson("INVALID_PAYLOAD", "Malformed chat request JSON.")
        }
        val message = parsed.optString("message").trim()
        if (message.isEmpty() || message.length > 4000) {
            return errorJson("INVALID_MESSAGE", "Message must be between 1 and 4000 characters.")
        }
        val read = credentialStore.readApiKey()
        if (read !is KeystoreCredentialStore.ReadResult.Present) {
            val code = if (read is KeystoreCredentialStore.ReadResult.Corrupted) "KEY_CORRUPTED" else "KEY_MISSING"
            val msg = if (read is KeystoreCredentialStore.ReadResult.Corrupted) {
                read.reason
            } else {
                "Please configure your Gemini API key in Settings."
            }
            return errorJson(code, msg)
        }
        val model = parsed.optString("model").trim().ifEmpty { credentialStore.getBrainModel() }
        val systemPrompt = parsed.optString("systemPrompt")
        val history = parsed.optJSONArray("history")

        ioExecutor.execute {
            try {
                val reply = geminiAccess.sendChat(
                    read.apiKey,
                    model,
                    systemPrompt,
                    history,
                    message,
                    null
                )
                emitEvent(
                    "onNativeChatResult",
                    JSONObject()
                        .put("requestId", reqId)
                        .put("ok", true)
                        .put("text", reply)
                )
            } catch (e: GeminiAccess.Failure) {
                credentialStore.recordProviderError(
                    e.code,
                    clearVerification = e.status == 401 || e.status == 403
                )
                emitEvent(
                    "onNativeChatResult",
                    JSONObject()
                        .put("requestId", reqId)
                        .put("ok", false)
                        .put("code", e.code)
                        .put("message", e.message ?: "Gemini request failed.")
                )
            } catch (e: Exception) {
                emitEvent(
                    "onNativeChatResult",
                    JSONObject()
                        .put("requestId", reqId)
                        .put("ok", false)
                        .put("code", "NETWORK_ERROR")
                        .put("message", e.message ?: "Could not reach Gemini.")
                )
            }
        }
        return JSONObject().put("ok", true).put("pending", true).put("requestId", reqId).toString()
    }

    @JavascriptInterface
    fun mobileAction(id: String?, name: String?, argsJson: String?): String {
        if (id == null || !id.matches(ACTION_ID_PATTERN)) {
            return errorJson("INVALID_ACTION_ID", "Action ID must match [A-Za-z0-9-]{1,80}.")
        }
        if (name != "mobile_action") {
            return errorJson("UNSUPPORTED_TOOL", "Only registered mobile_action tools are allowed.")
        }
        val payload = argsJson ?: "{}"
        if (payload.length > MAX_ARGS_BYTES) {
            return errorJson("PAYLOAD_TOO_LARGE", "Action payload exceeds maximum size.")
        }
        activity.runOnUiThread {
            mobileActions.execute(id, name, payload)
        }
        return JSONObject().put("ok", true).put("accepted", true).put("id", id).toString()
    }

    @JavascriptInterface
    fun cancelMobileAction(id: String?): String {
        if (id == null || !id.matches(ACTION_ID_PATTERN)) {
            return errorJson("INVALID_ACTION_ID", "Invalid action ID.")
        }
        activity.runOnUiThread {
            mobileActions.cancel(id)
        }
        return JSONObject().put("ok", true).toString()
    }

    @JavascriptInterface
    fun startLiveSession(): String {
        activity.runOnUiThread {
            onStartLiveSession(null)
        }
        return JSONObject().put("ok", true).put("requested", true).toString()
    }

    @JavascriptInterface
    fun stopLiveSession(): String {
        activity.runOnUiThread {
            onStopLiveSession()
        }
        return JSONObject().put("ok", true).toString()
    }

    @JavascriptInterface
    fun startNativeVoicePipeline(configJson: String?): String {
        val parsed = try {
            if (configJson.isNullOrBlank()) JSONObject() else JSONObject(configJson)
        } catch (_: Exception) {
            return errorJson("INVALID_CONFIG", "Malformed voice pipeline configuration JSON.")
        }
        val config = LiveSessionConfig(
            modelId = parsed.optString("modelId")
                .ifBlank { credentialStore.getLiveModel() }
                .take(120),
            voiceName = parsed.optString("voiceName").ifBlank { "Leda" }.take(32),
            voiceStyle = parsed.optString("voiceStyle").ifBlank { "vtuber" }.take(24),
            userName = parsed.optString("userName").ifBlank { "Friend" }.take(40),
            personality = parsed.optString("personality").ifBlank { "gf" }.take(24)
        )
        activity.runOnUiThread {
            onStartLiveSession(config)
        }
        return JSONObject().put("ok", true).put("requested", true).toString()
    }

    @JavascriptInterface
    fun stopNativeVoicePipeline(): String {
        activity.runOnUiThread {
            onStopLiveSession()
        }
        return JSONObject().put("ok", true).toString()
    }

    @JavascriptInterface
    fun setNativeVoiceMuted(muted: Boolean): String {
        voiceOrchestrator.setMuted(muted)
        return JSONObject().put("ok", true).put("muted", muted).toString()
    }

    @JavascriptInterface
    fun sendNativeVoiceText(text: String?): String {
        val clean = text?.trim().orEmpty()
        if (clean.isEmpty() || clean.length > 2000) {
            return errorJson("INVALID_TEXT", "Voice text must be between 1 and 2000 characters.")
        }
        val accepted = voiceOrchestrator.sendText(clean)
        if (!accepted) {
            return errorJson("LIVE_NOT_CONNECTED", "Native Live Voice is not connected yet.")
        }
        return JSONObject().put("ok", true).toString()
    }

    @JavascriptInterface
    fun interruptNativeVoice(): String {
        ttsSpeaker.stop()
        voiceOrchestrator.interrupt()
        return JSONObject().put("ok", true).toString()
    }

    @JavascriptInterface
    fun speakNativeText(text: String?, language: String?, speechRate: Double): String {
        val clean = text?.trim().orEmpty()
        if (clean.isEmpty()) {
            return errorJson("INVALID_TEXT", "Speech text cannot be empty.")
        }
        val safeLang = language?.trim().orEmpty().ifEmpty { "hinglish" }.take(16)
        val rate = if (speechRate.isFinite()) speechRate.toFloat() else 1.0f
        val queued = ttsSpeaker.speak(clean, safeLang, rate)
        return JSONObject().put("ok", queued).toString()
    }

    @JavascriptInterface
    fun stopNativeSpeech(): String {
        ttsSpeaker.stop()
        return JSONObject().put("ok", true).toString()
    }

    @JavascriptInterface
    fun getGeminiConfig(): String {
        return JSONObject()
            .put("ok", true)
            .put("brainModel", credentialStore.getBrainModel())
            .put("liveModel", credentialStore.getLiveModel())
            .put("configured", credentialStore.metadata(credentialStore.getBrainModel()).isConfigured)
            .toString()
    }

    @JavascriptInterface
    fun saveGeminiConfig(brainModel: String?, liveModel: String?): String {
        val ok = credentialStore.saveModelPreferences(
            brainModel.orEmpty(),
            liveModel.orEmpty()
        )
        return JSONObject()
            .put("ok", ok)
            .put("brainModel", credentialStore.getBrainModel())
            .put("liveModel", credentialStore.getLiveModel())
            .toString()
    }

    @JavascriptInterface
    fun listGeminiModels(): String {
        val key = (credentialStore.readApiKey() as? KeystoreCredentialStore.ReadResult.Present)?.apiKey
        return geminiAccess.listModels(key, null).toString()
    }

    @JavascriptInterface
    fun getVoiceDiagnostics(): String {
        val diag = voiceOrchestrator.getDiagnosticsJson()
        val tts = ttsSpeaker.getStatusJson()
        return diag
            .put("micPermission", if (hasPermission(Manifest.permission.RECORD_AUDIO)) "granted" else "denied")
            .put("ttsStatus", if (tts.optBoolean("initialized", false)) "ready" else if (tts.optString("lastError").isNotEmpty()) "error" else "initializing")
            .put("ttsVoice", tts.optString("voice"))
            .toString()
    }

    @JavascriptInterface
    fun testSpeaker(): String = voiceOrchestrator.runSpeakerSelfTest().toString()

    @JavascriptInterface
    fun testMicrophone(durationMs: Int): String =
        voiceOrchestrator.runMicSelfTest(durationMs.toLong().coerceIn(300L, 2500L)).toString()

    @JavascriptInterface
    fun testWelcomeVoice(text: String?): String {
        val greeting = text?.trim().orEmpty().ifEmpty { "Welcome sir, how can I help you?" }
        val ok = ttsSpeaker.speak(greeting, "en", 0.94f, preferMale = true)
        return JSONObject()
            .put("ok", ok)
            .put("message", if (ok) "Queued offline welcome greeting." else "Offline TTS engine unavailable.")
            .toString()
    }

    @JavascriptInterface
    fun restartVoiceEngine(): String {
        val ok = voiceOrchestrator.restart()
        return JSONObject()
            .put("ok", ok)
            .put("message", if (ok) "Voice engine restarted." else "Could not restart voice engine.")
            .toString()
    }

    @JavascriptInterface
    fun reconnectGeminiLive(): String {
        val ok = voiceOrchestrator.reconnectLive()
        return JSONObject()
            .put("ok", ok)
            .put("message", if (ok) "Gemini Live reconnect requested." else "Could not reconnect Gemini Live.")
            .toString()
    }

    @JavascriptInterface
    fun startSpeechFallback(languageTag: String?): String {
        // Strictly mutually exclusive with AudioRecord capture.
        if (voiceOrchestrator.isSessionActive) {
            voiceOrchestrator.stop()
        }
        val ok = speechFallback.start(languageTag?.trim().orEmpty().ifEmpty { "en-IN" })
        return JSONObject().put("ok", ok).toString()
    }

    @JavascriptInterface
    fun stopSpeechFallback(): String {
        speechFallback.stop()
        return JSONObject().put("ok", true).toString()
    }

    @JavascriptInterface
    fun getGeminiConfig(): String {
        return JSONObject()
            .put("ok", true)
            .put("brainModel", credentialStore.getBrainModel())
            .put("liveModel", credentialStore.getLiveModel())
            .put("configured", credentialStore.metadata(credentialStore.getBrainModel()).isConfigured)
            .toString()
    }

    @JavascriptInterface
    fun saveGeminiConfig(brainModel: String?, liveModel: String?): String {
        val ok = credentialStore.saveModelPreferences(
            brainModel.orEmpty(),
            liveModel.orEmpty()
        )
        return JSONObject()
            .put("ok", ok)
            .put("brainModel", credentialStore.getBrainModel())
            .put("liveModel", credentialStore.getLiveModel())
            .toString()
    }

    @JavascriptInterface
    fun listGeminiModels(): String {
        val key = (credentialStore.readApiKey() as? KeystoreCredentialStore.ReadResult.Present)?.apiKey
        return geminiAccess.listModels(key, null).toString()
    }

    @JavascriptInterface
    fun getVoiceDiagnostics(): String {
        val diag = voiceOrchestrator.getDiagnosticsJson()
        val tts = ttsSpeaker.getStatusJson()
        return diag
            .put("micPermission", if (hasPermission(Manifest.permission.RECORD_AUDIO)) "granted" else "denied")
            .put("ttsStatus", if (tts.optBoolean("initialized", false)) "ready" else if (tts.optString("lastError").isNotEmpty()) "error" else "initializing")
            .put("ttsVoice", tts.optString("voice"))
            .toString()
    }

    @JavascriptInterface
    fun testSpeaker(): String = voiceOrchestrator.runSpeakerSelfTest().toString()

    @JavascriptInterface
    fun testMicrophone(durationMs: Int): String =
        voiceOrchestrator.runMicSelfTest(durationMs.toLong().coerceIn(300L, 2500L)).toString()

    @JavascriptInterface
    fun testWelcomeVoice(text: String?): String {
        val greeting = text?.trim().orEmpty().ifEmpty { "Welcome sir, how can I help you?" }
        val ok = ttsSpeaker.speak(greeting, "en", 0.94f, preferMale = true)
        return JSONObject()
            .put("ok", ok)
            .put("message", if (ok) "Queued offline welcome greeting." else "Offline TTS engine unavailable.")
            .toString()
    }

    @JavascriptInterface
    fun restartVoiceEngine(): String {
        val ok = voiceOrchestrator.restart()
        return JSONObject()
            .put("ok", ok)
            .put("message", if (ok) "Voice engine restarted." else "Could not restart voice engine.")
            .toString()
    }

    @JavascriptInterface
    fun reconnectGeminiLive(): String {
        val ok = voiceOrchestrator.reconnectLive()
        return JSONObject()
            .put("ok", ok)
            .put("message", if (ok) "Gemini Live reconnect requested." else "Could not reconnect Gemini Live.")
            .toString()
    }

    @JavascriptInterface
    fun startSpeechFallback(languageTag: String?): String {
        // Strictly mutually exclusive with AudioRecord capture.
        if (voiceOrchestrator.isSessionActive) {
            voiceOrchestrator.stop()
        }
        val ok = speechFallback.start(languageTag?.trim().orEmpty().ifEmpty { "en-IN" })
        return JSONObject().put("ok", ok).toString()
    }

    @JavascriptInterface
    fun stopSpeechFallback(): String {
        speechFallback.stop()
        return JSONObject().put("ok", true).toString()
    }

    @JavascriptInterface
    fun parseOfflineCommand(text: String?): String {
        val parsed = commandParser.parse(text.orEmpty())
            ?: return JSONObject().put("ok", true).put("matched", false).toString()
        val paramsJson = JSONObject()
        for ((k, v) in parsed.params) {
            paramsJson.put(k, v)
        }
        return JSONObject()
            .put("ok", true)
            .put("matched", true)
            .put("type", parsed.type)
            .put("params", paramsJson)
            .put("requiresConfirmation", parsed.requiresConfirmation)
            .toString()
    }

    @JavascriptInterface
    fun executeParsedCommand(id: String?, text: String?): String {
        if (id == null || !id.matches(ACTION_ID_PATTERN)) {
            return errorJson("INVALID_ACTION_ID", "Action ID must match [A-Za-z0-9-]{1,80}.")
        }
        val parsed = commandParser.parse(text.orEmpty())
            ?: return errorJson("NO_MATCH", "No offline Android command matched.")
        val result = deviceControlExecutor.executeCommand(id, parsed)
        return JSONObject().put("ok", true).put("result", result).toString()
    }

    @JavascriptInterface
    fun listNativeMemories(): String {
        val arr = JSONArray()
        for (entry in memoryDatabase.getAllMemories()) {
            arr.put(entry.toJson())
        }
        return JSONObject().put("ok", true).put("memories", arr).toString()
    }

    @JavascriptInterface
    fun upsertNativeMemory(key: String?, value: String?, category: String?, source: String?): String {
        return try {
            val saved = memoryDatabase.upsertMemory(
                keyRaw = key.orEmpty(),
                valueRaw = value.orEmpty(),
                categoryRaw = category,
                sourceRaw = source
            )
            JSONObject().put("ok", true).put("entry", saved.toJson()).toString()
        } catch (e: IllegalArgumentException) {
            errorJson("INVALID_MEMORY", e.message ?: "Memory key and value are required.")
        }
    }

    @JavascriptInterface
    fun deleteNativeMemory(id: String?): String {
        val clean = id?.trim().orEmpty()
        if (clean.isEmpty() || clean.length > 80) {
            return errorJson("INVALID_MEMORY_ID", "Invalid memory ID.")
        }
        val deleted = memoryDatabase.deleteMemory(clean)
        return JSONObject().put("ok", true).put("deleted", deleted).toString()
    }

    @JavascriptInterface
    fun clearNativeMemories(): String {
        activity.runOnUiThread {
            AlertDialog.Builder(activity)
                .setTitle("Clear all saved MOSHI memories?")
                .setMessage("This will erase all locally stored memories from Android SQLite storage.")
                .setPositiveButton("Delete All") { _, _ ->
                    val count = memoryDatabase.clearAllMemories()
                    emitEvent(
                        "onMemoriesCleared",
                        JSONObject().put("ok", true).put("deletedCount", count)
                    )
                }
                .setNegativeButton("Cancel") { _, _ ->
                    emitEvent(
                        "onMemoriesCleared",
                        JSONObject().put("ok", false).put("cancelled", true)
                    )
                }
                .show()
        }
        return JSONObject().put("ok", true).put("pendingConfirmation", true).toString()
    }

    @JavascriptInterface
    fun syncMemoriesFromWeb(rawJson: String?): String {
        val payload = rawJson.orEmpty()
        if (payload.length > MAX_SYNC_BYTES) {
            return errorJson("PAYLOAD_TOO_LARGE", "Memory sync payload exceeds limit.")
        }
        val imported = memoryDatabase.replaceFromJsonArray(payload)
        return JSONObject().put("ok", true).put("syncedCount", imported).toString()
    }

    @JavascriptInterface
    fun saveMoshiPrefsNative(rawJson: String?): String {
        val payload = rawJson.orEmpty()
        if (payload.isBlank() || payload.length > MAX_SYNC_BYTES) {
            return errorJson("INVALID_PREFS", "Preferences JSON invalid or too large.")
        }
        return try {
            JSONObject(payload) // Validate JSON syntax before persisting
            memoryDatabase.saveMoshiPrefsJson(payload)
            JSONObject().put("ok", true).toString()
        } catch (_: Exception) {
            errorJson("INVALID_PREFS", "Malformed moshi_prefs JSON.")
        }
    }

    @JavascriptInterface
    fun loadMoshiPrefsNative(): String {
        val raw = memoryDatabase.loadMoshiPrefsJson()
        return JSONObject()
            .put("ok", true)
            .put("hasPrefs", raw != null)
            .put("prefsJson", raw ?: JSONObject.NULL)
            .toString()
    }

    @JavascriptInterface
    fun requestCharacterImport(): String {
        activity.runOnUiThread {
            onRequestCharacterPicker()
        }
        return JSONObject().put("ok", true).put("pickerLaunched", true).toString()
    }

    @JavascriptInterface
    fun listImportedCharacters(): String {
        val arr = JSONArray()
        for (item in characterModelManager.listModels()) {
            arr.put(
                item.toJson()
                    .put("statusMessage", characterModelManager.describeStatus(item))
            )
        }
        return JSONObject().put("ok", true).put("models", arr).toString()
    }

    @JavascriptInterface
    fun deleteImportedCharacter(id: String?): String {
        if (id == null || !id.matches(MODEL_ID_PATTERN)) {
            return errorJson("INVALID_MODEL_ID", "Invalid character model ID.")
        }
        val deleted = characterModelManager.deleteModel(id)
        return JSONObject().put("ok", deleted).toString()
    }

    @JavascriptInterface
    fun openAppSettings(): String {
        activity.runOnUiThread {
            val intent = Intent(
                Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                Uri.fromParts("package", activity.packageName, null)
            )
            activity.startActivity(intent)
        }
        return JSONObject().put("ok", true).toString()
    }

    @JavascriptInterface
    fun openOverlaySettings(): String {
        activity.runOnUiThread {
            val intent = Intent(
                Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                Uri.parse("package:${activity.packageName}")
            )
            activity.startActivity(intent)
        }
        return JSONObject().put("ok", true).toString()
    }

    @JavascriptInterface
    fun openBatterySettings(): String {
        activity.runOnUiThread {
            val intent = Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)
            try {
                activity.startActivity(intent)
            } catch (_: Exception) {
                activity.startActivity(
                    Intent(
                        Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                        Uri.fromParts("package", activity.packageName, null)
                    )
                )
            }
        }
        return JSONObject().put("ok", true).toString()
    }

    @JavascriptInterface
    fun openAccessibilitySettings(): String {
        activity.runOnUiThread {
            val intent = Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS)
            try {
                activity.startActivity(intent)
            } catch (_: Exception) {
                activity.startActivity(
                    Intent(
                        Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                        Uri.fromParts("package", activity.packageName, null)
                    )
                )
            }
        }
        return JSONObject().put("ok", true).toString()
    }

    @JavascriptInterface
    fun getScreenContext(): String {
        if (!MoshiAccessibilityService.isRunning()) {
            val msg = if (MoshiAccessibilityService.isEnabled(activity)) {
                "MOSHI Device Control is ON in Settings, but Android paused it. Toggle it OFF and back ON in Settings -> Accessibility."
            } else {
                "Enable 'MOSHI Device Control' in Settings -> Accessibility first."
            }
            return errorJson("PERMISSION_REQUIRED", msg)
        }
        return MoshiAccessibilityService.readScreenContext().toString()
    }

    @JavascriptInterface
    fun startAutonomousTask(goal: String?): String = screenAgent.start(goal.orEmpty()).toString()

    @JavascriptInterface
    fun stopAutonomousTask(): String = screenAgent.stop().toString()

    @JavascriptInterface
    fun confirmAutonomousStep(approved: Boolean): String = screenAgent.confirmStep(approved).toString()

    @JavascriptInterface
    fun getAutonomousTaskState(): String = screenAgent.getStateJson().toString()

    fun emitEvent(eventName: String, payload: JSONObject) {
        if (!eventName.matches(EVENT_NAME_PATTERN)) return
        activity.runOnUiThread {
            val view = webViewProvider() ?: return@runOnUiThread
            if (!MoshiWebViewHost.isTrustedAppUrl(view.url)) return@runOnUiThread
            val script = "window.MoshiEvents && window.MoshiEvents['$eventName'] && window.MoshiEvents['$eventName'](${payload});"
            view.evaluateJavascript(script, null)
        }
    }

    fun shutdown() {
        speechFallback.stop()
        screenAgent.shutdown()
        ioExecutor.shutdownNow()
    }

    private fun hasPermission(permission: String): Boolean =
        ContextCompat.checkSelfPermission(activity, permission) == PackageManager.PERMISSION_GRANTED

    private fun errorJson(code: String, message: String): String =
        JSONObject()
            .put("ok", false)
            .put("code", code)
            .put("message", message)
            .toString()

    companion object {
        const val BRIDGE_NAME = "MoshiNative"
        private const val MAX_ARGS_BYTES = 8192
        private const val MAX_SYNC_BYTES = 65536
        private val MODEL_PATTERN = Regex("[A-Za-z0-9._-]{1,100}")
        private val ACTION_ID_PATTERN = Regex("[A-Za-z0-9-]{1,80}")
        private val MODEL_ID_PATTERN = Regex("[A-Za-z0-9-]{4,32}")
        private val EVENT_NAME_PATTERN = Regex("[A-Za-z0-9_]{1,48}")
    }
}
