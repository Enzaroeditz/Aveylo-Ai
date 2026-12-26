package com.moshi.app

import android.Manifest
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.graphics.Color
import android.os.Build
import android.os.Bundle
import android.webkit.WebView
import android.widget.FrameLayout
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import com.moshi.app.actions.DeviceControlExecutor
import com.moshi.app.actions.MobileActions
import com.moshi.app.agent.MoshiScreenAgent
import com.moshi.app.ai.GeminiAccess
import com.moshi.app.ai.LiveSessionConfig
import com.moshi.app.audio.MoshiTtsSpeaker
import com.moshi.app.bridge.MoshiNativeBridge
import com.moshi.app.bridge.MoshiWebViewHost
import com.moshi.app.character.CharacterModelManager
import com.moshi.app.commands.HinglishCommandParser
import com.moshi.app.commands.PrimeContactRecord
import com.moshi.app.legacy.MoshiCharacterState
import com.moshi.app.legacy.VoiceLifecycleCoordinator
import com.moshi.app.legacy.VoiceLifecycleListener
import com.moshi.app.memory.MoshiMemoryDatabase
import com.moshi.app.security.KeystoreCredentialStore
import com.moshi.app.voice.LiveVoiceService
import com.moshi.app.voice.MoshiVoiceSessionOrchestrator
import com.moshi.app.voice.VoiceSessionEvents
import org.json.JSONObject

/**
 * Unified MOSHI Android entry activity (Phase D).
 * Wires Keystore security, NativeAudioEngine, GeminiLiveTransport, HinglishCommandParser,
 * SQLite persistent memory/prefs, confirmation-gated MobileActions, SAF character picker,
 * and the origin-locked MOSHI WebView experience.
 */
class MainActivity : ComponentActivity() {
    private var webView: WebView? = null

    private lateinit var credentialStore: KeystoreCredentialStore
    private lateinit var geminiAccess: GeminiAccess
    private lateinit var mobileActions: MobileActions
    private lateinit var commandParser: HinglishCommandParser
    private lateinit var deviceControlExecutor: DeviceControlExecutor
    private lateinit var memoryDatabase: MoshiMemoryDatabase
    private lateinit var characterModelManager: CharacterModelManager
    private lateinit var lifecycleCoordinator: VoiceLifecycleCoordinator
    private lateinit var voiceOrchestrator: MoshiVoiceSessionOrchestrator
    private lateinit var ttsSpeaker: MoshiTtsSpeaker
    private lateinit var screenAgent: MoshiScreenAgent
    private lateinit var bridge: MoshiNativeBridge

    private var activeModel: String = DEFAULT_MODEL
    private var pendingVoiceConfig: LiveSessionConfig? = null

    private val safModelPicker =
        registerForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
            if (uri == null) {
                bridge.emitEvent(
                    "onCharacterImportResult",
                    JSONObject()
                        .put("ok", false)
                        .put("cancelled", true)
                        .put("message", "Character file selection cancelled.")
                )
                return@registerForActivityResult
            }
            val result = characterModelManager.importFromSafUri(uri)
            result.onSuccess { record ->
                bridge.emitEvent(
                    "onCharacterImportResult",
                    JSONObject()
                        .put("ok", true)
                        .put("model", record.toJson())
                        .put("message", characterModelManager.describeStatus(record))
                )
            }.onFailure { err ->
                bridge.emitEvent(
                    "onCharacterImportResult",
                    JSONObject()
                        .put("ok", false)
                        .put("code", "IMPORT_REJECTED")
                        .put("message", err.message ?: "Failed to import character file.")
                )
            }
        }

    private val stopReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            if (intent?.action == LiveVoiceService.STOP) {
                voiceOrchestrator.stop()
                bridge.emitEvent(
                    "onLiveServiceState",
                    JSONObject().put("running", false)
                )
            }
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge(
            statusBarStyle = SystemBarStyle.dark(Color.TRANSPARENT),
            navigationBarStyle = SystemBarStyle.dark(Color.TRANSPARENT)
        )
        super.onCreate(savedInstanceState)
        WindowCompat.getInsetsController(window, window.decorView).apply {
            isAppearanceLightStatusBars = false
            isAppearanceLightNavigationBars = false
        }
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                val view = webView
                if (view != null && view.canGoBack()) {
                    view.goBack()
                } else {
                    isEnabled = false
                    onBackPressedDispatcher.onBackPressed()
                }
            }
        })

        credentialStore = KeystoreCredentialStore(this)
        activeModel = credentialStore.getBrainModel()
        geminiAccess = GeminiAccess()
        commandParser = HinglishCommandParser()
        memoryDatabase = MoshiMemoryDatabase(this)
        ttsSpeaker = MoshiTtsSpeaker(this)
        ttsSpeaker.setEventListener { event, utteranceId, error ->
            if (::bridge.isInitialized) {
                bridge.emitEvent(
                    "onTtsEvent",
                    JSONObject()
                        .put("event", event)
                        .put("utteranceId", utteranceId)
                        .put("error", error ?: JSONObject.NULL)
                )
            }
        }
        // Pre-warm offline Android TTS early so the cold-start welcome greeting plays reliably.
        ttsSpeaker.warmUp()
        characterModelManager = CharacterModelManager(this)
        lifecycleCoordinator = VoiceLifecycleCoordinator(object : VoiceLifecycleListener {
            override fun onCharacterStateChanged(state: MoshiCharacterState) {
                if (::bridge.isInitialized) {
                    bridge.emitEvent(
                        "onCharacterState",
                        JSONObject().put("state", state.name)
                    )
                }
            }
        })

        mobileActions = MobileActions(this) { actionId, payload ->
            if (::bridge.isInitialized) {
                bridge.emitEvent(
                    "onMobileActionResult",
                    JSONObject()
                        .put("id", actionId)
                        .put("result", payload)
                )
            }
        }

        deviceControlExecutor = DeviceControlExecutor(
            activity = this,
            parser = commandParser,
            mobileActions = mobileActions,
            primeContactsProvider = ::readSavedPrimeContacts
        )

        voiceOrchestrator = MoshiVoiceSessionOrchestrator(
            context = this,
            credentialStore = credentialStore,
            geminiAccess = geminiAccess,
            lifecycleCoordinator = lifecycleCoordinator,
            events = object : VoiceSessionEvents {
                override fun onSetupComplete() {
                    if (::bridge.isInitialized) {
                        bridge.emitEvent(
                            "onLiveServiceState",
                            JSONObject().put("running", true).put("setupComplete", true)
                        )
                    }
                }

                override fun onAmplitude(rmsNormalized: Float) {
                    if (::bridge.isInitialized) {
                        bridge.emitEvent(
                            "onAudioAmplitude",
                            JSONObject().put("amplitude", rmsNormalized.toDouble())
                        )
                    }
                }

                override fun onTranscript(speaker: String, text: String) {
                    if (::bridge.isInitialized) {
                        bridge.emitEvent(
                            "onVoiceTranscript",
                            JSONObject().put("speaker", speaker).put("text", text)
                        )
                    }
                }

                override fun onTurnComplete() {
                    if (::bridge.isInitialized) {
                        bridge.emitEvent("onVoiceTurnComplete", JSONObject().put("ok", true))
                    }
                }

                override fun onSessionError(code: String, message: String) {
                    if (::bridge.isInitialized) {
                        bridge.emitEvent(
                            "onVoiceError",
                            JSONObject().put("code", code).put("message", message)
                        )
                    }
                }

                override fun onSessionStopped() {
                    if (::bridge.isInitialized) {
                        bridge.emitEvent(
                            "onLiveServiceState",
                            JSONObject().put("running", false).put("setupComplete", false)
                        )
                    }
                }
            }
        )

        screenAgent = MoshiScreenAgent(
            activity = this,
            credentialStore = credentialStore,
            geminiAccess = geminiAccess,
            mobileActions = mobileActions,
            activeModelProvider = { credentialStore.getBrainModel() },
            onStateEvent = { stateJson ->
                if (::bridge.isInitialized) {
                    bridge.emitEvent("onAgentUpdate", stateJson)
                }
            }
        )

        bridge = MoshiNativeBridge(
            activity = this,
            webViewProvider = { webView },
            credentialStore = credentialStore,
            geminiAccess = geminiAccess,
            mobileActions = mobileActions,
            deviceControlExecutor = deviceControlExecutor,
            commandParser = commandParser,
            memoryDatabase = memoryDatabase,
            voiceOrchestrator = voiceOrchestrator,
            ttsSpeaker = ttsSpeaker,
            screenAgent = screenAgent,
            characterModelManager = characterModelManager,
            lifecycleCoordinator = lifecycleCoordinator,
            activeModelProvider = { credentialStore.getBrainModel() },
            onRequestCharacterPicker = {
                safModelPicker.launch(
                    arrayOf(
                        "model/gltf-binary",
                        "application/octet-stream",
                        "*/*"
                    )
                )
            },
            onStartLiveSession = ::startLiveServiceSafely,
            onStopLiveSession = ::stopLiveServiceSafely
        )

        ContextCompat.registerReceiver(
            this,
            stopReceiver,
            IntentFilter(LiveVoiceService.STOP),
            ContextCompat.RECEIVER_NOT_EXPORTED
        )

        mountWebView()
    }

    private fun readSavedPrimeContacts(): List<PrimeContactRecord> {
        val raw = memoryDatabase.loadMoshiPrefsJson() ?: return emptyList()
        return try {
            val prefs = JSONObject(raw)
            val arr = prefs.optJSONArray("primeContacts") ?: return emptyList()
            buildList {
                for (i in 0 until arr.length()) {
                    val obj = arr.optJSONObject(i) ?: continue
                    val name = obj.optString("name").trim()
                    val number = obj.optString("number").trim()
                    if (name.isNotEmpty() || number.isNotEmpty()) {
                        add(PrimeContactRecord(name, number))
                    }
                }
            }
        } catch (_: Exception) {
            emptyList()
        }
    }

    private fun mountWebView() {
        val view = WebView(this)
        MoshiWebViewHost.configure(
            context = this,
            webView = view,
            bridge = bridge,
            callbacks = object : MoshiWebViewHost.Callbacks {
                override fun onPageReady(url: String) {
                    bridge.emitEvent(
                        "onNativeReady",
                        JSONObject().put("state", JSONObject(bridge.getState()))
                    )
                }

                override fun onBlockedNavigation(url: String) {
                    bridge.emitEvent(
                        "onSecurityNotice",
                        JSONObject()
                            .put("code", "NAVIGATION_BLOCKED")
                            .put("message", "Blocked navigation outside MOSHI origin.")
                    )
                }

                override fun onRenderProcessCrashed(didCrash: Boolean) {
                    webView?.destroy()
                    webView = null
                    mountWebView()
                }
            }
        )
        webView = view
        val rootContainer = FrameLayout(this).apply {
            setBackgroundColor(Color.parseColor("#0C0E13"))
            addView(
                view,
                FrameLayout.LayoutParams(
                    FrameLayout.LayoutParams.MATCH_PARENT,
                    FrameLayout.LayoutParams.MATCH_PARENT
                )
            )
        }
        ViewCompat.setOnApplyWindowInsetsListener(rootContainer) { target, windowInsets ->
            val safeInsets = windowInsets.getInsets(
                WindowInsetsCompat.Type.systemBars() or
                    WindowInsetsCompat.Type.displayCutout() or
                    WindowInsetsCompat.Type.ime()
            )
            target.setPadding(
                safeInsets.left,
                safeInsets.top,
                safeInsets.right,
                safeInsets.bottom
            )
            WindowInsetsCompat.CONSUMED
        }
        setContentView(rootContainer)
        ViewCompat.requestApplyInsets(rootContainer)
        view.loadUrl(MoshiWebViewHost.resolveEntryUrl(this))
    }

    private fun startLiveServiceSafely(sessionConfig: LiveSessionConfig? = null): Boolean {
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO)
            != PackageManager.PERMISSION_GRANTED
        ) {
            pendingVoiceConfig = sessionConfig
            requestPermissions(arrayOf(Manifest.permission.RECORD_AUDIO), RECORD_AUDIO_REQUEST)
            return false
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS)
            != PackageManager.PERMISSION_GRANTED
        ) {
            requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), NOTIF_REQUEST)
        }
        val started = if (sessionConfig != null) {
            ttsSpeaker.stop()
            voiceOrchestrator.start(sessionConfig)
        } else {
            lifecycleCoordinator.update(micActive = true, muted = false)
            true
        }
        if (started) {
            val intent = Intent(this, LiveVoiceService::class.java)
            ContextCompat.startForegroundService(this, intent)
        }
        bridge.emitEvent(
            "onLiveServiceState",
            JSONObject().put("running", started).put("setupComplete", voiceOrchestrator.isSetupComplete)
        )
        return started
    }

    private fun stopLiveServiceSafely() {
        voiceOrchestrator.stop()
        val stopIntent = Intent(this, LiveVoiceService::class.java).setAction(LiveVoiceService.STOP)
        startService(stopIntent)
        bridge.emitEvent(
            "onLiveServiceState",
            JSONObject().put("running", false).put("setupComplete", false)
        )
    }

    @Deprecated("Handled via ActivityCompat callback for MobileActions compatibility")
    @Suppress("OVERRIDE_DEPRECATION", "DEPRECATION")
    override fun onRequestPermissionsResult(
        requestCode: Int,
        permissions: Array<String>,
        grantResults: IntArray
    ) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        when (requestCode) {
            MobileActions.CONTACTS_REQUEST -> mobileActions.onContactsPermissionResult()
            RECORD_AUDIO_REQUEST -> {
                val granted = grantResults.firstOrNull() == PackageManager.PERMISSION_GRANTED
                val pendingCfg = pendingVoiceConfig
                pendingVoiceConfig = null
                bridge.emitEvent(
                    "onPermissionResult",
                    JSONObject().put("permission", "RECORD_AUDIO").put("granted", granted)
                )
                if (granted) startLiveServiceSafely(pendingCfg)
            }
            NOTIF_REQUEST -> {
                val granted = grantResults.firstOrNull() == PackageManager.PERMISSION_GRANTED
                bridge.emitEvent(
                    "onPermissionResult",
                    JSONObject().put("permission", "POST_NOTIFICATIONS").put("granted", granted)
                )
            }
        }
    }

    override fun onResume() {
        super.onResume()
        LiveVoiceService.setAppInForeground(true)
        if (::bridge.isInitialized) {
            bridge.emitEvent("onNativeReady", JSONObject(bridge.getState()))
        }
    }

    override fun onPause() {
        LiveVoiceService.setAppInForeground(false)
        super.onPause()
    }

    override fun onDestroy() {
        try {
            unregisterReceiver(stopReceiver)
        } catch (_: IllegalArgumentException) {
        }
        voiceOrchestrator.stop()
        ttsSpeaker.shutdown()
        mobileActions.close()
        memoryDatabase.close()
        bridge.shutdown()
        webView?.destroy()
        webView = null
        super.onDestroy()
    }

    companion object {
        private const val RECORD_AUDIO_REQUEST = 77
        private const val NOTIF_REQUEST = 79
        private const val DEFAULT_MODEL = "gemini-2.5-flash"
    }
}
