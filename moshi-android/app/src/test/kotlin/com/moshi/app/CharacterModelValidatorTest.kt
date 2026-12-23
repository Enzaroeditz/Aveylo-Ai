package com.moshi.app

import com.moshi.app.character.CharacterFileValidator
import com.moshi.app.character.CharacterModelFormat
import com.moshi.app.character.CharacterValidationResult
import com.moshi.app.character.ImportedCharacterRecord
import com.moshi.app.character.PhaseCPlaceholderRendererAdapter
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

import java.nio.ByteBuffer
import java.nio.ByteOrder

class CharacterModelValidatorTest {
    private fun makeGlbContainer(jsonBody: String): ByteArray {
        val rawJson = jsonBody.toByteArray(Charsets.UTF_8)
        val paddedLen = (rawJson.size + 3) and 3.inv()
        val paddedJson = ByteArray(paddedLen) { idx ->
            if (idx < rawJson.size) rawJson[idx] else 0x20
        }
        val totalLen = 12 + 8 + paddedLen
        val buf = ByteBuffer.allocate(totalLen).order(ByteOrder.LITTLE_ENDIAN)
        buf.putInt(0x46546C67) // "glTF"
        buf.putInt(2)          // version 2
        buf.putInt(totalLen)
        buf.putInt(paddedLen)
        buf.putInt(0x4E4F534A) // "JSON"
        buf.put(paddedJson)
        return buf.array()
    }

    private fun validGlbHeader(): ByteArray =
        makeGlbContainer("""{"asset":{"version":"2.0"}}""")

    private fun validVrm0Header(): ByteArray =
        makeGlbContainer("""{"asset":{"version":"2.0"},"extensions":{"VRM":{"specVersion":"0.0"}}}""")

    private fun validVrm1Header(): ByteArray =
        makeGlbContainer("""{"asset":{"version":"2.0"},"extensionsUsed":["VRMC_vrm"]}""")

    private fun validPmxHeader(): ByteArray = byteArrayOf(
        0x50, 0x4D, 0x58, 0x20, // "PMX "
        0x00, 0x00, 0x00, 0x40
    )

    @Test
    fun acceptsValidVrmGlbAndPmxHeadersWithinSizeLimit() {
        val vrm0 = CharacterFileValidator.validateHeaderAndSize("MoshiAvatar.vrm", 4096, validVrm0Header())
        assertTrue(vrm0 is CharacterValidationResult.Valid)
        assertEquals(CharacterModelFormat.VRM, (vrm0 as CharacterValidationResult.Valid).format)

        val vrm1 = CharacterFileValidator.validateHeaderAndSize("MoshiV1.vrm", 4096, validVrm1Header())
        assertTrue(vrm1 is CharacterValidationResult.Valid)

        val glb = CharacterFileValidator.validateHeaderAndSize("companion.glb", 2048, validGlbHeader())
        assertTrue(glb is CharacterValidationResult.Valid)

        val pmx = CharacterFileValidator.validateHeaderAndSize("miku.pmx", 2048, validPmxHeader())
        assertTrue(pmx is CharacterValidationResult.Valid)
    }

    @Test
    fun rejectsUnsupportedExtensionsOversizedFilesAndSpoofedVrmMetadata() {
        val badExt = CharacterFileValidator.validateHeaderAndSize("script.exe", 1024, validGlbHeader())
        assertEquals("UNSUPPORTED_FORMAT", (badExt as CharacterValidationResult.Invalid).code)

        val tooBig = CharacterFileValidator.validateHeaderAndSize(
            "huge.glb",
            CharacterFileValidator.MAX_FILE_BYTES + 1,
            validGlbHeader()
        )
        assertEquals("FILE_TOO_LARGE", (tooBig as CharacterValidationResult.Invalid).code)

        val spoofed = CharacterFileValidator.validateHeaderAndSize("fake.vrm", 1024, validPmxHeader())
        assertEquals("INVALID_FILE_SIGNATURE", (spoofed as CharacterValidationResult.Invalid).code)

        val plainGlbNamedVrm = CharacterFileValidator.validateHeaderAndSize("renamed.vrm", 2048, validGlbHeader())
        assertEquals("INVALID_VRM_METADATA", (plainGlbNamedVrm as CharacterValidationResult.Invalid).code)
    }

    @Test
    fun placeholderAdapterReportsFallbackToMoshiPhase3Character() {
        val adapter = PhaseCPlaceholderRendererAdapter()
        assertFalse(adapter.supportsFormat(CharacterModelFormat.VRM))
        val msg = adapter.describeStatus(
            ImportedCharacterRecord(
                id = "abc123",
                displayName = "avatar.vrm",
                format = CharacterModelFormat.VRM,
                filePath = "/data/user/0/com.moshi.app/files/characters/abc123/model.vrm",
                fileSizeBytes = 2048,
                importedAtMs = 1000L,
                renderSupported = false
            )
        )
        assertTrue(msg.contains("Phase 3 character active"))
    }
}
