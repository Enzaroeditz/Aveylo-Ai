package com.moshi.app;

import com.moshi.app.actions.MobileActions;
import org.junit.Test;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

public class MobileActionsValidationTest {
    @Test
    public void enforcesAllowlistAndSensitiveConfirmationRules() {
        assertTrue(MobileActions.isActionSupported("open_app"));
        assertTrue(MobileActions.isActionSupported("search_youtube"));
        assertTrue(MobileActions.isActionSupported("call_phone_dial"));
        assertFalse(MobileActions.isActionSupported("exec_shell"));
        assertFalse(MobileActions.isActionSupported("arbitrary_js"));

        assertTrue(MobileActions.requiresConfirmation("whatsapp_message"));
        assertTrue(MobileActions.requiresConfirmation("call_phone_dial"));
        assertTrue(MobileActions.requiresConfirmation("sms_draft"));
        assertTrue(MobileActions.requiresConfirmation("delete_memory"));
        assertTrue(MobileActions.requiresConfirmation("purchase_intent"));
        assertFalse(MobileActions.requiresConfirmation("search_web"));
    }

    @Test
    public void normalizesInternationalDigitsWithCountryPrefix() {
        assertEquals("919876543210", MobileActions.normalizeInternationalDigits("+91 98765-43210", "IN"));
        assertEquals("15551234567", MobileActions.normalizeInternationalDigits("001 (555) 123-4567", "US"));
        assertEquals("open whatsapp", MobileActions.normalize("  Open   WhatsApp "));
    }
}
