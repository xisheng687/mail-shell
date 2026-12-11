import { describe, expect, it } from 'vitest';
import type {
  ImportBundleResponse,
  IngestEventResponse,
  LogDetailResponse,
  MailShellBundle,
  OverviewResponse,
  ProcessQueueResponse,
  SendTestEmailResponse,
  WorkerEnv,
} from '../../src/shared/types';
import { app } from '../../src/worker/index';
import { signClickTarget } from '../../src/worker/security';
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

describe('MailShell Worker API & Automation Engine', () => {
  it('supports health check and configurable CORS on /api/*', async () => {
    const env = createTestEnv({ CORS_ORIGINS: 'https://app.acme.example.com,https://pulse.example.com' });

    const preflight = await app.fetch(
      new Request('https://mail.example.test/api/events', {
        method: 'OPTIONS',
        headers: { Origin: 'https://app.acme.example.com' },
      }),
      env
    );
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get('Access-Control-Allow-Origin')).toBe('https://app.acme.example.com');

    const health = await apiJson<{ ok: boolean }>(env, '/api/health', {
      headers: { Origin: 'https://pulse.example.com' },
    });
    expect(health.status).toBe(200);
    expect(health.data.ok).toBe(true);
    expect(health.res.headers.get('Access-Control-Allow-Origin')).toBe('https://pulse.example.com');
  });

  it('handles full CRUD for sites, templates (with test-send), and rules', async () => {
    const env = createTestEnv();

    // Create site
    const createdSite = await apiJson<{ site: { id: string; slug: string; api_key: string } }>(
      env,
      '/api/sites',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          slug: 'demo-app',
          name: 'Demo App',
          domain: 'demo.example.com',
          from_email: 'hi@demo.example.com',
          from_name: 'Demo Team',
          provider_type: 'mock',
        }),
      }
    );
    expect(createdSite.status).toBe(201);
    const siteId = createdSite.data.site.id;

    // Rotate API key
    const rotated = await apiJson<{ site: { api_key: string } }>(env, `/api/sites/${siteId}/rotate-key`, {
      method: 'POST',
    });
    expect(rotated.status).toBe(200);
    expect(rotated.data.site.api_key).not.toBe(createdSite.data.site.api_key);

    // Create template (auto-extracts variables)
    const createdTpl = await apiJson<{ template: { id: string; variables: string[] } }>(
      env,
      '/api/templates',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          site_id: siteId,
          key: 'welcome',
          name: 'Welcome Email',
          subject: 'Hi {{name}}, welcome!',
          html_body: '<html><body><p>Hi {{name}}</p><a href="{{cta}}">Start</a></body></html>',
          status: 'published',
        }),
      }
    );
    expect(createdTpl.status).toBe(201);
    expect(createdTpl.data.template.variables).toEqual(['name', 'cta']);
    const templateId = createdTpl.data.template.id;

    // Test-send template
    const testSend = await apiJson<SendTestEmailResponse>(
      env,
      `/api/templates/${templateId}/test-send`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          recipient_email: 'tester@demo.example.com',
          vars: { name: 'Alex', cta: 'https://demo.example.com/start' },
        }),
      }
    );
    expect(testSend.status).toBe(200);
    expect(testSend.data.ok).toBe(true);
    expect(testSend.data.rendered_subject).toBe('Hi Alex, welcome!');
    expect(testSend.data.rendered_html).toContain(`/t/o/${testSend.data.log.id}.gif`);
    expect(testSend.data.rendered_html).toContain(`/t/c/${testSend.data.log.id}?url=`);

    // Create & toggle rule
    const createdRule = await apiJson<{ rule: { id: string; enabled: boolean } }>(env, '/api/rules', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        site_id: siteId,
        name: 'Instant Welcome',
        trigger_event: 'user.signup',
        template_id: templateId,
        delay_minutes: 0,
      }),
    });
    expect(createdRule.status).toBe(201);
    expect(createdRule.data.rule.enabled).toBe(true);

    const toggled = await apiJson<{ rule: { enabled: boolean } }>(
      env,
      `/api/rules/${createdRule.data.rule.id}`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: false }),
      }
    );
    expect(toggled.status).toBe(200);
    expect(toggled.data.rule.enabled).toBe(false);
  });

  it('ingests events, dispatches 0-delay rules immediately, schedules delayed rules, and cancels on cancel_on_event', async () => {
    const env = createTestEnv({ seed: true });
    await env.DB.prepare("UPDATE sites SET quiet_hours_start = 0, quiet_hours_end = 0 WHERE id = 'site_acme'").run();

    // 1. Trigger user.signup on acme with TW + has_workspace=false -> matches rule_acme_welcome (delay 0) AND rule_acme_day3 (delay 4320, cancel_on_event: workspace.created)
    const signupRes = await apiJson<IngestEventResponse>(env, '/api/events', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        site: 'acme',
        event: 'user.signup',
        email: 'newbie@example.com',
        vars: {
          name: 'Newbie',
          country: 'TW',
          has_workspace: 'false',
          workspace_name: 'Workers 101',
          dashboard_url: 'https://acme.example.com/docs/start',
        },
      }),
    });

    expect(signupRes.status).toBe(201);
    expect(signupRes.data.scheduled_jobs).toHaveLength(2);
    const instantJob = signupRes.data.scheduled_jobs.find((j) => j.rule_id === 'rule_acme_welcome');
    const day3Job = signupRes.data.scheduled_jobs.find((j) => j.rule_id === 'rule_acme_day3');
    expect(instantJob?.status).toBe('sent');
    expect(day3Job?.status).toBe('pending');
    expect(signupRes.data.sent_logs).toHaveLength(1);
    expect(signupRes.data.sent_logs[0].subject).toContain('Newbie');

    // 2. Trigger workspace.created for the same user -> cancels the pending Day-3 job!
    const completedRes = await apiJson<IngestEventResponse>(env, '/api/events', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-API-Key': 'ms_live_acme_demo_key_001',
      },
      body: JSON.stringify({
        event: 'workspace.created',
        email: 'newbie@example.com',
      }),
    });

    expect(completedRes.status).toBe(201);
    expect(completedRes.data.cancelled_job_ids).toEqual([day3Job!.id]);

    // 3. Process due jobs with a future clock -> processes seed pending job_005
    const processRes = await apiJson<ProcessQueueResponse>(env, '/api/jobs/process', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ now: '2099-01-01T00:00:00Z' }),
    });
    expect(processRes.status).toBe(200);
    expect(processRes.data.processed).toBeGreaterThanOrEqual(1);
    expect(processRes.data.sent).toBeGreaterThanOrEqual(1);
  });

  it('tracks open pixel and click redirects and updates send_logs & overview metrics', async () => {
    const env = createTestEnv({ seed: true });
    await env.DB.prepare("UPDATE sites SET quiet_hours_start = 0, quiet_hours_end = 0 WHERE id = 'site_acme'").run();

    // Create a fresh send via event
    const ev = await apiJson<IngestEventResponse>(env, '/api/events', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        site: 'acme',
        event: 'user.signup',
        email: 'tracker@example.com',
        vars: { name: 'Tracker', workspace_name: 'SEO', dashboard_url: 'https://acme.example.com/seo' },
      }),
    });
    const logId = ev.data.sent_logs[0].id;

    // Hit open pixel twice
    const open1 = await app.fetch(
      new Request(`https://mail.example.test/t/o/${logId}.gif`, {
        headers: { 'User-Agent': 'VitestMailClient/1.0' },
      }),
      env
    );
    expect(open1.status).toBe(200);
    expect(open1.headers.get('Content-Type')).toBe('image/gif');
    expect(open1.headers.get('Cache-Control')).toContain('no-store');
    expect((await open1.arrayBuffer()).byteLength).toBe(43);

    await app.fetch(new Request(`https://mail.example.test/t/o/${logId}.gif`), env);

    // Hit click redirect with valid HMAC signature
    const targetUrl = 'https://acme.example.com/seo?src=email';
    const sig = await signClickTarget(logId, targetUrl, 'ms_live_acme_demo_key_001');
    const clickRes = await app.fetch(
      new Request(
        `https://mail.example.test/t/c/${logId}?url=${encodeURIComponent(targetUrl)}&sig=${sig}`,
        { redirect: 'manual' }
      ),
      env
    );
    expect(clickRes.status).toBe(302);
    expect(clickRes.headers.get('Location')).toBe(targetUrl);

    // Reject unsigned / forged redirect with 403
    const unsignedClick = await app.fetch(
      new Request(`https://mail.example.test/t/c/${logId}?url=${encodeURIComponent(targetUrl)}`),
      env
    );
    expect(unsignedClick.status).toBe(403);

    // Reject unsafe javascript: redirect
    const badClick = await app.fetch(
      new Request(`https://mail.example.test/t/c/${logId}?url=${encodeURIComponent('javascript:alert(1)')}`),
      env
    );
    expect(badClick.status).toBe(400);

    // Inspect log detail
    const detail = await apiJson<LogDetailResponse>(env, `/api/logs/${logId}`);
    expect(detail.status).toBe(200);
    expect(detail.data.log.open_count).toBe(2);
    expect(detail.data.log.click_count).toBe(1);
    expect(detail.data.log.first_opened_at).toBeTruthy();
    expect(detail.data.tracking_events).toHaveLength(3);

    // Overview KPIs
    const overview = await apiJson<OverviewResponse>(env, '/api/overview?site=acme');
    expect(overview.status).toBe(200);
    expect(overview.data.totals.sites).toBe(1);
    expect(overview.data.totals.total_sent).toBeGreaterThanOrEqual(3);
    expect(overview.data.daily_metrics).toHaveLength(7);
    expect(overview.data.by_site).toHaveLength(1);
  });

  it('exports JSON bundle and imports both JSON bundles and CSV contact batches', async () => {
    const sourceEnv = createTestEnv({ seed: true });
    const exported = await apiJson<MailShellBundle>(sourceEnv, '/api/export?site=acme');
    expect(exported.status).toBe(200);
    expect(exported.data.version).toBe('1.0');
    expect(exported.data.sites).toHaveLength(1);
    expect(exported.data.sites[0].templates.length).toBe(4);

    // Import bundle + CSV batch into a fresh DB
    const targetEnv = createTestEnv();
    const csv = [
      'email,name,country,has_workspace,workspace_name,dashboard_url',
      'csv1@example.com,Csv One,TW,false,Rust Basics,https://acme.example.com/rust',
      'csv2@example.com,Csv Two,HK,false,Go Basics,https://acme.example.com/go',
    ].join('\n');

    const imported = await apiJson<ImportBundleResponse>(targetEnv, '/api/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        bundle: exported.data,
        csv,
        default_site: 'acme',
        default_event: 'user.signup',
        mode: 'merge',
      }),
    });

    expect(imported.status).toBe(200);
    expect(imported.data.imported_sites).toBe(1);
    expect(imported.data.imported_templates).toBe(4);
    expect(imported.data.imported_rules).toBe(3);
    expect(imported.data.imported_events).toBe(2);
    expect(imported.data.scheduled_jobs).toBe(4); // 2 users x (welcome + day3)
    expect(imported.data.warnings).toHaveLength(0);
  });
});
