package com.moshi.app

import com.moshi.app.legacy.MoshiCharacterState
import com.moshi.app.legacy.VoiceLifecycleCoordinator
import com.moshi.app.legacy.VoiceLifecycleListener
import org.junit.Assert.assertEquals
import org.junit.Test

class VoiceLifecycleCoordinatorTest {
    @Test
    fun prioritizesOfflineSpeakingThinkingListeningSleepingAndIdle() {
        val transitions = mutableListOf<MoshiCharacterState>()
        val coordinator = VoiceLifecycleCoordinator(object : VoiceLifecycleListener {
            override fun onCharacterStateChanged(state: MoshiCharacterState) {
                transitions.add(state)
            }
        })

        assertEquals(MoshiCharacterState.LISTENING, coordinator.update(micActive = true, muted = false))
        assertEquals(MoshiCharacterState.THINKING, coordinator.update(thinking = true))
        assertEquals(MoshiCharacterState.SPEAKING, coordinator.update(speaking = true))
        assertEquals(MoshiCharacterState.OFFLINE, coordinator.update(online = false))
        assertEquals(
            MoshiCharacterState.SLEEPING,
            coordinator.update(online = true, micActive = false, thinking = false, speaking = false, sleeping = true)
        )
        assertEquals(MoshiCharacterState.IDLE, coordinator.update(sleeping = false))

        assertEquals(
            listOf(
                MoshiCharacterState.LISTENING,
                MoshiCharacterState.THINKING,
                MoshiCharacterState.SPEAKING,
                MoshiCharacterState.OFFLINE,
                MoshiCharacterState.SLEEPING,
                MoshiCharacterState.IDLE
            ),
            transitions
        )
    }
}
