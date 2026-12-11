import type {
  Campaign,
  CampaignRow,
  ContactRow,
  EmailCategory,
  ProcessQueueResponse,
  ProviderConfig,
  RuleCondition,
  ScheduledJobRow,
  SegmentRow,
  SendLogRow,
  SiteRow,
  TemplateRow,
  TemplateVariantsMap,
  WorkerEnv,
} from '../shared/types';
import { evaluateConditions } from './conditions';
import { sendWithProvider } from './providers';
import { deferIfQuietHours } from './quiet-hours';
import {
  type ExtendedWorkerEnv,
  signTrackingLinksInHtml,
  signUnsubscribeToken,
} from './security';
import { compileSegmentToSql, validateSegmentDefinition } from './segments';
import { renderEmail, resolveTemplateVariant } from './template-engine';
import {
  addMinutesIso,
  createId,
  isLocalhostUrl,
  mapCampaignRow,
  nowIso,
  resolvePublicUrl,
  safeJsonParse,
} from './utils';
import { callDataHook, emitOutboundWebhook } from './webhooks';

const DATA_HOOK_BACKOFF_MINUTES = [5, 15, 60];
const DEFAULT_CAMPAIGN_PAGE_SIZE = 25;

export interface DispatchJobResult {
  job_id: string;
  status: 'sent' | 'failed' | 'cancelled' | 'deferred';
  log?: SendLogRow;
  error?: string;
}

export interface DispatchCache {
  sites: Map<string, SiteRow>;
  templates: Map<string, TemplateRow>;
}

/**
 * Render (with BCP-47 locale variant chain, RTL, safe blocks/formatMoney, optional data hook)
 * and dispatch a single scheduled job using a worker lease.
 */
export async function dispatchJob(
  db: D1Database,
  env: WorkerEnv,
  job: ScheduledJobRow,
  publicUrl: string,
  nowOverride?: string,
  cache?: DispatchCache
): Promise<DispatchJobResult> {
  const claimNow = nowOverride ?? nowIso();
  const claimToken = createId('clm');
  const leaseUntil = addMinutesIso(claimNow, 5);

  // Atomically claim pending job with lease ONLY (do NOT stamp dispatch_started_at until right before provider send,
  // so render/hook crashes remain recoverable after lease_until expires)
  const claimRes = await db
    .prepare(
      `UPDATE scheduled_jobs
       SET claim_token = ?, lease_until = ?
       WHERE id = ?
         AND status = 'pending'
         AND run_at <= ?
         AND dispatch_started_at IS NULL
         AND (lease_until IS NULL OR lease_until < ?)`
    )
    .bind(claimToken, leaseUntil, job.id, claimNow, claimNow)
    .run();

  const claimedChanges = Number((claimRes as { meta?: { changes?: number } })?.meta?.changes ?? 1);
  if (claimedChanges === 0) {
    return { job_id: job.id, status: 'failed', error: 'Job already claimed or no longer pending' };
  }

  let site: SiteRow | null = cache?.sites.get(job.site_id) ?? null;
  if (!site) {
    site = await db
      .prepare('SELECT * FROM sites WHERE id = ?')
      .bind(job.site_id)
      .first<SiteRow>();
    if (site && cache) cache.sites.set(job.site_id, site);
  }

  if (!site) {
    const error = `Site not found: ${job.site_id}`;
    await db
      .prepare(
        "UPDATE scheduled_jobs SET status = 'failed', claim_token = NULL, lease_until = NULL, error_message = ? WHERE id = ? AND claim_token = ? AND status = 'pending'"
      )
      .bind(error, job.id, claimToken)
      .run();
    return { job_id: job.id, status: 'failed', error };
  }

  const tplCacheKey = `${job.site_id}:${job.template_id}`;
  let template: TemplateRow | null = cache?.templates.get(tplCacheKey) ?? null;
  if (!template) {
    template = await db
      .prepare('SELECT * FROM templates WHERE id = ? AND site_id = ?')
      .bind(job.template_id, job.site_id)
      .first<TemplateRow>();
    if (template && cache) cache.templates.set(tplCacheKey, template);
  }

  if (!template) {
    const error = `Template not found for site: ${job.template_id}`;
    await db
      .prepare(
        "UPDATE scheduled_jobs SET status = 'failed', claim_token = NULL, lease_until = NULL, error_message = ? WHERE id = ? AND claim_token = ? AND status = 'pending'"
      )
      .bind(error, job.id, claimToken)
      .run();
    return { job_id: job.id, status: 'failed', error };
  }

  const category: EmailCategory = job.category ?? template.category ?? 'marketing';

  // Hard bounce / complaint / manual suppression check (blocks ALL categories)
  const suppressed = await db
    .prepare('SELECT reason FROM suppressions WHERE site_id = ? AND LOWER(email) = ? LIMIT 1')
    .bind(job.site_id, job.recipient_email.toLowerCase())
    .first<{ reason: string }>();

  if (suppressed) {
    const reasonMsg = `suppressed:${suppressed.reason}`;
    await db
      .prepare(
        `UPDATE scheduled_jobs
         SET status = 'cancelled', claim_token = NULL, lease_until = NULL, error_message = ?
         WHERE id = ? AND claim_token = ? AND status = 'pending'`
      )
      .bind(reasonMsg, job.id, claimToken)
      .run();
    return { job_id: job.id, status: 'cancelled', error: reasonMsg };
  }

  // Category-aware opt-out, frequency capping & quiet-hours enforcement (marketing only; transactional exempt!)
  if (category === 'marketing') {
    const contact = await db
      .prepare('SELECT unsubscribed, marketing_eligible, timezone FROM contacts WHERE site_id = ? AND LOWER(email) = ?')
      .bind(job.site_id, job.recipient_email.toLowerCase())
      .first<{ unsubscribed: number; marketing_eligible?: number; timezone?: string | null }>();

    if (contact && (contact.unsubscribed === 1 || contact.marketing_eligible === 0)) {
      await db
        .prepare(
          `UPDATE scheduled_jobs
           SET status = 'cancelled', claim_token = NULL, lease_until = NULL,
               error_message = 'Skipped: recipient unsubscribed or ineligible for marketing'
           WHERE id = ? AND claim_token = ? AND status = 'pending'`
        )
        .bind(job.id, claimToken)
        .run();
      return { job_id: job.id, status: 'cancelled', error: 'Skipped: recipient unsubscribed' };
    }

    // Frequency Capping (Smart Sending): 24h and 7d caps on marketing sends
    const max24h = site.max_marketing_per_24h ?? 0;
    const max7d = site.max_marketing_per_7d ?? 0;
    const claimMs = Date.parse(claimNow) || Date.now();
    let capExceeded = false;

    if (max24h > 0) {
      const since24h = nowIso(new Date(claimMs - 24 * 3_600_000));
      const row24 = await db
        .prepare(
          `SELECT COUNT(*) AS cnt FROM send_logs
           WHERE site_id = ? AND LOWER(recipient_email) = ? AND category = 'marketing'
             AND status = 'sent' AND created_at >= ?`
        )
        .bind(job.site_id, job.recipient_email.toLowerCase(), since24h)
        .first<{ cnt: number }>();
      if (Number(row24?.cnt ?? 0) >= max24h) capExceeded = true;
    }

    if (!capExceeded && max7d > 0) {
      const since7d = nowIso(new Date(claimMs - 7 * 86_400_000));
      const row7d = await db
        .prepare(
          `SELECT COUNT(*) AS cnt FROM send_logs
           WHERE site_id = ? AND LOWER(recipient_email) = ? AND category = 'marketing'
             AND status = 'sent' AND created_at >= ?`
        )
        .bind(job.site_id, job.recipient_email.toLowerCase(), since7d)
        .first<{ cnt: number }>();
      if (Number(row7d?.cnt ?? 0) >= max7d) capExceeded = true;
    }

    if (capExceeded) {
      await db
        .prepare(
          `UPDATE scheduled_jobs
           SET status = 'cancelled', claim_token = NULL, lease_until = NULL,
               error_message = 'frequency_cap_exceeded'
           WHERE id = ? AND claim_token = ? AND status = 'pending'`
        )
        .bind(job.id, claimToken)
        .run();
      return { job_id: job.id, status: 'cancelled', error: 'frequency_cap_exceeded' };
    }

    const effectiveTz = job.timezone ?? contact?.timezone ?? site.default_timezone ?? null;
    if (effectiveTz) {
      const qh = deferIfQuietHours(
        claimNow,
        effectiveTz,
        site.quiet_hours_start ?? 1320,
        site.quiet_hours_end ?? 480
      );
      if (qh.deferred) {
        await db
          .prepare(
            `UPDATE scheduled_jobs
             SET run_at = ?, claim_token = NULL, lease_until = NULL
             WHERE id = ? AND claim_token = ? AND status = 'pending'`
          )
          .bind(qh.runAt, job.id, claimToken)
          .run();
        return { job_id: job.id, status: 'deferred', error: `Deferred for quiet hours until ${qh.runAt}` };
      }
    }
  }

  // Parse vars (supports nested JSON objects/arrays in V1.2)
  let vars = safeJsonParse<Record<string, unknown>>(job.vars_json, {});

  // Optional pre-send Inbound Pull data_hook_url
  if (job.use_data_hook === 1 && site.data_hook_url?.trim()) {
    const hookRes = await callDataHook(
      site,
      {
        site_id: site.id,
        job_id: job.id,
        event_id: job.event_id ?? null,
        scope_key: job.scope_key ?? null,
        email: job.recipient_email,
      },
      env
    );

    if (!hookRes.ok) {
      const attempts = (job.hook_attempts ?? 0) + 1;
      if (hookRes.retryable && attempts <= DATA_HOOK_BACKOFF_MINUTES.length) {
        const delayMin = DATA_HOOK_BACKOFF_MINUTES[attempts - 1];
        const nextRunAt = addMinutesIso(nowIso(), delayMin);
        await db
          .prepare(
            `UPDATE scheduled_jobs
             SET hook_attempts = ?, run_at = ?, claim_token = NULL, lease_until = NULL,
                 dispatch_started_at = NULL, error_message = ?
             WHERE id = ?`
          )
          .bind(attempts, nextRunAt, `Data hook retry ${attempts}/3: ${hookRes.error}`, job.id)
          .run();
        return { job_id: job.id, status: 'deferred', error: hookRes.error };
      }

      await db
        .prepare(
          `UPDATE scheduled_jobs
           SET status = 'failed', hook_attempts = ?, claim_token = NULL, lease_until = NULL, error_message = ?
           WHERE id = ?`
        )
        .bind(attempts, hookRes.error, job.id)
        .run();
      return { job_id: job.id, status: 'failed', error: hookRes.error };
    }

    if (hookRes.skip) {
      const reason = hookRes.reason || 'Skipped by pre-send data hook';
      await db
        .prepare(
          `UPDATE scheduled_jobs
           SET status = 'cancelled', claim_token = NULL, lease_until = NULL, error_message = ?
           WHERE id = ?`
        )
        .bind(reason, job.id)
        .run();
      return { job_id: job.id, status: 'cancelled', error: reason };
    }

    vars = { ...vars, ...hookRes.vars };
  }

  const logId = createId('log');
  const country = job.country ?? (typeof vars.country === 'string' ? vars.country : null);
  const locale = job.locale ?? (typeof vars.ui_locale === 'string' ? vars.ui_locale : typeof vars.locale === 'string' ? vars.locale : null);
  const currency = job.currency ?? (typeof vars.currency === 'string' ? vars.currency : null);

  const trackingSecret = (env as ExtendedWorkerEnv).TRACKING_SECRET || site.api_key;
  const emailHeaders: Record<string, string> = {};

  // Never emit broken http://localhost tracking/unsubscribe URLs in production
  const hasSafePublicUrl =
    Boolean(publicUrl) && !(env.MAILSHELL_ENV === 'production' && isLocalhostUrl(publicUrl));

  // Marketing emails get RFC 8058 List-Unsubscribe headers & unsubscribe_url variable when public URL is valid
  if (category === 'marketing' && hasSafePublicUrl) {
    const unsubToken = await signUnsubscribeToken(site.id, job.recipient_email, trackingSecret);
    const unsubUrl = `${publicUrl.replace(/\/+$/, '')}/t/u/${encodeURIComponent(unsubToken)}`;
    emailHeaders['List-Unsubscribe'] = `<${unsubUrl}>`;
    emailHeaders['List-Unsubscribe-Post'] = 'List-Unsubscribe=One-Click';
    vars = { ...vars, unsubscribe_url: unsubUrl };
  }

  const variants = safeJsonParse<TemplateVariantsMap>(template.variants_json, {});
  const resolved = resolveTemplateVariant(
    {
      subject: template.subject,
      html_body: template.html_body,
      text_body: template.text_body,
      variants,
      base_locale: template.base_locale,
    },
    locale
  );

  const matchedLocale = resolved.matched_locale ?? template.base_locale ?? 'default';

  // Transactional disables open/click tracking pixels by default; Marketing enables tracking when public URL is safe
  const enableTracking = category === 'marketing' && hasSafePublicUrl;

  const rendered = renderEmail({
    subject: resolved.subject,
    htmlBody: resolved.html_body,
    textBody: resolved.text_body,
    vars,
    locale: locale ?? template.base_locale ?? 'en',
    currency,
    dir: resolved.dir,
    logId,
    publicUrl,
    enableTracking,
  });

  const finalHtml = enableTracking
    ? await signTrackingLinksInHtml(rendered.html, logId, publicUrl, trackingSecret)
    : rendered.html;

  // Marketing sender/provider isolation if configured on site
  const useMarketingChannel = category === 'marketing' && Boolean(site.marketing_provider_type);
  const providerType = useMarketingChannel ? site.marketing_provider_type! : site.provider_type;
  const providerConfig = useMarketingChannel
    ? safeJsonParse<ProviderConfig>(site.marketing_provider_config_json, {})
    : safeJsonParse<ProviderConfig>(site.provider_config_json, {});
  const fromEmail =
    category === 'marketing' && site.marketing_from_email?.trim()
      ? site.marketing_from_email.trim()
      : site.from_email;

  // Stamp dispatch_started_at right before external provider call, guarded by claim_token & status='pending'
  const sendGuard = await db
    .prepare(
      `UPDATE scheduled_jobs
       SET dispatch_started_at = ?
       WHERE id = ? AND claim_token = ? AND status = 'pending' AND dispatch_started_at IS NULL`
    )
    .bind(nowIso(), job.id, claimToken)
    .run();
  const guardChanges = Number((sendGuard as { meta?: { changes?: number } })?.meta?.changes ?? 1);
  if (guardChanges === 0) {
    return { job_id: job.id, status: 'cancelled', error: 'Job cancelled or lease lost before send' };
  }

  const sendResult = await sendWithProvider(
    providerType,
    {
      fromEmail,
      fromName: site.from_name,
      to: job.recipient_email,
      subject: rendered.subject,
      html: finalHtml,
      text: rendered.text,
      headers: emailHeaders,
      metadata: {
        site_id: site.id,
        job_id: job.id,
        template_id: template.id,
        log_id: logId,
        category,
        matched_locale: matchedLocale,
        ...(country ? { country } : {}),
        ...(locale ? { locale } : {}),
      },
    },
    providerConfig,
    env
  );

  const timestamp = nowIso();
  const status: 'sent' | 'failed' = sendResult.ok ? 'sent' : 'failed';
  const errorMessage = sendResult.ok ? null : (sendResult.error ?? 'Provider delivery failed');

  await db
    .prepare(
      `INSERT INTO send_logs (
        id, site_id, job_id, template_id, recipient_email, subject,
        provider_type, status, open_count, click_count, first_opened_at, last_opened_at,
        country, locale, matched_locale, category, error_message, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 0, NULL, NULL, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      logId,
      site.id,
      job.id,
      template.id,
      job.recipient_email,
      rendered.subject,
      providerType,
      status,
      country,
      locale,
      matchedLocale,
      category,
      errorMessage,
      timestamp
    )
    .run();

  if (sendResult.ok) {
    await db
      .prepare(
        `UPDATE scheduled_jobs
         SET status = 'sent', sent_at = ?, claim_token = NULL, lease_until = NULL, error_message = NULL
         WHERE id = ? AND claim_token = ? AND status = 'pending'`
      )
      .bind(timestamp, job.id, claimToken)
      .run();

    if (job.campaign_id) {
      await db
        .prepare('UPDATE campaigns SET sent_count = sent_count + 1, updated_at = ? WHERE id = ?')
        .bind(timestamp, job.campaign_id)
        .run();
    }
  } else {
    await db
      .prepare(
        `UPDATE scheduled_jobs
         SET status = 'failed', sent_at = NULL, claim_token = NULL, lease_until = NULL, error_message = ?
         WHERE id = ? AND claim_token = ? AND status = 'pending'`
      )
      .bind(errorMessage, job.id, claimToken)
      .run();
  }

  const log: SendLogRow = {
    id: logId,
    site_id: site.id,
    job_id: job.id,
    template_id: template.id,
    recipient_email: job.recipient_email,
    subject: rendered.subject,
    provider_type: providerType,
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

  // Emit best-effort outbound event webhook (email.sent / email.failed)
  await emitOutboundWebhook(
    site,
    sendResult.ok ? 'email.sent' : 'email.failed',
    {
      log_id: logId,
      job_id: job.id,
      template_id: template.id,
      recipient_email: job.recipient_email,
      subject: rendered.subject,
      category,
      matched_locale: matchedLocale,
      country,
      locale,
      ...(errorMessage ? { error: errorMessage } : {}),
    },
    env
  );

  return {
    job_id: job.id,
    status,
    log,
    error: sendResult.error,
  };
}

/** Find all marketing-eligible (non-unsubscribed) contacts matching a campaign's segment, geo & trait filters. */
export async function findCampaignRecipients(
  db: D1Database,
  campaign: Pick<CampaignRow, 'site_id' | 'target_country' | 'target_locale' | 'target_filter_json' | 'segment_id'>
): Promise<ContactRow[]> {
  const clauses = ['c.site_id = ?', 'c.unsubscribed = 0', 'c.marketing_eligible = 1'];
  const binds: unknown[] = [campaign.site_id];

  if (campaign.segment_id) {
    const segRow = await db
      .prepare('SELECT * FROM segments WHERE id = ? AND site_id = ?')
      .bind(campaign.segment_id, campaign.site_id)
      .first<SegmentRow>();
    if (!segRow) return [];
    let parsedDef: unknown;
    try {
      parsedDef = JSON.parse(segRow.definition_json);
    } catch {
      return [];
    }
    const validated = validateSegmentDefinition(parsedDef);
    if (!validated.ok) return [];
    const compiled = compileSegmentToSql(campaign.site_id, validated.value);
    clauses.push(`(${compiled.whereSql})`);
    binds.push(...compiled.binds);
  }

  if (campaign.target_country?.trim()) {
    clauses.push('UPPER(c.country) = UPPER(?)');
    binds.push(campaign.target_country.trim());
  }
  if (campaign.target_locale?.trim()) {
    clauses.push('LOWER(c.locale) = LOWER(?)');
    binds.push(campaign.target_locale.trim());
  }

  const { results: contacts } = await db
    .prepare(`SELECT c.* FROM contacts c WHERE ${clauses.join(' AND ')} ORDER BY c.created_at ASC, c.id ASC`)
    .bind(...binds)
    .all<ContactRow>();

  let conditions: RuleCondition[] = [];
  if (campaign.target_filter_json && campaign.target_filter_json.trim()) {
    try {
      const parsed = JSON.parse(campaign.target_filter_json);
      if (!Array.isArray(parsed)) return [];
      conditions = parsed as RuleCondition[];
    } catch {
      return [];
    }
  }
  if (conditions.length === 0) return contacts;

  return contacts.filter((contact) => {
    const traits = safeJsonParse<Record<string, unknown>>(contact.traits_json, {});
    const ctx: Record<string, unknown> = {
      ...traits,
      country: contact.country,
      locale: contact.locale,
      currency: contact.currency,
      timezone: contact.timezone,
      email: contact.email,
      name: contact.name,
    };
    return evaluateConditions(conditions, ctx);
  });
}

export interface EnqueueCampaignPageResult {
  campaign: Campaign;
  enqueued: number;
  audience_done: boolean;
}

/**
 * Paginated campaign audience enqueue (25 contacts/page) into `scheduled_jobs`
 * with `UNIQUE(campaign_id, lower(recipient_email))` deduplication and quiet-hours deferral.
 */
export async function enqueueCampaignPage(
  db: D1Database,
  campaign: CampaignRow,
  options: { pageSize?: number; now?: string } = {}
): Promise<EnqueueCampaignPageResult> {
  const pageSize = Math.min(Math.max(options.pageSize ?? DEFAULT_CAMPAIGN_PAGE_SIZE, 1), 100);
  const now = options.now ?? nowIso();

  const site = await db
    .prepare('SELECT * FROM sites WHERE id = ?')
    .bind(campaign.site_id)
    .first<SiteRow>();

  const audienceBefore = campaign.audience_before || now;

  // Strictly validate target_filter_json before querying
  let conditions: RuleCondition[] = [];
  if (campaign.target_filter_json && campaign.target_filter_json.trim()) {
    try {
      const parsed = JSON.parse(campaign.target_filter_json);
      if (!Array.isArray(parsed)) {
        await db
          .prepare("UPDATE campaigns SET audience_done = 1, status = 'sent', updated_at = ? WHERE id = ?")
          .bind(now, campaign.id)
          .run();
        const cur = await db.prepare('SELECT * FROM campaigns WHERE id = ?').bind(campaign.id).first<CampaignRow>();
        return { campaign: mapCampaignRow(cur ?? campaign), enqueued: 0, audience_done: true };
      }
      conditions = parsed as RuleCondition[];
    } catch {
      await db
        .prepare("UPDATE campaigns SET audience_done = 1, status = 'sent', updated_at = ? WHERE id = ?")
        .bind(now, campaign.id)
        .run();
      const cur = await db.prepare('SELECT * FROM campaigns WHERE id = ?').bind(campaign.id).first<CampaignRow>();
      return { campaign: mapCampaignRow(cur ?? campaign), enqueued: 0, audience_done: true };
    }
  }

  const clauses = [
    'c.site_id = ?',
    'c.unsubscribed = 0',
    'c.marketing_eligible = 1',
    'c.created_at <= ?',
  ];
  const binds: unknown[] = [campaign.site_id, audienceBefore];

  if (campaign.segment_id) {
    const segRow = await db
      .prepare('SELECT * FROM segments WHERE id = ? AND site_id = ?')
      .bind(campaign.segment_id, campaign.site_id)
      .first<SegmentRow>();
    if (!segRow) {
      await db
        .prepare("UPDATE campaigns SET audience_done = 1, status = 'sent', updated_at = ? WHERE id = ?")
        .bind(now, campaign.id)
        .run();
      const cur = await db.prepare('SELECT * FROM campaigns WHERE id = ?').bind(campaign.id).first<CampaignRow>();
      return { campaign: mapCampaignRow(cur ?? campaign), enqueued: 0, audience_done: true };
    }
    let parsedDef: unknown;
    try {
      parsedDef = JSON.parse(segRow.definition_json);
    } catch {
      await db
        .prepare("UPDATE campaigns SET audience_done = 1, status = 'sent', updated_at = ? WHERE id = ?")
        .bind(now, campaign.id)
        .run();
      const cur = await db.prepare('SELECT * FROM campaigns WHERE id = ?').bind(campaign.id).first<CampaignRow>();
      return { campaign: mapCampaignRow(cur ?? campaign), enqueued: 0, audience_done: true };
    }
    const validated = validateSegmentDefinition(parsedDef);
    if (!validated.ok) {
      await db
        .prepare("UPDATE campaigns SET audience_done = 1, status = 'sent', updated_at = ? WHERE id = ?")
        .bind(now, campaign.id)
        .run();
      const cur = await db.prepare('SELECT * FROM campaigns WHERE id = ?').bind(campaign.id).first<CampaignRow>();
      return { campaign: mapCampaignRow(cur ?? campaign), enqueued: 0, audience_done: true };
    }
    const compiled = compileSegmentToSql(campaign.site_id, validated.value, now);
    clauses.push(`(${compiled.whereSql})`);
    binds.push(...compiled.binds);
  }

  if (campaign.target_country?.trim()) {
    clauses.push('UPPER(c.country) = UPPER(?)');
    binds.push(campaign.target_country.trim());
  }
  if (campaign.target_locale?.trim()) {
    clauses.push('LOWER(c.locale) = LOWER(?)');
    binds.push(campaign.target_locale.trim());
  }
  if (campaign.cursor_created_at && campaign.cursor_contact_id) {
    clauses.push('(c.created_at > ? OR (c.created_at = ? AND c.id > ?))');
    binds.push(campaign.cursor_created_at, campaign.cursor_created_at, campaign.cursor_contact_id);
  }

  binds.push(pageSize);

  const { results: pageContacts } = await db
    .prepare(
      `SELECT c.* FROM contacts c
       WHERE ${clauses.join(' AND ')}
       ORDER BY c.created_at ASC, c.id ASC
       LIMIT ?`
    )
    .bind(...binds)
    .all<ContactRow>();

  let enqueued = 0;
  const quietStart = site?.quiet_hours_start ?? 1320;
  const quietEnd = site?.quiet_hours_end ?? 480;

  for (const contact of pageContacts) {
    const traits = safeJsonParse<Record<string, unknown>>(contact.traits_json, {});
    if (conditions.length > 0) {
      const ctx: Record<string, unknown> = {
        ...traits,
        country: contact.country,
        locale: contact.locale,
        currency: contact.currency,
        timezone: contact.timezone,
        email: contact.email,
        name: contact.name,
      };
      if (!evaluateConditions(conditions, ctx)) continue;
    }

    const tz = contact.timezone ?? site?.default_timezone ?? null;
    const { runAt } = deferIfQuietHours(now, tz, quietStart, quietEnd);
    const vars: Record<string, unknown> = {
      ...traits,
      name: contact.name ?? contact.email.split('@')[0],
      email: contact.email,
      ...(contact.country ? { country: contact.country } : {}),
      ...(contact.locale ? { locale: contact.locale, ui_locale: contact.locale } : {}),
      ...(contact.currency ? { currency: contact.currency } : {}),
    };

    const res = await db
      .prepare(
        `INSERT OR IGNORE INTO scheduled_jobs (
          id, site_id, rule_id, template_id, recipient_email, vars_json,
          status, run_at, sent_at, error_message, country, locale,
          campaign_id, event_id, category, timezone, currency, scope_key, use_data_hook, hook_attempts,
          created_at
        ) VALUES (?, ?, NULL, ?, ?, ?, 'pending', ?, NULL, NULL, ?, ?, ?, NULL, 'marketing', ?, ?, NULL, 0, 0, ?)`
      )
      .bind(
        createId('job'),
        campaign.site_id,
        campaign.template_id,
        contact.email.toLowerCase(),
        JSON.stringify(vars),
        runAt,
        contact.country ?? campaign.target_country ?? null,
        contact.locale ?? campaign.target_locale ?? null,
        campaign.id,
        tz,
        contact.currency ?? null,
        now
      )
      .run();

    const changes = Number((res as { meta?: { changes?: number } })?.meta?.changes ?? 1);
    if (changes > 0) enqueued++;
  }

  const audienceDone = pageContacts.length < pageSize;
  const lastContact = pageContacts[pageContacts.length - 1];

  const countRow = await db
    .prepare('SELECT COUNT(*) AS cnt FROM scheduled_jobs WHERE campaign_id = ?')
    .bind(campaign.id)
    .first<{ cnt: number }>();
  const totalEnqueued = Number(countRow?.cnt ?? enqueued);

  await db
    .prepare(
      `UPDATE campaigns
       SET audience_before = ?,
           cursor_created_at = ?,
           cursor_contact_id = ?,
           audience_done = ?,
           total_recipients = ?,
           updated_at = ?
       WHERE id = ?`
    )
    .bind(
      audienceBefore,
      lastContact?.created_at ?? campaign.cursor_created_at ?? null,
      lastContact?.id ?? campaign.cursor_contact_id ?? null,
      audienceDone ? 1 : 0,
      totalEnqueued,
      now,
      campaign.id
    )
    .run();

  const updated = await db
    .prepare('SELECT * FROM campaigns WHERE id = ?')
    .bind(campaign.id)
    .first<CampaignRow>();

  return {
    campaign: mapCampaignRow(updated!),
    enqueued,
    audience_done: audienceDone,
  };
}

/** Mark any `sending` campaigns whose audience is done and have 0 pending jobs as `sent`. */
export async function finalizeCompletedCampaigns(db: D1Database): Promise<number> {
  const { results: sending } = await db
    .prepare("SELECT id FROM campaigns WHERE status = 'sending' AND audience_done = 1")
    .all<{ id: string }>();

  let finalized = 0;
  const now = nowIso();
  for (const row of sending) {
    const pending = await db
      .prepare("SELECT COUNT(*) AS cnt FROM scheduled_jobs WHERE campaign_id = ? AND status = 'pending'")
      .bind(row.id)
      .first<{ cnt: number }>();

    if (Number(pending?.cnt ?? 0) === 0) {
      await db
        .prepare("UPDATE campaigns SET status = 'sent', updated_at = ? WHERE id = ? AND status = 'sending'")
        .bind(now, row.id)
        .run();
      finalized++;
    }
  }
  return finalized;
}

/**
 * Atomically claim a scheduled campaign and enqueue its first page (25 contacts) into `scheduled_jobs`.
 */
export async function startCampaignEnqueue(
  db: D1Database,
  campaign: CampaignRow,
  options: { now?: string } = {}
): Promise<{ skipped: boolean; campaign: Campaign; enqueued: number; audience_done: boolean }> {
  const now = options.now ?? nowIso();
  const claimRes = await db
    .prepare(
      `UPDATE campaigns
       SET status = 'sending', audience_before = COALESCE(audience_before, ?), updated_at = ?
       WHERE id = ? AND status = 'scheduled'`
    )
    .bind(now, now, campaign.id)
    .run();

  const claimedChanges = Number((claimRes as { meta?: { changes?: number } })?.meta?.changes ?? 1);
  if (claimedChanges === 0) {
    const current = await db.prepare('SELECT * FROM campaigns WHERE id = ?').bind(campaign.id).first<CampaignRow>();
    return {
      skipped: true,
      campaign: mapCampaignRow(current ?? campaign),
      enqueued: 0,
      audience_done: Boolean(current?.audience_done),
    };
  }

  const claimed = await db.prepare('SELECT * FROM campaigns WHERE id = ?').bind(campaign.id).first<CampaignRow>();
  const page = await enqueueCampaignPage(db, claimed!, { now });

  // If 0 contacts matched and audience is done, finalize immediately
  if (page.audience_done && page.enqueued === 0) {
    await finalizeCompletedCampaigns(db);
    const finalRow = await db.prepare('SELECT * FROM campaigns WHERE id = ?').bind(campaign.id).first<CampaignRow>();
    return {
      skipped: false,
      campaign: mapCampaignRow(finalRow ?? claimed!),
      enqueued: 0,
      audience_done: true,
    };
  }

  return {
    skipped: false,
    ...page,
  };
}

export interface ProcessDueJobsOptions {
  publicUrl?: string;
  now?: string;
  limit?: number;
  siteId?: string;
}

/**
 * Find due `pending` scheduled jobs with `run_at <= now` (prioritizing transactional over marketing)
 * and dispatch them within the Worker tick budget.
 */
export async function processDueJobs(
  db: D1Database,
  env: WorkerEnv,
  options: ProcessDueJobsOptions = {}
): Promise<ProcessQueueResponse> {
  const now = options.now ?? nowIso();
  const limit = Math.min(Math.max(options.limit ?? 5, 1), 200);
  const publicUrl = options.publicUrl ?? resolvePublicUrl(undefined, env);

  // Reap jobs whose worker crashed AFTER stamping dispatch_started_at so they never stay stuck in 'pending' forever
  await db
    .prepare(
      `UPDATE scheduled_jobs
       SET status = 'failed', claim_token = NULL, lease_until = NULL,
           error_message = 'dispatch_timeout: worker lease expired after provider dispatch started'
       WHERE status = 'pending'
         AND dispatch_started_at IS NOT NULL
         AND lease_until IS NOT NULL
         AND lease_until < ?`
    )
    .bind(now)
    .run();

  let query = `
    SELECT * FROM scheduled_jobs
    WHERE status = 'pending'
      AND run_at <= ?
      AND dispatch_started_at IS NULL
      AND (lease_until IS NULL OR lease_until < ?)
  `;
  const binds: unknown[] = [now, now];

  if (options.siteId) {
    query += ' AND site_id = ?';
    binds.push(options.siteId);
  }

  query += `
    ORDER BY CASE WHEN category = 'transactional' THEN 0 ELSE 1 END ASC,
             run_at ASC,
             created_at ASC
    LIMIT ?
  `;
  binds.push(limit);

  const { results: dueJobs } = await db.prepare(query).bind(...binds).all<ScheduledJobRow>();

  const cache: DispatchCache = { sites: new Map(), templates: new Map() };
  const results: ProcessQueueResponse['results'] = [];
  let sent = 0;
  let failed = 0;

  for (const job of dueJobs) {
    const outcome = await dispatchJob(db, env, job, publicUrl, now, cache);
    if (outcome.status === 'sent') {
      sent++;
      results.push({
        job_id: outcome.job_id,
        status: 'sent',
        ...(outcome.log ? { log_id: outcome.log.id } : {}),
      });
    } else if (outcome.status === 'failed') {
      failed++;
      results.push({
        job_id: outcome.job_id,
        status: 'failed',
        ...(outcome.log ? { log_id: outcome.log.id } : {}),
        ...(outcome.error ? { error: outcome.error } : {}),
      });
    }
  }

  await finalizeCompletedCampaigns(db);

  return {
    processed: dueJobs.length,
    sent,
    failed,
    results,
  };
}

/**
 * Claim due `scheduled` campaigns, enqueue next page (25 contacts) for any `sending` campaigns,
 * and finalize completed campaigns.
 */
export async function processDueCampaigns(
  db: D1Database,
  _env: WorkerEnv,
  options: { now?: string; siteId?: string } = {}
): Promise<EnqueueCampaignPageResult[]> {
  const now = options.now ?? nowIso();

  // 1. Claim newly due scheduled campaigns
  let dueQuery = "SELECT * FROM campaigns WHERE status = 'scheduled' AND scheduled_at <= ?";
  const dueBinds: unknown[] = [now];
  if (options.siteId) {
    dueQuery += ' AND site_id = ?';
    dueBinds.push(options.siteId);
  }
  dueQuery += ' ORDER BY scheduled_at ASC LIMIT 5';

  const { results: dueCampaigns } = await db.prepare(dueQuery).bind(...dueBinds).all<CampaignRow>();
  const outcomes: EnqueueCampaignPageResult[] = [];

  for (const cmp of dueCampaigns) {
    const started = await startCampaignEnqueue(db, cmp, { now });
    if (!started.skipped) {
      outcomes.push({
        campaign: started.campaign,
        enqueued: started.enqueued,
        audience_done: started.audience_done,
      });
    }
  }

  // 2. Continue paginating any in-flight `sending` campaigns with `audience_done = 0`
  let inflightQuery = "SELECT * FROM campaigns WHERE status = 'sending' AND audience_done = 0";
  const inflightBinds: unknown[] = [];
  if (options.siteId) {
    inflightQuery += ' AND site_id = ?';
    inflightBinds.push(options.siteId);
  }
  inflightQuery += ' ORDER BY scheduled_at ASC LIMIT 5';

  const { results: inflight } = await db
    .prepare(inflightQuery)
    .bind(...inflightBinds)
    .all<CampaignRow>();

  const claimedIds = new Set(outcomes.map((o) => o.campaign.id));
  for (const cmp of inflight) {
    if (claimedIds.has(cmp.id)) continue;
    outcomes.push(await enqueueCampaignPage(db, cmp, { now }));
  }

  await finalizeCompletedCampaigns(db);
  return outcomes;
}

/** Cloudflare Workers Scheduled Cron handler (every 5 minutes). */
export async function handleScheduled(
  _event: ScheduledEvent,
  env: WorkerEnv,
  ctx: ExecutionContext
): Promise<void> {
  const publicUrl = resolvePublicUrl(undefined, env);
  const work = (async () => {
    await processDueCampaigns(env.DB, env);
    await processDueJobs(env.DB, env, { publicUrl, limit: 5 });
  })();
  ctx.waitUntil(work);
}
