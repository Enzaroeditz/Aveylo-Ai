import type { HologramProfile, PerformanceProfile } from '../../utils/hologramSettings';

export type SentinelState =
  | 'idle'
  | 'listening'
  | 'thinking'
  | 'speaking'
  | 'interrupted'
  | 'muted'
  | 'offline';

export interface SentinelAudioData {
  micRms: number; // 0..1 live microphone input RMS
  outputRms: number; // 0..1 live AI voice playback RMS
  bands?: [number, number, number, number]; // optional 4-band spectrum
}

export interface SentinelStats {
  fps: number;
  webglVersion: string;
  rendererName: string;
  isSoftwareGl: boolean;
  bustMode: 'procedural';
  particleCount: number;
  contextLost: boolean;
}

export interface SentinelControllerAPI {
  setState: (state: SentinelState | string) => boolean;
  getState: () => SentinelState;
  setAudioLevel: (micRms: number, outputRms: number) => void;
  setFrequencyData: (bands: [number, number, number, number]) => void;
  setProfile: (profile: Partial<HologramProfile>) => void;
  setQuality: (quality: PerformanceProfile) => void;
  resetCamera: () => void;
  pause: () => void;
  resume: () => void;
  resize: (width: number, height: number) => void;
  getStats: () => SentinelStats;
  dispose: () => void;
}

declare global {
  interface Window {
    Sentinel?: {
      setState: (s: string) => boolean;
      getState: () => string;
      getStats?: () => SentinelStats;
    };
  }
}
