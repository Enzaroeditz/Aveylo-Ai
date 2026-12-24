/**
 * Centralized connection & subsystem health manager for Aveylo AI.
 * Separates Android standalone execution (no local Express server),
 * optional Android remote backend mode, and Web Express mode so that
 * a failed server fetch is never misreported as a missing API key.
 */

export type RuntimeConnectionMode =
  | 'android_standalone'
  | 'android_remote_backend'
  | 'web_express';

export type SubsystemStatus =
  | 'INITIALIZING'
  | 'READY'
  | 'KEY SAVED'
  | 'VERIFYING'
  | 'VERIFIED'
  | 'CONNECTED'
  | 'CONNECTING'
  | 'LISTENING'
  | 'STANDALONE MODE'
  | 'NOT CONFIGURED'
  | 'INVALID KEY'
  | 'INVALID CREDENTIAL'
  | 'MODEL UNAVAILABLE'
  | 'OFFLINE'
  | 'SERVER UNAVAILABLE'
  | 'CONNECTION ERROR'
  | 'PERMISSION DENIED'
  | 'AUTHENTICATION FAILED'
  | 'QUOTA EXCEEDED'
  | 'RATE LIMITED'
  | 'UNSUPPORTED';

export type SubsystemKey =
  | 'internet'
  | 'androidBridge'
  | 'remoteBackend'
  | 'primaryBrain'
  | 'secondaryBrain'
  | 'geminiLive'
  | 'microphone'
  | 'audioPlayback'
  | 'agentEngine'
  | 'memoryEngine';

export interface SubsystemEntry {
  key: SubsystemKey;
  label: string;
  status: SubsystemStatus;
  detail: string;
  latencyMs?: number;
  updatedAt: number;
}

export interface ConnectionSnapshot {
  mode: RuntimeConnectionMode;
  remoteBackendUrl: string | null;
  subsystems: Record<SubsystemKey, SubsystemEntry>;
}

const BACKEND_URL_STORAGE_KEY = 'aveylo_remote_backend_url_v1';

export function normalizeRemoteBackendUrl(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    // Do not allow localhost/127.0.0.1 as a persisted production default on Android
    const host = parsed.hostname.toLowerCase();
    if (parsed.protocol === 'http:' && host !== 'localhost' && host !== '127.0.0.1' && host !== '10.0.2.2') {
      return null;
    }
    return `${parsed.origin}${parsed.pathname.replace(/\/+$/, '')}`;
  } catch {
    return null;
  }
}

export function isLocalAssetOrigin(origin: string | undefined): boolean {
  if (!origin) return false;
  return (
    origin.includes('appassets.androidplatform.net') ||
    origin.startsWith('file://') ||
    origin === 'null'
  );
}

export function detectRuntimeMode(params: {
  isAndroidHost: boolean;
  origin?: string;
  remoteBackendUrl?: string | null;
}): RuntimeConnectionMode {
  const cleanRemote = normalizeRemoteBackendUrl(params.remoteBackendUrl);
  if (params.isAndroidHost || isLocalAssetOrigin(params.origin)) {
    return cleanRemote ? 'android_remote_backend' : 'android_standalone';
  }
  return 'web_express';
}

export function resolveApiUrl(
  path: string,
  mode: RuntimeConnectionMode,
  remoteBackendUrl: string | null
): string | null {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  if (mode === 'android_standalone') {
    return null;
  }
  if (mode === 'android_remote_backend') {
    const base = normalizeRemoteBackendUrl(remoteBackendUrl);
    return base ? `${base}${normalizedPath}` : null;
  }
  return normalizedPath;
}

export function resolveWebSocketUrl(
  path: string,
  mode: RuntimeConnectionMode,
  remoteBackendUrl: string | null,
  windowLocation?: { protocol: string; host: string }
): string | null {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  if (mode === 'android_standalone') {
    return null;
  }
  if (mode === 'android_remote_backend') {
    const base = normalizeRemoteBackendUrl(remoteBackendUrl);
    if (!base) return null;
    const wsBase = base.replace(/^https:/i, 'wss:').replace(/^http:/i, 'ws:');
    return `${wsBase}${normalizedPath}`;
  }
  if (!windowLocation) return null;
  const proto = windowLocation.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${windowLocation.host}${normalizedPath}`;
}

export function mapProviderErrorCodeToStatus(code: string | undefined, httpStatus?: number): SubsystemStatus {
  const upper = (code || '').toUpperCase();
  if (httpStatus === 401 || upper.includes('AUTH_ERROR') || upper.includes('AUTHENTICATION')) {
    return 'AUTHENTICATION FAILED';
  }
  if (upper.includes('INVALID_KEY') || upper.includes('INVALID_API_KEY')) {
    return 'INVALID KEY';
  }
  if (upper.includes('MISSING_KEY') || upper.includes('MISSING_API_KEY') || upper.includes('UNCONFIGURED')) {
    return 'NOT CONFIGURED';
  }
  if (upper.includes('QUOTA') || upper.includes('BILLING') || httpStatus === 402) {
    return 'QUOTA EXCEEDED';
  }
  if (upper.includes('RATE_LIMIT') || httpStatus === 429) {
    return 'RATE LIMITED';
  }
  if (upper.includes('UNSUPPORTED') || upper.includes('MODEL_NOT_FOUND')) {
    return 'UNSUPPORTED';
  }
  if (upper.includes('OFFLINE') || upper.includes('NETWORK')) {
    return 'OFFLINE';
  }
  if (httpStatus && httpStatus >= 500) {
    return 'SERVER UNAVAILABLE';
  }
  return 'SERVER UNAVAILABLE';
}

function makeEntry(key: SubsystemKey, label: string, status: SubsystemStatus, detail: string): SubsystemEntry {
  return { key, label, status, detail, updatedAt: Date.now() };
}

class AveyloConnectionManager {
  private remoteBackendUrl: string | null = null;
  private listeners = new Set<(snap: ConnectionSnapshot) => void>();
  private subsystems: Record<SubsystemKey, SubsystemEntry>;

  constructor() {
    this.remoteBackendUrl = this.readPersistedBackendUrl();
    const now = Date.now();
    this.subsystems = {
      internet: {
        key: 'internet',
        label: 'Internet Connection',
        status: typeof navigator !== 'undefined' && navigator.onLine === false ? 'OFFLINE' : 'CONNECTED',
        detail: typeof navigator !== 'undefined' && navigator.onLine === false ? 'Device reports offline' : 'Network available',
        updatedAt: now,
      },
      androidBridge: makeEntry('androidBridge', 'Android Native Bridge', 'UNSUPPORTED', 'Browser host mode'),
      remoteBackend: makeEntry('remoteBackend', 'Server & Uplink', 'INITIALIZING', 'Detecting runtime mode…'),
      primaryBrain: makeEntry('primaryBrain', 'Primary AI Brain', 'INITIALIZING', 'Checking credentials…'),
      secondaryBrain: makeEntry('secondaryBrain', 'Secondary AI Brain', 'NOT CONFIGURED', 'Optional failover backup'),
      geminiLive: makeEntry('geminiLive', 'Gemini Live Voice', 'NOT CONFIGURED', 'Requires Gemini key (idle)'),
      microphone: makeEntry('microphone', 'Microphone Access', 'READY', 'Ready to request on tap'),
      audioPlayback: makeEntry('audioPlayback', 'Audio Playback', 'READY', 'Output device ready'),
      agentEngine: makeEntry('agentEngine', 'Agent Engine', 'READY', '6 domains standing by'),
      memoryEngine: makeEntry('memoryEngine', 'Memory Engine', 'READY', 'Local storage active'),
    };
  }

  private readPersistedBackendUrl(): string | null {
    try {
      if (typeof globalThis === 'undefined' || !('localStorage' in globalThis)) return null;
      return normalizeRemoteBackendUrl(globalThis.localStorage.getItem(BACKEND_URL_STORAGE_KEY));
    } catch {
      return null;
    }
  }

  public isAndroidHost(): boolean {
    if (typeof globalThis === 'undefined') return false;
    const win = (globalThis as { window?: { MoshiNative?: { getState?: () => string } } }).window;
    return Boolean(win?.MoshiNative && typeof win.MoshiNative.getState === 'function');
  }

  public getMode(): RuntimeConnectionMode {
    const origin =
      typeof globalThis !== 'undefined' && 'location' in globalThis
        ? String((globalThis as { location?: { origin?: string } }).location?.origin ?? '')
        : '';
    return detectRuntimeMode({
      isAndroidHost: this.isAndroidHost(),
      origin,
      remoteBackendUrl: this.remoteBackendUrl,
    });
  }

  public getRemoteBackendUrl(): string | null {
    return this.remoteBackendUrl;
  }

  public setRemoteBackendUrl(rawUrl: string | null): { ok: boolean; url: string | null; error?: string } {
    if (!rawUrl || !rawUrl.trim()) {
      this.remoteBackendUrl = null;
      try {
        globalThis.localStorage?.removeItem(BACKEND_URL_STORAGE_KEY);
      } catch {
        // ignore storage errors
      }
      this.updateSubsystem(
        'remoteBackend',
        this.isAndroidHost() ? 'NOT CONFIGURED' : 'CONNECTING',
        this.isAndroidHost() ? 'Standalone Android mode (direct provider APIs)' : 'Using same-origin Express backend'
      );
      return { ok: true, url: null };
    }
    const normalized = normalizeRemoteBackendUrl(rawUrl);
    if (!normalized) {
      return { ok: false, url: null, error: 'Enter a valid HTTPS backend URL (e.g. https://aveylo.example.com).' };
    }
    this.remoteBackendUrl = normalized;
    try {
      globalThis.localStorage?.setItem(BACKEND_URL_STORAGE_KEY, normalized);
    } catch {
      // ignore storage errors
    }
    this.updateSubsystem('remoteBackend', 'CONNECTING', `Configured ${normalized}`);
    return { ok: true, url: normalized };
  }

  public resolveApiUrl(path: string): string | null {
    return resolveApiUrl(path, this.getMode(), this.remoteBackendUrl);
  }

  public resolveWebSocketUrl(path: string): string | null {
    const loc =
      typeof globalThis !== 'undefined' && 'location' in globalThis
        ? (globalThis as { location?: { protocol: string; host: string } }).location
        : undefined;
    return resolveWebSocketUrl(path, this.getMode(), this.remoteBackendUrl, loc);
  }

  public updateSubsystem(
    key: SubsystemKey,
    status: SubsystemStatus,
    detail: string,
    latencyMs?: number
  ): void {
    this.subsystems = {
      ...this.subsystems,
      [key]: {
        ...this.subsystems[key],
        status,
        detail,
        ...(latencyMs !== undefined ? { latencyMs } : {}),
        updatedAt: Date.now(),
      },
    };
    this.emit();
  }

  public getSnapshot(): ConnectionSnapshot {
    return {
      mode: this.getMode(),
      remoteBackendUrl: this.remoteBackendUrl,
      subsystems: { ...this.subsystems },
    };
  }

  public subscribe(listener: (snap: ConnectionSnapshot) => void): () => void {
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(): void {
    const snap = this.getSnapshot();
    for (const listener of this.listeners) {
      listener(snap);
    }
  }
}

export const connectionManager = new AveyloConnectionManager();
