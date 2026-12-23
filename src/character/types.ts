export type CharacterModelFormat = 'vrm' | 'glb' | 'pmx';

export interface ImportedCharacterRecord {
  id: string;
  displayName: string;
  format: CharacterModelFormat;
  fileSizeBytes: number;
  importedAtMs: number;
  renderSupported: boolean;
  fallbackActive: boolean;
  statusMessage?: string;
}

export type CharacterValidationResult =
  | {
      valid: true;
      format: CharacterModelFormat;
      fileSizeBytes: number;
      safeName: string;
    }
  | {
      valid: false;
      code:
        | 'UNSUPPORTED_FORMAT'
        | 'FILE_TOO_SMALL'
        | 'FILE_TOO_LARGE'
        | 'CORRUPT_HEADER'
        | 'INVALID_FILE_SIGNATURE';
      message: string;
    };

export interface CharacterRendererAdapter {
  readonly id: string;
  supportsFormat(format: CharacterModelFormat): boolean;
  describeStatus(record: ImportedCharacterRecord): string;
}
