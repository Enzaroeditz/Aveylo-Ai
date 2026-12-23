import type {
  CharacterModelFormat,
  CharacterRendererAdapter,
  ImportedCharacterRecord,
} from './types';

export interface ResolvedCharacterRenderer {
  mode: 'custom_adapter' | 'moshi_phase3_fallback';
  adapterId: string;
  fallbackActive: boolean;
  message: string;
}

const phaseCDeferredAdapter: CharacterRendererAdapter = {
  id: 'moshi_phase3_fallback',
  supportsFormat: () => false,
  describeStatus: (record) =>
    `Imported '${record.displayName}' (.${record.format}). ` +
    `In-app .${record.format} runtime rendering is scheduled for a future phase; keeping MOSHI Phase 3 character active.`,
};

export const threeGlbVrmAdapter: CharacterRendererAdapter = {
  id: 'three_gltf_loader',
  supportsFormat: (format) => format === 'glb' || format === 'vrm',
  describeStatus: (record) =>
    `Rendering ${record.displayName} (.${record.format.toUpperCase()}) on Three.js 3D stage.`,
};

export const threePmxAdapter: CharacterRendererAdapter = {
  id: 'three_pmx_mmd_loader',
  supportsFormat: (format) => format === 'pmx',
  describeStatus: (record) =>
    `Rendering ${record.displayName} (.PMX) via Three.js MMD mesh & bone loader.`,
};

export class CharacterRendererRegistry {
  private readonly adapters: CharacterRendererAdapter[] = [];

  register(adapter: CharacterRendererAdapter): void {
    const idx = this.adapters.findIndex((a) => a.id === adapter.id);
    if (idx >= 0) {
      this.adapters[idx] = adapter;
    } else {
      this.adapters.push(adapter);
    }
  }

  supportsFormat(format: CharacterModelFormat): boolean {
    return this.adapters.some((adapter) => adapter.supportsFormat(format));
  }

  resolveForRecord(record: ImportedCharacterRecord | null): ResolvedCharacterRenderer {
    if (!record) {
      return {
        mode: 'moshi_phase3_fallback',
        adapterId: phaseCDeferredAdapter.id,
        fallbackActive: true,
        message: 'Using MOSHI Phase 3 volumetric character.',
      };
    }

    const matching = this.adapters.find((adapter) => adapter.supportsFormat(record.format));
    if (!matching || !record.renderSupported) {
      return {
        mode: 'moshi_phase3_fallback',
        adapterId: phaseCDeferredAdapter.id,
        fallbackActive: true,
        message: phaseCDeferredAdapter.describeStatus(record),
      };
    }

    return {
      mode: 'custom_adapter',
      adapterId: matching.id,
      fallbackActive: false,
      message: matching.describeStatus(record),
    };
  }
}

export function createDefaultCharacterRendererRegistry(): CharacterRendererRegistry {
  return new CharacterRendererRegistry();
}

export function createThreeRuntimeRendererRegistry(): CharacterRendererRegistry {
  const registry = new CharacterRendererRegistry();
  registry.register(threeGlbVrmAdapter);
  registry.register(threePmxAdapter);
  return registry;
}
