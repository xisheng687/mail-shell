import type { ProviderConfig, ProviderType, WorkerEnv } from '../../shared/types';

export interface EmailMessage {
  fromEmail: string;
  fromName: string;
  to: string;
  subject: string;
  html: string;
  text?: string;
  replyTo?: string;
  headers?: Record<string, string>;
  metadata?: Record<string, string>;
}

export interface SendResult {
  ok: boolean;
  providerType: ProviderType;
  messageId?: string;
  simulated?: boolean;
  note?: string;
  error?: string;
}

/**
 * Decoupled email delivery provider interface.
 * Implement this interface and register via `registerProvider()` to add custom providers.
 */
export interface EmailProvider {
  readonly type: ProviderType;
  send(message: EmailMessage, config: ProviderConfig, env: WorkerEnv): Promise<SendResult>;
}
