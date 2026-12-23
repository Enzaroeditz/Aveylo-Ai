/**
 * Unified Interface Mode, Hologram Studio, Startup Branding & Performance settings store.
 * Each of the 4 hologram renderers keeps its own independent saved customization profile.
 */

export type AppInterfaceMode = 'classic' | 'sentinel' | 'beast';

export type HologramRendererId =
  | 'moshi_reactor'
  | 'sentinel_humanoid'
  | 'ultron_reactor_v2'
  | 'openultron_orb';

export type PerformanceProfile = 'auto' | 'battery' | 'balanced' | 'high' | 'ultra';

export type StartupStyle = 'aveylo_crimson' | 'cyber_cyan' | 'minimal_gold';

export interface HologramProfile {
  scale: number; // 0.65 .. 1.5
  offsetX: number; // -20 .. 20 (%)
  offsetY: number; // -20 .. 20 (%)
  cameraDistance: number; // 6.2 .. 11.5
  brightness: number; // 0.55 .. 1.6
  contrast: number; // 0.75 .. 1.4
  bloomStrength: number; // 0 .. 1.6
  glowIntensity: number; // 0 .. 1.6
  particleDensity: number; // 0.3 .. 1.2
  showBackground: boolean; // mountains / fog / dust for Sentinel
  animationSpeed: number; // 0.4 .. 2.0
  rotationSpeed: number; // 0 .. 2.0
  audioSensitivity: number; // 0.4 .. 2.2
  colorMode: 'original' | 'crimson' | 'cyan';
  showHudRings: boolean;
}

export interface StartupSettings {
  enabled: boolean;
  beastStartupEnabled: boolean;
  soundEnabled: boolean;
  soundVolume: number; // 0 .. 1
  visualStyle: StartupStyle;
  speed: number; // 0.75 .. 1.5 (1 = 3.0s)
}

export interface HologramCatalogEntry {
  id: HologramRendererId;
  code: string;
  name: string;
  tagline: string;
  engine: string;
  offlineReady: boolean;
}

export const HOLOGRAM_CATALOG: readonly HologramCatalogEntry[] = [
  {
    id: 'moshi_reactor',
    code: '01',
    name: 'Original Moshi Reactor',
    tagline: 'Liquid-glass 3D sphere core with orbital rings',
    engine: 'Canvas / CSS 3D · Original Moshi',
    offlineReady: true,
  },
  {
    id: 'sentinel_humanoid',
    code: '02',
    name: 'Sentinel Humanoid',
    tagline: 'Topographic humanoid bust, neural synapses & ridge mountains',
    engine: 'Three.js WebGL · Local procedural bust',
    offlineReady: true,
  },
  {
    id: 'ultron_reactor_v2',
    code: '03',
    name: 'Ultron Reactor v2',
    tagline: 'Supplied holographic globe reactor with tactical HUD rings',
    engine: 'MOSHI_Reactor_v2 asset',
    offlineReady: false,
  },
  {
    id: 'openultron_orb',
    code: '04',
    name: 'OpenUltron Neural Orb',
    tagline: '96k-grain WebGL2 neural cloud with 2D filament fallback',
    engine: 'WebGL2 Float RT · Apache 2.0',
    offlineReady: true,
  },
] as const;

export const DEFAULT_HOLOGRAM_PROFILE: HologramProfile = {
  scale: 1.0,
  offsetX: 0,
  offsetY: 0,
  cameraDistance: 8.2,
  brightness: 1.05,
  contrast: 1.05,
  bloomStrength: 0.92,
  glowIntensity: 1.0,
  particleDensity: 0.85,
  showBackground: true,
  animationSpeed: 1.0,
  rotationSpeed: 1.0,
  audioSensitivity: 1.15,
  colorMode: 'original',
  showHudRings: true,
};

export const DEFAULT_HOLOGRAM_PROFILES: Record<HologramRendererId, HologramProfile> = {
  moshi_reactor: { ...DEFAULT_HOLOGRAM_PROFILE },
  sentinel_humanoid: { ...DEFAULT_HOLOGRAM_PROFILE, colorMode: 'crimson', bloomStrength: 0.95 },
  ultron_reactor_v2: { ...DEFAULT_HOLOGRAM_PROFILE, colorMode: 'cyan' },
  openultron_orb: { ...DEFAULT_HOLOGRAM_PROFILE, colorMode: 'crimson', bloomStrength: 1.05 },
};

export const DEFAULT_STARTUP_SETTINGS: StartupSettings = {
  enabled: true,
  beastStartupEnabled: true,
  soundEnabled: false,
  soundVolume: 0.35,
  visualStyle: 'aveylo_crimson',
  speed: 1.0,
};

const KEYS = {
  interfaceMode: 'isha_interface_mode_v2',
  legacyVisualMode: 'isha_visual_mode_v1',
  selectedHologram: 'isha_selected_hologram_v2',
  profiles: 'isha_hologram_profiles_v2',
  startup: 'isha_startup_settings_v2',
  performance: 'isha_performance_profile_v2',
} as const;

export function loadInterfaceMode(): AppInterfaceMode {
  try {
    const raw = window.localStorage.getItem(KEYS.interfaceMode);
    if (raw === 'classic' || raw === 'sentinel' || raw === 'beast') return raw;
    // Migrate legacy dual-mode key
    const legacy = window.localStorage.getItem(KEYS.legacyVisualMode);
    if (legacy === 'ultron') return 'beast';
    return 'classic';
  } catch {
    return 'classic';
  }
}

export function saveInterfaceMode(mode: AppInterfaceMode): void {
  try {
    window.localStorage.setItem(KEYS.interfaceMode, mode);
    window.localStorage.setItem(
      KEYS.legacyVisualMode,
      mode === 'classic' ? 'isha' : 'ultron'
    );
  } catch {
    // ignore
  }
}

export function loadSelectedHologram(): HologramRendererId {
  try {
    const raw = window.localStorage.getItem(KEYS.selectedHologram);
    if (
      raw === 'moshi_reactor' ||
      raw === 'sentinel_humanoid' ||
      raw === 'ultron_reactor_v2' ||
      raw === 'openultron_orb'
    ) {
      return raw;
    }
    return 'sentinel_humanoid';
  } catch {
    return 'sentinel_humanoid';
  }
}

export function saveSelectedHologram(id: HologramRendererId): void {
  try {
    window.localStorage.setItem(KEYS.selectedHologram, id);
  } catch {
    // ignore
  }
}

export function loadHologramProfiles(): Record<HologramRendererId, HologramProfile> {
  try {
    const raw = window.localStorage.getItem(KEYS.profiles);
    if (!raw) return cloneAllProfiles(DEFAULT_HOLOGRAM_PROFILES);
    const parsed = JSON.parse(raw) as Partial<Record<HologramRendererId, Partial<HologramProfile>>>;
    const out = cloneAllProfiles(DEFAULT_HOLOGRAM_PROFILES);
    for (const id of Object.keys(out) as HologramRendererId[]) {
      if (parsed[id] && typeof parsed[id] === 'object') {
        out[id] = { ...out[id], ...parsed[id] };
      }
    }
    return out;
  } catch {
    return cloneAllProfiles(DEFAULT_HOLOGRAM_PROFILES);
  }
}

export function saveHologramProfiles(
  profiles: Record<HologramRendererId, HologramProfile>
): void {
  try {
    window.localStorage.setItem(KEYS.profiles, JSON.stringify(profiles));
  } catch {
    // ignore
  }
}

function cloneAllProfiles(
  src: Record<HologramRendererId, HologramProfile>
): Record<HologramRendererId, HologramProfile> {
  return {
    moshi_reactor: { ...src.moshi_reactor },
    sentinel_humanoid: { ...src.sentinel_humanoid },
    ultron_reactor_v2: { ...src.ultron_reactor_v2 },
    openultron_orb: { ...src.openultron_orb },
  };
}

export function loadStartupSettings(): StartupSettings {
  try {
    const raw = window.localStorage.getItem(KEYS.startup);
    if (!raw) return { ...DEFAULT_STARTUP_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<StartupSettings>;
    return {
      ...DEFAULT_STARTUP_SETTINGS,
      ...parsed,
      soundVolume:
        typeof parsed.soundVolume === 'number'
          ? Math.max(0, Math.min(1, parsed.soundVolume))
          : DEFAULT_STARTUP_SETTINGS.soundVolume,
      speed:
        typeof parsed.speed === 'number'
          ? Math.max(0.75, Math.min(1.5, parsed.speed))
          : DEFAULT_STARTUP_SETTINGS.speed,
    };
  } catch {
    return { ...DEFAULT_STARTUP_SETTINGS };
  }
}

export function saveStartupSettings(settings: StartupSettings): void {
  try {
    window.localStorage.setItem(KEYS.startup, JSON.stringify(settings));
  } catch {
    // ignore
  }
}

export function loadPerformanceProfile(): PerformanceProfile {
  try {
    const raw = window.localStorage.getItem(KEYS.performance);
    if (
      raw === 'auto' ||
      raw === 'battery' ||
      raw === 'balanced' ||
      raw === 'high' ||
      raw === 'ultra'
    ) {
      return raw;
    }
    return 'auto';
  } catch {
    return 'auto';
  }
}

export function savePerformanceProfile(profile: PerformanceProfile): void {
  try {
    window.localStorage.setItem(KEYS.performance, profile);
  } catch {
    // ignore
  }
}
