import type {
  DataHookRequestPayload,
  DataHookResponsePayload,
  OutboundWebhookEvent,
  OutboundWebhookEventType,
  SiteRow,
  WorkerEnv,
} from '../shared/types';
import { hmacSha256Hex, isSafeOutboundUrl } from './security';
import { createId, nowIso } from './utils';

const MAX_DATA_HOOK_BYTES = 16 * 1024;
const RESERVED_VAR_KEYS = new Set(['email', 'site_id', 'job_id', 'log_id', 'unsubscribe_url']);

export type DataHookCallResult =
  | { ok: true; skip: true; reason?: string }
  | { ok: true; skip: false; vars: Record<string, unknown> }
  | { ok: false; retryable: boolean; error: string };

/**
 * Inbound Pull: call a site's optional pre-send `data_hook_url` to fetch fresh
 * template variables or skip/cancel stale delayed sends.
 */
export async function callDataHook(
  site: SiteRow,
  payload: DataHookRequestPayload,
  env: WorkerEnv
): Promise<DataHookCallResult> {
  const url = site.data_hook_url?.trim();
  if (!url) {
    return { ok: true, skip: false, vars: {} };
  }

  const urlCheck = isSafeOutboundUrl(url, env);
  if (!urlCheck.ok) {
    return { ok: false, retryable: false, error: `data_hook_url rejected: ${urlCheck.reason}` };
  }

  const body = JSON.stringify(payload);
  const secret = site.data_hook_secret?.trim() || site.api_key;
  const timestamp = String(Math.floor(Date.now() / 1000));
  const sig = await hmacSha256Hex(secret, `${timestamp}.${body}`);

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-MailShell-Timestamp': timestamp,
        'X-MailShell-Signature': `sha256=${sig}`,
      },
      body,
      redirect: 'manual',
      signal: AbortSignal.timeout(5_000),
    });

    if (res.status >= 300 && res.status < 400) {
      return { ok: false, retryable: false, error: `data_hook_url redirect (${res.status}) blocked` };
    }
    if (res.status === 429 || res.status >= 500) {
      return { ok: false, retryable: true, error: `data_hook_url temporary HTTP ${res.status}` };
    }
    if (!res.ok) {
      return { ok: false, retryable: false, error: `data_hook_url HTTP ${res.status}` };
    }

    // Enforce 16 KiB limit via streaming reader before buffering full text
    let rawText = '';
    if (res.body) {
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let totalBytes = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          totalBytes += value.byteLength;
          if (totalBytes > MAX_DATA_HOOK_BYTES) {
            await reader.cancel();
            return { ok: false, retryable: false, error: 'data_hook_url response exceeded 16 KiB limit' };
          }
          rawText += decoder.decode(value, { stream: true });
        }
      }
      rawText += decoder.decode();
    } else {
      rawText = await res.text();
      if (new TextEncoder().encode(rawText).byteLength > MAX_DATA_HOOK_BYTES) {
        return { ok: false, retryable: false, error: 'data_hook_url response exceeded 16 KiB limit' };
      }
    }

    let parsed: DataHookResponsePayload;
    try {
      const rawParsed = JSON.parse(rawText);
      if (!rawParsed || typeof rawParsed !== 'object' || Array.isArray(rawParsed)) {
        return { ok: false, retryable: false, error: 'data_hook_url must return a JSON object' };
      }
      parsed = rawParsed as DataHookResponsePayload;
    } catch {
      return { ok: false, retryable: false, error: 'data_hook_url returned invalid JSON' };
    }

    if (parsed?.skip === true) {
      return { ok: true, skip: true, reason: parsed.reason };
    }

    const safeVars: Record<string, unknown> = {};
    if (parsed?.vars && typeof parsed.vars === 'object' && !Array.isArray(parsed.vars)) {
      for (const [k, v] of Object.entries(parsed.vars)) {
        if (RESERVED_VAR_KEYS.has(k) || k === '__proto__' || k === 'constructor' || k === 'prototype') {
          continue;
        }
        safeVars[k] = v;
      }
    }

    return { ok: true, skip: false, vars: safeVars };
  } catch (err) {
    return {
      ok: false,
      retryable: true,
      error: `data_hook_url network error: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

/**
 * Outbound Push: emit a signed, normalized lifecycle event to a site's `outbound_webhook_url`.
 * Best-effort (never throws so email delivery/tracking is never impacted by host webhook outages).
 */
export async function emitOutboundWebhook(
  site: SiteRow,
  eventType: OutboundWebhookEventType,
  data: Record<string, unknown>,
  env: WorkerEnv
): Promise<{ delivered: boolean; status?: number; error?: string }> {
  const url = site.outbound_webhook_url?.trim();
  if (!url) return { delivered: false };

  const urlCheck = isSafeOutboundUrl(url, env);
  if (!urlCheck.ok) {
    return { delivered: false, error: urlCheck.reason };
  }

  const event: OutboundWebhookEvent = {
    id: createId('whk_evt'),
    event: eventType,
    timestamp: nowIso(),
    site_id: site.id,
    data,
  };

  const body = JSON.stringify(event);
  const secret = site.outbound_webhook_secret?.trim() || site.api_key;
  const timestamp = String(Math.floor(Date.now() / 1000));
  const sig = await hmacSha256Hex(secret, `${timestamp}.${body}`);

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-MailShell-Event': eventType,
        'X-MailShell-Timestamp': timestamp,
        'X-MailShell-Signature': `sha256=${sig}`,
      },
      body,
      redirect: 'manual',
      signal: AbortSignal.timeout(5_000),
    });

    if (res.status >= 300 && res.status < 400) {
      return { delivered: false, status: res.status, error: 'Redirect blocked' };
    }
    return { delivered: res.ok, status: res.status };
  } catch (err) {
    return {
      delivered: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
