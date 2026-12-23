package com.zavirox.isha.audio

import android.annotation.SuppressLint
import android.content.Context
import android.media.AudioAttributes
import android.media.AudioDeviceInfo
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioRecord
import android.media.AudioTrack
import android.media.MediaRecorder
import android.media.audiofx.AcousticEchoCanceler
import android.media.audiofx.AutomaticGainControl
import android.media.audiofx.NoiseSuppressor
import android.os.Build
import android.util.Base64
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlin.math.sqrt

enum class IshaAudioRoute {
    SPEAKER,
    EARPIECE,
    BLUETOOTH,
    WIRED
}

/**
 * True full-duplex Android Audio Engine for ISHA AI.
 * - Captures 16 kHz mono PCM continuously with hardware AEC, NS, and AGC enabled.
 * - Never blocks microphone reads while AudioTrack is speaking (enabling real barge-in).
 * - Detects user voice energy during playback to trigger immediate interruption.
 * - Plays 24 kHz mono PCM from Gemini Live with low-latency streaming AudioTrack.
 */
class IshaAudioEngine(
    context: Context,
    private val scope: CoroutineScope,
    private val onAudioChunkBase64: (String, Boolean) -> Unit,
    private val onLevels: (micRms: Float, outputRms: Float, vadActive: Boolean) -> Unit,
    private val onBargeIn: () -> Unit
) {
    private val audioManager = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager

    private var recorder: AudioRecord? = null
    private var audioTrack: AudioTrack? = null
    private var aec: AcousticEchoCanceler? = null
    private var ns: NoiseSuppressor? = null
    private var agc: AutomaticGainControl? = null

    private var captureJob: Job? = null

    @Volatile private var isMuted = false
    @Volatile private var isPlaying = false
    @Volatile private var lastPlaybackLevel = 0f
    @Volatile private var bargeInEnabled = true
    @Volatile private var vadThreshold = 0.055f
    @Volatile private var bargeInThreshold = 0.24f

    var hasEchoCanceler = false
        private set
    var hasNoiseSuppressor = false
        private set
    var hasAutoGainControl = false
        private set

    fun setMuted(muted: Boolean) {
        isMuted = muted
    }

    fun configureVad(vadLevel: Float, enableBargeIn: Boolean, bargeInLevel: Float) {
        vadThreshold = vadLevel.coerceIn(0.02f, 0.25f)
        bargeInEnabled = enableBargeIn
        bargeInThreshold = bargeInLevel.coerceIn(0.12f, 0.7f)
    }

    @SuppressLint("MissingPermission")
    fun startFullDuplex(): Boolean {
        if (captureJob?.isActive == true) return true

        audioManager.mode = AudioManager.MODE_IN_COMMUNICATION
        ensureAudioTrack()

        val inSampleRate = 16000
        val minBuf = AudioRecord.getMinBufferSize(
            inSampleRate,
            AudioFormat.CHANNEL_IN_MONO,
            AudioFormat.ENCODING_PCM_16BIT
        ).coerceAtLeast(3200)

        val record = AudioRecord(
            MediaRecorder.AudioSource.VOICE_COMMUNICATION,
            inSampleRate,
            AudioFormat.CHANNEL_IN_MONO,
            AudioFormat.ENCODING_PCM_16BIT,
            minBuf * 2
        )

        if (record.state != AudioRecord.STATE_INITIALIZED) {
            record.release()
            return false
        }

        val sessionId = record.audioSessionId
        if (AcousticEchoCanceler.isAvailable()) {
            aec = AcousticEchoCanceler.create(sessionId)?.apply { enabled = true }
            hasEchoCanceler = aec?.enabled == true
        }
        if (NoiseSuppressor.isAvailable()) {
            ns = NoiseSuppressor.create(sessionId)?.apply { enabled = true }
            hasNoiseSuppressor = ns?.enabled == true
        }
        if (AutomaticGainControl.isAvailable()) {
            agc = AutomaticGainControl.create(sessionId)?.apply { enabled = true }
            hasAutoGainControl = agc?.enabled == true
        }

        recorder = record
        record.startRecording()

        captureJob = scope.launch(Dispatchers.IO) {
            val frameShorts = ShortArray(1024) // ~64ms frames
            val frameBytes = ByteArray(frameShorts.size * 2)
            var userSpeaking = false
            var silenceFrames = 0
            var bargeInFrames = 0
            var lastBargeInMs = 0L

            while (isActive) {
                val read = record.read(frameShorts, 0, frameShorts.size)
                if (read <= 0) continue

                if (isMuted) {
                    onLevels(0f, lastPlaybackLevel, false)
                    continue
                }

                val rms = computeRms(frameShorts, read)
                var speechEnd = false
                if (rms >= vadThreshold) {
                    userSpeaking = true
                    silenceFrames = 0
                } else if (userSpeaking) {
                    silenceFrames++
                    if (silenceFrames >= 6) {
                        userSpeaking = false
                        silenceFrames = 0
                        speechEnd = true
                    }
                }

                // True full-duplex barge-in detection while AudioTrack is active
                if (bargeInEnabled && isPlaying) {
                    val effective = maxOf(vadThreshold * 1.9f, bargeInThreshold)
                    if (rms >= effective) {
                        bargeInFrames++
                        val now = System.currentTimeMillis()
                        if (bargeInFrames >= 2 && now - lastBargeInMs > 700L) {
                            lastBargeInMs = now
                            bargeInFrames = 0
                            flushPlayback()
                            onBargeIn()
                        }
                    } else {
                        bargeInFrames = 0
                    }
                } else {
                    bargeInFrames = 0
                }

                onLevels(rms, if (isPlaying) lastPlaybackLevel else 0f, userSpeaking)

                var bi = 0
                for (i in 0 until read) {
                    val s = frameShorts[i].toInt()
                    frameBytes[bi++] = (s and 0xFF).toByte()
                    frameBytes[bi++] = ((s shr 8) and 0xFF).toByte()
                }
                val b64 = Base64.encodeToString(frameBytes, 0, read * 2, Base64.NO_WRAP)
                onAudioChunkBase64(b64, speechEnd)
            }
        }
        return true
    }

    private fun ensureAudioTrack() {
        if (audioTrack != null) return
        val outRate = 24000
        val minBuf = AudioTrack.getMinBufferSize(
            outRate,
            AudioFormat.CHANNEL_OUT_MONO,
            AudioFormat.ENCODING_PCM_16BIT
        ).coerceAtLeast(4800)

        audioTrack = AudioTrack.Builder()
            .setAudioAttributes(
                AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                    .build()
            )
            .setAudioFormat(
                AudioFormat.Builder()
                    .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                    .setSampleRate(outRate)
                    .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                    .build()
            )
            .setBufferSizeInBytes(minBuf * 2)
            .setTransferMode(AudioTrack.MODE_STREAM)
            .build()
            .apply { play() }
    }

    fun playPcm24kBase64(base64: String) {
        val bytes = try {
            Base64.decode(base64, Base64.DEFAULT)
        } catch (_: Exception) {
            return
        }
        if (bytes.isEmpty()) return
        ensureAudioTrack()
        isPlaying = true
        lastPlaybackLevel = computeBytePcmRms(bytes)
        audioTrack?.write(bytes, 0, bytes.size)
    }

    fun markTurnEnded() {
        isPlaying = false
        lastPlaybackLevel = 0f
    }

    fun flushPlayback() {
        isPlaying = false
        lastPlaybackLevel = 0f
        try {
            audioTrack?.pause()
            audioTrack?.flush()
            audioTrack?.play()
        } catch (_: Exception) {
            // ignore
        }
    }

    fun setAudioRoute(route: IshaAudioRoute) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            val devices = audioManager.availableCommunicationDevices
            val target = when (route) {
                IshaAudioRoute.SPEAKER -> devices.firstOrNull { it.type == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER }
                IshaAudioRoute.EARPIECE -> devices.firstOrNull { it.type == AudioDeviceInfo.TYPE_BUILTIN_EARPIECE }
                IshaAudioRoute.BLUETOOTH -> devices.firstOrNull {
                    it.type == AudioDeviceInfo.TYPE_BLUETOOTH_SCO || it.type == AudioDeviceInfo.TYPE_BLE_HEADSET
                }
                IshaAudioRoute.WIRED -> devices.firstOrNull {
                    it.type == AudioDeviceInfo.TYPE_WIRED_HEADSET || it.type == AudioDeviceInfo.TYPE_USB_HEADSET
                }
            }
            if (target != null) {
                audioManager.setCommunicationDevice(target)
            }
        } else {
            @Suppress("DEPRECATION")
            when (route) {
                IshaAudioRoute.SPEAKER -> {
                    audioManager.stopBluetoothSco()
                    audioManager.isBluetoothScoOn = false
                    audioManager.isSpeakerphoneOn = true
                }
                IshaAudioRoute.EARPIECE -> {
                    audioManager.stopBluetoothSco()
                    audioManager.isBluetoothScoOn = false
                    audioManager.isSpeakerphoneOn = false
                }
                IshaAudioRoute.BLUETOOTH -> {
                    audioManager.isSpeakerphoneOn = false
                    audioManager.startBluetoothSco()
                    audioManager.isBluetoothScoOn = true
                }
                IshaAudioRoute.WIRED -> {
                    audioManager.stopBluetoothSco()
                    audioManager.isBluetoothScoOn = false
                    audioManager.isSpeakerphoneOn = false
                }
            }
        }
    }

    fun stop() {
        captureJob?.cancel()
        captureJob = null
        try {
            recorder?.stop()
        } catch (_: Exception) {}
        recorder?.release()
        recorder = null
        aec?.release(); aec = null
        ns?.release(); ns = null
        agc?.release(); agc = null
        flushPlayback()
        audioTrack?.release()
        audioTrack = null
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            audioManager.clearCommunicationDevice()
        }
        audioManager.mode = AudioManager.MODE_NORMAL
    }

    private fun computeRms(samples: ShortArray, count: Int): Float {
        if (count <= 0) return 0f
        var sum = 0.0
        for (i in 0 until count) {
            val n = samples[i] / 32768.0
            sum += n * n
        }
        return (sqrt(sum / count) * 3.1).toFloat().coerceIn(0f, 1f)
    }

    private fun computeBytePcmRms(bytes: ByteArray): Float {
        val shorts = bytes.size / 2
        if (shorts <= 0) return 0f
        var sum = 0.0
        var i = 0
        while (i + 1 < bytes.size) {
            val lo = bytes[i].toInt() and 0xFF
            val hi = bytes[i + 1].toInt()
            val sample = ((hi shl 8) or lo).toShort() / 32768.0
            sum += sample * sample
            i += 2
        }
        return (sqrt(sum / shorts) * 2.8).toFloat().coerceIn(0f, 1f)
    }
}
