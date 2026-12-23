package com.moshi.app

import com.moshi.app.memory.MemoryLogic
import com.moshi.app.memory.NativeMemoryEntry
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class MoshiMemoryLogicTest {
    @Test
    fun deduplicatesCaseInsensitivelyAndFiltersByTokens() {
        val (first, list1) = MemoryLogic.upsertInList(
            existing = emptyList(),
            keyRaw = "favorite_drink",
            valueRaw = "Cold brew",
            categoryRaw = "preference",
            sourceRaw = "user",
            nowMs = 1000L
        )
        assertEquals(1, list1.size)

        val (updated, list2) = MemoryLogic.upsertInList(
            existing = list1,
            keyRaw = "Favorite_Drink",
            valueRaw = "Masala chai",
            categoryRaw = "preference",
            sourceRaw = "assistant",
            nowMs = 2000L
        )
        assertEquals(1, list2.size)
        assertEquals(first.id, updated.id)
        assertEquals("Masala chai", list2.first().value)

        val (_, list3) = MemoryLogic.upsertInList(
            existing = list2,
            keyRaw = "wake_time",
            valueRaw = "07:00 AM",
            categoryRaw = "routine",
            sourceRaw = "user",
            nowMs = 3000L
        )
        assertEquals(2, list3.size)
        val filtered = MemoryLogic.filterEntries(list3, "chai")
        assertEquals(1, filtered.size)
        assertEquals("Masala chai", filtered.first().value)

        assertEquals("fact", MemoryLogic.normalizeCategory("invalid_category"))
        assertEquals("user", MemoryLogic.normalizeSource("unknown"))
        assertTrue(MemoryLogic.filterEntries(list3, "").size == 2)
    }

    @Test(expected = IllegalArgumentException::class)
    fun rejectsBlankKeyOrValue() {
        MemoryLogic.upsertInList(emptyList<NativeMemoryEntry>(), "   ", "value")
    }
}
