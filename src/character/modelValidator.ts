import type { CharacterModelFormat, CharacterValidationResult } from './types';

export const CHARACTER_MIN_BYTES = 64;
export const CHARACTER_MAX_BYTES = 64 * 1024 * 1024; // 64 MB cap
const GLB_HEADER_BYTES = 12;
const GLB_CHUNK_HEADER_BYTES = 8;
const GLB_CHUNK_TYPE_JSON = 0x4e4f534a; // 'J','S','O','N'
const MAX_JSON_CHUNK_BYTES = 4 * 1024 * 1024;

export const SUPPORTED_CHARACTER_EXTENSIONS: readonly CharacterModelFormat[] = [
  'vrm',
  'glb',
  'pmx',
];

export function detectCharacterFormat(filename: string): CharacterModelFormat | null {
  const lower = filename.trim().toLowerCase();
  for (const ext of SUPPORTED_CHARACTER_EXTENSIONS) {
    if (lower.endsWith(`.${ext}`)) {
      return ext;
    }
  }
  return null;
}

function readUint32Le(bytes: Uint8Array, offset: number): number {
  return (
    (bytes[offset] |
      (bytes[offset + 1] << 8) |
      (bytes[offset + 2] << 16) |
      (bytes[offset + 3] << 24)) >>>
    0
  );
}

function validateVrmContainer(bytes: Uint8Array): CharacterValidationResult | null {
  if (bytes.length < GLB_HEADER_BYTES + GLB_CHUNK_HEADER_BYTES) {
    return {
      valid: false,
      code: 'CORRUPT_HEADER',
      message: 'VRM container is missing its glTF JSON metadata chunk.',
    };
  }
  const chunkLength = readUint32Le(bytes, 12);
  const chunkType = readUint32Le(bytes, 16);
  if (
    chunkType !== GLB_CHUNK_TYPE_JSON ||
    chunkLength <= 2 ||
    chunkLength > MAX_JSON_CHUNK_BYTES
  ) {
    return {
      valid: false,
      code: 'INVALID_FILE_SIGNATURE',
      message: 'Selected .vrm file does not start with a valid glTF JSON chunk.',
    };
  }
  const chunkEnd = GLB_HEADER_BYTES + GLB_CHUNK_HEADER_BYTES + chunkLength;
  if (bytes.length < chunkEnd) {
    return {
      valid: false,
      code: 'CORRUPT_HEADER',
      message: 'VRM JSON metadata chunk is incomplete or truncated.',
    };
  }
  try {
    const jsonBytes = bytes.slice(GLB_HEADER_BYTES + GLB_CHUNK_HEADER_BYTES, chunkEnd);
    const jsonText = new TextDecoder('utf-8').decode(jsonBytes).replace(/[\u0000 ]+$/, '');
    const parsed = JSON.parse(jsonText) as {
      extensions?: Record<string, unknown>;
      extensionsUsed?: unknown;
    };
    const hasExtObj = Boolean(
      parsed.extensions && ('VRM' in parsed.extensions || 'VRMC_vrm' in parsed.extensions)
    );
    const hasExtUsed =
      Array.isArray(parsed.extensionsUsed) &&
      parsed.extensionsUsed.some((e) => e === 'VRM' || e === 'VRMC_vrm');

    if (!hasExtObj && !hasExtUsed) {
      return {
        valid: false,
        code: 'INVALID_FILE_SIGNATURE',
        message: 'Selected .vrm file lacks VRM or VRMC_vrm container metadata.',
      };
    }
    return null;
  } catch {
    return {
      valid: false,
      code: 'CORRUPT_HEADER',
      message: 'VRM glTF JSON metadata could not be parsed.',
    };
  }
}

export function validateCharacterModelHeader(
  filename: string,
  fileSizeBytes: number,
  containerBytes: Uint8Array
): CharacterValidationResult {
  const format = detectCharacterFormat(filename);
  if (!format) {
    return {
      valid: false,
      code: 'UNSUPPORTED_FORMAT',
      message: 'Unsupported format. Please select a .vrm, .glb, or .pmx character file.',
    };
  }

  if (fileSizeBytes < CHARACTER_MIN_BYTES) {
    return {
      valid: false,
      code: 'FILE_TOO_SMALL',
      message: 'Selected character file is empty or incomplete.',
    };
  }

  if (fileSizeBytes > CHARACTER_MAX_BYTES) {
    return {
      valid: false,
      code: 'FILE_TOO_LARGE',
      message: 'Selected character file exceeds the 64 MB mobile limit.',
    };
  }

  if (containerBytes.length < 8) {
    return {
      valid: false,
      code: 'CORRUPT_HEADER',
      message: 'Unable to read character binary header.',
    };
  }

  if (format === 'glb' || format === 'vrm') {
    const isGltfMagic =
      containerBytes[0] === 0x67 && // g
      containerBytes[1] === 0x6c && // l
      containerBytes[2] === 0x54 && // T
      containerBytes[3] === 0x46;   // F
    const version = readUint32Le(containerBytes, 4);
    if (!isGltfMagic || version !== 2) {
      return {
        valid: false,
        code: 'INVALID_FILE_SIGNATURE',
        message: `File header does not match a valid .${format} glTF 2.0 container.`,
      };
    }
    if (format === 'vrm') {
      const vrmErr = validateVrmContainer(containerBytes);
      if (vrmErr) return vrmErr;
    }
  } else if (format === 'pmx') {
    const isPmx =
      containerBytes[0] === 0x50 && // P
      containerBytes[1] === 0x4d && // M
      containerBytes[2] === 0x58 && // X
      containerBytes[3] === 0x20;   // ' '
    if (!isPmx) {
      return {
        valid: false,
        code: 'INVALID_FILE_SIGNATURE',
        message: 'File header does not match a valid .pmx model.',
      };
    }
  }

  const safeName =
    filename
      .trim()
      .replace(/[^A-Za-z0-9._ -]/g, '_')
      .slice(0, 80) || `moshi-model.${format}`;

  return {
    valid: true,
    format,
    fileSizeBytes,
    safeName,
  };
}
