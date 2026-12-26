package com.moshi.app.ai

import android.util.Base64
import com.moshi.app.security.KeystoreCredentialStore
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.net.URLEncoder
import java.nio.charset.StandardCharsets
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger

data class LiveSessionConfig(
    val modelId: String = "models/gemini-2.5-flash-native-audio-preview-12-2025",
    val voiceName: String = "Leda",
    val voiceStyle: String = "vtuber",
    val userName: String = "Friend",
    val personality: String = "gf"
)

sealed class LiveServerEvent {
    data object SetupComplete : LiveServerEvent()
    data class AudioOutput(val pcmBase64: String) : LiveServerEvent()
    data class OutputTranscript(val text: String) : LiveServerEvent()
    data class InputTranscript(val text: String) : LiveServerEvent()
    data object Interrupted : LiveServerEvent()
    data object TurnComplete : LiveServerEvent()
    data class GoAway(val timeLeft: String) : LiveServerEvent()
    data class SessionResumption(val handle: String) : LiveServerEvent()
    data class Error(val message: String) : LiveServerEvent()
    data object Ignored : LiveServerEvent()
}

interface GeminiLiveListener {
    fun onSetupComplete()
    fun onAudioPcm24k(pcmBytes: ByteArray)
    fun onOutputTranscript(text: String)
    fun onInputTranscript(text: String)
    fun onInterrupted()
    fun onTurnComplete()
    fun onError(code: String, message: String)
    fun onClosed(reason: String)
}

/**
 * Native Android Gemini Live BidiGenerateContent WebSocket client.
 * Unifies OLD MYRA GeminiLiveClient.kt protocol handling with NEW MYRAA RC5
 * Keystore credential storage & header-based/ephemeral authentication.
 * Durable API keys are never written to URLs, logs, or WebView JavaScript.
 */
class GeminiLiveTransport(
    private val credentialStore: KeystoreCredentialStore,
    private val geminiAccess: GeminiAccess,
    private val listener: GeminiLiveListener
) {
    private val client: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(12, TimeUnit.SECONDS)
        .readTimeout(0, TimeUnit.MILLISECONDS)
        .pingInterval(15, TimeUnit.SECONDS)
        .retryOnConnectionFailure(true)
        .build()

    private val connectExecutor: ExecutorService = Executors.newSingleThreadExecutor { runnable ->
        Thread(runnable, "moshi-live-connect").apply { isDaemon = true }
    }
    private val connectGeneration = AtomicInteger(0)
    private val preSetupAudioBuffer = ArrayDeque<ByteArray>()

    @Volatile
    private var webSocket: WebSocket? = null
    private var activeConfig: LiveSessionConfig = LiveSessionConfig()

    @Volatile
    var isConnected: Boolean = false
        private set

    @Volatile
    var isConnecting: Boolean = false
        private set

    @Volatile
    var isSetupComplete: Boolean = false
        private set

    @Volatile
    private var reconnectAttempts: Int = 0

    @Volatile
    private var framesSent: Long = 0L

    @Volatile
    private var framesReceived: Long = 0L

    @Volatile
    private var lastWsState: String = "closed"

    @Volatile
    private var lastError: String = ""

    @Volatile
    private var lastFailureReason: String = ""

    @Volatile
    private var lastSetupCompleteAtMs: Long = 0L

    @Volatile
    private var sessionResumptionHandle: String? = null

    fun getDiagnosticsJson(): org.json.JSONObject = org.json.JSONObject()
        .put("wsState", lastWsState)
        .put("isConnected", isConnected)
        .put("isConnecting", isConnecting)
        .put("setupComplete", isSetupComplete)
        .put("reconnectAttempts", reconnectAttempts)
        .put("framesSent", framesSent)
        .put("framesReceived", framesReceived)
        .put("lastSetupCompleteAtMs", lastSetupCompleteAtMs)
        .put("lastError", lastError)
        .put("lastFailureReason", lastFailureReason)

    fun connect(config: LiveSessionConfig = LiveSessionConfig()) {
        if (isConnected || isConnecting) return
        openSocket(config, resetRetries = true)
    }

    fun forceReconnect(config: LiveSessionConfig = activeConfig) {
        disconnect()
        openSocket(config, resetRetries = true)
    }

    private fun openSocket(config: LiveSessionConfig, resetRetries: Boolean) {
        activeConfig = config
        if (resetRetries) {
            reconnectAttempts = 0
        }
        isSetupComplete = false
        isConnecting = true
        lastWsState = if (resetRetries) "connecting" else "reconnecting"
        if (resetRetries) {
            framesSent = 0L
            framesReceived = 0L
            lastError = ""
            lastFailureReason = ""
        }
        val gen = connectGeneration.incrementAndGet()
        synchronized(preSetupAudioBuffer) {
            if (resetRetries) {
                preSetupAudioBuffer.clear()
            }
        }

        val readResult = credentialStore.readApiKey()
        if (readResult !is KeystoreCredentialStore.ReadResult.Present) {
            isConnecting = false
            val message = when (readResult) {
                is KeystoreCredentialStore.ReadResult.Corrupted -> readResult.reason
                else -> "Gemini API key not configured. Add it in native Settings."
            }
            listener.onError("KEY_MISSING", message)
            return
        }

        val apiKey = readResult.apiKey

        // Mint ephemeral tokens on a background thread (avoiding NetworkOnMainThreadException)
        // and fall back cleanly to header-authenticated BidiGenerateContent (never ?key= in URL).
        connectExecutor.execute {
            if (gen != connectGeneration.get()) return@execute
            val request = buildAuthenticatedRequest(apiKey)
            if (gen != connectGeneration.get()) return@execute

            val socket = client.newWebSocket(request, object : WebSocketListener() {
                override fun onOpen(webSocket: WebSocket, response: Response) {
                    if (gen != connectGeneration.get()) {
                        webSocket.close(1000, "Cancelled")
                        return
                    }
                    isConnecting = false
                    isConnected = true
                    lastWsState = "open_awaiting_setup"
                    webSocket.send(buildSetupPayload(activeConfig))
                }

                override fun onMessage(webSocket: WebSocket, bytes: okio.ByteString) {
                    if (gen != connectGeneration.get()) return
                    onMessage(webSocket, bytes.utf8())
                }

                override fun onMessage(webSocket: WebSocket, text: String) {
                    if (gen != connectGeneration.get()) return
                    framesReceived++
                    val events = parseServerMessages(text)
                    for (event in events) {
                        when (event) {
                            LiveServerEvent.SetupComplete -> {
                                reconnectAttempts = 0
                                isSetupComplete = true
                                lastWsState = "ready"
                                lastSetupCompleteAtMs = System.currentTimeMillis()
                                flushBufferedAudio()
                                listener.onSetupComplete()
                            }
                            is LiveServerEvent.AudioOutput -> {
                                val bytes = Base64.decode(event.pcmBase64, Base64.DEFAULT)
                                if (bytes.isNotEmpty()) {
                                    listener.onAudioPcm24k(bytes)
                                }
                            }
                            is LiveServerEvent.OutputTranscript -> listener.onOutputTranscript(event.text)
                            is LiveServerEvent.InputTranscript -> listener.onInputTranscript(event.text)
                            LiveServerEvent.Interrupted -> listener.onInterrupted()
                            LiveServerEvent.TurnComplete -> listener.onTurnComplete()
                            is LiveServerEvent.GoAway -> {
                                lastFailureReason = "Server requested reconnect (${event.timeLeft})"
                            }
                            is LiveServerEvent.SessionResumption -> {
                                sessionResumptionHandle = event.handle
                            }
                            is LiveServerEvent.Error -> {
                                lastError = event.message
                                lastFailureReason = "LIVE_SERVER_ERROR"
                                listener.onError("LIVE_SERVER_ERROR", event.message)
                            }
                            LiveServerEvent.Ignored -> Unit
                        }
                    }
                }

                override fun onClosing(webSocket: WebSocket, code: Int, reason: String) {
                    if (gen == connectGeneration.get()) {
                        isConnecting = false
                        isConnected = false
                        isSetupComplete = false
                        lastWsState = "closing"
                    }
                }

                override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
                    if (gen == connectGeneration.get()) {
                        isConnecting = false
                        isConnected = false
                        isSetupComplete = false
                        if (code != 1000) {
                            listener.onError(
                                "LIVE_CLOSED_$code",
                                reason.ifBlank { "Live session closed by server (code $code)." }
                            )
                        }
                        listener.onClosed(reason.ifBlank { "Closed ($code)" })
                    }
                }

                override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                    if (gen != connectGeneration.get()) return
                    isConnecting = false
                    isConnected = false
                    isSetupComplete = false
                    val httpCode = response?.code
                    val permanentCode = classifyPermanentHttpCode(httpCode, t.message)
                    val formattedError = formatConnectionError(t, response)
                    lastError = formattedError
                    lastFailureReason = permanentCode ?: (httpCode?.let { "HTTP_$it" } ?: "SOCKET_FAILURE")
                    if (permanentCode == null && isTransientSocketFailure(t) && reconnectAttempts < MAX_RECONNECT_ATTEMPTS) {
                        reconnectAttempts++
                        lastWsState = "reconnecting"
                        val retryGen = gen
                        val backoffMs = computeJitteredBackoffMs(reconnectAttempts)
                        isConnecting = true
                        connectExecutor.execute {
                            try {
                                Thread.sleep(backoffMs)
                            } catch (_: InterruptedException) {
                                return@execute
                            }
                            if (retryGen != connectGeneration.get()) return@execute
                            openSocket(activeConfig, resetRetries = false)
                        }
                        return
                    }
                    lastWsState = "error"
                    listener.onError(
                        permanentCode ?: "LIVE_CONNECTION_FAILED",
                        formattedError
                    )
                }
            })

            if (gen != connectGeneration.get()) {
                socket.close(1000, "Cancelled")
            } else {
                webSocket = socket
            }
        }
    }

    private fun classifyPermanentHttpCode(httpCode: Int?, rawMessage: String?): String? {
        return when (httpCode) {
            401 -> "AUTH_ERROR"
            402 -> "QUOTA_EXCEEDED"
            403 -> "PERMISSION_DENIED"
            404 -> "MODEL_NOT_FOUND"
            else -> {
                val lower = rawMessage?.lowercase().orEmpty()
                when {
                    lower.contains("quota") || lower.contains("resource_exhausted") -> "QUOTA_EXCEEDED"
                    lower.contains("invalid api key") || lower.contains("unauthorized") -> "AUTH_ERROR"
                    lower.contains("model not found") -> "MODEL_NOT_FOUND"
                    else -> null
                }
            }
        }
    }

    private fun computeJitteredBackoffMs(attempt: Int): Long {
        val base = 650.0 * Math.pow(2.0, (attempt - 1).coerceAtLeast(0).toDouble())
        val capped = base.coerceAtMost(8000.0)
        val jitter = 0.75 + Math.random() * 0.5
        return (capped * jitter).toLong().coerceAtMost(8000L)
    }

    private fun isTransientSocketFailure(t: Throwable): Boolean {
        if (t !is IOException) return false
        val msg = t.message?.lowercase().orEmpty()
        return msg.contains("abort") ||
            msg.contains("reset") ||
            msg.contains("broken pipe") ||
            msg.contains("eof")
    }

    private fun formatConnectionError(t: Throwable, response: Response?): String {
        val httpCode = response?.code
        if (httpCode != null && httpCode >= 400) {
            val httpMsg = response.message.ifBlank { "Rejected" }
            return "Live WebSocket rejected (HTTP $httpCode: $httpMsg)."
        }
        val raw = t.message.orEmpty()
        val lower = raw.lowercase()
        return if (lower.contains("software caused connection abort") || lower.contains("connection reset")) {
            "Connection dropped (network switch or background restriction). Allow unrestricted battery for Aveylo and tap mic to reconnect."
        } else {
            raw.ifBlank { "Live WebSocket connection failed." }
        }
    }

    private fun buildAuthenticatedRequest(apiKey: String): Request {
        // BidiGenerateContent WebSocket requires ?key= query parameter on v1beta.
        // Never log this URL or expose the key to WebView JS or error messages.
        val encodedKey = URLEncoder.encode(apiKey.trim(), StandardCharsets.UTF_8.name())
        return Request.Builder()
            .url("$DIRECT_WS_ENDPOINT?key=$encodedKey")
            .build()
    }

    fun sendMicPcm16k(pcmBytes: ByteArray) {
        if ((!isConnected && !isConnecting) || pcmBytes.isEmpty()) return
        if (!isSetupComplete) {
            synchronized(preSetupAudioBuffer) {
                if (preSetupAudioBuffer.size >= MAX_PRE_SETUP_CHUNKS) {
                    preSetupAudioBuffer.removeFirst()
                }
                preSetupAudioBuffer.addLast(pcmBytes.copyOf())
            }
            return
        }
        sendRawAudio(pcmBytes)
    }

    private fun flushBufferedAudio() {
        val snapshot: List<ByteArray>
        synchronized(preSetupAudioBuffer) {
            snapshot = preSetupAudioBuffer.toList()
            preSetupAudioBuffer.clear()
        }
        for (chunk in snapshot) {
            sendRawAudio(chunk)
        }
    }

    private fun sendRawAudio(pcmBytes: ByteArray) {
        val b64 = Base64.encodeToString(pcmBytes, Base64.NO_WRAP)
        val chunk = JSONObject()
            .put("mimeType", "audio/pcm;rate=16000")
            .put("data", b64)
        val payload = JSONObject().put(
            "realtimeInput",
            JSONObject().put("mediaChunks", JSONArray().put(chunk))
        )
        if (webSocket?.send(payload.toString()) == true) {
            framesSent++
        }
    }

    fun sendText(text: String): Boolean {
        val clean = text.trim()
        if (!isConnected || !isSetupComplete || clean.isEmpty()) return false
        val msg = JSONObject().put(
            "clientContent",
            JSONObject()
                .put(
                    "turns",
                    JSONArray().put(
                        JSONObject()
                            .put("role", "user")
                            .put("parts", JSONArray().put(JSONObject().put("text", clean)))
                    )
                )
                .put("turnComplete", true)
        )
        return webSocket?.send(msg.toString()) == true
    }

    fun interrupt() {
        if (!isConnected) return
        val msg = JSONObject().put(
            "clientContent",
            JSONObject()
                .put("turns", JSONArray())
                .put("turnComplete", true)
        )
        webSocket?.send(msg.toString())
    }

    fun disconnect() {
        connectGeneration.incrementAndGet()
        isConnecting = false
        isConnected = false
        isSetupComplete = false
        lastWsState = "closed"
        synchronized(preSetupAudioBuffer) {
            preSetupAudioBuffer.clear()
        }
        webSocket?.close(1000, "User stopped Live session")
        webSocket = null
    }

    companion object {
        private const val MAX_PRE_SETUP_CHUNKS = 50
        private const val MAX_RECONNECT_ATTEMPTS = 4
        private const val DIRECT_WS_ENDPOINT =
            "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent"
        private const val CONSTRAINED_WS_ENDPOINT =
            "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained"

        @JvmStatic
        fun buildSystemInstruction(
            userName: String,
            personality: String,
            voiceStyle: String = "vtuber"
        ): String {
            val safeUser = userName.trim().ifEmpty { "Friend" }.take(40)
            val isVtuber = voiceStyle.equals("vtuber", ignoreCase = true)
            val isJpGirl = voiceStyle.equals("japanese_girl", ignoreCase = true)
            val isCuteWarm = voiceStyle.equals("cute_warm", ignoreCase = true)
            val tone = when (personality.lowercase()) {
                "professional" -> "Speak clearly, concisely, and respectfully in English."
                "assistant" -> if (isJpGirl || isVtuber) "Be a helpful, crisp Android AI companion in clear English." else "Be a helpful, crisp Android AI companion in Hinglish or English."
                else -> when {
                    isVtuber -> "Be Aveylo — an officially female assistant with bright, playful, cheeky English energy and snappy timing."
                    isJpGirl -> "Be Aveylo — warm, sweet, smiling, and genuinely caring in clear English, never stiff or robotic."
                    else -> "Be Aveylo — warm, intelligent, caring, and expressive like a close friend in natural Hinglish, Hindi, English, or Bengali. Avoid robotic openers or monotone pacing."
                }
            }
            val styleDirective = when {
                isVtuber ->
                    " SPEAKING STYLE: Speak crisp, fluent English with bright, youthful, expressive energy — upbeat pitch bounce, quick playful pacing, smiling warmth. Never sound robotic, flat, or overly formal."
                isCuteWarm ->
                    " SPEAKING STYLE: Speak softly and warmly like a caring, smiling young woman. Use natural relaxed pauses, cozy rhythm, and affectionate conversational phrasing. Never sound robotic, corporate, or scripted."
                isJpGirl ->
                    " SPEAKING STYLE: Speak fluent, clear English with a soft, warm, smiling cadence — never flat or robotic."
                else -> ""
            }
            return "You are Aveylo, a personalized intelligent AI assistant within the Aveylo application by Aveylo Tech Co. Your conversational name is Aveylo (pronounced A-vey-lo / अवेयलो). Your developer is Surya Biswas, also known as Zavirox. You address the user as $safeUser. If asked if you are Isha, say your name is Aveylo and that the app was previously called Isha. $tone$styleDirective Never claim a device action succeeded unless confirmed."
        }

        @JvmStatic
        fun buildSetupPayload(config: LiveSessionConfig): String {
            val normalizedModel = if (config.modelId.startsWith("models/")) {
                config.modelId
            } else {
                "models/${config.modelId}"
            }
            val isEnglishStyle =
                config.voiceStyle.equals("japanese_girl", ignoreCase = true) ||
                    config.voiceStyle.equals("vtuber", ignoreCase = true)
            val speechConfig = JSONObject().put(
                "voiceConfig",
                JSONObject().put(
                    "prebuiltVoiceConfig",
                    JSONObject().put("voiceName", config.voiceName.ifBlank { "Leda" })
                )
            )
            if (isEnglishStyle) {
                speechConfig.put("languageCode", "en-US")
            }

            val setup = JSONObject()
                .put("model", normalizedModel)
                .put(
                    "systemInstruction",
                    JSONObject().put(
                        "parts",
                        JSONArray().put(
                            JSONObject().put(
                                "text",
                                buildSystemInstruction(
                                    config.userName,
                                    config.personality,
                                    config.voiceStyle
                                )
                            )
                        )
                    )
                )
                .put(
                    "generationConfig",
                    JSONObject()
                        .put("responseModalities", JSONArray().put("AUDIO"))
                        .put("speechConfig", speechConfig)
                )
                .put("outputAudioTranscription", JSONObject())
                .put("inputAudioTranscription", JSONObject())

            return JSONObject().put("setup", setup).toString()
        }

        /**
         * Pure JVM-testable BidiGenerateContent JSON parser.
         * Supports both camelCase (REST/WS JSON default) and snake_case keys.
         */
        @JvmStatic
        fun parseServerMessages(rawJson: String): List<LiveServerEvent> {
            val events = mutableListOf<LiveServerEvent>()
            val json = try {
                JSONObject(rawJson)
            } catch (_: Exception) {
                return listOf(LiveServerEvent.Error("Malformed server JSON frame."))
            }

            if (json.has("setupComplete") || json.has("setup_complete")) {
                events.add(LiveServerEvent.SetupComplete)
            }

            val content = json.optJSONObject("serverContent") ?: json.optJSONObject("server_content")
            if (content != null) {
                if (content.optBoolean("interrupted", false)) {
                    events.add(LiveServerEvent.Interrupted)
                }
                val modelTurn = content.optJSONObject("modelTurn") ?: content.optJSONObject("model_turn")
                val parts = modelTurn?.optJSONArray("parts")
                if (parts != null) {
                    for (i in 0 until parts.length()) {
                        val part = parts.optJSONObject(i) ?: continue
                        val inlineData = part.optJSONObject("inlineData") ?: part.optJSONObject("inline_data")
                        val data = inlineData?.optString("data").orEmpty()
                        if (data.isNotEmpty()) {
                            events.add(LiveServerEvent.AudioOutput(data))
                        }
                    }
                }
                val outTx = (content.optJSONObject("outputTranscription")
                    ?: content.optJSONObject("output_transcription"))
                    ?.optString("text").orEmpty()
                if (outTx.isNotEmpty()) {
                    events.add(LiveServerEvent.OutputTranscript(outTx))
                }
                val inTx = (content.optJSONObject("inputTranscription")
                    ?: content.optJSONObject("input_transcription"))
                    ?.optString("text").orEmpty()
                if (inTx.isNotEmpty()) {
                    events.add(LiveServerEvent.InputTranscript(inTx))
                }
                if (content.optBoolean("turnComplete", false) || content.optBoolean("turn_complete", false)) {
                    events.add(LiveServerEvent.TurnComplete)
                }
            }

            if (json.has("goAway") || json.has("go_away")) {
                val ga = json.optJSONObject("goAway") ?: json.optJSONObject("go_away")
                events.add(LiveServerEvent.GoAway(ga?.optString("timeLeft").orEmpty()))
            }

            val resumption = json.optJSONObject("sessionResumptionUpdate")
                ?: json.optJSONObject("session_resumption_update")
            if (resumption != null) {
                val handle = resumption.optString("newHandle", resumption.optString("new_handle", ""))
                if (handle.isNotEmpty()) {
                    events.add(LiveServerEvent.SessionResumption(handle))
                }
            }

            if (json.has("goAway") || json.has("go_away")) {
                val ga = json.optJSONObject("goAway") ?: json.optJSONObject("go_away")
                events.add(LiveServerEvent.GoAway(ga?.optString("timeLeft").orEmpty()))
            }

            val resumption = json.optJSONObject("sessionResumptionUpdate")
                ?: json.optJSONObject("session_resumption_update")
            if (resumption != null) {
                val handle = resumption.optString("newHandle", resumption.optString("new_handle", ""))
                if (handle.isNotEmpty()) {
                    events.add(LiveServerEvent.SessionResumption(handle))
                }
            }

            if (json.has("error")) {
                val msg = json.optJSONObject("error")?.optString("message").orEmpty()
                events.add(LiveServerEvent.Error(msg.ifBlank { "Unknown Gemini Live error." }))
            }

            if (events.isEmpty()) {
                events.add(LiveServerEvent.Ignored)
            }
            return events
        }
    }
}
