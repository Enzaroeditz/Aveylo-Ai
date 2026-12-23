import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  PROVIDER_MAP,
  type CredentialSlotId,
  type MaskedCredentialInfo,
  type ProviderId,
} from './types';

interface StoredVaultEntry {
  slot: CredentialSlotId;
  providerId: ProviderId;
  encryptedKey?: string; // base64(iv + authTag + ciphertext)
  sharedFromSlot?: CredentialSlotId;
  updatedAt: number;
  lastVerifiedAt: number | null;
}

interface PersistedVaultPayload {
  version: 1;
  salt: string;
  entries: Partial<Record<CredentialSlotId, StoredVaultEntry>>;
}

const VAULT_DIR = path.resolve(process.cwd(), '.aveylo-vault');
const VAULT_FILE = path.join(VAULT_DIR, 'credentials.enc.json');
const ENCRYPTION_ALGO = 'aes-256-gcm';

export function maskApiKey(rawKey: string | null | undefined): string | null {
  if (!rawKey || typeof rawKey !== 'string') return null;
  const trimmed = rawKey.trim();
  if (!trimmed) return null;
  if (trimmed.length <= 8) {
    return `${trimmed.slice(0, 2)}••••${trimmed.slice(-1)}`;
  }
  const prefixMatch = trimmed.match(/^(sk-|xai-|AIza|gsk_|pplx-|key-)/);
  const prefix = prefixMatch ? prefixMatch[1] : trimmed.slice(0, 3);
  const suffix = trimmed.slice(-4);
  return `${prefix}••••${suffix}`;
}

export function redactSecrets(input: string, extraSecrets: string[] = []): string {
  if (!input || typeof input !== 'string') return '';
  let out = input;
  // Redact common Authorization / API key headers
  out = out.replace(/(authorization\s*[:=]\s*bearer\s+)[^\s"',;]+/gi, '$1[REDACTED]');
  out = out.replace(/(x-api-key\s*[:=]\s*)[^\s"',;]+/gi, '$1[REDACTED]');
  out = out.replace(/(api[-_]?key\s*[:=]\s*)[^\s"',;&]+/gi, '$1[REDACTED]');
  // Redact recognizable key prefixes
  out = out.replace(/\b(sk-[A-Za-z0-9_-]{12,}|xai-[A-Za-z0-9_-]{12,}|AIza[A-Za-z0-9_-]{20,}|gsk_[A-Za-z0-9_-]{12,})\b/g, '[REDACTED_KEY]');
  for (const secret of extraSecrets) {
    const s = secret?.trim();
    if (s && s.length >= 6) {
      out = out.split(s).join('[REDACTED_KEY]');
    }
  }
  return out;
}

class CredentialVault {
  private readonly masterKey: Buffer;
  private readonly entries = new Map<CredentialSlotId, StoredVaultEntry>();
  private persistenceMode: 'encrypted_file' | 'memory_ephemeral' = 'memory_ephemeral';
  private saltHex: string;

  constructor() {
    const envSecret = process.env.AVEYLO_VAULT_SECRET?.trim();
    this.saltHex = crypto.randomBytes(16).toString('hex');

    if (envSecret && envSecret.length >= 16) {
      this.saltHex = crypto.createHash('sha256').update('aveylo-vault-salt-v1').digest('hex').slice(0, 32);
      this.masterKey = crypto.scryptSync(envSecret, this.saltHex, 32);
      this.persistenceMode = 'encrypted_file';
      this.loadFromDisk();
    } else {
      // Ephemeral CSPRNG key in memory when no server vault secret is provided.
      // Never hardcode a static secret or persist plaintext credentials.
      this.masterKey = crypto.randomBytes(32);
      this.persistenceMode = 'memory_ephemeral';
    }
  }

  public getPersistenceMode(): 'encrypted_file' | 'memory_ephemeral' {
    return this.persistenceMode;
  }

  private encrypt(plainText: string): string {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv(ENCRYPTION_ALGO, this.masterKey, iv);
    const encrypted = Buffer.concat([cipher.update(plainText, 'utf8'), cipher.final()]);
    const authTag = cipher.getAuthTag();
    return Buffer.concat([iv, authTag, encrypted]).toString('base64');
  }

  private decrypt(payloadB64: string): string | null {
    try {
      const buf = Buffer.from(payloadB64, 'base64');
      if (buf.length < 29) return null;
      const iv = buf.subarray(0, 12);
      const authTag = buf.subarray(12, 28);
      const ciphertext = buf.subarray(28);
      const decipher = crypto.createDecipheriv(ENCRYPTION_ALGO, this.masterKey, iv);
      decipher.setAuthTag(authTag);
      const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
      return decrypted.toString('utf8');
    } catch {
      return null;
    }
  }

  private loadFromDisk(): void {
    try {
      if (!fs.existsSync(VAULT_FILE)) return;
      const raw = fs.readFileSync(VAULT_FILE, 'utf8');
      const parsed = JSON.parse(raw) as PersistedVaultPayload;
      if (parsed?.version !== 1 || !parsed.entries) return;
      for (const slot of ['gemini_voice', 'primary_brain', 'secondary_brain'] as CredentialSlotId[]) {
        const item = parsed.entries[slot];
        if (item && typeof item === 'object') {
          this.entries.set(slot, item);
        }
      }
    } catch {
      // Corrupt or unreadable vault file ignored safely
    }
  }

  private persistToDisk(): void {
    if (this.persistenceMode !== 'encrypted_file') return;
    try {
      fs.mkdirSync(VAULT_DIR, { recursive: true, mode: 0o700 });
      const entriesObj: Partial<Record<CredentialSlotId, StoredVaultEntry>> = {};
      for (const [slot, entry] of this.entries.entries()) {
        entriesObj[slot] = entry;
      }
      const payload: PersistedVaultPayload = {
        version: 1,
        salt: this.saltHex,
        entries: entriesObj,
      };
      fs.writeFileSync(VAULT_FILE, JSON.stringify(payload), { encoding: 'utf8', mode: 0o600 });
    } catch {
      // Fall back to in-memory vault seamlessly if filesystem is read-only
      this.persistenceMode = 'memory_ephemeral';
    }
  }

  public setKey(slot: CredentialSlotId, providerId: ProviderId, rawKey: string): void {
    const clean = rawKey.trim();
    if (!clean) {
      throw new Error('API key cannot be empty.');
    }
    this.entries.set(slot, {
      slot,
      providerId,
      encryptedKey: this.encrypt(clean),
      updatedAt: Date.now(),
      lastVerifiedAt: null,
    });
    this.persistToDisk();
  }

  public setSharedReference(
    slot: CredentialSlotId,
    providerId: ProviderId,
    sourceSlot: CredentialSlotId
  ): void {
    if (slot === sourceSlot) {
      throw new Error('A credential slot cannot share from itself.');
    }
    const sourceEntry = this.entries.get(sourceSlot);
    if (sourceEntry && sourceEntry.providerId !== providerId) {
      throw new Error('Shared credential slots must use the same provider.');
    }
    this.entries.set(slot, {
      slot,
      providerId,
      sharedFromSlot: sourceSlot,
      updatedAt: Date.now(),
      lastVerifiedAt: null,
    });
    this.persistToDisk();
  }

  public clearKey(slot: CredentialSlotId): void {
    this.entries.delete(slot);
    // Clear any slot that explicitly referenced this deleted slot
    for (const [otherSlot, entry] of this.entries.entries()) {
      if (entry.sharedFromSlot === slot) {
        this.entries.delete(otherSlot);
      }
    }
    this.persistToDisk();
  }

  public markVerified(slot: CredentialSlotId): void {
    const existing = this.entries.get(slot);
    if (existing) {
      existing.lastVerifiedAt = Date.now();
      this.persistToDisk();
    }
  }

  private getEnvKeyForProvider(providerId: ProviderId): string | undefined {
    const meta = PROVIDER_MAP[providerId];
    if (!meta) return undefined;
    for (const envName of meta.envKeyNames) {
      const val = process.env[envName]?.trim();
      if (val) return val;
    }
    return undefined;
  }

  public resolveKey(
    slot: CredentialSlotId,
    providerId: ProviderId
  ): { key: string | undefined; source: 'vault' | 'env' | 'shared_ref' | 'none'; sharedFromSlot?: CredentialSlotId } {
    const entry = this.entries.get(slot);
    if (entry && entry.providerId === providerId) {
      if (entry.encryptedKey) {
        const decrypted = this.decrypt(entry.encryptedKey);
        if (decrypted) return { key: decrypted, source: 'vault' };
      }
      if (entry.sharedFromSlot) {
        const target = this.entries.get(entry.sharedFromSlot);
        if (target && target.providerId === providerId && target.encryptedKey) {
          const decrypted = this.decrypt(target.encryptedKey);
          if (decrypted) {
            return { key: decrypted, source: 'shared_ref', sharedFromSlot: entry.sharedFromSlot };
          }
        }
        const envFromRef = this.getEnvKeyForProvider(providerId);
        if (envFromRef) {
          return { key: envFromRef, source: 'shared_ref', sharedFromSlot: entry.sharedFromSlot };
        }
      }
    }

    const envKey = this.getEnvKeyForProvider(providerId);
    if (envKey) {
      return { key: envKey, source: 'env' };
    }
    return { key: undefined, source: 'none' };
  }

  public getMaskedInfo(slot: CredentialSlotId, providerId: ProviderId): MaskedCredentialInfo {
    const entry = this.entries.get(slot);
    const resolved = this.resolveKey(slot, providerId);
    return {
      slot,
      configured: Boolean(resolved.key),
      source: resolved.source,
      ...(resolved.sharedFromSlot ? { sharedFromSlot: resolved.sharedFromSlot } : {}),
      maskedKey: maskApiKey(resolved.key),
      providerId,
      updatedAt: entry && entry.providerId === providerId ? entry.updatedAt : null,
      lastVerifiedAt: entry && entry.providerId === providerId ? entry.lastVerifiedAt : null,
    };
  }

  public listAllActiveSecrets(): string[] {
    const secrets: string[] = [];
    for (const entry of this.entries.values()) {
      if (entry.encryptedKey) {
        const d = this.decrypt(entry.encryptedKey);
        if (d) secrets.push(d);
      }
    }
    for (const meta of Object.values(PROVIDER_MAP)) {
      for (const envName of meta.envKeyNames) {
        const val = process.env[envName]?.trim();
        if (val) secrets.push(val);
      }
    }
    return secrets;
  }
}

export const credentialVault = new CredentialVault();
