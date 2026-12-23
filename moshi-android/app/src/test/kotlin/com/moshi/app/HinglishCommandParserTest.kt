package com.moshi.app

import com.moshi.app.commands.HinglishCommandParser
import com.moshi.app.commands.PrimeContactRecord
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class HinglishCommandParserTest {
    private val parser = HinglishCommandParser()

    @Test
    fun parsesEnglishAndHinglishAppSearchAndHardwareCommands() {
        val openYt = parser.parse("youtube kholo")
        assertNotNull(openYt)
        assertEquals("OPEN_APP", openYt!!.type)
        assertEquals("youtube", openYt.params["app_name"])
        assertFalse(openYt.requiresConfirmation)

        val searchYt = parser.parse("search youtube for lo-fi beats")
        assertNotNull(searchYt)
        assertEquals("SEARCH_YOUTUBE", searchYt!!.type)
        assertEquals("lo-fi beats", searchYt.params["query"])

        val volUp = parser.parse("sound badhao")
        assertNotNull(volUp)
        assertEquals("VOLUME_UP", volUp!!.type)

        val torchOn = parser.parse("torch on karo")
        assertNotNull(torchOn)
        assertEquals("FLASHLIGHT_ON", torchOn!!.type)
    }

    @Test
    fun enforcesConfirmationAndMapsSensitiveCommandsToMobileActions() {
        val callMom = parser.parse("Mom ko call karo")
        assertNotNull(callMom)
        assertEquals("CALL", callMom!!.type)
        assertTrue(callMom.requiresConfirmation)

        val callPayload = parser.toMobileActionJson(callMom)
        assertNotNull(callPayload)
        assertEquals("call_phone_dial", callPayload!!.getString("action"))
        assertEquals("mom", callPayload.getString("recipient"))

        val waCmd = parser.parse("whatsapp Alex saying Running 5 mins late")
        assertNotNull(waCmd)
        assertEquals("WHATSAPP_MSG", waCmd!!.type)
        assertTrue(waCmd.requiresConfirmation)

        val waPayload = parser.toMobileActionJson(waCmd)
        assertNotNull(waPayload)
        assertEquals("whatsapp_message", waPayload!!.getString("action"))
        assertEquals("alex", waPayload.getString("recipient"))
        assertEquals("running 5 mins late", waPayload.getString("message"))

        val primeCall = parser.parse("call close friend")!!
        assertTrue(primeCall.requiresConfirmation)
        val primePayload = parser.toMobileActionJson(
            primeCall,
            listOf(PrimeContactRecord("Bestie", "+919876543210"))
        )
        assertNotNull(primePayload)
        assertEquals("+919876543210", primePayload!!.getString("recipient"))

        val callJaanvi = parser.parse("call jaanvi")
        assertNotNull(callJaanvi)
        assertEquals("CALL", callJaanvi!!.type)
        assertEquals("jaanvi", callJaanvi.params["name"])

        assertEquals("GO_HOME", parser.parse("home jao")?.type)
        assertEquals("GO_BACK", parser.parse("back jao")?.type)
        assertEquals("TAKE_SCREENSHOT", parser.parse("screenshot lo")?.type)
        assertEquals("LOCK_SCREEN", parser.parse("lock screen")?.type)
        assertEquals("NOTIFICATIONS", parser.parse("notifications kholo")?.type)
        assertEquals("VOLUME_MUTE", parser.parse("mute phone")?.type)

        assertEquals("READ_SCREEN", parser.parse("screen padho")?.type)
        assertEquals("READ_SCREEN", parser.parse("what's on screen")?.type)
        assertEquals("SCROLL_DOWN", parser.parse("scroll down")?.type)
        assertEquals("SCROLL_UP", parser.parse("upar scroll karo")?.type)

        val tapSend = parser.parse("tap Send")
        assertNotNull(tapSend)
        assertEquals("TAP_TEXT", tapSend!!.type)
        assertEquals("Send", tapSend.params["target"])

        val typeInSubject = parser.parse("type Project Update in Subject")
        assertNotNull(typeInSubject)
        assertEquals("TYPE_TEXT", typeInSubject!!.type)
        assertEquals("Project Update", typeInSubject.params["text"])
        assertEquals("Subject", typeInSubject.params["target"])

        assertNull(parser.parse("tell me a joke about cats"))
    }
}
