import type { ProviderConfig, ResendProviderConfig, WorkerEnv } from '../../shared/types';
import { createId } from '../utils';
import type { EmailMessage, EmailProvider, SendResult } from './types';

const ALLOWED_RESEND_ENV_PATTERN = /^RESEND_API_KEY(?:_[A-Z0-9_]+)?$/;

function resolveResendKey(config: ResendProviderConfig, env: WorkerEnv): string | undefined {
  if (config.apiKey?.trim()) return config.apiKey.trim();
  const envName = config.apiKeyEnv?.trim();
  if (envName && ALLOWED_RESEND_ENV_PATTERN.test(envName)) {
    const dynamicVal = (env as unknown as Record<string, unknown>)[envName];
    if (typeof dynamicVal === 'string' && dynamicVal.trim()) {
      return dynamicVal.trim();
    }
  }
  return env.RESEND_API_KEY?.trim() || undefined;
}

export const resendProvider: EmailProvider = {
  type: 'resend',

  async send(message: EmailMessage, rawConfig: ProviderConfig, env: WorkerEnv): Promise<SendResult> {
    const config = (rawConfig ?? {}) as ResendProviderConfig;
    const apiKey = resolveResendKey(config, env);

    if (!apiKey) {
      if (env.MAILSHELL_ENV === 'development') {
        return {
          ok: true,
          providerType: 'resend',
          messageId: createId('resend_mock'),
          simulated: true,
          note: 'RESEND_API_KEY not configured; simulated locally in development mode',
        };
      }
      return {
        ok: false,
        providerType: 'resend',
        error: 'Resend API key not configured (set provider_config.apiKey or RESEND_API_KEY secret)',
      };
    }

    const replyTo = message.replyTo ?? config.replyTo;
    const from = message.fromName ? `${message.fromName} <${message.fromEmail}>` : message.fromEmail;

    try {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from,
          to: [message.to],
          subject: message.subject,
          html: message.html,
          ...(message.text ? { text: message.text } : {}),
          ...(replyTo ? { reply_to: replyTo } : {}),
          ...(message.headers && Object.keys(message.headers).length > 0 ? { headers: message.headers } : {}),
        }),
      });

      const bodyText = await res.text();
      let parsed: { id?: string; message?: string; name?: string } | null = null;
      try {
        parsed = JSON.parse(bodyText);
      } catch {
        // non-JSON
      }

      if (!res.ok) {
        return {
          ok: false,
          providerType: 'resend',
          error: `Resend API ${res.status}: ${parsed?.message ?? (bodyText.slice(0, 200) || res.statusText)}`,
        };
      }

      return {
        ok: true,
        providerType: 'resend',
        messageId: parsed?.id ?? createId('resend'),
        note: 'Delivered via Resend API',
      };
    } catch (err) {
      return {
        ok: false,
        providerType: 'resend',
        error: `Resend network error: ${err instanceof Error ? err.message : String(err)}`,
      };
    }
  },
};
