package com.moshi.app

import com.moshi.app.ai.GeminiLiveTransport
import com.moshi.app.ai.LiveServerEvent
import com.moshi.app.ai.LiveSessionConfig
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class GeminiLiveTransportParserTest {
    @Test
    fun buildsValidSetupPayloadWithNormalizedModelName() {
        val raw = GeminiLiveTransport.buildSetupPayload(
            LiveSessionConfig(
                modelId = "gemini-2.5-flash-native-audio-preview-12-2025",
                voiceName = "Leda",
                userName = "Aarav",
                personality = "gf"
            )
        )
        val setup = JSONObject(raw).getJSONObject("setup")
        assertEquals("models/gemini-2.5-flash-native-audio-preview-12-2025", setup.getString("model"))
        val voice = setup.getJSONObject("generationConfig")
            .getJSONObject("speechConfig")
            .getJSONObject("voiceConfig")
            .getJSONObject("prebuiltVoiceConfig")
            .getString("voiceName")
        assertEquals("Leda", voice)
    }

    @Test
    fun parsesSetupAudioTranscriptInterruptAndErrorFrames() {
        val setupEvents = GeminiLiveTransport.parseServerMessages("{\"setupComplete\":{}}")
        assertEquals(listOf(LiveServerEvent.SetupComplete), setupEvents)

        val contentFrame = """
            {
              "serverContent": {
                "modelTurn": {
                  "parts": [{ "inlineData": { "mimeType": "audio/pcm", "data": "AAAA" } }]
                },
                "outputTranscription": { "text": "Hey there!" },
                "turnComplete": true
              }
            }
        """.trimIndent()
        val parsed = GeminiLiveTransport.parseServerMessages(contentFrame)
        assertTrue(parsed.contains(LiveServerEvent.AudioOutput("AAAA")))
        assertTrue(parsed.contains(LiveServerEvent.OutputTranscript("Hey there!")))
        assertTrue(parsed.contains(LiveServerEvent.TurnComplete))

        val interrupted = GeminiLiveTransport.parseServerMessages("{\"serverContent\":{\"interrupted\":true}}")
        assertEquals(listOf(LiveServerEvent.Interrupted), interrupted)

        val badJson = GeminiLiveTransport.parseServerMessages("not-json")
        assertTrue(badJson.first() is LiveServerEvent.Error)

        val snakeFrame = """
            {
              "server_content": {
                "model_turn": {
                  "parts": [{ "inline_data": { "mime_type": "audio/pcm", "data": "BBBB" } }]
                },
                "output_transcription": { "text": "Namaste!" },
                "turn_complete": true
              }
            }
        """.trimIndent()
        val snakeParsed = GeminiLiveTransport.parseServerMessages(snakeFrame)
        assertTrue(snakeParsed.contains(LiveServerEvent.AudioOutput("BBBB")))
        assertTrue(snakeParsed.contains(LiveServerEvent.OutputTranscript("Namaste!")))
        assertTrue(snakeParsed.contains(LiveServerEvent.TurnComplete))
    }
}
