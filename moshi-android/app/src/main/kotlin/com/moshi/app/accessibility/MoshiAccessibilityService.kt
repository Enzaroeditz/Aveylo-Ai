package com.moshi.app.accessibility

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.GestureDescription
import android.content.Context
import android.graphics.Path
import android.graphics.Rect
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo
import com.moshi.app.legacy.AccessibilityHelperSlot
import org.json.JSONArray
import org.json.JSONObject
import java.util.Locale

data class ScreenActionResult(
    val ok: Boolean,
    val message: String,
    val matchedLabel: String = "",
    val requiresConfirmation: Boolean = false,
    val centerXPercent: Float = -1f,
    val centerYPercent: Float = -1f
)

/**
 * Strictly opt-in Android AccessibilityService for MOSHI Jarvis-style device control.
 * Capabilities (ONLY active when the user explicitly enables "MOSHI Device Control"):
 * - Official GLOBAL_ACTION_* navigation (Home, Back, Recents, Notifications, Quick Settings,
 *   Screenshot, Lock Screen, Power Dialog, Split Screen)
 * - On-demand screen context reading (active app + visible non-password UI elements)
 * - Clicking visible buttons/links by text or contentDescription (with sensitive-label checks)
 * - Typing text into focused or labeled editable input fields (never password fields)
 * - Scrolling containers or dispatching swipe gestures
 * - Normalized coordinate taps via GestureDescription
 *
 * Privacy guardrails:
 * - Zero background keylogging or continuous screen scraping (events only track active package).
 * - Password fields (`isPassword == true`) are strictly masked and never read or auto-filled.
 */
class MoshiAccessibilityService : AccessibilityService(), AccessibilityHelperSlot {

    override fun onServiceConnected() {
        super.onServiceConnected()
        instance = this
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        if (event?.eventType == AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED) {
            val pkg = event.packageName?.toString()?.trim().orEmpty()
            if (pkg.isNotEmpty()) {
                activePackage = pkg
            }
        }
    }

    override fun onInterrupt() {
        // No ongoing speech or event queue to interrupt.
    }

    override fun onDestroy() {
        if (instance === this) {
            instance = null
        }
        super.onDestroy()
    }

    override fun isServiceEnabled(context: Context): Boolean = isEnabled(context)

    override fun performApprovedNavigationAction(action: String): Boolean {
        val globalAction = resolveGlobalAction(action) ?: return false
        return try {
            performGlobalAction(globalAction)
        } catch (_: Exception) {
            false
        }
    }

    /**
     * Collects a bounded, privacy-safe snapshot of visible UI elements on demand.
     * Password fields are masked as "[password hidden]".
     */
    fun captureScreenContext(maxItems: Int = MAX_SCREEN_ITEMS): JSONObject {
        val root = rootInActiveWindow ?: return JSONObject()
            .put("ok", false)
            .put("packageName", activePackage)
            .put("summary", "No active app window available to inspect.")
            .put("elements", JSONArray())

        val elements = JSONArray()
        val summaryParts = mutableListOf<String>()
        var editableCount = 0
        var clickableCount = 0

        try {
            val queue = ArrayDeque<AccessibilityNodeInfo>()
            queue.add(root)
            var visited = 0

            while (queue.isNotEmpty() && elements.length() < maxItems && visited < MAX_NODES_VISITED) {
                val node = queue.removeFirst()
                visited++
                if (!node.isVisibleToUser) continue

                val isPass = node.isPassword
                val rawText = if (isPass) "[password hidden]" else node.text?.toString()?.trim().orEmpty()
                val rawDesc = if (isPass) "" else node.contentDescription?.toString()?.trim().orEmpty()
                val label = rawText.ifEmpty { rawDesc }.take(80)

                val isEditable = node.isEditable && !isPass
                val isClickable = node.isClickable

                if (label.isNotEmpty() || isEditable) {
                    if (isEditable) editableCount++
                    if (isClickable) clickableCount++

                    val obj = JSONObject()
                        .put("label", label.ifEmpty { "Input field" })
                        .put("clickable", isClickable)
                        .put("editable", isEditable)
                        .put("password", isPass)
                    elements.put(obj)

                    if (!isPass && label.isNotEmpty() && summaryParts.size < 14) {
                        summaryParts.add(label)
                    }
                }

                for (i in 0 until node.childCount) {
                    node.getChild(i)?.let { queue.add(it) }
                }
            }
        } catch (_: Exception) {
            // Gracefully return partial snapshot if window closes mid-traversal.
        }

        val appLabel = activePackage.ifEmpty { root.packageName?.toString().orEmpty() }
        val summary = if (summaryParts.isEmpty()) {
            "App '$appLabel' is open ($clickableCount clickable, $editableCount text fields)."
        } else {
            "On $appLabel: ${summaryParts.joinToString(" · ")}"
        }

        return JSONObject()
            .put("ok", true)
            .put("packageName", appLabel)
            .put("clickableCount", clickableCount)
            .put("editableCount", editableCount)
            .put("summary", summary.take(900))
            .put("elements", elements)
    }

    /**
     * Finds and taps a visible node matching [query] (exact match preferred, then contains).
     * When [confirmed] is false and the matched label is sensitive (Send/Pay/Buy/Delete/etc.),
     * returns requiresConfirmation=true instead of tapping automatically.
     */
    fun clickNodeByText(query: String, confirmed: Boolean = false): ScreenActionResult {
        val clean = query.trim()
        if (clean.isEmpty()) {
            return ScreenActionResult(false, "Specify which button or item to tap.")
        }
        val root = rootInActiveWindow
            ?: return ScreenActionResult(false, "No active window available right now.")
        val lowerQuery = clean.lowercase(Locale.ROOT)

        var exactMatch: AccessibilityNodeInfo? = null
        var partialMatch: AccessibilityNodeInfo? = null
        var exactLabel = ""
        var partialLabel = ""

        try {
            val queue = ArrayDeque<AccessibilityNodeInfo>()
            queue.add(root)
            var visited = 0

            while (queue.isNotEmpty() && visited < MAX_NODES_VISITED) {
                val node = queue.removeFirst()
                visited++
                if (!node.isVisibleToUser || node.isPassword) continue

                val text = node.text?.toString()?.trim().orEmpty()
                val desc = node.contentDescription?.toString()?.trim().orEmpty()
                val candidateLabel = text.ifEmpty { desc }

                if (candidateLabel.isNotEmpty()) {
                    val lowerCandidate = candidateLabel.lowercase(Locale.ROOT)
                    if (lowerCandidate == lowerQuery && exactMatch == null) {
                        exactMatch = node
                        exactLabel = candidateLabel
                        break
                    }
                    if (lowerCandidate.contains(lowerQuery) && partialMatch == null) {
                        partialMatch = node
                        partialLabel = candidateLabel
                    }
                }

                for (i in 0 until node.childCount) {
                    node.getChild(i)?.let { queue.add(it) }
                }
            }
        } catch (_: Exception) {
            return ScreenActionResult(false, "Screen changed while searching for '$clean'.")
        }

        val match = exactMatch ?: partialMatch
            ?: return ScreenActionResult(false, "Could not find '$clean' on screen.")
        val label = exactLabel.ifEmpty { partialLabel }.ifEmpty { clean }

        val matchRect = Rect()
        match.getBoundsInScreen(matchRect)
        val dm = resources.displayMetrics
        val cxPct = if (!matchRect.isEmpty && dm.widthPixels > 0) {
            (matchRect.exactCenterX() / dm.widthPixels.toFloat()).coerceIn(0.02f, 0.98f)
        } else {
            -1f
        }
        val cyPct = if (!matchRect.isEmpty && dm.heightPixels > 0) {
            (matchRect.exactCenterY() / dm.heightPixels.toFloat()).coerceIn(0.02f, 0.98f)
        } else {
            -1f
        }

        if (!confirmed && isSensitiveLabel(label)) {
            return ScreenActionResult(
                ok = false,
                message = "Confirm before tapping '$label'.",
                matchedLabel = label,
                requiresConfirmation = true,
                centerXPercent = cxPct,
                centerYPercent = cyPct
            )
        }

        // Walk up to nearest clickable ancestor if node itself is a text child inside a button
        var target: AccessibilityNodeInfo? = match
        var depth = 0
        while (target != null && !target.isClickable && depth < 5) {
            target = target.parent
            depth++
        }
        val clicked = if (target != null && target.isClickable && target.isEnabled) {
            target.performAction(AccessibilityNodeInfo.ACTION_CLICK)
        } else {
            false
        }
        if (clicked) {
            return ScreenActionResult(
                ok = true,
                message = "Tapped '$label'.",
                matchedLabel = label,
                centerXPercent = cxPct,
                centerYPercent = cyPct
            )
        }

        // Fallback: dispatch real touch tap at the visible node center bounds
        if (!matchRect.isEmpty) {
            val gestured = dispatchTapPx(matchRect.exactCenterX(), matchRect.exactCenterY())
            if (gestured) {
                return ScreenActionResult(
                    ok = true,
                    message = "Tapped '$label'.",
                    matchedLabel = label,
                    centerXPercent = cxPct,
                    centerYPercent = cyPct
                )
            }
        }

        return ScreenActionResult(
            ok = false,
            message = "Found '$label', but Android could not tap it.",
            matchedLabel = label,
            centerXPercent = cxPct,
            centerYPercent = cyPct
        )
    }

    /**
     * Types [text] into the currently focused non-password input field, or the field matching
     * [targetQuery] (hint/label/contentDescription). Never types into password fields.
     */
    fun typeIntoField(text: String, targetQuery: String? = null): ScreenActionResult {
        val cleanText = text.take(MAX_TYPE_CHARS)
        if (cleanText.isEmpty()) {
            return ScreenActionResult(false, "Nothing to type.")
        }
        val root = rootInActiveWindow
            ?: return ScreenActionResult(false, "No active window available right now.")

        val queryLower = targetQuery?.trim()?.lowercase(Locale.ROOT).orEmpty()
        var target: AccessibilityNodeInfo? = null

        if (queryLower.isEmpty()) {
            val focused = root.findFocus(AccessibilityNodeInfo.FOCUS_INPUT)
            if (focused != null && focused.isVisibleToUser && focused.isEditable && !focused.isPassword) {
                target = focused
            }
        }

        if (target == null) {
            val queue = ArrayDeque<AccessibilityNodeInfo>()
            queue.add(root)
            var visited = 0
            var firstEditable: AccessibilityNodeInfo? = null

            while (queue.isNotEmpty() && visited < MAX_NODES_VISITED) {
                val node = queue.removeFirst()
                visited++
                if (!node.isVisibleToUser || node.isPassword) continue

                if (node.isEditable) {
                    if (firstEditable == null) firstEditable = node
                    if (queryLower.isNotEmpty()) {
                        val hint = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                            node.hintText?.toString().orEmpty()
                        } else {
                            ""
                        }
                        val desc = node.contentDescription?.toString().orEmpty()
                        val existing = node.text?.toString().orEmpty()
                        val combined = "$hint $desc $existing".lowercase(Locale.ROOT)
                        if (combined.contains(queryLower)) {
                            target = node
                            break
                        }
                    }
                }
                for (i in 0 until node.childCount) {
                    node.getChild(i)?.let { queue.add(it) }
                }
            }
            if (target == null && queryLower.isEmpty()) {
                target = firstEditable
            }
        }

        if (target == null) {
            val hintMsg = if (queryLower.isNotEmpty()) "matching '$targetQuery'" else "on screen"
            return ScreenActionResult(false, "No editable non-password field found $hintMsg.")
        }
        if (target.isPassword) {
            return ScreenActionResult(false, "Aveylo never auto-types into password fields.")
        }

        target.performAction(AccessibilityNodeInfo.ACTION_FOCUS)
        val args = Bundle().apply {
            putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, cleanText)
        }
        val ok = target.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args)
        return if (ok) {
            val targetLabel = if (queryLower.isNotEmpty()) " into '$targetQuery'" else ""
            ScreenActionResult(true, "Typed text$targetLabel.")
        } else {
            ScreenActionResult(false, "Android blocked typing into that field.")
        }
    }

    /**
     * Scrolls the active screen container or dispatches a swipe gesture fallback.
     * [direction]: "DOWN", "UP", "LEFT", or "RIGHT".
     */
    fun scrollScreen(direction: String): ScreenActionResult {
        val dir = direction.uppercase(Locale.ROOT)
        val action = when (dir) {
            "DOWN", "RIGHT" -> AccessibilityNodeInfo.ACTION_SCROLL_FORWARD
            "UP", "LEFT" -> AccessibilityNodeInfo.ACTION_SCROLL_BACKWARD
            else -> return ScreenActionResult(false, "Unknown scroll direction '$direction'.")
        }

        val root = rootInActiveWindow
        if (root != null) {
            val queue = ArrayDeque<AccessibilityNodeInfo>()
            queue.add(root)
            var visited = 0
            while (queue.isNotEmpty() && visited < MAX_NODES_VISITED) {
                val node = queue.removeFirst()
                visited++
                if (node.isVisibleToUser && node.isScrollable) {
                    if (node.performAction(action)) {
                        return ScreenActionResult(true, "Scrolled ${dir.lowercase(Locale.ROOT)}.")
                    }
                }
                for (i in 0 until node.childCount) {
                    node.getChild(i)?.let { queue.add(it) }
                }
            }
        }

        // Fallback: dispatch smooth touch swipe gesture
        val dm = resources.displayMetrics
        val cx = dm.widthPixels * 0.5f
        val cy = dm.heightPixels * 0.5f
        val (sx, sy, ex, ey) = when (dir) {
            "DOWN" -> listOf(cx, dm.heightPixels * 0.72f, cx, dm.heightPixels * 0.28f)
            "UP" -> listOf(cx, dm.heightPixels * 0.28f, cx, dm.heightPixels * 0.72f)
            "LEFT" -> listOf(dm.widthPixels * 0.20f, cy, dm.widthPixels * 0.80f, cy)
            else -> listOf(dm.widthPixels * 0.80f, cy, dm.widthPixels * 0.20f, cy)
        }
        val swiped = dispatchSwipePx(sx, sy, ex, ey, 320L)
        return if (swiped) {
            ScreenActionResult(true, "Scrolled ${dir.lowercase(Locale.ROOT)}.")
        } else {
            ScreenActionResult(false, "Could not scroll ${dir.lowercase(Locale.ROOT)} on this screen.")
        }
    }

    fun dispatchTapPercent(xPercent: Float, yPercent: Float): Boolean {
        val dm = resources.displayMetrics
        val x = (xPercent.coerceIn(0.02f, 0.98f)) * dm.widthPixels
        val y = (yPercent.coerceIn(0.02f, 0.98f)) * dm.heightPixels
        return dispatchTapPx(x, y)
    }

    private fun dispatchTapPx(x: Float, y: Float): Boolean {
        return try {
            val path = Path().apply { moveTo(x, y) }
            val stroke = GestureDescription.StrokeDescription(path, 0L, 60L)
            val gesture = GestureDescription.Builder().addStroke(stroke).build()
            dispatchGesture(gesture, null, null)
        } catch (_: Exception) {
            false
        }
    }

    private fun dispatchSwipePx(
        startX: Float,
        startY: Float,
        endX: Float,
        endY: Float,
        durationMs: Long
    ): Boolean {
        return try {
            val path = Path().apply {
                moveTo(startX, startY)
                lineTo(endX, endY)
            }
            val stroke = GestureDescription.StrokeDescription(path, 0L, durationMs)
            val gesture = GestureDescription.Builder().addStroke(stroke).build()
            dispatchGesture(gesture, null, null)
        } catch (_: Exception) {
            false
        }
    }

    companion object {
        private const val MAX_NODES_VISITED = 220
        private const val MAX_SCREEN_ITEMS = 40
        private const val MAX_TYPE_CHARS = 1000

        private val SENSITIVE_TAP_KEYWORDS = listOf(
            "send",
            "pay",
            "buy",
            "purchase",
            "checkout",
            "place order",
            "delete",
            "uninstall",
            "remove",
            "transfer",
            "confirm payment",
            "bhej"
        )

        @Volatile
        private var instance: MoshiAccessibilityService? = null

        @Volatile
        private var activePackage: String = ""

        @JvmStatic
        fun isRunning(): Boolean = instance != null

        @JvmStatic
        fun getActivePackageName(): String = activePackage

        @JvmStatic
        fun isSensitiveLabel(label: String): Boolean {
            val lower = label.lowercase(Locale.ROOT)
            return SENSITIVE_TAP_KEYWORDS.any { keyword -> lower.contains(keyword) }
        }

        @JvmStatic
        fun isEnabled(context: Context): Boolean {
            if (instance != null) return true
            return try {
                val enabled = Settings.Secure.getString(
                    context.contentResolver,
                    Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES
                ) ?: return false
                val target = "${context.packageName}/${MoshiAccessibilityService::class.java.name}"
                val shortTarget = "${context.packageName}/.accessibility.MoshiAccessibilityService"
                enabled.split(':').any {
                    it.equals(target, ignoreCase = true) || it.equals(shortTarget, ignoreCase = true)
                }
            } catch (_: Exception) {
                false
            }
        }

        @JvmStatic
        fun performAction(action: String): Boolean {
            val svc = instance ?: return false
            return svc.performApprovedNavigationAction(action)
        }

        @JvmStatic
        fun readScreenContext(): JSONObject {
            val svc = instance ?: return JSONObject()
                .put("ok", false)
                .put("packageName", activePackage)
                .put("summary", "Aveylo Device Control is not enabled in Accessibility Settings.")
                .put("elements", JSONArray())
            return svc.captureScreenContext()
        }

        @JvmStatic
        fun tapByText(query: String, confirmed: Boolean = false): ScreenActionResult {
            val svc = instance
                ?: return ScreenActionResult(false, "Enable Aveylo Device Control in Accessibility Settings.")
            return svc.clickNodeByText(query, confirmed)
        }

        @JvmStatic
        fun typeText(text: String, targetQuery: String? = null): ScreenActionResult {
            val svc = instance
                ?: return ScreenActionResult(false, "Enable Aveylo Device Control in Accessibility Settings.")
            return svc.typeIntoField(text, targetQuery)
        }

        @JvmStatic
        fun scroll(direction: String): ScreenActionResult {
            val svc = instance
                ?: return ScreenActionResult(false, "Enable Aveylo Device Control in Accessibility Settings.")
            return svc.scrollScreen(direction)
        }

        @JvmStatic
        fun tapPercent(xPercent: Float, yPercent: Float): Boolean {
            val svc = instance ?: return false
            return svc.dispatchTapPercent(xPercent, yPercent)
        }

        private fun resolveGlobalAction(action: String): Int? = when (action) {
            "GO_HOME" -> GLOBAL_ACTION_HOME
            "GO_BACK" -> GLOBAL_ACTION_BACK
            "RECENTS" -> GLOBAL_ACTION_RECENTS
            "NOTIFICATIONS" -> GLOBAL_ACTION_NOTIFICATIONS
            "QUICK_SETTINGS" -> GLOBAL_ACTION_QUICK_SETTINGS
            "POWER_DIALOG" -> GLOBAL_ACTION_POWER_DIALOG
            "SPLIT_SCREEN" -> GLOBAL_ACTION_TOGGLE_SPLIT_SCREEN
            "LOCK_SCREEN" -> if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                GLOBAL_ACTION_LOCK_SCREEN
            } else {
                null
            }
            "TAKE_SCREENSHOT" -> if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                GLOBAL_ACTION_TAKE_SCREENSHOT
            } else {
                null
            }
            else -> null
        }
    }
}
