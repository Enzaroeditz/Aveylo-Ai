package com.moshi.app.security

import android.content.Context
import android.content.SharedPreferences
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.nio.charset.StandardCharsets
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * Reused & modularized from NEW MYRAA RC5 MainActivity Keystore AES-GCM design.
 * Durable provider credentials never leave native storage and are never returned to WebView JS.
 */
class KeystoreCredentialStore(
    context: Context,
    private val prefs: SharedPreferences = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
) {
    sealed class ReadResult {
        data class Present(val apiKey: String) : ReadResult()
        data object Missing : ReadResult()
        data class Corrupted(val reason: String) : ReadResult()
    }

    data class CredentialMetadata(
        val isConfigured: Boolean,
        val isVerified: Boolean,
        val verifiedModel: String,
        val providerErrorCode: String
    )

    fun saveApiKey(rawKey: String): Boolean {
        val trimmed = rawKey.trim()
        require(trimmed.matches(KEY_PATTERN)) {
            "API key format invalid. Enter a valid Gemini key without spaces."
        }
        val cipher = Cipher.getInstance(TRANSFORMATION)
        cipher.init(Cipher.ENCRYPT_MODE, getOrCreateSecretKey())
        val encrypted = cipher.doFinal(trimmed.toByteArray(StandardCharsets.UTF_8))
        return prefs.edit()
            .putString(KEY_CIPHER, Base64.encodeToString(encrypted, Base64.NO_WRAP))
            .putString(KEY_IV, Base64.encodeToString(cipher.iv, Base64.NO_WRAP))
            .remove(KEY_ERROR_CODE)
            .commit()
    }

    fun readApiKey(): ReadResult {
        val cipherTextB64 = prefs.getString(KEY_CIPHER, null)
        val ivB64 = prefs.getString(KEY_IV, null)
        if (cipherTextB64.isNullOrBlank() || ivB64.isNullOrBlank()) {
            return ReadResult.Missing
        }
        return try {
            val iv = Base64.decode(ivB64, Base64.NO_WRAP)
            val cipherBytes = Base64.decode(cipherTextB64, Base64.NO_WRAP)
            val cipher = Cipher.getInstance(TRANSFORMATION)
            cipher.init(Cipher.DECRYPT_MODE, getOrCreateSecretKey(), GCMParameterSpec(GCM_TAG_BITS, iv))
            val plain = String(cipher.doFinal(cipherBytes), StandardCharsets.UTF_8)
            if (plain.isBlank()) {
                ReadResult.Corrupted("Decrypted credential was empty.")
            } else {
                ReadResult.Present(plain)
            }
        } catch (e: Exception) {
            ReadResult.Corrupted("Saved credential could not be decrypted (${e.javaClass.simpleName}).")
        }
    }

    fun markVerified(model: String) {
        prefs.edit()
            .putLong(KEY_VERIFIED_AT, System.currentTimeMillis())
            .putString(KEY_VERIFIED_MODEL, model)
            .remove(KEY_ERROR_CODE)
            .apply()
    }

    fun recordProviderError(code: String, clearVerification: Boolean) {
        val edit = prefs.edit().putString(KEY_ERROR_CODE, code)
        if (clearVerification) {
            edit.putLong(KEY_VERIFIED_AT, 0L)
        }
        edit.apply()
    }

    fun clear(): Boolean {
        return prefs.edit()
            .remove(KEY_CIPHER)
            .remove(KEY_IV)
            .remove(KEY_VERIFIED_AT)
            .remove(KEY_VERIFIED_MODEL)
            .remove(KEY_ERROR_CODE)
            .commit()
    }

    fun metadata(activeModel: String): CredentialMetadata {
        val configured = (prefs.contains(KEY_CIPHER) && prefs.contains(KEY_IV)) ||
            (prefs.contains(pKeyCipher("gemini")) && prefs.contains(pKeyIv("gemini")))
        val verifiedModel = prefs.getString(KEY_VERIFIED_MODEL, "") ?: ""
        val verifiedAt = prefs.getLong(KEY_VERIFIED_AT, 0L).let {
            if (it == 0L) prefs.getLong(pKeyVerified("gemini"), 0L) else it
        }
        val verified = configured && verifiedAt > 0L
        return CredentialMetadata(
            isConfigured = configured,
            isVerified = verified,
            verifiedModel = verifiedModel.ifBlank { if (verified) activeModel else "" },
            providerErrorCode = prefs.getString(KEY_ERROR_CODE, "") ?: ""
        )
    }

    fun saveModelPreferences(brainModel: String, liveModel: String): Boolean {
        val cleanBrain = brainModel.trim().removePrefix("models/").ifBlank { DEFAULT_BRAIN_MODEL }
        val cleanLive = liveModel.trim().let {
            if (it.isBlank()) DEFAULT_LIVE_MODEL
            else if (it.startsWith("models/")) it else "models/$it"
        }
        return prefs.edit()
            .putString(KEY_BRAIN_MODEL, cleanBrain)
            .putString(KEY_LIVE_MODEL, cleanLive)
            .commit()
    }

    fun getBrainModel(): String {
        val stored = prefs.getString(KEY_BRAIN_MODEL, null)?.trim().orEmpty()
        return if (stored.isBlank() || stored.contains("gemini-4-") || stored.contains("helium") || stored.contains("hydrogen")) {
            DEFAULT_BRAIN_MODEL
        } else {
            stored.removePrefix("models/")
        }
    }

    fun getLiveModel(): String {
        val stored = prefs.getString(KEY_LIVE_MODEL, null)?.trim().orEmpty()
        return if (stored.isBlank() || stored.contains("gemini-4-live")) {
            DEFAULT_LIVE_MODEL
        } else if (stored.startsWith("models/")) {
            stored
        } else {
            "models/$stored"
        }
    }

    fun saveProviderKey(providerId: String, rawKey: String): Boolean {
        val safeId = providerId.trim().lowercase()
        require(safeId in SUPPORTED_PROVIDERS) { "Unsupported provider ID: $providerId" }
        val trimmed = rawKey.trim()
        require(trimmed.matches(KEY_PATTERN)) {
            "API key format invalid. Enter a valid key without spaces."
        }
        val cipher = Cipher.getInstance(TRANSFORMATION)
        cipher.init(Cipher.ENCRYPT_MODE, getOrCreateSecretKey())
        val encrypted = cipher.doFinal(trimmed.toByteArray(StandardCharsets.UTF_8))
        val editor = prefs.edit()
            .putString(pKeyCipher(safeId), Base64.encodeToString(encrypted, Base64.NO_WRAP))
            .putString(pKeyIv(safeId), Base64.encodeToString(cipher.iv, Base64.NO_WRAP))
            .putString(pKeyMask(safeId), maskKey(trimmed))
            .putLong(pKeyUpdated(safeId), System.currentTimeMillis())
            .remove(pKeyError(safeId))
        if (safeId == "gemini") {
            editor
                .putString(KEY_CIPHER, Base64.encodeToString(encrypted, Base64.NO_WRAP))
                .putString(KEY_IV, Base64.encodeToString(cipher.iv, Base64.NO_WRAP))
                .remove(KEY_ERROR_CODE)
        }
        return editor.commit()
    }

    fun readProviderKey(providerId: String): ReadResult {
        val safeId = providerId.trim().lowercase()
        val cipherTextB64 = prefs.getString(pKeyCipher(safeId), null)
        val ivB64 = prefs.getString(pKeyIv(safeId), null)
        if (cipherTextB64.isNullOrBlank() || ivB64.isNullOrBlank()) {
            return if (safeId == "gemini") readApiKey() else ReadResult.Missing
        }
        return try {
            val iv = Base64.decode(ivB64, Base64.NO_WRAP)
            val cipherBytes = Base64.decode(cipherTextB64, Base64.NO_WRAP)
            val cipher = Cipher.getInstance(TRANSFORMATION)
            cipher.init(Cipher.DECRYPT_MODE, getOrCreateSecretKey(), GCMParameterSpec(GCM_TAG_BITS, iv))
            val plain = String(cipher.doFinal(cipherBytes), StandardCharsets.UTF_8)
            if (plain.isBlank()) {
                ReadResult.Corrupted("Decrypted credential was empty.")
            } else {
                ReadResult.Present(plain)
            }
        } catch (e: Exception) {
            ReadResult.Corrupted("Saved credential could not be decrypted (${e.javaClass.simpleName}).")
        }
    }

    fun clearProviderKey(providerId: String): Boolean {
        val safeId = providerId.trim().lowercase()
        val editor = prefs.edit()
            .remove(pKeyCipher(safeId))
            .remove(pKeyIv(safeId))
            .remove(pKeyMask(safeId))
            .remove(pKeyUpdated(safeId))
            .remove(pKeyVerified(safeId))
            .remove(pKeyLatency(safeId))
            .remove(pKeyError(safeId))
        if (safeId == "gemini") {
            editor
                .remove(KEY_CIPHER)
                .remove(KEY_IV)
                .remove(KEY_VERIFIED_AT)
                .remove(KEY_VERIFIED_MODEL)
                .remove(KEY_ERROR_CODE)
        }
        return editor.commit()
    }

    fun recordProviderProbe(providerId: String, ok: Boolean, latencyMs: Long, errorCodeOrMsg: String?) {
        val safeId = providerId.trim().lowercase()
        val editor = prefs.edit().putLong(pKeyLatency(safeId), latencyMs)
        if (ok) {
            editor.putLong(pKeyVerified(safeId), System.currentTimeMillis()).remove(pKeyError(safeId))
            if (safeId == "gemini") {
                editor.putLong(KEY_VERIFIED_AT, System.currentTimeMillis()).remove(KEY_ERROR_CODE)
            }
        } else {
            editor.putString(pKeyError(safeId), errorCodeOrMsg?.take(220) ?: "Verification failed")
        }
        editor.apply()
    }

    fun getAllProviderMetadataJson(): org.json.JSONObject {
        val out = org.json.JSONObject()
        for (pid in SUPPORTED_PROVIDERS) {
            val configured = prefs.contains(pKeyCipher(pid)) && prefs.contains(pKeyIv(pid)) ||
                (pid == "gemini" && prefs.contains(KEY_CIPHER) && prefs.contains(KEY_IV))
            val verifiedAt = prefs.getLong(pKeyVerified(pid), 0L).let {
                if (it == 0L && pid == "gemini") prefs.getLong(KEY_VERIFIED_AT, 0L) else it
            }
            val obj = org.json.JSONObject()
                .put("providerId", pid)
                .put("configured", configured)
                .put("source", if (configured) "keystore" else "none")
                .put("maskedKey", prefs.getString(pKeyMask(pid), null) ?: if (configured) "••••key" else org.json.JSONObject.NULL)
                .put("updatedAt", prefs.getLong(pKeyUpdated(pid), 0L).takeIf { it > 0L } ?: org.json.JSONObject.NULL)
                .put("lastVerifiedAt", verifiedAt.takeIf { it > 0L } ?: org.json.JSONObject.NULL)
                .put("lastLatencyMs", prefs.getLong(pKeyLatency(pid), -1L).takeIf { it >= 0L } ?: org.json.JSONObject.NULL)
                .put("lastError", prefs.getString(pKeyError(pid), null) ?: org.json.JSONObject.NULL)
            out.put(pid, obj)
        }
        return out
    }

    private fun maskKey(raw: String): String {
        val t = raw.trim()
        if (t.length <= 8) return "${t.take(2)}••••${t.takeLast(1)}"
        val prefix = listOf("sk-", "AIza").firstOrNull { t.startsWith(it) } ?: t.take(3)
        return "${prefix}••••${t.takeLast(4)}"
    }

    private fun pKeyCipher(id: String) = "prov_${id}_cipher"
    private fun pKeyIv(id: String) = "prov_${id}_iv"
    private fun pKeyMask(id: String) = "prov_${id}_mask"
    private fun pKeyUpdated(id: String) = "prov_${id}_updated"
    private fun pKeyVerified(id: String) = "prov_${id}_verified"
    private fun pKeyLatency(id: String) = "prov_${id}_latency"
    private fun pKeyError(id: String) = "prov_${id}_error"

    private fun getOrCreateSecretKey(): SecretKey {
        val store = KeyStore.getInstance(ANDROID_KEYSTORE).apply { load(null) }
        if (store.containsAlias(KEY_ALIAS)) {
            val existing = store.getKey(KEY_ALIAS, null)
            if (existing is SecretKey) return existing
        }
        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, ANDROID_KEYSTORE)
        generator.init(
            KeyGenParameterSpec.Builder(
                KEY_ALIAS,
                KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT
            )
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .build()
        )
        return generator.generateKey()
    }

    companion object {
        private const val ANDROID_KEYSTORE = "AndroidKeyStore"
        private const val KEY_ALIAS = "moshi.mobile.gemini.v1"
        private const val PREFS_NAME = "moshi.secure.v1"
        private const val TRANSFORMATION = "AES/GCM/NoPadding"
        private const val GCM_TAG_BITS = 128

        private const val KEY_CIPHER = "keyCipher"
        private const val KEY_IV = "keyIv"
        private const val KEY_VERIFIED_AT = "keyVerifiedAt"
        private const val KEY_VERIFIED_MODEL = "verifiedModel"
        private const val KEY_ERROR_CODE = "providerErrorCode"
        private const val KEY_BRAIN_MODEL = "geminiBrainModel"
        private const val KEY_LIVE_MODEL = "geminiLiveModel"

        const val DEFAULT_BRAIN_MODEL = "gemini-2.5-flash"
        const val DEFAULT_LIVE_MODEL = "models/gemini-2.5-flash-native-audio-preview-12-2025"

        // Active provider scope restricted exclusively to Google Gemini.
        // Legacy encrypted keys remain untouched in SharedPreferences during migration.
        val SUPPORTED_PROVIDERS = setOf("gemini")
        val KEY_PATTERN = Regex("[A-Za-z0-9._-]{16,400}")
    }
}
