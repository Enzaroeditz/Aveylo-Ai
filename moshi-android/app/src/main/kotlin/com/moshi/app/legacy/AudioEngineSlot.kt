package com.moshi.app.legacy

import android.content.Context

/**
 * PHASE D INTEGRATION SLOT — OLD MYRA AudioEngine.kt (com.myra.assistant.ai.AudioEngine)
 *
 * Do NOT implement native AudioRecord/AudioTrack capture in Phase C.
 * In Phase D, OLD MYRA's AudioEngine.kt will be adapted to implement this contract
 * so native 16kHz PCM capture and 24kHz PCM playback run alongside LiveVoiceService
 * without conflicting with WebView getUserMedia.
 */
data class NativeAudioConfig(
    val micSampleRateHz: Int = 16_000,
    val playbackSampleRateHz: Int = 24_000,
    val micBufferBytes: Int = 1024,
    val playbackBufferBytes: Int = 1024
)

interface NativeAudioListener {
    fun onMicPcmChunk(pcm16k: ByteArray)
    fun onAmplitudeChanged(rmsNormalized: Float)
    fun onAudioSessionError(code: String, message: String)
}

interface NativeAudioEngineContract {
    val isReady: Boolean
    val isRecording: Boolean
    val isPlaying: Boolean

    fun start(context: Context, listener: NativeAudioListener): Boolean
    fun stop()
    fun queuePlaybackPcm24k(pcmData: ByteArray)
    fun clearPlaybackQueue()
    fun setMuted(muted: Boolean)
    fun setEchoSuppressed(suppressed: Boolean)
}

/**
 * Phase C stub returning unimplemented status until Phase D integration.
 */
class PendingPhaseDAudioEngineSlot : NativeAudioEngineContract {
    override val isReady: Boolean = false
    override val isRecording: Boolean = false
    override val isPlaying: Boolean = false

    override fun start(context: Context, listener: NativeAudioListener): Boolean {
        listener.onAudioSessionError(
            "PHASE_D_PENDING",
            "Native AudioEngine.kt integration is scheduled for Phase D."
        )
        return false
    }

    override fun stop() = Unit
    override fun queuePlaybackPcm24k(pcmData: ByteArray) = Unit
    override fun clearPlaybackQueue() = Unit
    override fun setMuted(muted: Boolean) = Unit
    override fun setEchoSuppressed(suppressed: Boolean) = Unit
}
