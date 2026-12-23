package com.zavirox.isha

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.core.content.ContextCompat
import androidx.lifecycle.lifecycleScope
import com.zavirox.isha.actions.IshaDeviceController
import com.zavirox.isha.ai.IshaLiveClient
import com.zavirox.isha.audio.IshaAudioEngine
import com.zavirox.isha.audio.IshaAudioRoute
import com.zavirox.isha.memory.IshaMemoryEntry
import com.zavirox.isha.memory.IshaMemoryStore
import com.zavirox.isha.personality.IshaLanguage
import com.zavirox.isha.personality.IshaSpeakingStyle
import com.zavirox.isha.ui.IshaComposeApp
import com.zavirox.isha.ui.IshaOrbState
import com.zavirox.isha.ui.IshaTheme
import com.zavirox.isha.wakeword.IshaWakeWordService
import java.util.UUID

class MainActivity : ComponentActivity() {
    private lateinit var memoryStore: IshaMemoryStore
    private lateinit var deviceController: IshaDeviceController
    private lateinit var audioEngine: IshaAudioEngine
    private lateinit var liveClient: IshaLiveClient

    private var orbState by mutableStateOf(IshaOrbState.IDLE)
    private var audioLevel by mutableFloatStateOf(0f)
    private var isLiveActive by mutableStateOf(false)
    private var isMuted by mutableStateOf(false)
    private var statusText by mutableStateOf("Tap the orb to talk with ISHA")
    private var userSubtitle by mutableStateOf("")
    private var assistantSubtitle by mutableStateOf("")
    private var language by mutableStateOf(IshaLanguage.HINGLISH)
    private var style by mutableStateOf(IshaSpeakingStyle.WARM)
    private var audioRoute by mutableStateOf(IshaAudioRoute.SPEAKER)
    private var hasApiKey by mutableStateOf(false)
    private var wakeWordEnabled by mutableStateOf(false)
    private var incognito by mutableStateOf(false)
    private var latencyMs by mutableStateOf<Long?>(null)
    private var memories by mutableStateOf<List<IshaMemoryEntry>>(emptyList())

    private val permLauncher = registerForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) { results ->
        if (results[Manifest.permission.RECORD_AUDIO] == true) {
            startVoiceSession()
        } else {
            statusText = "Microphone permission is required for voice."
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        memoryStore = IshaMemoryStore(this)
        deviceController = IshaDeviceController(this)
        memories = memoryStore.loadMemories()
        hasApiKey = !memoryStore.getApiKey().isNullOrBlank()

        audioEngine = IshaAudioEngine(
            context = this,
            scope = lifecycleScope,
            onAudioChunkBase64 = { b64, speechEnd -> liveClient.sendPcm16k(b64, speechEnd) },
            onLevels = { micRms, outRms, _ ->
                runOnUiThread { audioLevel = maxOf(micRms, outRms) }
            },
            onBargeIn = {
                runOnUiThread {
                    orbState = IshaOrbState.INTERRUPTED
                    statusText = "Listening — interrupted naturally."
                }
            }
        )

        liveClient = IshaLiveClient(
            apiKeyProvider = { memoryStore.getApiKey() },
            onSetupComplete = { connectMs ->
                runOnUiThread {
                    orbState = IshaOrbState.LISTENING
                    statusText = "Listening (${connectMs} ms connect)"
                }
            },
            onAudio24k = { b64, latency ->
                audioEngine.playPcm24kBase64(b64)
                runOnUiThread {
                    orbState = IshaOrbState.SPEAKING
                    if (latency != null) latencyMs = latency
                }
            },
            onInputTranscript = { t -> runOnUiThread { userSubtitle += t } },
            onOutputTranscript = { t -> runOnUiThread { assistantSubtitle += t } },
            onInterrupted = {
                audioEngine.flushPlayback()
                runOnUiThread {
                    orbState = IshaOrbState.INTERRUPTED
                    assistantSubtitle = ""
                }
            },
            onTurnComplete = {
                audioEngine.markTurnEnded()
                runOnUiThread {
                    if (isLiveActive) orbState = if (isMuted) IshaOrbState.IDLE else IshaOrbState.LISTENING
                }
            },
            onError = { _, msg ->
                runOnUiThread {
                    statusText = msg
                    orbState = IshaOrbState.IDLE
                }
            },
            onDisconnected = { reason ->
                audioEngine.stop()
                runOnUiThread {
                    isLiveActive = false
                    orbState = IshaOrbState.IDLE
                    statusText = reason
                }
            }
        )

        setContent {
            IshaTheme {
                IshaComposeApp(
                    orbState = orbState,
                    audioLevel = audioLevel,
                    isLiveActive = isLiveActive,
                    isMuted = isMuted,
                    statusText = statusText,
                    userSubtitle = userSubtitle,
                    assistantSubtitle = assistantSubtitle,
                    language = language,
                    style = style,
                    audioRoute = audioRoute,
                    hasApiKey = hasApiKey,
                    wakeWordEnabled = wakeWordEnabled,
                    incognito = incognito,
                    latencyMs = latencyMs,
                    memories = memories,
                    deviceStatus = deviceController.readStatus(),
                    onToggleLive = { toggleLive() },
                    onToggleMute = {
                        isMuted = !isMuted
                        audioEngine.setMuted(isMuted)
                        statusText = if (isMuted) "Microphone muted" else "Listening…"
                    },
                    onEndSession = { endVoiceSession() },
                    onSelectLanguage = { language = it },
                    onSelectStyle = { style = it },
                    onSelectAudioRoute = {
                        audioRoute = it
                        audioEngine.setAudioRoute(it)
                    },
                    onSaveApiKey = {
                        memoryStore.saveApiKey(it)
                        hasApiKey = true
                        statusText = "API key saved to Android Keystore."
                    },
                    onToggleWakeWord = { enabled ->
                        wakeWordEnabled = enabled
                        val svc = Intent(this, IshaWakeWordService::class.java)
                        if (enabled) ContextCompat.startForegroundService(this, svc) else stopService(svc)
                    },
                    onToggleIncognito = { incognito = it },
                    onAddMemory = { k, v ->
                        val next = listOf(IshaMemoryEntry(UUID.randomUUID().toString(), k, v)) + memories
                        memories = next
                        memoryStore.saveMemories(next)
                    },
                    onDeleteMemory = { id ->
                        val next = memories.filterNot { it.id == id }
                        memories = next
                        memoryStore.saveMemories(next)
                    },
                    onOpenApp = { pkg -> deviceController.openApp(pkg) },
                    onToggleFlashlight = { deviceController.toggleFlashlight() },
                    onSetTimer = { label, sec -> deviceController.setTimer(label, sec) },
                    onPrepareCall = { num -> deviceController.prepareCall(num) },
                    onWipeAll = {
                        endVoiceSession()
                        memoryStore.wipeAll()
                        memories = emptyList()
                        hasApiKey = false
                        statusText = "All local data wiped."
                    }
                )
            }
        }
    }

    private fun toggleLive() {
        if (isLiveActive) {
            endVoiceSession()
            return
        }
        val needed = mutableListOf(Manifest.permission.RECORD_AUDIO)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            needed += Manifest.permission.BLUETOOTH_CONNECT
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            needed += Manifest.permission.POST_NOTIFICATIONS
        }
        val missing = needed.filter {
            ContextCompat.checkSelfPermission(this, it) != PackageManager.PERMISSION_GRANTED
        }
        if (missing.isNotEmpty()) {
            permLauncher.launch(missing.toTypedArray())
        } else {
            startVoiceSession()
        }
    }

    private fun startVoiceSession() {
        userSubtitle = ""
        assistantSubtitle = ""
        orbState = IshaOrbState.THINKING
        statusText = "Starting full-duplex voice…"
        if (!audioEngine.startFullDuplex()) {
            orbState = IshaOrbState.IDLE
            statusText = "Failed to initialize microphone."
            return
        }
        isLiveActive = true
        isMuted = false
        audioEngine.setAudioRoute(audioRoute)
        liveClient.connect(
            language = language,
            style = style,
            incognito = incognito,
            memories = if (incognito) emptyList() else memories.map { it.key to it.value }
        )
    }

    private fun endVoiceSession() {
        liveClient.disconnect()
        audioEngine.stop()
        isLiveActive = false
        orbState = IshaOrbState.IDLE
        statusText = "Voice session ended."
    }

    override fun onDestroy() {
        endVoiceSession()
        super.onDestroy()
    }
}
