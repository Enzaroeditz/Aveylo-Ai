package com.moshi.app.actions

import android.app.Activity
import android.app.AlertDialog
import android.content.Context
import android.content.Intent
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CameraManager
import android.media.AudioManager
import android.os.Build
import android.provider.Settings
import com.moshi.app.accessibility.MoshiAccessibilityService
import com.moshi.app.commands.HinglishCommandParser
import com.moshi.app.commands.PrimeContactRecord
import com.moshi.app.legacy.ParsedAppCommand
import org.json.JSONObject

/**
 * Executes verified Android device commands outside MobileActions URL/intent launching:
 * - Volume adjustments via AudioManager (with system volume UI)
 * - Torch toggle via CameraManager (only when flash unit exists)
 * - Wi-Fi / Bluetooth via official Android Settings Panels (never fakes silent toggles)
 * - Opt-in Accessibility global navigation, on-demand screen reading, scrolling, typing,
 *   and confirmation-gated sensitive tapping via MoshiAccessibilityService
 * - Delegates launch/search/call/SMS/WhatsApp commands to MobileActions with confirmation gating.
 */
class DeviceControlExecutor(
    private val activity: Activity,
    private val parser: HinglishCommandParser,
    private val mobileActions: MobileActions,
    private val primeContactsProvider: () -> List<PrimeContactRecord>
) {

    fun executeCommand(actionId: String, parsed: ParsedAppCommand): JSONObject {
        val mobilePayload = parser.toMobileActionJson(parsed, primeContactsProvider())
        if (mobilePayload != null) {
            activity.runOnUiThread {
                mobileActions.execute(actionId, "mobile_action", mobilePayload.toString())
            }
            return JSONObject()
                .put("status", "delegated_to_mobile_actions")
                .put("requiresConfirmation", parsed.requiresConfirmation || MobileActions.requiresConfirmation(mobilePayload.optString("action")))
                .put("commandType", parsed.type)
                .put("message", "Routed command through Android MobileActions.")
        }

        return when (parsed.type) {
            "VOLUME_UP" -> adjustVolume(AudioManager.ADJUST_RAISE, "Volume raised.")
            "VOLUME_DOWN" -> adjustVolume(AudioManager.ADJUST_LOWER, "Volume lowered.")
            "VOLUME_MUTE" -> adjustVolume(AudioManager.ADJUST_TOGGLE_MUTE, "Toggled volume mute.")
            "FLASHLIGHT_ON" -> setFlashlight(true)
            "FLASHLIGHT_OFF" -> setFlashlight(false)
            "WIFI_ON", "WIFI_OFF" -> openConnectivityPanel(
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) Settings.Panel.ACTION_WIFI else Settings.ACTION_WIFI_SETTINGS,
                "Opened Android Wi-Fi settings panel."
            )
            "BLUETOOTH_ON", "BLUETOOTH_OFF" -> openConnectivityPanel(
                Settings.ACTION_BLUETOOTH_SETTINGS,
                "Opened Android Bluetooth settings."
            )
            "GO_HOME" -> runAccessibilityAction("GO_HOME", "Returned to Home screen.")
            "GO_BACK" -> runAccessibilityAction("GO_BACK", "Pressed Back.")
            "RECENTS" -> runAccessibilityAction("RECENTS", "Opened recent apps.")
            "NOTIFICATIONS" -> runAccessibilityAction("NOTIFICATIONS", "Opened notifications shade.")
            "QUICK_SETTINGS" -> runAccessibilityAction("QUICK_SETTINGS", "Opened Quick Settings.")
            "TAKE_SCREENSHOT" -> runAccessibilityAction("TAKE_SCREENSHOT", "Captured screenshot.")
            "LOCK_SCREEN" -> runAccessibilityAction("LOCK_SCREEN", "Locked screen.")
            "POWER_DIALOG" -> runAccessibilityAction("POWER_DIALOG", "Opened power menu.")
            "SPLIT_SCREEN" -> runAccessibilityAction("SPLIT_SCREEN", "Toggled split screen.")
            "READ_SCREEN" -> readCurrentScreen()
            "SCROLL_DOWN" -> runScroll("DOWN")
            "SCROLL_UP" -> runScroll("UP")
            "SCROLL_LEFT" -> runScroll("LEFT")
            "SCROLL_RIGHT" -> runScroll("RIGHT")
            "TAP_TEXT" -> runTapText(parsed.params["target"].orEmpty())
            "TYPE_TEXT" -> runTypeText(
                parsed.params["text"].orEmpty(),
                parsed.params["target"].orEmpty().ifBlank { null }
            )
            "PRIME_CALL", "PRIME_MSG" -> JSONObject()
                .put("status", "not_found")
                .put("commandType", parsed.type)
                .put("message", "No Prime Contact saved at that slot yet.")
            else -> JSONObject()
                .put("status", "unsupported")
                .put("commandType", parsed.type)
                .put("message", "Command '${parsed.type}' is not supported on this device.")
        }
    }

    private fun accessibilityUnavailableMessage(actionHint: String): String {
        return if (MoshiAccessibilityService.isEnabled(activity)) {
            "Aveylo Device Control is ON in Settings, but Android paused it. Toggle it OFF and back ON in Settings -> Accessibility to $actionHint."
        } else {
            "Enable 'Aveylo Device Control' in Settings -> Accessibility to $actionHint."
        }
    }

    private fun readCurrentScreen(): JSONObject {
        if (!MoshiAccessibilityService.isRunning()) {
            return status(
                "permission_required",
                "READ_SCREEN",
                accessibilityUnavailableMessage("read the screen")
            )
        }
        val snapshot = MoshiAccessibilityService.readScreenContext()
        val ok = snapshot.optBoolean("ok", false)
        return JSONObject()
            .put("status", if (ok) "executed" else "unavailable")
            .put("commandType", "READ_SCREEN")
            .put("message", snapshot.optString("summary", "Could not inspect active screen."))
            .put("screen", snapshot)
    }

    private fun runScroll(direction: String): JSONObject {
        if (!MoshiAccessibilityService.isRunning()) {
            return status(
                "permission_required",
                "SCROLL_$direction",
                accessibilityUnavailableMessage("scroll apps")
            )
        }
        val result = MoshiAccessibilityService.scroll(direction)
        return status(if (result.ok) "executed" else "unavailable", "SCROLL_$direction", result.message)
    }

    private fun runTypeText(text: String, targetField: String?): JSONObject {
        if (!MoshiAccessibilityService.isRunning()) {
            return status(
                "permission_required",
                "TYPE_TEXT",
                accessibilityUnavailableMessage("type into fields")
            )
        }
        val result = MoshiAccessibilityService.typeText(text, targetField)
        return status(if (result.ok) "executed" else "unavailable", "TYPE_TEXT", result.message)
    }

    private fun runTapText(target: String): JSONObject {
        if (!MoshiAccessibilityService.isRunning()) {
            return status(
                "permission_required",
                "TAP_TEXT",
                accessibilityUnavailableMessage("tap buttons on screen")
            )
        }
        val result = MoshiAccessibilityService.tapByText(target, confirmed = false)
        if (result.requiresConfirmation) {
            val label = result.matchedLabel.ifBlank { target }
            activity.runOnUiThread {
                if (activity.isFinishing || activity.isDestroyed) return@runOnUiThread
                AlertDialog.Builder(activity)
                    .setTitle("Confirm screen tap")
                    .setMessage("Aveylo wants to tap \"$label\" on your screen. Continue?")
                    .setPositiveButton("Tap") { _, _ ->
                        MoshiAccessibilityService.tapByText(label, confirmed = true)
                    }
                    .setNegativeButton("Cancel", null)
                    .show()
            }
            return JSONObject()
                .put("status", "requires_confirmation")
                .put("requiresConfirmation", true)
                .put("commandType", "TAP_TEXT")
                .put("message", result.message)
        }
        return status(if (result.ok) "executed" else "unavailable", "TAP_TEXT", result.message)
    }

    private fun runAccessibilityAction(action: String, successMessage: String): JSONObject {
        if (!MoshiAccessibilityService.isRunning()) {
            return status(
                "permission_required",
                action,
                accessibilityUnavailableMessage("run $action")
            )
        }
        val ok = MoshiAccessibilityService.performAction(action)
        return if (ok) {
            status("executed", action, successMessage)
        } else {
            status(
                "unavailable",
                action,
                "Android could not run $action right now. Re-enable Aveylo Device Control if needed."
            )
        }
    }

    private fun adjustVolume(direction: Int, successMessage: String): JSONObject {
        val audio = activity.getSystemService(Context.AUDIO_SERVICE) as? AudioManager
            ?: return status("unavailable", "VOLUME", "Android AudioManager is unavailable.")
        return try {
            audio.adjustStreamVolume(
                AudioManager.STREAM_MUSIC,
                direction,
                AudioManager.FLAG_SHOW_UI
            )
            status("executed", "VOLUME", successMessage)
        } catch (e: SecurityException) {
            status("permission_required", "VOLUME", "Do Not Disturb policy blocks volume change.")
        }
    }

    private fun setFlashlight(enabled: Boolean): JSONObject {
        val camManager = activity.getSystemService(Context.CAMERA_SERVICE) as? CameraManager
            ?: return status("unavailable", "FLASHLIGHT", "Camera service unavailable.")
        return try {
            val backFlashCameraId = camManager.cameraIdList.firstOrNull { id ->
                val chars = camManager.getCameraCharacteristics(id)
                chars.get(CameraCharacteristics.FLASH_INFO_AVAILABLE) == true
            }
            if (backFlashCameraId == null) {
                status("unavailable", "FLASHLIGHT", "This device has no camera flash unit.")
            } else {
                camManager.setTorchMode(backFlashCameraId, enabled)
                status(
                    "executed",
                    "FLASHLIGHT",
                    if (enabled) "Flashlight turned on." else "Flashlight turned off."
                )
            }
        } catch (e: Exception) {
            status("unavailable", "FLASHLIGHT", e.message ?: "Flashlight could not be toggled.")
        }
    }

    private fun openConnectivityPanel(action: String, message: String): JSONObject {
        return try {
            val intent = Intent(action).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            activity.startActivity(intent)
            status("settings_opened", "SETTINGS_PANEL", message)
        } catch (e: Exception) {
            status("unavailable", "SETTINGS_PANEL", "Unable to open Android settings panel.")
        }
    }

    private fun status(status: String, commandType: String, message: String): JSONObject =
        JSONObject()
            .put("status", status)
            .put("commandType", commandType)
            .put("message", message)
}
