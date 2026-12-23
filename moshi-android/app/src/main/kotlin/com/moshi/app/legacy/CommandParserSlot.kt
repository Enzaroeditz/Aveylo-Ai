package com.moshi.app.legacy

/**
 * PHASE D INTEGRATION SLOT — OLD MYRA CommandParser.kt & AppCommand.kt
 *
 * Compatible mirror of com.myra.assistant.model.AppCommand so Phase D can port
 * offline Hindi/Hinglish/English command parsing and route sensitive commands
 * through MobileActions confirmation gates.
 */
data class ParsedAppCommand(
    val type: String,
    val params: Map<String, String> = emptyMap(),
    val requiresConfirmation: Boolean = false
)

interface CommandParserContract {
    fun parse(text: String): ParsedAppCommand?
}

/**
 * Phase C placeholder parser; delegates to Phase D integration.
 */
class PendingPhaseDCommandParserSlot : CommandParserContract {
    override fun parse(text: String): ParsedAppCommand? = null
}
