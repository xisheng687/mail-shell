import type {
  ContactRow,
  EmailCategory,
  InboundEvent,
  InboundEventRow,
  IngestEventRequest,
  IngestEventResponse,
  RuleCondition,
  RuleRow,
  ScheduledJob,
  ScheduledJobRow,
  SegmentRow,
  SendLog,
  SiteRow,
  WorkerEnv,
} from '../shared/types';
import { evaluateConditions } from './conditions';
import { dispatchJob } from './cron';
import { deferIfQuietHours } from './quiet-hours';
import { sha256Hex } from './security';
import { evaluateContactAgainstSegment, validateSegmentDefinition } from './segments';
import {
  addMinutesIso,
  canonicalJsonStringify,
  createId,
  mapInboundEventRow,
  mapJobRow,
  nowIso,
  safeJsonParse,
} from './utils';

export type IngestEventResult =
  | { ok: true; idempotentReplay?: boolean; data: IngestEventResponse }
  | { ok: false; status: number; error: string };

/** Resolve a site by API key, site_id, site_slug, or generic `site` (id or slug). */
export async function resolveSite(
  db: D1Database,
  identifier: { apiKey?: string | null; siteId?: string; siteSlug?: string; site?: string }
): Promise<SiteRow | null> {
  if (identifier.apiKey?.trim()) {
    const byKey = await db
      .prepare('SELECT * FROM sites WHERE api_key = ?')
      .bind(identifier.apiKey.trim())
      .first<SiteRow>();
    if (byKey) return byKey;
  }

  if (identifier.siteId?.trim()) {
    const byId = await db
      .prepare('SELECT * FROM sites WHERE id = ? OR slug = ?')
      .bind(identifier.siteId.trim(), identifier.siteId.trim())
      .first<SiteRow>();
    if (byId) return byId;
  }

  if (identifier.siteSlug?.trim()) {
    const bySlug = await db
      .prepare('SELECT * FROM sites WHERE slug = ? OR id = ?')
      .bind(identifier.siteSlug.trim(), identifier.siteSlug.trim())
      .first<SiteRow>();
    if (bySlug) return bySlug;
  }

  if (identifier.site?.trim()) {
    const val = identifier.site.trim();
    const byGeneric = await db
      .prepare('SELECT * FROM sites WHERE slug = ? OR id = ?')
      .bind(val, val)
      .first<SiteRow>();
    if (byGeneric) return byGeneric;
  }

  return null;
}

function parseTraitValue(raw: unknown): unknown {
  if (typeof raw !== 'string') return raw;
  if (raw === 'true') return true;
  if (raw === 'false') return false;
  if (/^-?\d+(\.\d+)?$/.test(raw)) {
    const n = Number(raw);
    if (Number.isFinite(n)) return n;
  }
  return raw;
}

function sanitizeJsonObject(raw?: Record<string, unknown>): Record<string, unknown> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (v === undefined || k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
    out[k] = v;
  }
  return out;
}

/**
 * Ingest an inbound domain event (V1.2):
 * 1. Deduplicate on `(site_id, idempotency_key)` (200 on identical replay, 409 on payload mismatch)
 * 2. Persist into `inbound_events` with normalized decoupled context
 * 3. Auto-upsert `contacts` (country, locale, timezone, currency, merged traits)
 * 4. Scope-aware cancellation of pending `scheduled_jobs` where `cancel_on_event == event`
 * 5. Match enabled `rules` + evaluate `conditions_json`:
 *    - `transactional`: bypasses `unsubscribed` & quiet hours
 *    - `marketing`: enforces `unsubscribed=0 && marketing_eligible=1` and defers quiet hours
 * 6. Dispatch 0-delay non-deferred rules immediately
 */
export async function ingestEvent(
  db: D1Database,
  env: WorkerEnv,
  input: IngestEventRequest,
  options: { apiKey?: string | null; publicUrl: string; cfCountry?: string | null; isAdmin?: boolean }
): Promise<IngestEventResult> {
  let site: SiteRow | null = null;

  if (options.apiKey?.trim()) {
    site = await db
      .prepare('SELECT * FROM sites WHERE api_key = ?')
      .bind(options.apiKey.trim())
      .first<SiteRow>();
    if (!site) {
      return { ok: false, status: 401, error: 'Invalid X-API-Key.' };
    }
    const requestedSite = (input.site_id || input.site_slug || input.site || '').trim();
    if (requestedSite && requestedSite !== site.id && requestedSite !== site.slug) {
      return { ok: false, status: 403, error: 'X-API-Key does not match the requested site.' };
    }
  } else if (env.MAILSHELL_ENV === 'production' && !options.isAdmin) {
    return {
      ok: false,
      status: 401,
      error: 'X-API-Key header is required for POST /api/events in production.',
    };
  } else {
    site = await resolveSite(db, {
      siteId: input.site_id,
      siteSlug: input.site_slug,
      site: input.site,
    });
  }

  if (!site) {
    return {
      ok: false,
      status: 404,
      error: 'Site not found. Provide a valid site/site_slug/site_id or X-API-Key header.',
    };
  }

  const eventName = (input.event_name ?? input.event ?? '').trim();
  const recipientEmail = (input.recipient_email ?? input.email ?? '').trim().toLowerCase();

  if (!eventName) {
    return { ok: false, status: 400, error: 'Missing required field: event (or event_name).' };
  }
  if (!recipientEmail || !recipientEmail.includes('@')) {
    return { ok: false, status: 400, error: 'Missing or invalid field: email (or recipient_email).' };
  }

  const rawVars = sanitizeJsonObject(input.vars);
  const rawTraits = sanitizeJsonObject(input.traits);

  const strVar = (k: string): string => (typeof rawVars[k] === 'string' ? (rawVars[k] as string).trim() : '');

  // Decoupled global dimensions (explicit top-level fields take precedence over vars, cfCountry is last fallback)
  const rawCountry = (input.country?.trim() || strVar('country') || strVar('market') || options.cfCountry || '')
    .trim()
    .toUpperCase();
  const eventCountry = rawCountry && rawCountry !== 'XX' && rawCountry !== 'T1' ? rawCountry : null;
  const eventLocale = (input.ui_locale?.trim() || input.locale?.trim() || strVar('ui_locale') || strVar('locale')) || null;
  const eventCurrency = (input.currency?.trim() || strVar('currency')).toUpperCase() || null;
  const eventTimezone = (input.timezone?.trim() || strVar('timezone')) || null;
  const eventNameDisplay = (strVar('name') || strVar('display_name')) || null;
  const scopeKey = input.scope_key?.trim() || null;
  const idempotencyKey = input.idempotency_key?.trim() || null;

  const contextObj = {
    country: eventCountry,
    locale: eventLocale,
    currency: eventCurrency,
    timezone: eventTimezone,
    scope_key: scopeKey,
  };

  // Canonical payload hash (recursively sorted keys) so vars key order never causes false 409
  const payloadHash = await sha256Hex(
    canonicalJsonStringify({
      site_id: site.id,
      event: eventName,
      email: recipientEmail,
      context: contextObj,
      traits: rawTraits,
      vars: rawVars,
    })
  );

  // 1. Idempotency check
  if (idempotencyKey) {
    const existingEvent = await db
      .prepare('SELECT * FROM inbound_events WHERE site_id = ? AND idempotency_key = ?')
      .bind(site.id, idempotencyKey)
      .first<InboundEventRow>();

    if (existingEvent) {
      if (existingEvent.payload_hash && existingEvent.payload_hash !== payloadHash) {
        return {
          ok: false,
          status: 409,
          error: `Idempotency key "${idempotencyKey}" already used with a different payload.`,
        };
      }

      const { results: existingJobs } = await db
        .prepare('SELECT * FROM scheduled_jobs WHERE event_id = ? ORDER BY created_at ASC')
        .bind(existingEvent.id)
        .all<ScheduledJobRow>();

      const jobIds = existingJobs.map((j) => j.id);
      let existingLogs: SendLog[] = [];
      if (jobIds.length > 0) {
        const placeholders = jobIds.map(() => '?').join(',');
        const { results } = await db
          .prepare(`SELECT * FROM send_logs WHERE job_id IN (${placeholders})`)
          .bind(...jobIds)
          .all<SendLog>();
        existingLogs = results;
      }

      return {
        ok: true,
        idempotentReplay: true,
        data: {
          event: mapInboundEventRow(existingEvent),
          cancelled_job_ids: [],
          scheduled_jobs: existingJobs.map(mapJobRow),
          sent_logs: existingLogs,
        },
      };
    }
  }

  const varsJson = JSON.stringify({
    ...rawVars,
    ...(eventCurrency && rawVars.currency === undefined ? { currency: eventCurrency } : {}),
  });
  const timestamp = nowIso();
  const eventId = createId('evt');

  // 2. Store inbound_event (with orphan rollback if post-insert contact/job steps throw)
  await db
    .prepare(
      `INSERT INTO inbound_events (
        id, site_id, event_name, recipient_email, vars_json,
        idempotency_key, payload_hash, context_json, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      eventId,
      site.id,
      eventName,
      recipientEmail,
      varsJson,
      idempotencyKey,
      payloadHash,
      JSON.stringify(contextObj),
      timestamp
    )
    .run();

  try {
  // 2b. Upsert O(1) contact_event_stats rollup for usage-depth segments
  await db
    .prepare(
      `INSERT INTO contact_event_stats (site_id, recipient_email, event_name, total_count, first_seen_at, last_seen_at)
       VALUES (?, ?, ?, 1, ?, ?)
       ON CONFLICT(site_id, recipient_email, event_name)
       DO UPDATE SET total_count = total_count + 1, last_seen_at = excluded.last_seen_at`
    )
    .bind(site.id, recipientEmail, eventName, timestamp, timestamp)
    .run();

  const inboundEvent: InboundEvent = {
    id: eventId,
    site_id: site.id,
    event_name: eventName,
    recipient_email: recipientEmail,
    vars: rawVars as Record<string, string>,
    created_at: timestamp,
  };

  // 3. Auto-upsert contact directory entry
  const existingContact = await db
    .prepare('SELECT * FROM contacts WHERE site_id = ? AND LOWER(email) = ?')
    .bind(site.id, recipientEmail)
    .first<ContactRow>();

  const existingTraits = safeJsonParse<Record<string, unknown>>(existingContact?.traits_json, {});
  const mergedTraits: Record<string, unknown> = { ...existingTraits };
  for (const [k, v] of Object.entries(rawVars)) {
    if (['country', 'locale', 'ui_locale', 'timezone', 'currency', 'name', 'display_name'].includes(k)) continue;
    if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
      mergedTraits[k] = parseTraitValue(v);
    }
  }
  for (const [k, v] of Object.entries(rawTraits)) {
    mergedTraits[k] = parseTraitValue(v);
  }

  const isUnsubscribeEvent = eventName === 'user.unsubscribed' || eventName === 'unsubscribe';
  const effectiveCountry = eventCountry ?? existingContact?.country ?? null;
  const effectiveLocale = eventLocale ?? existingContact?.locale ?? null;
  const effectiveTimezone = eventTimezone ?? existingContact?.timezone ?? site.default_timezone ?? null;
  const effectiveCurrency = eventCurrency ?? existingContact?.currency ?? null;
  const effectiveName = eventNameDisplay ?? existingContact?.name ?? null;
  const unsubscribedFlag = isUnsubscribeEvent ? 1 : (existingContact?.unsubscribed ?? 0);
  const marketingEligibleFlag = existingContact?.marketing_eligible ?? 1;

  let contactId: string;
  if (existingContact) {
    contactId = existingContact.id;
    await db
      .prepare(
        `UPDATE contacts
         SET name = ?, country = ?, locale = ?, timezone = ?, currency = ?,
             traits_json = ?, unsubscribed = MAX(unsubscribed, ?), last_event = ?, last_event_at = ?, updated_at = ?
         WHERE id = ?`
      )
      .bind(
        effectiveName,
        effectiveCountry,
        effectiveLocale,
        effectiveTimezone,
        effectiveCurrency,
        JSON.stringify(mergedTraits),
        unsubscribedFlag,
        eventName,
        timestamp,
        timestamp,
        existingContact.id
      )
      .run();
  } else {
    contactId = createId('ct');
    await db
      .prepare(
        `INSERT INTO contacts (
          id, site_id, email, name, country, locale, timezone, currency,
          traits_json, unsubscribed, marketing_eligible, last_event, last_event_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)`
      )
      .bind(
        contactId,
        site.id,
        recipientEmail,
        effectiveName,
        effectiveCountry,
        effectiveLocale,
        effectiveTimezone,
        effectiveCurrency,
        JSON.stringify(mergedTraits),
        unsubscribedFlag,
        eventName,
        timestamp,
        timestamp,
        timestamp
      )
      .run();
  }

  // 4. Scope-aware cancellation of matching pending jobs
  const cancelQuery = scopeKey
    ? `SELECT sj.id
       FROM scheduled_jobs sj
       INNER JOIN rules r ON sj.rule_id = r.id
       WHERE sj.site_id = ?
         AND LOWER(sj.recipient_email) = ?
         AND sj.status = 'pending'
         AND r.cancel_on_event = ?
         AND (sj.scope_key = ? OR sj.scope_key IS NULL)`
    : `SELECT sj.id
       FROM scheduled_jobs sj
       INNER JOIN rules r ON sj.rule_id = r.id
       WHERE sj.site_id = ?
         AND LOWER(sj.recipient_email) = ?
         AND sj.status = 'pending'
         AND r.cancel_on_event = ?`;

  const cancelBinds = scopeKey
    ? [site.id, recipientEmail, eventName, scopeKey]
    : [site.id, recipientEmail, eventName];

  const { results: jobsToCancel } = await db
    .prepare(cancelQuery)
    .bind(...cancelBinds)
    .all<{ id: string }>();

  const cancelledJobIds: string[] = [];
  for (const row of jobsToCancel) {
    await db
      .prepare(
        `UPDATE scheduled_jobs
         SET status = 'cancelled', error_message = ?
         WHERE id = ? AND status = 'pending'`
      )
      .bind(`Cancelled by event: ${eventName}`, row.id)
      .run();
    cancelledJobIds.push(row.id);
  }

  // 5. Match enabled rules for (site_id, trigger_event) + template category
  const { results: matchingRules } = await db
    .prepare(
      `SELECT r.*, t.category AS template_category
       FROM rules r
       INNER JOIN templates t ON r.template_id = t.id
       WHERE r.site_id = ? AND r.trigger_event = ? AND r.enabled = 1
       ORDER BY r.delay_minutes ASC, r.created_at ASC`
    )
    .bind(site.id, eventName)
    .all<RuleRow & { template_category?: EmailCategory }>();

  const conditionContext: Record<string, unknown> = {
    ...mergedTraits,
    ...rawVars,
    country: effectiveCountry,
    locale: effectiveLocale,
    ui_locale: effectiveLocale,
    timezone: effectiveTimezone,
    currency: effectiveCurrency,
    email: recipientEmail,
    name: effectiveName,
    event: eventName,
  };

  const scheduledJobs: ScheduledJob[] = [];
  const sentLogs: SendLog[] = [];
  const processImmediate = input.process_immediate !== false;
  const quietStart = site.quiet_hours_start ?? 1320;
  const quietEnd = site.quiet_hours_end ?? 480;

  for (const rule of matchingRules) {
    const category: EmailCategory = rule.template_category ?? 'marketing';

    // Policy split: marketing respects unsubscribed/marketing_eligible; transactional ALWAYS bypasses!
    if (category === 'marketing' && (unsubscribedFlag === 1 || marketingEligibleFlag === 0)) {
      continue;
    }

    const conditions = safeJsonParse<RuleCondition[]>(rule.conditions_json, []);
    if (!evaluateConditions(conditions, conditionContext)) {
      continue;
    }

    // Enforce optional rule.segment_id via unified segment SQL evaluator (fail-closed if missing/invalid)
    if (rule.segment_id) {
      const segRow = await db
        .prepare('SELECT * FROM segments WHERE id = ? AND site_id = ?')
        .bind(rule.segment_id, site.id)
        .first<SegmentRow>();
      if (!segRow) continue;
      let parsedDef: unknown;
      try {
        parsedDef = JSON.parse(segRow.definition_json);
      } catch {
        continue;
      }
      const validated = validateSegmentDefinition(parsedDef);
      if (!validated.ok) continue;
      const inSegment = await evaluateContactAgainstSegment(db, site.id, contactId, validated.value, timestamp);
      if (!inSegment) continue;
    }

    const jobId = createId('job');
    let runAt = addMinutesIso(timestamp, rule.delay_minutes);
    let wasDeferred = false;

    // Quiet hours deferral applies to ALL marketing jobs (including 0-delay); transactional bypasses
    if (category === 'marketing' && effectiveTimezone) {
      const qh = deferIfQuietHours(runAt, effectiveTimezone, quietStart, quietEnd);
      runAt = qh.runAt;
      wasDeferred = qh.deferred;
    }

    const useDataHook = rule.use_data_hook ? 1 : 0;

    await db
      .prepare(
        `INSERT INTO scheduled_jobs (
          id, site_id, rule_id, template_id, recipient_email, vars_json,
          status, run_at, sent_at, error_message, country, locale,
          campaign_id, event_id, category, timezone, currency, scope_key, use_data_hook, hook_attempts,
          created_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, NULL, NULL, ?, ?, NULL, ?, ?, ?, ?, ?, ?, 0, ?)`
      )
      .bind(
        jobId,
        site.id,
        rule.id,
        rule.template_id,
        recipientEmail,
        varsJson,
        runAt,
        effectiveCountry,
        effectiveLocale,
        eventId,
        category,
        effectiveTimezone,
        effectiveCurrency,
        scopeKey,
        useDataHook,
        timestamp
      )
      .run();

    const jobRow: ScheduledJobRow = {
      id: jobId,
      site_id: site.id,
      rule_id: rule.id,
      template_id: rule.template_id,
      recipient_email: recipientEmail,
      vars_json: varsJson,
      status: 'pending',
      run_at: runAt,
      sent_at: null,
      error_message: null,
      country: effectiveCountry,
      locale: effectiveLocale,
      campaign_id: null,
      event_id: eventId,
      category,
      timezone: effectiveTimezone,
      currency: effectiveCurrency,
      scope_key: scopeKey,
      use_data_hook: useDataHook,
      hook_attempts: 0,
      created_at: timestamp,
    };

    // 6. Immediately dispatch 0-delay non-deferred rules unless disabled
    if (rule.delay_minutes === 0 && !wasDeferred && processImmediate) {
      const dispatchOutcome = await dispatchJob(db, env, jobRow, options.publicUrl);
      if (dispatchOutcome.status === 'sent' || dispatchOutcome.status === 'failed' || dispatchOutcome.status === 'cancelled') {
        jobRow.status = dispatchOutcome.status;
      }
      jobRow.sent_at = dispatchOutcome.status === 'sent' ? (dispatchOutcome.log?.created_at ?? nowIso()) : null;
      jobRow.error_message = dispatchOutcome.error ?? null;
      if (dispatchOutcome.log) {
        sentLogs.push(dispatchOutcome.log);
      }
    }

    scheduledJobs.push(mapJobRow(jobRow));
  }

  return {
    ok: true,
    data: {
      event: inboundEvent,
      cancelled_job_ids: cancelledJobIds,
      scheduled_jobs: scheduledJobs,
      sent_logs: sentLogs,
    },
  };
  } catch (err) {
    // Roll back orphan inbound_event so retrying the same idempotency_key does not return 200 with 0 contacts/jobs
    await db.prepare('DELETE FROM inbound_events WHERE id = ?').bind(eventId).run().catch(() => {});
    throw err;
  }
}
