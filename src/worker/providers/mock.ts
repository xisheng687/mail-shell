import type { MockProviderConfig, ProviderConfig, WorkerEnv } from '../../shared/types';
import { createId } from '../utils';
import type { EmailMessage, EmailProvider, SendResult } from './types';

export const mockProvider: EmailProvider = {
  type: 'mock',

  async send(message: EmailMessage, rawConfig: ProviderConfig, _env: WorkerEnv): Promise<SendResult> {
    const config = (rawConfig ?? {}) as MockProviderConfig;

    if (config.simulateDelayMs && config.simulateDelayMs > 0) {
      const delay = Math.min(config.simulateDelayMs, 500);
      await new Promise((resolve) => setTimeout(resolve, delay));
    }

    if (config.forceFail) {
      return {
        ok: false,
        providerType: 'mock',
        simulated: true,
        error: 'Mock provider configured with forceFail=true',
      };
    }

    return {
      ok: true,
      providerType: 'mock',
      messageId: createId('mock'),
      simulated: true,
      note: `Delivered to ${message.to} via local mock provider`,
    };
  },
};
