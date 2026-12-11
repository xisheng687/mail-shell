import { describe, expect, it } from 'vitest';
import type {
  CampaignListResponse,
  CampaignResponse,
  ContactListResponse,
  ContactResponse,
  IngestEventResponse,
  OverviewResponse,
  SendTestEmailResponse,
  TemplateListResponse,
  WorkerEnv,
} from '../../src/shared/types';
import { evaluateConditions } from '../../src/worker/conditions';
import { processDueCampaigns } from '../../src/worker/cron';
import { app } from '../../src/worker/index';
import { resolveTemplateVariant } from '../../src/worker/template-engine';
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

describe('MailShell V1.1 features', () => {
  it('evaluates all 7 condition operators accurately', () => {
    const ctx = {
      country: 'TW',
      has_workspace: false,
      plan: 'pro_annual',
      members_count: 28,
      tags: ['beta', 'vip'],
      bio: 'Taiwan SaaS founder',
    };

    expect(evaluateConditions([{ field: 'country', op: 'eq', value: 'tw' }], ctx)).toBe(true);
    expect(evaluateConditions([{ field: 'country', op: 'neq', value: 'US' }], ctx)).toBe(true);
    expect(evaluateConditions([{ field: 'has_workspace', op: 'eq', value: 'false' }], ctx)).toBe(true);
    expect(evaluateConditions([{ field: 'country', op: 'in', value: ['TW', 'HK'] }], ctx)).toBe(true);
    expect(evaluateConditions([{ field: 'country', op: 'in', value: 'TW,HK' }], ctx)).toBe(true);
    expect(evaluateConditions([{ field: 'country', op: 'in', value: ['US', 'JP'] }], ctx)).toBe(false);
    expect(evaluateConditions([{ field: 'bio', op: 'contains', value: 'founder' }], ctx)).toBe(true);
    expect(evaluateConditions([{ field: 'tags', op: 'contains', value: 'vip' }], ctx)).toBe(true);
    expect(evaluateConditions([{ field: 'members_count', op: 'gt', value: 20 }], ctx)).toBe(true);
    expect(evaluateConditions([{ field: 'members_count', op: 'lt', value: 20 }], ctx)).toBe(false);
    expect(evaluateConditions([{ field: 'plan', op: 'exists', value: true }], ctx)).toBe(true);
    expect(evaluateConditions([{ field: 'missing_field', op: 'exists', value: false }], ctx)).toBe(true);
    expect(evaluateConditions([{ field: 'missing_field', op: 'exists', value: true }], ctx)).toBe(false);
  });

  it('resolves multi-locale template variants (exact -> language prefix -> default)', () => {
    const template = {
      subject: 'Default EN Subject',
      html_body: '<p>Default EN</p>',
      text_body: 'Default EN',
      variants: {
        'zh-TW': { subject: '繁體中文主旨', html_body: '<p>繁體中文</p>' },
        ja: { subject: '日本語件名', html_body: '<p>日本語</p>', text_body: '日本語' },
      },
    };

    const exact = resolveTemplateVariant(template, 'zh-TW');
    expect(exact.subject).toBe('繁體中文主旨');
    expect(exact.matched_locale).toBe('zh-TW');

    const prefix = resolveTemplateVariant(template, 'ja-JP');
    expect(prefix.subject).toBe('日本語件名');
    expect(prefix.matched_locale).toBe('ja');

    const fallback = resolveTemplateVariant(template, 'fr-FR');
    expect(fallback.subject).toBe('Default EN Subject');
    expect(fallback.matched_locale).toBeNull();
  });

  it('evaluates rule conditions, auto-upserts contacts, captures CF-IPCountry, resolves locale variant, and skips unsubscribed contacts', async () => {
    const env = createTestEnv({ seed: true });
    await env.DB.prepare("UPDATE sites SET quiet_hours_start = 0, quiet_hours_end = 0 WHERE id = 'site_acme'").run();

    // 1. Trigger user.signup for TW user with has_workspace=false -> matches BOTH rule_acme_welcome AND rule_acme_day3 (conditions: country in [TW,HK] & has_workspace=false)
    const twSignup = await apiJson<IngestEventResponse>(env, '/api/events', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'CF-IPCountry': 'TW',
      },
      body: JSON.stringify({
        site: 'acme',
        event: 'user.signup',
        email: 'taipei.user@example.com',
        vars: {
          name: '林小明',
          locale: 'zh-TW',
          workspace_name: '團隊協作',
          dashboard_url: 'https://acme.example.com/tw',
          has_workspace: 'false',
        },
      }),
    });

    expect(twSignup.status).toBe(201);
    expect(twSignup.data.scheduled_jobs).toHaveLength(2);
    expect(twSignup.data.sent_logs).toHaveLength(1);
    // Resolved zh-TW variant subject!
    expect(twSignup.data.sent_logs[0].subject).toContain('歡迎加入 Acme SaaS，林小明');
    expect(twSignup.data.sent_logs[0].country).toBe('TW');
    expect(twSignup.data.sent_logs[0].locale).toBe('zh-TW');

    // Verify contact was auto-upserted
    const contactsRes = await apiJson<ContactListResponse>(
      env,
      '/api/contacts?site=acme&q=taipei.user@example.com'
    );
    expect(contactsRes.status).toBe(200);
    expect(contactsRes.data.contacts).toHaveLength(1);
    expect(contactsRes.data.contacts[0].country).toBe('TW');
    expect(contactsRes.data.contacts[0].traits.has_workspace).toBe(false);

    // 2. Trigger user.signup for US user -> rule_acme_day3 condition (country in [TW,HK]) does NOT match, so only rule_acme_welcome fires!
    const usSignup = await apiJson<IngestEventResponse>(env, '/api/events', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'CF-IPCountry': 'US' },
      body: JSON.stringify({
        site: 'acme',
        event: 'user.signup',
        email: 'us.user@example.com',
        vars: {
          name: 'Alex',
          locale: 'en',
          workspace_name: 'Workspace 101',
          dashboard_url: 'https://acme.example.com/us',
          has_workspace: 'false',
        },
      }),
    });
    expect(usSignup.status).toBe(201);
    expect(usSignup.data.scheduled_jobs).toHaveLength(1);
    expect(usSignup.data.scheduled_jobs[0].rule_id).toBe('rule_acme_welcome');

    // 3. Unsubscribed contact (bo.chen@example.com from 0004_v1_1_seed.sql) must be skipped!
    const unsubEvent = await apiJson<IngestEventResponse>(env, '/api/events', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        site: 'acme',
        event: 'user.signup',
        email: 'bo.chen@example.com',
        vars: { name: 'Bo Chen', country: 'TW', has_workspace: 'false' },
      }),
    });
    expect(unsubEvent.status).toBe(201);
    expect(unsubEvent.data.scheduled_jobs).toHaveLength(0);
    expect(unsubEvent.data.sent_logs).toHaveLength(0);
  });

  it('returns per-template stats in GET /api/templates and supports locale in test-send', async () => {
    const env = createTestEnv({ seed: true });

    const list = await apiJson<TemplateListResponse>(env, '/api/templates?site=acme');
    expect(list.status).toBe(200);
    const welcome = list.data.templates.find((t) => t.id === 'tpl_acme_welcome');
    expect(welcome).toBeDefined();
    expect(welcome!.sent_count).toBeGreaterThanOrEqual(2);
    expect(welcome!.rule_count).toBeGreaterThanOrEqual(1);
    expect(welcome!.variants?.['zh-TW']).toBeDefined();

    const testSend = await apiJson<SendTestEmailResponse>(env, '/api/templates/tpl_acme_welcome/test-send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        recipient_email: 'hk.test@example.com',
        locale: 'zh-HK',
        vars: { name: '陳大文', workspace_name: '雲端專案', dashboard_url: 'https://acme.example.com/hk' },
      }),
    });
    expect(testSend.status).toBe(200);
    expect(testSend.data.rendered_subject).toContain('你嘅工作區已經準備好');
    expect(testSend.data.log.locale).toBe('zh-HK');
  });

  it('supports Contacts CRUD, Campaigns CRUD + run-now + due-campaign Cron, and V1.1 Overview country stats', async () => {
    const env = createTestEnv({ seed: true });

    // Create contact & toggle unsubscribe
    const createdCt = await apiJson<ContactResponse>(env, '/api/contacts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        site_id: 'site_acme',
        email: 'new.tw@example.com',
        name: 'New TW',
        country: 'TW',
        locale: 'zh-TW',
        traits: { plan: 'trial', has_workspace: false },
      }),
    });
    expect(createdCt.status).toBe(201);

    const updatedCt = await apiJson<ContactResponse>(env, `/api/contacts/${createdCt.data.contact.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ unsubscribed: true }),
    });
    expect(updatedCt.status).toBe(200);
    expect(updatedCt.data.contact.unsubscribed).toBe(true);

    // Re-subscribe for campaign test
    await apiJson<ContactResponse>(env, `/api/contacts/${createdCt.data.contact.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ unsubscribed: false }),
    });

    // List seeded campaigns
    const listCmp = await apiJson<CampaignListResponse>(env, '/api/campaigns?site=acme');
    expect(listCmp.status).toBe(200);
    expect(listCmp.data.campaigns.length).toBeGreaterThanOrEqual(4);

    // Create a campaign targeting TW trial contacts (should match alice@example.com + new.tw@example.com, skipping unsubscribed bo.chen@example.com)
    const createdCmp = await apiJson<CampaignResponse>(env, '/api/campaigns', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        site_id: 'site_acme',
        name: 'TW Trial Blast',
        template_id: 'tpl_acme_welcome',
        target_country: 'TW',
        target_filter: [{ field: 'plan', op: 'eq', value: 'trial' }],
        scheduled_at: '2027-03-01T00:00:00Z',
      }),
    });
    expect(createdCmp.status).toBe(201);
    expect(createdCmp.data.campaign.total_recipients).toBe(2);

    // Run campaign now (V1.2 paginated enqueue returns 202 + enqueues jobs)
    const runRes = await apiJson<{ campaign: { status: string }; enqueued: number; audience_done: boolean }>(
      env,
      `/api/campaigns/${createdCmp.data.campaign.id}/run-now`,
      { method: 'POST' }
    );
    expect(runRes.status).toBe(202);
    expect(runRes.data.enqueued).toBe(2);
    expect(runRes.data.audience_done).toBe(true);

    // Dispatch due jobs with future clock so quiet hours don't block in test -> finalizes campaign as 'sent'
    const procRes = await apiJson<{ sent: number }>(env, '/api/jobs/process', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ now: '2099-01-01T00:00:00Z' }),
    });
    expect(procRes.status).toBe(200);
    expect(procRes.data.sent).toBeGreaterThanOrEqual(2);

    // Due campaigns via Cron (with future clock)
    const dueResults = await processDueCampaigns(env.DB, env, {
      now: '2027-02-15T00:00:00Z',
      siteId: 'site_acme',
    });
    expect(dueResults.length).toBe(1);
    expect(dueResults[0].campaign.id).toBe('cmp_001');
    expect(dueResults[0].enqueued).toBeGreaterThanOrEqual(1);

    // Overview V1.1 fields
    const overview = await apiJson<OverviewResponse>(env, '/api/overview');
    expect(overview.status).toBe(200);
    expect(overview.data.totals.success_rate).toBeGreaterThan(0);
    expect(overview.data.totals.failed_count).toBe(overview.data.totals.total_failed);
    expect(overview.data.totals.total_contacts).toBeGreaterThanOrEqual(11);
    expect(overview.data.totals.upcoming_campaigns_count).toBeGreaterThanOrEqual(3);
    expect(overview.data.by_country?.length).toBeGreaterThanOrEqual(4);

    // Open-redirect guard: unknown logId on /t/c/ returns 404
    const unknownClick = await app.fetch(
      new Request('https://mail.example.test/t/c/log_does_not_exist?url=https%3A%2F%2Fevil.example.com'),
      env
    );
    expect(unknownClick.status).toBe(404);
  });

  it('enforces ADMIN_API_KEY auth, strict X-API-Key on /api/events, secret redaction, and production CORS safety', async () => {
    const prodEnv = {
      ...createTestEnv({ seed: true, MAILSHELL_ENV: 'production', CORS_ORIGINS: undefined }),
      ADMIN_API_KEY: 'super_secret_admin_token',
    };

    // Unauthenticated admin request rejected with 401; /api/health stays public
    const unauthSites = await apiJson<{ error: string }>(prodEnv, '/api/sites');
    expect(unauthSites.status).toBe(401);

    const health = await apiJson<{ ok: boolean }>(prodEnv, '/api/health');
    expect(health.status).toBe(200);
    expect(health.res.headers.get('Access-Control-Allow-Origin')).toBeNull();

    // Authenticated admin request succeeds
    const authSites = await apiJson<{ sites: Array<{ id: string }> }>(prodEnv, '/api/sites', {
      headers: { Authorization: 'Bearer super_secret_admin_token' },
    });
    expect(authSites.status).toBe(200);
    expect(authSites.data.sites.length).toBe(3);

    // Secrets redacted in site response and stripped in /api/export
    await apiJson(prodEnv, '/api/sites/site_acme', {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer super_secret_admin_token',
      },
      body: JSON.stringify({
        provider_config: { accountId: 'acc_1', apiToken: 'cf_live_secret_token', fallbackToMock: true },
      }),
    });

    const siteGet = await apiJson<{ site: { provider_config: Record<string, unknown> } }>(
      prodEnv,
      '/api/sites/site_acme',
      { headers: { Authorization: 'Bearer super_secret_admin_token' } }
    );
    expect(siteGet.data.site.provider_config.apiToken).toBe('••••••••');

    const exported = await apiJson<{ sites: Array<{ provider_config: Record<string, unknown> }> }>(
      prodEnv,
      '/api/export?site=acme',
      { headers: { Authorization: 'Bearer super_secret_admin_token' } }
    );
    expect(exported.data.sites[0].provider_config.apiToken).toBeUndefined();

    // /api/events in production requires X-API-Key and rejects mismatched site/key
    const noKeyEvent = await apiJson(prodEnv, '/api/events', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ site: 'acme', event: 'user.signup', email: 'a@example.com' }),
    });
    expect(noKeyEvent.status).toBe(401);

    const badKeyEvent = await apiJson(prodEnv, '/api/events', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-API-Key': 'wrong_key' },
      body: JSON.stringify({ site: 'acme', event: 'user.signup', email: 'a@example.com' }),
    });
    expect(badKeyEvent.status).toBe(401);

    const mismatchKeyEvent = await apiJson(prodEnv, '/api/events', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-API-Key': 'ms_live_acme_demo_key_001' },
      body: JSON.stringify({ site: 'pulse', event: 'user.signup', email: 'a@example.com' }),
    });
    expect(mismatchKeyEvent.status).toBe(403);
  });

  it('regression: preserves secrets when omitted on PUT, strips webhook headers on export, allows /api/import in prod, claims campaigns atomically, and rejects malformed filters', async () => {
    const prodEnv = {
      ...createTestEnv({ seed: true, MAILSHELL_ENV: 'production' }),
      ADMIN_API_KEY: 'prod_admin_key',
    };
    const adminHeaders = {
      'Content-Type': 'application/json',
      Authorization: 'Bearer prod_admin_key',
    };

    // 1. H2: Save site with secret + webhook headers, then PUT without secret key -> secret MUST be preserved
    await apiJson(prodEnv, '/api/sites/site_acme', {
      method: 'PUT',
      headers: adminHeaders,
      body: JSON.stringify({
        provider_type: 'webhook',
        provider_config: {
          url: 'https://hooks.example.com/mail',
          secret: 'whsec_original_123',
          headers: { Authorization: 'Bearer hook_tok', 'X-App': 'MailShell' },
        },
      }),
    });

    // Edit site name while omitting `secret` AND omitting `Authorization` header -> BOTH must be preserved!
    await apiJson(prodEnv, '/api/sites/site_acme', {
      method: 'PUT',
      headers: adminHeaders,
      body: JSON.stringify({
        name: 'Acme SaaS Renamed',
        provider_type: 'webhook',
        provider_config: {
          url: 'https://hooks.example.com/mail',
          headers: { 'X-App': 'MailShell' },
        },
      }),
    });

    // Verify stored DB row STILL has the original secret & Authorization header!
    const dbRow = await prodEnv.DB.prepare('SELECT provider_config_json FROM sites WHERE id = ?')
      .bind('site_acme')
      .first<{ provider_config_json: string }>();
    const storedCfg = JSON.parse(dbRow!.provider_config_json);
    expect(storedCfg.secret).toBe('whsec_original_123');
    expect(storedCfg.headers.Authorization).toBe('Bearer hook_tok');

    // Verify GET /api/export strips both `secret` and `headers`
    const exported = await apiJson<{ sites: Array<{ provider_config: Record<string, unknown> }> }>(
      prodEnv,
      '/api/export?site=acme',
      { headers: { Authorization: 'Bearer prod_admin_key' } }
    );
    expect(exported.data.sites[0].provider_config.secret).toBeUndefined();
    expect(exported.data.sites[0].provider_config.headers).toBeUndefined();

    // Switch back to mock so import event dispatch succeeds locally
    await apiJson(prodEnv, '/api/sites/site_acme', {
      method: 'PUT',
      headers: adminHeaders,
      body: JSON.stringify({ provider_type: 'mock', provider_config: {} }),
    });

    // 2. H1: /api/import event batch works in production when authenticated as admin
    const importRes = await apiJson<{ imported_events: number; warnings: string[] }>(prodEnv, '/api/import', {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        csv: 'email,name,country,has_workspace\nprod.csv@example.com,Prod User,TW,false',
        default_site: 'acme',
        default_event: 'user.signup',
      }),
    });
    expect(importRes.status).toBe(200);
    expect(importRes.data.imported_events).toBe(1);
    expect(importRes.data.warnings).toHaveLength(0);

    // 3. H5: Fail-closed empty condition field & HTTP 400 on malformed target_filter
    expect(evaluateConditions([{ field: '   ', op: 'eq', value: 'TW' }], { country: 'TW' })).toBe(false);

    const badCampaign = await apiJson<{ error: string }>(prodEnv, '/api/campaigns', {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        site_id: 'site_acme',
        name: 'Bad Filter Campaign',
        template_id: 'tpl_acme_welcome',
        target_filter: 'not-an-array',
        scheduled_at: '2027-05-01T00:00:00Z',
      }),
    });
    expect(badCampaign.status).toBe(400);

    // Atomic campaign claim prevents duplicate execution when already sending OR already sent
    await prodEnv.DB.prepare("UPDATE campaigns SET status = 'sending' WHERE id = 'cmp_001'").run();
    const raceRun = await apiJson<{ error: string }>(prodEnv, '/api/campaigns/cmp_001/run-now', {
      method: 'POST',
      headers: { Authorization: 'Bearer prod_admin_key' },
    });
    expect(raceRun.status).toBe(409);

    await prodEnv.DB.prepare("UPDATE campaigns SET status = 'sent' WHERE id = 'cmp_001'").run();
    const sentRun = await apiJson<{ error: string }>(prodEnv, '/api/campaigns/cmp_001/run-now', {
      method: 'POST',
      headers: { Authorization: 'Bearer prod_admin_key' },
    });
    expect(sentRun.status).toBe(409);
  });
});
