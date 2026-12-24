package com.moshi.app.ai

import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.TimeUnit

/**
 * Direct native HTTPS client for standalone Android multi-provider reasoning & connection tests.
 * API keys are read exclusively inside native Kotlin from Android Keystore and never exposed to JS.
 */
class NativeProviderClient {
    data class ProviderResult(
        val ok: Boolean,
        val providerId: String,
        val model: String,
        val latencyMs: Long,
        val text: String = "",
        val code: String = "",
        val message: String = ""
    )

    private val client: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(12, TimeUnit.SECONDS)
        .readTimeout(30, TimeUnit.SECONDS)
        .writeTimeout(15, TimeUnit.SECONDS)
        .build()

    private val jsonMedia = "application/json; charset=utf-8".toMediaType()

    fun testConnection(providerId: String, apiKey: String, model: String?): ProviderResult {
        val id = providerId.lowercase()
        val chosenModel = model?.takeIf { it.isNotBlank() } ?: defaultModelFor(id)
        return chat(
            providerId = id,
            apiKey = apiKey,
            model = chosenModel,
            systemPrompt = "Reply with only OK.",
            messages = listOf(Pair("user", "ping"))
        ).let { res ->
            if (res.ok) res.copy(message = "$id verified (${res.latencyMs}ms)")
            else res
        }
    }

    fun chat(
        providerId: String,
        apiKey: String,
        model: String?,
        systemPrompt: String,
        messages: List<Pair<String, String>>
    ): ProviderResult {
        val id = providerId.lowercase()
        val chosenModel = model?.takeIf { it.isNotBlank() } ?: defaultModelFor(id)
        val started = System.currentTimeMillis()
        return try {
            val request = when (id) {
                "anthropic" -> buildAnthropicRequest(apiKey, chosenModel, systemPrompt, messages)
                "gemini" -> buildGeminiRequest(apiKey, chosenModel, systemPrompt, messages)
                else -> buildOpenAiCompatRequest(id, apiKey, chosenModel, systemPrompt, messages)
            }
            client.newCall(request).execute().use { resp ->
                val latency = (System.currentTimeMillis() - started).coerceAtLeast(1L)
                val body = resp.body?.string().orEmpty()
                if (!resp.isSuccessful) {
                    val code = when (resp.code) {
                        401 -> "AUTH_ERROR"
                        402 -> "QUOTA_EXCEEDED"
                        403 -> "PERMISSION_DENIED"
                        404 -> "MODEL_NOT_FOUND"
                        429 -> "RATE_LIMITED"
                        else -> "HTTP_${resp.code}"
                    }
                    val detail = extractErrorMessage(body).ifBlank { resp.message.ifBlank { "HTTP ${resp.code}" } }
                    return ProviderResult(
                        ok = false,
                        providerId = id,
                        model = chosenModel,
                        latencyMs = latency,
                        code = code,
                        message = detail.take(220)
                    )
                }
                val text = when (id) {
                    "anthropic" -> extractAnthropicText(body)
                    "gemini" -> extractGeminiText(body)
                    else -> extractOpenAiText(body)
                }
                ProviderResult(
                    ok = true,
                    providerId = id,
                    model = chosenModel,
                    latencyMs = latency,
                    text = text
                )
            }
        } catch (e: Exception) {
            val latency = (System.currentTimeMillis() - started).coerceAtLeast(1L)
            ProviderResult(
                ok = false,
                providerId = id,
                model = chosenModel,
                latencyMs = latency,
                code = "NETWORK_ERROR",
                message = (e.message ?: "Network error").take(200)
            )
        }
    }

    private fun buildOpenAiCompatRequest(
        id: String,
        apiKey: String,
        model: String,
        systemPrompt: String,
        messages: List<Pair<String, String>>
    ): Request {
        val baseUrl = when (id) {
            "groq" -> "https://api.groq.com/openai/v1"
            "openrouter" -> "https://openrouter.ai/api/v1"
            "openai" -> "https://api.openai.com/v1"
            "xai_grok" -> "https://api.x.ai/v1"
            "deepseek" -> "https://api.deepseek.com"
            "mistral" -> "https://api.mistral.ai/v1"
            else -> throw IllegalArgumentException("Unsupported provider: $id")
        }
        val msgArr = JSONArray()
        if (systemPrompt.isNotBlank()) {
            msgArr.put(JSONObject().put("role", "system").put("content", systemPrompt))
        }
        for ((role, text) in messages) {
            msgArr.put(JSONObject().put("role", if (role == "assistant") "assistant" else "user").put("content", text))
        }
        val payload = JSONObject()
            .put("model", model)
            .put("messages", msgArr)
            .put("max_tokens", 512)
        val builder = Request.Builder()
            .url("$baseUrl/chat/completions")
            .header("Authorization", "Bearer $apiKey")
            .header("Content-Type", "application/json")
        if (id == "openrouter") {
            builder.header("HTTP-Referer", "https://aveylo.app")
            builder.header("X-Title", "Aveylo AI")
        }
        return builder.post(payload.toString().toRequestBody(jsonMedia)).build()
    }

    private fun buildAnthropicRequest(
        apiKey: String,
        model: String,
        systemPrompt: String,
        messages: List<Pair<String, String>>
    ): Request {
        val msgArr = JSONArray()
        for ((role, text) in messages) {
            msgArr.put(JSONObject().put("role", if (role == "assistant") "assistant" else "user").put("content", text))
        }
        val payload = JSONObject()
            .put("model", model)
            .put("max_tokens", 512)
            .put("messages", msgArr)
        if (systemPrompt.isNotBlank()) payload.put("system", systemPrompt)
        return Request.Builder()
            .url("https://api.anthropic.com/v1/messages")
            .header("x-api-key", apiKey)
            .header("anthropic-version", "2023-06-01")
            .header("Content-Type", "application/json")
            .post(payload.toString().toRequestBody(jsonMedia))
            .build()
    }

    private fun buildGeminiRequest(
        apiKey: String,
        model: String,
        systemPrompt: String,
        messages: List<Pair<String, String>>
    ): Request {
        val contents = JSONArray()
        for ((role, text) in messages) {
            contents.put(
                JSONObject()
                    .put("role", if (role == "assistant") "model" else "user")
                    .put("parts", JSONArray().put(JSONObject().put("text", text)))
            )
        }
        val payload = JSONObject().put("contents", contents)
        if (systemPrompt.isNotBlank()) {
            payload.put(
                "systemInstruction",
                JSONObject().put("parts", JSONArray().put(JSONObject().put("text", systemPrompt)))
            )
        }
        return Request.Builder()
            .url("https://generativelanguage.googleapis.com/v1beta/models/$model:generateContent")
            .header("x-goog-api-key", apiKey)
            .header("Content-Type", "application/json")
            .post(payload.toString().toRequestBody(jsonMedia))
            .build()
    }

    private fun extractOpenAiText(body: String): String = try {
        JSONObject(body).optJSONArray("choices")?.optJSONObject(0)
            ?.optJSONObject("message")?.optString("content").orEmpty()
    } catch (_: Exception) {
        ""
    }

    private fun extractAnthropicText(body: String): String = try {
        JSONObject(body).optJSONArray("content")?.optJSONObject(0)?.optString("text").orEmpty()
    } catch (_: Exception) {
        ""
    }

    private fun extractGeminiText(body: String): String = try {
        JSONObject(body).optJSONArray("candidates")?.optJSONObject(0)
            ?.optJSONObject("content")?.optJSONArray("parts")?.optJSONObject(0)?.optString("text").orEmpty()
    } catch (_: Exception) {
        ""
    }

    private fun extractErrorMessage(body: String): String = try {
        val json = JSONObject(body)
        val err = json.opt("error")
        when (err) {
            is JSONObject -> err.optString("message")
            is String -> err
            else -> json.optString("message")
        }
    } catch (_: Exception) {
        ""
    }

    companion object {
        fun defaultModelFor(providerId: String): String = when (providerId) {
            "groq" -> "llama-3.3-70b-versatile"
            "openrouter" -> "openai/gpt-4o-mini"
            "gemini" -> "gemini-2.5-flash"
            "openai" -> "gpt-4o-mini"
            "anthropic" -> "claude-3-5-haiku-latest"
            "xai_grok" -> "grok-3-mini"
            "deepseek" -> "deepseek-chat"
            "mistral" -> "mistral-small-latest"
            else -> "llama-3.3-70b-versatile"
        }
    }
}
