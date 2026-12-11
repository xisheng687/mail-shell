import type { ProviderConfig, ProviderType, WorkerEnv } from '../../shared/types';
import { cloudflareProvider } from './cloudflare';
import { mockProvider } from './mock';
import { resendProvider } from './resend';
import { smtpProvider } from './smtp';
import type { EmailMessage, EmailProvider, SendResult } from './types';
import { webhookProvider } from './webhook';

export type { EmailMessage, EmailProvider, SendResult } from './types';

const registry = new Map<ProviderType, EmailProvider>([
  ['cloudflare', cloudflareProvider],
  ['resend', resendProvider],
  ['webhook', webhookProvider],
  ['smtp', smtpProvider],
  ['mock', mockProvider],
]);

/** Register or override a provider implementation in the pluggable registry. */
export function registerProvider(provider: EmailProvider): void {
  registry.set(provider.type, provider);
}

/** Look up a registered provider by type. */
export function getProvider(type: ProviderType): EmailProvider {
  return registry.get(type) ?? mockProvider;
}

/** Send an email using the specified provider type and configuration. */
export async function sendWithProvider(
  providerType: ProviderType,
  message: EmailMessage,
  config: ProviderConfig,
  env: WorkerEnv
): Promise<SendResult> {
  const provider = getProvider(providerType);
  return provider.send(message, config, env);
}
