-- MailShell V1.2 D1 Schema Upgrade (backward-compatible)
-- Adds: transactional/marketing category separation, quiet hours & timezones,
-- symmetric inbound data hook + outbound event webhook, campaign pagination cursors,
-- job lease/dedup columns, idempotency keys, and matched_locale audit on send_logs.

-- 1. sites: quiet hours, marketing sender isolation, inbound data hook & outbound event webhook
ALTER TABLE sites ADD COLUMN default_timezone TEXT;
ALTER TABLE sites ADD COLUMN quiet_hours_start INTEGER NOT NULL DEFAULT 1320
  CHECK (quiet_hours_start >= 0 AND quiet_hours_start <= 1439);
ALTER TABLE sites ADD COLUMN quiet_hours_end INTEGER NOT NULL DEFAULT 480
  CHECK (quiet_hours_end >= 0 AND quiet_hours_end <= 1439);
ALTER TABLE sites ADD COLUMN marketing_postal_address TEXT;
ALTER TABLE sites ADD COLUMN marketing_from_email TEXT;
ALTER TABLE sites ADD COLUMN marketing_provider_type TEXT
  CHECK (marketing_provider_type IS NULL OR marketing_provider_type IN ('cloudflare', 'smtp', 'resend', 'webhook', 'mock'));
ALTER TABLE sites ADD COLUMN marketing_provider_config_json TEXT NOT NULL DEFAULT '{}';
ALTER TABLE sites ADD COLUMN data_hook_url TEXT;
ALTER TABLE sites ADD COLUMN data_hook_secret TEXT;
ALTER TABLE sites ADD COLUMN outbound_webhook_url TEXT;
ALTER TABLE sites ADD COLUMN outbound_webhook_secret TEXT;

-- 2. templates: policy category & base locale
ALTER TABLE templates ADD COLUMN category TEXT NOT NULL DEFAULT 'marketing'
  CHECK (category IN ('transactional', 'marketing'));
ALTER TABLE templates ADD COLUMN base_locale TEXT;

-- 3. rules: optional pre-send data hook pull
ALTER TABLE rules ADD COLUMN use_data_hook INTEGER NOT NULL DEFAULT 0
  CHECK (use_data_hook IN (0, 1));

-- 4. contacts: decoupled timezone, currency, and marketing eligibility
ALTER TABLE contacts ADD COLUMN timezone TEXT;
ALTER TABLE contacts ADD COLUMN currency TEXT;
ALTER TABLE contacts ADD COLUMN marketing_eligible INTEGER NOT NULL DEFAULT 1
  CHECK (marketing_eligible IN (0, 1));

-- 5. inbound_events: idempotency & normalized context
ALTER TABLE inbound_events ADD COLUMN idempotency_key TEXT;
ALTER TABLE inbound_events ADD COLUMN payload_hash TEXT;
ALTER TABLE inbound_events ADD COLUMN context_json TEXT NOT NULL DEFAULT '{}';

CREATE UNIQUE INDEX IF NOT EXISTS idx_inbound_site_idempotency
  ON inbound_events(site_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

-- 6. campaigns: paginated audience enqueue cursors
ALTER TABLE campaigns ADD COLUMN audience_before TEXT;
ALTER TABLE campaigns ADD COLUMN cursor_created_at TEXT;
ALTER TABLE campaigns ADD COLUMN cursor_contact_id TEXT;
ALTER TABLE campaigns ADD COLUMN audience_done INTEGER NOT NULL DEFAULT 0
  CHECK (audience_done IN (0, 1));

-- 7. scheduled_jobs: campaign linkage, policy/geo/scope metadata, data hook retries, and worker lease
ALTER TABLE scheduled_jobs ADD COLUMN campaign_id TEXT REFERENCES campaigns(id) ON DELETE CASCADE;
ALTER TABLE scheduled_jobs ADD COLUMN event_id TEXT;
ALTER TABLE scheduled_jobs ADD COLUMN category TEXT
  CHECK (category IS NULL OR category IN ('transactional', 'marketing'));
ALTER TABLE scheduled_jobs ADD COLUMN timezone TEXT;
ALTER TABLE scheduled_jobs ADD COLUMN currency TEXT;
ALTER TABLE scheduled_jobs ADD COLUMN scope_key TEXT;
ALTER TABLE scheduled_jobs ADD COLUMN use_data_hook INTEGER NOT NULL DEFAULT 0
  CHECK (use_data_hook IN (0, 1));
ALTER TABLE scheduled_jobs ADD COLUMN hook_attempts INTEGER NOT NULL DEFAULT 0;
ALTER TABLE scheduled_jobs ADD COLUMN claim_token TEXT;
ALTER TABLE scheduled_jobs ADD COLUMN lease_until TEXT;
ALTER TABLE scheduled_jobs ADD COLUMN dispatch_started_at TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_jobs_campaign_recipient
  ON scheduled_jobs(campaign_id, lower(recipient_email))
  WHERE campaign_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_jobs_lease_dispatch
  ON scheduled_jobs(status, category, run_at, lease_until);

CREATE INDEX IF NOT EXISTS idx_jobs_site_scope
  ON scheduled_jobs(site_id, recipient_email, scope_key, status);

-- 8. send_logs: resolved locale & category audit
ALTER TABLE send_logs ADD COLUMN matched_locale TEXT;
ALTER TABLE send_logs ADD COLUMN category TEXT
  CHECK (category IS NULL OR category IN ('transactional', 'marketing'));
