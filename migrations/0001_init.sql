-- MailShell D1 Schema (SQLite)
-- Migration 0001: Core tables for multi-site visual email automation

CREATE TABLE IF NOT EXISTS sites (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  domain TEXT NOT NULL,
  from_email TEXT NOT NULL,
  from_name TEXT NOT NULL,
  provider_type TEXT NOT NULL DEFAULT 'mock'
    CHECK (provider_type IN ('cloudflare', 'smtp', 'resend', 'webhook', 'mock')),
  provider_config_json TEXT NOT NULL DEFAULT '{}',
  api_key TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

CREATE TABLE IF NOT EXISTS templates (
  id TEXT PRIMARY KEY,
  site_id TEXT NOT NULL,
  key TEXT NOT NULL,
  name TEXT NOT NULL,
  subject TEXT NOT NULL,
  html_body TEXT NOT NULL,
  text_body TEXT NOT NULL DEFAULT '',
  variables_json TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'published')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  FOREIGN KEY (site_id) REFERENCES sites(id) ON DELETE CASCADE,
  UNIQUE (site_id, key)
);

CREATE TABLE IF NOT EXISTS rules (
  id TEXT PRIMARY KEY,
  site_id TEXT NOT NULL,
  name TEXT NOT NULL,
  trigger_event TEXT NOT NULL,
  template_id TEXT NOT NULL,
  delay_minutes INTEGER NOT NULL DEFAULT 0 CHECK (delay_minutes >= 0),
  cancel_on_event TEXT,
  enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  FOREIGN KEY (site_id) REFERENCES sites(id) ON DELETE CASCADE,
  FOREIGN KEY (template_id) REFERENCES templates(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS scheduled_jobs (
  id TEXT PRIMARY KEY,
  site_id TEXT NOT NULL,
  rule_id TEXT,
  template_id TEXT NOT NULL,
  recipient_email TEXT NOT NULL,
  vars_json TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'sent', 'cancelled', 'failed')),
  run_at TEXT NOT NULL,
  sent_at TEXT,
  error_message TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  FOREIGN KEY (site_id) REFERENCES sites(id) ON DELETE CASCADE,
  FOREIGN KEY (rule_id) REFERENCES rules(id) ON DELETE SET NULL,
  FOREIGN KEY (template_id) REFERENCES templates(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS send_logs (
  id TEXT PRIMARY KEY,
  site_id TEXT NOT NULL,
  job_id TEXT,
  template_id TEXT,
  recipient_email TEXT NOT NULL,
  subject TEXT NOT NULL,
  provider_type TEXT NOT NULL
    CHECK (provider_type IN ('cloudflare', 'smtp', 'resend', 'webhook', 'mock')),
  status TEXT NOT NULL
    CHECK (status IN ('sent', 'failed')),
  open_count INTEGER NOT NULL DEFAULT 0,
  click_count INTEGER NOT NULL DEFAULT 0,
  first_opened_at TEXT,
  last_opened_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  FOREIGN KEY (site_id) REFERENCES sites(id) ON DELETE CASCADE,
  FOREIGN KEY (job_id) REFERENCES scheduled_jobs(id) ON DELETE SET NULL,
  FOREIGN KEY (template_id) REFERENCES templates(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS tracking_events (
  id TEXT PRIMARY KEY,
  log_id TEXT NOT NULL,
  event_type TEXT NOT NULL
    CHECK (event_type IN ('open', 'click')),
  target_url TEXT,
  user_agent TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  FOREIGN KEY (log_id) REFERENCES send_logs(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS inbound_events (
  id TEXT PRIMARY KEY,
  site_id TEXT NOT NULL,
  event_name TEXT NOT NULL,
  recipient_email TEXT NOT NULL,
  vars_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  FOREIGN KEY (site_id) REFERENCES sites(id) ON DELETE CASCADE
);

-- Indexes for common worker queries & dashboard aggregations
CREATE INDEX IF NOT EXISTS idx_templates_site_id ON templates(site_id);
CREATE INDEX IF NOT EXISTS idx_rules_site_trigger ON rules(site_id, trigger_event, enabled);
CREATE INDEX IF NOT EXISTS idx_rules_site_cancel ON rules(site_id, cancel_on_event);
CREATE INDEX IF NOT EXISTS idx_jobs_due ON scheduled_jobs(status, run_at);
CREATE INDEX IF NOT EXISTS idx_jobs_site_recipient ON scheduled_jobs(site_id, recipient_email, status);
CREATE INDEX IF NOT EXISTS idx_logs_site_created ON send_logs(site_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_tracking_log_id ON tracking_events(log_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_inbound_site_created ON inbound_events(site_id, created_at DESC);
