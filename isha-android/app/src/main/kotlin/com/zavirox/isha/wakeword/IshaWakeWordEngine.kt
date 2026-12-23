package com.zavirox.isha.wakeword

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.os.IBinder
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import androidx.core.app.NotificationCompat
import com.zavirox.isha.MainActivity
import com.zavirox.isha.R

/**
 * Foreground wake-word service listening for "Hey Isha", "Hello Isha", or "Isha"
 * with cooldown and persistent privacy notification. Respects manual mute/stop.
 */
class IshaWakeWordService : Service() {
    private var recognizer: SpeechRecognizer? = null
    private var lastTriggerMs = 0L
    private val wakePhrases = listOf("hey isha", "hello isha", "hi isha", "isha suno", "isha")

    override fun onCreate() {
        super.onCreate()
        startForegroundNotification()
        startListening()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        return START_STICKY
    }

    private fun startForegroundNotification() {
        val channelId = "isha_wake_channel"
        val nm = getSystemService(NOTIFICATION_SERVICE) as NotificationManager
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            nm.createNotificationChannel(
                NotificationChannel(channelId, getString(R.string.wake_channel_name), NotificationManager.IMPORTANCE_LOW)
            )
        }
        val pi = PendingIntent.getActivity(
            this, 0, Intent(this, MainActivity::class.java),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )
        val notification: Notification = NotificationCompat.Builder(this, channelId)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle(getString(R.string.wake_notification_title))
            .setContentText(getString(R.string.wake_notification_text))
            .setOngoing(true)
            .setContentIntent(pi)
            .build()
        startForeground(101, notification)
    }

    private fun startListening() {
        if (!SpeechRecognizer.isRecognitionAvailable(this)) return
        recognizer = SpeechRecognizer.createSpeechRecognizer(this).apply {
            setRecognitionListener(object : RecognitionListener {
                override fun onReadyForSpeech(params: Bundle?) {}
                override fun onBeginningOfSpeech() {}
                override fun onRmsChanged(rmsdB: Float) {}
                override fun onBufferReceived(buffer: ByteArray?) {}
                override fun onEndOfSpeech() {}
                override fun onPartialResults(partialResults: Bundle?) { checkMatches(partialResults) }
                override fun onResults(results: Bundle?) {
                    checkMatches(results)
                    restartLoop()
                }
                override fun onError(error: Int) { restartLoop() }
                override fun onEvent(eventType: Int, params: Bundle?) {}
            })
        }
        restartLoop()
    }

    private fun restartLoop() {
        val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
            putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
            putExtra(RecognizerIntent.EXTRA_LANGUAGE, "en-IN")
        }
        try {
            recognizer?.startListening(intent)
        } catch (_: Exception) {
            // ignore busy state
        }
    }

    private fun checkMatches(bundle: Bundle?) {
        val matches = bundle?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION) ?: return
        val now = System.currentTimeMillis()
        if (now - lastTriggerMs < 4500L) return

        for (raw in matches) {
            val lower = raw.lowercase().trim()
            if (wakePhrases.any { lower.contains(it) }) {
                lastTriggerMs = now
                val launch = Intent(this, MainActivity::class.java).apply {
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
                    putExtra("isha_wake_trigger", true)
                }
                startActivity(launch)
                break
            }
        }
    }

    override fun onDestroy() {
        recognizer?.destroy()
        recognizer = null
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null
}
