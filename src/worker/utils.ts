import type {
  Campaign,
  CampaignRow,
  Contact,
  ContactRow,
  InboundEvent,
  InboundEventRow,
  ProviderConfig,
  Rule,
  RuleCondition,
  RuleRow,
  ScheduledJob,
  ScheduledJobRow,
  Segment,
  SegmentDefinition,
  SegmentRow,
  Site,
  SiteRow,
  Suppression,
  SuppressionRow,
  Template,
  TemplateRow,
  TemplateVariantsMap,
  WorkerEnv,
} from '../shared/types';

/** Generate a prefixed unique ID (e.g., site_a1b2c3d4e5f6). */
export function createId(prefix: string): string {
  const raw = crypto.randomUUID().replace(/-/g, '').slice(0, 12);
  return `${prefix}_${raw}`;
}

/** Generate a site API key (e.g., ms_live_<24 hex chars>). */
export function createApiKey(): string {
  const raw = crypto.randomUUID().replace(/-/g, '') + crypto.randomUUID().replace(/-/g, '').slice(0, 8);
  return `ms_live_${raw.slice(0, 32)}`;
}

/** Current UTC timestamp in ISO-8601 seconds format matching SQLite strftime('%Y-%m-%dT%H:%M:%SZ', 'now'). */
export function nowIso(date: Date = new Date()): string {
  return date.toISOString().replace(/\.\d{3}Z$/, 'Z');
}

/** Add minutes to an ISO timestamp and return normalized ISO-8601 seconds string. */
export function addMinutesIso(iso: string, minutes: number): string {
  const ms = Date.parse(iso);
  const base = Number.isNaN(ms) ? Date.now() : ms;
  return nowIso(new Date(base + minutes * 60_000));
}

export function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function mapSiteRow(row: SiteRow): Site {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    domain: row.domain,
    from_email: row.from_email,
    from_name: row.from_name,
    provider_type: row.provider_type,
    provider_config: safeJsonParse<ProviderConfig>(row.provider_config_json, {}),
    api_key: row.api_key,
    default_timezone: row.default_timezone ?? null,
    quiet_hours_start: row.quiet_hours_start ?? 1320,
    quiet_hours_end: row.quiet_hours_end ?? 480,
    marketing_postal_address: row.marketing_postal_address ?? null,
    marketing_from_email: row.marketing_from_email ?? null,
    marketing_provider_type: row.marketing_provider_type ?? null,
    marketing_provider_config: safeJsonParse<ProviderConfig>(row.marketing_provider_config_json, {}),
    data_hook_url: row.data_hook_url ?? null,
    data_hook_secret: row.data_hook_secret ?? null,
    has_data_hook_secret: Boolean(row.data_hook_secret && row.data_hook_secret.length > 0),
    outbound_webhook_url: row.outbound_webhook_url ?? null,
    outbound_webhook_secret: row.outbound_webhook_secret ?? null,
    has_outbound_webhook_secret: Boolean(row.outbound_webhook_secret && row.outbound_webhook_secret.length > 0),
    max_marketing_per_24h: row.max_marketing_per_24h ?? 0,
    max_marketing_per_7d: row.max_marketing_per_7d ?? 0,
    created_at: row.created_at,
  };
}

export function mapTemplateRow(row: TemplateRow): Template {
  return {
    id: row.id,
    site_id: row.site_id,
    key: row.key,
    name: row.name,
    subject: row.subject,
    html_body: row.html_body,
    text_body: row.text_body,
    variables: safeJsonParse<string[]>(row.variables_json, []),
    variants: safeJsonParse<TemplateVariantsMap>(row.variants_json, {}),
    category: row.category ?? 'marketing',
    base_locale: row.base_locale ?? null,
    status: row.status,
    updated_at: row.updated_at,
    created_at: row.created_at,
  };
}

export function mapRuleRow(row: RuleRow): Rule {
  return {
    id: row.id,
    site_id: row.site_id,
    name: row.name,
    trigger_event: row.trigger_event,
    template_id: row.template_id,
    delay_minutes: row.delay_minutes,
    cancel_on_event: row.cancel_on_event,
    conditions: safeJsonParse<RuleCondition[]>(row.conditions_json, []),
    segment_id: row.segment_id ?? null,
    use_data_hook: Boolean(row.use_data_hook),
    enabled: Boolean(row.enabled),
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

export function mapJobRow(row: ScheduledJobRow): ScheduledJob {
  return {
    id: row.id,
    site_id: row.site_id,
    rule_id: row.rule_id,
    template_id: row.template_id,
    recipient_email: row.recipient_email,
    vars: safeJsonParse<Record<string, string>>(row.vars_json, {}),
    status: row.status,
    run_at: row.run_at,
    sent_at: row.sent_at,
    error_message: row.error_message,
    country: row.country ?? null,
    locale: row.locale ?? null,
    campaign_id: row.campaign_id ?? null,
    event_id: row.event_id ?? null,
    category: row.category ?? null,
    timezone: row.timezone ?? null,
    currency: row.currency ?? null,
    scope_key: row.scope_key ?? null,
    use_data_hook: Boolean(row.use_data_hook),
    hook_attempts: row.hook_attempts ?? 0,
    created_at: row.created_at,
  };
}

export function mapContactRow(row: ContactRow): Contact {
  return {
    id: row.id,
    site_id: row.site_id,
    email: row.email,
    name: row.name,
    country: row.country,
    locale: row.locale,
    timezone: row.timezone ?? null,
    currency: row.currency ?? null,
    traits: safeJsonParse<Record<string, unknown>>(row.traits_json, {}),
    unsubscribed: Boolean(row.unsubscribed),
    marketing_eligible: row.marketing_eligible !== undefined ? Boolean(row.marketing_eligible) : true,
    last_opened_at: row.last_opened_at ?? null,
    last_clicked_at: row.last_clicked_at ?? null,
    open_count_30d: row.open_count_30d ?? 0,
    last_event: row.last_event,
    last_event_at: row.last_event_at,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

export function mapCampaignRow(row: CampaignRow): Campaign {
  return {
    id: row.id,
    site_id: row.site_id,
    name: row.name,
    template_id: row.template_id,
    target_country: row.target_country,
    target_locale: row.target_locale,
    target_filter: safeJsonParse<RuleCondition[]>(row.target_filter_json, []),
    scheduled_at: row.scheduled_at,
    status: row.status,
    total_recipients: row.total_recipients,
    sent_count: row.sent_count,
    audience_before: row.audience_before ?? null,
    audience_done: Boolean(row.audience_done),
    segment_id: row.segment_id ?? null,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

export function mapSegmentRow(row: SegmentRow): Segment {
  const parsed = safeJsonParse<SegmentDefinition>(row.definition_json, { logic: 'and', conditions: [] });
  return {
    id: row.id,
    site_id: row.site_id,
    key: row.key,
    name: row.name,
    description: row.description ?? null,
    type: row.type,
    definition: {
      logic: parsed.logic === 'or' ? 'or' : 'and',
      conditions: Array.isArray(parsed.conditions) ? parsed.conditions : [],
    },
    cached_count: row.cached_count ?? 0,
    cached_at: row.cached_at ?? null,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

export function mapSuppressionRow(row: SuppressionRow): Suppression {
  return {
    id: row.id,
    site_id: row.site_id,
    email: row.email,
    reason: row.reason,
    source: row.source ?? null,
    note: row.note ?? null,
    created_at: row.created_at,
  };
}

export function mapInboundEventRow(row: InboundEventRow): InboundEvent {
  return {
    id: row.id,
    site_id: row.site_id,
    event_name: row.event_name,
    recipient_email: row.recipient_email,
    vars: safeJsonParse<Record<string, string>>(row.vars_json, {}),
    created_at: row.created_at,
  };
}

/** Validate that a URL is a safe http:// or https:// URL. */
export function isValidHttpUrl(raw: string): boolean {
  if (!raw || raw.length > 2048) return false;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

/** Deterministic JSON serialization with recursively sorted object keys (for stable idempotency hashes). */
export function canonicalJsonStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJsonStringify(item)).join(',')}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => a.localeCompare(b));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJsonStringify(v)}`).join(',')}}`;
}

/** Check whether a URL points to localhost / 127.0.0.1. */
export function isLocalhostUrl(raw: string): boolean {
  try {
    const host = new URL(raw).hostname.toLowerCase();
    return host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]';
  } catch {
    return false;
  }
}

/** Resolve public base URL for tracking links/pixels (no trailing slash). Never leaks localhost in production Cron. */
export function resolvePublicUrl(requestUrl: string | undefined, env: WorkerEnv): string {
  const configured = env.MAILSHELL_PUBLIC_URL?.trim();
  if (configured) {
    return configured.replace(/\/+$/, '');
  }
  if (requestUrl) {
    try {
      return new URL(requestUrl).origin.replace(/\/+$/, '');
    } catch {
      // fall through
    }
  }
  if (env.MAILSHELL_ENV === 'production') {
    return '';
  }
  return 'http://localhost:8787';
}

/**
 * Lightweight RFC-4180 CSV parser supporting quoted fields, escaped quotes, and CRLF/LF.
 * Returns an array of header-keyed records.
 */
export function parseCsv(csvText: string): Array<Record<string, string>> {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  const normalized = csvText.replace(/^\uFEFF/, '');
  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized[i];
    if (inQuotes) {
      if (ch === '"') {
        if (normalized[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field.trim());
      field = '';
    } else if (ch === '\r') {
      if (normalized[i + 1] === '\n') i++;
      row.push(field.trim());
      if (row.some((cell) => cell.length > 0)) rows.push(row);
      row = [];
      field = '';
    } else if (ch === '\n') {
      row.push(field.trim());
      if (row.some((cell) => cell.length > 0)) rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field.trim());
    if (row.some((cell) => cell.length > 0)) rows.push(row);
  }

  if (rows.length < 2) return [];

  const headers = rows[0].map((h) => h.trim());
  const records: Array<Record<string, string>> = [];
  for (let r = 1; r < rows.length; r++) {
    const cells = rows[r];
    const rec: Record<string, string> = {};
    for (let c = 0; c < headers.length; c++) {
      const key = headers[c];
      if (!key) continue;
      rec[key] = cells[c] ?? '';
    }
    records.push(rec);
  }
  return records;
}

/** Sanitize string values map so all values are strings. */
export function normalizeVars(vars?: Record<string, unknown>): Record<string, string> {
  if (!vars || typeof vars !== 'object') return {};
  const result: Record<string, string> = {};
  for (const [k, v] of Object.entries(vars)) {
    if (v === undefined || v === null) continue;
    result[k] = String(v);
  }
  return result;
}
