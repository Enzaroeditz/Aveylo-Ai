package com.moshi.app.character

import android.content.Context
import android.net.Uri
import android.provider.OpenableColumns
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.InputStream
import java.util.Locale
import java.util.UUID

/**
 * On-device character model import & validation for .vrm, .glb, and .pmx files
 * using Android's Storage Access Framework (no broad external storage permissions).
 *
 * Phase C note: Models are validated and stored in app-private storage, while
 * rendering delegates to CharacterRendererAdapter. Until format-specific 3D runtimes
 * are wired in Phase E, unsupported formats report a clear message and fall back
 * to MOSHI's Phase 3 visual character.
 */
enum class CharacterModelFormat(val extension: String, val runtimeReady: Boolean) {
    VRM("vrm", false),
    GLB("glb", false),
    PMX("pmx", false);

    companion object {
        fun fromFilename(name: String): CharacterModelFormat? {
            val lower = name.trim().lowercase(Locale.ROOT)
            return entries.firstOrNull { lower.endsWith(".${it.extension}") }
        }
    }
}

sealed class CharacterValidationResult {
    data class Valid(
        val format: CharacterModelFormat,
        val fileSizeBytes: Long,
        val safeName: String
    ) : CharacterValidationResult()

    data class Invalid(val code: String, val message: String) : CharacterValidationResult()
}

data class ImportedCharacterRecord(
    val id: String,
    val displayName: String,
    val format: CharacterModelFormat,
    val filePath: String,
    val fileSizeBytes: Long,
    val importedAtMs: Long,
    val renderSupported: Boolean
) {
    fun toJson(): JSONObject = JSONObject()
        .put("id", id)
        .put("displayName", displayName)
        .put("format", format.extension)
        .put("fileSizeBytes", fileSizeBytes)
        .put("importedAtMs", importedAtMs)
        .put("renderSupported", renderSupported)
        .put("fallbackActive", !renderSupported)
}

interface CharacterRendererAdapter {
    fun supportsFormat(format: CharacterModelFormat): Boolean
    fun describeStatus(record: ImportedCharacterRecord): String
}

class PhaseCPlaceholderRendererAdapter : CharacterRendererAdapter {
    override fun supportsFormat(format: CharacterModelFormat): Boolean = format.runtimeReady

    override fun describeStatus(record: ImportedCharacterRecord): String =
        if (record.renderSupported) {
            "Loaded ${record.displayName} (${record.format.extension.uppercase(Locale.ROOT)})."
        } else {
            "Imported '${record.displayName}' (.${record.format.extension}). " +
                "In-app .${record.format.extension} 3D renderer integration is scheduled for Phase E; " +
                "keeping MOSHI's Phase 3 character active as fallback."
        }
}

object CharacterFileValidator {
    const val MIN_FILE_BYTES: Long = 64L
    const val MAX_FILE_BYTES: Long = 64L * 1024L * 1024L // 64 MB cap
    private const val GLB_HEADER_BYTES = 12
    private const val GLB_CHUNK_HEADER_BYTES = 8
    const val GLB_CHUNK_TYPE_JSON = 0x4E4F534A // 'J','S','O','N'
    const val MAX_JSON_CHUNK_BYTES = 4 * 1024 * 1024

    /**
     * Pure JVM-testable validator for extension, size bounds, binary magic,
     * and container metadata:
     * - .glb: binary glTF v2 header ('g','l','T','F', version 2) + JSON chunk
     * - .vrm: binary glTF v2 container whose JSON chunk includes VRM (0.x) or VRMC_vrm (1.0) metadata
     * - .pmx: MMD PMX header ('P','M','X',' ')
     */
    fun validateHeaderAndSize(
        filename: String,
        fileSizeBytes: Long,
        containerPrefix: ByteArray
    ): CharacterValidationResult {
        val format = CharacterModelFormat.fromFilename(filename)
            ?: return CharacterValidationResult.Invalid(
                "UNSUPPORTED_FORMAT",
                "Unsupported file format. Choose a .vrm, .glb, or .pmx character file."
            )

        if (fileSizeBytes < MIN_FILE_BYTES) {
            return CharacterValidationResult.Invalid(
                "FILE_TOO_SMALL",
                "Selected file appears empty or incomplete."
            )
        }
        if (fileSizeBytes > MAX_FILE_BYTES) {
            return CharacterValidationResult.Invalid(
                "FILE_TOO_LARGE",
                "Character file exceeds the 64 MB mobile safety limit."
            )
        }
        if (containerPrefix.size < 8) {
            return CharacterValidationResult.Invalid(
                "CORRUPT_HEADER",
                "Could not read character file header."
            )
        }

        when (format) {
            CharacterModelFormat.PMX -> {
                val isPmx =
                    containerPrefix[0] == 0x50.toByte() && // 'P'
                    containerPrefix[1] == 0x4D.toByte() && // 'M'
                    containerPrefix[2] == 0x58.toByte() && // 'X'
                    containerPrefix[3] == 0x20.toByte()    // ' '
                if (!isPmx) {
                    return CharacterValidationResult.Invalid(
                        "INVALID_FILE_SIGNATURE",
                        "File does not have a valid .pmx binary header."
                    )
                }
            }
            CharacterModelFormat.GLB, CharacterModelFormat.VRM -> {
                val isGltfMagic =
                    containerPrefix[0] == 0x67.toByte() && // 'g'
                    containerPrefix[1] == 0x6C.toByte() && // 'l'
                    containerPrefix[2] == 0x54.toByte() && // 'T'
                    containerPrefix[3] == 0x46.toByte()    // 'F'
                val version = readUint32Le(containerPrefix, 4)
                if (!isGltfMagic || version != 2L) {
                    return CharacterValidationResult.Invalid(
                        "INVALID_FILE_SIGNATURE",
                        "File does not have a valid glTF 2.0 binary container header."
                    )
                }

                if (format == CharacterModelFormat.VRM) {
                    val vrmCheck = validateVrmContainerMetadata(containerPrefix)
                    if (vrmCheck != null) return vrmCheck
                }
            }
        }

        val cleanName = filename.trim()
            .replace(Regex("[^A-Za-z0-9._ -]"), "_")
            .take(80)
            .ifEmpty { "moshi-model.${format.extension}" }

        return CharacterValidationResult.Valid(format, fileSizeBytes, cleanName)
    }

    private fun validateVrmContainerMetadata(bytes: ByteArray): CharacterValidationResult.Invalid? {
        if (bytes.size < GLB_HEADER_BYTES + GLB_CHUNK_HEADER_BYTES) {
            return CharacterValidationResult.Invalid(
                "CORRUPT_VRM_CONTAINER",
                "VRM container is missing its glTF JSON metadata chunk."
            )
        }
        val chunkLengthLong = readUint32Le(bytes, 12)
        val chunkType = readUint32Le(bytes, 16).toInt()
        if (chunkType != GLB_CHUNK_TYPE_JSON || chunkLengthLong <= 2L || chunkLengthLong > MAX_JSON_CHUNK_BYTES) {
            return CharacterValidationResult.Invalid(
                "INVALID_VRM_CONTAINER",
                "Selected .vrm file does not start with a valid glTF JSON chunk."
            )
        }
        val chunkEnd = GLB_HEADER_BYTES + GLB_CHUNK_HEADER_BYTES + chunkLengthLong.toInt()
        if (bytes.size < chunkEnd) {
            return CharacterValidationResult.Invalid(
                "TRUNCATED_VRM_METADATA",
                "Could not read the complete VRM JSON metadata chunk."
            )
        }

        return try {
            val jsonText = String(
                bytes,
                GLB_HEADER_BYTES + GLB_CHUNK_HEADER_BYTES,
                chunkLengthLong.toInt(),
                Charsets.UTF_8
            ).trimEnd('\u0000', ' ')
            val root = JSONObject(jsonText)
            val extensions = root.optJSONObject("extensions")
            val extensionsUsed = root.optJSONArray("extensionsUsed")

            val hasVrmExtensionObj = extensions != null &&
                (extensions.has("VRM") || extensions.has("VRMC_vrm"))
            var hasVrmUsed = false
            if (extensionsUsed != null) {
                for (i in 0 until extensionsUsed.length()) {
                    val name = extensionsUsed.optString(i)
                    if (name == "VRM" || name == "VRMC_vrm") {
                        hasVrmUsed = true
                        break
                    }
                }
            }
            if (!hasVrmExtensionObj && !hasVrmUsed) {
                CharacterValidationResult.Invalid(
                    "INVALID_VRM_METADATA",
                    "Selected .vrm file is a plain GLB without VRM/VRMC_vrm avatar metadata."
                )
            } else {
                null
            }
        } catch (_: Exception) {
            CharacterValidationResult.Invalid(
                "CORRUPT_VRM_METADATA",
                "VRM glTF JSON metadata could not be parsed."
            )
        }
    }

    private fun readUint32Le(bytes: ByteArray, offset: Int): Long =
        (bytes[offset].toLong() and 0xFFL) or
            ((bytes[offset + 1].toLong() and 0xFFL) shl 8) or
            ((bytes[offset + 2].toLong() and 0xFFL) shl 16) or
            ((bytes[offset + 3].toLong() and 0xFFL) shl 24)
}

class CharacterModelManager(
    private val context: Context,
    private val rendererAdapter: CharacterRendererAdapter = PhaseCPlaceholderRendererAdapter()
) {
    private val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
    private val storageDir: File = File(context.filesDir, "characters").apply { mkdirs() }

    fun importFromSafUri(uri: Uri): Result<ImportedCharacterRecord> {
        return try {
            val meta = resolveSafMetadata(uri)
            val prefixBytes = context.contentResolver.openInputStream(uri)?.use { stream ->
                readGlbOrHeaderPrefix(stream)
            } ?: return Result.failure(IllegalStateException("Unable to read selected file."))

            val sizeToCheck = if (meta.sizeBytes > 0) meta.sizeBytes else prefixBytes.size.toLong()
            val validation = CharacterFileValidator.validateHeaderAndSize(
                meta.displayName,
                sizeToCheck,
                prefixBytes
            )
            if (validation is CharacterValidationResult.Invalid) {
                return Result.failure(IllegalArgumentException("${validation.code}: ${validation.message}"))
            }
            val valid = validation as CharacterValidationResult.Valid

            val id = UUID.randomUUID().toString().take(12)
            val targetDir = File(storageDir, id).apply { mkdirs() }
            val destFile = File(targetDir, "model.${valid.format.extension}")

            var copiedBytes = 0L
            context.contentResolver.openInputStream(uri)?.use { input ->
                destFile.outputStream().use { output ->
                    val buf = ByteArray(8192)
                    while (true) {
                        val read = input.read(buf)
                        if (read == -1) break
                        copiedBytes += read
                        if (copiedBytes > CharacterFileValidator.MAX_FILE_BYTES) {
                            destFile.delete()
                            targetDir.deleteRecursively()
                            return Result.failure(IllegalArgumentException("FILE_TOO_LARGE: Exceeds 64 MB limit."))
                        }
                        output.write(buf, 0, read)
                    }
                }
            } ?: return Result.failure(IllegalStateException("Could not open input stream."))

            val record = ImportedCharacterRecord(
                id = id,
                displayName = valid.safeName,
                format = valid.format,
                filePath = destFile.absolutePath,
                fileSizeBytes = copiedBytes,
                importedAtMs = System.currentTimeMillis(),
                renderSupported = rendererAdapter.supportsFormat(valid.format)
            )
            saveRecord(record)
            Result.success(record)
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    fun listModels(): List<ImportedCharacterRecord> {
        val raw = prefs.getString(KEY_MODELS, "[]") ?: "[]"
        return try {
            val arr = JSONArray(raw)
            buildList {
                for (i in 0 until arr.length()) {
                    val obj = arr.optJSONObject(i) ?: continue
                    val fmt = CharacterModelFormat.entries.firstOrNull {
                        it.extension == obj.optString("format")
                    } ?: continue
                    val path = obj.optString("filePath")
                    if (path.isBlank() || !File(path).exists()) continue
                    add(
                        ImportedCharacterRecord(
                            id = obj.optString("id"),
                            displayName = obj.optString("displayName"),
                            format = fmt,
                            filePath = path,
                            fileSizeBytes = obj.optLong("fileSizeBytes"),
                            importedAtMs = obj.optLong("importedAtMs"),
                            renderSupported = rendererAdapter.supportsFormat(fmt)
                        )
                    )
                }
            }
        } catch (_: Exception) {
            emptyList()
        }
    }

    fun deleteModel(id: String): Boolean {
        val existing = listModels()
        val target = existing.firstOrNull { it.id == id } ?: return false
        File(target.filePath).parentFile?.deleteRecursively()
        val remaining = existing.filterNot { it.id == id }
        persistList(remaining)
        return true
    }

    fun describeStatus(record: ImportedCharacterRecord): String =
        rendererAdapter.describeStatus(record)

    private fun saveRecord(record: ImportedCharacterRecord) {
        val next = listModels().filterNot { it.id == record.id } + record
        persistList(next)
    }

    private fun persistList(records: List<ImportedCharacterRecord>) {
        val arr = JSONArray()
        for (r in records) {
            arr.put(
                JSONObject()
                    .put("id", r.id)
                    .put("displayName", r.displayName)
                    .put("format", r.format.extension)
                    .put("filePath", r.filePath)
                    .put("fileSizeBytes", r.fileSizeBytes)
                    .put("importedAtMs", r.importedAtMs)
            )
        }
        prefs.edit().putString(KEY_MODELS, arr.toString()).apply()
    }

    private data class SafMeta(val displayName: String, val sizeBytes: Long)

    private fun resolveSafMetadata(uri: Uri): SafMeta {
        var name = uri.lastPathSegment ?: "model"
        var size = -1L
        context.contentResolver.query(uri, null, null, null, null)?.use { cursor ->
            if (cursor.moveToFirst()) {
                val nameIdx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                val sizeIdx = cursor.getColumnIndex(OpenableColumns.SIZE)
                if (nameIdx >= 0) name = cursor.getString(nameIdx) ?: name
                if (sizeIdx >= 0 && !cursor.isNull(sizeIdx)) size = cursor.getLong(sizeIdx)
            }
        }
        return SafMeta(name, size)
    }

    private fun readGlbOrHeaderPrefix(stream: InputStream): ByteArray {
        val initial = readExactOrEof(stream, 20)
        if (initial.size < 20) return initial

        val isGlb =
            initial[0] == 0x67.toByte() &&
            initial[1] == 0x6C.toByte() &&
            initial[2] == 0x54.toByte() &&
            initial[3] == 0x46.toByte()
        if (!isGlb) return initial

        val chunkLen =
            (initial[12].toLong() and 0xFFL) or
            ((initial[13].toLong() and 0xFFL) shl 8) or
            ((initial[14].toLong() and 0xFFL) shl 16) or
            ((initial[15].toLong() and 0xFFL) shl 24)
        val chunkType =
            (initial[16].toInt() and 0xFF) or
            ((initial[17].toInt() and 0xFF) shl 8) or
            ((initial[18].toInt() and 0xFF) shl 16) or
            ((initial[19].toInt() and 0xFF) shl 24)

        if (
            chunkType != CharacterFileValidator.GLB_CHUNK_TYPE_JSON ||
            chunkLen <= 0L ||
            chunkLen > CharacterFileValidator.MAX_JSON_CHUNK_BYTES
        ) {
            return initial
        }

        val jsonPayload = readExactOrEof(stream, chunkLen.toInt())
        return initial + jsonPayload
    }

    private fun readExactOrEof(stream: InputStream, count: Int): ByteArray {
        val buf = ByteArray(count)
        var offset = 0
        while (offset < count) {
            val r = stream.read(buf, offset, count - offset)
            if (r == -1) break
            offset += r
        }
        return buf.copyOf(offset)
    }

    companion object {
        private const val PREFS_NAME = "moshi.characters.v1"
        private const val KEY_MODELS = "imported_models"
    }
}
