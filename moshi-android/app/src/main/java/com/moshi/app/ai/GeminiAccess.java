package com.moshi.app.ai;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import javax.net.ssl.HttpsURLConnection;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.TimeZone;

/**
 * Reused from NEW MYRAA RC5 (com.myraa.mobile.GeminiAccess).
 * Provides metadata-only key/model verification, safe Google error classification,
 * and single-use Live API ephemeral token minting so durable API keys never reach WebView.
 */
public final class GeminiAccess {
    public interface Connections {
        HttpsURLConnection open(URL url) throws IOException;
    }

    public interface ConnectionObserver {
        void opened(HttpsURLConnection connection);
    }

    private final Connections connections;

    public GeminiAccess() {
        this(url -> (HttpsURLConnection) url.openConnection());
    }

    public GeminiAccess(Connections connections) {
        this.connections = connections;
    }

    public static final class Failure extends Exception {
        public final String code;
        public final int status;

        public Failure(String code, int status, String message) {
            super(message);
            this.code = code;
            this.status = status;
        }
    }

    public static Failure failure(int status, String payload) {
        if (status == 429) {
            return new Failure(
                "QUOTA_EXCEEDED",
                status,
                "Google's quota for this model is exhausted. Your key may still be valid. Wait for quota reset or choose another model."
            );
        }
        if (status >= 500) {
            return new Failure(
                "PROVIDER_UNAVAILABLE",
                status,
                "Google is temporarily unavailable. Your key and conversation were kept. Try again later."
            );
        }

        String reason = "";
        String message = "";
        try {
            JSONObject error = new JSONObject(payload == null ? "" : payload).optJSONObject("error");
            if (error != null) {
                message = error.optString("message");
                JSONArray details = error.optJSONArray("details");
                if (details != null) {
                    for (int i = 0; i < details.length(); i++) {
                        JSONObject detail = details.optJSONObject(i);
                        if (detail != null && !detail.optString("reason").isEmpty()) {
                            reason = detail.optString("reason");
                            break;
                        }
                    }
                }
            }
        } catch (JSONException ignored) {
        }

        Map<String, String> known = new LinkedHashMap<>();
        known.put("ACCOUNT_STATE_INVALID", "The service account linked to this key is disabled or deleted.");
        known.put("CONSUMER_SUSPENDED", "This key's Google Cloud project or consumer is suspended.");
        known.put("API_KEY_INVALID", "Google says this API key is invalid. Enter a valid key in native Settings.");
        known.put("API_KEY_EXPIRED", "Google says this API key has expired. Replace it in Google AI Studio.");
        known.put("API_KEY_SERVICE_BLOCKED", "This key is not allowed to call the Gemini API.");
        known.put("SERVICE_DISABLED", "Enable the Generative Language API in Google Cloud for this project.");
        known.put("API_KEY_HTTP_REFERRER_BLOCKED", "This key's website restrictions block mobile calls.");
        known.put("API_KEY_IP_ADDRESS_BLOCKED", "This key's IP restrictions block this connection.");
        known.put("API_KEY_ANDROID_APP_BLOCKED", "This key's Android package/signature restriction does not match com.moshi.app.");

        for (Map.Entry<String, String> entry : known.entrySet()) {
            if (entry.getKey().equals(reason) || message.contains(entry.getKey())) {
                return new Failure(entry.getKey(), status, entry.getValue());
            }
        }

        String lower = message.toLowerCase(Locale.ROOT);
        if (lower.contains("leaked") || lower.contains("exposed")) {
            return new Failure(
                "API_KEY_LEAKED",
                status,
                "Google blocked this key as exposed. Replace it in Google AI Studio and enter it only in Settings."
            );
        }
        if (lower.contains("api key not valid")) {
            return new Failure("API_KEY_INVALID", status, known.get("API_KEY_INVALID"));
        }
        if (status == 404) {
            return new Failure(
                "MODEL_UNAVAILABLE",
                status,
                "Google could not find this model for your key. Check the model identifier in Settings."
            );
        }
        if (status == 401 || status == 403) {
            return new Failure(
                "GOOGLE_ACCESS_DENIED",
                status,
                "Google denied this key or project access. Check API restrictions in Google AI Studio."
            );
        }
        return new Failure("GOOGLE_HTTP_ERROR", status, "Google returned HTTP " + status + ".");
    }

    public void verify(String key, String model, ConnectionObserver observer) throws Exception {
        if (key == null || !key.matches("[A-Za-z0-9._-]{20,300}")) {
            throw new Failure("KEY_FORMAT_INVALID", 0, "Enter a complete Gemini API key without spaces.");
        }
        if (model == null || !model.matches("[A-Za-z0-9._-]{1,100}")) {
            throw new Failure("MODEL_FORMAT_INVALID", 0, "Enter a valid Gemini model identifier.");
        }

        HttpsURLConnection connection = null;
        try {
            connection = connections.open(new URL("https://generativelanguage.googleapis.com/v1beta/models/" + model));
            if (observer != null) observer.opened(connection);
            connection.setInstanceFollowRedirects(false);
            connection.setRequestMethod("GET");
            connection.setConnectTimeout(10_000);
            connection.setReadTimeout(12_000);
            connection.setRequestProperty("Accept", "application/json");
            connection.setRequestProperty("x-goog-api-key", key);

            int status = connection.getResponseCode();
            if (status < 200 || status >= 300) {
                throw failure(status, read(connection.getErrorStream(), 65_536));
            }

            JSONObject metadata = new JSONObject(read(connection.getInputStream(), 65_536));
            JSONArray methods = metadata.optJSONArray("supportedGenerationMethods");
            boolean supported = false;
            if (methods != null) {
                for (int i = 0; i < methods.length(); i++) {
                    if ("generateContent".equals(methods.optString(i))) {
                        supported = true;
                        break;
                    }
                }
            }
            if (!supported) {
                throw new Failure(
                    "MODEL_CHAT_UNSUPPORTED",
                    200,
                    "This model does not support generateContent chat requests."
                );
            }
        } finally {
            if (connection != null) connection.disconnect();
            if (observer != null) observer.opened(null);
        }
    }

    /**
     * Mint a single-use Live API ephemeral token so durable keys remain strictly in native Keystore.
     */
    public String createLiveToken(String key, ConnectionObserver observer) throws Exception {
        if (key == null || !key.matches("[A-Za-z0-9._-]{20,300}")) {
            throw new Failure("KEY_FORMAT_INVALID", 0, "Saved Gemini API key is missing or invalid.");
        }

        HttpsURLConnection connection = null;
        try {
            connection = connections.open(new URL("https://generativelanguage.googleapis.com/v1beta/auth_tokens"));
            if (observer != null) observer.opened(connection);
            connection.setInstanceFollowRedirects(false);
            connection.setRequestMethod("POST");
            connection.setConnectTimeout(10_000);
            connection.setReadTimeout(12_000);
            connection.setDoOutput(true);
            connection.setRequestProperty("Content-Type", "application/json");
            connection.setRequestProperty("x-goog-api-key", key);

            SimpleDateFormat iso = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss'Z'", Locale.US);
            iso.setTimeZone(TimeZone.getTimeZone("UTC"));
            long now = System.currentTimeMillis();
            JSONObject body = new JSONObject()
                .put("uses", 1)
                .put("expireTime", iso.format(new Date(now + 30L * 60L * 1000L)))
                .put("newSessionExpireTime", iso.format(new Date(now + 60L * 1000L)));

            try (OutputStream out = connection.getOutputStream()) {
                out.write(body.toString().getBytes(StandardCharsets.UTF_8));
            }

            int status = connection.getResponseCode();
            if (status < 200 || status >= 300) {
                throw failure(status, read(connection.getErrorStream(), 65_536));
            }

            String token = new JSONObject(read(connection.getInputStream(), 65_536)).optString("name");
            if (!token.startsWith("auth_tokens/") || token.length() > 8192) {
                throw new IOException("Invalid ephemeral Live token response.");
            }
            return token;
        } finally {
            if (connection != null) connection.disconnect();
            if (observer != null) observer.opened(null);
        }
    }

    /**
     * Asks Gemini for the single next safe UI action given a user goal, the current
     * privacy-masked screen snapshot (passwords hidden), and recent step history.
     */
    public JSONObject planNextScreenAction(
        String key,
        String model,
        String goal,
        JSONObject screenContext,
        JSONArray history,
        ConnectionObserver observer
    ) throws Exception {
        if (key == null || !key.matches("[A-Za-z0-9._-]{20,300}")) {
            throw new Failure("KEY_FORMAT_INVALID", 0, "Saved Gemini API key is missing or invalid.");
        }
        String safeModel = (model != null && model.matches("[A-Za-z0-9._-]{1,100}"))
            ? model
            : "gemini-2.5-flash";

        String systemPrompt =
            "You are Aveylo, an autonomous Android screen assistant within the Aveylo app by Aveylo Tech Co.\n"
            + "Given the user's goal, the current app screen elements (password fields are masked as [password hidden]), "
            + "and prior steps taken, choose ONLY the single next safe action.\n"
            + "Allowed action.type values:\n"
            + "- \"tap_text\": tap a visible UI element using its exact label in action.target\n"
            + "- \"type_text\": type action.text into an editable non-password field (optional action.target hint)\n"
            + "- \"scroll\": scroll action.direction (\"DOWN\", \"UP\", \"LEFT\", or \"RIGHT\")\n"
            + "- \"open_app\": open an app by common name in action.app (e.g. \"Instagram\", \"WhatsApp\", \"YouTube\", \"Gmail\", \"Chrome\", \"Maps\", \"Spotify\", \"Settings\", \"Camera\", \"Messages\", \"Phone\", \"Calculator\", \"Gallery\", \"Play Store\", \"Telegram\", \"Snapchat\")\n"
            + "- \"search_youtube\": open YouTube search directly using action.query\n"
            + "- \"search_web\": open Google web search directly using action.query\n"
            + "- \"recents\": open recent apps switcher\n"
            + "- \"notifications\": open notification shade\n"
            + "- \"quick_settings\": open Quick Settings panel (for Wi-Fi, Bluetooth, Hotspot, Airplane Mode, Dark Mode, Brightness, Rotation)\n"
            + "- \"screenshot\": capture a screenshot\n"
            + "- \"lock_screen\": lock the device screen\n"
            + "- \"volume_up\": raise media volume\n"
            + "- \"volume_down\": lower media volume\n"
            + "- \"mute\": toggle media mute\n"
            + "- \"flashlight_on\": turn on camera flashlight\n"
            + "- \"flashlight_off\": turn off camera flashlight\n"
            + "- \"back\": press Android Back\n"
            + "- \"home\": go to Home screen\n"
            + "- \"wait\": pause briefly for UI loading\n"
            + "- \"done\": goal is completed\n"
            + "Rules:\n"
            + "- Prefer fast direct actions (open_app, search_youtube, search_web, quick_settings, flashlight_on/off, volume_up/down) when applicable.\n"
            + "- Never attempt to type passwords or bypass lock screens.\n"
            + "- Set status=\"done\" once the goal is completed or cannot go further safely.\n"
            + "- Set status=\"need_user\" if user input, OTP, or login is required.\n"
            + "- Otherwise set status=\"acting\".\n"
            + "- Keep caption VERY short, uppercase ticker style (2-4 words, e.g. \"CHECKING THE SCREEN\", \"TAPPING FOLLOW\", \"OPENING CHAT\", \"TYPING MESSAGE\", \"SENDING MESSAGE\", \"DONE\").\n"
            + "- Respond ONLY with JSON object: { \"status\": \"acting\"|\"done\"|\"need_user\", \"caption\": string, \"reason\": string, \"action\": { \"type\": string, \"target\": string, \"text\": string, \"direction\": string, \"app\": string, \"query\": string } }.";

        JSONObject userPayload = new JSONObject()
            .put("goal", goal)
            .put("screen", screenContext == null ? new JSONObject() : screenContext)
            .put("history", history == null ? new JSONArray() : history);

        JSONObject body = new JSONObject()
            .put(
                "system_instruction",
                new JSONObject().put(
                    "parts",
                    new JSONArray().put(new JSONObject().put("text", systemPrompt))
                )
            )
            .put(
                "contents",
                new JSONArray().put(
                    new JSONObject()
                        .put("role", "user")
                        .put("parts", new JSONArray().put(new JSONObject().put("text", userPayload.toString())))
                )
            )
            .put(
                "generationConfig",
                new JSONObject()
                    .put("responseMimeType", "application/json")
                    .put("temperature", 0.2)
            );

        String[] candidatesOrder = "gemini-2.5-flash".equals(safeModel)
            ? new String[]{"gemini-2.5-flash", "gemini-2.5-flash-lite"}
            : new String[]{safeModel, "gemini-2.5-flash", "gemini-2.5-flash-lite"};

        Failure lastNotFound = null;
        for (String candidateModel : candidatesOrder) {
            HttpsURLConnection connection = null;
            try {
                String endpoint = "https://generativelanguage.googleapis.com/v1beta/models/"
                    + candidateModel
                    + ":generateContent";
                connection = connections.open(new URL(endpoint));
                if (observer != null) observer.opened(connection);
                connection.setInstanceFollowRedirects(false);
                connection.setRequestMethod("POST");
                connection.setConnectTimeout(12_000);
                connection.setReadTimeout(20_000);
                connection.setDoOutput(true);
                connection.setRequestProperty("Content-Type", "application/json");
                connection.setRequestProperty("x-goog-api-key", key);

                try (OutputStream out = connection.getOutputStream()) {
                    out.write(body.toString().getBytes(StandardCharsets.UTF_8));
                }

                int status = connection.getResponseCode();
                if (status < 200 || status >= 300) {
                    Failure f = failure(status, read(connection.getErrorStream(), 65_536));
                    if (status == 404) {
                        lastNotFound = new Failure(
                            f.code,
                            status,
                            "Model '" + candidateModel + "' not found for your key."
                        );
                        continue;
                    }
                    throw f;
                }

                JSONObject resp = new JSONObject(read(connection.getInputStream(), 131_072));
                JSONArray candidates = resp.optJSONArray("candidates");
                if (candidates == null || candidates.length() == 0) {
                    throw new IOException("Gemini returned no planner candidates.");
                }
                JSONObject content = candidates.getJSONObject(0).optJSONObject("content");
                JSONArray parts = content != null ? content.optJSONArray("parts") : null;
                String rawText = (parts != null && parts.length() > 0)
                    ? parts.getJSONObject(0).optString("text", "{}").trim()
                    : "{}";
                if (rawText.startsWith("```")) {
                    int firstNl = rawText.indexOf('\n');
                    int lastFence = rawText.lastIndexOf("```");
                    if (firstNl > 0 && lastFence > firstNl) {
                        rawText = rawText.substring(firstNl + 1, lastFence).trim();
                    }
                }
                return new JSONObject(rawText);
            } finally {
                if (connection != null) connection.disconnect();
                if (observer != null) observer.opened(null);
            }
        }
        throw lastNotFound != null
            ? lastNotFound
            : new Failure("MODEL_UNAVAILABLE", 404, "No supported Gemini planner model found for your key.");
    }

    /**
     * Sends a direct text chat turn to Gemini using the Keystore-stored API key
     * so standalone Android APK installs do not depend on a local /api/chat server.
     */
    public String sendChat(
        String key,
        String model,
        String systemPrompt,
        JSONArray history,
        String userMessage,
        ConnectionObserver observer
    ) throws Exception {
        if (key == null || !key.matches("[A-Za-z0-9._-]{20,300}")) {
            throw new Failure("KEY_FORMAT_INVALID", 0, "Saved Gemini API key is missing or invalid.");
        }
        String cleanMessage = userMessage == null ? "" : userMessage.trim();
        if (cleanMessage.isEmpty() || cleanMessage.length() > 4000) {
            throw new Failure("INVALID_MESSAGE", 0, "Message must be between 1 and 4000 characters.");
        }
        String safeModel = (model != null && model.matches("[A-Za-z0-9._-]{1,100}"))
            ? model
            : "gemini-2.5-flash";

        JSONArray contents = new JSONArray();
        if (history != null) {
            int start = Math.max(0, history.length() - 12);
            for (int i = start; i < history.length(); i++) {
                JSONObject item = history.optJSONObject(i);
                if (item == null) continue;
                String text = item.optString("text", "").trim();
                if (text.isEmpty()) continue;
                String role = item.optBoolean("isUser", true) ? "user" : "model";
                contents.put(
                    new JSONObject()
                        .put("role", role)
                        .put("parts", new JSONArray().put(new JSONObject().put("text", text)))
                );
            }
        }
        contents.put(
            new JSONObject()
                .put("role", "user")
                .put("parts", new JSONArray().put(new JSONObject().put("text", cleanMessage)))
        );

        JSONObject body = new JSONObject().put("contents", contents);
        if (systemPrompt != null && !systemPrompt.trim().isEmpty()) {
            body.put(
                "system_instruction",
                new JSONObject().put(
                    "parts",
                    new JSONArray().put(new JSONObject().put("text", systemPrompt.trim()))
                )
            );
        }

        String[] candidatesOrder = "gemini-2.5-flash".equals(safeModel)
            ? new String[]{"gemini-2.5-flash", "gemini-2.5-flash-lite"}
            : new String[]{safeModel, "gemini-2.5-flash", "gemini-2.5-flash-lite"};

        Failure lastNotFound = null;
        for (String candidateModel : candidatesOrder) {
            HttpsURLConnection connection = null;
            try {
                String endpoint = "https://generativelanguage.googleapis.com/v1beta/models/"
                    + candidateModel
                    + ":generateContent";
                connection = connections.open(new URL(endpoint));
                if (observer != null) observer.opened(connection);
                connection.setInstanceFollowRedirects(false);
                connection.setRequestMethod("POST");
                connection.setConnectTimeout(12_000);
                connection.setReadTimeout(25_000);
                connection.setDoOutput(true);
                connection.setRequestProperty("Content-Type", "application/json");
                connection.setRequestProperty("x-goog-api-key", key);

                try (OutputStream out = connection.getOutputStream()) {
                    out.write(body.toString().getBytes(StandardCharsets.UTF_8));
                }

                int status = connection.getResponseCode();
                if (status < 200 || status >= 300) {
                    Failure f = failure(status, read(connection.getErrorStream(), 65_536));
                    if (status == 404) {
                        lastNotFound = new Failure(
                            f.code,
                            status,
                            "Model '" + candidateModel + "' not found for your key."
                        );
                        continue;
                    }
                    throw f;
                }

                JSONObject resp = new JSONObject(read(connection.getInputStream(), 262_144));
                JSONArray candidates = resp.optJSONArray("candidates");
                if (candidates == null || candidates.length() == 0) {
                    return "I couldn't generate a reply right now. Try asking again.";
                }
                JSONObject content = candidates.getJSONObject(0).optJSONObject("content");
                JSONArray parts = content != null ? content.optJSONArray("parts") : null;
                StringBuilder reply = new StringBuilder();
                if (parts != null) {
                    for (int i = 0; i < parts.length(); i++) {
                        JSONObject part = parts.optJSONObject(i);
                        if (part != null && part.has("text")) {
                            reply.append(part.optString("text", ""));
                        }
                    }
                }
                String resultText = reply.toString().trim();
                return resultText.isEmpty() ? "I'm here — say that again?" : resultText;
            } finally {
                if (connection != null) connection.disconnect();
                if (observer != null) observer.opened(null);
            }
        }
        throw lastNotFound != null
            ? lastNotFound
            : new Failure("MODEL_UNAVAILABLE", 404, "No supported Gemini text model found for your key.");
    }

    /**
     * Fetches official Gemini models via /v1beta/models and categorizes them into
     * verified Brain (text) and Live Voice (bidirectional audio) arrays.
     */
    public JSONObject listModels(String key, ConnectionObserver observer) {
        JSONObject result = new JSONObject();
        JSONArray brainModels = new JSONArray();
        JSONArray liveModels = new JSONArray();
        String source = "fallback";
        String warning = "";

        if (key != null && key.matches("[A-Za-z0-9._-]{16,300}")) {
            HttpsURLConnection connection = null;
            try {
                connection = connections.open(new URL("https://generativelanguage.googleapis.com/v1beta/models?pageSize=200"));
                if (observer != null) observer.opened(connection);
                connection.setInstanceFollowRedirects(false);
                connection.setRequestMethod("GET");
                connection.setConnectTimeout(10_000);
                connection.setReadTimeout(12_000);
                connection.setRequestProperty("Accept", "application/json");
                connection.setRequestProperty("x-goog-api-key", key);
                int status = connection.getResponseCode();
                if (status >= 200 && status < 300) {
                    JSONObject payload = new JSONObject(read(connection.getInputStream(), 524_288));
                    JSONArray models = payload.optJSONArray("models");
                    if (models != null) {
                        for (int i = 0; i < models.length(); i++) {
                            JSONObject entry = models.optJSONObject(i);
                            if (entry == null) continue;
                            String rawName = entry.optString("name", "").trim();
                            String cleanId = rawName.startsWith("models/") ? rawName.substring(7) : rawName;
                            String lower = cleanId.toLowerCase(Locale.ROOT);
                            if (!lower.startsWith("gemini-")) continue;
                            String label = entry.optString("displayName", cleanId);
                            String desc = entry.optString("description", "");
                            if (desc.length() > 110) desc = desc.substring(0, 110);
                            JSONArray methods = entry.optJSONArray("supportedGenerationMethods");
                            boolean bidi = false;
                            boolean gen = false;
                            if (methods != null) {
                                for (int j = 0; j < methods.length(); j++) {
                                    String m = methods.optString(j, "");
                                    if ("bidiGenerateContent".equalsIgnoreCase(m)) bidi = true;
                                    if ("generateContent".equalsIgnoreCase(m)) gen = true;
                                }
                            }
                            if ((bidi || lower.contains("native-audio") || lower.contains("live"))
                                && (lower.contains("native-audio") || lower.contains("live") || lower.contains("bidi"))) {
                                liveModels.put(new JSONObject()
                                    .put("id", "models/" + cleanId)
                                    .put("label", label)
                                    .put("description", desc)
                                    .put("role", "live")
                                    .put("verified", true));
                            } else if (gen
                                && !lower.contains("embedding")
                                && !lower.contains("imagen")
                                && !lower.contains("veo")
                                && !lower.contains("tts")
                                && !lower.contains("native-audio")) {
                                brainModels.put(new JSONObject()
                                    .put("id", cleanId)
                                    .put("label", label)
                                    .put("description", desc)
                                    .put("role", "brain")
                                    .put("verified", true));
                            }
                        }
                        source = "api";
                    }
                } else {
                    warning = "Gemini model discovery returned HTTP " + status + "; using verified compatibility models.";
                }
            } catch (Exception e) {
                warning = "Could not reach Gemini API for model list; using verified compatibility models.";
            } finally {
                if (connection != null) connection.disconnect();
                if (observer != null) observer.opened(null);
            }
        } else {
            warning = "Save a valid Gemini API key to refresh live models.";
        }

        try {
            if (brainModels.length() == 0) {
                brainModels.put(modelJson("gemini-2.5-flash", "Gemini 2.5 Flash", "Recommended reasoning & chat", "brain"));
                brainModels.put(modelJson("gemini-2.5-pro", "Gemini 2.5 Pro", "Deep reasoning", "brain"));
                brainModels.put(modelJson("gemini-2.5-flash-lite", "Gemini 2.5 Flash-Lite", "Fast lightweight text", "brain"));
                brainModels.put(modelJson("gemini-2.0-flash", "Gemini 2.0 Flash", "Compatibility fallback", "brain"));
            }
            if (liveModels.length() == 0) {
                liveModels.put(modelJson("models/gemini-2.5-flash-native-audio-preview-12-2025", "Gemini 2.5 Flash Native Audio (Dec 2025)", "Recommended real-time voice", "live"));
                liveModels.put(modelJson("models/gemini-2.5-flash-native-audio-preview-09-2025", "Gemini 2.5 Flash Native Audio (Sep 2025)", "Alternative Live audio", "live"));
                liveModels.put(modelJson("models/gemini-2.5-flash-native-audio-latest", "Gemini 2.5 Flash Native Audio (Latest)", "Latest Live audio alias", "live"));
            }
            result.put("brainModels", brainModels);
            result.put("liveModels", liveModels);
            result.put("source", source);
            if (!warning.isEmpty()) result.put("warning", warning);
        } catch (JSONException ignored) {
        }
        return result;
    }

    private static JSONObject modelJson(String id, String label, String description, String role) throws JSONException {
        return new JSONObject()
            .put("id", id)
            .put("label", label)
            .put("description", description)
            .put("role", role)
            .put("verified", true);
    }

    private static String read(InputStream input, int limit) throws IOException {
        if (input == null) return "";
        try (InputStream source = input; ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[4096];
            int count;
            while ((count = source.read(buffer)) != -1) {
                if (out.size() + count > limit) {
                    throw new IOException("Response exceeds size limit.");
                }
                out.write(buffer, 0, count);
            }
            return new String(out.toByteArray(), StandardCharsets.UTF_8);
        }
    }
}
