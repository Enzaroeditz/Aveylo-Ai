import type { AppCommand, DeviceState, PrimeContact } from '../types/myra';

export const APP_WEB_MAP: Record<string, { label: string; url?: string }> = {
  youtube: { label: 'YouTube', url: 'https://www.youtube.com' },
  whatsapp: { label: 'WhatsApp Web', url: 'https://web.whatsapp.com' },
  instagram: { label: 'Instagram', url: 'https://www.instagram.com' },
  facebook: { label: 'Facebook', url: 'https://www.facebook.com' },
  chrome: { label: 'Google Search', url: 'https://www.google.com' },
  gmail: { label: 'Gmail', url: 'https://mail.google.com' },
  maps: { label: 'Google Maps', url: 'https://maps.google.com' },
  spotify: { label: 'Spotify', url: 'https://open.spotify.com' },
  netflix: { label: 'Netflix', url: 'https://www.netflix.com' },
  twitter: { label: 'X (Twitter)', url: 'https://x.com' },
  x: { label: 'X (Twitter)', url: 'https://x.com' },
  telegram: { label: 'Telegram Web', url: 'https://web.telegram.org' },
  snapchat: { label: 'Snapchat', url: 'https://web.snapchat.com' },
  settings: { label: 'MOSHI Settings' },
  calculator: { label: 'Calculator', url: 'https://www.google.com/search?q=calculator' },
  calendar: { label: 'Google Calendar', url: 'https://calendar.google.com' },
  clock: { label: 'World Clock', url: 'https://time.is' },
  phone: { label: 'Phone Dialer', url: 'tel:' },
  contacts: { label: 'Google Contacts', url: 'https://contacts.google.com' },
  'play store': { label: 'Google Play', url: 'https://play.google.com' },
  amazon: { label: 'Amazon', url: 'https://www.amazon.in' },
  flipkart: { label: 'Flipkart', url: 'https://www.flipkart.com' },
  paytm: { label: 'Paytm', url: 'https://paytm.com' },
  phonepe: { label: 'PhonePe', url: 'https://www.phonepe.com' },
  gpay: { label: 'Google Pay', url: 'https://pay.google.com' },
  zoom: { label: 'Zoom', url: 'https://zoom.us' },
  meet: { label: 'Google Meet', url: 'https://meet.google.com' },
  teams: { label: 'Microsoft Teams', url: 'https://teams.microsoft.com' },
  tiktok: { label: 'TikTok', url: 'https://www.tiktok.com' },
  discord: { label: 'Discord', url: 'https://discord.com/app' },
  linkedin: { label: 'LinkedIn', url: 'https://www.linkedin.com' },
};

export interface CommandExecutionResult {
  message: string;
  actionUrl?: string;
  actionLabel?: string;
  openSettings?: boolean;
  deviceStatePatch?: Partial<DeviceState>;
}

function resolveContact(
  name: string,
  primeContacts: PrimeContact[]
): PrimeContact | undefined {
  const query = name.toLowerCase().trim();
  if (!query) return undefined;
  return primeContacts.find((c) => c.name.toLowerCase().includes(query));
}

export function executeAppCommand(
  command: AppCommand,
  primeContacts: PrimeContact[],
  deviceState: DeviceState
): CommandExecutionResult {
  switch (command.type) {
    case 'OPEN_APP': {
      const rawName = (command.params.app_name ?? '').toLowerCase().trim();
      if (!rawName) {
        return { message: 'Please specify an app name to open.' };
      }

      if (rawName === 'settings') {
        return {
          message: 'Opened MOSHI Settings',
          openSettings: true,
        };
      }

      const direct = APP_WEB_MAP[rawName];
      if (direct) {
        return {
          message: `Ready to open ${direct.label}`,
          actionUrl: direct.url,
          actionLabel: `Open ${direct.label}`,
          deviceStatePatch: { activeApp: direct.label },
        };
      }

      const partialKey = Object.keys(APP_WEB_MAP).find(
        (key) => rawName.includes(key) || key.includes(rawName)
      );
      if (partialKey) {
        const entry = APP_WEB_MAP[partialKey];
        return {
          message: `Ready to open ${entry.label}`,
          actionUrl: entry.url,
          actionLabel: `Open ${entry.label}`,
          deviceStatePatch: { activeApp: entry.label },
        };
      }

      return { message: `App '${rawName}' not found` };
    }

    case 'CLOSE_APP': {
      const closedName = deviceState.activeApp || command.params.app_name || 'current app';
      return {
        message: `Closed ${closedName}`,
        deviceStatePatch: { activeApp: null },
      };
    }

    case 'CALL': {
      const name = (command.params.name ?? '').trim();
      const explicitNumber = (command.params.number ?? '').trim();
      const matched = resolveContact(name, primeContacts);
      const number = explicitNumber || matched?.number || (/^[+\d\s()-]{5,}$/.test(name) ? name : '');
      const displayName = matched?.name || name;

      if (number) {
        return {
          message: `Calling ${displayName} (${number})`,
          actionUrl: `tel:${number.replace(/\s+/g, '')}`,
          actionLabel: `Call ${displayName}`,
        };
      }
      return {
        message: `Contact '${name}' not found — add them in Prime Contacts`,
      };
    }

    case 'SMS': {
      const name = (command.params.name ?? '').trim();
      const body = (command.params.message ?? '').trim();
      const matched = resolveContact(name, primeContacts);
      if (matched) {
        const clean = matched.number.replace(/\s+/g, '');
        const smsUrl = body ? `sms:${clean}?body=${encodeURIComponent(body)}` : `sms:${clean}`;
        return {
          message: `Opening SMS to ${matched.name}`,
          actionUrl: smsUrl,
          actionLabel: `Message ${matched.name}`,
        };
      }
      return {
        message: `Contact '${name}' not found — add them in Prime Contacts`,
      };
    }

    case 'WHATSAPP_MSG': {
      const name = (command.params.name ?? '').trim();
      const body = (command.params.message ?? '').trim();
      const matched = resolveContact(name, primeContacts);
      if (matched) {
        const cleanNumber = matched.number.replace(/[^0-9]/g, '');
        return {
          message: `Opening WhatsApp to ${matched.name}`,
          actionUrl: `https://wa.me/${cleanNumber}?text=${encodeURIComponent(body)}`,
          actionLabel: `WhatsApp ${matched.name}`,
        };
      }
      return {
        message: `Contact '${name}' not found — add them in Prime Contacts`,
      };
    }

    case 'PRIME_CALL': {
      const index = Number.parseInt(command.params.index ?? '0', 10) || 0;
      const contact = primeContacts[index];
      if (!contact) {
        return {
          message:
            primeContacts.length === 0
              ? 'No prime contacts configured'
              : `Prime contact not found at index ${index}`,
        };
      }
      return {
        message: `Calling ${contact.name} (${contact.number})`,
        actionUrl: `tel:${contact.number.replace(/\s+/g, '')}`,
        actionLabel: `Call ${contact.name}`,
      };
    }

    case 'PRIME_MSG': {
      const index = Number.parseInt(command.params.index ?? '0', 10) || 0;
      const contact = primeContacts[index];
      if (!contact) {
        return {
          message:
            primeContacts.length === 0
              ? 'No prime contacts configured'
              : `Prime contact not found at index ${index}`,
        };
      }
      return {
        message: `Opening SMS to ${contact.name}`,
        actionUrl: `sms:${contact.number.replace(/\s+/g, '')}`,
        actionLabel: `SMS ${contact.name}`,
      };
    }

    case 'VOLUME_UP': {
      const nextVol = Math.min(100, deviceState.volume + 15);
      return {
        message: `Volume increased to ${nextVol}%`,
        deviceStatePatch: { volume: nextVol },
      };
    }

    case 'VOLUME_DOWN': {
      const nextVol = Math.max(0, deviceState.volume - 15);
      return {
        message: `Volume decreased to ${nextVol}%`,
        deviceStatePatch: { volume: nextVol },
      };
    }

    case 'FLASHLIGHT_ON':
      return {
        message: 'Flashlight turned ON (simulated in web browser)',
        deviceStatePatch: { flashlightOn: true },
      };

    case 'FLASHLIGHT_OFF':
      return {
        message: 'Flashlight turned OFF',
        deviceStatePatch: { flashlightOn: false },
      };

    case 'WIFI_ON':
      return {
        message: 'WiFi turned ON (browser network managed by OS)',
        deviceStatePatch: { wifiOn: true },
      };

    case 'WIFI_OFF':
      return {
        message: 'WiFi toggle requires system settings in browser',
        deviceStatePatch: { wifiOn: false },
      };

    case 'BLUETOOTH_ON':
      return {
        message: 'Bluetooth turned ON (simulated in web browser)',
        deviceStatePatch: { bluetoothOn: true },
      };

    case 'BLUETOOTH_OFF':
      return {
        message: 'Bluetooth turned OFF',
        deviceStatePatch: { bluetoothOn: false },
      };

    default:
      return { message: `Unknown command: ${command.type}` };
  }
}
