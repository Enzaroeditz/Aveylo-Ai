/*
 * CHATGPT VOICE ENGINE FOR MOSHI
 * OpenAI Realtime API connection layer.
 * Not an official OpenAI SDK.
 *
 * Requires a short-lived Realtime client secret
 * generated securely by your backend (POST /api/realtime/client-secret).
 */
package com.moshi.app.voice

import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import okio.ByteString
import org.json.JSONArray
import org.json.JSONObject
import java.net.URLEncoder
import java.nio.charset.StandardCharsets
import java.util.concurrent.TimeUnit

class ChatGPTVoiceEngine(
    private val onEvent: (JSONObject) -> Unit,
    private val onState: (String) -> Unit,
    private val onError: (String) -> Unit
) {
    private val client = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(0, TimeUnit.MILLISECONDS)
        .pingInterval(20, TimeUnit.SECONDS)
        .build()

    @Volatile
    private var socket: WebSocket? = null

    @Volatile
    private var connected = false

    fun isConnected(): Boolean = connected

    fun connect(
        clientSecret: String,
        model: String = DEFAULT_MODEL,
        instructions: String = DEFAULT_INSTRUCTIONS,
        voice: String = DEFAULT_VOICE
    ) {
        val secret = clientSecret.trim()
        if (secret.isBlank()) {
            onError("Missing temporary API credential.")
            return
        }

        val safeModel = model.trim().ifEmpty { DEFAULT_MODEL }
        if (!SAFE_MODEL_PATTERN.matches(safeModel)) {
            onError("Invalid Realtime model identifier.")
            return
        }

        val safeVoice = voice.trim().ifEmpty { DEFAULT_VOICE }
        if (!SAFE_VOICE_PATTERN.matches(safeVoice)) {
            onError("Invalid Realtime voice identifier.")
            return
        }

        val safeInstructions = instructions.trim()
            .ifEmpty { DEFAULT_INSTRUCTIONS }
            .take(MAX_INSTRUCTIONS_CHARS)

        // Close any previous active socket cleanly before opening a new one.
        disconnect()

        val encodedModel = URLEncoder.encode(safeModel, StandardCharsets.UTF_8.name())
        val request = Request.Builder()
            .url("wss://api.openai.com/v1/realtime?model=$encodedModel")
            .header("Authorization", "Bearer $secret")
            .build()

        onState("Connecting to ChatGPT")

        val activeSocket = client.newWebSocket(
            request,
            object : WebSocketListener() {
                override fun onOpen(webSocket: WebSocket, response: Response) {
                    if (socket !== webSocket) return
                    connected = true
                    onState("Connected to ChatGPT")

                    val sessionUpdate = JSONObject()
                        .put("type", "session.update")
                        .put(
                            "session",
                            JSONObject()
                                .put("type", "realtime")
                                .put("instructions", safeInstructions)
                                .put("output_modalities", JSONArray().put("audio"))
                                .put(
                                    "audio",
                                    JSONObject()
                                        .put(
                                            "input",
                                            JSONObject()
                                                .put(
                                                    "format",
                                                    JSONObject()
                                                        .put("type", "audio/pcm")
                                                        .put("rate", PCM_SAMPLE_RATE_HZ)
                                                )
                                                .put(
                                                    "turn_detection",
                                                    JSONObject().put("type", "semantic_vad")
                                                )
                                        )
                                        .put(
                                            "output",
                                            JSONObject()
                                                .put(
                                                    "format",
                                                    JSONObject().put("type", "audio/pcm")
                                                )
                                                .put("voice", safeVoice)
                                        )
                                )
                        )
                    webSocket.send(sessionUpdate.toString())
                }

                override fun onMessage(webSocket: WebSocket, text: String) {
                    if (socket !== webSocket) return
                    dispatchJsonMessage(text)
                }

                override fun onMessage(webSocket: WebSocket, bytes: ByteString) {
                    if (socket !== webSocket) return
                    dispatchJsonMessage(bytes.utf8())
                }

                override fun onClosing(webSocket: WebSocket, code: Int, reason: String) {
                    if (socket !== webSocket) return
                    connected = false
                    onState("Closing: $reason")
                    webSocket.close(code, reason)
                }

                override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
                    if (socket !== webSocket) return
                    connected = false
                    socket = null
                    onState("Disconnected")
                }

                override fun onFailure(
                    webSocket: WebSocket,
                    error: Throwable,
                    response: Response?
                ) {
                    if (socket !== webSocket) return
                    connected = false
                    socket = null
                    val statusSuffix = response?.code?.let { " (HTTP $it)" }.orEmpty()
                    onState("Connection failed")
                    onError(
                        redactToken(
                            (error.message ?: "Realtime connection failed") + statusSuffix,
                            secret
                        )
                    )
                }
            }
        )
        socket = activeSocket
    }

    private fun dispatchJsonMessage(rawText: String) {
        try {
            onEvent(JSONObject(rawText))
        } catch (e: Exception) {
            onError("Invalid server event: ${e.message ?: "Malformed JSON"}")
        }
    }

    fun sendEvent(event: JSONObject): Boolean {
        if (!connected) {
            onError("Not connected to ChatGPT.")
            return false
        }
        return socket?.send(event.toString()) == true
    }

    fun appendInputAudio(base64Pcm24k: String): Boolean {
        if (base64Pcm24k.isBlank()) return false
        return sendEvent(
            JSONObject()
                .put("type", "input_audio_buffer.append")
                .put("audio", base64Pcm24k)
        )
    }

    fun cancelResponse() {
        sendEvent(JSONObject().put("type", "response.cancel"))
    }

    fun disconnect() {
        val current = socket
        socket = null
        connected = false
        current?.close(1000, "MOSHI voice session ended")
    }

    fun release() {
        disconnect()
        client.dispatcher.executorService.shutdown()
        client.connectionPool.evictAll()
    }

    private fun redactToken(message: String, secret: String): String {
        val cleaned = if (secret.length >= 6) message.replace(secret, "[REDACTED]") else message
        return cleaned.replace(Regex("Bearer\\s+[A-Za-z0-9._-]+"), "Bearer [REDACTED]")
    }

    companion object {
        const val DEFAULT_MODEL = "gpt-realtime"
        const val DEFAULT_VOICE = "marin"
        const val DEFAULT_INSTRUCTIONS = "You are ChatGPT, the voice assistant inside MOSHI."
        const val PCM_SAMPLE_RATE_HZ = 24000
        private const val MAX_INSTRUCTIONS_CHARS = 4000
        private val SAFE_MODEL_PATTERN = Regex("^[A-Za-z0-9._-]{1,100}$")
        private val SAFE_VOICE_PATTERN = Regex("^[A-Za-z0-9_-]{1,40}$")
    }
}
