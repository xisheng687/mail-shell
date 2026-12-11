import type { ProviderConfig, SmtpProviderConfig, WorkerEnv } from '../../shared/types';
import { isSafeOutboundUrl } from '../security';
import { createId } from '../utils';
import type { EmailMessage, EmailProvider, SendResult } from './types';

/**
 * SMTP provider adapter for Cloudflare Workers.
 * Because Workers cannot open raw SMTP TCP sockets directly without an HTTP relay,
 * configure `provider_config.relayUrl` to bridge to your SMTP server or self-hosted relay.
 */
export const smtpProvider: EmailProvider = {
  type: 'smtp',

  async send(message: EmailMessage, rawConfig: ProviderConfig, env: WorkerEnv): Promise<SendResult> {
    const config = (rawConfig ?? {}) as SmtpProviderConfig;
    const relayUrl = config.relayUrl?.trim();

    if (!relayUrl) {
      if (env.MAILSHELL_ENV === 'development') {
        return {
          ok: true,
          providerType: 'smtp',
          messageId: createId('smtp_mock'),
          simulated: true,
          note: 'SMTP relayUrl not configured; simulated locally in development mode',
        };
      }
      return {
        ok: false,
        providerType: 'smtp',
        error: 'SMTP on Cloudflare Workers requires provider_config.relayUrl (HTTP-to-SMTP relay) or switching to Cloudflare Email Sending / Resend / Webhook',
      };
    }

    const urlCheck = isSafeOutboundUrl(relayUrl, env);
    if (!urlCheck.ok) {
      return {
        ok: false,
        providerType: 'smtp',
        error: `SMTP relayUrl rejected: ${urlCheck.reason}`,
      };
    }

    try {
      const res = await fetch(relayUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        redirect: 'manual',
        signal: AbortSignal.timeout(10_000),
        body: JSON.stringify({
          smtp: {
            host: config.host,
            port: config.port,
            secure: config.secure ?? config.port === 465,
            username: config.username,
            password: config.password || env.SMTP_PASSWORD,
          },
          message: {
            from: message.fromName ? `${message.fromName} <${message.fromEmail}>` : message.fromEmail,
            to: message.to,
            subject: message.subject,
            html: message.html,
            text: message.text ?? '',
            replyTo: message.replyTo ?? config.replyTo,
            ...(message.headers && Object.keys(message.headers).length > 0 ? { headers: message.headers } : {}),
          },
        }),
      });

      if (res.status >= 300 && res.status < 400) {
        return {
          ok: false,
          providerType: 'smtp',
          error: `SMTP relay redirect (${res.status}) blocked for SSRF safety`,
        };
      }

      if (!res.ok) {
        const errText = (await res.text()).slice(0, 200);
        return {
          ok: false,
          providerType: 'smtp',
          error: `SMTP relay ${res.status}: ${errText || res.statusText}`,
        };
      }

      return {
        ok: true,
        providerType: 'smtp',
        messageId: createId('smtp'),
        note: `Delivered via SMTP relay ${relayUrl}`,
      };
    } catch (err) {
      return {
        ok: false,
        providerType: 'smtp',
        error: `SMTP relay network error: ${err instanceof Error ? err.message : String(err)}`,
      };
    }
  },
};
