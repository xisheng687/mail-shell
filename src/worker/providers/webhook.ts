import type { ProviderConfig, WebhookProviderConfig, WorkerEnv } from '../../shared/types';
import { hmacSha256Hex, isSafeOutboundUrl } from '../security';
import { createId } from '../utils';
import type { EmailMessage, EmailProvider, SendResult } from './types';

export const webhookProvider: EmailProvider = {
  type: 'webhook',

  async send(message: EmailMessage, rawConfig: ProviderConfig, env: WorkerEnv): Promise<SendResult> {
    const config = (rawConfig ?? {}) as WebhookProviderConfig;
    const url = config.url?.trim();

    if (!url) {
      return {
        ok: false,
        providerType: 'webhook',
        error: 'Webhook provider requires a valid http(s) URL in provider_config.url',
      };
    }

    const urlCheck = isSafeOutboundUrl(url, env);
    if (!urlCheck.ok) {
      return {
        ok: false,
        providerType: 'webhook',
        error: `Webhook URL rejected: ${urlCheck.reason}`,
      };
    }

    const payloadBody = JSON.stringify({
      from: {
        email: message.fromEmail,
        name: message.fromName,
      },
      to: message.to,
      subject: message.subject,
      html: message.html,
      text: message.text ?? '',
      reply_to: message.replyTo,
      headers: message.headers ?? {},
      metadata: message.metadata ?? {},
    });

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...(config.headers ?? {}),
    };
    if (config.secret) {
      const timestamp = String(Math.floor(Date.now() / 1000));
      const signature = await hmacSha256Hex(config.secret, `${timestamp}.${payloadBody}`);
      headers['X-MailShell-Timestamp'] = timestamp;
      headers['X-MailShell-Signature'] = `sha256=${signature}`;
    }

    try {
      const res = await fetch(url, {
        method: 'POST',
        headers,
        body: payloadBody,
        redirect: 'manual',
        signal: AbortSignal.timeout(10_000),
      });

      if (res.status >= 300 && res.status < 400) {
        return {
          ok: false,
          providerType: 'webhook',
          error: `Webhook redirect (${res.status}) blocked for SSRF safety`,
        };
      }

      if (!res.ok) {
        const errText = (await res.text()).slice(0, 200);
        return {
          ok: false,
          providerType: 'webhook',
          error: `Webhook ${res.status}: ${errText || res.statusText}`,
        };
      }

      return {
        ok: true,
        providerType: 'webhook',
        messageId: createId('whk'),
        note: `Dispatched to webhook ${url}`,
      };
    } catch (err) {
      return {
        ok: false,
        providerType: 'webhook',
        error: `Webhook network error: ${err instanceof Error ? err.message : String(err)}`,
      };
    }
  },
};
