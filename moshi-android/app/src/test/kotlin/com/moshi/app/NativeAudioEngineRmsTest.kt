package com.moshi.app

import com.moshi.app.audio.NativeAudioEngine
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class NativeAudioEngineRmsTest {
    @Test
    fun calculatesSilenceAndNormalizedFullScalePcmRms() {
        assertEquals(0f, NativeAudioEngine.calculateRmsNormalized(ByteArray(0)), 0.0001f)
        assertEquals(0f, NativeAudioEngine.calculateRmsNormalized(ByteArray(128)), 0.0001f)

        // Two little-endian samples at +16384 (~0.5 normalized amplitude)
        val halfScale = byteArrayOf(0x00, 0x40, 0x00, 0x40)
        val rms = NativeAudioEngine.calculateRmsNormalized(halfScale)
        assertEquals(0.5f, rms, 0.01f)

        // Full negative -32768 clamps safely into [0, 1]
        val fullNegative = byteArrayOf(0x00, 0x80.toByte(), 0x00, 0x80.toByte())
        val maxRms = NativeAudioEngine.calculateRmsNormalized(fullNegative)
        assertTrue(maxRms in 0.99f..1.0f)
    }
}
