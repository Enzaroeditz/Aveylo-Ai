import crypto from 'node:crypto';
import { Type, type FunctionDeclaration } from '@google/genai';
import type {
  AccentTone,
  DeviceState,
  MemoryCategory,
  MemoryEntry,
  MemoryPatch,
  OrbIntensity,
  PendingToolConfirmation,
  PersonalityMode,
  PreferredLanguage,
  PrimeContact,
  ResponseLength,
  SettingsPatch,
  ToolExecutionMode,
  ToolPermissionScope,
  VoiceName,
  VoiceStyle,
} from '../src/types/moshi';

export const ALLOWED_WEB_APPS: Record<string, { label: string; url?: string }> = {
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
  discord: { label: 'Discord', url: 'https://discord.com/app' },
  linkedin: { label: 'LinkedIn', url: 'https://www.linkedin.com' },
};

export interface ToolExecutionContext {
  primeContacts: PrimeContact[];
  deviceState: DeviceState;
  memories: MemoryEntry[];
}

export interface ToolHandlerSuccess {
  ok: true;
  message: string;
  actionUrl?: string;
  actionLabel?: string;
  openSettings?: boolean;
  deviceStatePatch?: Partial<DeviceState>;
  settingsPatch?: SettingsPatch;
  memoryPatches?: MemoryPatch[];
  data?: Record<string, unknown>;
}

export interface ToolHandlerFailure {
  ok: false;
  error: string;
}

export type ToolHandlerOutput = ToolHandlerSuccess | ToolHandlerFailure;

export type ValidationOutcome<TArgs> =
  | { ok: true; data: TArgs }
  | { ok: false; error: string };

export interface RegisteredTool<TArgs extends Record<string, unknown> = Record<string, unknown>> {
  name: string;
  description: string;
  declaration: FunctionDeclaration;
  permissionScope: ToolPermissionScope;
  requiresConfirmation: boolean;
  executionMode: ToolExecutionMode;
  validateInput: (rawArgs: unknown) => ValidationOutcome<TArgs>;
  buildConfirmationPrompt?: (
    args: TArgs,
    context: ToolExecutionContext
  ) => { title: string; summary: string };
  execute: (
    args: TArgs,
    context: ToolExecutionContext
  ) => Promise<ToolHandlerOutput> | ToolHandlerOutput;
}

export interface ToolInvocationResult {
  toolName: string;
  status: 'executed' | 'requires_confirmation' | 'denied' | 'failed';
  executionMode: ToolExecutionMode;
  permissionScope: ToolPermissionScope;
  message: string;
  pendingConfirmation?: PendingToolConfirmation;
  actionUrl?: string;
  actionLabel?: string;
  openSettings?: boolean;
  deviceStatePatch?: Partial<DeviceState>;
  settingsPatch?: SettingsPatch;
  memoryPatches?: MemoryPatch[];
  data?: Record<string, unknown>;
}

interface StoredConfirmationRecord {
  confirmation: PendingToolConfirmation;
  validatedArgs: Record<string, unknown>;
  expiresAt: number;
}

function asRecord(raw: unknown): Record<string, unknown> | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  return raw as Record<string, unknown>;
}

function cleanString(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().slice(0, maxLen);
}

function resolveContact(
  query: string,
  primeContacts: PrimeContact[]
): PrimeContact | undefined {
  const q = query.toLowerCase().trim();
  if (!q) return undefined;
  return primeContacts.find((c) => c.name.toLowerCase().includes(q));
}

function sanitizeSafeUrl(url: string | undefined): string | undefined {
  if (!url) return undefined;
  const trimmed = url.trim();
  if (
    trimmed.startsWith('https://') ||
    trimmed.startsWith('tel:') ||
    trimmed.startsWith('sms:')
  ) {
    return trimmed;
  }
  return undefined;
}

function maskPhoneNumber(raw: string): string {
  const digits = raw.replace(/\s+/g, '');
  if (digits.length <= 4) return '****';
  return `${'*'.repeat(Math.max(2, digits.length - 4))}${digits.slice(-4)}`;
}

export class ToolRegistry {
  private tools = new Map<string, RegisteredTool<Record<string, unknown>>>();
  private pendingConfirmations = new Map<string, StoredConfirmationRecord>();
  private readonly confirmationTtlMs = 5 * 60 * 1000;

  public register<TArgs extends Record<string, unknown>>(
    tool: RegisteredTool<TArgs>
  ): void {
    if (this.tools.has(tool.name)) {
      throw new Error(`Duplicate tool registration: ${tool.name}`);
    }
    this.tools.set(tool.name, tool as unknown as RegisteredTool<Record<string, unknown>>);
  }

  public getDeclarations(): FunctionDeclaration[] {
    return Array.from(this.tools.values()).map((t) => t.declaration);
  }

  public getPublicMetadata() {
    return Array.from(this.tools.values()).map((t) => ({
      name: t.name,
      description: t.description,
      permissionScope: t.permissionScope,
      requiresConfirmation: t.requiresConfirmation,
      executionMode: t.executionMode,
    }));
  }

  public getTool(name: string): RegisteredTool<Record<string, unknown>> | undefined {
    return this.tools.get(name);
  }

  private pruneExpiredConfirmations(now = Date.now()): void {
    for (const [id, record] of this.pendingConfirmations.entries()) {
      if (record.expiresAt <= now) {
        this.pendingConfirmations.delete(id);
      }
    }
    if (this.pendingConfirmations.size > 200) {
      const oldestKey = this.pendingConfirmations.keys().next().value;
      if (oldestKey) this.pendingConfirmations.delete(oldestKey);
    }
  }

  public async invoke(
    toolName: string,
    rawArgs: unknown,
    context: ToolExecutionContext,
    options?: { bypassConfirmationToken?: boolean }
  ): Promise<ToolInvocationResult> {
    const tool = this.tools.get(toolName);
    if (!tool) {
      return {
        toolName,
        status: 'failed',
        executionMode: 'unavailable',
        permissionScope: 'none',
        message: `Unknown tool '${toolName}'. Only registered tools can run.`,
      };
    }

    const validation = tool.validateInput(rawArgs ?? {});
    if (validation.ok === false) {
      return {
        toolName,
        status: 'failed',
        executionMode: tool.executionMode,
        permissionScope: tool.permissionScope,
        message: `Invalid arguments for '${toolName}': ${validation.error}`,
      };
    }

    const validatedArgs = validation.data;

    if (tool.requiresConfirmation && !options?.bypassConfirmationToken) {
      this.pruneExpiredConfirmations();
      const confirmationId = crypto.randomUUID();
      const promptMeta = tool.buildConfirmationPrompt?.(validatedArgs, context) ?? {
        title: `Confirm ${tool.name}`,
        summary: `Allow MOSHI to run ${tool.name}?`,
      };
      const pendingConfirmation: PendingToolConfirmation = {
        confirmationId,
        toolName: tool.name,
        title: promptMeta.title,
        summary: promptMeta.summary,
        args: validatedArgs,
        permissionScope: tool.permissionScope,
        executionMode: tool.executionMode,
        createdAt: Date.now(),
        source: 'server',
        status: 'pending',
      };
      this.pendingConfirmations.set(confirmationId, {
        confirmation: pendingConfirmation,
        validatedArgs,
        expiresAt: Date.now() + this.confirmationTtlMs,
      });

      return {
        toolName: tool.name,
        status: 'requires_confirmation',
        executionMode: tool.executionMode,
        permissionScope: tool.permissionScope,
        message: `Confirmation required: ${promptMeta.summary}`,
        pendingConfirmation,
      };
    }

    try {
      const result = await tool.execute(validatedArgs, context);
      if (result.ok === false) {
        return {
          toolName: tool.name,
          status: 'failed',
          executionMode: tool.executionMode,
          permissionScope: tool.permissionScope,
          message: result.error,
        };
      }
      return {
        toolName: tool.name,
        status: 'executed',
        executionMode: tool.executionMode,
        permissionScope: tool.permissionScope,
        message: result.message,
        actionUrl: sanitizeSafeUrl(result.actionUrl),
        actionLabel: result.actionLabel,
        openSettings: result.openSettings,
        deviceStatePatch: result.deviceStatePatch,
        settingsPatch: result.settingsPatch,
        memoryPatches: result.memoryPatches,
        data: result.data,
      };
    } catch (err: unknown) {
      return {
        toolName: tool.name,
        status: 'failed',
        executionMode: tool.executionMode,
        permissionScope: tool.permissionScope,
        message: err instanceof Error ? err.message : 'Tool execution error',
      };
    }
  }

  public async resolveConfirmation(
    confirmationId: string,
    approved: boolean,
    context: ToolExecutionContext
  ): Promise<ToolInvocationResult> {
    this.pruneExpiredConfirmations();
    const record = this.pendingConfirmations.get(confirmationId);
    if (!record) {
      return {
        toolName: 'unknown',
        status: 'failed',
        executionMode: 'unavailable',
        permissionScope: 'none',
        message: 'Confirmation request expired or was already processed.',
      };
    }

    // Single-use confirmation token: consume immediately
    this.pendingConfirmations.delete(confirmationId);

    const tool = this.tools.get(record.confirmation.toolName);
    if (!tool) {
      return {
        toolName: record.confirmation.toolName,
        status: 'failed',
        executionMode: 'unavailable',
        permissionScope: 'none',
        message: 'Registered tool no longer exists.',
      };
    }

    if (!approved) {
      return {
        toolName: tool.name,
        status: 'denied',
        executionMode: tool.executionMode,
        permissionScope: tool.permissionScope,
        message: `Cancelled ${record.confirmation.title}. No action was performed.`,
      };
    }

    return this.invoke(tool.name, record.validatedArgs, context, {
      bypassConfirmationToken: true,
    });
  }
}

export function createDefaultToolRegistry(): ToolRegistry {
  const registry = new ToolRegistry();

  // 1. Current time (read-only)
  registry.register<{ timezone?: string }>({
    name: 'get_current_time',
    description: 'Get the current server date and time.',
    declaration: {
      name: 'get_current_time',
      description: 'Get the current date and time.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          timezone: {
            type: Type.STRING,
            description: 'Optional IANA timezone or "local".',
          },
        },
      },
    },
    permissionScope: 'none',
    requiresConfirmation: false,
    executionMode: 'direct',
    validateInput: (raw) => {
      const rec = asRecord(raw) ?? {};
      const tz = cleanString(rec.timezone, 64);
      return { ok: true, data: tz ? { timezone: tz } : {} };
    },
    execute: (args) => {
      const now = new Date();
      const tz = typeof args.timezone === 'string' && args.timezone ? args.timezone : undefined;
      let formatted = now.toISOString();
      try {
        formatted = now.toLocaleString('en-US', {
          dateStyle: 'full',
          timeStyle: 'short',
          ...(tz && tz !== 'local' ? { timeZone: tz } : {}),
        });
      } catch {
        formatted = now.toLocaleString('en-US', {
          dateStyle: 'full',
          timeStyle: 'short',
        });
      }
      return {
        ok: true,
        message: `Current time is ${formatted}`,
        data: { formatted, iso: now.toISOString() },
      };
    },
  });

  // 2. Open allowlisted web app / MOSHI settings
  registry.register<{ app_name: string }>({
    name: 'open_web_app',
    description:
      'Open an allowlisted web application link (e.g., YouTube, Spotify, Gmail, Maps, WhatsApp Web) or MOSHI Settings.',
    declaration: {
      name: 'open_web_app',
      description:
        'Provide a safe web link to open a supported app (YouTube, Spotify, Gmail, Maps, WhatsApp Web, Settings, etc.).',
      parameters: {
        type: Type.OBJECT,
        properties: {
          app_name: {
            type: Type.STRING,
            description: 'Name of the supported app to open (e.g. youtube, spotify, settings).',
          },
        },
        required: ['app_name'],
      },
    },
    permissionScope: 'none',
    requiresConfirmation: false,
    executionMode: 'web_link',
    validateInput: (raw) => {
      const rec = asRecord(raw);
      if (!rec) return { ok: false, error: 'Expected object arguments.' };
      const appName = cleanString(rec.app_name, 50).toLowerCase();
      if (!appName) return { ok: false, error: 'app_name is required.' };
      return { ok: true, data: { app_name: appName } };
    },
    execute: ({ app_name }) => {
      if (app_name === 'settings') {
        return {
          ok: true,
          message: 'Opened MOSHI Settings.',
          openSettings: true,
        };
      }
      const direct = ALLOWED_WEB_APPS[app_name];
      if (direct) {
        return {
          ok: true,
          message: `Prepared link for ${direct.label}.`,
          actionUrl: direct.url,
          actionLabel: `Open ${direct.label}`,
          deviceStatePatch: { activeApp: direct.label },
        };
      }
      const partialKey = Object.keys(ALLOWED_WEB_APPS).find(
        (k) => app_name.includes(k) || k.includes(app_name)
      );
      if (partialKey) {
        const entry = ALLOWED_WEB_APPS[partialKey];
        return {
          ok: true,
          message: `Prepared link for ${entry.label}.`,
          actionUrl: entry.url,
          actionLabel: `Open ${entry.label}`,
          deviceStatePatch: { activeApp: entry.label },
        };
      }
      return {
        ok: false,
        error: `App '${app_name}' is not in the supported web app catalog.`,
      };
    },
  });

  // 3. Close active tracked web app (simulated session state)
  registry.register<{ app_name?: string }>({
    name: 'close_active_app',
    description: 'Clear the currently tracked active app in MOSHI web session state.',
    declaration: {
      name: 'close_active_app',
      description: 'Clear the active tracked app in MOSHI browser session state.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          app_name: {
            type: Type.STRING,
            description: 'Optional name of the tracked app to clear.',
          },
        },
      },
    },
    permissionScope: 'device_state_simulated',
    requiresConfirmation: false,
    executionMode: 'simulated',
    validateInput: (raw) => {
      const rec = asRecord(raw) ?? {};
      const appName = cleanString(rec.app_name, 50);
      return { ok: true, data: appName ? { app_name: appName } : {} };
    },
    execute: (args, ctx) => {
      const target = ctx.deviceState.activeApp || args.app_name || 'active app';
      return {
        ok: true,
        message: `Cleared tracked app '${target}' in web session state (browser tabs cannot be force-closed by web pages).`,
        deviceStatePatch: { activeApp: null },
      };
    },
  });

  // 4. Adjust MOSHI audio output volume
  registry.register<{ direction?: 'up' | 'down'; level?: number }>({
    name: 'adjust_volume',
    description:
      'Adjust MOSHI audio playback volume in the browser (up, down, or exact percentage 0-100).',
    declaration: {
      name: 'adjust_volume',
      description: 'Adjust MOSHI web playback volume (up, down, or exact 0-100 level).',
      parameters: {
        type: Type.OBJECT,
        properties: {
          direction: {
            type: Type.STRING,
            description: 'Optional "up" or "down".',
          },
          level: {
            type: Type.INTEGER,
            description: 'Optional target volume from 0 to 100.',
          },
        },
      },
    },
    permissionScope: 'device_state_simulated',
    requiresConfirmation: false,
    executionMode: 'simulated',
    validateInput: (raw) => {
      const rec = asRecord(raw);
      if (!rec) return { ok: false, error: 'Expected object arguments.' };
      const dir = cleanString(rec.direction, 10).toLowerCase();
      const hasLevel = rec.level !== undefined && rec.level !== null;

      if (hasLevel) {
        if (typeof rec.level !== 'number' || !Number.isFinite(rec.level)) {
          return { ok: false, error: 'level must be a valid number between 0 and 100.' };
        }
        if (rec.level < 0 || rec.level > 100) {
          return { ok: false, error: 'level must be between 0 and 100.' };
        }
        return { ok: true, data: { level: Math.round(rec.level) } };
      }

      if (dir === 'up' || dir === 'down') {
        return { ok: true, data: { direction: dir } };
      }
      return { ok: false, error: 'Provide either direction ("up"/"down") or level (0-100).' };
    },
    execute: (args, ctx) => {
      let nextVol = ctx.deviceState.volume;
      if (typeof args.level === 'number') {
        nextVol = args.level;
      } else if (args.direction === 'up') {
        nextVol = Math.min(100, nextVol + 15);
      } else if (args.direction === 'down') {
        nextVol = Math.max(0, nextVol - 15);
      }
      return {
        ok: true,
        message: `MOSHI audio volume set to ${nextVol}% (web audio output).`,
        deviceStatePatch: { volume: nextVol },
      };
    },
  });

  // 5. Simulated device hardware toggles (flashlight, wifi, bluetooth)
  registry.register<{ setting: 'flashlight' | 'wifi' | 'bluetooth'; enabled: boolean }>({
    name: 'set_device_toggle',
    description:
      'Toggle flashlight, Wi-Fi, or Bluetooth in MOSHI web simulation state (hardware control requires native Android).',
    declaration: {
      name: 'set_device_toggle',
      description:
        'Update simulated browser state for flashlight, wifi, or bluetooth.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          setting: {
            type: Type.STRING,
            description: 'One of: flashlight, wifi, bluetooth.',
          },
          enabled: {
            type: Type.BOOLEAN,
            description: 'True to turn on, false to turn off.',
          },
        },
        required: ['setting', 'enabled'],
      },
    },
    permissionScope: 'device_state_simulated',
    requiresConfirmation: false,
    executionMode: 'simulated',
    validateInput: (raw) => {
      const rec = asRecord(raw);
      if (!rec) return { ok: false, error: 'Expected object arguments.' };
      const setting = cleanString(rec.setting, 20).toLowerCase();
      if (setting !== 'flashlight' && setting !== 'wifi' && setting !== 'bluetooth') {
        return { ok: false, error: 'setting must be flashlight, wifi, or bluetooth.' };
      }
      if (typeof rec.enabled !== 'boolean') {
        return { ok: false, error: 'enabled must be a boolean.' };
      }
      return { ok: true, data: { setting, enabled: rec.enabled } };
    },
    execute: ({ setting, enabled }) => {
      const patch: Partial<DeviceState> =
        setting === 'flashlight'
          ? { flashlightOn: enabled }
          : setting === 'wifi'
            ? { wifiOn: enabled }
            : { bluetoothOn: enabled };
      const label = setting === 'wifi' ? 'Wi-Fi' : setting[0].toUpperCase() + setting.slice(1);
      return {
        ok: true,
        message: `${label} marked ${enabled ? 'ON' : 'OFF'} (simulated in web browser; native hardware control requires Android).`,
        deviceStatePatch: patch,
      };
    },
  });

  // 6. List Prime Contacts (read-only, masked phone numbers for privacy)
  registry.register<{}>({
    name: 'list_prime_contacts',
    description: 'List saved Prime Contact names (with masked numbers for privacy).',
    declaration: {
      name: 'list_prime_contacts',
      description: 'Read saved Prime Contact names.',
      parameters: {
        type: Type.OBJECT,
        properties: {},
      },
    },
    permissionScope: 'contacts_read',
    requiresConfirmation: false,
    executionMode: 'direct',
    validateInput: () => ({ ok: true, data: {} }),
    execute: (_args, ctx) => {
      const summary = ctx.primeContacts.map((c, idx) => ({
        index: idx,
        name: c.name,
        maskedNumber: maskPhoneNumber(c.number),
      }));
      return {
        ok: true,
        message:
          summary.length === 0
            ? 'No Prime Contacts are saved yet.'
            : `Found ${summary.length} Prime Contact(s): ${summary.map((s) => s.name).join(', ')}.`,
        data: { contacts: summary },
      };
    },
  });

  // 7. Initiate Phone Call (SENSITIVE — REQUIRES EXPLICIT CONFIRMATION)
  registry.register<{ contact_name?: string; phone_number?: string; prime_index?: number }>({
    name: 'initiate_phone_call',
    description:
      'Prepare a phone call link (tel:) for a saved Prime Contact or explicit phone number. Always requires user confirmation.',
    declaration: {
      name: 'initiate_phone_call',
      description: 'Initiate a phone call to a contact name, prime contact index, or phone number (requires confirmation).',
      parameters: {
        type: Type.OBJECT,
        properties: {
          contact_name: {
            type: Type.STRING,
            description: 'Contact name from Prime Contacts.',
          },
          phone_number: {
            type: Type.STRING,
            description: 'Direct phone number if no contact name is matched.',
          },
          prime_index: {
            type: Type.INTEGER,
            description: 'Zero-based Prime Contact index.',
          },
        },
      },
    },
    permissionScope: 'phone_intent',
    requiresConfirmation: true,
    executionMode: 'web_link',
    validateInput: (raw) => {
      const rec = asRecord(raw);
      if (!rec) return { ok: false, error: 'Expected object arguments.' };
      const contact_name = cleanString(rec.contact_name, 80);
      const phone_number = cleanString(rec.phone_number, 32);
      const prime_index =
        typeof rec.prime_index === 'number' && Number.isInteger(rec.prime_index) && rec.prime_index >= 0
          ? rec.prime_index
          : undefined;

      if (phone_number && !/^[+\d\s()-]{5,24}$/.test(phone_number)) {
        return { ok: false, error: 'Invalid phone number format.' };
      }
      if (!contact_name && !phone_number && prime_index === undefined) {
        return { ok: false, error: 'Provide contact_name, phone_number, or prime_index.' };
      }
      return {
        ok: true,
        data: {
          ...(contact_name ? { contact_name } : {}),
          ...(phone_number ? { phone_number } : {}),
          ...(prime_index !== undefined ? { prime_index } : {}),
        },
      };
    },
    buildConfirmationPrompt: (args, ctx) => {
      const contact =
        args.prime_index !== undefined
          ? ctx.primeContacts[args.prime_index]
          : args.contact_name
            ? resolveContact(args.contact_name, ctx.primeContacts)
            : undefined;
      const targetName = contact?.name || args.contact_name || args.phone_number || 'contact';
      return {
        title: `Call ${targetName}`,
        summary: `Confirm opening phone dialer to call ${targetName}?`,
      };
    },
    execute: (args, ctx) => {
      const contact =
        args.prime_index !== undefined
          ? ctx.primeContacts[args.prime_index]
          : args.contact_name
            ? resolveContact(args.contact_name, ctx.primeContacts)
            : undefined;
      const number = args.phone_number || contact?.number || '';
      const displayName = contact?.name || args.contact_name || number;

      if (!number) {
        return {
          ok: false,
          error: `Contact '${args.contact_name ?? ''}' was not found in Prime Contacts.`,
        };
      }

      const cleanTel = number.replace(/[^\d+]/g, '');
      return {
        ok: true,
        message: `Dial link ready for ${displayName}.`,
        actionUrl: `tel:${cleanTel}`,
        actionLabel: `Call ${displayName}`,
      };
    },
  });

  // 8. Compose SMS Message (SENSITIVE — REQUIRES EXPLICIT CONFIRMATION)
  registry.register<{ contact_name: string; message?: string; prime_index?: number }>({
    name: 'compose_sms_message',
    description:
      'Prepare an SMS link (sms:) to a saved Prime Contact. Always requires user confirmation.',
    declaration: {
      name: 'compose_sms_message',
      description: 'Prepare an SMS message to a Prime Contact (requires confirmation).',
      parameters: {
        type: Type.OBJECT,
        properties: {
          contact_name: {
            type: Type.STRING,
            description: 'Contact name from Prime Contacts.',
          },
          message: {
            type: Type.STRING,
            description: 'Optional SMS body text.',
          },
          prime_index: {
            type: Type.INTEGER,
            description: 'Optional zero-based Prime Contact index.',
          },
        },
        required: ['contact_name'],
      },
    },
    permissionScope: 'messaging_intent',
    requiresConfirmation: true,
    executionMode: 'web_link',
    validateInput: (raw) => {
      const rec = asRecord(raw);
      if (!rec) return { ok: false, error: 'Expected object arguments.' };
      const contact_name = cleanString(rec.contact_name, 80);
      const message = cleanString(rec.message, 500);
      const prime_index =
        typeof rec.prime_index === 'number' && Number.isInteger(rec.prime_index) && rec.prime_index >= 0
          ? rec.prime_index
          : undefined;
      if (!contact_name && prime_index === undefined) {
        return { ok: false, error: 'contact_name or prime_index is required.' };
      }
      return {
        ok: true,
        data: {
          contact_name: contact_name || `Prime #${(prime_index ?? 0) + 1}`,
          ...(message ? { message } : {}),
          ...(prime_index !== undefined ? { prime_index } : {}),
        },
      };
    },
    buildConfirmationPrompt: (args, ctx) => {
      const contact =
        args.prime_index !== undefined
          ? ctx.primeContacts[args.prime_index]
          : resolveContact(args.contact_name, ctx.primeContacts);
      const target = contact?.name || args.contact_name;
      return {
        title: `SMS to ${target}`,
        summary: args.message
          ? `Confirm preparing SMS to ${target}: "${args.message.slice(0, 80)}"?`
          : `Confirm opening SMS composer for ${target}?`,
      };
    },
    execute: (args, ctx) => {
      const contact =
        args.prime_index !== undefined
          ? ctx.primeContacts[args.prime_index]
          : resolveContact(args.contact_name, ctx.primeContacts);
      if (!contact) {
        return {
          ok: false,
          error: `Contact '${args.contact_name}' was not found in Prime Contacts.`,
        };
      }
      const clean = contact.number.replace(/[^\d+]/g, '');
      const url = args.message
        ? `sms:${clean}?body=${encodeURIComponent(args.message)}`
        : `sms:${clean}`;
      return {
        ok: true,
        message: `SMS composer link ready for ${contact.name}.`,
        actionUrl: url,
        actionLabel: `Message ${contact.name}`,
      };
    },
  });

  // 9. Compose WhatsApp Message (SENSITIVE — REQUIRES EXPLICIT CONFIRMATION)
  registry.register<{ contact_name: string; message?: string }>({
    name: 'compose_whatsapp_message',
    description:
      'Prepare a WhatsApp link (https://wa.me/) for a saved Prime Contact. Always requires user confirmation.',
    declaration: {
      name: 'compose_whatsapp_message',
      description: 'Prepare a WhatsApp message link to a Prime Contact (requires confirmation).',
      parameters: {
        type: Type.OBJECT,
        properties: {
          contact_name: {
            type: Type.STRING,
            description: 'Contact name from Prime Contacts.',
          },
          message: {
            type: Type.STRING,
            description: 'Optional WhatsApp message text.',
          },
        },
        required: ['contact_name'],
      },
    },
    permissionScope: 'messaging_intent',
    requiresConfirmation: true,
    executionMode: 'web_link',
    validateInput: (raw) => {
      const rec = asRecord(raw);
      if (!rec) return { ok: false, error: 'Expected object arguments.' };
      const contact_name = cleanString(rec.contact_name, 80);
      const message = cleanString(rec.message, 500);
      if (!contact_name) return { ok: false, error: 'contact_name is required.' };
      return {
        ok: true,
        data: {
          contact_name,
          ...(message ? { message } : {}),
        },
      };
    },
    buildConfirmationPrompt: (args, ctx) => {
      const contact = resolveContact(args.contact_name, ctx.primeContacts);
      const target = contact?.name || args.contact_name;
      return {
        title: `WhatsApp to ${target}`,
        summary: args.message
          ? `Confirm opening WhatsApp for ${target} with message "${args.message.slice(0, 80)}"?`
          : `Confirm opening WhatsApp chat for ${target}?`,
      };
    },
    execute: (args, ctx) => {
      const contact = resolveContact(args.contact_name, ctx.primeContacts);
      if (!contact) {
        return {
          ok: false,
          error: `Contact '${args.contact_name}' was not found in Prime Contacts.`,
        };
      }
      const cleanNumber = contact.number.replace(/[^0-9]/g, '');
      if (!cleanNumber) {
        return { ok: false, error: `Invalid phone number for ${contact.name}.` };
      }
      return {
        ok: true,
        message: `WhatsApp link ready for ${contact.name}.`,
        actionUrl: `https://wa.me/${cleanNumber}?text=${encodeURIComponent(args.message ?? '')}`,
        actionLabel: `WhatsApp ${contact.name}`,
      };
    },
  });

  // 10. Remember user fact / preference in persistent memory
  registry.register<{ key: string; value: string; category: MemoryCategory }>({
    name: 'remember_user_fact',
    description:
      'Save a preference, personal fact, contact note, or routine to MOSHI persistent browser memory.',
    declaration: {
      name: 'remember_user_fact',
      description: 'Save a user fact or preference to persistent memory.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          key: {
            type: Type.STRING,
            description: 'Short label for the memory (e.g. favorite_drink, wake_time).',
          },
          value: {
            type: Type.STRING,
            description: 'Memory content to store.',
          },
          category: {
            type: Type.STRING,
            description: 'One of: preference, fact, contact_note, routine.',
          },
        },
        required: ['key', 'value'],
      },
    },
    permissionScope: 'memory_write',
    requiresConfirmation: false,
    executionMode: 'direct',
    validateInput: (raw) => {
      const rec = asRecord(raw);
      if (!rec) return { ok: false, error: 'Expected object arguments.' };
      const key = cleanString(rec.key, 80);
      const value = cleanString(rec.value, 400);
      const rawCat = cleanString(rec.category, 30) as MemoryCategory;
      const category: MemoryCategory =
        rawCat === 'preference' ||
        rawCat === 'fact' ||
        rawCat === 'contact_note' ||
        rawCat === 'routine'
          ? rawCat
          : 'fact';
      if (!key || !value) {
        return { ok: false, error: 'Both key and value are required.' };
      }
      return { ok: true, data: { key, value, category } };
    },
    execute: ({ key, value, category }) => ({
      ok: true,
      message: `Saved memory '${key}'.`,
      memoryPatches: [{ action: 'upsert', entry: { key, value, category } }],
    }),
  });

  // 11. Recall persistent memories by keyword
  registry.register<{ query?: string }>({
    name: 'recall_user_memories',
    description: 'Search saved persistent memories by keyword.',
    declaration: {
      name: 'recall_user_memories',
      description: 'Search saved user memories.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          query: {
            type: Type.STRING,
            description: 'Optional keyword to match against memory keys/values.',
          },
        },
      },
    },
    permissionScope: 'memory_read',
    requiresConfirmation: false,
    executionMode: 'direct',
    validateInput: (raw) => {
      const rec = asRecord(raw) ?? {};
      const query = cleanString(rec.query, 100);
      return { ok: true, data: query ? { query } : {} };
    },
    execute: (args, ctx) => {
      const q = (args.query ?? '').toLowerCase().trim();
      const matched = q
        ? ctx.memories.filter((m) =>
            `${m.key} ${m.value} ${m.category}`.toLowerCase().includes(q)
          )
        : ctx.memories;
      const slice = matched.slice(0, 10).map((m) => ({
        key: m.key,
        value: m.value,
        category: m.category,
      }));
      return {
        ok: true,
        message:
          slice.length === 0
            ? 'No matching saved memories found.'
            : `Found ${slice.length} saved memory item(s).`,
        data: { memories: slice },
      };
    },
  });

  // 12. Clear all persistent memories (DESTRUCTIVE — REQUIRES CONFIRMATION)
  registry.register<{}>({
    name: 'clear_user_memories',
    description:
      'Clear all saved persistent user memories. Destructive action requiring explicit confirmation.',
    declaration: {
      name: 'clear_user_memories',
      description: 'Clear all saved persistent user memories (requires confirmation).',
      parameters: {
        type: Type.OBJECT,
        properties: {},
      },
    },
    permissionScope: 'memory_write',
    requiresConfirmation: true,
    executionMode: 'direct',
    validateInput: () => ({ ok: true, data: {} }),
    buildConfirmationPrompt: (_args, ctx) => ({
      title: 'Clear Saved Memories',
      summary: `Confirm permanently deleting all ${ctx.memories.length} saved memory item(s)?`,
    }),
    execute: () => ({
      ok: true,
      message: 'Cleared all saved persistent user memories.',
      memoryPatches: [{ action: 'clear' }],
    }),
  });

  // 13. Self-configure MOSHI application settings (validated allowlist patch)
  const ALLOWED_TOOL_VOICES = new Set<VoiceName>([
    'Kore',
    'Leda',
    'Achernar',
  ]);
  const ALLOWED_TOOL_VOICE_STYLES = new Set<VoiceStyle>([
    'default',
    'cute_warm',
    'japanese_girl',
    'vtuber',
  ]);
  const ALLOWED_TOOL_THEMES = new Set<AccentTone>([
    'sakura',
    'botanical',
    'diner',
    'ultron',
    'crimson',
    'solar',
    'blood',
    'ghost',
  ]);
  const ALLOWED_TOOL_PERSONALITIES = new Set<PersonalityMode>([
    'gf',
    'professional',
    'assistant',
  ]);
  const ALLOWED_TOOL_LANGUAGES = new Set<PreferredLanguage>([
    'en',
    'hi',
    'hinglish',
  ]);
  const ALLOWED_TOOL_LENGTHS = new Set<ResponseLength>([
    'concise',
    'balanced',
    'detailed',
  ]);
  const ALLOWED_TOOL_INTENSITY = new Set<OrbIntensity>([
    'calm',
    'balanced',
    'energetic',
    'overdrive',
  ]);

  registry.register<SettingsPatch>({
    name: 'update_moshi_settings',
    description:
      'Update MOSHI appearance, voice, personality, language, response length, speech rate, orb intensity, sound effects, reduced motion, or Zen Mode.',
    declaration: {
      name: 'update_moshi_settings',
      description:
        'Apply validated configuration changes to MOSHI settings from natural language requests. Use whenever the user asks to change your voice, gender, personality, theme, language, response length, speech rate, orb intensity, sound effects, reduced motion, or Zen Mode.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          voice: {
            type: Type.STRING,
            description:
              'Official female MOSHI voice name: Leda (Moshi Leda · official default), Kore (Moshi Kore · clear), or Achernar (Moshi Achernar · soft).',
          },
          voiceStyle: {
            type: Type.STRING,
            description:
              'Optional speaking style: "vtuber" (official default — bright, cheeky, playful English VTuber energy), "cute_warm" (soft, warm, smiling human cadence), "japanese_girl" (warm, sweet Japanese-accented English), or "default" (natural).',
          },
          personality: {
            type: Type.STRING,
            description: 'One of: gf, professional, assistant.',
          },
          accentTone: {
            type: Type.STRING,
            description:
              'One of: sakura (pink petals), botanical (emerald leaves), diner (yellow burgers & pizza), ultron (gunmetal crimson core).',
          },
          speechRate: {
            type: Type.NUMBER,
            description: 'Speech playback rate between 0.7 and 1.4.',
          },
          responseLength: {
            type: Type.STRING,
            description: 'One of: concise, balanced, detailed.',
          },
          preferredLanguage: {
            type: Type.STRING,
            description: 'One of: hinglish, en, hi.',
          },
          orbIntensity: {
            type: Type.STRING,
            description: 'One of: calm, balanced, energetic, overdrive.',
          },
          reducedMotion: { type: Type.BOOLEAN },
          soundEffects: { type: Type.BOOLEAN },
          zenMode: { type: Type.BOOLEAN },
        },
      },
    },
    permissionScope: 'none',
    requiresConfirmation: false,
    executionMode: 'direct',
    validateInput: (raw) => {
      const rec = asRecord(raw);
      if (!rec) return { ok: false, error: 'Expected object arguments.' };
      const patch: SettingsPatch = {};
      if (typeof rec.voice === 'string' && ALLOWED_TOOL_VOICES.has(rec.voice as VoiceName)) {
        patch.voice = rec.voice as VoiceName;
      }
      if (
        typeof rec.voiceStyle === 'string' &&
        ALLOWED_TOOL_VOICE_STYLES.has(rec.voiceStyle as VoiceStyle)
      ) {
        patch.voiceStyle = rec.voiceStyle as VoiceStyle;
      }
      if (
        typeof rec.personality === 'string' &&
        ALLOWED_TOOL_PERSONALITIES.has(rec.personality as PersonalityMode)
      ) {
        patch.personality = rec.personality as PersonalityMode;
      }
      if (
        typeof rec.accentTone === 'string' &&
        ALLOWED_TOOL_THEMES.has(rec.accentTone as AccentTone)
      ) {
        patch.accentTone = rec.accentTone as AccentTone;
      }
      if (typeof rec.speechRate === 'number' && Number.isFinite(rec.speechRate)) {
        patch.speechRate = Math.round(Math.max(0.7, Math.min(1.4, rec.speechRate)) * 20) / 20;
      }
      if (
        typeof rec.responseLength === 'string' &&
        ALLOWED_TOOL_LENGTHS.has(rec.responseLength as ResponseLength)
      ) {
        patch.responseLength = rec.responseLength as ResponseLength;
      }
      if (
        typeof rec.preferredLanguage === 'string' &&
        ALLOWED_TOOL_LANGUAGES.has(rec.preferredLanguage as PreferredLanguage)
      ) {
        patch.preferredLanguage = rec.preferredLanguage as PreferredLanguage;
      }
      if (
        typeof rec.orbIntensity === 'string' &&
        ALLOWED_TOOL_INTENSITY.has(rec.orbIntensity as OrbIntensity)
      ) {
        patch.orbIntensity = rec.orbIntensity as OrbIntensity;
      }
      if (typeof rec.reducedMotion === 'boolean') patch.reducedMotion = rec.reducedMotion;
      if (typeof rec.soundEffects === 'boolean') patch.soundEffects = rec.soundEffects;
      if (typeof rec.zenMode === 'boolean') patch.zenMode = rec.zenMode;

      if (Object.keys(patch).length === 0) {
        return { ok: false, error: 'No valid MOSHI settings fields were provided.' };
      }
      return { ok: true, data: patch };
    },
    execute: (patch) => {
      const labels = Object.entries(patch).map(([k, v]) => `${k}: ${String(v)}`);
      return {
        ok: true,
        message: `Updated settings (${labels.join(', ')}).`,
        settingsPatch: patch,
      };
    },
  });

  return registry;
}
