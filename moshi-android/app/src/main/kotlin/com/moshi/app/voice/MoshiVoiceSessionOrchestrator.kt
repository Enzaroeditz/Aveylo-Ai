package com.moshi.app.voice

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import com.moshi.app.ai.GeminiAccess
import com.moshi.app.ai.GeminiLiveListener
import com.moshi.app.ai.GeminiLiveTransport
import com.moshi.app.ai.LiveSessionConfig
import com.moshi.app.audio.NativeAudioEngine
import com.moshi.app.legacy.NativeAudioListener
import com.moshi.app.legacy.VoiceLifecycleCoordinator
import com.moshi.app.security.KeystoreCredentialStore
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicLong

interface VoiceSessionEvents {
    fun onSetupComplete() {}
    fun onAmplitude(rmsNormalized: Float)
    fun onTranscript(speaker: String, text: String)
    fun onTurnComplete()
    fun onSessionError(code: String, message: String)
    fun onSessionStopped()
}

/**
 * Coordinates NativeAudioEngine (16kHz in / 24kHz out), GeminiLiveTransport,
 * network connectivity, and VoiceLifecycleCoordinator in Phase D.
 */
class MoshiVoiceSessionOrchestrator(
    private val context: Context,
    private val credentialStore: KeystoreCredentialStore,
    private val geminiAccess: GeminiAccess,
    private val lifecycleCoordinator: VoiceLifecycleCoordinator,
    private val events: VoiceSessionEvents
) {
    private val audioEngine = NativeAudioEngine()
    private val lastAmplitudeEmitMs = AtomicLong(0L)
    private val echoGuardExecutor = Executors.newSingleThreadScheduledExecutor { r ->
        Thread(r, "moshi-echo-guard").apply { isDaemon = true }
    }
    @Volatile
    private var echoGuardTask: ScheduledFuture<*>? = null
    private var transport: GeminiLiveTransport? = null

    @Volatile
    var isSessionActive: Boolean = false
        private set

    val isSetupComplete: Boolean
        get() = transport?.isSetupComplete == true

    fun start(config: LiveSessionConfig): Boolean {
        if (isSessionActive) return true
        val online = isNetworkAvailable()
        lifecycleCoordinator.update(online = online)
        if (!online) {
            events.onSessionError("OFFLINE", "No active internet connection.")
            return false
        }

        val cred = credentialStore.readApiKey()
        if (cred !is KeystoreCredentialStore.ReadResult.Present) {
            val msg = if (cred is KeystoreCredentialStore.ReadResult.Corrupted) {
                cred.reason
            } else {
                "Gemini API key not configured. Add it in native Settings."
            }
            events.onSessionError("KEY_MISSING", msg)
            return false
        }

        val liveTransport = GeminiLiveTransport(
            credentialStore = credentialStore,
            geminiAccess = geminiAccess,
            listener = object : GeminiLiveListener {
                override fun onSetupComplete() {
                    lifecycleCoordinator.update(
                        online = true,
                        micActive = true,
                        muted = false,
                        thinking = false,
                        speaking = false,
                        sleeping = false
                    )
                    LiveVoiceService.updateStatus("Listening", "Ready — speak a command.")
                    events.onSetupComplete()
                }

                override fun onAudioPcm24k(pcmBytes: ByteArray) {
                    audioEngine.setEchoSuppressed(true)
                    scheduleEchoUnsuppress()
                    lifecycleCoordinator.update(thinking = false, speaking = true)
                    LiveVoiceService.updateStatus("Speaking", null)
                    audioEngine.queuePlaybackPcm24k(pcmBytes)
                }

                override fun onOutputTranscript(text: String) {
                    LiveVoiceService.updateStatus("Speaking", text)
                    events.onTranscript("assistant", text)
                }

                override fun onInputTranscript(text: String) {
                    lifecycleCoordinator.update(thinking = true, speaking = false)
                    LiveVoiceService.updateStatus("Thinking", text)
                    events.onTranscript("user", text)
                }

                override fun onInterrupted() {
                    clearEchoGuard()
                    audioEngine.clearPlaybackQueue()
                    audioEngine.setEchoSuppressed(false)
                    lifecycleCoordinator.update(thinking = false, speaking = false)
                    LiveVoiceService.updateStatus("Listening", "Interrupted — listening.")
                }

                override fun onTurnComplete() {
                    clearEchoGuard()
                    audioEngine.setEchoSuppressed(false)
                    lifecycleCoordinator.update(thinking = false, speaking = false)
                    LiveVoiceService.updateStatus("Listening", null)
                    events.onTurnComplete()
                }

                override fun onError(code: String, message: String) {
                    clearEchoGuard()
                    audioEngine.setEchoSuppressed(false)
                    LiveVoiceService.updateStatus("Error", message)
                    events.onSessionError(code, message)
                    if (code == "KEY_MISSING" || code == "LIVE_CONNECTION_FAILED") {
                        stop()
                    }
                }

                override fun onClosed(reason: String) {
                    stop()
                }
            }
        )

        val audioStarted = audioEngine.start(context, object : NativeAudioListener {
            override fun onMicPcmChunk(pcm16k: ByteArray) {
                liveTransport.sendMicPcm16k(pcm16k)
            }

            override fun onAmplitudeChanged(rmsNormalized: Float) {
                val now = System.currentTimeMillis()
                val prev = lastAmplitudeEmitMs.get()
                if (now - prev >= 33L && lastAmplitudeEmitMs.compareAndSet(prev, now)) {
                    events.onAmplitude(rmsNormalized)
                }
            }

            override fun onAudioSessionError(code: String, message: String) {
                audioEngine.setEchoSuppressed(false)
                LiveVoiceService.updateStatus("Error", message)
                events.onSessionError(code, message)
                if (code == "MIC_SILENCED") {
                    stop()
                }
            }
        })

        if (!audioStarted) {
            liveTransport.disconnect()
            lifecycleCoordinator.update(micActive = false, thinking = false, speaking = false)
            return false
        }

        transport = liveTransport
        isSessionActive = true
        liveTransport.connect(config)
        return true
    }

    fun sendText(text: String): Boolean {
        val activeTransport = transport ?: return false
        if (!activeTransport.isSetupComplete) return false
        val sent = activeTransport.sendText(text)
        if (sent) {
            lifecycleCoordinator.update(thinking = true)
        }
        return sent
    }

    fun interrupt() {
        clearEchoGuard()
        audioEngine.clearPlaybackQueue()
        audioEngine.setEchoSuppressed(false)
        transport?.interrupt()
        lifecycleCoordinator.update(thinking = false, speaking = false)
    }

    fun setMuted(muted: Boolean) {
        audioEngine.setMuted(muted)
        lifecycleCoordinator.update(muted = muted)
    }

    fun stop() {
        clearEchoGuard()
        if (!isSessionActive && transport == null) return
        isSessionActive = false
        transport?.disconnect()
        transport = null
        audioEngine.stop()
        lifecycleCoordinator.update(
            online = isNetworkAvailable(),
            micActive = false,
            thinking = false,
            speaking = false
        )
        events.onSessionStopped()
    }

    private fun scheduleEchoUnsuppress() {
        echoGuardTask?.cancel(false)
        echoGuardTask = echoGuardExecutor.schedule({
            audioEngine.setEchoSuppressed(false)
            lifecycleCoordinator.update(speaking = false)
        }, ECHO_SUPPRESS_TIMEOUT_MS, TimeUnit.MILLISECONDS)
    }

    private fun clearEchoGuard() {
        echoGuardTask?.cancel(false)
        echoGuardTask = null
    }

    fun isNetworkAvailable(): Boolean {
        val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
            ?: return true
        val network: Network = cm.activeNetwork ?: return false
        val caps = cm.getNetworkCapabilities(network) ?: return false
        return caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
    }

    companion object {
        private const val ECHO_SUPPRESS_TIMEOUT_MS = 1800L
    }
}
