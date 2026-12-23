/**
 * Real Web Platform Device Inspection & Safe Action Helpers.
 * Clearly separates real browser APIs from actions requiring the native Android APK.
 */

export interface BatteryInfoSnapshot {
  supported: boolean;
  levelPercent: number | null;
  charging: boolean | null;
}

export interface StorageInfoSnapshot {
  supported: boolean;
  usedMB: number | null;
  quotaMB: number | null;
}

export interface NetworkInfoSnapshot {
  online: boolean;
  effectiveType: string;
  downlinkMbps: number | null;
}

export async function readBatteryStatus(): Promise<BatteryInfoSnapshot> {
  const nav = navigator as Navigator & {
    getBattery?: () => Promise<{ level: number; charging: boolean }>;
  };
  if (typeof nav.getBattery !== 'function') {
    return { supported: false, levelPercent: null, charging: null };
  }
  try {
    const b = await nav.getBattery();
    return {
      supported: true,
      levelPercent: Math.round(b.level * 100),
      charging: Boolean(b.charging),
    };
  } catch {
    return { supported: false, levelPercent: null, charging: null };
  }
}

export async function readStorageEstimate(): Promise<StorageInfoSnapshot> {
  if (!navigator.storage?.estimate) {
    return { supported: false, usedMB: null, quotaMB: null };
  }
  try {
    const est = await navigator.storage.estimate();
    return {
      supported: true,
      usedMB: est.usage !== undefined ? Math.round((est.usage / (1024 * 1024)) * 10) / 10 : null,
      quotaMB: est.quota !== undefined ? Math.round(est.quota / (1024 * 1024)) : null,
    };
  } catch {
    return { supported: false, usedMB: null, quotaMB: null };
  }
}

export function readNetworkStatus(): NetworkInfoSnapshot {
  const nav = navigator as Navigator & {
    connection?: { effectiveType?: string; downlink?: number };
  };
  return {
    online: navigator.onLine,
    effectiveType: nav.connection?.effectiveType ?? 'unknown',
    downlinkMbps: nav.connection?.downlink ?? null,
  };
}

export function checkPermissionState(
  name: 'microphone' | 'camera' | 'notifications'
): Promise<'granted' | 'denied' | 'prompt' | 'unknown'> {
  if (name === 'notifications') {
    if (typeof Notification === 'undefined') return Promise.resolve('unknown');
    if (Notification.permission === 'granted') return Promise.resolve('granted');
    if (Notification.permission === 'denied') return Promise.resolve('denied');
    return Promise.resolve('prompt');
  }
  if (!navigator.permissions?.query) return Promise.resolve('unknown');
  return navigator.permissions
    .query({ name: name as PermissionName })
    .then((res) => (res.state === 'granted' || res.state === 'denied' || res.state === 'prompt' ? res.state : 'unknown'))
    .catch(() => 'unknown');
}

export function sendBrowserNotification(title: string, body: string): void {
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
  try {
    new Notification(title, { body });
  } catch {
    // ignore in restricted iframes
  }
}

export const QUICK_LAUNCH_APPS: Array<{
  id: string;
  label: string;
  category: string;
  url: string;
  nativePackage: string;
}> = [
  { id: 'youtube', label: 'YouTube', category: 'Video', url: 'https://www.youtube.com', nativePackage: 'com.google.android.youtube' },
  { id: 'spotify', label: 'Spotify', category: 'Music', url: 'https://open.spotify.com', nativePackage: 'com.spotify.music' },
  { id: 'github', label: 'GitHub', category: 'Dev', url: 'https://github.com', nativePackage: 'com.github.android' },
  { id: 'maps', label: 'Maps', category: 'Navigation', url: 'https://maps.google.com', nativePackage: 'com.google.android.apps.maps' },
  { id: 'gmail', label: 'Gmail', category: 'Mail', url: 'https://mail.google.com', nativePackage: 'com.google.android.gm' },
  { id: 'calendar', label: 'Calendar', category: 'Schedule', url: 'https://calendar.google.com', nativePackage: 'com.google.android.calendar' },
  { id: 'whatsapp', label: 'WhatsApp', category: 'Chat', url: 'https://web.whatsapp.com', nativePackage: 'com.whatsapp' },
  { id: 'google', label: 'Search', category: 'Web', url: 'https://www.google.com', nativePackage: 'com.android.chrome' },
];
