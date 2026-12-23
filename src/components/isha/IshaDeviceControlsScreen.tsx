import React, { useEffect, useState } from 'react';
import {
  BatteryCharging,
  Camera,
  ExternalLink,
  HardDrive,
  MessageSquare,
  Navigation,
  Phone,
  Smartphone,
  Wifi,
} from 'lucide-react';
import {
  QUICK_LAUNCH_APPS,
  readBatteryStatus,
  readNetworkStatus,
  readStorageEstimate,
  type BatteryInfoSnapshot,
  type NetworkInfoSnapshot,
  type StorageInfoSnapshot,
} from '../../ai/ishaDeviceActions';

interface IshaDeviceControlsScreenProps {
  onSendDocumentToChat: (file: File) => void;
  onLogAction: (msg: string) => void;
}

export const IshaDeviceControlsScreen: React.FC<IshaDeviceControlsScreenProps> = ({
  onSendDocumentToChat,
  onLogAction,
}) => {
  const [battery, setBattery] = useState<BatteryInfoSnapshot>({ supported: false, levelPercent: null, charging: null });
  const [storage, setStorage] = useState<StorageInfoSnapshot>({ supported: false, usedMB: null, quotaMB: null });
  const [network, setNetwork] = useState<NetworkInfoSnapshot>(() => readNetworkStatus());
  const [navDest, setNavDest] = useState('');
  const [callNumber, setCallNumber] = useState('');
  const [smsNumber, setSmsNumber] = useState('');
  const [smsText, setSmsText] = useState('');
  const [pendingAction, setPendingAction] = useState<{ label: string; href: string } | null>(null);
  const [wakeLockActive, setWakeLockActive] = useState(false);

  useEffect(() => {
    readBatteryStatus().then(setBattery);
    readStorageEstimate().then(setStorage);
    const updateNet = () => setNetwork(readNetworkStatus());
    window.addEventListener('online', updateNet);
    window.addEventListener('offline', updateNet);
    return () => {
      window.removeEventListener('online', updateNet);
      window.removeEventListener('offline', updateNet);
    };
  }, []);

  const toggleWakeLock = async () => {
    const nav = navigator as Navigator & {
      wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> };
    };
    if (!nav.wakeLock) {
      onLogAction('Screen Wake Lock is not supported in this browser.');
      return;
    }
    try {
      await nav.wakeLock.request('screen');
      setWakeLockActive(true);
      onLogAction('Screen kept awake for voice session.');
    } catch {
      onLogAction('Could not activate Wake Lock.');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl sm:text-3xl font-semibold text-white">
          Device Controls
        </h1>
        <p className="text-sm text-[#938EAE] mt-1">
          Real browser APIs active here · System controls (flashlight, brightness, apps, calls) run natively in isha-android
        </p>
      </div>

      {/* Live Status Row */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="isha-glass rounded-2xl p-4 flex items-center gap-3">
          <BatteryCharging className="w-5 h-5 text-[#C4B5FD] shrink-0" />
          <div>
            <div className="text-xs text-[#938EAE]">Battery</div>
            <div className="text-base font-semibold text-white font-mono tabular-nums">
              {battery.supported && battery.levelPercent !== null
                ? `${battery.levelPercent}%${battery.charging ? ' · Charging' : ''}`
                : 'Native Android only'}
            </div>
          </div>
        </div>

        <div className="isha-glass rounded-2xl p-4 flex items-center gap-3">
          <HardDrive className="w-5 h-5 text-[#38BDF8] shrink-0" />
          <div>
            <div className="text-xs text-[#938EAE]">Browser Storage</div>
            <div className="text-base font-semibold text-white font-mono tabular-nums">
              {storage.supported && storage.usedMB !== null
                ? `${storage.usedMB} MB used`
                : 'Unavailable'}
            </div>
          </div>
        </div>

        <div className="isha-glass rounded-2xl p-4 flex items-center gap-3">
          <Wifi className="w-5 h-5 text-[#F472B6] shrink-0" />
          <div>
            <div className="text-xs text-[#938EAE]">Network</div>
            <div className="text-base font-semibold text-white">
              {network.online ? `Online · ${network.effectiveType}` : 'Offline'}
            </div>
          </div>
        </div>
      </div>

      {/* Quick Web / App Links */}
      <section className="isha-glass rounded-3xl p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-white">Quick Launch Apps & Websites</h2>
          <button
            type="button"
            onClick={toggleWakeLock}
            className="text-xs text-[#C4B5FD] hover:text-white cursor-pointer"
          >
            {wakeLockActive ? 'Wake Lock active' : 'Keep screen awake'}
          </button>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          {QUICK_LAUNCH_APPS.map((app) => (
            <a
              key={app.id}
              href={app.url}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => onLogAction(`Opened ${app.label}`)}
              className="min-h-[52px] px-3.5 py-2.5 rounded-2xl bg-white/[0.03] border border-white/[0.08] hover:border-[#C4B5FD]/35 flex items-center justify-between gap-2 text-sm text-white transition-colors"
            >
              <span className="truncate">{app.label}</span>
              <ExternalLink className="w-3.5 h-3.5 text-[#938EAE] shrink-0" />
            </a>
          ))}
        </div>
      </section>

      {/* Navigation, Document Reader, Sensitive Actions */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section className="isha-glass rounded-3xl p-5 space-y-4">
          <h2 className="text-sm font-semibold text-white flex items-center gap-2">
            <Navigation className="w-4 h-4 text-[#38BDF8]" />
            <span>Open Navigation & Documents</span>
          </h2>
          <div className="flex gap-2">
            <input
              type="text"
              value={navDest}
              onChange={(e) => setNavDest(e.target.value)}
              placeholder="Destination for Google Maps..."
              className="flex-1 min-h-[44px] px-3.5 rounded-xl bg-[#0D0C17] border border-white/[0.1] text-sm text-white"
            />
            <a
              href={
                navDest.trim()
                  ? `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(navDest.trim())}`
                  : 'https://maps.google.com'
              }
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[44px] px-4 rounded-xl bg-[#7C3AED] hover:bg-[#8B5CF6] text-white text-sm font-medium flex items-center"
            >
              Go
            </a>
          </div>

          <div className="pt-2 border-t border-white/[0.06] flex flex-wrap gap-2">
            <label className="min-h-[42px] px-4 rounded-xl isha-glass-subtle text-xs text-white flex items-center gap-2 cursor-pointer">
              <Camera className="w-4 h-4 text-[#F472B6]" />
              <span>Analyze photo or document</span>
              <input
                type="file"
                accept="image/*,application/pdf,.txt,.md,.json,.csv"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) onSendDocumentToChat(f);
                  e.target.value = '';
                }}
              />
            </label>
          </div>
        </section>

        {/* Confirmation-Gated Calls & SMS */}
        <section className="isha-glass rounded-3xl p-5 space-y-4">
          <h2 className="text-sm font-semibold text-white">Prepare Call / SMS (Confirmation Required)</h2>
          <div className="flex gap-2">
            <input
              type="tel"
              value={callNumber}
              onChange={(e) => setCallNumber(e.target.value)}
              placeholder="Phone number to dial..."
              className="flex-1 min-h-[44px] px-3.5 rounded-xl bg-[#0D0C17] border border-white/[0.1] text-sm text-white"
            />
            <button
              type="button"
              disabled={!callNumber.trim()}
              onClick={() =>
                setPendingAction({
                  label: `Prepare call to ${callNumber.trim()}`,
                  href: `tel:${callNumber.trim().replace(/\s+/g, '')}`,
                })
              }
              className="min-h-[44px] px-4 rounded-xl isha-glass-subtle text-sm text-[#C4B5FD] disabled:opacity-40 flex items-center gap-1.5 cursor-pointer"
            >
              <Phone className="w-4 h-4" />
              <span>Dial</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <input
              type="tel"
              value={smsNumber}
              onChange={(e) => setSmsNumber(e.target.value)}
              placeholder="Recipient number"
              className="min-h-[44px] px-3.5 rounded-xl bg-[#0D0C17] border border-white/[0.1] text-sm text-white"
            />
            <input
              type="text"
              value={smsText}
              onChange={(e) => setSmsText(e.target.value)}
              placeholder="Message text"
              className="min-h-[44px] px-3.5 rounded-xl bg-[#0D0C17] border border-white/[0.1] text-sm text-white"
            />
          </div>
          <button
            type="button"
            disabled={!smsNumber.trim()}
            onClick={() =>
              setPendingAction({
                label: `Prepare SMS to ${smsNumber.trim()}${smsText.trim() ? `: "${smsText.trim()}"` : ''}`,
                href: `sms:${smsNumber.trim().replace(/\s+/g, '')}?body=${encodeURIComponent(smsText.trim())}`,
              })
            }
            className="min-h-[42px] px-4 rounded-xl isha-glass-subtle text-xs font-medium text-[#38BDF8] disabled:opacity-40 flex items-center gap-1.5 cursor-pointer"
          >
            <MessageSquare className="w-4 h-4" />
            <span>Prepare SMS</span>
          </button>

          {pendingAction && (
            <div className="rounded-2xl bg-amber-500/10 border border-amber-400/35 p-3.5 space-y-2">
              <p className="text-xs text-amber-100">{pendingAction.label}</p>
              <div className="flex gap-2">
                <a
                  href={pendingAction.href}
                  onClick={() => {
                    onLogAction(`User confirmed: ${pendingAction.label}`);
                    setPendingAction(null);
                  }}
                  className="min-h-[38px] px-3.5 rounded-lg bg-amber-400 text-[#050508] text-xs font-semibold flex items-center"
                >
                  Confirm & Open Dialer
                </a>
                <button
                  type="button"
                  onClick={() => setPendingAction(null)}
                  className="min-h-[38px] px-3 rounded-lg bg-white/[0.08] text-xs text-white cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Honest Native Android vs Web Matrix */}
      <section className="isha-glass rounded-3xl p-5 space-y-3">
        <div className="flex items-center gap-2 text-sm font-semibold text-white">
          <Smartphone className="w-4 h-4 text-[#C4B5FD]" />
          <span>Native Android Device Control (inside isha-android/)</span>
        </div>
        <p className="text-xs text-[#9D97B8] leading-relaxed">
          Flashlight, system brightness, media volume, installed app package scanning, AlarmManager alarms, notification reading, caller ID, and hardware AEC/Bluetooth SCO routing are implemented in the native Kotlin Android Studio project (`isha-android/`). Browsers restrict direct OS hardware access for security.
        </p>
      </section>
    </div>
  );
};
