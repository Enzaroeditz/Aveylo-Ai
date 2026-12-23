package com.zavirox.isha.ai

import com.zavirox.isha.personality.IshaLanguage
import com.zavirox.isha.personality.IshaPersonality
import com.zavirox.isha.personality.IshaSpeakingStyle
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.TimeUnit
import kotlin.math.min

/**
 * Full-duplex WebSocket client for Gemini Live API (v1beta BidiGenerateContent).
 * Security: API key must be supplied at runtime from Android Keystore or your backend proxy.
 * Never hardcode API keys in source files.
 */
class IshaLiveClient(
    private val apiKeyProvider: () -> String?,
    private val onSetupComplete: (connectMs: Long) -> Unit,
    private val onAudio24k: (base64Pcm: String, latencyMs: Long?) -> Unit,
    private val onInputTranscript: (String) -> Unit,
    private val onOutputTranscript: (String) -> Unit,
    private val onInterrupted: () -> Unit,
    private val onTurnComplete: () -> Unit,
    private val onError: (code: String, message: String) -> Unit,
    private val onDisconnected: (reason: String) -> Unit
) {
    private val httpClient = OkHttpClient.Builder()
        .readTimeout(0, TimeUnit.MILLISECONDS)
        .pingInterval(20, TimeUnit.SECONDS)
        .build()

    private var ws: WebSocket? = null
    private var connectStartMs = 0L
    private var lastSpeechEndMs = 0L
    private var measuredFirstAudio = false

    @Volatile var isConnected = false
        private set

    fun connect(
        model: String = "gemini-4-live",
        voiceName: String = IshaPersonality.DEFAULT_VOICE,
        language: IshaLanguage = IshaLanguage.HINGLISH,
        style: IshaSpeakingStyle = IshaSpeakingStyle.WARM,
        userName: String = IshaPersonality.DEFAULT_USER_NAME,
        incognito: Boolean = false,
        memories: List<Pair<String, String>> = emptyList()
    ) {
        val key = apiKeyProvider()?.trim()
        if (key.isNullOrEmpty()) {
            onError("MISSING_API_KEY", "Add your Gemini API key securely in Settings (stored in Android Keystore) or connect via backend proxy.")
            return
        }

        disconnect()
        connectStartMs = System.currentTimeMillis()
        val url = "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=$key"
        val request = Request.Builder().url(url).build()

        ws = httpClient.newWebSocket(request, object : WebSocketListener() {
            override fun onOpen(webSocket: WebSocket, response: Response) {
                isConnected = true
                val setupPayload = JSONObject().put(
                    "setup",
                    JSONObject()
                        .put("model", "models/$model")
                        .put(
                            "generationConfig",
                            JSONObject()
                                .put("responseModalities", JSONArray().put("AUDIO"))
                                .put(
                                    "speechConfig",
                                    JSONObject().put(
                                        "voiceConfig",
                                        JSONObject().put(
                                            "prebuiltVoiceConfig",
                                            JSONObject().put("voiceName", voiceName)
                                        )
                                    )
                                )
                        )
                        .put(
                            "systemInstruction",
                            JSONObject().put(
                                "parts",
                                JSONArray().put(
                                    JSONObject().put(
                                        "text",
                                        IshaPersonality.buildSystemPrompt(
                                            userName = userName,
                                            language = language,
                                            style = style,
                                            incognito = incognito,
                                            memories = memories
                                        )
                                    )
                                )
                            )
                        )
                        .put("inputAudioTranscription", JSONObject())
                        .put("outputAudioTranscription", JSONObject())
                )
                webSocket.send(setupPayload.toString())
            }

            override fun onMessage(webSocket: WebSocket, text: String) {
                try {
                    val json = JSONObject(text)
                    if (json.has("setupComplete")) {
                        onSetupComplete(System.currentTimeMillis() - connectStartMs)
                        return
                    }
                    val serverContent = json.optJSONObject("serverContent") ?: return
                    if (serverContent.optBoolean("interrupted", false)) {
                        onInterrupted()
                    }
                    serverContent.optJSONObject("inputTranscription")
                        ?.optString("text")
                        ?.takeIf { it.isNotEmpty() }
                        ?.let(onInputTranscript)

                    serverContent.optJSONObject("outputTranscription")
                        ?.optString("text")
                        ?.takeIf { it.isNotEmpty() }
                        ?.let(onOutputTranscript)

                    val parts = serverContent.optJSONObject("modelTurn")?.optJSONArray("parts")
                    if (parts != null) {
                        for (i in 0 until parts.length()) {
                            val inline = parts.optJSONObject(i)?.optJSONObject("inlineData") ?: continue
                            val data = inline.optString("data")
                            if (data.isNotEmpty()) {
                                val latency = if (!measuredFirstAudio && lastSpeechEndMs > 0L) {
                                    measuredFirstAudio = true
                                    min(15000L, System.currentTimeMillis() - lastSpeechEndMs)
                                } else {
                                    null
                                }
                                onAudio24k(data, latency)
                            }
                        }
                    }

                    if (serverContent.optBoolean("turnComplete", false)) {
                        onTurnComplete()
                    }
                } catch (_: Exception) {
                    // ignore malformed frame
                }
            }

            override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                isConnected = false
                val httpCode = response?.code
                val mappedCode = when (httpCode) {
                    429 -> "RATE_LIMITED"
                    403 -> "PERMISSION_DENIED"
                    402 -> "BILLING_REQUIRED"
                    400 -> "INVALID_REQUEST"
                    404 -> "MODEL_UNAVAILABLE"
                    else -> "NETWORK_ERROR"
                }
                val friendly = when (mappedCode) {
                    "RATE_LIMITED" -> "Quota limit reached (429). Wait a moment and retry."
                    "PERMISSION_DENIED" -> "API key rejected or missing permission (403)."
                    "BILLING_REQUIRED" -> "Billing required on Gemini project (402)."
                    else -> t.message ?: "Live connection interrupted."
                }
                onError(mappedCode, friendly)
                onDisconnected(friendly)
            }

            override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
                isConnected = false
                onDisconnected(reason.ifEmpty { "Session closed" })
            }
        })
    }

    fun sendPcm16k(base64Pcm: String, speechEnd: Boolean) {
        if (!isConnected) return
        if (speechEnd) {
            lastSpeechEndMs = System.currentTimeMillis()
            measuredFirstAudio = false
        }
        val payload = JSONObject().put(
            "realtimeInput",
            JSONObject().put(
                "audio",
                JSONObject()
                    .put("mimeType", "audio/pcm;rate=16000")
                    .put("data", base64Pcm)
            )
        )
        ws?.send(payload.toString())
    }

    fun sendText(text: String) {
        if (!isConnected || text.isBlank()) return
        val payload = JSONObject().put(
            "clientContent",
            JSONObject()
                .put(
                    "turns",
                    JSONArray().put(
                        JSONObject()
                            .put("role", "user")
                            .put("parts", JSONArray().put(JSONObject().put("text", text)))
                    )
                )
                .put("turnComplete", true)
        )
        ws?.send(payload.toString())
    }

    fun disconnect() {
        isConnected = false
        ws?.close(1000, "Ended by user")
        ws = null
    }
}
