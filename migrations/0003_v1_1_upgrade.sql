-- MailShell V1.1 D1 Schema Upgrade (backward-compatible)
-- Adds: rule conditions, multi-locale template variants, country/locale/error tracking,
-- contacts directory (with traits & unsubscribe flag), and year-ahead scheduled campaigns.

ALTER TABLE rules ADD COLUMN conditions_json TEXT NOT NULL DEFAULT '[]';

ALTER TABLE templates ADD COLUMN variants_json TEXT NOT NULL DEFAULT '{}';

ALTER TABLE send_logs ADD COLUMN country TEXT;
ALTER TABLE send_logs ADD COLUMN locale TEXT;
ALTER TABLE send_logs ADD COLUMN error_message TEXT;

ALTER TABLE scheduled_jobs ADD COLUMN country TEXT;
ALTER TABLE scheduled_jobs ADD COLUMN locale TEXT;

CREATE TABLE IF NOT EXISTS contacts (
  id TEXT PRIMARY KEY,
  site_id TEXT NOT NULL,
  email TEXT NOT NULL,
  name TEXT,
  country TEXT,
  locale TEXT,
  traits_json TEXT NOT NULL DEFAULT '{}',
  unsubscribed INTEGER NOT NULL DEFAULT 0 CHECK (unsubscribed IN (0, 1)),
  last_event TEXT,
  last_event_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  FOREIGN KEY (site_id) REFERENCES sites(id) ON DELETE CASCADE,
  UNIQUE (site_id, email)
);

CREATE TABLE IF NOT EXISTS campaigns (
  id TEXT PRIMARY KEY,
  site_id TEXT NOT NULL,
  name TEXT NOT NULL,
  template_id TEXT NOT NULL,
  target_country TEXT,
  target_locale TEXT,
  target_filter_json TEXT NOT NULL DEFAULT '[]',
  scheduled_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'scheduled'
    CHECK (status IN ('scheduled', 'sending', 'sent', 'cancelled')),
  total_recipients INTEGER NOT NULL DEFAULT 0,
  sent_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  FOREIGN KEY (site_id) REFERENCES sites(id) ON DELETE CASCADE,
  FOREIGN KEY (template_id) REFERENCES templates(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_contacts_site_geo ON contacts(site_id, country, locale);
CREATE INDEX IF NOT EXISTS idx_contacts_site_unsub ON contacts(site_id, unsubscribed);
CREATE INDEX IF NOT EXISTS idx_campaigns_site_schedule ON campaigns(site_id, status, scheduled_at);
CREATE INDEX IF NOT EXISTS idx_logs_site_country ON send_logs(site_id, country);
CREATE INDEX IF NOT EXISTS idx_jobs_site_country ON scheduled_jobs(site_id, country);
