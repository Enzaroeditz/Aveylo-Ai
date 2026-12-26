package com.moshi.app.audio

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioRecord
import android.media.AudioTrack
import android.media.MediaRecorder
import android.media.audiofx.AcousticEchoCanceler
import android.media.audiofx.AutomaticGainControl
import android.media.audiofx.NoiseSuppressor
import android.os.Build
import android.util.Log
import androidx.core.content.ContextCompat
import com.moshi.app.legacy.NativeAudioConfig
import com.moshi.app.legacy.NativeAudioEngineContract
import com.moshi.app.legacy.NativeAudioListener
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import java.util.concurrent.ConcurrentLinkedQueue
import kotlin.math.sqrt

/**
 * Phase D implementation of OLD MYRA AudioEngine.kt adapted to NativeAudioEngineContract.
 * Provides 16 kHz mono PCM capture with hardware AEC/NS and 24 kHz mono PCM assistant playback.
 */
class NativeAudioEngine(
    private val config: NativeAudioConfig = NativeAudioConfig()
) : NativeAudioEngineContract {

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val playbackQueue = ConcurrentLinkedQueue<ByteArray>()

    @Volatile
    private var audioRecord: AudioRecord? = null
    @Volatile
    private var audioTrack: AudioTrack? = null
    private var echoCanceler: AcousticEchoCanceler? = null
    private var noiseSuppressor: NoiseSuppressor? = null
    private var autoGainControl: AutomaticGainControl? = null

    private var recordingJob: Job? = null
    private var playbackJob: Job? = null
    private var listener: NativeAudioListener? = null
    private var audioManager: AudioManager? = null
    private var audioFocusRequest: AudioFocusRequest? = null

    @Volatile
    private var recordingActive = false

    @Volatile
    private var playbackActive = false

    @Volatile
    private var muted = false

    @Volatile
    private var echoSuppressed = false

    @Volatile
    private var silencedReported = false

    @Volatile
    private var framesCaptured: Long = 0L

    @Volatile
    private var lastFrameAtMs: Long = 0L

    @Volatile
    private var liveRms: Float = 0f

    @Volatile
    private var sampleRateUsed: Int = 16000

    @Volatile
    private var lastReadCode: Int = 0

    @Volatile
    private var lastMicError: String = ""

    @Volatile
    private var playbackFramesWritten: Long = 0L

    @Volatile
    private var lastPlaybackError: String = ""

    override val isReady: Boolean
        get() = recordingActive && playbackActive

    fun getDiagnosticsJson(): org.json.JSONObject = org.json.JSONObject()
        .put("micCaptureActive", recordingActive)
        .put("audioRms", liveRms.toDouble())
        .put("framesCaptured", framesCaptured)
        .put("lastFrameAtMs", lastFrameAtMs)
        .put("sampleRateUsed", sampleRateUsed)
        .put("lastReadCode", lastReadCode)
        .put("lastMicError", lastMicError)
        .put("speakerStatus", if (playbackActive) "active" else if (lastPlaybackError.isNotEmpty()) "error" else "idle")
        .put("playbackFramesWritten", playbackFramesWritten)
        .put("lastPlaybackError", lastPlaybackError)

    override val isRecording: Boolean
        get() = recordingActive

    override val isPlaying: Boolean
        get() = playbackActive

    override fun start(context: Context, listener: NativeAudioListener): Boolean {
        this.listener = listener
        val hasRecordPermission = ContextCompat.checkSelfPermission(
            context,
            Manifest.permission.RECORD_AUDIO
        ) == PackageManager.PERMISSION_GRANTED

        if (!hasRecordPermission) {
            listener.onAudioSessionError(
                "RECORD_AUDIO_DENIED",
                "Microphone permission is required before starting voice capture."
            )
            return false
        }

        // Release any stale hardware handles before starting a fresh session.
        stop()
        this.listener = listener
        audioManager = context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager
        silencedReported = false
        lastMicError = ""
        lastPlaybackError = ""
        val recOk = startRecording()
        val playOk = startPlayback()
        if (!recOk || !playOk) {
            stop()
            listener.onAudioSessionError(
                "AUDIO_INIT_FAILED",
                "Could not initialize Android audio hardware for 16kHz/24kHz PCM."
            )
            return false
        }
        return true
    }

    override fun stop() {
        stopRecording()
        stopPlayback()
        muted = false
        echoSuppressed = false
        silencedReported = false
        audioManager = null
        listener = null
    }

    override fun queuePlaybackPcm24k(pcmData: ByteArray) {
        if (pcmData.isEmpty()) return
        while (playbackQueue.size >= MAX_PLAYBACK_CHUNKS) {
            playbackQueue.poll()
        }
        playbackQueue.offer(pcmData)
    }

    override fun clearPlaybackQueue() {
        playbackQueue.clear()
        try {
            val track = audioTrack
            if (track != null && track.state == AudioTrack.STATE_INITIALIZED) {
                track.pause()
                track.flush()
                if (playbackActive) {
                    track.play()
                }
            }
        } catch (e: Exception) {
            Log.w(TAG, "clearPlaybackQueue warning: ${e.message}")
        }
    }

    override fun setMuted(muted: Boolean) {
        this.muted = muted
    }

    override fun setEchoSuppressed(suppressed: Boolean) {
        this.echoSuppressed = suppressed
    }

    @SuppressLint("MissingPermission")
    private fun startRecording(): Boolean {
        if (recordingActive) return true

        val candidateRates = intArrayOf(config.micSampleRateHz, 48000, 44100, 8000).distinct()
        var chosenRate = config.micSampleRateHz
        var chosenRecord: AudioRecord? = null
        var chosenBufSize = config.micBufferBytes * 4

        for (rate in candidateRates) {
            val minBuf = AudioRecord.getMinBufferSize(
                rate,
                AudioFormat.CHANNEL_IN_MONO,
                AudioFormat.ENCODING_PCM_16BIT
            )
            if (minBuf <= 0) continue
            val bufSize = minBuf.coerceAtLeast(config.micBufferBytes * 4)
            val ar = createAudioRecord(MediaRecorder.AudioSource.VOICE_RECOGNITION, rate, bufSize)
                ?: createAudioRecord(MediaRecorder.AudioSource.MIC, rate, bufSize)
                ?: createAudioRecord(MediaRecorder.AudioSource.VOICE_COMMUNICATION, rate, bufSize)
            if (ar != null) {
                chosenRate = rate
                chosenRecord = ar
                chosenBufSize = bufSize
                break
            }
        }

        val candidate = chosenRecord ?: run {
            lastMicError = "No AudioRecord source initialized across ${candidateRates.joinToString()}Hz"
            Log.e(TAG, lastMicError)
            return false
        }

        sampleRateUsed = chosenRate
        audioRecord = candidate
        attachHardwareEffects(candidate.audioSessionId)

        return try {
            candidate.startRecording()
            recordingActive = true
            recordingJob = scope.launch {
                val buffer = ByteArray(chosenBufSize.coerceAtMost(8192).coerceAtLeast(config.micBufferBytes))
                var lastSilenceCheckMs = 0L
                var silencedHits = 0
                var consecutiveReadErrors = 0
                while (isActive && recordingActive) {
                    try {
                        if (muted || echoSuppressed) {
                            delay(35)
                            continue
                        }
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                            val now = System.currentTimeMillis()
                            if (now - lastSilenceCheckMs >= 1000L) {
                                lastSilenceCheckMs = now
                                val silenced = try {
                                    audioRecord?.activeRecordingConfiguration?.isClientSilenced == true
                                } catch (_: Exception) {
                                    false
                                }
                                if (silenced) {
                                    silencedHits++
                                    if (silencedHits >= 2 && !silencedReported) {
                                        silencedReported = true
                                        lastMicError = "MIC_SILENCED by another app"
                                        listener?.onAudioSessionError(
                                            "MIC_SILENCED",
                                            "Microphone is blocked by another app (for example Spotify). Force-stop that app and tap mic again."
                                        )
                                    }
                                } else {
                                    silencedHits = 0
                                    silencedReported = false
                                }
                            }
                        }
                        val read = audioRecord?.read(buffer, 0, buffer.size) ?: AudioRecord.ERROR_INVALID_OPERATION
                        lastReadCode = read
                        if (read > 0) {
                            consecutiveReadErrors = 0
                            val rawChunk = buffer.copyOf(read)
                            val chunk16k = if (sampleRateUsed == 16000) {
                                rawChunk
                            } else {
                                resamplePcm16Mono(rawChunk, sampleRateUsed, 16000)
                            }
                            val rms = calculateRmsNormalized(chunk16k)
                            liveRms = rms
                            framesCaptured++
                            lastFrameAtMs = System.currentTimeMillis()
                            listener?.onMicPcmChunk(chunk16k)
                            listener?.onAmplitudeChanged(rms)
                        } else if (read == 0) {
                            delay(10)
                        } else {
                            consecutiveReadErrors++
                            lastMicError = when (read) {
                                AudioRecord.ERROR_DEAD_OBJECT -> "AudioRecord ERROR_DEAD_OBJECT"
                                AudioRecord.ERROR_INVALID_OPERATION -> "AudioRecord ERROR_INVALID_OPERATION"
                                AudioRecord.ERROR_BAD_VALUE -> "AudioRecord ERROR_BAD_VALUE"
                                else -> "AudioRecord read error ($read)"
                            }
                            if (read == AudioRecord.ERROR_DEAD_OBJECT || consecutiveReadErrors >= 12) {
                                listener?.onAudioSessionError("AUDIO_READ_FAILED", lastMicError)
                                break
                            }
                            delay(25)
                        }
                    } catch (e: Exception) {
                        lastMicError = e.message ?: "Audio capture exception"
                        Log.w(TAG, "Audio capture read warning: $lastMicError")
                        delay(80)
                    }
                }
            }
            true
        } catch (e: Exception) {
            lastMicError = e.message ?: "startRecording failed"
            Log.e(TAG, lastMicError)
            stopRecording()
            false
        }
    }

    @SuppressLint("MissingPermission")
    private fun createAudioRecord(source: Int, sampleRate: Int, bufSize: Int): AudioRecord? {
        return try {
            val ar = AudioRecord(
                source,
                sampleRate,
                AudioFormat.CHANNEL_IN_MONO,
                AudioFormat.ENCODING_PCM_16BIT,
                bufSize
            )
            if (ar.state == AudioRecord.STATE_INITIALIZED) {
                ar
            } else {
                ar.release()
                null
            }
        } catch (_: Exception) {
            null
        }
    }

    @SuppressLint("MissingPermission")
    fun runMicSelfTest(context: Context, durationMs: Long = 1000L): org.json.JSONObject {
        val out = org.json.JSONObject()
        val hasPerm = ContextCompat.checkSelfPermission(
            context,
            Manifest.permission.RECORD_AUDIO
        ) == PackageManager.PERMISSION_GRANTED
        if (!hasPerm) {
            return out.put("ok", false).put("message", "Microphone permission is not granted.")
        }
        if (recordingActive) {
            return out
                .put("ok", true)
                .put("rms", liveRms.toDouble())
                .put("frames", framesCaptured)
                .put("sampleRate", sampleRateUsed)
                .put("message", "Microphone already active at ${sampleRateUsed}Hz (frames=$framesCaptured, RMS=${"%.3f".format(liveRms)}).")
        }
        val minBuf = AudioRecord.getMinBufferSize(16000, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT)
        val rate = if (minBuf > 0) 16000 else 44100
        val buf = AudioRecord.getMinBufferSize(rate, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT)
            .coerceAtLeast(3200)
        val ar = createAudioRecord(MediaRecorder.AudioSource.MIC, rate, buf)
            ?: return out.put("ok", false).put("message", "AudioRecord could not initialize microphone hardware.")
        var frames = 0
        var peakRms = 0f
        var errorCode = 0
        return try {
            ar.startRecording()
            val sampleBuf = ByteArray(1600)
            val deadline = System.currentTimeMillis() + durationMs.coerceIn(300L, 2500L)
            while (System.currentTimeMillis() < deadline) {
                val n = ar.read(sampleBuf, 0, sampleBuf.size)
                if (n > 0) {
                    frames++
                    val rms = calculateRmsNormalized(sampleBuf.copyOf(n))
                    if (rms > peakRms) peakRms = rms
                } else if (n < 0) {
                    errorCode = n
                    break
                }
            }
            if (frames > 0) {
                out.put("ok", true)
                    .put("rms", peakRms.toDouble())
                    .put("frames", frames)
                    .put("sampleRate", rate)
                    .put("message", "Mic verified at ${rate}Hz ($frames frames, peak RMS=${"%.3f".format(peakRms)}).")
            } else {
                out.put("ok", false)
                    .put("errorCode", errorCode)
                    .put("message", "No PCM frames read from microphone (code=$errorCode).")
            }
        } catch (e: Exception) {
            out.put("ok", false).put("message", "Mic test error: ${e.message}")
        } finally {
            try { ar.stop() } catch (_: Exception) {}
            try { ar.release() } catch (_: Exception) {}
        }
    }

    fun playTestTone(): org.json.JSONObject {
        val out = org.json.JSONObject()
        val rate = 24000
        val durationSec = 0.32
        val numSamples = (rate * durationSec).toInt()
        val pcm = ByteArray(numSamples * 2)
        for (i in 0 until numSamples) {
            val t = i.toDouble() / rate
            val freq = if (t < 0.16) 523.25 else 783.99
            val env = kotlin.math.sin(Math.PI * i / numSamples)
            val sample = (kotlin.math.sin(2.0 * Math.PI * freq * t) * 9000.0 * env).toInt()
            pcm[i * 2] = (sample and 0xFF).toByte()
            pcm[i * 2 + 1] = ((sample shr 8) and 0xFF).toByte()
        }
        return if (playbackActive) {
            queuePlaybackPcm24k(pcm)
            out.put("ok", true).put("message", "Queued test chime on active 24kHz AudioTrack.")
        } else {
            try {
                val minBuf = AudioTrack.getMinBufferSize(rate, AudioFormat.CHANNEL_OUT_MONO, AudioFormat.ENCODING_PCM_16BIT)
                    .coerceAtLeast(pcm.size)
                val attrs = AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_MEDIA)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                    .build()
                val track = AudioTrack.Builder()
                    .setAudioAttributes(attrs)
                    .setAudioFormat(
                        AudioFormat.Builder()
                            .setSampleRate(rate)
                            .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                            .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                            .build()
                    )
                    .setBufferSizeInBytes(minBuf)
                    .setTransferMode(AudioTrack.MODE_STATIC)
                    .build()
                track.write(pcm, 0, pcm.size)
                track.play()
                scope.launch {
                    delay(500)
                    try { track.stop() } catch (_: Exception) {}
                    try { track.release() } catch (_: Exception) {}
                }
                out.put("ok", true).put("message", "Test chime played via Android AudioTrack (24kHz).")
            } catch (e: Exception) {
                lastPlaybackError = e.message ?: "Speaker test failed"
                out.put("ok", false).put("message", lastPlaybackError)
            }
        }
    }

    private fun attachHardwareEffects(sessionId: Int) {
        try {
            if (AcousticEchoCanceler.isAvailable()) {
                echoCanceler = AcousticEchoCanceler.create(sessionId)?.apply {
                    enabled = true
                }
            }
        } catch (e: Exception) {
            Log.w(TAG, "AEC unavailable: ${e.message}")
        }
        try {
            if (NoiseSuppressor.isAvailable()) {
                noiseSuppressor = NoiseSuppressor.create(sessionId)?.apply {
                    enabled = true
                }
            }
        } catch (e: Exception) {
            Log.w(TAG, "NS unavailable: ${e.message}")
        }
        try {
            if (AutomaticGainControl.isAvailable()) {
                autoGainControl = AutomaticGainControl.create(sessionId)?.apply {
                    enabled = true
                }
            }
        } catch (e: Exception) {
            Log.w(TAG, "AGC unavailable: ${e.message}")
        }
    }

    private fun startPlayback(): Boolean {
        if (playbackActive) return true
        val minBuf = AudioTrack.getMinBufferSize(
            config.playbackSampleRateHz,
            AudioFormat.CHANNEL_OUT_MONO,
            AudioFormat.ENCODING_PCM_16BIT
        )
        if (minBuf <= 0) {
            Log.e(TAG, "Invalid AudioTrack minBufferSize: $minBuf")
            return false
        }

        return try {
            val playbackAttributes = AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_MEDIA)
                .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                .build()

            requestPlaybackAudioFocus(playbackAttributes)

            val track = AudioTrack.Builder()
                .setAudioAttributes(playbackAttributes)
                .setAudioFormat(
                    AudioFormat.Builder()
                        .setSampleRate(config.playbackSampleRateHz)
                        .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                        .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                        .build()
                )
                .setBufferSizeInBytes(minBuf.coerceAtLeast(config.playbackBufferBytes * 4))
                .setTransferMode(AudioTrack.MODE_STREAM)
                .build()

            if (track.state != AudioTrack.STATE_INITIALIZED) {
                track.release()
                abandonPlaybackAudioFocus()
                return false
            }

            audioTrack = track
            track.play()
            playbackActive = true
            playbackJob = scope.launch {
                while (isActive && playbackActive) {
                    try {
                        val chunk = playbackQueue.poll()
                        if (chunk != null && chunk.isNotEmpty()) {
                            val track = audioTrack
                            if (track != null && track.state == AudioTrack.STATE_INITIALIZED) {
                                if (track.playState != AudioTrack.PLAYSTATE_PLAYING) {
                                    try { track.play() } catch (_: Exception) {}
                                }
                                val written = track.write(chunk, 0, chunk.size)
                                if (written > 0) {
                                    playbackFramesWritten++
                                    listener?.onAmplitudeChanged(calculateRmsNormalized(chunk))
                                } else if (written < 0) {
                                    lastPlaybackError = "AudioTrack write error ($written)"
                                }
                            }
                        } else {
                            delay(10)
                        }
                    } catch (e: Exception) {
                        Log.w(TAG, "Audio playback warning: ${e.message}")
                        delay(80)
                    }
                }
            }
            true
        } catch (e: Exception) {
            Log.e(TAG, "startPlayback failed: ${e.message}")
            stopPlayback()
            false
        }
    }

    private fun stopRecording() {
        recordingActive = false
        recordingJob?.cancel()
        recordingJob = null
        val ec = echoCanceler
        echoCanceler = null
        try {
            ec?.release()
        } catch (_: Exception) {
        }
        val ns = noiseSuppressor
        noiseSuppressor = null
        try {
            ns?.release()
        } catch (_: Exception) {
        }
        val agc = autoGainControl
        autoGainControl = null
        try {
            agc?.release()
        } catch (_: Exception) {
        }
        val rec = audioRecord
        audioRecord = null
        try {
            rec?.stop()
        } catch (_: Exception) {
        }
        try {
            rec?.release()
        } catch (_: Exception) {
        }
    }

    private fun stopPlayback() {
        playbackActive = false
        playbackJob?.cancel()
        playbackJob = null
        playbackQueue.clear()
        val track = audioTrack
        audioTrack = null
        try {
            track?.stop()
        } catch (_: Exception) {
        }
        try {
            track?.release()
        } catch (_: Exception) {
        }
        abandonPlaybackAudioFocus()
    }

    private fun requestPlaybackAudioFocus(attributes: AudioAttributes) {
        val am = audioManager ?: return
        try {
            abandonPlaybackAudioFocus()
            val req = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
                .setAudioAttributes(attributes)
                .setAcceptsDelayedFocusGain(false)
                .setOnAudioFocusChangeListener { focusChange ->
                    if (focusChange == AudioManager.AUDIOFOCUS_LOSS) {
                        clearPlaybackQueue()
                        echoSuppressed = false
                    }
                }
                .build()
            audioFocusRequest = req
            am.requestAudioFocus(req)
        } catch (e: Exception) {
            Log.w(TAG, "requestAudioFocus warning: ${e.message}")
        }
    }

    private fun abandonPlaybackAudioFocus() {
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
        private const val TAG = "MoshiAudioEngine"
        private const val MAX_PLAYBACK_CHUNKS = 250

        /**
         * Pure JVM-testable RMS amplitude calculator for little-endian 16-bit signed PCM audio.
         */
        @JvmStatic
        fun calculateRmsNormalized(pcmData: ByteArray): Float {
            if (pcmData.size < 2) return 0f
            var sum = 0.0
            var samples = 0
            var i = 0
            while (i < pcmData.size - 1) {
                val lo = pcmData[i].toInt() and 0xFF
                val hi = pcmData[i + 1].toInt()
                val signedSample = (hi shl 8) or lo
                sum += signedSample.toDouble() * signedSample.toDouble()
                samples++
                i += 2
            }
            if (samples == 0) return 0f
            val rms = sqrt(sum / samples).toFloat()
            return (rms / 32768f).coerceIn(0f, 1f)
        }

        /**
         * Linear PCM 16-bit mono resampler so devices rejecting 16kHz AudioRecord still stream valid 16kHz audio.
         */
        @JvmStatic
        fun resamplePcm16Mono(input: ByteArray, fromRate: Int, toRate: Int): ByteArray {
            if (fromRate <= 0 || toRate <= 0 || fromRate == toRate || input.size < 2) return input
            val inSamples = input.size / 2
            val outSamples = ((inSamples.toLong() * toRate) / fromRate).toInt().coerceAtLeast(1)
            val output = ByteArray(outSamples * 2)
            val ratio = (inSamples - 1).coerceAtLeast(0).toDouble() / (outSamples - 1).coerceAtLeast(1)
            for (i in 0 until outSamples) {
                val srcPos = i * ratio
                val idx = srcPos.toInt().coerceIn(0, inSamples - 1)
                val nextIdx = (idx + 1).coerceIn(0, inSamples - 1)
                val frac = srcPos - idx
                val s0 = ((input[idx * 2 + 1].toInt() shl 8) or (input[idx * 2].toInt() and 0xFF)).toShort().toDouble()
                val s1 = ((input[nextIdx * 2 + 1].toInt() shl 8) or (input[nextIdx * 2].toInt() and 0xFF)).toShort().toDouble()
                val interp = (s0 + (s1 - s0) * frac).toInt().coerceIn(-32768, 32767)
                output[i * 2] = (interp and 0xFF).toByte()
                output[i * 2 + 1] = ((interp shr 8) and 0xFF).toByte()
            }
            return output
        }
    }
}
