import { afterEach, describe, expect, it, vi } from 'vitest';
import { sendWithProvider } from '../../src/worker/providers';
import { createTestEnv } from './helpers/mock-d1';

const sampleMessage = {
  fromEmail: 'hello@acme.example.com',
  fromName: 'Acme SaaS',
  to: 'alice@example.com',
  subject: 'Hello Alice',
  html: '<p>Hello Alice</p>',
  text: 'Hello Alice',
};

describe('email providers', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('cloudflare provider uses Workers EMAIL_SENDER binding when CF_EMAIL_ENABLED=true', async () => {
    const sendSpy = vi.fn().mockResolvedValue(undefined);
    const env = createTestEnv({
      CF_EMAIL_ENABLED: 'true',
      EMAIL_SENDER: { send: sendSpy },
    });

    const result = await sendWithProvider('cloudflare', sampleMessage, {}, env);
    expect(result.ok).toBe(true);
    expect(result.providerType).toBe('cloudflare');
    expect(sendSpy).toHaveBeenCalledTimes(1);
    expect(sendSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        to: 'alice@example.com',
        subject: 'Hello Alice',
      })
    );
  });

  it('cloudflare provider calls Cloudflare Email Sending REST API when accountId & apiToken are provided', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ success: true, result: { id: 'cf_msg_123' } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );
    const env = createTestEnv();

    const result = await sendWithProvider(
      'cloudflare',
      sampleMessage,
      { accountId: 'acc_999', apiToken: 'tok_secret' },
      env
    );

    expect(result.ok).toBe(true);
    expect(result.messageId).toBe('cf_msg_123');
    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.cloudflare.com/client/v4/accounts/acc_999/email/sending/send',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          Authorization: 'Bearer tok_secret',
        }),
      })
    );
    const sentBody = JSON.parse(String(fetchMock.mock.calls[0][1]?.body ?? '{}'));
    expect(sentBody.from).toEqual({ address: 'hello@acme.example.com', name: 'Acme SaaS' });
    expect(sentBody.to).toEqual([{ address: 'alice@example.com' }]);
  });

  it('cloudflare provider falls back to mock locally but NEVER fakes success in production', async () => {
    const devEnv = createTestEnv({ MAILSHELL_ENV: 'development' });
    const devRes = await sendWithProvider('cloudflare', sampleMessage, { fallbackToMock: true }, devEnv);
    expect(devRes.ok).toBe(true);
    expect(devRes.simulated).toBe(true);

    const prodEnv = createTestEnv({ MAILSHELL_ENV: 'production' });
    const prodRes = await sendWithProvider('cloudflare', sampleMessage, { fallbackToMock: true }, prodEnv);
    expect(prodRes.ok).toBe(false);
    expect(prodRes.error).toContain('Cloudflare Email Sending requires');
  });

  it('resend provider sends via Resend API and fails when key missing outside development', async () => {
    const env = createTestEnv({ MAILSHELL_ENV: 'production' });
    const missing = await sendWithProvider('resend', sampleMessage, {}, env);
    expect(missing.ok).toBe(false);
    expect(missing.error).toContain('Resend API key');

    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ id: 're_123' }), { status: 200 })
    );
    const okRes = await sendWithProvider('resend', sampleMessage, { apiKey: 're_test_key' }, env);
    expect(okRes.ok).toBe(true);
    expect(okRes.messageId).toBe('re_123');
    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.resend.com/emails',
      expect.objectContaining({ method: 'POST' })
    );
  });

  it('webhook provider posts JSON with HMAC-SHA256 signature and blocks private/loopback SSRF URLs', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('ok', { status: 200 }));
    const env = createTestEnv();

    const result = await sendWithProvider(
      'webhook',
      sampleMessage,
      { url: 'https://hooks.example.test/mail', secret: 'shh_123' },
      env
    );

    expect(result.ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledWith(
      'https://hooks.example.test/mail',
      expect.objectContaining({
        method: 'POST',
        redirect: 'manual',
        headers: expect.objectContaining({
          'X-MailShell-Timestamp': expect.any(String),
          'X-MailShell-Signature': expect.stringMatching(/^sha256=[a-f0-9]{64}$/),
        }),
      })
    );

    // Block AWS/GCP metadata SSRF
    const ssrf = await sendWithProvider(
      'webhook',
      sampleMessage,
      { url: 'http://169.254.169.254/latest/meta-data/' },
      env
    );
    expect(ssrf.ok).toBe(false);
    expect(ssrf.error).toContain('Blocked');
  });

  it('mock provider supports success and forceFail', async () => {
    const env = createTestEnv();
    const ok = await sendWithProvider('mock', sampleMessage, {}, env);
    expect(ok.ok).toBe(true);
    expect(ok.simulated).toBe(true);

    const fail = await sendWithProvider('mock', sampleMessage, { forceFail: true }, env);
    expect(fail.ok).toBe(false);
  });
});
