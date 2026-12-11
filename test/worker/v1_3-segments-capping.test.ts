import { describe, expect, it } from 'vitest';
import type {
  CampaignResponse,
  ContactListResponse,
  IngestEventResponse,
  SegmentListResponse,
  SegmentPreviewResponse,
  SegmentResponse,
  SiteSchemaResponse,
  SuppressionListResponse,
  SuppressionResponse,
  WorkerEnv,
} from '../../src/shared/types';
import { processDueJobs } from '../../src/worker/cron';
import { app } from '../../src/worker/index';
import { signClickTarget } from '../../src/worker/security';
import { compileSegmentToSql, validateSegmentDefinition } from '../../src/worker/segments';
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

describe('MailShell V1.3 Segments, Schema Registry, Frequency Capping & Suppressions', () => {
  it('validates segment definitions strictly (fail-closed) and compiles parameterized SQL', () => {
    // Reject invalid attr column (SQLi attempt)
    const badAttr = validateSegmentDefinition({
      logic: 'and',
      conditions: [{ kind: 'attr', field: 'email; DROP TABLE contacts;--', op: 'eq', value: 'x' }],
    });
    expect(badAttr.ok).toBe(false);

    // Reject invalid trait key
    const badTrait = validateSegmentDefinition({
      logic: 'and',
      conditions: [{ kind: 'trait', field: 'plan);--', op: 'eq', value: 'pro' }],
    });
    expect(badTrait.ok).toBe(false);

    // Reject out-of-range within_days (must be 1..3650)
    const badDays = validateSegmentDefinition({
      logic: 'and',
      conditions: [{ kind: 'attr', field: 'created_at', op: 'within_days', value: 999999999 }],
    });
    expect(badDays.ok).toBe(false);

    // Valid multi-kind definition compiles with bound parameters only
    const valid = validateSegmentDefinition({
      logic: 'and',
      conditions: [
        { kind: 'attr', field: 'country', op: 'in', value: ['TW', 'HK'] },
        { kind: 'trait', field: 'has_workspace', op: 'eq', value: false },
        { kind: 'event', field: 'feature.used', op: 'count_gte', value: 3, window_days: 7 },
        { kind: 'tag', field: 'tag', op: 'eq', value: 'vip' },
      ],
    });
    expect(valid.ok).toBe(true);
    if (valid.ok) {
      const compiled = compileSegmentToSql('site_acme', valid.value, '2026-04-21T00:00:00Z');
      expect(compiled.whereSql).toContain('c.site_id = ?');
      expect(compiled.whereSql).toContain('json_extract(c.traits_json, ?)');
      expect(compiled.whereSql).toContain('inbound_events');
      expect(compiled.whereSql).toContain('contact_tags');
      expect(compiled.binds).toContain('site_acme');
      expect(compiled.binds).toContain('$.has_workspace');
      expect(compiled.binds).toContain('vip');
    }
  });

  it('supports Segments CRUD, live preview (attr/trait/event/tag), Contact Tags, and GET /api/schema auto-discovery', async () => {
    const env = createTestEnv({ seed: true });

    // 1. List seeded segments
    const list = await apiJson<SegmentListResponse>(env, '/api/segments?site=acme');
    expect(list.status).toBe(200);
    expect(list.data.segments.length).toBeGreaterThanOrEqual(3);

    // 2. Live preview: TW/HK contacts with has_workspace = false
    const preview = await apiJson<SegmentPreviewResponse>(env, '/api/segments/preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        site_id: 'site_acme',
        definition: {
          logic: 'and',
          conditions: [
            { kind: 'attr', field: 'country', op: 'in', value: ['TW', 'HK'] },
            { kind: 'trait', field: 'has_workspace', op: 'eq', value: 'false' },
          ],
        },
      }),
    });
    expect(preview.status).toBe(200);
    expect(preview.data.count).toBeGreaterThanOrEqual(2);
    expect(preview.data.sample.every((c) => c.country === 'TW' || c.country === 'HK')).toBe(true);

    // 3. Reject malformed segment definition with 400
    const badSeg = await apiJson<{ error: string }>(env, '/api/segments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        site_id: 'site_acme',
        key: 'bad_seg',
        name: 'Bad',
        definition: { logic: 'xor', conditions: [] },
      }),
    });
    expect(badSeg.status).toBe(400);

    // 4. Add & remove contact tags + verify tags returned on GET /api/contacts
    const addTag = await apiJson<{ contact: { tags: string[] } }>(env, '/api/contacts/ct_001/tags', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tag: 'early_adopter' }),
    });
    expect(addTag.status).toBe(201);
    expect(addTag.data.contact.tags).toContain('early_adopter');

    const contactsWithTags = await apiJson<ContactListResponse>(env, '/api/contacts?site=acme&q=alice@example.com');
    expect(contactsWithTags.data.contacts[0].tags).toContain('early_adopter');

    // Preview tag segment
    const tagPreview = await apiJson<SegmentPreviewResponse>(env, '/api/segments/preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        site_id: 'site_acme',
        definition: {
          logic: 'and',
          conditions: [{ kind: 'tag', field: 'tag', op: 'eq', value: 'early_adopter' }],
        },
      }),
    });
    expect(tagPreview.data.count).toBe(1);

    await apiJson(env, '/api/contacts/ct_001/tags/early_adopter', { method: 'DELETE' });

    // 5. Auto-discovered Schema Registry
    const schema = await apiJson<SiteSchemaResponse>(env, '/api/schema?site_id=site_acme');
    expect(schema.status).toBe(200);
    expect(schema.data.events.length).toBeGreaterThan(0);
    expect(schema.data.traits.some((t) => t.key === 'has_workspace' && t.inferred_type === 'boolean')).toBe(true);
    expect(schema.data.countries).toContain('TW');
    expect(schema.data.locales).toContain('zh-TW');
    expect(schema.data.tags.length).toBeGreaterThan(0);
  });

  it('wires segment_id into Rules & Campaigns, updates contact_event_stats rollup, and updates contact engagement on open/click', async () => {
    const env = createTestEnv({ seed: true });
    await env.DB.prepare("UPDATE sites SET quiet_hours_start = 0, quiet_hours_end = 0, max_marketing_per_24h = 0, max_marketing_per_7d = 0 WHERE id = 'site_acme'").run();

    // Create a segment: contacts who performed `feature.used` >= 2 times (all-time via contact_event_stats)
    const segRes = await apiJson<SegmentResponse>(env, '/api/segments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        site_id: 'site_acme',
        key: 'power_2x',
        name: 'Power Users >= 2x',
        definition: {
          logic: 'and',
          conditions: [{ kind: 'event', field: 'feature.used', op: 'count_gte', value: 2 }],
        },
      }),
    });
    expect(segRes.status).toBe(201);
    const segmentId = segRes.data.segment.id;

    // Create a rule gated by this segment
    const ruleRes = await apiJson<{ rule: { id: string } }>(env, '/api/rules', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        site_id: 'site_acme',
        name: 'Power User Reward',
        trigger_event: 'feature.used',
        template_id: 'tpl_acme_welcome',
        segment_id: segmentId,
        delay_minutes: 0,
      }),
    });
    expect(ruleRes.status).toBe(201);

    // 1st feature.used event -> total_count = 1 -> does NOT match segment (>= 2) -> 0 emails sent
    const ev1 = await apiJson<IngestEventResponse>(env, '/api/events', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        site: 'acme',
        event: 'feature.used',
        email: 'power.tester@example.com',
        vars: { name: 'Power', workspace_name: 'Pro', dashboard_url: 'https://acme.example.com' },
      }),
    });
    expect(ev1.status).toBe(201);
    expect(ev1.data.sent_logs).toHaveLength(0);

    // 2nd feature.used event -> total_count = 2 -> matches segment -> email dispatched!
    const ev2 = await apiJson<IngestEventResponse>(env, '/api/events', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        site: 'acme',
        event: 'feature.used',
        email: 'power.tester@example.com',
        vars: { name: 'Power', workspace_name: 'Pro', dashboard_url: 'https://acme.example.com' },
      }),
    });
    expect(ev2.status).toBe(201);
    expect(ev2.data.sent_logs).toHaveLength(1);
    const logId = ev2.data.sent_logs[0].id;

    // Open & click update contacts.last_opened_at, open_count_30d, last_clicked_at
    await app.fetch(new Request(`https://mail.example.test/t/o/${logId}.gif`), env);
    const targetUrl = 'https://acme.example.com';
    const sig = await signClickTarget(logId, targetUrl, 'ms_live_acme_demo_key_001');
    await app.fetch(
      new Request(`https://mail.example.test/t/c/${logId}?url=${encodeURIComponent(targetUrl)}&sig=${sig}`, {
        redirect: 'manual',
      }),
      env
    );

    const updatedContact = await env.DB.prepare(
      "SELECT last_opened_at, last_clicked_at, open_count_30d FROM contacts WHERE email = 'power.tester@example.com'"
    ).first<{ last_opened_at: string | null; last_clicked_at: string | null; open_count_30d: number }>();
    expect(updatedContact?.last_opened_at).toBeTruthy();
    expect(updatedContact?.last_clicked_at).toBeTruthy();
    expect(updatedContact?.open_count_30d).toBe(1);

    // Campaign using segment_id enqueues matching contacts only
    const cmpRes = await apiJson<CampaignResponse>(env, '/api/campaigns', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        site_id: 'site_acme',
        name: 'Power Segment Broadcast',
        template_id: 'tpl_acme_welcome',
        segment_id: segmentId,
        scheduled_at: '2027-06-01T00:00:00Z',
      }),
    });
    expect(cmpRes.status).toBe(201);
    expect(cmpRes.data.campaign.total_recipients).toBeGreaterThanOrEqual(1);
  });

  it('enforces Frequency Capping on marketing (exempting transactional) and Suppressions on all sends', async () => {
    const env = createTestEnv({ seed: true });
    // Configure strict cap: max 1 marketing email per 24h, disable quiet hours for test
    await apiJson(env, '/api/sites/site_acme', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        quiet_hours_start: 0,
        quiet_hours_end: 0,
        max_marketing_per_24h: 1,
        max_marketing_per_7d: 5,
      }),
    });

    // 1st marketing send succeeds
    const mkt1 = await apiJson<IngestEventResponse>(env, '/api/events', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        site: 'acme',
        event: 'user.signup',
        email: 'capped@example.com',
        vars: { name: 'Capped', workspace_name: 'C1', dashboard_url: 'https://acme.example.com' },
      }),
    });
    expect(mkt1.data.sent_logs).toHaveLength(1);

    // 2nd marketing send within 24h is cancelled with frequency_cap_exceeded!
    const mkt2 = await apiJson<IngestEventResponse>(env, '/api/events', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        site: 'acme',
        event: 'user.signup',
        email: 'capped@example.com',
        vars: { name: 'Capped', workspace_name: 'C1', dashboard_url: 'https://acme.example.com' },
      }),
    });
    expect(mkt2.data.sent_logs).toHaveLength(0);
    expect(mkt2.data.scheduled_jobs[0].status).toBe('cancelled');
    expect(mkt2.data.scheduled_jobs[0].error_message).toBe('frequency_cap_exceeded');

    // Transactional OTP rule MUST bypass frequency cap!
    await apiJson(env, '/api/rules', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        site_id: 'site_acme',
        name: 'OTP Direct',
        trigger_event: 'auth.otp',
        template_id: 'tpl_acme_otp',
        delay_minutes: 0,
      }),
    });
    const txRes = await apiJson<IngestEventResponse>(env, '/api/events', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        site: 'acme',
        event: 'auth.otp',
        email: 'capped@example.com',
        vars: { otp_code: '991122' },
      }),
    });
    expect(txRes.data.sent_logs).toHaveLength(1);
    expect(txRes.data.sent_logs[0].category).toBe('transactional');

    // Suppressions CRUD + blocking even transactional sends
    const supCreate = await apiJson<SuppressionResponse>(env, '/api/suppressions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        site_id: 'site_acme',
        email: 'hardbounce@example.com',
        reason: 'hard_bounce',
        note: '550 User unknown',
      }),
    });
    expect(supCreate.status).toBe(201);

    const supList = await apiJson<SuppressionListResponse>(env, '/api/suppressions?site=acme');
    expect(supList.data.suppressions.some((s) => s.email === 'hardbounce@example.com')).toBe(true);

    const supSend = await apiJson<IngestEventResponse>(env, '/api/events', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        site: 'acme',
        event: 'auth.otp',
        email: 'hardbounce@example.com',
        vars: { otp_code: '000000' },
      }),
    });
    expect(supSend.data.sent_logs).toHaveLength(0);
    expect(supSend.data.scheduled_jobs[0].status).toBe('cancelled');
    expect(supSend.data.scheduled_jobs[0].error_message).toBe('suppressed:hard_bounce');

    // Delete suppression works
    const delSup = await apiJson<{ ok: boolean }>(env, `/api/suppressions/${supCreate.data.suppression.id}`, {
      method: 'DELETE',
    });
    expect(delSup.status).toBe(200);

    // Export includes segments + frequency caps
    const exported = await apiJson<{
      sites: Array<{ max_marketing_per_24h?: number; segments?: Array<{ key: string }> }>;
    }>(env, '/api/export?site=acme');
    expect(exported.data.sites[0].max_marketing_per_24h).toBe(1);
    expect((exported.data.sites[0].segments ?? []).length).toBeGreaterThanOrEqual(3);
  });

  it('regression (P0/P1 audit): canonical payload hash, stale dispatch_started_at reaper, export->import round-trip secret/category preservation, and ?search= logs filter', async () => {
    const env = createTestEnv({ seed: true });
    await env.DB.prepare("UPDATE sites SET quiet_hours_start = 0, quiet_hours_end = 0 WHERE id = 'site_acme'").run();

    // P0-2: Key order in vars does not trigger false 409 on idempotent replay
    const evA = await apiJson<IngestEventResponse>(env, '/api/events', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        site: 'acme',
        event: 'user.signup',
        email: 'order@example.com',
        idempotency_key: 'idem_key_order',
        vars: { a: '1', b: '2', name: 'Order', workspace_name: 'C1', dashboard_url: 'https://acme.example.com' },
      }),
    });
    expect(evA.status).toBe(201);

    const evB = await apiJson<IngestEventResponse>(env, '/api/events', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        site: 'acme',
        event: 'user.signup',
        email: 'order@example.com',
        idempotency_key: 'idem_key_order',
        vars: { dashboard_url: 'https://acme.example.com', workspace_name: 'C1', name: 'Order', b: '2', a: '1' },
      }),
    });
    expect(evB.status).toBe(200);
    expect(evB.data.event.id).toBe(evA.data.event.id);

    // P0-3: Stale job with expired lease + dispatch_started_at IS NOT NULL is reaped to 'failed' (dispatch_timeout)
    await env.DB.prepare(
      `INSERT INTO scheduled_jobs (
        id, site_id, rule_id, template_id, recipient_email, vars_json, status, run_at,
        category, claim_token, lease_until, dispatch_started_at, created_at
      ) VALUES (
        'job_stuck_mid_send', 'site_acme', NULL, 'tpl_acme_otp', 'stuck@example.com',
        '{}', 'pending', '2026-04-01T00:00:00Z', 'transactional', 'clm_dead',
        '2026-04-01T00:05:00Z', '2026-04-01T00:00:01Z', '2026-04-01T00:00:00Z'
      )`
    ).run();
    await processDueJobs(env.DB, env, { now: '2026-04-01T01:00:00Z', siteId: 'site_acme' });
    const reaped = await env.DB.prepare("SELECT status, error_message FROM scheduled_jobs WHERE id = 'job_stuck_mid_send'")
      .first<{ status: string; error_message: string }>();
    expect(reaped?.status).toBe('failed');
    expect(reaped?.error_message).toContain('dispatch_timeout');

    // P0-5: Export -> Import merge preserves stored provider secrets AND transactional template category
    await apiJson(env, '/api/sites/site_acme', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        provider_type: 'resend',
        provider_config: { apiKey: 're_keep_me_secret' },
      }),
    });
    const exp = await apiJson<Record<string, unknown>>(env, '/api/export?site=acme');
    await apiJson(env, '/api/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ bundle: exp.data, mode: 'merge' }),
    });
    const siteCfgRow = await env.DB.prepare("SELECT provider_config_json FROM sites WHERE id = 'site_acme'")
      .first<{ provider_config_json: string }>();
    expect(JSON.parse(siteCfgRow!.provider_config_json).apiKey).toBe('re_keep_me_secret');

    // Import into a brand-new DB preserves transactional category on auth_otp
    const freshEnv = createTestEnv();
    await apiJson(freshEnv, '/api/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ bundle: exp.data, mode: 'merge' }),
    });
    const otpRow = await freshEnv.DB.prepare("SELECT category FROM templates WHERE key = 'auth_otp'")
      .first<{ category: string }>();
    expect(otpRow?.category).toBe('transactional');

    // P1: GET /api/logs accepts ?search= alias in addition to ?q=
    const searchLogs = await apiJson<{ logs: Array<{ recipient_email: string }> }>(
      env,
      '/api/logs?search=alice@example.com'
    );
    expect(searchLogs.status).toBe(200);
    expect(searchLogs.data.logs.length).toBeGreaterThanOrEqual(1);
    expect(searchLogs.data.logs.every((l) => l.recipient_email === 'alice@example.com')).toBe(true);
  });
});
