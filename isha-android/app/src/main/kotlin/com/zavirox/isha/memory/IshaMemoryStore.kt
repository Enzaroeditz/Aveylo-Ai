package com.zavirox.isha.memory

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import org.json.JSONArray
import org.json.JSONObject
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

data class IshaMemoryEntry(
    val id: String,
    val key: String,
    val value: String,
    val category: String = "fact",
    val longTerm: Boolean = true
)

/**
 * Encrypted local storage backed by Android Keystore AES-256-GCM.
 * Keeps both API credentials (never hardcoded) and personal memories encrypted at rest.
 */
class IshaMemoryStore(context: Context) {
    private val prefs = context.getSharedPreferences("isha_secure_prefs", Context.MODE_PRIVATE)
    private val keyAlias = "isha_master_aes_key"

    private fun getOrCreateKey(): SecretKey {
        val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (ks.getKey(keyAlias, null) as? SecretKey)?.let { return it }

        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        val spec = KeyGenParameterSpec.Builder(
            keyAlias,
            KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT
        )
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .build()
        generator.init(spec)
        return generator.generateKey()
    }

    private fun encrypt(plain: String): String {
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, getOrCreateKey())
        val iv = cipher.iv
        val enc = cipher.doFinal(plain.toByteArray(Charsets.UTF_8))
        return Base64.encodeToString(iv, Base64.NO_WRAP) + ":" + Base64.encodeToString(enc, Base64.NO_WRAP)
    }

    private fun decrypt(payload: String): String? {
        val sep = payload.indexOf(':')
        if (sep <= 0) return null
        return try {
            val iv = Base64.decode(payload.substring(0, sep), Base64.NO_WRAP)
            val enc = Base64.decode(payload.substring(sep + 1), Base64.NO_WRAP)
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.DECRYPT_MODE, getOrCreateKey(), GCMParameterSpec(128, iv))
            String(cipher.doFinal(enc), Charsets.UTF_8)
        } catch (_: Exception) {
            null
        }
    }

    fun saveApiKey(apiKey: String) {
        prefs.edit().putString("enc_api_key", encrypt(apiKey.trim())).apply()
    }

    fun getApiKey(): String? {
        val raw = prefs.getString("enc_api_key", null) ?: return null
        return decrypt(raw)
    }

    fun loadMemories(): List<IshaMemoryEntry> {
        val raw = prefs.getString("enc_memories", null) ?: return defaultMemories()
        val json = decrypt(raw) ?: return defaultMemories()
        return try {
            val arr = JSONArray(json)
            (0 until arr.length()).mapNotNull { i ->
                val obj = arr.optJSONObject(i) ?: return@mapNotNull null
                IshaMemoryEntry(
                    id = obj.optString("id"),
                    key = obj.optString("key"),
                    value = obj.optString("value"),
                    category = obj.optString("category", "fact"),
                    longTerm = obj.optBoolean("longTerm", true)
                )
            }.ifEmpty { defaultMemories() }
        } catch (_: Exception) {
            defaultMemories()
        }
    }

    fun saveMemories(items: List<IshaMemoryEntry>) {
        val arr = JSONArray()
        items.forEach {
            arr.put(
                JSONObject()
                    .put("id", it.id)
                    .put("key", it.key)
                    .put("value", it.value)
                    .put("category", it.category)
                    .put("longTerm", it.longTerm)
            )
        }
        prefs.edit().putString("enc_memories", encrypt(arr.toString())).apply()
    }

    fun wipeAll() {
        prefs.edit().clear().apply()
    }

    private fun defaultMemories(): List<IshaMemoryEntry> = listOf(
        IshaMemoryEntry("m1", "user_name", "Surya (nickname: Zavirox)", "profile", true),
        IshaMemoryEntry("m2", "preferred_language", "Natural Indian Hinglish", "preference", true),
        IshaMemoryEntry("m3", "interests", "Technology, AI, Gaming, Programming, Video Editing", "profile", true)
    )
}
