package com.moshi.app;

import com.moshi.app.ai.GeminiAccess;
import org.junit.Test;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

public class GeminiAccessTest {
    @Test
    public void classifiesQuotaAndServerOutageSafely() {
        GeminiAccess.Failure quota = GeminiAccess.failure(429, "{}");
        assertEquals("QUOTA_EXCEEDED", quota.code);
        assertTrue(quota.getMessage().contains("quota"));

        GeminiAccess.Failure outage = GeminiAccess.failure(503, "{}");
        assertEquals("PROVIDER_UNAVAILABLE", outage.code);
    }

    @Test
    public void classifiesSpecificGoogleReasonDetails() {
        String payload = "{\"error\":{\"message\":\"Restricted\",\"details\":[{\"reason\":\"API_KEY_ANDROID_APP_BLOCKED\"}]}}";
        GeminiAccess.Failure failure = GeminiAccess.failure(403, payload);
        assertEquals("API_KEY_ANDROID_APP_BLOCKED", failure.code);
        assertTrue(failure.getMessage().contains("com.moshi.app"));
    }

    @Test(expected = GeminiAccess.Failure.class)
    public void rejectsMalformedKeyBeforeNetworkCall() throws Exception {
        GeminiAccess access = new GeminiAccess();
        access.verify("short bad key", "gemini-2.5-flash", null);
    }
}
