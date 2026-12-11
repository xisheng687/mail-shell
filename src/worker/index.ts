import { Hono } from 'hono';
import type {
  BundleRule,
  BundleSite,
  BundleTemplate,
  CampaignRow,
  CampaignWithDetails,
  ContactRow,
  ContactWithSite,
  CountryStat,
  CreateCampaignRequest,
  CreateContactRequest,
  CreateRuleRequest,
  CreateSegmentRequest,
  CreateSiteRequest,
  CreateSuppressionRequest,
  CreateTemplateRequest,
  DailySendMetric,
  EmailCategory,
  ImportBundleRequest,
  ImportBundleResponse,
  ImportEventItem,
  InboundEventRow,
  IngestEventRequest,
  MailShellBundle,
  OverviewResponse,
  ProviderConfig,
  ProviderType,
  RuleCondition,
  RuleRow,
  RuleWithTemplate,
  ScheduledJobRow,
  ScheduledJobWithDetails,
  SegmentPreviewRequest,
  SegmentRow,
  SendLogRow,
  SendLogWithDetails,
  SendTestEmailRequest,
  SendTestEmailResponse,
  SiteRow,
  SiteSchemaEventInfo,
  SiteSchemaResponse,
  SiteSchemaTraitInfo,
  SiteSummaryStats,
  SuppressionReason,
  SuppressionRow,
  TemplatePreviewRequest,
  TemplatePreviewResponse,
  TemplateRow,
  TemplateVariantsMap,
  TemplateWithStats,
  TrackingEventRow,
  UpdateCampaignRequest,
  UpdateContactRequest,
  UpdateRuleRequest,
  UpdateSegmentRequest,
  UpdateSiteRequest,
  UpdateTemplateRequest,
  WorkerEnv,
} from '../shared/types';
import {
  findCampaignRecipients,
  handleScheduled,
  processDueJobs,
  startCampaignEnqueue,
} from './cron';
import { ingestEvent, resolveSite } from './events';
import { sendWithProvider } from './providers';
import {
  type ExtendedWorkerEnv,
  mergeProviderConfigSecrets,
  parseUnsubscribeTokenPayload,
  REDACTED_SECRET_PLACEHOLDER,
  redactProviderConfig,
  signTrackingLinksInHtml,
  timingSafeEqual,
  verifyClickSignature,
  verifyUnsubscribeToken,
} from './security';
import { escapeHtml, extractVariables, renderEmail, resolveTemplateVariant } from './template-engine';
import { previewSegment, validateSegmentDefinition } from './segments';
import { emitOutboundWebhook } from './webhooks';
import {
  createApiKey,
  createId,
  isValidHttpUrl,
  mapCampaignRow,
  mapContactRow,
  mapInboundEventRow,
  mapJobRow,
  mapRuleRow,
  mapSegmentRow,
  mapSiteRow,
  mapSuppressionRow,
  mapTemplateRow,
  normalizeVars,
  nowIso,
  parseCsv,
  resolvePublicUrl,
  safeJsonParse,
} from './utils';

const VALID_PROVIDERS = new Set<ProviderType>(['cloudflare', 'smtp', 'resend', 'webhook', 'mock']);
const VALID_CONDITION_OPS = new Set(['eq', 'neq', 'contains', 'in', 'gt', 'lt', 'exists']);

function validateConditionsInput(
  raw: unknown
): { ok: true; value: RuleCondition[] } | { ok: false; error: string } {
  if (raw === undefined || raw === null) {
    return { ok: true, value: [] };
  }
  if (!Array.isArray(raw)) {
    return { ok: false, error: 'Conditions / target_filter must be an array' };
  }
  const validated: RuleCondition[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') {
      return { ok: false, error: 'Each condition must be an object with field and op' };
    }
    const rec = item as Record<string, unknown>;
    const field = typeof rec.field === 'string' ? rec.field.trim() : '';
    const op = typeof rec.op === 'string' ? rec.op.trim() : '';
    if (!field) {
      return { ok: false, error: 'Condition field must be a non-empty string' };
    }
    if (!VALID_CONDITION_OPS.has(op)) {
      return { ok: false, error: `Invalid condition operator: ${op || '(empty)'}` };
    }
    validated.push({
      field,
      op: op as RuleCondition['op'],
      value: rec.value as RuleCondition['value'],
    });
  }
  return { ok: true, value: validated };
}

/** 1x1 transparent GIF (43 bytes) */
const TRANSPARENT_GIF = new Uint8Array([
  0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0x01, 0x00, 0x01, 0x00, 0x80, 0x00, 0x00, 0x00, 0x00, 0x00,
  0xff, 0xff, 0xff, 0x21, 0xf9, 0x04, 0x01, 0x00, 0x00, 0x00, 0x00, 0x2c, 0x00, 0x00, 0x00, 0x00,
  0x01, 0x00, 0x01, 0x00, 0x00, 0x02, 0x02, 0x44, 0x01, 0x00, 0x3b,
]);

export const app = new Hono<{ Bindings: ExtendedWorkerEnv }>();

// ============================================================================
// Configurable CORS + Admin Auth middleware for /api/*
// ============================================================================

function extractAdminToken(c: { req: { header: (k: string) => string | undefined } }): string | null {
  const auth = c.req.header('Authorization') ?? c.req.header('authorization');
  if (auth && /^Bearer\s+/i.test(auth)) {
    return auth.replace(/^Bearer\s+/i, '').trim();
  }
  const headerKey = c.req.header('X-Admin-Key') ?? c.req.header('x-admin-key');
  return headerKey?.trim() || null;
}

function isValidAdminRequest(
  c: { req: { header: (k: string) => string | undefined }; env: ExtendedWorkerEnv }
): boolean {
  const configured = c.env?.ADMIN_API_KEY?.trim();
  if (!configured) return false;
  const provided = extractAdminToken(c);
  if (!provided) return false;
  return timingSafeEqual(provided, configured);
}

app.use('/api/*', async (c, next) => {
  const rawCors = c.env?.CORS_ORIGINS?.trim();
  const isProd = c.env?.MAILSHELL_ENV === 'production';
  const configured = rawCors ?? (isProd ? '' : '*');
  const requestOrigin = c.req.header('Origin');

  if (configured === '*') {
    c.header('Access-Control-Allow-Origin', '*');
  } else if (configured) {
    const allowedList = configured
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (requestOrigin && allowedList.includes(requestOrigin)) {
      c.header('Access-Control-Allow-Origin', requestOrigin);
      c.header('Vary', 'Origin');
    }
  }

  c.header('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
  c.header('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-API-Key, X-Admin-Key');
  c.header('Access-Control-Max-Age', '86400');

  if (c.req.method === 'OPTIONS') {
    return c.body(null, 204);
  }

  // Exempt public health check and event ingestion (which enforces X-API-Key independently)
  const path = c.req.path;
  if (path === '/api/health' || (path === '/api/events' && c.req.method === 'POST')) {
    await next();
    return;
  }

  const adminKey = c.env?.ADMIN_API_KEY?.trim();
  if (adminKey) {
    if (!isValidAdminRequest(c)) {
      return c.json({ error: 'Unauthorized: valid ADMIN_API_KEY required' }, 401);
    }
  } else if (isProd) {
    return c.json(
      { error: 'Admin API disabled in production until ADMIN_API_KEY secret is configured' },
      503
    );
  }

  await next();
});

// ============================================================================
// Helpers
// ============================================================================

async function resolveOptionalSiteFilter(
  db: D1Database,
  siteIdParam?: string | null,
  siteParam?: string | null
): Promise<string | null> {
  const raw = (siteIdParam || siteParam || '').trim();
  if (!raw || raw === 'all') return null;
  const site = await resolveSite(db, { site: raw });
  return site ? site.id : raw;
}

function roundRate(numerator: number, denominator: number): number {
  if (denominator <= 0) return 0;
  return Math.round((numerator / denominator) * 1000) / 10;
}

function buildSevenDayDates(endDateStr: string): string[] {
  const end = new Date(`${endDateStr}T00:00:00Z`);
  const dates: string[] = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(end.getTime() - i * 86_400_000);
    dates.push(d.toISOString().slice(0, 10));
  }
  return dates;
}

function extractVariantSources(variants?: TemplateVariantsMap): string[] {
  if (!variants || typeof variants !== 'object') return [];
  const out: string[] = [];
  for (const v of Object.values(variants)) {
    if (!v) continue;
    if (v.subject) out.push(v.subject);
    if (v.html_body) out.push(v.html_body);
    if (v.text_body) out.push(v.text_body);
  }
  return out;
}

// ============================================================================
// Health
// ============================================================================

app.get('/api/health', (c) => {
  return c.json({
    ok: true,
    env: c.env?.MAILSHELL_ENV ?? 'development',
    timestamp: nowIso(),
  });
});

// ============================================================================
// Overview / Dashboard Stats (V1.1: success_rate, by_country, campaigns, contacts)
// ============================================================================

app.get('/api/overview', async (c) => {
  const db = c.env.DB;
  const siteFilter = await resolveOptionalSiteFilter(
    db,
    c.req.query('site_id'),
    c.req.query('site')
  );

  const whereSite = siteFilter ? 'WHERE site_id = ?' : '';
  const siteBinds = siteFilter ? [siteFilter] : [];

  const sitesQuery = siteFilter
    ? db.prepare('SELECT * FROM sites WHERE id = ? ORDER BY created_at ASC').bind(siteFilter)
    : db.prepare('SELECT * FROM sites ORDER BY created_at ASC');
  const { results: siteRows } = await sitesQuery.all<SiteRow>();

  const { results: templateRows } = await db
    .prepare(`SELECT id, site_id FROM templates ${whereSite}`)
    .bind(...siteBinds)
    .all<{ id: string; site_id: string }>();

  const { results: ruleRows } = await db
    .prepare(`SELECT id, site_id, enabled FROM rules ${whereSite}`)
    .bind(...siteBinds)
    .all<{ id: string; site_id: string; enabled: number }>();

  const { results: jobRows } = await db
    .prepare(`SELECT id, site_id, status FROM scheduled_jobs ${whereSite}`)
    .bind(...siteBinds)
    .all<{ id: string; site_id: string; status: string }>();

  const { results: logRows } = await db
    .prepare(
      `SELECT id, site_id, status, open_count, click_count, country, created_at
       FROM send_logs ${whereSite}
       ORDER BY created_at DESC`
    )
    .bind(...siteBinds)
    .all<{
      id: string;
      site_id: string;
      status: string;
      open_count: number;
      click_count: number;
      country: string | null;
      created_at: string;
    }>();

  const contactsCountRow = await db
    .prepare(`SELECT COUNT(*) AS cnt FROM contacts ${whereSite}`)
    .bind(...siteBinds)
    .first<{ cnt: number }>();

  const upcomingCampaignsRow = await db
    .prepare(
      `SELECT COUNT(*) AS cnt FROM campaigns WHERE status = 'scheduled' ${siteFilter ? 'AND site_id = ?' : ''}`
    )
    .bind(...siteBinds)
    .first<{ cnt: number }>();

  let totalSent = 0;
  let totalFailed = 0;
  let uniqueOpens = 0;
  let uniqueClicks = 0;

  // Country aggregation
  const countryBuckets = new Map<
    string,
    { sent: number; failed: number; opens: number; clicks: number; uniqueOpens: number; uniqueClicks: number }
  >();

  for (const log of logRows) {
    const countryKey = log.country?.trim().toUpperCase() || 'Unknown';
    let bucket = countryBuckets.get(countryKey);
    if (!bucket) {
      bucket = { sent: 0, failed: 0, opens: 0, clicks: 0, uniqueOpens: 0, uniqueClicks: 0 };
      countryBuckets.set(countryKey, bucket);
    }

    if (log.status === 'sent') {
      totalSent++;
      bucket.sent++;
      bucket.opens += log.open_count;
      bucket.clicks += log.click_count;
      if (log.open_count > 0) {
        uniqueOpens++;
        bucket.uniqueOpens++;
      }
      if (log.click_count > 0) {
        uniqueClicks++;
        bucket.uniqueClicks++;
      }
    } else {
      totalFailed++;
      bucket.failed++;
    }
  }

  const byCountry: CountryStat[] = Array.from(countryBuckets.entries())
    .map(([country, b]) => ({
      country,
      sent: b.sent,
      failed: b.failed,
      opens: b.opens,
      clicks: b.clicks,
      success_rate: roundRate(b.sent, b.sent + b.failed),
      open_rate: roundRate(b.uniqueOpens, b.sent),
      click_rate: roundRate(b.uniqueClicks, b.sent),
    }))
    .sort((a, b) => b.sent + b.failed - (a.sent + a.failed));

  const activeRules = ruleRows.filter((r) => Boolean(r.enabled)).length;
  const pendingJobs = jobRows.filter((j) => j.status === 'pending').length;

  // Per-site breakdown
  const bySite: SiteSummaryStats[] = siteRows.map((s) => {
    const sTemplates = templateRows.filter((t) => t.site_id === s.id).length;
    const sActiveRules = ruleRows.filter((r) => r.site_id === s.id && Boolean(r.enabled)).length;
    const sPendingJobs = jobRows.filter((j) => j.site_id === s.id && j.status === 'pending').length;
    const sLogs = logRows.filter((l) => l.site_id === s.id);
    const sSent = sLogs.filter((l) => l.status === 'sent');
    const sFailed = sLogs.length - sSent.length;
    const sUniqueOpens = sSent.filter((l) => l.open_count > 0).length;
    const sUniqueClicks = sSent.filter((l) => l.click_count > 0).length;

    return {
      site_id: s.id,
      slug: s.slug,
      name: s.name,
      provider_type: s.provider_type,
      template_count: sTemplates,
      active_rule_count: sActiveRules,
      pending_job_count: sPendingJobs,
      sent_count: sSent.length,
      failed_count: sFailed,
      open_rate: roundRate(sUniqueOpens, sSent.length),
      click_rate: roundRate(sUniqueClicks, sSent.length),
    };
  });

  // 7-day daily trend (anchor to today, or latest log date if all logs are historical seed data)
  const todayStr = nowIso().slice(0, 10);
  let dateWindow = buildSevenDayDates(todayStr);
  const windowSet = new Set(dateWindow);
  const hasLogsInCurrentWindow = logRows.some((l) => windowSet.has(l.created_at.slice(0, 10)));
  if (!hasLogsInCurrentWindow && logRows.length > 0) {
    const latestDate = logRows[0].created_at.slice(0, 10);
    dateWindow = buildSevenDayDates(latestDate);
  }

  const dailyMap = new Map<string, DailySendMetric>();
  for (const d of dateWindow) {
    dailyMap.set(d, { date: d, sent: 0, failed: 0, opens: 0, clicks: 0 });
  }
  for (const log of logRows) {
    const day = log.created_at.slice(0, 10);
    const bucket = dailyMap.get(day);
    if (!bucket) continue;
    if (log.status === 'sent') {
      bucket.sent++;
    } else {
      bucket.failed++;
    }
    bucket.opens += log.open_count;
    bucket.clicks += log.click_count;
  }

  // Recent logs (latest 10)
  const recentLogsSql = `
    SELECT l.*, s.name AS site_name, s.slug AS site_slug,
           t.name AS template_name, t.key AS template_key
    FROM send_logs l
    LEFT JOIN sites s ON l.site_id = s.id
    LEFT JOIN templates t ON l.template_id = t.id
    ${siteFilter ? 'WHERE l.site_id = ?' : ''}
    ORDER BY l.created_at DESC
    LIMIT 10
  `;
  const { results: recentLogs } = await db
    .prepare(recentLogsSql)
    .bind(...siteBinds)
    .all<SendLogWithDetails>();

  // Upcoming pending jobs (next 10)
  const upcomingJobsSql = `
    SELECT sj.*, s.name AS site_name, s.slug AS site_slug,
           r.name AS rule_name, t.name AS template_name, t.key AS template_key
    FROM scheduled_jobs sj
    LEFT JOIN sites s ON sj.site_id = s.id
    LEFT JOIN rules r ON sj.rule_id = r.id
    LEFT JOIN templates t ON sj.template_id = t.id
    WHERE sj.status = 'pending' ${siteFilter ? 'AND sj.site_id = ?' : ''}
    ORDER BY sj.run_at ASC
    LIMIT 10
  `;
  const { results: rawUpcoming } = await db
    .prepare(upcomingJobsSql)
    .bind(...siteBinds)
    .all<
      ScheduledJobRow & {
        site_name?: string;
        site_slug?: string;
        rule_name?: string | null;
        template_name?: string;
        template_key?: string;
      }
    >();

  const upcomingJobs: ScheduledJobWithDetails[] = rawUpcoming.map((row) => ({
    ...mapJobRow(row),
    site_name: row.site_name,
    site_slug: row.site_slug,
    rule_name: row.rule_name,
    template_name: row.template_name,
    template_key: row.template_key,
  }));

  const payload: OverviewResponse = {
    totals: {
      sites: siteRows.length,
      templates: templateRows.length,
      active_rules: activeRules,
      pending_jobs: pendingJobs,
      total_sent: totalSent,
      total_failed: totalFailed,
      failed_count: totalFailed,
      success_rate: roundRate(totalSent, totalSent + totalFailed),
      unique_opens: uniqueOpens,
      unique_clicks: uniqueClicks,
      open_rate: roundRate(uniqueOpens, totalSent),
      click_rate: roundRate(uniqueClicks, totalSent),
      upcoming_campaigns_count: Number(upcomingCampaignsRow?.cnt ?? 0),
      total_contacts: Number(contactsCountRow?.cnt ?? 0),
    },
    by_site: bySite,
    by_country: byCountry,
    daily_metrics: Array.from(dailyMap.values()),
    recent_logs: recentLogs,
    upcoming_jobs: upcomingJobs,
  };

  return c.json(payload);
});

// ============================================================================
// Sites CRUD
// ============================================================================

function preserveSecretField(
  incoming: string | null | undefined,
  existing: string | null | undefined
): string | null {
  if (incoming === null) return null;
  if (
    incoming === undefined ||
    incoming === '' ||
    incoming === REDACTED_SECRET_PLACEHOLDER ||
    incoming.startsWith('••') ||
    incoming.startsWith('***')
  ) {
    return existing ?? null;
  }
  return incoming.trim();
}

function clampQuietMinutes(val: number | undefined, fallback: number): number {
  if (val === undefined || !Number.isFinite(Number(val))) return fallback;
  return Math.min(1439, Math.max(0, Math.floor(Number(val))));
}

function sanitizeSiteResponse(row: SiteRow) {
  const mapped = mapSiteRow(row);
  return {
    ...mapped,
    provider_config: redactProviderConfig(mapped.provider_config, 'mask'),
    marketing_provider_config: redactProviderConfig(mapped.marketing_provider_config ?? {}, 'mask'),
    data_hook_secret: mapped.data_hook_secret ? REDACTED_SECRET_PLACEHOLDER : null,
    outbound_webhook_secret: mapped.outbound_webhook_secret ? REDACTED_SECRET_PLACEHOLDER : null,
  };
}

app.get('/api/sites', async (c) => {
  const { results } = await c.env.DB.prepare('SELECT * FROM sites ORDER BY created_at ASC').all<SiteRow>();
  return c.json({ sites: results.map(sanitizeSiteResponse) });
});

app.get('/api/sites/:id', async (c) => {
  const id = c.req.param('id');
  const row = await c.env.DB.prepare('SELECT * FROM sites WHERE id = ? OR slug = ?')
    .bind(id, id)
    .first<SiteRow>();
  if (!row) return c.json({ error: 'Site not found' }, 404);
  return c.json({ site: sanitizeSiteResponse(row) });
});

app.post('/api/sites', async (c) => {
  const body = await c.req.json<CreateSiteRequest>().catch(() => null);
  if (!body) return c.json({ error: 'Invalid JSON body' }, 400);

  const slug = (body.slug ?? '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '-');
  const name = (body.name ?? '').trim();
  const domain = (body.domain ?? '').trim();
  const fromEmail = (body.from_email ?? '').trim();
  const fromName = (body.from_name ?? name).trim();
  const providerType: ProviderType = body.provider_type ?? c.env.DEFAULT_PROVIDER ?? 'cloudflare';

  if (!slug || !name || !domain || !fromEmail) {
    return c.json({ error: 'Required fields: slug, name, domain, from_email' }, 400);
  }
  if (!VALID_PROVIDERS.has(providerType)) {
    return c.json({ error: `Invalid provider_type: ${providerType}` }, 400);
  }

  const existing = await c.env.DB.prepare('SELECT id FROM sites WHERE slug = ?').bind(slug).first();
  if (existing) {
    return c.json({ error: `Site with slug "${slug}" already exists` }, 409);
  }

  const id = createId('site');
  const apiKey = createApiKey();
  const createdAt = nowIso();
  const providerConfigJson = JSON.stringify(body.provider_config ?? {});
  const defaultTimezone = body.default_timezone?.trim() || null;
  const quietHoursStart = clampQuietMinutes(body.quiet_hours_start, 1320);
  const quietHoursEnd = clampQuietMinutes(body.quiet_hours_end, 480);
  const marketingPostalAddress = body.marketing_postal_address?.trim() || null;
  const marketingFromEmail = body.marketing_from_email?.trim() || null;
  const marketingProviderType =
    body.marketing_provider_type && VALID_PROVIDERS.has(body.marketing_provider_type)
      ? body.marketing_provider_type
      : null;
  const marketingProviderConfigJson = JSON.stringify(body.marketing_provider_config ?? {});
  const dataHookUrl = body.data_hook_url?.trim() || null;
  const dataHookSecret = body.data_hook_secret?.trim() || null;
  const outboundWebhookUrl = body.outbound_webhook_url?.trim() || null;
  const outboundWebhookSecret = body.outbound_webhook_secret?.trim() || null;
  const maxMarketing24h = Math.max(0, Math.floor(Number(body.max_marketing_per_24h ?? 0) || 0));
  const maxMarketing7d = Math.max(0, Math.floor(Number(body.max_marketing_per_7d ?? 0) || 0));

  await c.env.DB.prepare(
    `INSERT INTO sites (
      id, slug, name, domain, from_email, from_name, provider_type, provider_config_json, api_key,
      default_timezone, quiet_hours_start, quiet_hours_end, marketing_postal_address,
      marketing_from_email, marketing_provider_type, marketing_provider_config_json,
      data_hook_url, data_hook_secret, outbound_webhook_url, outbound_webhook_secret,
      max_marketing_per_24h, max_marketing_per_7d,
      created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(
      id,
      slug,
      name,
      domain,
      fromEmail,
      fromName,
      providerType,
      providerConfigJson,
      apiKey,
      defaultTimezone,
      quietHoursStart,
      quietHoursEnd,
      marketingPostalAddress,
      marketingFromEmail,
      marketingProviderType,
      marketingProviderConfigJson,
      dataHookUrl,
      dataHookSecret,
      outboundWebhookUrl,
      outboundWebhookSecret,
      maxMarketing24h,
      maxMarketing7d,
      createdAt
    )
    .run();

  const created = await c.env.DB.prepare('SELECT * FROM sites WHERE id = ?').bind(id).first<SiteRow>();
  return c.json({ site: sanitizeSiteResponse(created!) }, 201);
});

app.put('/api/sites/:id', async (c) => {
  const idParam = c.req.param('id');
  const existing = await c.env.DB.prepare('SELECT * FROM sites WHERE id = ? OR slug = ?')
    .bind(idParam, idParam)
    .first<SiteRow>();
  if (!existing) return c.json({ error: 'Site not found' }, 404);

  const body = await c.req.json<UpdateSiteRequest>().catch(() => null);
  if (!body) return c.json({ error: 'Invalid JSON body' }, 400);

  const providerType = body.provider_type ?? existing.provider_type;
  if (!VALID_PROVIDERS.has(providerType)) {
    return c.json({ error: `Invalid provider_type: ${providerType}` }, 400);
  }
  if (
    body.marketing_provider_type !== undefined &&
    body.marketing_provider_type !== null &&
    !VALID_PROVIDERS.has(body.marketing_provider_type)
  ) {
    return c.json({ error: `Invalid marketing_provider_type: ${body.marketing_provider_type}` }, 400);
  }

  const name = body.name !== undefined ? body.name.trim() : existing.name;
  const domain = body.domain !== undefined ? body.domain.trim() : existing.domain;
  const fromEmail = body.from_email !== undefined ? body.from_email.trim() : existing.from_email;
  const fromName = body.from_name !== undefined ? body.from_name.trim() : existing.from_name;
  const existingConfig = safeJsonParse<ProviderConfig>(existing.provider_config_json, {});
  const providerConfigJson =
    body.provider_config !== undefined
      ? JSON.stringify(mergeProviderConfigSecrets(body.provider_config, existingConfig))
      : existing.provider_config_json;

  const defaultTimezone =
    body.default_timezone !== undefined
      ? body.default_timezone?.trim() || null
      : (existing.default_timezone ?? null);
  const quietHoursStart = clampQuietMinutes(body.quiet_hours_start, existing.quiet_hours_start ?? 1320);
  const quietHoursEnd = clampQuietMinutes(body.quiet_hours_end, existing.quiet_hours_end ?? 480);
  const marketingPostalAddress =
    body.marketing_postal_address !== undefined
      ? body.marketing_postal_address?.trim() || null
      : (existing.marketing_postal_address ?? null);
  const marketingFromEmail =
    body.marketing_from_email !== undefined
      ? body.marketing_from_email?.trim() || null
      : (existing.marketing_from_email ?? null);
  const marketingProviderType =
    body.marketing_provider_type !== undefined
      ? body.marketing_provider_type
      : (existing.marketing_provider_type ?? null);
  const existingMktConfig = safeJsonParse<ProviderConfig>(existing.marketing_provider_config_json, {});
  const marketingProviderConfigJson =
    body.marketing_provider_config !== undefined
      ? JSON.stringify(mergeProviderConfigSecrets(body.marketing_provider_config, existingMktConfig))
      : (existing.marketing_provider_config_json ?? '{}');
  const dataHookUrl =
    body.data_hook_url !== undefined
      ? body.data_hook_url?.trim() || null
      : (existing.data_hook_url ?? null);
  const dataHookSecret = preserveSecretField(body.data_hook_secret, existing.data_hook_secret);
  const outboundWebhookUrl =
    body.outbound_webhook_url !== undefined
      ? body.outbound_webhook_url?.trim() || null
      : (existing.outbound_webhook_url ?? null);
  const outboundWebhookSecret = preserveSecretField(
    body.outbound_webhook_secret,
    existing.outbound_webhook_secret
  );
  const maxMarketing24h =
    body.max_marketing_per_24h !== undefined
      ? Math.max(0, Math.floor(Number(body.max_marketing_per_24h) || 0))
      : (existing.max_marketing_per_24h ?? 0);
  const maxMarketing7d =
    body.max_marketing_per_7d !== undefined
      ? Math.max(0, Math.floor(Number(body.max_marketing_per_7d) || 0))
      : (existing.max_marketing_per_7d ?? 0);

  await c.env.DB.prepare(
    `UPDATE sites
     SET name = ?, domain = ?, from_email = ?, from_name = ?, provider_type = ?, provider_config_json = ?,
         default_timezone = ?, quiet_hours_start = ?, quiet_hours_end = ?, marketing_postal_address = ?,
         marketing_from_email = ?, marketing_provider_type = ?, marketing_provider_config_json = ?,
         data_hook_url = ?, data_hook_secret = ?, outbound_webhook_url = ?, outbound_webhook_secret = ?,
         max_marketing_per_24h = ?, max_marketing_per_7d = ?
     WHERE id = ?`
  )
    .bind(
      name,
      domain,
      fromEmail,
      fromName,
      providerType,
      providerConfigJson,
      defaultTimezone,
      quietHoursStart,
      quietHoursEnd,
      marketingPostalAddress,
      marketingFromEmail,
      marketingProviderType,
      marketingProviderConfigJson,
      dataHookUrl,
      dataHookSecret,
      outboundWebhookUrl,
      outboundWebhookSecret,
      maxMarketing24h,
      maxMarketing7d,
      existing.id
    )
    .run();

  const updated = await c.env.DB.prepare('SELECT * FROM sites WHERE id = ?').bind(existing.id).first<SiteRow>();
  return c.json({ site: sanitizeSiteResponse(updated!) });
});

app.delete('/api/sites/:id', async (c) => {
  const idParam = c.req.param('id');
  const existing = await c.env.DB.prepare('SELECT id FROM sites WHERE id = ? OR slug = ?')
    .bind(idParam, idParam)
    .first<{ id: string }>();
  if (!existing) return c.json({ error: 'Site not found' }, 404);

  await c.env.DB.prepare('DELETE FROM sites WHERE id = ?').bind(existing.id).run();
  return c.json({ ok: true, id: existing.id });
});

app.post('/api/sites/:id/rotate-key', async (c) => {
  const idParam = c.req.param('id');
  const existing = await c.env.DB.prepare('SELECT * FROM sites WHERE id = ? OR slug = ?')
    .bind(idParam, idParam)
    .first<SiteRow>();
  if (!existing) return c.json({ error: 'Site not found' }, 404);

  const newKey = createApiKey();
  await c.env.DB.prepare('UPDATE sites SET api_key = ? WHERE id = ?').bind(newKey, existing.id).run();
  const updated = await c.env.DB.prepare('SELECT * FROM sites WHERE id = ?').bind(existing.id).first<SiteRow>();
  return c.json({ site: sanitizeSiteResponse(updated!) });
});

// ============================================================================
// Templates CRUD + Per-Template Stats + Multi-Locale Variants + Test Send
// ============================================================================

app.get('/api/templates', async (c) => {
  const db = c.env.DB;
  const siteFilter = await resolveOptionalSiteFilter(db, c.req.query('site_id'), c.req.query('site'));
  const status = c.req.query('status')?.trim();
  const q = c.req.query('q')?.trim();

  const clauses: string[] = [];
  const binds: unknown[] = [];

  if (siteFilter) {
    clauses.push('site_id = ?');
    binds.push(siteFilter);
  }
  if (status === 'draft' || status === 'published') {
    clauses.push('status = ?');
    binds.push(status);
  }
  if (q) {
    clauses.push('(name LIKE ? OR key LIKE ? OR subject LIKE ?)');
    const like = `%${q}%`;
    binds.push(like, like, like);
  }

  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const { results: templateRows } = await db
    .prepare(`SELECT * FROM templates ${where} ORDER BY updated_at DESC`)
    .bind(...binds)
    .all<TemplateRow>();

  // Aggregate per-template stats (sent_count, open_rate, pending_count, rule_count)
  const statSiteWhere = siteFilter ? 'WHERE site_id = ?' : '';
  const statBinds = siteFilter ? [siteFilter] : [];

  const { results: logStats } = await db
    .prepare(
      `SELECT template_id,
              SUM(CASE WHEN status = 'sent' THEN 1 ELSE 0 END) AS sent_count,
              SUM(CASE WHEN status = 'sent' AND open_count > 0 THEN 1 ELSE 0 END) AS unique_opens
       FROM send_logs
       ${statSiteWhere}
       GROUP BY template_id`
    )
    .bind(...statBinds)
    .all<{ template_id: string | null; sent_count: number; unique_opens: number }>();

  const { results: jobStats } = await db
    .prepare(
      `SELECT template_id, COUNT(*) AS pending_count
       FROM scheduled_jobs
       WHERE status = 'pending' ${siteFilter ? 'AND site_id = ?' : ''}
       GROUP BY template_id`
    )
    .bind(...statBinds)
    .all<{ template_id: string; pending_count: number }>();

  const { results: ruleStats } = await db
    .prepare(
      `SELECT template_id, COUNT(*) AS rule_count
       FROM rules
       ${statSiteWhere}
       GROUP BY template_id`
    )
    .bind(...statBinds)
    .all<{ template_id: string; rule_count: number }>();

  const logStatMap = new Map(
    logStats.filter((r) => r.template_id).map((r) => [r.template_id!, r])
  );
  const jobStatMap = new Map(jobStats.map((r) => [r.template_id, Number(r.pending_count ?? 0)]));
  const ruleStatMap = new Map(ruleStats.map((r) => [r.template_id, Number(r.rule_count ?? 0)]));

  const templates: TemplateWithStats[] = templateRows.map((row) => {
    const base = mapTemplateRow(row);
    const lStat = logStatMap.get(row.id);
    const sentCount = Number(lStat?.sent_count ?? 0);
    const uniqueOpens = Number(lStat?.unique_opens ?? 0);

    return {
      ...base,
      sent_count: sentCount,
      pending_count: jobStatMap.get(row.id) ?? 0,
      open_rate: roundRate(uniqueOpens, sentCount),
      rule_count: ruleStatMap.get(row.id) ?? 0,
    };
  });

  return c.json({ templates });
});

app.post('/api/templates/preview', async (c) => {
  const body = await c.req.json<TemplatePreviewRequest>().catch(() => null);
  if (!body) return c.json({ error: 'Invalid JSON body' }, 400);

  const resolved = resolveTemplateVariant(
    {
      subject: body.subject ?? '',
      html_body: body.html_body ?? '',
      text_body: body.text_body ?? '',
      variants: body.variants ?? {},
      base_locale: body.base_locale ?? null,
    },
    body.locale
  );

  try {
    const rendered = renderEmail({
      subject: resolved.subject,
      htmlBody: resolved.html_body,
      textBody: resolved.text_body,
      vars: body.vars ?? {},
      locale: body.locale ?? body.base_locale ?? 'en',
      currency: body.currency ?? null,
      dir: resolved.dir,
      enableTracking: false,
    });

    const resp: TemplatePreviewResponse = {
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
      matched_locale: resolved.matched_locale ?? body.base_locale ?? 'default',
      dir: rendered.dir,
    };
    return c.json(resp);
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : 'Template preview failed' }, 400);
  }
});

app.get('/api/templates/:id', async (c) => {
  const row = await c.env.DB.prepare('SELECT * FROM templates WHERE id = ?')
    .bind(c.req.param('id'))
    .first<TemplateRow>();
  if (!row) return c.json({ error: 'Template not found' }, 404);
  return c.json({ template: mapTemplateRow(row) });
});

app.post('/api/templates', async (c) => {
  const body = await c.req.json<CreateTemplateRequest>().catch(() => null);
  if (!body) return c.json({ error: 'Invalid JSON body' }, 400);

  const site = await resolveSite(c.env.DB, { site: body.site_id });
  if (!site) return c.json({ error: 'Site not found' }, 404);

  const key = (body.key ?? '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_');
  const name = (body.name ?? '').trim();
  const subject = (body.subject ?? '').trim();
  const htmlBody = body.html_body ?? '';
  const textBody = body.text_body ?? '';
  const variants: TemplateVariantsMap = body.variants ?? {};
  const category: EmailCategory = body.category === 'transactional' ? 'transactional' : 'marketing';
  const baseLocale = body.base_locale?.trim() || null;
  const status = body.status === 'published' ? 'published' : 'draft';

  if (!key || !name || !subject) {
    return c.json({ error: 'Required fields: site_id, key, name, subject' }, 400);
  }

  const dup = await c.env.DB.prepare('SELECT id FROM templates WHERE site_id = ? AND key = ?')
    .bind(site.id, key)
    .first();
  if (dup) {
    return c.json({ error: `Template key "${key}" already exists for this site` }, 409);
  }

  const variables =
    Array.isArray(body.variables) && body.variables.length > 0
      ? body.variables
      : extractVariables(subject, htmlBody, textBody, ...extractVariantSources(variants));

  const id = createId('tpl');
  const now = nowIso();

  await c.env.DB.prepare(
    `INSERT INTO templates (
      id, site_id, key, name, subject, html_body, text_body,
      variables_json, variants_json, category, base_locale, status, updated_at, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(
      id,
      site.id,
      key,
      name,
      subject,
      htmlBody,
      textBody,
      JSON.stringify(variables),
      JSON.stringify(variants),
      category,
      baseLocale,
      status,
      now,
      now
    )
    .run();

  const created = await c.env.DB.prepare('SELECT * FROM templates WHERE id = ?').bind(id).first<TemplateRow>();
  return c.json({ template: mapTemplateRow(created!) }, 201);
});

app.put('/api/templates/:id', async (c) => {
  const id = c.req.param('id');
  const existing = await c.env.DB.prepare('SELECT * FROM templates WHERE id = ?')
    .bind(id)
    .first<TemplateRow>();
  if (!existing) return c.json({ error: 'Template not found' }, 404);

  const body = await c.req.json<UpdateTemplateRequest>().catch(() => null);
  if (!body) return c.json({ error: 'Invalid JSON body' }, 400);

  const nextCategory: EmailCategory =
    body.category === 'transactional' || body.category === 'marketing'
      ? body.category
      : (existing.category ?? 'marketing');

  // Guard: prevent changing template category while active pending jobs or scheduled/sending campaigns exist
  if (body.category !== undefined && nextCategory !== (existing.category ?? 'marketing')) {
    const activeJob = await c.env.DB.prepare(
      "SELECT id FROM scheduled_jobs WHERE template_id = ? AND status = 'pending' LIMIT 1"
    )
      .bind(id)
      .first();
    const activeCmp = await c.env.DB.prepare(
      "SELECT id FROM campaigns WHERE template_id = ? AND status IN ('scheduled', 'sending') LIMIT 1"
    )
      .bind(id)
      .first();
    if (activeJob || activeCmp) {
      return c.json(
        { error: 'Cannot change template category while pending jobs or active campaigns reference this template' },
        409
      );
    }
  }

  const key = body.key !== undefined ? body.key.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_') : existing.key;
  const name = body.name !== undefined ? body.name.trim() : existing.name;
  const subject = body.subject !== undefined ? body.subject.trim() : existing.subject;
  const htmlBody = body.html_body !== undefined ? body.html_body : existing.html_body;
  const textBody = body.text_body !== undefined ? body.text_body : existing.text_body;
  const baseLocale =
    body.base_locale !== undefined ? (body.base_locale?.trim() || null) : (existing.base_locale ?? null);
  const status = body.status === 'draft' || body.status === 'published' ? body.status : existing.status;

  const existingVariants = safeJsonParse<TemplateVariantsMap>(existing.variants_json, {});
  const variants = body.variants !== undefined ? body.variants : existingVariants;

  const variables =
    body.variables !== undefined
      ? body.variables
      : extractVariables(subject, htmlBody, textBody, ...extractVariantSources(variants));

  const updatedAt = nowIso();

  await c.env.DB.prepare(
    `UPDATE templates
     SET key = ?, name = ?, subject = ?, html_body = ?, text_body = ?,
         variables_json = ?, variants_json = ?, category = ?, base_locale = ?, status = ?, updated_at = ?
     WHERE id = ?`
  )
    .bind(
      key,
      name,
      subject,
      htmlBody,
      textBody,
      JSON.stringify(variables),
      JSON.stringify(variants),
      nextCategory,
      baseLocale,
      status,
      updatedAt,
      id
    )
    .run();

  const updated = await c.env.DB.prepare('SELECT * FROM templates WHERE id = ?').bind(id).first<TemplateRow>();
  return c.json({ template: mapTemplateRow(updated!) });
});

app.delete('/api/templates/:id', async (c) => {
  const id = c.req.param('id');
  const existing = await c.env.DB.prepare('SELECT id FROM templates WHERE id = ?').bind(id).first();
  if (!existing) return c.json({ error: 'Template not found' }, 404);

  await c.env.DB.prepare('DELETE FROM templates WHERE id = ?').bind(id).run();
  return c.json({ ok: true, id });
});

app.post('/api/templates/:id/test-send', async (c) => {
  const id = c.req.param('id');
  const template = await c.env.DB.prepare('SELECT * FROM templates WHERE id = ?')
    .bind(id)
    .first<TemplateRow>();
  if (!template) return c.json({ error: 'Template not found' }, 404);

  const site = await c.env.DB.prepare('SELECT * FROM sites WHERE id = ?')
    .bind(template.site_id)
    .first<SiteRow>();
  if (!site) return c.json({ error: 'Parent site not found' }, 404);

  const body = await c.req.json<SendTestEmailRequest>().catch(() => null);
  const recipient = body?.recipient_email?.trim().toLowerCase();
  if (!recipient || !recipient.includes('@')) {
    return c.json({ error: 'Valid recipient_email is required' }, 400);
  }

  const logId = createId('log');
  const publicUrl = resolvePublicUrl(c.req.url, c.env);
  const vars = normalizeVars(body?.vars);
  const locale = (body?.locale || vars.locale || '').trim() || null;
  const country = (vars.country || vars.market || '').trim().toUpperCase() || null;

  const variants = safeJsonParse<TemplateVariantsMap>(template.variants_json, {});
  const resolved = resolveTemplateVariant(
    {
      subject: template.subject,
      html_body: template.html_body,
      text_body: template.text_body,
      variants,
    },
    locale
  );

  const category: EmailCategory = template.category ?? 'marketing';
  const matchedLocale = resolved.matched_locale ?? template.base_locale ?? 'default';
  const enableTracking = category === 'marketing';

  const rendered = renderEmail({
    subject: resolved.subject,
    htmlBody: resolved.html_body,
    textBody: resolved.text_body,
    vars,
    locale: locale ?? template.base_locale ?? 'en',
    currency: vars.currency ?? null,
    dir: resolved.dir,
    logId,
    publicUrl,
    enableTracking,
  });

  const trackingSecret = c.env.TRACKING_SECRET || site.api_key;
  const signedHtml = enableTracking
    ? await signTrackingLinksInHtml(rendered.html, logId, publicUrl, trackingSecret)
    : rendered.html;

  const providerConfig = safeJsonParse<ProviderConfig>(site.provider_config_json, {});
  const sendResult = await sendWithProvider(
    site.provider_type,
    {
      fromEmail: site.from_email,
      fromName: site.from_name,
      to: recipient,
      subject: rendered.subject,
      html: signedHtml,
      text: rendered.text,
      metadata: {
        site_id: site.id,
        template_id: template.id,
        log_id: logId,
        test_send: 'true',
      },
    },
    providerConfig,
    c.env
  );

  const timestamp = nowIso();
  const status = sendResult.ok ? 'sent' : 'failed';
  const errorMessage = sendResult.ok ? null : (sendResult.error ?? 'Provider delivery failed');

  await c.env.DB.prepare(
    `INSERT INTO send_logs (
      id, site_id, job_id, template_id, recipient_email, subject,
      provider_type, status, open_count, click_count, first_opened_at, last_opened_at,
      country, locale, matched_locale, category, error_message, created_at
    ) VALUES (?, ?, NULL, ?, ?, ?, ?, ?, 0, 0, NULL, NULL, ?, ?, ?, ?, ?, ?)`
  )
    .bind(
      logId,
      site.id,
      template.id,
      recipient,
      rendered.subject,
      site.provider_type,
      status,
      country,
      locale,
      matchedLocale,
      category,
      errorMessage,
      timestamp
    )
    .run();

  const log: SendLogRow = {
    id: logId,
    site_id: site.id,
    job_id: null,
    template_id: template.id,
    recipient_email: recipient,
    subject: rendered.subject,
    provider_type: site.provider_type,
    status,
    open_count: 0,
    click_count: 0,
    first_opened_at: null,
    last_opened_at: null,
    country,
    locale,
    matched_locale: matchedLocale,
    category,
    error_message: errorMessage,
    created_at: timestamp,
  };

  const response: SendTestEmailResponse & { provider_message_id?: string } = {
    ok: sendResult.ok,
    log,
    rendered_subject: rendered.subject,
    rendered_html: signedHtml,
    provider_note: sendResult.note ?? sendResult.error,
    ...(sendResult.messageId ? { provider_message_id: sendResult.messageId } : {}),
  };

  return c.json(response, sendResult.ok ? 200 : 502);
});

// ============================================================================
// Rules CRUD (V1.1: conditions_json)
// ============================================================================

app.get('/api/rules', async (c) => {
  const db = c.env.DB;
  const siteFilter = await resolveOptionalSiteFilter(db, c.req.query('site_id'), c.req.query('site'));
  const enabledParam = c.req.query('enabled');

  const clauses: string[] = [];
  const binds: unknown[] = [];

  if (siteFilter) {
    clauses.push('r.site_id = ?');
    binds.push(siteFilter);
  }
  if (enabledParam === 'true' || enabledParam === '1') {
    clauses.push('r.enabled = 1');
  } else if (enabledParam === 'false' || enabledParam === '0') {
    clauses.push('r.enabled = 0');
  }

  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const { results } = await db
    .prepare(
      `SELECT r.*, t.name AS template_name, t.key AS template_key, t.category AS template_category,
              seg.name AS segment_name, s.name AS site_name
       FROM rules r
       LEFT JOIN templates t ON r.template_id = t.id
       LEFT JOIN segments seg ON r.segment_id = seg.id
       LEFT JOIN sites s ON r.site_id = s.id
       ${where}
       ORDER BY r.created_at DESC`
    )
    .bind(...binds)
    .all<
      RuleRow & {
        template_name?: string;
        template_key?: string;
        template_category?: EmailCategory;
        segment_name?: string | null;
        site_name?: string;
      }
    >();

  const rules: RuleWithTemplate[] = results.map((row) => ({
    ...mapRuleRow(row),
    category: row.template_category ?? 'marketing',
    template_name: row.template_name,
    template_key: row.template_key,
    template_category: row.template_category ?? 'marketing',
    segment_name: row.segment_name ?? null,
    site_name: row.site_name,
  }));

  return c.json({ rules });
});

app.get('/api/rules/:id', async (c) => {
  const row = await c.env.DB.prepare('SELECT * FROM rules WHERE id = ?')
    .bind(c.req.param('id'))
    .first<RuleRow>();
  if (!row) return c.json({ error: 'Rule not found' }, 404);
  return c.json({ rule: mapRuleRow(row) });
});

app.post('/api/rules', async (c) => {
  const body = await c.req.json<CreateRuleRequest>().catch(() => null);
  if (!body) return c.json({ error: 'Invalid JSON body' }, 400);

  const site = await resolveSite(c.env.DB, { site: body.site_id });
  if (!site) return c.json({ error: 'Site not found' }, 404);

  const name = (body.name ?? '').trim();
  const triggerEvent = (body.trigger_event ?? '').trim();
  const templateId = (body.template_id ?? '').trim();
  const delayMinutes = Math.max(0, Math.floor(Number(body.delay_minutes ?? 0)));
  const cancelOnEvent = body.cancel_on_event ? body.cancel_on_event.trim() : null;
  const condCheck = validateConditionsInput(body.conditions);
  if (!condCheck.ok) {
    return c.json({ error: condCheck.error }, 400);
  }
  const conditions = condCheck.value;
  const segmentId = body.segment_id ? body.segment_id.trim() : null;
  const useDataHook = body.use_data_hook ? 1 : 0;
  const enabled = body.enabled === false ? 0 : 1;

  if (!name || !triggerEvent || !templateId) {
    return c.json({ error: 'Required fields: site_id, name, trigger_event, template_id' }, 400);
  }

  const tpl = await c.env.DB.prepare('SELECT id, category FROM templates WHERE id = ? AND site_id = ?')
    .bind(templateId, site.id)
    .first<{ id: string; category?: EmailCategory }>();
  if (!tpl) {
    return c.json({ error: 'Template not found for this site' }, 404);
  }

  if (segmentId) {
    const seg = await c.env.DB.prepare('SELECT id FROM segments WHERE id = ? AND site_id = ?')
      .bind(segmentId, site.id)
      .first();
    if (!seg) return c.json({ error: 'Segment not found for this site' }, 404);
  }

  const id = createId('rule');
  const now = nowIso();

  await c.env.DB.prepare(
    `INSERT INTO rules (
      id, site_id, name, trigger_event, template_id, delay_minutes,
      cancel_on_event, conditions_json, segment_id, use_data_hook, enabled, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(
      id,
      site.id,
      name,
      triggerEvent,
      templateId,
      delayMinutes,
      cancelOnEvent,
      JSON.stringify(conditions),
      segmentId,
      useDataHook,
      enabled,
      now,
      now
    )
    .run();

  const created = await c.env.DB.prepare('SELECT * FROM rules WHERE id = ?').bind(id).first<RuleRow>();
  return c.json({ rule: { ...mapRuleRow(created!), category: tpl.category ?? 'marketing' } }, 201);
});

async function handleUpdateRule(c: {
  req: { param: (k: string) => string; json: <T>() => Promise<T> };
  env: WorkerEnv;
  json: (data: unknown, status?: number) => Response;
}) {
  const id = c.req.param('id');
  const existing = await c.env.DB.prepare('SELECT * FROM rules WHERE id = ?').bind(id).first<RuleRow>();
  if (!existing) return c.json({ error: 'Rule not found' }, 404);

  const body = await c.req.json<UpdateRuleRequest>().catch(() => null);
  if (!body) return c.json({ error: 'Invalid JSON body' }, 400);

  const name = body.name !== undefined ? body.name.trim() : existing.name;
  const triggerEvent = body.trigger_event !== undefined ? body.trigger_event.trim() : existing.trigger_event;
  const templateId = body.template_id !== undefined ? body.template_id.trim() : existing.template_id;
  if (body.template_id !== undefined && templateId !== existing.template_id) {
    const ownedTpl = await c.env.DB.prepare('SELECT id FROM templates WHERE id = ? AND site_id = ?')
      .bind(templateId, existing.site_id)
      .first();
    if (!ownedTpl) {
      return c.json({ error: 'Template not found for this site' }, 404);
    }
  }
  const delayMinutes =
    body.delay_minutes !== undefined
      ? Math.max(0, Math.floor(Number(body.delay_minutes)))
      : existing.delay_minutes;
  const cancelOnEvent =
    body.cancel_on_event !== undefined
      ? body.cancel_on_event
        ? body.cancel_on_event.trim()
        : null
      : existing.cancel_on_event;
  let conditionsJson = existing.conditions_json ?? '[]';
  if (body.conditions !== undefined) {
    const condCheck = validateConditionsInput(body.conditions);
    if (!condCheck.ok) {
      return c.json({ error: condCheck.error }, 400);
    }
    conditionsJson = JSON.stringify(condCheck.value);
  }
  let segmentId = existing.segment_id ?? null;
  if (body.segment_id !== undefined) {
    segmentId = body.segment_id ? body.segment_id.trim() : null;
    if (segmentId) {
      const ownedSeg = await c.env.DB.prepare('SELECT id FROM segments WHERE id = ? AND site_id = ?')
        .bind(segmentId, existing.site_id)
        .first();
      if (!ownedSeg) return c.json({ error: 'Segment not found for this site' }, 404);
    }
  }
  const useDataHook =
    body.use_data_hook !== undefined ? (body.use_data_hook ? 1 : 0) : (existing.use_data_hook ?? 0);
  const enabled = body.enabled !== undefined ? (body.enabled ? 1 : 0) : existing.enabled;
  const updatedAt = nowIso();

  await c.env.DB.prepare(
    `UPDATE rules
     SET name = ?, trigger_event = ?, template_id = ?, delay_minutes = ?,
         cancel_on_event = ?, conditions_json = ?, segment_id = ?, use_data_hook = ?, enabled = ?, updated_at = ?
     WHERE id = ?`
  )
    .bind(
      name,
      triggerEvent,
      templateId,
      delayMinutes,
      cancelOnEvent,
      conditionsJson,
      segmentId,
      useDataHook,
      enabled,
      updatedAt,
      id
    )
    .run();

  const updated = await c.env.DB.prepare('SELECT * FROM rules WHERE id = ?').bind(id).first<RuleRow>();
  return c.json({ rule: mapRuleRow(updated!) });
}

app.put('/api/rules/:id', (c) => handleUpdateRule(c as never));
app.patch('/api/rules/:id', (c) => handleUpdateRule(c as never));

app.delete('/api/rules/:id', async (c) => {
  const id = c.req.param('id');
  const existing = await c.env.DB.prepare('SELECT id FROM rules WHERE id = ?').bind(id).first();
  if (!existing) return c.json({ error: 'Rule not found' }, 404);

  await c.env.DB.prepare('DELETE FROM rules WHERE id = ?').bind(id).run();
  return c.json({ ok: true, id });
});

// ============================================================================
// Contacts Directory API (V1.1)
// ============================================================================

app.get('/api/contacts', async (c) => {
  const db = c.env.DB;
  const siteFilter = await resolveOptionalSiteFilter(db, c.req.query('site_id'), c.req.query('site'));
  const country = c.req.query('country')?.trim();
  const locale = c.req.query('locale')?.trim();
  const unsubscribed = c.req.query('unsubscribed')?.trim();
  const q = c.req.query('q')?.trim();
  const limit = Math.min(Math.max(Number(c.req.query('limit') ?? 100) || 100, 1), 500);

  const clauses: string[] = [];
  const binds: unknown[] = [];

  if (siteFilter) {
    clauses.push('ct.site_id = ?');
    binds.push(siteFilter);
  }
  if (country && country !== 'all') {
    clauses.push('UPPER(ct.country) = UPPER(?)');
    binds.push(country);
  }
  if (locale && locale !== 'all') {
    clauses.push('LOWER(ct.locale) = LOWER(?)');
    binds.push(locale);
  }
  if (unsubscribed === 'true' || unsubscribed === '1') {
    clauses.push('ct.unsubscribed = 1');
  } else if (unsubscribed === 'false' || unsubscribed === '0') {
    clauses.push('ct.unsubscribed = 0');
  }
  if (q) {
    clauses.push('(ct.email LIKE ? OR ct.name LIKE ? OR ct.traits_json LIKE ?)');
    const like = `%${q}%`;
    binds.push(like, like, like);
  }

  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  binds.push(limit);

  const { results } = await db
    .prepare(
      `SELECT ct.*, s.name AS site_name, s.slug AS site_slug
       FROM contacts ct
       LEFT JOIN sites s ON ct.site_id = s.id
       ${where}
       ORDER BY ct.updated_at DESC
       LIMIT ?`
    )
    .bind(...binds)
    .all<ContactRow & { site_name?: string; site_slug?: string }>();

  // Attach tags from contact_tags
  const tagsByContact = new Map<string, string[]>();
  if (results.length > 0) {
    const tagWhere = siteFilter ? 'WHERE site_id = ?' : '';
    const tagBinds = siteFilter ? [siteFilter] : [];
    const { results: tagRows } = await db
      .prepare(`SELECT contact_id, tag FROM contact_tags ${tagWhere} ORDER BY tag ASC`)
      .bind(...tagBinds)
      .all<{ contact_id: string; tag: string }>();
    for (const tr of tagRows) {
      const list = tagsByContact.get(tr.contact_id) ?? [];
      list.push(tr.tag);
      tagsByContact.set(tr.contact_id, list);
    }
  }

  const contacts: ContactWithSite[] = results.map((row) => ({
    ...mapContactRow(row),
    tags: tagsByContact.get(row.id) ?? [],
    site_name: row.site_name,
    site_slug: row.site_slug,
  }));

  return c.json({ contacts });
});

app.post('/api/contacts', async (c) => {
  const body = await c.req.json<CreateContactRequest>().catch(() => null);
  if (!body) return c.json({ error: 'Invalid JSON body' }, 400);

  const site = await resolveSite(c.env.DB, { site: body.site_id });
  if (!site) return c.json({ error: 'Site not found' }, 404);

  const email = (body.email ?? '').trim().toLowerCase();
  if (!email || !email.includes('@')) {
    return c.json({ error: 'Valid email is required' }, 400);
  }

  const name = body.name ? body.name.trim() : null;
  const country = body.country ? body.country.trim().toUpperCase() : null;
  const locale = body.locale ? body.locale.trim() : null;
  const timezone = body.timezone ? body.timezone.trim() : null;
  const currency = body.currency ? body.currency.trim().toUpperCase() : null;
  const traitsJson = JSON.stringify(body.traits ?? {});
  const unsubscribed = body.unsubscribed ? 1 : 0;
  const marketingEligible = body.marketing_eligible === false ? 0 : 1;
  const now = nowIso();

  const existing = await c.env.DB.prepare('SELECT * FROM contacts WHERE site_id = ? AND LOWER(email) = ?')
    .bind(site.id, email)
    .first<ContactRow>();

  if (existing) {
    await c.env.DB.prepare(
      `UPDATE contacts
       SET name = ?, country = ?, locale = ?, timezone = ?, currency = ?,
           traits_json = ?, unsubscribed = ?, marketing_eligible = ?, updated_at = ?
       WHERE id = ?`
    )
      .bind(
        name ?? existing.name,
        country ?? existing.country,
        locale ?? existing.locale,
        timezone ?? existing.timezone ?? null,
        currency ?? existing.currency ?? null,
        body.traits !== undefined ? traitsJson : existing.traits_json,
        body.unsubscribed !== undefined ? unsubscribed : existing.unsubscribed,
        body.marketing_eligible !== undefined ? marketingEligible : (existing.marketing_eligible ?? 1),
        now,
        existing.id
      )
      .run();
    const updated = await c.env.DB.prepare('SELECT * FROM contacts WHERE id = ?')
      .bind(existing.id)
      .first<ContactRow>();
    return c.json({ contact: mapContactRow(updated!) });
  }

  const id = createId('ct');
  await c.env.DB.prepare(
    `INSERT INTO contacts (
      id, site_id, email, name, country, locale, timezone, currency,
      traits_json, unsubscribed, marketing_eligible, last_event, last_event_at, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?, ?)`
  )
    .bind(id, site.id, email, name, country, locale, timezone, currency, traitsJson, unsubscribed, marketingEligible, now, now)
    .run();

  const created = await c.env.DB.prepare('SELECT * FROM contacts WHERE id = ?').bind(id).first<ContactRow>();
  return c.json({ contact: mapContactRow(created!) }, 201);
});

async function handleUpdateContact(c: {
  req: { param: (k: string) => string; json: <T>() => Promise<T> };
  env: WorkerEnv;
  json: (data: unknown, status?: number) => Response;
}) {
  const id = c.req.param('id');
  const existing = await c.env.DB.prepare('SELECT * FROM contacts WHERE id = ?').bind(id).first<ContactRow>();
  if (!existing) return c.json({ error: 'Contact not found' }, 404);

  const body = await c.req.json<UpdateContactRequest>().catch(() => null);
  if (!body) return c.json({ error: 'Invalid JSON body' }, 400);

  const name = body.name !== undefined ? (body.name ? body.name.trim() : null) : existing.name;
  const country =
    body.country !== undefined ? (body.country ? body.country.trim().toUpperCase() : null) : existing.country;
  const locale = body.locale !== undefined ? (body.locale ? body.locale.trim() : null) : existing.locale;
  const timezone =
    body.timezone !== undefined ? (body.timezone ? body.timezone.trim() : null) : (existing.timezone ?? null);
  const currency =
    body.currency !== undefined
      ? body.currency
        ? body.currency.trim().toUpperCase()
        : null
      : (existing.currency ?? null);
  const traitsJson = body.traits !== undefined ? JSON.stringify(body.traits) : existing.traits_json;
  const unsubscribed =
    body.unsubscribed !== undefined ? (body.unsubscribed ? 1 : 0) : existing.unsubscribed;
  const marketingEligible =
    body.marketing_eligible !== undefined
      ? body.marketing_eligible
        ? 1
        : 0
      : (existing.marketing_eligible ?? 1);
  const now = nowIso();

  await c.env.DB.prepare(
    `UPDATE contacts
     SET name = ?, country = ?, locale = ?, timezone = ?, currency = ?,
         traits_json = ?, unsubscribed = ?, marketing_eligible = ?, updated_at = ?
     WHERE id = ?`
  )
    .bind(name, country, locale, timezone, currency, traitsJson, unsubscribed, marketingEligible, now, id)
    .run();

  const updated = await c.env.DB.prepare('SELECT * FROM contacts WHERE id = ?').bind(id).first<ContactRow>();
  return c.json({ contact: mapContactRow(updated!) });
}

app.put('/api/contacts/:id', (c) => handleUpdateContact(c as never));
app.patch('/api/contacts/:id', (c) => handleUpdateContact(c as never));

app.delete('/api/contacts/:id', async (c) => {
  const id = c.req.param('id');
  const existing = await c.env.DB.prepare('SELECT id FROM contacts WHERE id = ?').bind(id).first();
  if (!existing) return c.json({ error: 'Contact not found' }, 404);

  await c.env.DB.prepare('DELETE FROM contacts WHERE id = ?').bind(id).run();
  return c.json({ ok: true, id });
});

app.post('/api/contacts/:id/tags', async (c) => {
  const id = c.req.param('id');
  const contact = await c.env.DB.prepare('SELECT * FROM contacts WHERE id = ?').bind(id).first<ContactRow>();
  if (!contact) return c.json({ error: 'Contact not found' }, 404);

  const body = await c.req.json<{ tag?: string }>().catch(() => null);
  const tag = (body?.tag ?? '').trim().toLowerCase().replace(/[^a-z0-9_.-]/g, '_');
  if (!tag) return c.json({ error: 'Valid tag is required' }, 400);

  await c.env.DB.prepare(
    'INSERT OR IGNORE INTO contact_tags (site_id, contact_id, tag, created_at) VALUES (?, ?, ?, ?)'
  )
    .bind(contact.site_id, contact.id, tag, nowIso())
    .run();

  const { results: tagRows } = await c.env.DB.prepare(
    'SELECT tag FROM contact_tags WHERE contact_id = ? ORDER BY tag ASC'
  )
    .bind(contact.id)
    .all<{ tag: string }>();

  return c.json({ contact: { ...mapContactRow(contact), tags: tagRows.map((r) => r.tag) } }, 201);
});

app.delete('/api/contacts/:id/tags/:tag', async (c) => {
  const id = c.req.param('id');
  const tag = decodeURIComponent(c.req.param('tag')).trim().toLowerCase();
  const contact = await c.env.DB.prepare('SELECT * FROM contacts WHERE id = ?').bind(id).first<ContactRow>();
  if (!contact) return c.json({ error: 'Contact not found' }, 404);

  await c.env.DB.prepare('DELETE FROM contact_tags WHERE contact_id = ? AND LOWER(tag) = ?')
    .bind(contact.id, tag)
    .run();

  const { results: tagRows } = await c.env.DB.prepare(
    'SELECT tag FROM contact_tags WHERE contact_id = ? ORDER BY tag ASC'
  )
    .bind(contact.id)
    .all<{ tag: string }>();

  return c.json({ contact: { ...mapContactRow(contact), tags: tagRows.map((r) => r.tag) } });
});

// ============================================================================
// Segments Studio API (V1.3)
// ============================================================================

app.get('/api/segments', async (c) => {
  const db = c.env.DB;
  const siteFilter = await resolveOptionalSiteFilter(db, c.req.query('site_id'), c.req.query('site'));
  const where = siteFilter ? 'WHERE site_id = ?' : '';
  const binds = siteFilter ? [siteFilter] : [];

  const { results } = await db
    .prepare(`SELECT * FROM segments ${where} ORDER BY updated_at DESC`)
    .bind(...binds)
    .all<SegmentRow>();

  return c.json({ segments: results.map(mapSegmentRow) });
});

app.post('/api/segments/preview', async (c) => {
  const body = await c.req.json<SegmentPreviewRequest>().catch(() => null);
  if (!body) return c.json({ error: 'Invalid JSON body' }, 400);

  const site = await resolveSite(c.env.DB, { site: body.site_id });
  if (!site) return c.json({ error: 'Site not found' }, 404);

  const check = validateSegmentDefinition(body.definition);
  if (!check.ok) return c.json({ error: check.error }, 400);

  const preview = await previewSegment(c.env.DB, site.id, check.value, body.limit ?? 10);
  return c.json(preview);
});

app.get('/api/segments/:id', async (c) => {
  const row = await c.env.DB.prepare('SELECT * FROM segments WHERE id = ?')
    .bind(c.req.param('id'))
    .first<SegmentRow>();
  if (!row) return c.json({ error: 'Segment not found' }, 404);
  return c.json({ segment: mapSegmentRow(row) });
});

app.post('/api/segments', async (c) => {
  const body = await c.req.json<CreateSegmentRequest>().catch(() => null);
  if (!body) return c.json({ error: 'Invalid JSON body' }, 400);

  const site = await resolveSite(c.env.DB, { site: body.site_id });
  if (!site) return c.json({ error: 'Site not found' }, 404);

  const key = (body.key ?? '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_');
  const name = (body.name ?? '').trim();
  const description = body.description ? body.description.trim() : null;
  const type = body.type === 'static' ? 'static' : 'dynamic';

  if (!key || !name) {
    return c.json({ error: 'Required fields: site_id, key, name, definition' }, 400);
  }

  const check = validateSegmentDefinition(body.definition);
  if (!check.ok) return c.json({ error: check.error }, 400);

  const dup = await c.env.DB.prepare('SELECT id FROM segments WHERE site_id = ? AND key = ?')
    .bind(site.id, key)
    .first();
  if (dup) return c.json({ error: `Segment key "${key}" already exists for this site` }, 409);

  const preview = await previewSegment(c.env.DB, site.id, check.value, 1);
  const id = createId('seg');
  const now = nowIso();

  await c.env.DB.prepare(
    `INSERT INTO segments (
      id, site_id, key, name, description, type, definition_json, cached_count, cached_at, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(
      id,
      site.id,
      key,
      name,
      description,
      type,
      JSON.stringify(check.value),
      preview.count,
      now,
      now,
      now
    )
    .run();

  const created = await c.env.DB.prepare('SELECT * FROM segments WHERE id = ?').bind(id).first<SegmentRow>();
  return c.json({ segment: mapSegmentRow(created!) }, 201);
});

app.put('/api/segments/:id', async (c) => {
  const id = c.req.param('id');
  const existing = await c.env.DB.prepare('SELECT * FROM segments WHERE id = ?').bind(id).first<SegmentRow>();
  if (!existing) return c.json({ error: 'Segment not found' }, 404);

  const body = await c.req.json<UpdateSegmentRequest>().catch(() => null);
  if (!body) return c.json({ error: 'Invalid JSON body' }, 400);

  const key = body.key !== undefined ? body.key.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_') : existing.key;
  const name = body.name !== undefined ? body.name.trim() : existing.name;
  const description =
    body.description !== undefined ? (body.description ? body.description.trim() : null) : existing.description;
  const type = body.type === 'static' || body.type === 'dynamic' ? body.type : existing.type;

  let definitionJson = existing.definition_json;
  let cachedCount = existing.cached_count;
  const now = nowIso();

  if (body.definition !== undefined) {
    const check = validateSegmentDefinition(body.definition);
    if (!check.ok) return c.json({ error: check.error }, 400);
    definitionJson = JSON.stringify(check.value);
    const preview = await previewSegment(c.env.DB, existing.site_id, check.value, 1);
    cachedCount = preview.count;
  }

  await c.env.DB.prepare(
    `UPDATE segments
     SET key = ?, name = ?, description = ?, type = ?, definition_json = ?,
         cached_count = ?, cached_at = ?, updated_at = ?
     WHERE id = ?`
  )
    .bind(key, name, description, type, definitionJson, cachedCount, now, now, id)
    .run();

  const updated = await c.env.DB.prepare('SELECT * FROM segments WHERE id = ?').bind(id).first<SegmentRow>();
  return c.json({ segment: mapSegmentRow(updated!) });
});

app.delete('/api/segments/:id', async (c) => {
  const id = c.req.param('id');
  const existing = await c.env.DB.prepare('SELECT id FROM segments WHERE id = ?').bind(id).first();
  if (!existing) return c.json({ error: 'Segment not found' }, 404);

  await c.env.DB.prepare('DELETE FROM segments WHERE id = ?').bind(id).run();
  return c.json({ ok: true, id });
});

// ============================================================================
// Suppressions API (V1.3: hard_bounce / complaint / manual)
// ============================================================================

app.get('/api/suppressions', async (c) => {
  const db = c.env.DB;
  const siteFilter = await resolveOptionalSiteFilter(db, c.req.query('site_id'), c.req.query('site'));
  const reason = c.req.query('reason')?.trim();
  const q = c.req.query('q')?.trim();

  const clauses: string[] = [];
  const binds: unknown[] = [];

  if (siteFilter) {
    clauses.push('site_id = ?');
    binds.push(siteFilter);
  }
  if (reason && ['hard_bounce', 'complaint', 'manual'].includes(reason)) {
    clauses.push('reason = ?');
    binds.push(reason);
  }
  if (q) {
    clauses.push('(email LIKE ? OR note LIKE ?)');
    const like = `%${q}%`;
    binds.push(like, like);
  }

  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const { results } = await db
    .prepare(`SELECT * FROM suppressions ${where} ORDER BY created_at DESC LIMIT 200`)
    .bind(...binds)
    .all<SuppressionRow>();

  return c.json({ suppressions: results.map(mapSuppressionRow) });
});

app.post('/api/suppressions', async (c) => {
  const body = await c.req.json<CreateSuppressionRequest>().catch(() => null);
  if (!body) return c.json({ error: 'Invalid JSON body' }, 400);

  const site = await resolveSite(c.env.DB, { site: body.site_id });
  if (!site) return c.json({ error: 'Site not found' }, 404);

  const email = (body.email ?? '').trim().toLowerCase();
  if (!email || !email.includes('@')) {
    return c.json({ error: 'Valid email is required' }, 400);
  }

  const validReasons = new Set<SuppressionReason>(['hard_bounce', 'complaint', 'manual']);
  if (!validReasons.has(body.reason)) {
    return c.json({ error: 'reason must be hard_bounce, complaint, or manual' }, 400);
  }

  const source = body.source ? body.source.trim() : 'manual';
  const note = body.note ? body.note.trim() : null;
  const now = nowIso();

  const existing = await c.env.DB.prepare('SELECT * FROM suppressions WHERE site_id = ? AND LOWER(email) = ?')
    .bind(site.id, email)
    .first<SuppressionRow>();

  if (existing) {
    await c.env.DB.prepare('UPDATE suppressions SET reason = ?, source = ?, note = ? WHERE id = ?')
      .bind(body.reason, source, note, existing.id)
      .run();
    const updated = await c.env.DB.prepare('SELECT * FROM suppressions WHERE id = ?')
      .bind(existing.id)
      .first<SuppressionRow>();
    return c.json({ suppression: mapSuppressionRow(updated!) });
  }

  const id = createId('sup');
  await c.env.DB.prepare(
    'INSERT INTO suppressions (id, site_id, email, reason, source, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
  )
    .bind(id, site.id, email, body.reason, source, note, now)
    .run();

  const created = await c.env.DB.prepare('SELECT * FROM suppressions WHERE id = ?')
    .bind(id)
    .first<SuppressionRow>();
  return c.json({ suppression: mapSuppressionRow(created!) }, 201);
});

app.delete('/api/suppressions/:id', async (c) => {
  const id = c.req.param('id');
  const existing = await c.env.DB.prepare('SELECT id FROM suppressions WHERE id = ?').bind(id).first();
  if (!existing) return c.json({ error: 'Suppression not found' }, 404);

  await c.env.DB.prepare('DELETE FROM suppressions WHERE id = ?').bind(id).run();
  return c.json({ ok: true, id });
});

// ============================================================================
// Auto-Discovered Schema Registry (V1.3: GET /api/schema)
// ============================================================================

app.get('/api/schema', async (c) => {
  const db = c.env.DB;
  const siteFilter = await resolveOptionalSiteFilter(db, c.req.query('site_id'), c.req.query('site'));
  const whereSite = siteFilter ? 'WHERE site_id = ?' : '';
  const binds = siteFilter ? [siteFilter] : [];

  // 1. Events from contact_event_stats + inbound_events
  const { results: statEvents } = await db
    .prepare(
      `SELECT event_name, SUM(total_count) AS total_count, MAX(last_seen_at) AS last_seen_at
       FROM contact_event_stats ${whereSite}
       GROUP BY event_name
       ORDER BY total_count DESC`
    )
    .bind(...binds)
    .all<{ event_name: string; total_count: number; last_seen_at: string | null }>();

  const eventMap = new Map<string, SiteSchemaEventInfo>();
  for (const row of statEvents) {
    eventMap.set(row.event_name, {
      event_name: row.event_name,
      total_count: Number(row.total_count ?? 0),
      last_seen_at: row.last_seen_at,
    });
  }

  const { results: inboundEvs } = await db
    .prepare(
      `SELECT event_name, COUNT(*) AS cnt, MAX(created_at) AS last_seen_at
       FROM inbound_events ${whereSite}
       GROUP BY event_name`
    )
    .bind(...binds)
    .all<{ event_name: string; cnt: number; last_seen_at: string | null }>();

  for (const row of inboundEvs) {
    if (!eventMap.has(row.event_name)) {
      eventMap.set(row.event_name, {
        event_name: row.event_name,
        total_count: Number(row.cnt ?? 0),
        last_seen_at: row.last_seen_at,
      });
    }
  }

  // 2. Traits, countries, locales, currencies from contacts
  const { results: contactRows } = await db
    .prepare(`SELECT country, locale, currency, traits_json FROM contacts ${whereSite} LIMIT 500`)
    .bind(...binds)
    .all<{ country: string | null; locale: string | null; currency: string | null; traits_json: string }>();

  const countries = new Set<string>();
  const locales = new Set<string>();
  const currencies = new Set<string>();
  const traitBuckets = new Map<string, { type: SiteSchemaTraitInfo['inferred_type']; samples: Set<unknown> }>();

  for (const cr of contactRows) {
    if (cr.country?.trim()) countries.add(cr.country.trim().toUpperCase());
    if (cr.locale?.trim()) locales.add(cr.locale.trim());
    if (cr.currency?.trim()) currencies.add(cr.currency.trim().toUpperCase());
    const traits = safeJsonParse<Record<string, unknown>>(cr.traits_json, {});
    for (const [k, v] of Object.entries(traits)) {
      if (v === undefined || v === null) continue;
      let inferred: SiteSchemaTraitInfo['inferred_type'] = 'string';
      if (typeof v === 'boolean') inferred = 'boolean';
      else if (typeof v === 'number') inferred = 'number';
      else if (Array.isArray(v)) inferred = 'array';
      else if (typeof v === 'object') inferred = 'object';

      let bucket = traitBuckets.get(k);
      if (!bucket) {
        bucket = { type: inferred, samples: new Set() };
        traitBuckets.set(k, bucket);
      }
      if (bucket.samples.size < 5) {
        bucket.samples.add(v);
      }
    }
  }

  // 3. Tags from contact_tags
  const { results: tagRows } = await db
    .prepare(`SELECT DISTINCT tag FROM contact_tags ${whereSite} ORDER BY tag ASC`)
    .bind(...binds)
    .all<{ tag: string }>();

  const resp: SiteSchemaResponse = {
    events: Array.from(eventMap.values()).sort((a, b) => b.total_count - a.total_count),
    traits: Array.from(traitBuckets.entries())
      .map(([key, b]) => ({
        key,
        inferred_type: b.type,
        samples: Array.from(b.samples),
      }))
      .sort((a, b) => a.key.localeCompare(b.key)),
    countries: Array.from(countries).sort(),
    locales: Array.from(locales).sort(),
    currencies: Array.from(currencies).sort(),
    tags: tagRows.map((r) => r.tag),
  };

  return c.json(resp);
});

// ============================================================================
// Year-Ahead Campaigns API (V1.1)
// ============================================================================

app.get('/api/campaigns', async (c) => {
  const db = c.env.DB;
  const siteFilter = await resolveOptionalSiteFilter(db, c.req.query('site_id'), c.req.query('site'));
  const status = c.req.query('status')?.trim();

  const clauses: string[] = [];
  const binds: unknown[] = [];

  if (siteFilter) {
    clauses.push('cmp.site_id = ?');
    binds.push(siteFilter);
  }
  if (status && ['scheduled', 'sending', 'sent', 'cancelled'].includes(status)) {
    clauses.push('cmp.status = ?');
    binds.push(status);
  }

  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const { results } = await db
    .prepare(
      `SELECT cmp.*, s.name AS site_name, s.slug AS site_slug,
              t.name AS template_name, t.key AS template_key,
              seg.name AS segment_name
       FROM campaigns cmp
       LEFT JOIN sites s ON cmp.site_id = s.id
       LEFT JOIN templates t ON cmp.template_id = t.id
       LEFT JOIN segments seg ON cmp.segment_id = seg.id
       ${where}
       ORDER BY cmp.scheduled_at ASC`
    )
    .bind(...binds)
    .all<
      CampaignRow & {
        site_name?: string;
        site_slug?: string;
        template_name?: string;
        template_key?: string;
        segment_name?: string | null;
      }
    >();

  const campaigns: CampaignWithDetails[] = results.map((row) => ({
    ...mapCampaignRow(row),
    site_name: row.site_name,
    site_slug: row.site_slug,
    template_name: row.template_name,
    template_key: row.template_key,
    segment_name: row.segment_name ?? null,
  }));

  return c.json({ campaigns });
});

app.post('/api/campaigns', async (c) => {
  const body = await c.req.json<CreateCampaignRequest>().catch(() => null);
  if (!body) return c.json({ error: 'Invalid JSON body' }, 400);

  const site = await resolveSite(c.env.DB, { site: body.site_id });
  if (!site) return c.json({ error: 'Site not found' }, 404);

  const name = (body.name ?? '').trim();
  const templateId = (body.template_id ?? '').trim();
  const scheduledAt = (body.scheduled_at ?? '').trim();

  if (!name || !templateId || !scheduledAt) {
    return c.json({ error: 'Required fields: site_id, name, template_id, scheduled_at' }, 400);
  }

  const tpl = await c.env.DB.prepare('SELECT id, category FROM templates WHERE id = ? AND site_id = ?')
    .bind(templateId, site.id)
    .first<{ id: string; category?: EmailCategory }>();
  if (!tpl) return c.json({ error: 'Template not found for this site' }, 404);
  if (tpl.category === 'transactional') {
    return c.json({ error: 'Campaigns only allow marketing templates (not transactional templates)' }, 400);
  }

  const segmentId = body.segment_id ? body.segment_id.trim() : null;
  if (segmentId) {
    const ownedSeg = await c.env.DB.prepare('SELECT id FROM segments WHERE id = ? AND site_id = ?')
      .bind(segmentId, site.id)
      .first();
    if (!ownedSeg) return c.json({ error: 'Segment not found for this site' }, 404);
  }

  const targetCountry = body.target_country ? body.target_country.trim().toUpperCase() : null;
  const targetLocale = body.target_locale ? body.target_locale.trim() : null;
  const filterCheck = validateConditionsInput(body.target_filter);
  if (!filterCheck.ok) {
    return c.json({ error: filterCheck.error }, 400);
  }
  const targetFilterJson = JSON.stringify(filterCheck.value);

  let totalRecipients = body.total_recipients;
  if (totalRecipients === undefined) {
    const matched = await findCampaignRecipients(c.env.DB, {
      site_id: site.id,
      segment_id: segmentId,
      target_country: targetCountry,
      target_locale: targetLocale,
      target_filter_json: targetFilterJson,
    });
    totalRecipients = matched.length;
  }

  const id = createId('cmp');
  const now = nowIso();

  await c.env.DB.prepare(
    `INSERT INTO campaigns (
      id, site_id, name, template_id, segment_id, target_country, target_locale, target_filter_json,
      scheduled_at, status, total_recipients, sent_count, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'scheduled', ?, 0, ?, ?)`
  )
    .bind(
      id,
      site.id,
      name,
      templateId,
      segmentId,
      targetCountry,
      targetLocale,
      targetFilterJson,
      scheduledAt,
      totalRecipients,
      now,
      now
    )
    .run();

  const created = await c.env.DB.prepare('SELECT * FROM campaigns WHERE id = ?').bind(id).first<CampaignRow>();
  return c.json({ campaign: mapCampaignRow(created!) }, 201);
});

async function handleUpdateCampaign(c: {
  req: { param: (k: string) => string; json: <T>() => Promise<T> };
  env: WorkerEnv;
  json: (data: unknown, status?: number) => Response;
}) {
  const id = c.req.param('id');
  const existing = await c.env.DB.prepare('SELECT * FROM campaigns WHERE id = ?').bind(id).first<CampaignRow>();
  if (!existing) return c.json({ error: 'Campaign not found' }, 404);

  const body = await c.req.json<UpdateCampaignRequest>().catch(() => null);
  if (!body) return c.json({ error: 'Invalid JSON body' }, 400);

  const name = body.name !== undefined ? body.name.trim() : existing.name;
  const templateId = body.template_id !== undefined ? body.template_id.trim() : existing.template_id;
  if (body.template_id !== undefined) {
    const ownedTpl = await c.env.DB.prepare('SELECT id, category FROM templates WHERE id = ? AND site_id = ?')
      .bind(templateId, existing.site_id)
      .first<{ id: string; category?: EmailCategory }>();
    if (!ownedTpl) {
      return c.json({ error: 'Template not found for this site' }, 404);
    }
    if (ownedTpl.category === 'transactional') {
      return c.json({ error: 'Campaigns only allow marketing templates (not transactional templates)' }, 400);
    }
  }
  let segmentId = existing.segment_id ?? null;
  if (body.segment_id !== undefined) {
    segmentId = body.segment_id ? body.segment_id.trim() : null;
    if (segmentId) {
      const ownedSeg = await c.env.DB.prepare('SELECT id FROM segments WHERE id = ? AND site_id = ?')
        .bind(segmentId, existing.site_id)
        .first();
      if (!ownedSeg) return c.json({ error: 'Segment not found for this site' }, 404);
    }
  }
  const targetCountry =
    body.target_country !== undefined
      ? body.target_country
        ? body.target_country.trim().toUpperCase()
        : null
      : existing.target_country;
  const targetLocale =
    body.target_locale !== undefined
      ? body.target_locale
        ? body.target_locale.trim()
        : null
      : existing.target_locale;
  let targetFilterJson = existing.target_filter_json;
  if (body.target_filter !== undefined) {
    const filterCheck = validateConditionsInput(body.target_filter);
    if (!filterCheck.ok) {
      return c.json({ error: filterCheck.error }, 400);
    }
    targetFilterJson = JSON.stringify(filterCheck.value);
  }
  const scheduledAt = body.scheduled_at !== undefined ? body.scheduled_at.trim() : existing.scheduled_at;
  const status =
    body.status && ['scheduled', 'sending', 'sent', 'cancelled'].includes(body.status)
      ? body.status
      : existing.status;
  const totalRecipients =
    body.total_recipients !== undefined ? body.total_recipients : existing.total_recipients;
  const now = nowIso();

  await c.env.DB.prepare(
    `UPDATE campaigns
     SET name = ?, template_id = ?, segment_id = ?, target_country = ?, target_locale = ?, target_filter_json = ?,
         scheduled_at = ?, status = ?, total_recipients = ?, updated_at = ?
     WHERE id = ?`
  )
    .bind(
      name,
      templateId,
      segmentId,
      targetCountry,
      targetLocale,
      targetFilterJson,
      scheduledAt,
      status,
      totalRecipients,
      now,
      id
    )
    .run();

  const updated = await c.env.DB.prepare('SELECT * FROM campaigns WHERE id = ?').bind(id).first<CampaignRow>();
  return c.json({ campaign: mapCampaignRow(updated!) });
}

app.put('/api/campaigns/:id', (c) => handleUpdateCampaign(c as never));
app.patch('/api/campaigns/:id', (c) => handleUpdateCampaign(c as never));

app.post('/api/campaigns/:id/cancel', async (c) => {
  const id = c.req.param('id');
  const existing = await c.env.DB.prepare('SELECT * FROM campaigns WHERE id = ?').bind(id).first<CampaignRow>();
  if (!existing) return c.json({ error: 'Campaign not found' }, 404);
  if (existing.status !== 'scheduled') {
    return c.json({ error: `Cannot cancel campaign in status "${existing.status}"` }, 409);
  }

  await c.env.DB.prepare("UPDATE campaigns SET status = 'cancelled', updated_at = ? WHERE id = ?")
    .bind(nowIso(), id)
    .run();

  const updated = await c.env.DB.prepare('SELECT * FROM campaigns WHERE id = ?').bind(id).first<CampaignRow>();
  return c.json({ campaign: mapCampaignRow(updated!) });
});

app.post('/api/campaigns/:id/run-now', async (c) => {
  const id = c.req.param('id');
  const existing = await c.env.DB.prepare('SELECT * FROM campaigns WHERE id = ?').bind(id).first<CampaignRow>();
  if (!existing) return c.json({ error: 'Campaign not found' }, 404);
  if (existing.status !== 'scheduled') {
    return c.json({ error: `Cannot run campaign in status "${existing.status}"` }, 409);
  }

  const outcome = await startCampaignEnqueue(c.env.DB, existing);
  if (outcome.skipped) {
    return c.json({ error: 'Campaign is already running or was already sent' }, 409);
  }
  return c.json(
    {
      campaign: outcome.campaign,
      enqueued: outcome.enqueued,
      audience_done: outcome.audience_done,
    },
    202
  );
});

app.delete('/api/campaigns/:id', async (c) => {
  const id = c.req.param('id');
  const existing = await c.env.DB.prepare('SELECT id FROM campaigns WHERE id = ?').bind(id).first();
  if (!existing) return c.json({ error: 'Campaign not found' }, 404);

  await c.env.DB.prepare('DELETE FROM campaigns WHERE id = ?').bind(id).run();
  return c.json({ ok: true, id });
});

// ============================================================================
// Inbound Events (POST /api/events, GET /api/events)
// ============================================================================

app.post('/api/events', async (c) => {
  const body = await c.req.json<IngestEventRequest>().catch(() => null);
  if (!body) return c.json({ error: 'Invalid JSON body' }, 400);

  const apiKey = c.req.header('X-API-Key') ?? c.req.header('x-api-key');
  const publicUrl = resolvePublicUrl(c.req.url, c.env);
  const rawReq = c.req.raw as Request & { cf?: { country?: string } };
  const cfCountry = rawReq.cf?.country ?? c.req.header('CF-IPCountry') ?? null;

  const result = await ingestEvent(c.env.DB, c.env, body, {
    apiKey,
    publicUrl,
    cfCountry,
    isAdmin: isValidAdminRequest(c),
  });
  if (!result.ok) {
    return c.json({ error: result.error }, result.status as 400 | 401 | 403 | 404 | 409);
  }
  return c.json(result.data, result.idempotentReplay ? 200 : 201);
});

app.get('/api/events', async (c) => {
  const db = c.env.DB;
  const siteFilter = await resolveOptionalSiteFilter(db, c.req.query('site_id'), c.req.query('site'));
  const limit = Math.min(Math.max(Number(c.req.query('limit') ?? 50) || 50, 1), 200);

  const where = siteFilter ? 'WHERE site_id = ?' : '';
  const binds = siteFilter ? [siteFilter, limit] : [limit];

  const { results } = await db
    .prepare(`SELECT * FROM inbound_events ${where} ORDER BY created_at DESC LIMIT ?`)
    .bind(...binds)
    .all<InboundEventRow>();

  return c.json({ events: results.map(mapInboundEventRow) });
});

// ============================================================================
// Scheduled Jobs (GET /api/jobs, POST /api/jobs/process, POST /api/jobs/:id/cancel)
// ============================================================================

app.get('/api/jobs', async (c) => {
  const db = c.env.DB;
  const siteFilter = await resolveOptionalSiteFilter(db, c.req.query('site_id'), c.req.query('site'));
  const status = c.req.query('status')?.trim();
  const limit = Math.min(Math.max(Number(c.req.query('limit') ?? 100) || 100, 1), 200);

  const clauses: string[] = [];
  const binds: unknown[] = [];

  if (siteFilter) {
    clauses.push('sj.site_id = ?');
    binds.push(siteFilter);
  }
  if (status && ['pending', 'sent', 'cancelled', 'failed'].includes(status)) {
    clauses.push('sj.status = ?');
    binds.push(status);
  }

  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  binds.push(limit);

  const { results } = await db
    .prepare(
      `SELECT sj.*, s.name AS site_name, s.slug AS site_slug,
              r.name AS rule_name, t.name AS template_name, t.key AS template_key
       FROM scheduled_jobs sj
       LEFT JOIN sites s ON sj.site_id = s.id
       LEFT JOIN rules r ON sj.rule_id = r.id
       LEFT JOIN templates t ON sj.template_id = t.id
       ${where}
       ORDER BY CASE WHEN sj.status = 'pending' THEN 0 ELSE 1 END, sj.run_at DESC
       LIMIT ?`
    )
    .bind(...binds)
    .all<
      ScheduledJobRow & {
        site_name?: string;
        site_slug?: string;
        rule_name?: string | null;
        template_name?: string;
        template_key?: string;
      }
    >();

  const jobs: ScheduledJobWithDetails[] = results.map((row) => ({
    ...mapJobRow(row),
    site_name: row.site_name,
    site_slug: row.site_slug,
    rule_name: row.rule_name,
    template_name: row.template_name,
    template_key: row.template_key,
  }));

  return c.json({ jobs });
});

app.post('/api/jobs/process', async (c) => {
  const body = await c.req
    .json<{ site_id?: string; site?: string; limit?: number; now?: string }>()
    .catch(() => ({} as { site_id?: string; site?: string; limit?: number; now?: string }));

  const siteFilter = await resolveOptionalSiteFilter(
    c.env.DB,
    body?.site_id ?? c.req.query('site_id'),
    body?.site ?? c.req.query('site')
  );

  const publicUrl = resolvePublicUrl(c.req.url, c.env);
  const result = await processDueJobs(c.env.DB, c.env, {
    publicUrl,
    siteId: siteFilter ?? undefined,
    limit: body?.limit,
    now: body?.now,
  });

  return c.json(result);
});

app.post('/api/jobs/:id/cancel', async (c) => {
  const id = c.req.param('id');
  const existing = await c.env.DB.prepare('SELECT * FROM scheduled_jobs WHERE id = ?')
    .bind(id)
    .first<ScheduledJobRow>();
  if (!existing) return c.json({ error: 'Job not found' }, 404);

  if (existing.status !== 'pending') {
    return c.json({ error: `Cannot cancel job in status "${existing.status}"` }, 409);
  }

  await c.env.DB.prepare(
    "UPDATE scheduled_jobs SET status = 'cancelled', error_message = 'Cancelled manually' WHERE id = ?"
  )
    .bind(id)
    .run();

  const updated = await c.env.DB.prepare('SELECT * FROM scheduled_jobs WHERE id = ?')
    .bind(id)
    .first<ScheduledJobRow>();
  return c.json({ job: mapJobRow(updated!) });
});

// ============================================================================
// Send Logs & Tracking Detail (GET /api/logs, GET /api/logs/:id)
// ============================================================================

app.get('/api/logs', async (c) => {
  const db = c.env.DB;
  const siteFilter = await resolveOptionalSiteFilter(db, c.req.query('site_id'), c.req.query('site'));
  const status = c.req.query('status')?.trim();
  const country = c.req.query('country')?.trim();
  const q = (c.req.query('q') ?? c.req.query('search'))?.trim();
  const limit = Math.min(Math.max(Number(c.req.query('limit') ?? 100) || 100, 1), 200);
  const offset = Math.max(Number(c.req.query('offset') ?? 0) || 0, 0);

  const clauses: string[] = [];
  const binds: unknown[] = [];

  if (siteFilter) {
    clauses.push('l.site_id = ?');
    binds.push(siteFilter);
  }
  if (status === 'sent' || status === 'failed') {
    clauses.push('l.status = ?');
    binds.push(status);
  }
  if (country && country !== 'all') {
    clauses.push('UPPER(l.country) = UPPER(?)');
    binds.push(country);
  }
  if (q) {
    clauses.push('(l.recipient_email LIKE ? OR l.subject LIKE ?)');
    const like = `%${q}%`;
    binds.push(like, like);
  }

  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  binds.push(limit, offset);

  const { results } = await db
    .prepare(
      `SELECT l.*, s.name AS site_name, s.slug AS site_slug,
              t.name AS template_name, t.key AS template_key
       FROM send_logs l
       LEFT JOIN sites s ON l.site_id = s.id
       LEFT JOIN templates t ON l.template_id = t.id
       ${where}
       ORDER BY l.created_at DESC
       LIMIT ? OFFSET ?`
    )
    .bind(...binds)
    .all<SendLogWithDetails>();

  return c.json({ logs: results });
});

app.get('/api/logs/:id', async (c) => {
  const id = c.req.param('id');
  const log = await c.env.DB.prepare(
    `SELECT l.*, s.name AS site_name, s.slug AS site_slug,
            t.name AS template_name, t.key AS template_key
     FROM send_logs l
     LEFT JOIN sites s ON l.site_id = s.id
     LEFT JOIN templates t ON l.template_id = t.id
     WHERE l.id = ?`
  )
    .bind(id)
    .first<SendLogWithDetails>();

  if (!log) return c.json({ error: 'Send log not found' }, 404);

  const { results: trackingEvents } = await c.env.DB.prepare(
    'SELECT * FROM tracking_events WHERE log_id = ? ORDER BY created_at DESC'
  )
    .bind(id)
    .all<TrackingEventRow>();

  return c.json({ log, tracking_events: trackingEvents });
});

// ============================================================================
// Import & Export (GET /api/export, POST /api/import)
// ============================================================================

app.get('/api/export', async (c) => {
  const db = c.env.DB;
  const siteFilter = await resolveOptionalSiteFilter(db, c.req.query('site_id'), c.req.query('site'));

  const sitesQuery = siteFilter
    ? db.prepare('SELECT * FROM sites WHERE id = ? ORDER BY created_at ASC').bind(siteFilter)
    : db.prepare('SELECT * FROM sites ORDER BY created_at ASC');
  const { results: siteRows } = await sitesQuery.all<SiteRow>();

  const bundleSites: BundleSite[] = [];
  for (const s of siteRows) {
    const { results: tplRows } = await db
      .prepare('SELECT * FROM templates WHERE site_id = ? ORDER BY created_at ASC')
      .bind(s.id)
      .all<TemplateRow>();

    const tplKeyById = new Map<string, string>();
    const templates: BundleTemplate[] = tplRows.map((t) => {
      tplKeyById.set(t.id, t.key);
      return {
        key: t.key,
        name: t.name,
        subject: t.subject,
        html_body: t.html_body,
        text_body: t.text_body,
        variables: safeJsonParse<string[]>(t.variables_json, []),
        variants: safeJsonParse<TemplateVariantsMap>(t.variants_json, {}),
        category: t.category ?? 'marketing',
        base_locale: t.base_locale ?? null,
        status: t.status,
      };
    });

    const { results: ruleRows } = await db
      .prepare('SELECT * FROM rules WHERE site_id = ? ORDER BY created_at ASC')
      .bind(s.id)
      .all<RuleRow>();

    const { results: segRows } = await db
      .prepare('SELECT * FROM segments WHERE site_id = ? ORDER BY created_at ASC')
      .bind(s.id)
      .all<SegmentRow>();
    const segKeyById = new Map(segRows.map((seg) => [seg.id, seg.key]));

    const rules: BundleRule[] = ruleRows
      .filter((r) => tplKeyById.has(r.template_id))
      .map((r) => ({
        name: r.name,
        trigger_event: r.trigger_event,
        template_key: tplKeyById.get(r.template_id)!,
        delay_minutes: r.delay_minutes,
        cancel_on_event: r.cancel_on_event,
        conditions: safeJsonParse<RuleCondition[]>(r.conditions_json, []),
        segment_id: r.segment_id ?? null,
        segment_key: r.segment_id ? (segKeyById.get(r.segment_id) ?? null) : null,
        use_data_hook: Boolean(r.use_data_hook),
        enabled: Boolean(r.enabled),
      }));

    bundleSites.push({
      slug: s.slug,
      name: s.name,
      domain: s.domain,
      from_email: s.from_email,
      from_name: s.from_name,
      provider_type: s.provider_type,
      provider_config: redactProviderConfig(safeJsonParse<ProviderConfig>(s.provider_config_json, {}), 'strip'),
      default_timezone: s.default_timezone ?? null,
      quiet_hours_start: s.quiet_hours_start ?? 1320,
      quiet_hours_end: s.quiet_hours_end ?? 480,
      max_marketing_per_24h: s.max_marketing_per_24h ?? 0,
      max_marketing_per_7d: s.max_marketing_per_7d ?? 0,
      segments: segRows.map((seg) => ({
        key: seg.key,
        name: seg.name,
        description: seg.description,
        type: seg.type,
        definition: safeJsonParse(seg.definition_json, { logic: 'and', conditions: [] }),
      })),
      templates,
      rules,
    } as BundleSite);
  }

  const bundle: MailShellBundle = {
    version: '1.0',
    exported_at: nowIso(),
    sites: bundleSites,
  };

  return c.json(bundle);
});

app.post('/api/import', async (c) => {
  const body = await c.req.json<ImportBundleRequest>().catch(() => null);
  if (!body) return c.json({ error: 'Invalid JSON body' }, 400);

  const db = c.env.DB;
  const mode = body.mode === 'replace' ? 'replace' : 'merge';
  const warnings: string[] = [];
  let importedSites = 0;
  let importedTemplates = 0;
  let importedRules = 0;
  let importedEvents = 0;
  let scheduledJobsCount = 0;

  // 1. Import JSON bundle (sites + templates + rules)
  if (body.bundle && Array.isArray(body.bundle.sites)) {
    const now = nowIso();
    for (const siteItem of body.bundle.sites) {
      const slug = (siteItem.slug ?? '').trim().toLowerCase();
      if (!slug) {
        warnings.push('Skipped site with empty slug');
        continue;
      }

      const providerType: ProviderType = VALID_PROVIDERS.has(siteItem.provider_type)
        ? siteItem.provider_type
        : 'mock';

      const siteExtra = siteItem as BundleSite & {
        default_timezone?: string | null;
        quiet_hours_start?: number;
        quiet_hours_end?: number;
        max_marketing_per_24h?: number;
        max_marketing_per_7d?: number;
        segments?: Array<{
          key: string;
          name: string;
          description?: string | null;
          type?: 'dynamic' | 'static';
          definition: unknown;
        }>;
      };

      let siteRow = await db.prepare('SELECT * FROM sites WHERE slug = ?').bind(slug).first<SiteRow>();
      if (!siteRow) {
        const siteId = createId('site');
        await db
          .prepare(
            `INSERT INTO sites (
              id, slug, name, domain, from_email, from_name, provider_type, provider_config_json, api_key,
              default_timezone, quiet_hours_start, quiet_hours_end, max_marketing_per_24h, max_marketing_per_7d,
              created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .bind(
            siteId,
            slug,
            siteItem.name || slug,
            siteItem.domain || `${slug}.example.com`,
            siteItem.from_email || `hello@${slug}.example.com`,
            siteItem.from_name || siteItem.name || slug,
            providerType,
            JSON.stringify(siteItem.provider_config ?? {}),
            createApiKey(),
            siteExtra.default_timezone ?? null,
            clampQuietMinutes(siteExtra.quiet_hours_start, 1320),
            clampQuietMinutes(siteExtra.quiet_hours_end, 480),
            Math.max(0, Math.floor(Number(siteExtra.max_marketing_per_24h ?? 0) || 0)),
            Math.max(0, Math.floor(Number(siteExtra.max_marketing_per_7d ?? 0) || 0)),
            now
          )
          .run();
        siteRow = await db.prepare('SELECT * FROM sites WHERE id = ?').bind(siteId).first<SiteRow>();
        importedSites++;
      } else {
        // Preserve existing stored provider secrets when merging a secret-stripped bundle
        const existingCfg = safeJsonParse<ProviderConfig>(siteRow.provider_config_json, {});
        const mergedCfg = mergeProviderConfigSecrets(siteItem.provider_config ?? {}, existingCfg);
        await db
          .prepare(
            `UPDATE sites
             SET name = ?, domain = ?, from_email = ?, from_name = ?, provider_type = ?, provider_config_json = ?,
                 default_timezone = ?, quiet_hours_start = ?, quiet_hours_end = ?,
                 max_marketing_per_24h = ?, max_marketing_per_7d = ?
             WHERE id = ?`
          )
          .bind(
            siteItem.name || siteRow.name,
            siteItem.domain || siteRow.domain,
            siteItem.from_email || siteRow.from_email,
            siteItem.from_name || siteRow.from_name,
            providerType,
            JSON.stringify(mergedCfg),
            siteExtra.default_timezone !== undefined ? siteExtra.default_timezone : (siteRow.default_timezone ?? null),
            clampQuietMinutes(siteExtra.quiet_hours_start, siteRow.quiet_hours_start ?? 1320),
            clampQuietMinutes(siteExtra.quiet_hours_end, siteRow.quiet_hours_end ?? 480),
            siteExtra.max_marketing_per_24h !== undefined
              ? Math.max(0, Math.floor(Number(siteExtra.max_marketing_per_24h) || 0))
              : (siteRow.max_marketing_per_24h ?? 0),
            siteExtra.max_marketing_per_7d !== undefined
              ? Math.max(0, Math.floor(Number(siteExtra.max_marketing_per_7d) || 0))
              : (siteRow.max_marketing_per_7d ?? 0),
            siteRow.id
          )
          .run();
        importedSites++;
      }

      const siteId = siteRow!.id;
      const segmentIdByKey = new Map<string, string>();
      if (Array.isArray(siteExtra.segments)) {
        for (const seg of siteExtra.segments) {
          const segKey = (seg.key ?? '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_');
          if (!segKey) continue;
          const validDef = validateSegmentDefinition(seg.definition);
          if (!validDef.ok) {
            warnings.push(`Skipped segment "${segKey}": ${validDef.error}`);
            continue;
          }
          const existingSeg = await db
            .prepare('SELECT id FROM segments WHERE site_id = ? AND key = ?')
            .bind(siteId, segKey)
            .first<{ id: string }>();
          if (existingSeg) {
            await db
              .prepare(
                'UPDATE segments SET name = ?, description = ?, type = ?, definition_json = ?, updated_at = ? WHERE id = ?'
              )
              .bind(
                seg.name || segKey,
                seg.description ?? null,
                seg.type === 'static' ? 'static' : 'dynamic',
                JSON.stringify(validDef.value),
                now,
                existingSeg.id
              )
              .run();
            segmentIdByKey.set(segKey, existingSeg.id);
          } else {
            const newSegId = createId('seg');
            await db
              .prepare(
                `INSERT INTO segments (id, site_id, key, name, description, type, definition_json, cached_count, created_at, updated_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`
              )
              .bind(
                newSegId,
                siteId,
                segKey,
                seg.name || segKey,
                seg.description ?? null,
                seg.type === 'static' ? 'static' : 'dynamic',
                JSON.stringify(validDef.value),
                now,
                now
              )
              .run();
            segmentIdByKey.set(segKey, newSegId);
          }
        }
      }
      if (mode === 'replace') {
        await db.prepare('DELETE FROM rules WHERE site_id = ?').bind(siteId).run();
        await db.prepare('DELETE FROM templates WHERE site_id = ?').bind(siteId).run();
      }

      const templateIdByKey = new Map<string, string>();
      for (const tpl of siteItem.templates ?? []) {
        const key = (tpl.key ?? '').trim().toLowerCase();
        if (!key) continue;
        const tplExtra = tpl as BundleTemplate & { category?: EmailCategory; base_locale?: string | null };
        const variants = tpl.variants ?? {};
        const vars =
          Array.isArray(tpl.variables) && tpl.variables.length > 0
            ? tpl.variables
            : extractVariables(tpl.subject, tpl.html_body, tpl.text_body, ...extractVariantSources(variants));
        const category: EmailCategory = tplExtra.category === 'transactional' ? 'transactional' : 'marketing';
        const baseLocale = tplExtra.base_locale ?? null;
        const status = tpl.status === 'published' ? 'published' : 'draft';

        const existingTpl = await db
          .prepare('SELECT id FROM templates WHERE site_id = ? AND key = ?')
          .bind(siteId, key)
          .first<{ id: string }>();

        if (existingTpl) {
          await db
            .prepare(
              `UPDATE templates SET name = ?, subject = ?, html_body = ?, text_body = ?,
                 variables_json = ?, variants_json = ?, category = ?, base_locale = ?, status = ?, updated_at = ?
               WHERE id = ?`
            )
            .bind(
              tpl.name || key,
              tpl.subject || '',
              tpl.html_body || '',
              tpl.text_body || '',
              JSON.stringify(vars),
              JSON.stringify(variants),
              category,
              baseLocale,
              status,
              now,
              existingTpl.id
            )
            .run();
          templateIdByKey.set(key, existingTpl.id);
        } else {
          const tplId = createId('tpl');
          await db
            .prepare(
              `INSERT INTO templates (
                id, site_id, key, name, subject, html_body, text_body,
                variables_json, variants_json, category, base_locale, status, updated_at, created_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
            )
            .bind(
              tplId,
              siteId,
              key,
              tpl.name || key,
              tpl.subject || '',
              tpl.html_body || '',
              tpl.text_body || '',
              JSON.stringify(vars),
              JSON.stringify(variants),
              category,
              baseLocale,
              status,
              now,
              now
            )
            .run();
          templateIdByKey.set(key, tplId);
        }
        importedTemplates++;
      }

      for (const rule of siteItem.rules ?? []) {
        let tplId = templateIdByKey.get(rule.template_key);
        if (!tplId) {
          const dbTpl = await db
            .prepare('SELECT id FROM templates WHERE site_id = ? AND key = ?')
            .bind(siteId, rule.template_key)
            .first<{ id: string }>();
          tplId = dbTpl?.id;
        }
        if (!tplId) {
          warnings.push(`Skipped rule "${rule.name}": template key "${rule.template_key}" not found in site "${slug}"`);
          continue;
        }

        const existingRule = await db
          .prepare('SELECT id FROM rules WHERE site_id = ? AND name = ? AND trigger_event = ?')
          .bind(siteId, rule.name, rule.trigger_event)
          .first<{ id: string }>();

        const delayMinutes = Math.max(0, Math.floor(Number(rule.delay_minutes ?? 0)));
        const conditionsJson = JSON.stringify(Array.isArray(rule.conditions) ? rule.conditions : []);
        const ruleExtra = rule as BundleRule & {
          segment_key?: string | null;
          segment_id?: string | null;
          use_data_hook?: boolean;
        };
        let resolvedSegmentId: string | null = null;
        if (ruleExtra.segment_key) {
          resolvedSegmentId = segmentIdByKey.get(ruleExtra.segment_key) ?? null;
          if (!resolvedSegmentId) {
            const dbSeg = await db
              .prepare('SELECT id FROM segments WHERE site_id = ? AND key = ?')
              .bind(siteId, ruleExtra.segment_key)
              .first<{ id: string }>();
            resolvedSegmentId = dbSeg?.id ?? null;
          }
        } else if (ruleExtra.segment_id) {
          const dbSeg = await db
            .prepare('SELECT id FROM segments WHERE site_id = ? AND id = ?')
            .bind(siteId, ruleExtra.segment_id)
            .first<{ id: string }>();
          resolvedSegmentId = dbSeg?.id ?? null;
        }
        const useDataHook = ruleExtra.use_data_hook ? 1 : 0;
        const enabled = rule.enabled === false ? 0 : 1;

        if (existingRule) {
          await db
            .prepare(
              `UPDATE rules SET template_id = ?, delay_minutes = ?, cancel_on_event = ?,
                 conditions_json = ?, segment_id = ?, use_data_hook = ?, enabled = ?, updated_at = ?
               WHERE id = ?`
            )
            .bind(
              tplId,
              delayMinutes,
              rule.cancel_on_event ?? null,
              conditionsJson,
              resolvedSegmentId,
              useDataHook,
              enabled,
              now,
              existingRule.id
            )
            .run();
        } else {
          const ruleId = createId('rule');
          await db
            .prepare(
              `INSERT INTO rules (
                id, site_id, name, trigger_event, template_id, delay_minutes,
                cancel_on_event, conditions_json, segment_id, use_data_hook, enabled, created_at, updated_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
            )
            .bind(
              ruleId,
              siteId,
              rule.name,
              rule.trigger_event,
              tplId,
              delayMinutes,
              rule.cancel_on_event ?? null,
              conditionsJson,
              resolvedSegmentId,
              useDataHook,
              enabled,
              now,
              now
            )
            .run();
        }
        importedRules++;
      }
    }
  }

  // 2. Import batch events (JSON array and/or CSV text)
  const eventItems: ImportEventItem[] = [];
  if (Array.isArray(body.events)) {
    eventItems.push(...body.events);
  }
  if (typeof body.csv === 'string' && body.csv.trim()) {
    const parsedRows = parseCsv(body.csv);
    for (const row of parsedRows) {
      const email = (row.email || row.recipient_email || '').trim();
      const event = (row.event || row.event_name || body.default_event || '').trim();
      const site = (row.site || row.site_slug || row.site_id || body.default_site || '').trim();
      if (!email) {
        warnings.push('Skipped CSV row missing email column');
        continue;
      }
      if (!event) {
        warnings.push(`Skipped CSV row for ${email}: missing event (and no default_event)`);
        continue;
      }
      const vars: Record<string, string> = {};
      for (const [k, v] of Object.entries(row)) {
        if (['email', 'recipient_email', 'event', 'event_name', 'site', 'site_slug', 'site_id'].includes(k)) {
          continue;
        }
        if (v !== '') vars[k] = v;
      }
      eventItems.push({ site, event, email, vars });
    }
  }

  const publicUrl = resolvePublicUrl(c.req.url, c.env);
  for (const item of eventItems) {
    const res = await ingestEvent(
      db,
      c.env,
      {
        site: item.site || item.site_slug || body.default_site,
        event: item.event || body.default_event,
        email: item.email,
        vars: item.vars,
      },
      { publicUrl, isAdmin: true }
    );
    if (res.ok) {
      importedEvents++;
      scheduledJobsCount += res.data.scheduled_jobs.length;
    } else {
      warnings.push(`Event import failed for ${item.email || 'unknown'}: ${res.error}`);
    }
  }

  const response: ImportBundleResponse = {
    imported_sites: importedSites,
    imported_templates: importedTemplates,
    imported_rules: importedRules,
    ...(eventItems.length > 0 || body.csv ? { imported_events: importedEvents, scheduled_jobs: scheduledJobsCount } : {}),
    warnings,
  };

  return c.json(response);
});

// ============================================================================
// Tracking Endpoints: Open Pixel & Click Redirect
// ============================================================================

app.get('/t/o/:file', async (c) => {
  const fileParam = c.req.param('file');
  const logId = fileParam.replace(/\.gif$/i, '');
  const now = nowIso();
  const userAgent = c.req.header('User-Agent') ?? null;

  if (logId) {
    const logRow = await c.env.DB.prepare('SELECT id, site_id, recipient_email FROM send_logs WHERE id = ?')
      .bind(logId)
      .first<{ id: string; site_id: string; recipient_email: string }>();

    if (logRow) {
      await c.env.DB.prepare(
        `UPDATE send_logs
         SET open_count = open_count + 1,
             first_opened_at = COALESCE(first_opened_at, ?),
             last_opened_at = ?
         WHERE id = ?`
      )
        .bind(now, now, logId)
        .run();

      await c.env.DB.prepare(
        `INSERT INTO tracking_events (id, log_id, event_type, target_url, user_agent, created_at)
         VALUES (?, ?, 'open', NULL, ?, ?)`
      )
        .bind(createId('trk'), logId, userAgent, now)
        .run();

      await c.env.DB.prepare(
        `UPDATE contacts
         SET last_opened_at = ?, open_count_30d = open_count_30d + 1, updated_at = ?
         WHERE site_id = ? AND LOWER(email) = ?`
      )
        .bind(now, now, logRow.site_id, logRow.recipient_email.toLowerCase())
        .run();

      const site = await c.env.DB.prepare('SELECT * FROM sites WHERE id = ?')
        .bind(logRow.site_id)
        .first<SiteRow>();
      if (site?.outbound_webhook_url) {
        const task = emitOutboundWebhook(
          site,
          'email.opened',
          { log_id: logId, recipient_email: logRow.recipient_email, user_agent: userAgent },
          c.env
        );
        try {
          c.executionCtx.waitUntil(task);
        } catch {
          await task;
        }
      }
    }
  }

  return new Response(TRANSPARENT_GIF, {
    status: 200,
    headers: {
      'Content-Type': 'image/gif',
      'Content-Length': String(TRANSPARENT_GIF.byteLength),
      'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
      Pragma: 'no-cache',
      Expires: '0',
    },
  });
});

app.get('/t/c/:logId', async (c) => {
  const logId = c.req.param('logId');
  const targetUrl = c.req.query('url') ?? '';
  const sig = c.req.query('sig') ?? '';

  if (!isValidHttpUrl(targetUrl)) {
    return c.json({ error: 'Invalid or unsafe redirect URL (only http/https allowed)' }, 400);
  }

  const logWithSite = await c.env.DB.prepare(
    `SELECT l.id, l.site_id, l.recipient_email, s.api_key
     FROM send_logs l
     INNER JOIN sites s ON l.site_id = s.id
     WHERE l.id = ?`
  )
    .bind(logId)
    .first<{ id: string; site_id: string; recipient_email: string; api_key: string }>();

  if (!logWithSite) {
    return c.json({ error: 'Unknown tracking link' }, 404);
  }

  const trackingSecret = c.env.TRACKING_SECRET || logWithSite.api_key;
  const validSig = await verifyClickSignature(logId, targetUrl, sig, trackingSecret);
  if (!validSig) {
    return c.json({ error: 'Invalid or missing tracking link signature' }, 403);
  }

  const now = nowIso();
  const userAgent = c.req.header('User-Agent') ?? null;

  await c.env.DB.prepare('UPDATE send_logs SET click_count = click_count + 1 WHERE id = ?')
    .bind(logId)
    .run();

  await c.env.DB.prepare(
    `INSERT INTO tracking_events (id, log_id, event_type, target_url, user_agent, created_at)
     VALUES (?, ?, 'click', ?, ?, ?)`
  )
    .bind(createId('trk'), logId, targetUrl, userAgent, now)
    .run();

  await c.env.DB.prepare(
    `UPDATE contacts
     SET last_clicked_at = ?, updated_at = ?
     WHERE site_id = ? AND LOWER(email) = ?`
  )
    .bind(now, now, logWithSite.site_id, logWithSite.recipient_email.toLowerCase())
    .run();

  const site = await c.env.DB.prepare('SELECT * FROM sites WHERE id = ?')
    .bind(logWithSite.site_id)
    .first<SiteRow>();
  if (site?.outbound_webhook_url) {
    const task = emitOutboundWebhook(
      site,
      'email.clicked',
      { log_id: logId, recipient_email: logWithSite.recipient_email, target_url: targetUrl, user_agent: userAgent },
      c.env
    );
    try {
      c.executionCtx.waitUntil(task);
    } catch {
      await task;
    }
  }

  return new Response(null, {
    status: 302,
    headers: {
      Location: targetUrl,
      'Cache-Control': 'no-store, no-cache, must-revalidate',
    },
  });
});

// ============================================================================
// RFC 8058 One-Click Unsubscribe (GET confirmation page, POST 204 one-click)
// ============================================================================

async function verifyUnsubscribeRequest(db: D1Database, env: ExtendedWorkerEnv, token: string) {
  const unverified = parseUnsubscribeTokenPayload(token);
  if (!unverified) return null;
  const site = await db.prepare('SELECT * FROM sites WHERE id = ?').bind(unverified.siteId).first<SiteRow>();
  if (!site) return null;
  const secret = env.TRACKING_SECRET || site.api_key;
  const verified = await verifyUnsubscribeToken(token, secret);
  if (!verified) return null;
  return { site, email: verified.email };
}

app.get('/t/u/:token', async (c) => {
  const token = c.req.param('token');
  const verified = await verifyUnsubscribeRequest(c.env.DB, c.env, token);
  if (!verified) {
    return c.html(
      '<!DOCTYPE html><html><body style="font-family:system-ui,sans-serif;padding:48px;text-align:center;"><h2>Invalid or expired unsubscribe link</h2></body></html>',
      400
    );
  }

  const safeSite = escapeHtml(verified.site.name);
  const safeEmail = escapeHtml(verified.email);
  return c.html(
    `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Unsubscribe — ${safeSite}</title></head><body style="margin:0;padding:48px 16px;background:#f5f6f7;font-family:-apple-system,BlinkMacSystemFont,Segoe UI,sans-serif;color:#1f2329;"><div style="max-width:440px;margin:0 auto;background:#fff;border:1px solid #dee0e3;border-radius:10px;padding:28px 32px;"><h1 style="margin:0 0 10px;font-size:18px;">Unsubscribe from ${safeSite}</h1><p style="margin:0 0 20px;font-size:14px;color:#646a73;line-height:1.6;">Confirm unsubscribing <strong>${safeEmail}</strong> from marketing emails. Transactional account &amp; billing notices are not affected.</p><form method="POST"><button type="submit" style="padding:10px 18px;background:#1f2329;color:#fff;border:0;border-radius:6px;font-size:14px;font-weight:500;cursor:pointer;">Confirm Unsubscribe</button></form></div></body></html>`,
    200
  );
});

app.post('/t/u/:token', async (c) => {
  const token = c.req.param('token');
  const verified = await verifyUnsubscribeRequest(c.env.DB, c.env, token);
  if (!verified) {
    return c.json({ error: 'Invalid or expired unsubscribe token' }, 400);
  }

  const { site, email } = verified;
  const now = nowIso();

  const existing = await c.env.DB.prepare('SELECT id FROM contacts WHERE site_id = ? AND LOWER(email) = ?')
    .bind(site.id, email)
    .first<{ id: string }>();

  if (existing) {
    await c.env.DB.prepare(
      "UPDATE contacts SET unsubscribed = 1, last_event = 'contact.unsubscribed', last_event_at = ?, updated_at = ? WHERE id = ?"
    )
      .bind(now, now, existing.id)
      .run();
  } else {
    await c.env.DB.prepare(
      `INSERT INTO contacts (
        id, site_id, email, name, country, locale, traits_json, unsubscribed, marketing_eligible,
        last_event, last_event_at, created_at, updated_at
      ) VALUES (?, ?, ?, NULL, NULL, NULL, '{}', 1, 1, 'contact.unsubscribed', ?, ?, ?)`
    )
      .bind(createId('ct'), site.id, email, now, now, now)
      .run();
  }

  // Cancel pending marketing jobs for this recipient (leave transactional jobs untouched!)
  await c.env.DB.prepare(
    `UPDATE scheduled_jobs
     SET status = 'cancelled', error_message = 'Cancelled: recipient unsubscribed via one-click'
     WHERE site_id = ? AND LOWER(recipient_email) = ? AND status = 'pending'
       AND (category IS NULL OR category = 'marketing')`
  )
    .bind(site.id, email)
    .run();

  if (site.outbound_webhook_url) {
    const task = emitOutboundWebhook(
      site,
      'contact.unsubscribed',
      { email, source: 'one_click_unsubscribe' },
      c.env
    );
    try {
      c.executionCtx.waitUntil(task);
    } catch {
      await task;
    }
  }

  return c.body(null, 204);
});

// ============================================================================
// Fallback: API 404 or Static Assets SPA
// ============================================================================

app.all('/api/*', (c) => c.json({ error: 'API route not found' }, 404));

app.all('*', async (c) => {
  if (c.env?.ASSETS) {
    return c.env.ASSETS.fetch(c.req.raw);
  }
  return c.json({ error: 'Not found' }, 404);
});

export default {
  fetch: app.fetch,
  scheduled: handleScheduled,
};
