/**
 * MailShell Zero-Dependency Client SDK (V1.2)
 * Works in Cloudflare Workers (ctx.waitUntil), Next.js, Node 18+, and Deno.
 */

export interface MailShellClientConfig {
  /** Base URL of your MailShell deployment, e.g. "https://mail.example.com" */
  baseUrl: string;
  /** Site API key (sent as X-API-Key) */
  apiKey: string;
  /** Optional site slug (fallback if not inferred solely from API key) */
  site?: string;
  /** Optional custom fetch implementation */
  fetchImpl?: typeof fetch;
}

export interface TrackOptions {
  /** Recipient UI locale (BCP-47), e.g. "zh-Hans-MY", "zh-Hant-HK", "en" */
  ui_locale?: string;
  /** Alias for ui_locale */
  locale?: string;
  /** ISO-3166 alpha-2 country code (pricing/tax/promo anchor), e.g. "TW", "MY", "US" */
  country?: string;
  /** ISO-4217 currency code, e.g. "USD", "MYR", "TWD", "HKD" */
  currency?: string;
  /** IANA timezone for quiet-hours scheduling, e.g. "America/Los_Angeles", "Asia/Taipei" */
  timezone?: string;
  /** Optional display name for contact upsert */
  name?: string;
  /** Optional scope key for targeted cancellation (e.g. order_id or subscription_id) */
  scope_key?: string;
  /** Optional idempotency key to deduplicate retries safely */
  idempotency_key?: string;
  /** Optional contact trait attributes to merge into contacts.traits_json */
  traits?: Record<string, unknown>;
  /** Set false to queue 0-delay rules instead of dispatching immediately */
  processImmediate?: boolean;
}

export function createMailShellClient(config: MailShellClientConfig) {
  const endpoint = `${config.baseUrl.replace(/\/+$/, '')}/api/events`;
  const doFetch = config.fetchImpl ?? fetch;

  return {
    /** Emit a decoupled lifecycle or feature-usage event to MailShell (safe for ctx.waitUntil). */
    async track(
      event: string,
      email: string,
      vars: Record<string, unknown> = {},
      options: TrackOptions = {},
    ): Promise<Response | null> {
      const uiLocale = options.ui_locale ?? options.locale;
      const payload = {
        ...(config.site ? { site: config.site } : {}),
        event,
        email,
        ...(uiLocale ? { ui_locale: uiLocale } : {}),
        ...(options.country ? { country: options.country } : {}),
        ...(options.currency ? { currency: options.currency } : {}),
        ...(options.timezone ? { timezone: options.timezone } : {}),
        ...(options.scope_key ? { scope_key: options.scope_key } : {}),
        ...(options.idempotency_key ? { idempotency_key: options.idempotency_key } : {}),
        ...(options.traits ? { traits: options.traits } : {}),
        vars: {
          ...vars,
          ...(options.name ? { name: options.name } : {}),
        },
        ...(options.processImmediate === false ? { process_immediate: false } : {}),
      };
      try {
        return await doFetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-API-Key': config.apiKey },
          body: JSON.stringify(payload),
        });
      } catch {
        return null;
      }
    },
  };
}
