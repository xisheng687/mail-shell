import type { CloudflareProviderConfig, ProviderConfig, WorkerEnv } from '../../shared/types';
import { createId } from '../utils';
import type { EmailMessage, EmailProvider, SendResult } from './types';

/**
 * First-class Cloudflare Email Sending provider.
 *
 * Delivery priority:
 * 1. Native Workers `EMAIL_SENDER` binding (when `CF_EMAIL_ENABLED === 'true'` and binding is present)
 * 2. Cloudflare Email Sending REST API (`POST /accounts/{account_id}/email/sending/send`)
 * 3. Local-only mock fallback when `MAILSHELL_ENV !== 'production'` and (`fallbackToMock === true` or `development`)
 *    — NEVER silently fakes success in production!
 */
export const cloudflareProvider: EmailProvider = {
  type: 'cloudflare',

  async send(message: EmailMessage, rawConfig: ProviderConfig, env: WorkerEnv): Promise<SendResult> {
    const config = (rawConfig ?? {}) as CloudflareProviderConfig;
    const replyTo = message.replyTo ?? config.replyTo;
    const cleanName = message.fromName.replace(/[\r\n"]/g, '').trim();

    // 1. Workers send_email binding
    if (env.CF_EMAIL_ENABLED === 'true' && env.EMAIL_SENDER) {
      try {
        await env.EMAIL_SENDER.send({
          from: {
            address: message.fromEmail,
            ...(cleanName ? { name: cleanName } : {}),
          },
          to: message.to,
          subject: message.subject,
          html: message.html,
          text: message.text ?? '',
          ...(replyTo ? { replyTo } : {}),
          ...(message.headers && Object.keys(message.headers).length > 0 ? { headers: message.headers } : {}),
        });
        return {
          ok: true,
          providerType: 'cloudflare',
          messageId: createId('cf_bind'),
          note: 'Delivered via Cloudflare Workers EMAIL_SENDER binding',
        };
      } catch (err) {
        return {
          ok: false,
          providerType: 'cloudflare',
          error: `Cloudflare EMAIL_SENDER binding failed: ${err instanceof Error ? err.message : String(err)}`,
        };
      }
    }

    // 2. Cloudflare Email Sending REST API (official { address, name } format)
    const accountId = config.accountId?.trim() || env.CF_ACCOUNT_ID?.trim();
    const apiToken = config.apiToken?.trim() || env.CF_API_TOKEN?.trim();

    if (accountId && apiToken) {
      const endpoint = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/email/sending/send`;
      const payload: Record<string, unknown> = {
        from: {
          address: message.fromEmail,
          ...(cleanName ? { name: cleanName } : {}),
        },
        to: [{ address: message.to }],
        subject: message.subject,
        html: message.html,
        ...(message.text ? { text: message.text } : {}),
        ...(replyTo ? { reply_to: { address: replyTo } } : {}),
        ...(message.headers && Object.keys(message.headers).length > 0 ? { headers: message.headers } : {}),
      };

      try {
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${apiToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(payload),
        });

        const bodyText = await res.text();
        let parsed: {
          success?: boolean;
          result?: { id?: string; message_id?: string };
          errors?: Array<{ message?: string }>;
        } | null = null;
        try {
          parsed = JSON.parse(bodyText);
        } catch {
          // non-JSON response
        }

        if (!res.ok || (parsed && parsed.success === false)) {
          const errDetail =
            parsed?.errors?.map((e) => e.message).filter(Boolean).join('; ') || bodyText.slice(0, 200);
          return {
            ok: false,
            providerType: 'cloudflare',
            error: `Cloudflare Email Sending API ${res.status}: ${errDetail || res.statusText}`,
          };
        }

        return {
          ok: true,
          providerType: 'cloudflare',
          messageId: parsed?.result?.id ?? parsed?.result?.message_id ?? createId('cf_api'),
          note: 'Delivered via Cloudflare Email Sending REST API',
        };
      } catch (err) {
        return {
          ok: false,
          providerType: 'cloudflare',
          error: `Cloudflare Email Sending network error: ${err instanceof Error ? err.message : String(err)}`,
        };
      }
    }

    // 3. Local dev / test fallback ONLY — never silently fake success in production
    const isProd = env.MAILSHELL_ENV === 'production';
    const allowFallback = !isProd && (config.fallbackToMock === true || env.MAILSHELL_ENV === 'development');
    if (allowFallback) {
      return {
        ok: true,
        providerType: 'cloudflare',
        messageId: createId('cf_mock'),
        simulated: true,
        note: 'Cloudflare credentials not configured; simulated locally via fallbackToMock',
      };
    }

    return {
      ok: false,
      providerType: 'cloudflare',
      error:
        'Cloudflare Email Sending requires accountId + apiToken (or CF_ACCOUNT_ID/CF_API_TOKEN env vars or EMAIL_SENDER binding)',
    };
  },
};
