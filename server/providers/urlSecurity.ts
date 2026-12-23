import dns from 'node:dns/promises';
import net from 'node:net';

export interface UrlValidationResult {
  valid: boolean;
  normalizedUrl?: string;
  hostname?: string;
  reason?: string;
}

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'ip6-localhost',
  'ip6-loopback',
  'metadata.google.internal',
  'metadata',
  'instance-data',
]);

function isPrivateOrBlockedIpv4(ip: string): boolean {
  const parts = ip.split('.').map((p) => Number(p));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8 private
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 private
  if (a === 192 && b === 168) return true; // 192.168.0.0/16 private
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 carrier-grade NAT
  if (a >= 224) return true; // multicast/reserved
  return false;
}

function isPrivateOrBlockedIpv6(ip: string): boolean {
  const lower = ip.toLowerCase();
  if (lower === '::' || lower === '::1') return true;
  if (lower.startsWith('fc') || lower.startsWith('fd')) return true; // ULA fc00::/7
  if (
    lower.startsWith('fe8') ||
    lower.startsWith('fe9') ||
    lower.startsWith('fea') ||
    lower.startsWith('feb')
  ) {
    return true; // link-local fe80::/10
  }
  if (lower.startsWith('ff')) return true; // multicast
  // IPv4-mapped IPv6 ::ffff:a.b.c.d
  const v4Match = lower.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (v4Match && isPrivateOrBlockedIpv4(v4Match[1])) {
    return true;
  }
  return false;
}

export function isBlockedIpAddress(ip: string): boolean {
  const family = net.isIP(ip);
  if (family === 4) return isPrivateOrBlockedIpv4(ip);
  if (family === 6) return isPrivateOrBlockedIpv6(ip);
  return true;
}

/**
 * Pure synchronous check of a custom AI endpoint URL (scheme, credentials, hostname, literal IP).
 */
export function validateCustomBaseUrlSyntax(rawUrl: string): UrlValidationResult {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
    return { valid: false, reason: 'Endpoint URL is required.' };
  }
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return { valid: false, reason: 'Invalid URL format.' };
  }

  if (parsed.protocol !== 'https:') {
    return { valid: false, reason: 'Custom provider endpoints must use HTTPS.' };
  }

  if (parsed.username || parsed.password) {
    return { valid: false, reason: 'URL must not contain embedded username or password.' };
  }

  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!hostname) {
    return { valid: false, reason: 'Endpoint hostname is missing.' };
  }

  if (
    BLOCKED_HOSTNAMES.has(hostname) ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal')
  ) {
    return { valid: false, reason: 'Local, private, and internal metadata hosts are not allowed.' };
  }

  if (net.isIP(hostname) !== 0 && isBlockedIpAddress(hostname)) {
    return { valid: false, reason: 'Private, loopback, or reserved IP addresses are not allowed.' };
  }

  // Strip trailing slash and query/hash for clean base URL normalization
  const cleanPath = parsed.pathname.replace(/\/+$/, '');
  const normalized = `${parsed.protocol}//${parsed.host}${cleanPath}`;

  return {
    valid: true,
    normalizedUrl: normalized,
    hostname,
  };
}

/**
 * Full async validation including DNS resolution check to prevent DNS rebinding to private networks.
 */
export async function validateCustomEndpointUrl(rawUrl: string): Promise<UrlValidationResult> {
  const syntax = validateCustomBaseUrlSyntax(rawUrl);
  if (!syntax.valid || !syntax.hostname) return syntax;

  if (net.isIP(syntax.hostname) !== 0) {
    return syntax;
  }

  try {
    const records = await dns.lookup(syntax.hostname, { all: true, verbatim: true });
    if (!records || records.length === 0) {
      return { valid: false, reason: 'Could not resolve custom endpoint hostname.' };
    }
    for (const rec of records) {
      if (isBlockedIpAddress(rec.address)) {
        return {
          valid: false,
          reason: 'Custom endpoint resolves to a private or restricted network address.',
        };
      }
    }
    return syntax;
  } catch {
    return { valid: false, reason: 'Unable to verify DNS address for custom endpoint.' };
  }
}

/**
 * Safe headers allowlist for custom OpenAI-compatible endpoints (blocks hop-by-hop & host spoofing).
 */
const DISALLOWED_HEADER_NAMES = new Set([
  'host',
  'authorization',
  'cookie',
  'set-cookie',
  'content-length',
  'transfer-encoding',
  'connection',
  'keep-alive',
  'upgrade',
]);

export function sanitizeCustomHeaders(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const result: Record<string, string> = {};
  const entries = Object.entries(raw as Record<string, unknown>).slice(0, 8);
  for (const [key, val] of entries) {
    const cleanKey = key.trim();
    if (!cleanKey || cleanKey.length > 64) continue;
    if (!/^[A-Za-z0-9-]+$/.test(cleanKey)) continue;
    if (DISALLOWED_HEADER_NAMES.has(cleanKey.toLowerCase())) continue;
    if (typeof val !== 'string') continue;
    const cleanVal = val.replace(/[\r\n]/g, '').trim().slice(0, 256);
    if (!cleanVal) continue;
    result[cleanKey] = cleanVal;
  }
  return result;
}
