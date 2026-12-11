import type { ProviderConfig, WorkerEnv } from '../shared/types';
import { isValidHttpUrl } from './utils';

export interface ExtendedWorkerEnv extends WorkerEnv {
  ADMIN_API_KEY?: string;
  TRACKING_SECRET?: string;
}

const SECRET_KEYS = new Set(['apiToken', 'apiKey', 'password', 'secret']);
export const REDACTED_SECRET_PLACEHOLDER = '••••••••';

/** Constant-time string comparison to prevent timing side-channels on API keys/signatures. */
export function timingSafeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const aBytes = enc.encode(a);
  const bBytes = enc.encode(b);
  const maxLen = Math.max(aBytes.length, bBytes.length);
  let diff = aBytes.length ^ bBytes.length;
  for (let i = 0; i < maxLen; i++) {
    diff |= (aBytes[i] ?? 0) ^ (bBytes[i] ?? 0);
  }
  return diff === 0;
}

/** Compute hex-encoded SHA-256 hash using Web Crypto API. */
export async function sha256Hex(message: string): Promise<string> {
  const enc = new TextEncoder();
  const digest = await crypto.subtle.digest('SHA-256', enc.encode(message));
  const bytes = new Uint8Array(digest);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function toBase64Url(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(encoded: string): string | null {
  try {
    const padded = encoded.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((encoded.length + 3) % 4);
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  } catch {
    return null;
  }
}

/** Create an HMAC-signed one-click unsubscribe token for `(siteId, email)`. */
export async function signUnsubscribeToken(
  siteId: string,
  email: string,
  secret: string
): Promise<string> {
  const payload = toBase64Url(JSON.stringify({ s: siteId, e: email.toLowerCase() }));
  const sig = (await hmacSha256Hex(secret, `unsub:${payload}`)).slice(0, 32);
  return `${payload}.${sig}`;
}

/** Decode the unverified payload of an unsubscribe token so we can look up the site key. */
export function parseUnsubscribeTokenPayload(
  token: string
): { siteId: string; email: string; payload: string; sig: string } | null {
  const dot = token.indexOf('.');
  if (dot <= 0) return null;
  const payload = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  if (!payload || !sig) return null;
  const decoded = fromBase64Url(payload);
  if (!decoded) return null;
  try {
    const parsed = JSON.parse(decoded) as { s?: unknown; e?: unknown };
    if (typeof parsed.s !== 'string' || typeof parsed.e !== 'string') return null;
    return { siteId: parsed.s, email: parsed.e.toLowerCase(), payload, sig };
  } catch {
    return null;
  }
}

/** Verify an unsubscribe token signature against `secret`. */
export async function verifyUnsubscribeToken(
  token: string,
  secret: string
): Promise<{ siteId: string; email: string } | null> {
  const parsed = parseUnsubscribeTokenPayload(token);
  if (!parsed || !secret) return null;
  const expected = (await hmacSha256Hex(secret, `unsub:${parsed.payload}`)).slice(0, 32);
  if (!timingSafeEqual(parsed.sig, expected)) return null;
  return { siteId: parsed.siteId, email: parsed.email };
}

/** Compute hex-encoded HMAC-SHA256 using Web Crypto API. */
export async function hmacSha256Hex(secret: string, message: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sigBuffer = await crypto.subtle.sign('HMAC', key, enc.encode(message));
  const bytes = new Uint8Array(sigBuffer);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Sign a click-tracking redirect URL (`logId` + `targetUrl`) using HMAC-SHA256 (16-byte / 32-hex truncated). */
export async function signClickTarget(logId: string, targetUrl: string, secret: string): Promise<string> {
  const full = await hmacSha256Hex(secret, `${logId}:${targetUrl}`);
  return full.slice(0, 32);
}

/** Verify a click-tracking redirect signature. */
export async function verifyClickSignature(
  logId: string,
  targetUrl: string,
  signature: string,
  secret: string
): Promise<boolean> {
  if (!signature || !secret) return false;
  const expected = await signClickTarget(logId, targetUrl, secret);
  return timingSafeEqual(signature, expected);
}

/**
 * Append `&sig=<hmac>` to every `/t/c/:logId?url=...` href in rendered HTML
 * so `/t/c/:logId` cannot be abused as an open redirect.
 */
export async function signTrackingLinksInHtml(
  html: string,
  logId: string,
  publicUrl: string,
  secret: string
): Promise<string> {
  const baseUrl = publicUrl.replace(/\/+$/, '');
  const prefix = `${baseUrl}/t/c/${encodeURIComponent(logId)}?url=`;
  const regex = new RegExp(`(${prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})([^"'\\s<>]+)`, 'g');

  const matches = Array.from(html.matchAll(regex));
  if (matches.length === 0) return html;

  let result = '';
  let lastIndex = 0;
  for (const m of matches) {
    const start = m.index ?? 0;
    const fullMatch = m[0];
    const encodedUrl = m[2];
    result += html.slice(lastIndex, start);

    if (fullMatch.includes('&sig=')) {
      result += fullMatch;
    } else {
      let decodedUrl = encodedUrl;
      try {
        decodedUrl = decodeURIComponent(encodedUrl);
      } catch {
        // keep raw
      }
      const sig = await signClickTarget(logId, decodedUrl, secret);
      result += `${fullMatch}&sig=${sig}`;
    }
    lastIndex = start + fullMatch.length;
  }
  result += html.slice(lastIndex);
  return result;
}

/**
 * Redact sensitive secret fields in provider_config for API responses or strip them for exports.
 */
export function redactProviderConfig(
  config: ProviderConfig,
  mode: 'mask' | 'strip' = 'mask'
): ProviderConfig {
  if (!config || typeof config !== 'object') return {};
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(config as Record<string, unknown>)) {
    if (SECRET_KEYS.has(k) && typeof v === 'string' && v.length > 0) {
      if (mode === 'mask') {
        out[k] = REDACTED_SECRET_PLACEHOLDER;
      }
      continue;
    }
    if (k === 'headers' && v && typeof v === 'object' && !Array.isArray(v)) {
      if (mode === 'strip') {
        continue;
      }
      const maskedHeaders: Record<string, string> = {};
      for (const [hk, hv] of Object.entries(v as Record<string, unknown>)) {
        const lower = hk.toLowerCase();
        if (
          lower.includes('auth') ||
          lower.includes('key') ||
          lower.includes('token') ||
          lower.includes('secret')
        ) {
          maskedHeaders[hk] = REDACTED_SECRET_PLACEHOLDER;
        } else {
          maskedHeaders[hk] = String(hv ?? '');
        }
      }
      out[k] = maskedHeaders;
      continue;
    }
    out[k] = v;
  }
  return out;
}

/**
 * Merge an incoming provider_config update with existing secrets:
 * preserves stored secrets when a secret key is omitted, empty, or masked,
 * unless explicitly cleared via `null` or `clearSecrets: [key]`.
 */
export function mergeProviderConfigSecrets(
  incoming: ProviderConfig,
  existing: ProviderConfig
): ProviderConfig {
  const inc = (incoming ?? {}) as Record<string, unknown>;
  const ext = (existing ?? {}) as Record<string, unknown>;
  const clearList = Array.isArray(inc.clearSecrets)
    ? new Set(inc.clearSecrets.map((s) => String(s)))
    : new Set<string>();

  const merged: Record<string, unknown> = { ...inc };
  delete merged.clearSecrets;

  for (const key of SECRET_KEYS) {
    if (clearList.has(key) || inc[key] === null) {
      delete merged[key];
      continue;
    }
    const val = inc[key];
    const isOmittedOrMasked =
      val === undefined ||
      val === '' ||
      val === REDACTED_SECRET_PLACEHOLDER ||
      (typeof val === 'string' && (val.startsWith('••') || val.startsWith('***')));
    if (isOmittedOrMasked && typeof ext[key] === 'string' && ext[key].length > 0) {
      merged[key] = ext[key];
    }
  }

  // Preserve sensitive webhook header values when omitted, empty, or masked (unless explicitly cleared via null)
  if (ext.headers && typeof ext.headers === 'object' && !Array.isArray(ext.headers)) {
    const extHeaders = ext.headers as Record<string, unknown>;
    const incHasHeaders =
      merged.headers && typeof merged.headers === 'object' && !Array.isArray(merged.headers);
    const nextHeaders: Record<string, unknown> = incHasHeaders
      ? { ...(merged.headers as Record<string, unknown>) }
      : {};

    for (const [hk, extVal] of Object.entries(extHeaders)) {
      const lower = hk.toLowerCase();
      const isSensitive =
        lower.includes('auth') ||
        lower.includes('key') ||
        lower.includes('token') ||
        lower.includes('secret');
      if (!isSensitive || typeof extVal !== 'string' || extVal.length === 0) continue;

      if (clearList.has(`headers.${hk}`) || nextHeaders[hk] === null) {
        delete nextHeaders[hk];
        continue;
      }

      const incVal = nextHeaders[hk];
      const isOmittedOrMasked =
        incVal === undefined ||
        incVal === '' ||
        incVal === REDACTED_SECRET_PLACEHOLDER ||
        (typeof incVal === 'string' && (incVal.startsWith('••') || incVal.startsWith('***')));

      if (isOmittedOrMasked) {
        nextHeaders[hk] = extVal;
      }
    }

    if (incHasHeaders || Object.keys(nextHeaders).length > 0) {
      merged.headers = nextHeaders;
    }
  }

  return merged;
}

/**
 * SSRF protection for outbound webhook & SMTP relay URLs.
 * Blocks loopback, link-local / cloud metadata, and RFC-1918 private networks.
 */
export function isSafeOutboundUrl(
  raw: string,
  env: WorkerEnv
): { ok: boolean; reason?: string } {
  if (!isValidHttpUrl(raw)) {
    return { ok: false, reason: 'URL must be a valid http:// or https:// URL' };
  }

  const parsed = new URL(raw);
  if (env.MAILSHELL_ENV === 'production' && parsed.protocol !== 'https:') {
    return { ok: false, reason: 'Outbound URLs must use https:// in production' };
  }

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    host === 'localhost' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal'
  ) {
    return { ok: false, reason: `Blocked private/local hostname: ${host}` };
  }

  // IPv4 private / loopback / link-local / metadata ranges
  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const [a, b] = [Number(ipv4Match[1]), Number(ipv4Match[2])];
    if (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127)
    ) {
      return { ok: false, reason: `Blocked private/reserved IPv4 address: ${host}` };
    }
  }

  // IPv6 ULA / link-local
  if (host.startsWith('fe80:') || host.startsWith('fc') || host.startsWith('fd')) {
    return { ok: false, reason: `Blocked private/link-local IPv6 address: ${host}` };
  }

  return { ok: true };
}
