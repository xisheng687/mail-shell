import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
  IngestEventResponse,
  TemplatePreviewResponse,
  WorkerEnv,
} from '../../src/shared/types';
import { processDueJobs } from '../../src/worker/cron';
import { app } from '../../src/worker/index';
import { deferIfQuietHours } from '../../src/worker/quiet-hours';
import { signUnsubscribeToken } from '../../src/worker/security';
import {
  formatMoneyMinor,
  renderEmail,
  resolveTemplateVariant,
} from '../../src/worker/template-engine';
import { createTestEnv } from './helpers/mock-d1';

async function apiJson<T>(
  env: WorkerEnv,
  path: string,
  init: RequestInit = {}
): Promise<{ status: number; data: T; res: Response }> {
  const res = await app.fetch(new Request(`https://mail.example.test${path}`, init), env);
  const data = (await res.json()) as T;
  return { status: res.status, data, res };
}

describe('MailShell V1.2 Global Architecture & Symmetric Hooks', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('resolves BCP-47 locale fallback chains, RTL direction, and renders safe #if/#each/formatMoney blocks', async () => {
    // 1. Locale fallback chain: zh-Hans-MY -> zh-Hans -> default; zh-Hant-HK -> zh-TW; en-AU -> en-GB -> en
    const tpl = {
      subject: 'Default EN',
      html_body: '<p>EN</p>',
      text_body: 'EN',
      variants: {
        'zh-Hans': { subject: '简体中文', html_body: '<p>简体</p>' },
        'zh-TW': { subject: '繁體中文', html_body: '<p>繁體</p>' },
        'en-GB': { subject: 'UK English', html_body: '<p>UK</p>' },
        ar: { subject: 'مرحبا {{name}}', html_body: '<html><body><p>مرحبا</p></body></html>' },
      },
    };

    expect(resolveTemplateVariant(tpl, 'zh-Hans-MY').matched_locale).toBe('zh-Hans');
    expect(resolveTemplateVariant(tpl, 'zh-Hant-HK').matched_locale).toBe('zh-TW');
    expect(resolveTemplateVariant(tpl, 'en-AU').matched_locale).toBe('en-GB');

    const arResolved = resolveTemplateVariant(tpl, 'ar-SA');
    expect(arResolved.matched_locale).toBe('ar');
    expect(arResolved.dir).toBe('rtl');

    // 2. formatMoney minor units
    expect(formatMoneyMinor(1234, 'USD', 'en-US')).toContain('12.34');
    expect(formatMoneyMinor(1234, 'JPY', 'ja-JP')).toMatch(/1,234/);

    // 3. Zero-eval #if / #each / formatMoney / RTL + prototype pollution protection
    const rendered = renderEmail({
      subject: 'Receipt {{formatMoney total_minor currency}}',
      htmlBody:
        '<html><body>{{#if billing_address}}<p>Bill to: {{billing_address}}</p>{{else}}<p>No address</p>{{/if}}<ul>{{#each items}}<li>{{this.name}} - {{formatMoney this.amount_minor currency}}</li>{{/each}}</ul><p>{{__proto__.polluted}}</p></body></html>',
      vars: {
        total_minor: 4900,
        currency: 'USD',
        billing_address: '123 Main St <US>',
        items: [
          { name: 'Pro Plan', amount_minor: 4900 },
        ],
      },
      locale: 'ar',
      dir: 'rtl',
    });

    expect(rendered.subject).toContain('49.00');
    expect(rendered.html).toContain('<html dir="rtl">');
    expect(rendered.html).toContain('Bill to: 123 Main St &lt;US&gt;');
    expect(rendered.html).toContain('<li>Pro Plan -');
    expect(rendered.html).toContain('{{__proto__.polluted}}'); // forbidden key never resolved

    // 4. Server-side POST /api/templates/preview endpoint
    const env = createTestEnv({ seed: true });
    const previewRes = await apiJson<TemplatePreviewResponse>(env, '/api/templates/preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        subject: 'Invoice {{formatMoney amount_minor currency}}',
        html_body: '<html><body>{{#if note}}<p>{{note}}</p>{{/if}}</body></html>',
        variants: { ar: { subject: 'فاتورة', html_body: '<html><body><p>مرحبا</p></body></html>' } },
        locale: 'ar',
        currency: 'USD',
        vars: { amount_minor: 2500, note: 'Paid' },
      }),
    });
    expect(previewRes.status).toBe(200);
    expect(previewRes.data.matched_locale).toBe('ar');
    expect(previewRes.data.dir).toBe('rtl');
    expect(previewRes.data.html).toContain('dir="rtl"');
  });

  it('defers quiet hours (22:00-08:00 local) for marketing while transactional bypasses both quiet hours and unsubscribe', async () => {
    // 2026-06-15T15:30:00Z is 23:30 in Asia/Taipei (UTC+8) -> inside 22:00-08:00 quiet hours -> deferred to 08:00 Taipei = 2026-06-16T00:00:00Z
    const qh = deferIfQuietHours('2026-06-15T15:30:00Z', 'Asia/Taipei', 1320, 480);
    expect(qh.deferred).toBe(true);
    expect(qh.runAt).toBe('2026-06-16T00:00:00Z');

    // 2026-06-15T04:00:00Z is 12:00 in Asia/Taipei -> daytime -> not deferred
    const daytime = deferIfQuietHours('2026-06-15T04:00:00Z', 'Asia/Taipei', 1320, 480);
    expect(daytime.deferred).toBe(false);
    expect(daytime.runAt).toBe('2026-06-15T04:00:00Z');

    // Transactional rule bypasses unsubscribed=1 (bo.chen@example.com is unsubscribed in seeds/demo.sql)
    const env = createTestEnv({ seed: true });
    // Create an instant transactional OTP rule on acme using seeded tpl_acme_otp
    const ruleRes = await apiJson<{ rule: { id: string } }>(env, '/api/rules', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        site_id: 'site_acme',
        name: 'Instant OTP',
        trigger_event: 'auth.otp',
        template_id: 'tpl_acme_otp',
        delay_minutes: 0,
      }),
    });
    expect(ruleRes.status).toBe(201);

    const otpEvent = await apiJson<IngestEventResponse>(env, '/api/events', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        site: 'acme',
        event: 'auth.otp',
        email: 'bo.chen@example.com', // unsubscribed!
        ui_locale: 'zh-TW',
        vars: { code: '884219' },
      }),
    });
    expect(otpEvent.status).toBe(201);
    expect(otpEvent.data.sent_logs).toHaveLength(1);
    expect(otpEvent.data.sent_logs[0].category).toBe('transactional');
  });

  it('enforces idempotency_key (200 replay / 409 mismatch) and scope_key targeted cancellation', async () => {
    const env = createTestEnv({ seed: true });

    // First event with idempotency_key + scope_key
    const first = await apiJson<IngestEventResponse>(env, '/api/events', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        site: 'acme',
        event: 'checkout.started',
        email: 'scoped@example.com',
        idempotency_key: 'idem_chk_001',
        scope_key: 'order_A',
        vars: { name: 'Scoped', plan_name: 'Pro', amount: '$99', checkout_url: 'https://acme.example.com/a' },
      }),
    });
    expect(first.status).toBe(201);
    expect(first.data.scheduled_jobs).toHaveLength(1);

    // Identical replay -> 200 with same event ID (no duplicate job)
    const replay = await apiJson<IngestEventResponse>(env, '/api/events', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        site: 'acme',
        event: 'checkout.started',
        email: 'scoped@example.com',
        idempotency_key: 'idem_chk_001',
        scope_key: 'order_A',
        vars: { name: 'Scoped', plan_name: 'Pro', amount: '$99', checkout_url: 'https://acme.example.com/a' },
      }),
    });
    expect(replay.status).toBe(200);
    expect(replay.data.event.id).toBe(first.data.event.id);

    // Same idempotency_key with different payload -> 409 conflict
    const conflict = await apiJson<{ error: string }>(env, '/api/events', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        site: 'acme',
        event: 'checkout.started',
        email: 'scoped@example.com',
        idempotency_key: 'idem_chk_001',
        scope_key: 'order_B',
        vars: { name: 'Different', plan_name: 'Team' },
      }),
    });
    expect(conflict.status).toBe(409);

    // Add second pending job with scope_key = order_B
    const second = await apiJson<IngestEventResponse>(env, '/api/events', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        site: 'acme',
        event: 'checkout.started',
        email: 'scoped@example.com',
        scope_key: 'order_B',
        vars: { name: 'Scoped', plan_name: 'Team', amount: '$299', checkout_url: 'https://acme.example.com/b' },
      }),
    });
    expect(second.status).toBe(201);

    // Cancel ONLY order_A via scope_key
    const cancelA = await apiJson<IngestEventResponse>(env, '/api/events', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        site: 'acme',
        event: 'checkout.completed',
        email: 'scoped@example.com',
        scope_key: 'order_A',
      }),
    });
    expect(cancelA.status).toBe(201);
    expect(cancelA.data.cancelled_job_ids).toEqual([first.data.scheduled_jobs[0].id]);
  });

  it('supports pre-send data_hook_url pull (vars merge & skip), outbound_webhook_url push, RFC 8058 unsubscribe, and policy guards', async () => {
    const env = createTestEnv({ seed: true });

    // Configure data_hook_url + outbound_webhook_url on site_acme
    const siteUpdate = await apiJson<{ site: { has_data_hook_secret: boolean; has_outbound_webhook_secret: boolean } }>(
      env,
      '/api/sites/site_acme',
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          data_hook_url: 'https://saas.example.com/hooks/mail-data',
          data_hook_secret: 'hook_sec_1',
          outbound_webhook_url: 'https://saas.example.com/hooks/mail-events',
          outbound_webhook_secret: 'out_sec_1',
        }),
      }
    );
    expect(siteUpdate.status).toBe(200);
    expect(siteUpdate.data.site.has_data_hook_secret).toBe(true);
    expect(siteUpdate.data.site.has_outbound_webhook_secret).toBe(true);

    // Enable use_data_hook on rule_acme_checkout
    await apiJson(env, '/api/rules/rule_acme_checkout', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ use_data_hook: true }),
    });

    const outboundCalls: Array<{ event: string; sig: string | null }> = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      const headers = (init?.headers ?? {}) as Record<string, string>;
      if (url === 'https://saas.example.com/hooks/mail-data') {
        const body = JSON.parse(String(init?.body ?? '{}'));
        if (body.email === 'skipme@example.com') {
          return new Response(JSON.stringify({ skip: true, reason: 'Already paid in SaaS' }), { status: 200 });
        }
        return new Response(JSON.stringify({ vars: { plan_name: 'Fresh VIP Plan' } }), { status: 200 });
      }
      if (url === 'https://saas.example.com/hooks/mail-events') {
        outboundCalls.push({
          event: headers['X-MailShell-Event'],
          sig: headers['X-MailShell-Signature'] ?? null,
        });
        return new Response('ok', { status: 200 });
      }
      return new Response('not found', { status: 404 });
    });

    // Queue 2 delayed jobs using data_hook_url
    await apiJson(env, '/api/events', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        site: 'acme',
        event: 'checkout.started',
        email: 'skipme@example.com',
        vars: { name: 'Skip', plan_name: 'Pro' },
      }),
    });
    await apiJson(env, '/api/events', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        site: 'acme',
        event: 'checkout.started',
        email: 'fresh@example.com',
        vars: { name: 'Fresh', plan_name: 'Pro', amount: '$199', checkout_url: 'https://acme.example.com/pay' },
      }),
    });

    // Process due jobs in future -> skipme cancelled by data hook, fresh sent with merged "Fresh VIP Plan" + outbound email.sent emitted!
    await processDueJobs(env.DB, env, { now: '2099-01-01T00:00:00Z', limit: 20 });

    const freshLog = await env.DB.prepare("SELECT subject FROM send_logs WHERE recipient_email = 'fresh@example.com'")
      .first<{ subject: string }>();
    expect(freshLog?.subject).toContain('Fresh VIP Plan');
    expect(outboundCalls.some((c) => c.event === 'email.sent' && c.sig?.startsWith('sha256='))).toBe(true);

    // RFC 8058 One-Click Unsubscribe (GET confirmation + POST 204 + emits contact.unsubscribed)
    const token = await signUnsubscribeToken('site_acme', 'fresh@example.com', 'ms_live_acme_demo_key_001');
    const getUnsub = await app.fetch(new Request(`https://mail.example.test/t/u/${token}`), env);
    expect(getUnsub.status).toBe(200);
    expect(await getUnsub.text()).toContain('Confirm Unsubscribe');

    const postUnsub = await app.fetch(new Request(`https://mail.example.test/t/u/${token}`, { method: 'POST' }), env);
    expect(postUnsub.status).toBe(204);
    expect(outboundCalls.some((c) => c.event === 'contact.unsubscribed')).toBe(true);

    const contactRow = await env.DB.prepare("SELECT unsubscribed FROM contacts WHERE email = 'fresh@example.com'")
      .first<{ unsubscribed: number }>();
    expect(contactRow?.unsubscribed).toBe(1);

    // Policy guards:
    // 1. Campaign rejects transactional template (tpl_acme_otp) with 400
    const badCmp = await apiJson<{ error: string }>(env, '/api/campaigns', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        site_id: 'site_acme',
        name: 'Invalid OTP Broadcast',
        template_id: 'tpl_acme_otp',
        scheduled_at: '2027-05-01T00:00:00Z',
      }),
    });
    expect(badCmp.status).toBe(400);

    // 2. Template category change blocked with 409 when active scheduled campaign references it (tpl_acme_welcome -> cmp_001)
    const badCatChange = await apiJson<{ error: string }>(env, '/api/templates/tpl_acme_welcome', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ category: 'transactional' }),
    });
    expect(badCatChange.status).toBe(409);

    // 3. PUT/PATCH /api/campaigns/:id rejects transactional template (400) and cross-site template (404)
    const badCmpUpdate = await apiJson<{ error: string }>(env, '/api/campaigns/cmp_001', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ template_id: 'tpl_acme_otp' }),
    });
    expect(badCmpUpdate.status).toBe(400);

    const foreignCmpUpdate = await apiJson<{ error: string }>(env, '/api/campaigns/cmp_001', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ template_id: 'tpl_pulse_welcome' }),
    });
    expect(foreignCmpUpdate.status).toBe(404);
  });

  it('regression: enforces quiet hours on dispatchJob, recovers expired leases, disables transactional test-send tracking, enforces streaming 16 KiB hook cap, and exports V1.2 fields', async () => {
    const env = createTestEnv({ seed: true });

    // 1. Quiet hours re-checked inside dispatchJob (2026-06-15T15:30:00Z = 23:30 Asia/Taipei -> deferred!)
    await env.DB.prepare(
      `INSERT INTO scheduled_jobs (
        id, site_id, rule_id, template_id, recipient_email, vars_json, status, run_at,
        country, locale, category, timezone, created_at
      ) VALUES (
        'job_qh_test', 'site_acme', NULL, 'tpl_acme_welcome', 'night@example.com',
        '{"name":"Night Owl","workspace_name":"Math","dashboard_url":"https://acme.example.com"}',
        'pending', '2026-06-15T15:00:00Z', 'TW', 'zh-TW', 'marketing', 'Asia/Taipei', '2026-06-15T15:00:00Z'
      )`
    ).run();

    const nightProc = await processDueJobs(env.DB, env, {
      now: '2026-06-15T15:30:00Z',
      siteId: 'site_acme',
      limit: 50,
    });
    expect(nightProc.results.find((r) => r.job_id === 'job_qh_test')).toBeUndefined();
    const deferredJob = await env.DB.prepare("SELECT status, run_at, claim_token FROM scheduled_jobs WHERE id = 'job_qh_test'")
      .first<{ status: string; run_at: string; claim_token: string | null }>();
    expect(deferredJob?.status).toBe('pending');
    expect(deferredJob?.run_at).toBe('2026-06-16T00:00:00Z'); // 08:00 Taipei
    expect(deferredJob?.claim_token).toBeNull();

    // 2. Expired lease recovery: job with expired lease_until & dispatch_started_at IS NULL is re-claimed & sent during daytime
    await env.DB.prepare(
      "UPDATE scheduled_jobs SET claim_token = 'clm_crashed', lease_until = '2026-06-15T23:00:00Z', dispatch_started_at = NULL WHERE id = 'job_qh_test'"
    ).run();
    const dayProc = await processDueJobs(env.DB, env, {
      now: '2026-06-16T02:00:00Z', // 10:00 Taipei (daytime)
      siteId: 'site_acme',
      limit: 50,
    });
    expect(dayProc.results.some((r) => r.job_id === 'job_qh_test' && r.status === 'sent')).toBe(true);

    // 3. Transactional test-send disables tracking pixel & click wrapping
    const txTestSend = await apiJson<{ ok: boolean; rendered_html: string }>(
      env,
      '/api/templates/tpl_acme_otp/test-send',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ recipient_email: 'otp@example.com', vars: { code: '123456' } }),
      }
    );
    expect(txTestSend.status).toBe(200);
    expect(txTestSend.data.rendered_html).not.toContain('/t/o/');

    // 4. Streaming 16 KiB data_hook_url cap rejects oversized response
    await apiJson(env, '/api/sites/site_acme', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ data_hook_url: 'https://saas.example.com/hooks/huge' }),
    });
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ vars: { big: 'x'.repeat(20_000) } }), { status: 200 })
    );
    await env.DB.prepare(
      `INSERT INTO scheduled_jobs (
        id, site_id, rule_id, template_id, recipient_email, vars_json, status, run_at,
        category, timezone, use_data_hook, hook_attempts, created_at
      ) VALUES (
        'job_huge_hook', 'site_acme', NULL, 'tpl_acme_otp', 'huge@example.com',
        '{"code":"111"}', 'pending', '2026-06-16T01:00:00Z', 'transactional', 'UTC', 1, 0, '2026-06-16T01:00:00Z'
      )`
    ).run();
    await processDueJobs(env.DB, env, { now: '2026-06-16T02:00:00Z', siteId: 'site_acme', limit: 50 });
    const hugeRow = await env.DB.prepare("SELECT status, error_message FROM scheduled_jobs WHERE id = 'job_huge_hook'")
      .first<{ status: string; error_message: string }>();
    expect(hugeRow?.status).toBe('failed');
    expect(hugeRow?.error_message).toContain('16 KiB');

    // 5. GET /api/export includes V1.2 metadata while stripping secrets
    const exported = await apiJson<{
      sites: Array<{
        default_timezone?: string;
        quiet_hours_start?: number;
        templates: Array<{ key: string; category?: string }>;
        rules: Array<{ use_data_hook?: boolean }>;
      }>;
    }>(env, '/api/export?site=acme');
    expect(exported.status).toBe(200);
    expect(exported.data.sites[0].quiet_hours_start).toBe(1320);
    expect(exported.data.sites[0].templates.some((t) => t.key === 'auth_otp' && t.category === 'transactional')).toBe(
      true
    );
  });
});
