/**
 * MailShell Shared Types & API Contract
 * Shared between Cloudflare Worker (src/worker/*) and React Frontend (web/*).
 */

export type ProviderType = 'cloudflare' | 'smtp' | 'resend' | 'webhook' | 'mock';
export type EmailCategory = 'transactional' | 'marketing';
export type TemplateStatus = 'draft' | 'published';
export type JobStatus = 'pending' | 'sent' | 'cancelled' | 'failed';
export type SendLogStatus = 'sent' | 'failed';
export type TrackingEventType = 'open' | 'click';
export type ConditionOp = 'eq' | 'neq' | 'contains' | 'in' | 'gt' | 'lt' | 'exists';
export type CampaignStatus = 'scheduled' | 'sending' | 'sent' | 'cancelled';
export type TextDirection = 'ltr' | 'rtl';
export type OutboundWebhookEventType =
  | 'email.sent'
  | 'email.failed'
  | 'email.opened'
  | 'email.clicked'
  | 'contact.unsubscribed';
export type SegmentType = 'dynamic' | 'static';
export type SegmentPredicateKind = 'attr' | 'trait' | 'event' | 'tag';
export type SegmentPredicateOp =
  | 'eq'
  | 'neq'
  | 'contains'
  | 'in'
  | 'gt'
  | 'lt'
  | 'gte'
  | 'lte'
  | 'exists'
  | 'within_days'
  | 'older_than_days'
  | 'count_gte'
  | 'count_lte'
  | 'count_eq'
  | 'not_performed';
export type SuppressionReason = 'hard_bounce' | 'complaint' | 'manual';

export interface SegmentPredicate {
  kind: SegmentPredicateKind;
  field: string;
  op: SegmentPredicateOp | string;
  value?: string | number | boolean | string[];
  window_days?: number;
}

export interface SegmentDefinition {
  logic: 'and' | 'or';
  conditions: SegmentPredicate[];
}

export interface RuleCondition {
  field: string;
  op: ConditionOp;
  value?: string | number | boolean | string[];
}

export interface TemplateVariant {
  subject: string;
  html_body: string;
  text_body?: string;
}

export type TemplateVariantsMap = Record<string, TemplateVariant>;

// ============================================================================
// Provider Configurations
// ============================================================================

export interface CloudflareProviderConfig {
  /** Cloudflare Account ID for REST Email Sending API */
  accountId?: string;
  /** Cloudflare API Token (or leave empty to use CF_API_TOKEN env secret) */
  apiToken?: string;
  /** Fallback to mock delivery in local dev when send_email binding / credentials are absent */
  fallbackToMock?: boolean;
  replyTo?: string;
}

export interface SmtpProviderConfig {
  host: string;
  port: number;
  secure?: boolean;
  username?: string;
  /** Secret or env var reference */
  password?: string;
  /** Optional HTTP-to-SMTP relay endpoint when running on Workers */
  relayUrl?: string;
  replyTo?: string;
}

export interface ResendProviderConfig {
  /** Direct API key or env var name (e.g. RESEND_API_KEY) */
  apiKey?: string;
  apiKeyEnv?: string;
  replyTo?: string;
}

export interface WebhookProviderConfig {
  url: string;
  secret?: string;
  headers?: Record<string, string>;
}

export interface MockProviderConfig {
  simulateDelayMs?: number;
  forceFail?: boolean;
}

export type ProviderConfig =
  | CloudflareProviderConfig
  | SmtpProviderConfig
  | ResendProviderConfig
  | WebhookProviderConfig
  | MockProviderConfig
  | Record<string, unknown>;

// ============================================================================
// Raw D1 Row Types (exact SQLite columns from migrations/0001_init.sql)
// ============================================================================

export interface SiteRow {
  id: string;
  slug: string;
  name: string;
  domain: string;
  from_email: string;
  from_name: string;
  provider_type: ProviderType;
  provider_config_json: string;
  api_key: string;
  default_timezone?: string | null;
  quiet_hours_start?: number;
  quiet_hours_end?: number;
  marketing_postal_address?: string | null;
  marketing_from_email?: string | null;
  marketing_provider_type?: ProviderType | null;
  marketing_provider_config_json?: string;
  data_hook_url?: string | null;
  data_hook_secret?: string | null;
  outbound_webhook_url?: string | null;
  outbound_webhook_secret?: string | null;
  max_marketing_per_24h?: number;
  max_marketing_per_7d?: number;
  created_at: string;
}

export interface TemplateRow {
  id: string;
  site_id: string;
  key: string;
  name: string;
  subject: string;
  html_body: string;
  text_body: string;
  variables_json: string;
  variants_json?: string;
  category?: EmailCategory;
  base_locale?: string | null;
  status: TemplateStatus;
  updated_at: string;
  created_at: string;
}

export interface RuleRow {
  id: string;
  site_id: string;
  name: string;
  trigger_event: string;
  template_id: string;
  delay_minutes: number;
  cancel_on_event: string | null;
  conditions_json?: string;
  use_data_hook?: number; // 0 | 1
  segment_id?: string | null;
  enabled: number; // 0 | 1 in SQLite
  created_at: string;
  updated_at: string;
}

export interface ScheduledJobRow {
  id: string;
  site_id: string;
  rule_id: string | null;
  template_id: string;
  recipient_email: string;
  vars_json: string;
  status: JobStatus;
  run_at: string;
  sent_at: string | null;
  error_message: string | null;
  country?: string | null;
  locale?: string | null;
  campaign_id?: string | null;
  event_id?: string | null;
  category?: EmailCategory | null;
  timezone?: string | null;
  currency?: string | null;
  scope_key?: string | null;
  use_data_hook?: number;
  hook_attempts?: number;
  claim_token?: string | null;
  lease_until?: string | null;
  dispatch_started_at?: string | null;
  created_at: string;
}

export interface SendLogRow {
  id: string;
  site_id: string;
  job_id: string | null;
  template_id: string | null;
  recipient_email: string;
  subject: string;
  provider_type: ProviderType;
  status: SendLogStatus;
  open_count: number;
  click_count: number;
  first_opened_at: string | null;
  last_opened_at: string | null;
  country?: string | null;
  locale?: string | null;
  matched_locale?: string | null;
  category?: EmailCategory | null;
  error_message?: string | null;
  created_at: string;
}

export interface ContactRow {
  id: string;
  site_id: string;
  email: string;
  name: string | null;
  country: string | null;
  locale: string | null;
  timezone?: string | null;
  currency?: string | null;
  traits_json: string;
  unsubscribed: number; // 0 | 1
  marketing_eligible?: number; // 0 | 1
  last_opened_at?: string | null;
  last_clicked_at?: string | null;
  open_count_30d?: number;
  last_event: string | null;
  last_event_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface CampaignRow {
  id: string;
  site_id: string;
  name: string;
  template_id: string;
  target_country: string | null;
  target_locale: string | null;
  target_filter_json: string;
  scheduled_at: string;
  status: CampaignStatus;
  total_recipients: number;
  sent_count: number;
  audience_before?: string | null;
  cursor_created_at?: string | null;
  cursor_contact_id?: string | null;
  audience_done?: number; // 0 | 1
  segment_id?: string | null;
  created_at: string;
  updated_at: string;
}

export interface SegmentRow {
  id: string;
  site_id: string;
  key: string;
  name: string;
  description: string | null;
  type: SegmentType;
  definition_json: string;
  cached_count: number;
  cached_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface SuppressionRow {
  id: string;
  site_id: string;
  email: string;
  reason: SuppressionReason;
  source: string | null;
  note: string | null;
  created_at: string;
}

export interface TrackingEventRow {
  id: string;
  log_id: string;
  event_type: TrackingEventType;
  target_url: string | null;
  user_agent: string | null;
  created_at: string;
}

export interface InboundEventRow {
  id: string;
  site_id: string;
  event_name: string;
  recipient_email: string;
  vars_json: string;
  idempotency_key?: string | null;
  payload_hash?: string | null;
  context_json?: string;
  created_at: string;
}

// ============================================================================
// API Domain Entities (parsed JSON fields for Worker responses & Frontend UI)
// ============================================================================

export interface Site {
  id: string;
  slug: string;
  name: string;
  domain: string;
  from_email: string;
  from_name: string;
  provider_type: ProviderType;
  provider_config: ProviderConfig;
  api_key: string;
  default_timezone?: string | null;
  quiet_hours_start?: number;
  quiet_hours_end?: number;
  marketing_postal_address?: string | null;
  marketing_from_email?: string | null;
  marketing_provider_type?: ProviderType | null;
  marketing_provider_config?: ProviderConfig;
  data_hook_url?: string | null;
  data_hook_secret?: string | null;
  has_data_hook_secret?: boolean;
  outbound_webhook_url?: string | null;
  outbound_webhook_secret?: string | null;
  has_outbound_webhook_secret?: boolean;
  max_marketing_per_24h?: number;
  max_marketing_per_7d?: number;
  created_at: string;
}

export interface Template {
  id: string;
  site_id: string;
  key: string;
  name: string;
  subject: string;
  html_body: string;
  text_body: string;
  variables: string[];
  variants?: TemplateVariantsMap;
  category?: EmailCategory;
  base_locale?: string | null;
  status: TemplateStatus;
  updated_at: string;
  created_at: string;
}

export interface TemplateWithStats extends Template {
  sent_count: number;
  pending_count: number;
  open_rate: number; // 0..100
  rule_count: number;
}

export interface Rule {
  id: string;
  site_id: string;
  name: string;
  trigger_event: string;
  template_id: string;
  delay_minutes: number;
  cancel_on_event: string | null;
  conditions?: RuleCondition[];
  use_data_hook?: boolean;
  segment_id?: string | null;
  category?: EmailCategory;
  enabled: boolean;
  created_at: string;
  updated_at: string;
}

export interface RuleWithTemplate extends Rule {
  template_name?: string;
  template_key?: string;
  template_category?: EmailCategory;
  segment_name?: string | null;
  site_name?: string;
}

export interface ScheduledJob {
  id: string;
  site_id: string;
  rule_id: string | null;
  template_id: string;
  recipient_email: string;
  vars: Record<string, string>;
  status: JobStatus;
  run_at: string;
  sent_at: string | null;
  error_message: string | null;
  country?: string | null;
  locale?: string | null;
  campaign_id?: string | null;
  event_id?: string | null;
  category?: EmailCategory | null;
  timezone?: string | null;
  currency?: string | null;
  scope_key?: string | null;
  use_data_hook?: boolean;
  hook_attempts?: number;
  created_at: string;
}

export interface ScheduledJobWithDetails extends ScheduledJob {
  site_name?: string;
  site_slug?: string;
  rule_name?: string | null;
  template_name?: string;
  template_key?: string;
}

export interface SendLog extends SendLogRow {}

export interface SendLogWithDetails extends SendLog {
  site_name?: string;
  site_slug?: string;
  template_name?: string | null;
  template_key?: string | null;
}

export interface TrackingEvent extends TrackingEventRow {}

export interface InboundEvent {
  id: string;
  site_id: string;
  event_name: string;
  recipient_email: string;
  vars: Record<string, string>;
  created_at: string;
}

export interface Contact {
  id: string;
  site_id: string;
  email: string;
  name: string | null;
  country: string | null;
  locale: string | null;
  timezone?: string | null;
  currency?: string | null;
  traits: Record<string, unknown>;
  unsubscribed: boolean;
  marketing_eligible?: boolean;
  last_opened_at?: string | null;
  last_clicked_at?: string | null;
  open_count_30d?: number;
  tags?: string[];
  last_event: string | null;
  last_event_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface ContactWithSite extends Contact {
  site_name?: string;
  site_slug?: string;
}

export interface Campaign {
  id: string;
  site_id: string;
  name: string;
  template_id: string;
  target_country: string | null;
  target_locale: string | null;
  target_filter: RuleCondition[];
  scheduled_at: string;
  status: CampaignStatus;
  total_recipients: number;
  sent_count: number;
  audience_before?: string | null;
  audience_done?: boolean;
  segment_id?: string | null;
  created_at: string;
  updated_at: string;
}

export interface CampaignWithDetails extends Campaign {
  site_name?: string;
  site_slug?: string;
  template_name?: string;
  template_key?: string;
  segment_name?: string | null;
}

export interface Segment {
  id: string;
  site_id: string;
  key: string;
  name: string;
  description: string | null;
  type: SegmentType;
  definition: SegmentDefinition;
  cached_count: number;
  cached_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface Suppression extends SuppressionRow {}

// ============================================================================
// API Request & Response Payloads
// ============================================================================

export interface ApiError {
  error: string;
  details?: string;
}

export interface HealthResponse {
  ok: boolean;
  env: string;
  timestamp: string;
}

// --- Sites ---

export interface CreateSiteRequest {
  slug: string;
  name: string;
  domain: string;
  from_email: string;
  from_name: string;
  provider_type?: ProviderType;
  provider_config?: ProviderConfig;
  default_timezone?: string | null;
  quiet_hours_start?: number;
  quiet_hours_end?: number;
  marketing_postal_address?: string | null;
  marketing_from_email?: string | null;
  marketing_provider_type?: ProviderType | null;
  marketing_provider_config?: ProviderConfig;
  data_hook_url?: string | null;
  data_hook_secret?: string | null;
  outbound_webhook_url?: string | null;
  outbound_webhook_secret?: string | null;
  max_marketing_per_24h?: number;
  max_marketing_per_7d?: number;
}

export interface UpdateSiteRequest {
  name?: string;
  domain?: string;
  from_email?: string;
  from_name?: string;
  provider_type?: ProviderType;
  provider_config?: ProviderConfig;
  default_timezone?: string | null;
  quiet_hours_start?: number;
  quiet_hours_end?: number;
  marketing_postal_address?: string | null;
  marketing_from_email?: string | null;
  marketing_provider_type?: ProviderType | null;
  marketing_provider_config?: ProviderConfig;
  data_hook_url?: string | null;
  data_hook_secret?: string | null;
  outbound_webhook_url?: string | null;
  outbound_webhook_secret?: string | null;
  max_marketing_per_24h?: number;
  max_marketing_per_7d?: number;
}

export interface SiteListResponse {
  sites: Site[];
}

export interface SiteResponse {
  site: Site;
}

// --- Templates ---

export interface CreateTemplateRequest {
  site_id: string;
  key: string;
  name: string;
  subject: string;
  html_body: string;
  text_body?: string;
  variables?: string[];
  variants?: TemplateVariantsMap;
  category?: EmailCategory;
  base_locale?: string | null;
  status?: TemplateStatus;
}

export interface UpdateTemplateRequest {
  key?: string;
  name?: string;
  subject?: string;
  html_body?: string;
  text_body?: string;
  variables?: string[];
  variants?: TemplateVariantsMap;
  category?: EmailCategory;
  base_locale?: string | null;
  status?: TemplateStatus;
}

export interface TemplatePreviewRequest {
  subject: string;
  html_body: string;
  text_body?: string;
  variants?: TemplateVariantsMap;
  base_locale?: string | null;
  locale?: string;
  currency?: string;
  vars?: Record<string, unknown>;
}

export interface TemplatePreviewResponse {
  subject: string;
  html: string;
  text: string;
  matched_locale: string;
  dir: TextDirection;
}

export interface TemplateListResponse {
  templates: TemplateWithStats[];
}

export interface TemplateResponse {
  template: Template;
}

export interface SendTestEmailRequest {
  recipient_email: string;
  vars?: Record<string, string>;
  locale?: string;
}

export interface SendTestEmailResponse {
  ok: boolean;
  log: SendLog;
  rendered_subject: string;
  rendered_html: string;
  provider_note?: string;
}

// --- Rules ---

export interface CreateRuleRequest {
  site_id: string;
  name: string;
  trigger_event: string;
  template_id: string;
  delay_minutes?: number;
  cancel_on_event?: string | null;
  conditions?: RuleCondition[];
  use_data_hook?: boolean;
  segment_id?: string | null;
  enabled?: boolean;
}

export interface UpdateRuleRequest {
  name?: string;
  trigger_event?: string;
  template_id?: string;
  delay_minutes?: number;
  cancel_on_event?: string | null;
  conditions?: RuleCondition[];
  use_data_hook?: boolean;
  segment_id?: string | null;
  enabled?: boolean;
}

export interface RuleListResponse {
  rules: RuleWithTemplate[];
}

export interface RuleResponse {
  rule: Rule;
}

// --- Inbound Events (POST /api/events) & Symmetric Hooks (V1.2) ---

export interface IngestEventRequest {
  /** Short form: site slug or ID (also accepts site_id / site_slug or X-API-Key header) */
  site?: string;
  site_id?: string;
  site_slug?: string;
  /** Short form event name (e.g. "user.signup") */
  event?: string;
  event_name?: string;
  /** Short form recipient email */
  email?: string;
  recipient_email?: string;
  /** Decoupled global context dimensions */
  ui_locale?: string;
  locale?: string;
  country?: string;
  currency?: string;
  timezone?: string;
  /** Scope key for targeted cancel_on_event (e.g. order_id or subscription_id) */
  scope_key?: string;
  /** Idempotency key for safe retry deduplication per site */
  idempotency_key?: string;
  /** Optional contact trait attributes merged into contacts.traits_json */
  traits?: Record<string, unknown>;
  /** Arbitrary template/event variables (supports nested JSON objects/arrays in V1.2) */
  vars?: Record<string, unknown>;
  /** If true (default), immediately dispatches 0-delay rules instead of waiting for Cron */
  process_immediate?: boolean;
}

export interface DataHookRequestPayload {
  site_id: string;
  job_id: string;
  event_id: string | null;
  scope_key: string | null;
  email: string;
}

export interface DataHookResponsePayload {
  vars?: Record<string, unknown>;
  skip?: boolean;
  reason?: string;
}

export interface OutboundWebhookEvent {
  id: string;
  event: OutboundWebhookEventType;
  timestamp: string;
  site_id: string;
  data: Record<string, unknown>;
}

export interface IngestEventResponse {
  event: InboundEvent;
  cancelled_job_ids: string[];
  scheduled_jobs: ScheduledJob[];
  sent_logs: SendLog[];
}

export interface InboundEventListResponse {
  events: InboundEvent[];
}

// --- Scheduled Jobs ---

export interface JobListResponse {
  jobs: ScheduledJobWithDetails[];
}

export interface CancelJobResponse {
  job: ScheduledJob;
}

export interface ProcessQueueResponse {
  processed: number;
  sent: number;
  failed: number;
  results: Array<{
    job_id: string;
    status: 'sent' | 'failed';
    log_id?: string;
    error?: string;
  }>;
}

// --- Logs & Tracking ---

export interface LogListResponse {
  logs: SendLogWithDetails[];
}

export interface LogDetailResponse {
  log: SendLogWithDetails;
  tracking_events: TrackingEvent[];
}

// --- Contacts & Campaigns (V1.1) ---

export interface CreateContactRequest {
  site_id: string;
  email: string;
  name?: string | null;
  country?: string | null;
  locale?: string | null;
  timezone?: string | null;
  currency?: string | null;
  traits?: Record<string, unknown>;
  unsubscribed?: boolean;
  marketing_eligible?: boolean;
}

export interface UpdateContactRequest {
  name?: string | null;
  country?: string | null;
  locale?: string | null;
  timezone?: string | null;
  currency?: string | null;
  traits?: Record<string, unknown>;
  unsubscribed?: boolean;
  marketing_eligible?: boolean;
}

export interface ContactListResponse {
  contacts: ContactWithSite[];
}

export interface ContactResponse {
  contact: Contact;
}

export interface CreateCampaignRequest {
  site_id: string;
  name: string;
  template_id: string;
  segment_id?: string | null;
  target_country?: string | null;
  target_locale?: string | null;
  target_filter?: RuleCondition[];
  scheduled_at: string;
  total_recipients?: number;
}

export interface UpdateCampaignRequest {
  name?: string;
  template_id?: string;
  segment_id?: string | null;
  target_country?: string | null;
  target_locale?: string | null;
  target_filter?: RuleCondition[];
  scheduled_at?: string;
  status?: CampaignStatus;
  total_recipients?: number;
}

export interface CampaignListResponse {
  campaigns: CampaignWithDetails[];
}

export interface CampaignResponse {
  campaign: Campaign;
}

// --- Segments, Suppressions & Schema Discovery (V1.3) ---

export interface CreateSegmentRequest {
  site_id: string;
  key: string;
  name: string;
  description?: string | null;
  type?: SegmentType;
  definition: SegmentDefinition;
}

export interface UpdateSegmentRequest {
  key?: string;
  name?: string;
  description?: string | null;
  type?: SegmentType;
  definition?: SegmentDefinition;
}

export interface SegmentListResponse {
  segments: Segment[];
}

export interface SegmentResponse {
  segment: Segment;
}

export interface SegmentPreviewRequest {
  site_id: string;
  definition: SegmentDefinition;
  limit?: number;
}

export interface SegmentPreviewResponse {
  count: number;
  sample: Contact[];
  sql_preview?: string;
}

export interface CreateSuppressionRequest {
  site_id: string;
  email: string;
  reason: SuppressionReason;
  source?: string | null;
  note?: string | null;
}

export interface SuppressionListResponse {
  suppressions: Suppression[];
}

export interface SuppressionResponse {
  suppression: Suppression;
}

export interface SiteSchemaEventInfo {
  event_name: string;
  total_count: number;
  last_seen_at: string | null;
}

export interface SiteSchemaTraitInfo {
  key: string;
  inferred_type: 'string' | 'number' | 'boolean' | 'object' | 'array';
  samples: unknown[];
}

export interface SiteSchemaResponse {
  events: SiteSchemaEventInfo[];
  traits: SiteSchemaTraitInfo[];
  countries: string[];
  locales: string[];
  currencies: string[];
  tags: string[];
}

// --- Dashboard Stats ---

export interface CountryStat {
  country: string;
  sent: number;
  failed: number;
  opens: number;
  clicks: number;
  success_rate: number; // 0..100
  open_rate: number; // 0..100
  click_rate: number; // 0..100
}

export interface SiteSummaryStats {
  site_id: string;
  slug: string;
  name: string;
  provider_type: ProviderType;
  template_count: number;
  active_rule_count: number;
  pending_job_count: number;
  sent_count: number;
  failed_count: number;
  open_rate: number;
  click_rate: number;
}

export interface DailySendMetric {
  date: string; // YYYY-MM-DD
  sent: number;
  failed: number;
  opens: number;
  clicks: number;
}

export interface DashboardStats {
  totals: {
    sites: number;
    templates: number;
    active_rules: number;
    pending_jobs: number;
    total_sent: number;
    total_failed: number;
    failed_count?: number;
    success_rate?: number; // 0..100
    unique_opens: number;
    unique_clicks: number;
    open_rate: number; // 0..100
    click_rate: number; // 0..100
    upcoming_campaigns_count?: number;
    total_contacts?: number;
  };
  by_site: SiteSummaryStats[];
  by_country?: CountryStat[];
  daily_metrics: DailySendMetric[];
  recent_logs: SendLogWithDetails[];
  upcoming_jobs: ScheduledJobWithDetails[];
}

/** Canonical response type for GET /api/overview */
export type OverviewResponse = DashboardStats;

// --- Import / Export Bundle (GET /api/export, POST /api/import) ---

export interface BundleTemplate {
  key: string;
  name: string;
  subject: string;
  html_body: string;
  text_body: string;
  variables: string[];
  variants?: TemplateVariantsMap;
  status: TemplateStatus;
}

export interface BundleRule {
  name: string;
  trigger_event: string;
  template_key: string;
  delay_minutes: number;
  cancel_on_event: string | null;
  conditions?: RuleCondition[];
  enabled: boolean;
}

export interface BundleSite {
  slug: string;
  name: string;
  domain: string;
  from_email: string;
  from_name: string;
  provider_type: ProviderType;
  provider_config: ProviderConfig;
  templates: BundleTemplate[];
  rules: BundleRule[];
}

export interface MailShellBundle {
  version: '1.0';
  exported_at: string;
  sites: BundleSite[];
}

export interface ImportEventItem {
  site?: string;
  site_slug?: string;
  event: string;
  email: string;
  vars?: Record<string, string>;
}

export interface ImportBundleRequest {
  bundle?: MailShellBundle;
  /** Optional direct batch of events/contacts (e.g. parsed from CSV or JSON) */
  events?: ImportEventItem[];
  /** Optional raw CSV text with columns: email,event,site,<var_columns...> */
  csv?: string;
  /** Default site slug or ID when importing CSV/events without a site column */
  default_site?: string;
  /** Default event name when importing contact CSV without an event column */
  default_event?: string;
  /** 'merge' upserts by slug/key; 'replace' overwrites matching site templates & rules */
  mode?: 'merge' | 'replace';
}

export interface ImportBundleResponse {
  imported_sites: number;
  imported_templates: number;
  imported_rules: number;
  imported_events?: number;
  scheduled_jobs?: number;
  warnings: string[];
}

// ============================================================================
// Dual-Mode Frontend Shell Props (Standalone & Embedded SaaS Plugin)
// ============================================================================

export type MailShellTab =
  | 'overview'
  | 'transactional'
  | 'templates'
  | 'rules'
  | 'segments'
  | 'campaigns'
  | 'contacts'
  | 'logs'
  | 'sites'
  | 'import';

export interface MailShellAppProps {
  /** Base URL for MailShell API when embedded cross-origin (defaults to '') */
  apiBase?: string;
  /** Lock the UI to a single site slug (also configurable via ?site=<slug>) */
  siteSlug?: string;
  /** Hide outer sidebar/chrome for iframe or SaaS panel embedding (?embed=1) */
  embedded?: boolean;
  /** Initial active tab */
  initialTab?: MailShellTab;
}

// ============================================================================
// Worker Environment Bindings (for src/worker/*)
// ============================================================================

export interface CloudflareEmailBinding {
  send(message: unknown): Promise<void>;
}

export interface WorkerEnv {
  DB: D1Database;
  ASSETS?: Fetcher;
  EMAIL_SENDER?: CloudflareEmailBinding;
  MAILSHELL_ENV?: string;
  MAILSHELL_PUBLIC_URL?: string;
  DEFAULT_PROVIDER?: ProviderType;
  CF_EMAIL_ENABLED?: string;
  CF_ACCOUNT_ID?: string;
  CF_API_TOKEN?: string;
  CORS_ORIGINS?: string;
  RESEND_API_KEY?: string;
  SMTP_PASSWORD?: string;
}
