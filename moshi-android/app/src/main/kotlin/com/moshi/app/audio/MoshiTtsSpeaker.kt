package com.moshi.app.audio

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.os.Bundle
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.util.Log
import java.util.Locale
import java.util.UUID

/**
 * Native Android TextToSpeech fallback using USAGE_MEDIA + transient audio focus.
 * Speaks MOSHI's replies aloud whenever REST chat is used (for example when
 * Gemini Live WebSocket is unavailable or mic capture is blocked by another app).
 */
class MoshiTtsSpeaker(context: Context) {
    private val appContext = context.applicationContext
    private val audioManager = appContext.getSystemService(Context.AUDIO_SERVICE) as? AudioManager
    private val mediaAttributes = AudioAttributes.Builder()
        .setUsage(AudioAttributes.USAGE_MEDIA)
        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
        .build()

    @Volatile
    private var tts: TextToSpeech? = null

    @Volatile
    private var initialized = false

    @Volatile
    private var initializing = false

    @Volatile
    private var shutdownRequested = false

    private var audioFocusRequest: AudioFocusRequest? = null
    private var pendingUtterance: PendingUtterance? = null
    private var onTtsEvent: ((event: String, utteranceId: String, error: String?) -> Unit)? = null
    @Volatile
    private var lastError: String = ""
    @Volatile
    private var activeVoiceName: String = ""

    private data class PendingUtterance(
        val text: String,
        val language: String,
        val speechRate: Float,
        val preferMale: Boolean
    )

    fun setEventListener(listener: ((event: String, utteranceId: String, error: String?) -> Unit)?) {
        onTtsEvent = listener
    }

    /**
     * Pre-initializes offline Android TTS during MainActivity.onCreate() so the cold-start
     * greeting ("Welcome sir, how can I help you?") plays reliably without waiting on binding.
     */
    fun warmUp() {
        ensureInitialized()
    }

    fun getStatusJson(): org.json.JSONObject = org.json.JSONObject()
        .put("initialized", initialized)
        .put("initializing", initializing)
        .put("voice", activeVoiceName)
        .put("lastError", lastError)

    fun speak(
        rawText: String,
        language: String = "hinglish",
        speechRate: Float = 1.0f,
        preferMale: Boolean = false
    ): Boolean {
        if (shutdownRequested) return false
        val clean = sanitizeForSpeech(rawText)
        if (clean.isEmpty()) return false

        val clampedRate = speechRate.coerceIn(0.7f, 1.4f)
        val engine = tts
        if (engine == null || !initialized) {
            synchronized(this) {
                pendingUtterance = PendingUtterance(clean, language, clampedRate, preferMale)
            }
            ensureInitialized()
            return true
        }
        return speakNow(engine, clean, language, clampedRate, preferMale)
    }

    fun stop() {
        synchronized(this) {
            pendingUtterance = null
        }
        try {
            tts?.stop()
        } catch (e: Exception) {
            Log.w(TAG, "TTS stop warning: ${e.message}")
        }
        abandonFocus()
    }

    fun shutdown() {
        shutdownRequested = true
        stop()
        val engine = tts
        tts = null
        initialized = false
        initializing = false
        try {
            engine?.shutdown()
        } catch (_: Exception) {
        }
    }

    private fun ensureInitialized() {
        if (initialized || initializing || shutdownRequested) return
        synchronized(this) {
            if (initialized || initializing || shutdownRequested) return
            initializing = true
        }
        try {
            val engine = TextToSpeech(appContext) { status ->
                initializing = false
                if (shutdownRequested) {
                    try {
                        tts?.shutdown()
                    } catch (_: Exception) {
                    }
                    tts = null
                    return@TextToSpeech
                }
                if (status == TextToSpeech.SUCCESS) {
                    val active = tts
                    if (active != null) {
                        configureEngine(active)
                        initialized = true
                        val queued = synchronized(this) {
                            val item = pendingUtterance
                            pendingUtterance = null
                            item
                        }
                        if (queued != null) {
                            speakNow(active, queued.text, queued.language, queued.speechRate, queued.preferMale)
                        }
                    }
                } else {
                    lastError = "TTS init failed (status=$status)"
                    onTtsEvent?.invoke("error", "", lastError)
                    Log.w(TAG, lastError)
                }
            }
            tts = engine
        } catch (e: Exception) {
            initializing = false
            Log.w(TAG, "Failed to start Android TTS: ${e.message}")
        }
    }

    private fun configureEngine(engine: TextToSpeech) {
        try {
            engine.setAudioAttributes(mediaAttributes)
            engine.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                override fun onStart(utteranceId: String?) {
                    onTtsEvent?.invoke("start", utteranceId.orEmpty(), null)
                }

                override fun onDone(utteranceId: String?) {
                    abandonFocus()
                    onTtsEvent?.invoke("done", utteranceId.orEmpty(), null)
                }

                @Deprecated("Deprecated in Java")
                override fun onError(utteranceId: String?) {
                    abandonFocus()
                    lastError = "TTS playback error"
                    onTtsEvent?.invoke("error", utteranceId.orEmpty(), lastError)
                }

                override fun onError(utteranceId: String?, errorCode: Int) {
                    abandonFocus()
                    lastError = "TTS error code=$errorCode"
                    onTtsEvent?.invoke("error", utteranceId.orEmpty(), lastError)
                }

                override fun onStop(utteranceId: String?, interrupted: Boolean) {
                    abandonFocus()
                    onTtsEvent?.invoke("stop", utteranceId.orEmpty(), null)
                }
            })
        } catch (e: Exception) {
            Log.w(TAG, "TTS configure warning: ${e.message}")
        }
    }

    private fun speakNow(
        engine: TextToSpeech,
        cleanText: String,
        language: String,
        speechRate: Float,
        preferMale: Boolean
    ): Boolean {
        return try {
            applyVoiceAndLocale(engine, language, preferMale)
            engine.setPitch(if (preferMale) 0.84f else 1.06f)
            engine.setSpeechRate(if (preferMale) speechRate.coerceIn(0.85f, 1.05f) else speechRate)
            requestFocus()
            val params = Bundle().apply {
                putFloat(TextToSpeech.Engine.KEY_PARAM_VOLUME, 1.0f)
            }
            val utteranceId = "aveylo-${UUID.randomUUID()}"
            val result = engine.speak(cleanText, TextToSpeech.QUEUE_FLUSH, params, utteranceId)
            if (result != TextToSpeech.SUCCESS) {
                abandonFocus()
                lastError = "TTS speak rejected (code=$result)"
                onTtsEvent?.invoke("error", utteranceId, lastError)
                false
            } else {
                true
            }
        } catch (e: Exception) {
            abandonFocus()
            lastError = e.message ?: "TTS speak exception"
            onTtsEvent?.invoke("error", "", lastError)
            Log.w(TAG, "TTS speak warning: ${e.message}")
            false
        }
    }

    private fun applyVoiceAndLocale(engine: TextToSpeech, language: String, preferMale: Boolean) {
        val targetLocale = when (language.lowercase(Locale.ROOT)) {
            "hi" -> Locale("hi", "IN")
            "bn" -> Locale("bn", "IN")
            "en" -> Locale("en", "US")
            else -> Locale("en", "IN")
        }
        try {
            val langResult = engine.setLanguage(targetLocale)
            if (langResult == TextToSpeech.LANG_MISSING_DATA ||
                langResult == TextToSpeech.LANG_NOT_SUPPORTED
            ) {
                engine.setLanguage(Locale.US)
            }
        } catch (_: Exception) {
        }

        // Prefer offline local voice matching requested gender profile.
        try {
            val voices = engine.voices ?: return
            val targetLang = targetLocale.language
            val offlineVoices = voices.filter { !it.isNetworkConnectionRequired }
            val preferred = if (preferMale) {
                offlineVoices.firstOrNull { voice ->
                    val name = voice.name.lowercase(Locale.ROOT)
                    voice.locale.language == "en" &&
                        (name.contains("male") || name.contains("iom") || name.contains("iob") ||
                            name.contains("rjs") || name.contains("tpd") || name.contains("sfb") ||
                            name.contains("-m-") || name.contains("en-us-x-iol") || name.contains("en-gb-x-gbd"))
                } ?: offlineVoices.firstOrNull { it.locale.language == "en" }
            } else {
                offlineVoices.firstOrNull { voice ->
                    val name = voice.name.lowercase(Locale.ROOT)
                    voice.locale.language == targetLang &&
                        (name.contains("female") || name.contains("-f") || name.contains("sfg") ||
                            name.contains("iol") || name.contains("ena") || name.contains("tpf") ||
                            name.contains("hif") || name.contains("hie"))
                }
            }
            if (preferred != null) {
                engine.voice = preferred
                activeVoiceName = preferred.name
            } else {
                activeVoiceName = engine.voice?.name ?: "system-default"
            }
        } catch (_: Exception) {
        }
    }

    private fun requestFocus() {
        val am = audioManager ?: return
        try {
            abandonFocus()
            val req = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
                .setAudioAttributes(mediaAttributes)
                .setAcceptsDelayedFocusGain(false)
                .setOnAudioFocusChangeListener { }
                .build()
            audioFocusRequest = req
            am.requestAudioFocus(req)
        } catch (_: Exception) {
        }
    }

    private fun abandonFocus() {
        val req = audioFocusRequest
        audioFocusRequest = null
        if (req != null) {
            try {
                audioManager?.abandonAudioFocusRequest(req)
            } catch (_: Exception) {
            }
        }
    }

    companion object {
        private const val TAG = "MoshiTtsSpeaker"

        @JvmStatic
        fun sanitizeForSpeech(input: String): String {
            return input
                .replace(Regex("\\[([^\\]]+)]\\([^)]+\\)"), "$1")
                .replace(Regex("`{1,3}[^`]*`{1,3}"), " ")
                .replace(Regex("[*_~#>]"), " ")
                .replace(Regex("\\s+"), " ")
                .trim()
                .take(1500)
        }
    }
}
