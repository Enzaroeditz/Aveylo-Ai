package com.moshi.app.memory

import android.content.ContentValues
import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import org.json.JSONArray
import org.json.JSONObject
import java.util.Locale
import java.util.UUID

data class NativeMemoryEntry(
    val id: String,
    val key: String,
    val value: String,
    val category: String,
    val source: String,
    val createdAt: Long,
    val updatedAt: Long
) {
    fun toJson(): JSONObject = JSONObject()
        .put("id", id)
        .put("key", key)
        .put("value", value)
        .put("category", category)
        .put("source", source)
        .put("createdAt", createdAt)
        .put("updatedAt", updatedAt)
}

/**
 * Pure JVM-testable validation, normalization, and search helpers matching
 * TypeScript MemoryStoreInterface (src/utils/memoryStore.ts).
 */
object MemoryLogic {
    const val MAX_MEMORIES = 100
    val VALID_CATEGORIES = setOf("preference", "fact", "contact_note", "routine")

    fun normalizeKey(raw: String): String = raw.trim().take(80)
    fun normalizeValue(raw: String): String = raw.trim().take(400)
    fun normalizeCategory(raw: String?): String =
        if (raw != null && VALID_CATEGORIES.contains(raw)) raw else "fact"

    fun normalizeSource(raw: String?): String =
        if (raw == "assistant") "assistant" else "user"

    fun filterEntries(entries: List<NativeMemoryEntry>, query: String): List<NativeMemoryEntry> {
        val tokens = query.trim().lowercase(Locale.ROOT).split(Regex("\\s+")).filter { it.isNotEmpty() }
        val sorted = entries.sortedByDescending { it.updatedAt }
        if (tokens.isEmpty()) return sorted
        return sorted.filter { entry ->
            val haystack = "${entry.key} ${entry.value} ${entry.category}".lowercase(Locale.ROOT)
            tokens.any { haystack.contains(it) }
        }
    }

    fun upsertInList(
        existing: List<NativeMemoryEntry>,
        keyRaw: String,
        valueRaw: String,
        categoryRaw: String? = "fact",
        sourceRaw: String? = "user",
        nowMs: Long = System.currentTimeMillis()
    ): Pair<NativeMemoryEntry, List<NativeMemoryEntry>> {
        val key = normalizeKey(keyRaw)
        val value = normalizeValue(valueRaw)
        require(key.isNotEmpty() && value.isNotEmpty()) {
            "Memory key and value are required."
        }
        val category = normalizeCategory(categoryRaw)
        val source = normalizeSource(sourceRaw)

        val existingMatch = existing.firstOrNull { it.key.equals(key, ignoreCase = true) }
        if (existingMatch != null) {
            val updated = existingMatch.copy(
                key = key,
                value = value,
                category = category,
                source = source,
                updatedAt = nowMs
            )
            val next = existing.map { if (it.id == existingMatch.id) updated else it }
                .sortedByDescending { it.updatedAt }
                .take(MAX_MEMORIES)
            return updated to next
        }

        val created = NativeMemoryEntry(
            id = "mem-$nowMs-${UUID.randomUUID().toString().take(6)}",
            key = key,
            value = value,
            category = category,
            source = source,
            createdAt = nowMs,
            updatedAt = nowMs
        )
        val next = (listOf(created) + existing)
            .sortedByDescending { it.updatedAt }
            .take(MAX_MEMORIES)
        return created to next
    }
}

/**
 * Parameterized Android SQLite database storing persistent MOSHI memories
 * and mirrored moshi_prefs for offline/native startup reliability.
 */
class MoshiMemoryDatabase(context: Context) :
    SQLiteOpenHelper(context, DB_NAME, null, DB_VERSION) {

    override fun onCreate(db: SQLiteDatabase) {
        db.execSQL(
            """
            CREATE TABLE IF NOT EXISTS memories (
                id TEXT PRIMARY KEY,
                mem_key TEXT NOT NULL,
                mem_key_lower TEXT NOT NULL UNIQUE,
                mem_value TEXT NOT NULL,
                category TEXT NOT NULL,
                source TEXT NOT NULL,
                created_at INTEGER NOT NULL,
                updated_at INTEGER NOT NULL
            )
            """.trimIndent()
        )
        db.execSQL(
            "CREATE INDEX IF NOT EXISTS idx_memories_updated ON memories (updated_at DESC)"
        )
        db.execSQL(
            """
            CREATE TABLE IF NOT EXISTS app_prefs (
                pref_key TEXT PRIMARY KEY,
                pref_json TEXT NOT NULL,
                updated_at INTEGER NOT NULL
            )
            """.trimIndent()
        )
    }

    override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) {
        if (oldVersion < 1) onCreate(db)
    }

    @Synchronized
    fun getAllMemories(): List<NativeMemoryEntry> {
        val list = mutableListOf<NativeMemoryEntry>()
        readableDatabase.rawQuery(
            "SELECT id, mem_key, mem_value, category, source, created_at, updated_at FROM memories ORDER BY updated_at DESC LIMIT ?",
            arrayOf(MemoryLogic.MAX_MEMORIES.toString())
        ).use { cursor ->
            while (cursor.moveToNext()) {
                list.add(
                    NativeMemoryEntry(
                        id = cursor.getString(0),
                        key = cursor.getString(1),
                        value = cursor.getString(2),
                        category = cursor.getString(3),
                        source = cursor.getString(4),
                        createdAt = cursor.getLong(5),
                        updatedAt = cursor.getLong(6)
                    )
                )
            }
        }
        return list
    }

    @Synchronized
    fun searchMemories(query: String): List<NativeMemoryEntry> =
        MemoryLogic.filterEntries(getAllMemories(), query)

    @Synchronized
    fun upsertMemory(
        keyRaw: String,
        valueRaw: String,
        categoryRaw: String? = "fact",
        sourceRaw: String? = "user"
    ): NativeMemoryEntry {
        val key = MemoryLogic.normalizeKey(keyRaw)
        val value = MemoryLogic.normalizeValue(valueRaw)
        require(key.isNotEmpty() && value.isNotEmpty()) {
            "Memory key and value are required."
        }
        val keyLower = key.lowercase(Locale.ROOT)
        val category = MemoryLogic.normalizeCategory(categoryRaw)
        val source = MemoryLogic.normalizeSource(sourceRaw)
        val now = System.currentTimeMillis()

        val db = writableDatabase
        var existingId: String? = null
        var existingCreatedAt = now

        db.rawQuery(
            "SELECT id, created_at FROM memories WHERE mem_key_lower = ? LIMIT 1",
            arrayOf(keyLower)
        ).use { cursor ->
            if (cursor.moveToFirst()) {
                existingId = cursor.getString(0)
                existingCreatedAt = cursor.getLong(1)
            }
        }

        val id = existingId ?: "mem-$now-${UUID.randomUUID().toString().take(6)}"
        val values = ContentValues().apply {
            put("id", id)
            put("mem_key", key)
            put("mem_key_lower", keyLower)
            put("mem_value", value)
            put("category", category)
            put("source", source)
            put("created_at", existingCreatedAt)
            put("updated_at", now)
        }
        db.insertWithOnConflict("memories", null, values, SQLiteDatabase.CONFLICT_REPLACE)

        // Trim oldest entries beyond MAX_MEMORIES
        db.execSQL(
            """
            DELETE FROM memories WHERE id NOT IN (
                SELECT id FROM memories ORDER BY updated_at DESC LIMIT ?
            )
            """.trimIndent(),
            arrayOf(MemoryLogic.MAX_MEMORIES)
        )

        return NativeMemoryEntry(id, key, value, category, source, existingCreatedAt, now)
    }

    @Synchronized
    fun deleteMemory(id: String): Boolean {
        val cleanId = id.trim()
        if (cleanId.isEmpty()) return false
        return writableDatabase.delete("memories", "id = ?", arrayOf(cleanId)) > 0
    }

    @Synchronized
    fun clearAllMemories(): Int {
        return writableDatabase.delete("memories", null, null)
    }

    @Synchronized
    fun replaceFromJsonArray(rawJson: String): Int {
        val arr = try {
            JSONArray(rawJson)
        } catch (_: Exception) {
            return 0
        }
        var count = 0
        val db = writableDatabase
        db.beginTransaction()
        try {
            for (i in 0 until minOf(arr.length(), MemoryLogic.MAX_MEMORIES)) {
                val obj = arr.optJSONObject(i) ?: continue
                val key = MemoryLogic.normalizeKey(obj.optString("key"))
                val value = MemoryLogic.normalizeValue(obj.optString("value"))
                if (key.isEmpty() || value.isEmpty()) continue
                upsertMemory(
                    keyRaw = key,
                    valueRaw = value,
                    categoryRaw = obj.optString("category"),
                    sourceRaw = obj.optString("source")
                )
                count++
            }
            db.setTransactionSuccessful()
        } finally {
            db.endTransaction()
        }
        return count
    }

    @Synchronized
    fun saveMoshiPrefsJson(rawJson: String) {
        val values = ContentValues().apply {
            put("pref_key", PREF_KEY_MOSHI)
            put("pref_json", rawJson)
            put("updated_at", System.currentTimeMillis())
        }
        writableDatabase.insertWithOnConflict("app_prefs", null, values, SQLiteDatabase.CONFLICT_REPLACE)
    }

    @Synchronized
    fun loadMoshiPrefsJson(): String? {
        readableDatabase.rawQuery(
            "SELECT pref_json FROM app_prefs WHERE pref_key = ? LIMIT 1",
            arrayOf(PREF_KEY_MOSHI)
        ).use { cursor ->
            if (cursor.moveToFirst()) return cursor.getString(0)
        }
        return null
    }

    companion object {
        private const val DB_NAME = "moshi_android.db"
        private const val DB_VERSION = 1
        private const val PREF_KEY_MOSHI = "moshi_prefs"
    }
}
