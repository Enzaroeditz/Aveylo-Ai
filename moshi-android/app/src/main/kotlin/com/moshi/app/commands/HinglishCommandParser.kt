package com.moshi.app.commands

import com.moshi.app.actions.MobileActions
import com.moshi.app.legacy.CommandParserContract
import com.moshi.app.legacy.ParsedAppCommand
import org.json.JSONObject
import java.util.Locale

data class PrimeContactRecord(
    val name: String,
    val number: String
)

/**
 * Phase D implementation of OLD MYRA CommandParser.kt adapted to CommandParserContract.
 * Supports offline English + Hindi/Hinglish intents and enforces MobileActions confirmation rules
 * for every sensitive operation (call, SMS, WhatsApp, prime contact messaging).
 */
class HinglishCommandParser : CommandParserContract {

    override fun parse(text: String): ParsedAppCommand? {
        val rawTrimmed = text.trim()
        if (rawTrimmed.isEmpty() || rawTrimmed.length > MAX_COMMAND_CHARS) return null
        val cleaned = normalizeUtterance(rawTrimmed)
        if (cleaned.isEmpty()) return null
        val lower = cleaned.lowercase(Locale.ROOT).replace(Regex("\\s+"), " ")

        // 1. YouTube & Web searches (check before generic "open <app>" so "search youtube ..." matches properly)
        for (pattern in YOUTUBE_SEARCH_PATTERNS) {
            val match = pattern.find(lower)
            if (match != null) {
                val query = sanitizeParam(match.groupValues[1], 240)
                if (query.isNotEmpty()) {
                    return ParsedAppCommand(
                        type = "SEARCH_YOUTUBE",
                        params = mapOf("query" to query),
                        requiresConfirmation = false
                    )
                }
            }
        }
        for (pattern in WEB_SEARCH_PATTERNS) {
            val match = pattern.find(lower)
            if (match != null) {
                val query = sanitizeParam(match.groupValues[1], 240)
                if (query.isNotEmpty()) {
                    return ParsedAppCommand(
                        type = "SEARCH_WEB",
                        params = mapOf("query" to query),
                        requiresConfirmation = false
                    )
                }
            }
        }

        // 2. Prime contacts (English + Hinglish)
        if (lower.contains("close friend") ||
            lower.contains("prime contact") ||
            lower.contains("first contact") ||
            lower.contains("my love") ||
            lower.contains("meri jaan") ||
            JAAN_WORD_PATTERN.containsMatchIn(lower)
        ) {
            if (lower.contains("call") || lower.contains("phone")) {
                return ParsedAppCommand("PRIME_CALL", mapOf("index" to "0"), requiresConfirmation = true)
            }
            if (lower.contains("message") || lower.contains("sms") || lower.contains("msg") || lower.contains("whatsapp")) {
                return ParsedAppCommand("PRIME_MSG", mapOf("index" to "0"), requiresConfirmation = true)
            }
        }
        if (lower.contains("second contact")) {
            if (lower.contains("call") || lower.contains("phone")) {
                return ParsedAppCommand("PRIME_CALL", mapOf("index" to "1"), requiresConfirmation = true)
            }
            if (lower.contains("message") || lower.contains("sms") || lower.contains("msg")) {
                return ParsedAppCommand("PRIME_MSG", mapOf("index" to "1"), requiresConfirmation = true)
            }
        }

        // 3. WhatsApp message
        for (pattern in WHATSAPP_PATTERNS) {
            val match = pattern.find(lower)
            if (match != null) {
                val recipient = sanitizeParam(match.groupValues.getOrNull(1).orEmpty(), 80)
                val message = sanitizeParam(match.groupValues.getOrNull(2).orEmpty(), 1000)
                if (recipient.isNotEmpty()) {
                    return ParsedAppCommand(
                        type = "WHATSAPP_MSG",
                        params = mapOf("name" to recipient, "message" to message),
                        requiresConfirmation = true
                    )
                }
            }
        }

        // 4. Call / Dial
        for (pattern in CALL_PATTERNS) {
            val match = pattern.find(lower)
            if (match != null) {
                val target = sanitizeParam(match.groupValues[1], 80)
                if (target.isNotEmpty()) {
                    return ParsedAppCommand(
                        type = "CALL",
                        params = mapOf("name" to target, "number" to ""),
                        requiresConfirmation = true
                    )
                }
            }
        }

        // 5. SMS
        for (pattern in SMS_PATTERNS) {
            val match = pattern.find(lower)
            if (match != null) {
                val target = sanitizeParam(match.groupValues.getOrNull(1).orEmpty(), 80)
                val body = sanitizeParam(match.groupValues.getOrNull(2).orEmpty(), 1000)
                if (target.isNotEmpty()) {
                    return ParsedAppCommand(
                        type = "SMS",
                        params = mapOf("name" to target, "message" to body),
                        requiresConfirmation = true
                    )
                }
            }
        }

        // 6. Hardware & system controls (check before generic "open <app>" / "<app> kholo")
        if (lower.contains("volume up") ||
            lower.contains("increase volume") ||
            lower.contains("raise volume") ||
            lower.contains("turn up volume") ||
            lower.contains("turn up the volume") ||
            lower.contains("volume badhao") ||
            lower.contains("sound badhao")
        ) {
            return ParsedAppCommand("VOLUME_UP")
        }
        if (lower.contains("volume down") ||
            lower.contains("decrease volume") ||
            lower.contains("lower volume") ||
            lower.contains("turn down volume") ||
            lower.contains("turn down the volume") ||
            lower.contains("volume kam") ||
            lower.contains("sound kam")
        ) {
            return ParsedAppCommand("VOLUME_DOWN")
        }
        if (lower.contains("torch on") ||
            lower.contains("flashlight on") ||
            lower.contains("turn on flashlight") ||
            lower.contains("turn on the flashlight") ||
            lower.contains("turn on torch") ||
            lower.contains("turn on the torch") ||
            lower.contains("torch jalao") ||
            lower.contains("light on karo")
        ) {
            return ParsedAppCommand("FLASHLIGHT_ON")
        }
        if (lower.contains("torch off") ||
            lower.contains("flashlight off") ||
            lower.contains("turn off flashlight") ||
            lower.contains("turn off the flashlight") ||
            lower.contains("turn off torch") ||
            lower.contains("turn off the torch") ||
            lower.contains("torch band") ||
            lower.contains("light off")
        ) {
            return ParsedAppCommand("FLASHLIGHT_OFF")
        }
        if (lower.contains("wifi on") ||
            lower.contains("wi-fi on") ||
            lower.contains("turn on wifi") ||
            lower.contains("turn on wi-fi") ||
            lower.contains("wifi on karo")
        ) {
            return ParsedAppCommand("WIFI_ON")
        }
        if (lower.contains("wifi off") ||
            lower.contains("wi-fi off") ||
            lower.contains("turn off wifi") ||
            lower.contains("turn off wi-fi") ||
            lower.contains("wifi band")
        ) {
            return ParsedAppCommand("WIFI_OFF")
        }
        if (lower.contains("bluetooth on") ||
            lower.contains("turn on bluetooth") ||
            lower.contains("bluetooth on karo")
        ) {
            return ParsedAppCommand("BLUETOOTH_ON")
        }
        if (lower.contains("bluetooth off") ||
            lower.contains("turn off bluetooth") ||
            lower.contains("bluetooth band")
        ) {
            return ParsedAppCommand("BLUETOOTH_OFF")
        }
        if (lower.contains("mute volume") ||
            lower.contains("mute phone") ||
            lower.contains("mute my phone") ||
            lower.contains("sound band")
        ) {
            return ParsedAppCommand("VOLUME_MUTE")
        }

        // 7. Opt-in Accessibility global device navigation commands
        if (lower == "go home" || lower == "home" || lower.contains("home screen") || lower.contains("home jao")) {
            return ParsedAppCommand("GO_HOME")
        }
        if (lower == "go back" || lower == "back" || lower.contains("back jao") || lower.contains("peeche jao")) {
            return ParsedAppCommand("GO_BACK")
        }
        if (lower.contains("recent apps") || lower == "recents" || lower.contains("open recents") || lower.contains("recent kholo")) {
            return ParsedAppCommand("RECENTS")
        }
        if (lower.contains("quick settings") || lower.contains("control center") || lower.contains("notification panel")) {
            return ParsedAppCommand("QUICK_SETTINGS")
        }
        if (lower.contains("open notification") || lower.contains("show notification") || lower.contains("notifications kholo") || lower == "notifications") {
            return ParsedAppCommand("NOTIFICATIONS")
        }
        if (lower.contains("screenshot") || lower.contains("screen shot")) {
            return ParsedAppCommand("TAKE_SCREENSHOT")
        }
        if (lower.contains("lock screen") || lower.contains("lock phone") || lower.contains("lock my phone") || lower.contains("screen lock")) {
            return ParsedAppCommand("LOCK_SCREEN")
        }
        if (lower.contains("power menu") || lower.contains("power dialog")) {
            return ParsedAppCommand("POWER_DIALOG")
        }
        if (lower.contains("split screen")) {
            return ParsedAppCommand("SPLIT_SCREEN")
        }

        // 8. Opt-in Accessibility interactive screen controls (read, scroll, tap text, type text)
        if (lower.contains("read screen") ||
            lower.contains("read my screen") ||
            lower.contains("read the screen") ||
            lower.contains("check my screen") ||
            lower.contains("what is on screen") ||
            lower.contains("what is on my screen") ||
            lower.contains("what's on screen") ||
            lower.contains("what's on my screen") ||
            lower.contains("screen padho") ||
            lower.contains("screen dekho")
        ) {
            return ParsedAppCommand("READ_SCREEN")
        }
        if (lower.contains("scroll down") || lower.contains("neeche scroll") || lower.contains("niche scroll")) {
            return ParsedAppCommand("SCROLL_DOWN")
        }
        if (lower.contains("scroll up") || lower.contains("upar scroll")) {
            return ParsedAppCommand("SCROLL_UP")
        }
        if (lower.contains("scroll left") || lower.contains("left scroll")) {
            return ParsedAppCommand("SCROLL_LEFT")
        }
        if (lower.contains("scroll right") || lower.contains("right scroll")) {
            return ParsedAppCommand("SCROLL_RIGHT")
        }
        for (pattern in TYPE_IN_FIELD_PATTERNS) {
            val match = pattern.find(cleaned)
            if (match != null) {
                val value = sanitizeParam(match.groupValues[1], 500)
                val target = sanitizeParam(match.groupValues[2], 80)
                if (value.isNotEmpty()) {
                    return ParsedAppCommand(
                        type = "TYPE_TEXT",
                        params = mapOf("text" to value, "target" to target),
                        requiresConfirmation = false
                    )
                }
            }
        }
        for (pattern in TYPE_TEXT_PATTERNS) {
            val match = pattern.find(cleaned)
            if (match != null) {
                val value = sanitizeParam(match.groupValues[1], 500)
                if (value.isNotEmpty()) {
                    return ParsedAppCommand(
                        type = "TYPE_TEXT",
                        params = mapOf("text" to value, "target" to ""),
                        requiresConfirmation = false
                    )
                }
            }
        }
        for (pattern in TAP_TEXT_PATTERNS) {
            val match = pattern.find(cleaned)
            if (match != null) {
                val target = sanitizeParam(match.groupValues[1], 80)
                if (target.isNotEmpty()) {
                    return ParsedAppCommand(
                        type = "TAP_TEXT",
                        params = mapOf("target" to target),
                        requiresConfirmation = false
                    )
                }
            }
        }

        // 9. Open App (fallback after system/navigation intents so "notifications kholo" / "open recents" win)
        for (pattern in OPEN_APP_PATTERNS) {
            val match = pattern.find(lower)
            if (match != null) {
                val appName = sanitizeParam(
                    match.groupValues[1].replace(Regex("^(?:the|my)\\s+"), ""),
                    80
                )
                if (appName.isNotEmpty()) {
                    return ParsedAppCommand(
                        type = "OPEN_APP",
                        params = mapOf("app_name" to appName),
                        requiresConfirmation = false
                    )
                }
            }
        }

        return null
    }

    private fun normalizeUtterance(input: String): String {
        var result = input
            .replace(Regex("\\s+"), " ")
            .trim()
            .trimEnd('.', '!', '?', ',', ';', ':')
            .trim()
        result = result
            .replace(Regex("^(?:(?:hey|hello|okay|ok)\\s+)?(?:aveylo|avelo|availo|अवेयलो)[,\\s]+", RegexOption.IGNORE_CASE), "")
            .replace(Regex("^(?:please|can you|could you|just)\\s+", RegexOption.IGNORE_CASE), "")
            .trim()
        return result
    }

    /**
     * Converts a parsed command into a MobileActions JSON payload when backed by MobileActions,
     * returning null if handled by DeviceControlExecutor (volume/torch/settings panels).
     */
    fun toMobileActionJson(
        command: ParsedAppCommand,
        primeContacts: List<PrimeContactRecord> = emptyList()
    ): JSONObject? {
        return when (command.type) {
            "OPEN_APP" -> JSONObject()
                .put("action", "open_app")
                .put("app", command.params["app_name"].orEmpty())

            "SEARCH_YOUTUBE" -> JSONObject()
                .put("action", "search_youtube")
                .put("query", command.params["query"].orEmpty())

            "SEARCH_WEB" -> JSONObject()
                .put("action", "search_web")
                .put("query", command.params["query"].orEmpty())

            "CALL" -> JSONObject()
                .put("action", "call_phone_dial")
                .put("recipient", command.params["name"].orEmpty().ifEmpty { command.params["number"].orEmpty() })

            "SMS" -> JSONObject()
                .put("action", "sms_draft")
                .put("recipient", command.params["name"].orEmpty())
                .put("message", command.params["message"].orEmpty())

            "WHATSAPP_MSG" -> JSONObject()
                .put("action", "whatsapp_message")
                .put("recipient", command.params["name"].orEmpty())
                .put("message", command.params["message"].orEmpty().ifEmpty { "Hi" })

            "PRIME_CALL" -> {
                val idx = command.params["index"]?.toIntOrNull() ?: 0
                val contact = primeContacts.getOrNull(idx) ?: return null
                JSONObject()
                    .put("action", "call_phone_dial")
                    .put("recipient", contact.number.ifBlank { contact.name })
            }

            "PRIME_MSG" -> {
                val idx = command.params["index"]?.toIntOrNull() ?: 0
                val contact = primeContacts.getOrNull(idx) ?: return null
                JSONObject()
                    .put("action", "sms_draft")
                    .put("recipient", contact.number.ifBlank { contact.name })
                    .put("message", command.params["message"].orEmpty())
            }

            else -> null
        }?.takeIf { MobileActions.isActionSupported(it.optString("action")) }
    }

    private fun sanitizeParam(raw: String, maxLen: Int): String =
        raw.trim().replace(Regex("[\\r\\n\\t]+"), " ").take(maxLen)

    companion object {
        private const val MAX_COMMAND_CHARS = 500
        private val JAAN_WORD_PATTERN = Regex("\\bjaan\\b")

        private val YOUTUBE_SEARCH_PATTERNS = listOf(
            Regex("^search youtube (?:for )?(.+)$"),
            Regex("^youtube (?:pe|par) search karo (.+)$"),
            Regex("^play (.+) on youtube$")
        )

        private val WEB_SEARCH_PATTERNS = listOf(
            Regex("^search (?:google|web) (?:for )?(.+)$"),
            Regex("^google (?:karo|search) (.+)$")
        )

        private val WHATSAPP_PATTERNS = listOf(
            Regex("^whatsapp (?:to )?([\\w+ .-]+?)(?: saying | message | msg )(.+)$"),
            Regex("^whatsapp karo ([\\w+ .-]+?) ko$"),
            Regex("^whatsapp ([\\w+ .-]+)$"),
            Regex("^wa msg ([\\w+ .-]+)$")
        )

        private val CALL_PATTERNS = listOf(
            Regex("^call ([\\w+ .-]+)$"),
            Regex("^dial ([\\w+ .-]+)$"),
            Regex("^([\\w+ .-]+?) ko call karo$"),
            Regex("^phone karo ([\\w+ .-]+)$")
        )

        private val SMS_PATTERNS = listOf(
            Regex("^send sms to ([\\w+ .-]+?)(?: saying | message | msg )(.+)$"),
            Regex("^send sms to ([\\w+ .-]+)$"),
            Regex("^sms bhejo ([\\w+ .-]+?) ko$"),
            Regex("^text ([\\w+ .-]+)$")
        )

        private val OPEN_APP_PATTERNS = listOf(
            Regex("^open ([a-z0-9 ._+-]+)$"),
            Regex("^launch ([a-z0-9 ._+-]+)$"),
            Regex("^([a-z0-9 ._+-]+?) kholo$"),
            Regex("^([a-z0-9 ._+-]+?) open karo$")
        )

        private val TAP_TEXT_PATTERNS = listOf(
            Regex("^(?:tap|click|press)(?: on)? (.+)$", RegexOption.IGNORE_CASE),
            Regex("^(.+?) (?:par|pe) (?:click|tap) karo$", RegexOption.IGNORE_CASE),
            Regex("^(.+?) dabao$", RegexOption.IGNORE_CASE)
        )

        private val TYPE_IN_FIELD_PATTERNS = listOf(
            Regex("^(?:type|write|enter) (.+?) (?:in|into) (.+)$", RegexOption.IGNORE_CASE)
        )

        private val TYPE_TEXT_PATTERNS = listOf(
            Regex("^(?:type|write|enter|likho) (.+)$", RegexOption.IGNORE_CASE)
        )
    }
}
