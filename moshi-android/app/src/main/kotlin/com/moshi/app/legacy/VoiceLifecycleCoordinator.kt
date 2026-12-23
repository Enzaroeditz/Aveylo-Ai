package com.moshi.app.legacy

/**
 * Coordinates Android Foreground Service lifecycle, Phase D native AudioEngine state,
 * network availability, and MOSHI's 6 CharacterStates without conflicting updates.
 */
enum class MoshiCharacterState {
    IDLE,
    LISTENING,
    THINKING,
    SPEAKING,
    SLEEPING,
    OFFLINE
}

interface VoiceLifecycleListener {
    fun onCharacterStateChanged(state: MoshiCharacterState)
}

class VoiceLifecycleCoordinator(
    private val listener: VoiceLifecycleListener
) {
    private var isOnline: Boolean = true
    private var isMicActive: Boolean = false
    private var isMuted: Boolean = false
    private var isThinking: Boolean = false
    private var isSpeaking: Boolean = false
    private var isSleeping: Boolean = false
    private var currentState: MoshiCharacterState = MoshiCharacterState.IDLE

    @Synchronized
    fun update(
        online: Boolean = this.isOnline,
        micActive: Boolean = this.isMicActive,
        muted: Boolean = this.isMuted,
        thinking: Boolean = this.isThinking,
        speaking: Boolean = this.isSpeaking,
        sleeping: Boolean = this.isSleeping
    ): MoshiCharacterState {
        isOnline = online
        isMicActive = micActive
        isMuted = muted
        isThinking = thinking
        isSpeaking = speaking
        isSleeping = sleeping

        val next = when {
            !isOnline -> MoshiCharacterState.OFFLINE
            isSpeaking -> MoshiCharacterState.SPEAKING
            isThinking -> MoshiCharacterState.THINKING
            isMicActive && !isMuted -> MoshiCharacterState.LISTENING
            isSleeping -> MoshiCharacterState.SLEEPING
            else -> MoshiCharacterState.IDLE
        }

        if (next != currentState) {
            currentState = next
            listener.onCharacterStateChanged(next)
        }
        return currentState
    }

    @Synchronized
    fun getState(): MoshiCharacterState = currentState
}
