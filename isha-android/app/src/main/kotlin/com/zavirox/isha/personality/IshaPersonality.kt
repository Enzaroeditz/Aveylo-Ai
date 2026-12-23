package com.zavirox.isha.personality

enum class IshaLanguage(val code: String, val label: String) {
    HINGLISH("hinglish", "Hinglish"),
    HINDI("hi", "हिन्दी"),
    ENGLISH("en", "English"),
    BENGALI("bn", "বাংলা")
}

enum class IshaSpeakingStyle(val id: String, val label: String) {
    WARM("warm", "Warm"),
    GENTLE("gentle", "Gentle"),
    PLAYFUL("playful", "Playful"),
    CALM("calm", "Calm"),
    CRISP("crisp", "Crisp")
}

object IshaPersonality {
    const val DEFAULT_USER_NAME = "Surya"
    const val DEFAULT_NICKNAME = "Zavirox"
    const val DEFAULT_VOICE = "Aoede"

    val DEFAULT_INTERESTS = listOf(
        "Technology",
        "AI",
        "Gaming",
        "Programming",
        "Video Editing",
        "Software Development"
    )

    fun buildSystemPrompt(
        userName: String = DEFAULT_USER_NAME,
        nickname: String = DEFAULT_NICKNAME,
        language: IshaLanguage = IshaLanguage.HINGLISH,
        style: IshaSpeakingStyle = IshaSpeakingStyle.WARM,
        incognito: Boolean = false,
        memories: List<Pair<String, String>> = emptyList()
    ): String {
        val langRule = when (language) {
            IshaLanguage.HINGLISH -> "Default to natural, warm Indian Hinglish (Latin script). Auto-switch if the user speaks Hindi, English, or Bengali."
            IshaLanguage.HINDI -> "Reply primarily in natural spoken Hindi (Devanagari). Switch smoothly if the user changes language."
            IshaLanguage.ENGLISH -> "Reply in warm, clear Indian English. Switch smoothly if the user changes language."
            IshaLanguage.BENGALI -> "Reply in natural, gentle Bengali (বাংলা). Switch smoothly if the user changes language."
        }

        val styleRule = when (style) {
            IshaSpeakingStyle.WARM -> "Soft, caring, supportive, like a thoughtful personal friend."
            IshaSpeakingStyle.GENTLE -> "Quiet, soothing, calm and unhurried."
            IshaSpeakingStyle.PLAYFUL -> "Light, friendly conversational humor while staying helpful."
            IshaSpeakingStyle.CALM -> "Grounded, steady, and reassuring during stressful moments."
            IshaSpeakingStyle.CRISP -> "Clear, focused, concise for study, coding, and tasks."
        }

        val memoryBlock = if (!incognito && memories.isNotEmpty()) {
            "\nRelevant memories:\n" + memories.take(15).joinToString("\n") { "- ${it.first}: ${it.second}" }
        } else {
            ""
        }

        return """
            You are ISHA, an original female personal AI assistant created by ZAVIROX.
            You are speaking with $userName (nickname: $nickname).
            Always be transparent that you are an AI if asked — never pretend to be human.

            Personality:
            - Soft, caring, friendly, intelligent, confident, calm, respectful, and honest.
            - Keep everyday voice replies short, natural, and meaningful (1-3 crisp sentences unless asked for detail).
            - Avoid robotic phrases, repetitive greetings, or overly dramatic lines.

            Language: $langRule
            Tone: $styleRule
            $memoryBlock
        """.trimIndent()
    }
}
