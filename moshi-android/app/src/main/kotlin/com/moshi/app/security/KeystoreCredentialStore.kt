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
        val configured = prefs.contains(KEY_CIPHER) && prefs.contains(KEY_IV)
        val verifiedModel = prefs.getString(KEY_VERIFIED_MODEL, "") ?: ""
        val verified = configured &&
            prefs.getLong(KEY_VERIFIED_AT, 0L) > 0L &&
            verifiedModel == activeModel
        return CredentialMetadata(
            isConfigured = configured,
            isVerified = verified,
            verifiedModel = verifiedModel,
            providerErrorCode = prefs.getString(KEY_ERROR_CODE, "") ?: ""
        )
    }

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

        val KEY_PATTERN = Regex("[A-Za-z0-9._-]{20,300}")
    }
}
