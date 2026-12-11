-- MailShell V1.3 D1 Schema Upgrade (backward-compatible)
-- Adds: dynamic/static segments, contact tags, event-count rollups,
-- frequency capping (Smart Sending), bounce/complaint suppressions,
-- and contact engagement columns.

-- 1. sites: frequency capping (0 = unlimited)
ALTER TABLE sites ADD COLUMN max_marketing_per_24h INTEGER NOT NULL DEFAULT 0
  CHECK (max_marketing_per_24h >= 0);
ALTER TABLE sites ADD COLUMN max_marketing_per_7d INTEGER NOT NULL DEFAULT 0
  CHECK (max_marketing_per_7d >= 0);

-- 2. contacts: lightweight incremental engagement columns
ALTER TABLE contacts ADD COLUMN last_opened_at TEXT;
ALTER TABLE contacts ADD COLUMN last_clicked_at TEXT;
ALTER TABLE contacts ADD COLUMN open_count_30d INTEGER NOT NULL DEFAULT 0;

-- 3. rules & campaigns: optional segment targeting
ALTER TABLE rules ADD COLUMN segment_id TEXT;
ALTER TABLE campaigns ADD COLUMN segment_id TEXT;

-- 4. segments: unified dynamic & static audience definitions
CREATE TABLE IF NOT EXISTS segments (
  id TEXT PRIMARY KEY,
  site_id TEXT NOT NULL,
  key TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT,
  type TEXT NOT NULL DEFAULT 'dynamic'
    CHECK (type IN ('dynamic', 'static')),
  definition_json TEXT NOT NULL DEFAULT '{"logic":"and","conditions":[]}',
  cached_count INTEGER NOT NULL DEFAULT 0,
  cached_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  FOREIGN KEY (site_id) REFERENCES sites(id) ON DELETE CASCADE,
  UNIQUE (site_id, key)
);

-- 5. contact_tags: static list / manual cohort tags
CREATE TABLE IF NOT EXISTS contact_tags (
  site_id TEXT NOT NULL,
  contact_id TEXT NOT NULL,
  tag TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  PRIMARY KEY (site_id, contact_id, tag),
  FOREIGN KEY (site_id) REFERENCES sites(id) ON DELETE CASCADE,
  FOREIGN KEY (contact_id) REFERENCES contacts(id) ON DELETE CASCADE
);

-- 6. contact_event_stats: O(1) usage-depth event rollup per contact
CREATE TABLE IF NOT EXISTS contact_event_stats (
  site_id TEXT NOT NULL,
  recipient_email TEXT NOT NULL,
  event_name TEXT NOT NULL,
  total_count INTEGER NOT NULL DEFAULT 0,
  first_seen_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  PRIMARY KEY (site_id, recipient_email, event_name),
  FOREIGN KEY (site_id) REFERENCES sites(id) ON DELETE CASCADE
);

-- 7. suppressions: hard bounce / spam complaint / manual blocklist
CREATE TABLE IF NOT EXISTS suppressions (
  id TEXT PRIMARY KEY,
  site_id TEXT NOT NULL,
  email TEXT NOT NULL,
  reason TEXT NOT NULL
    CHECK (reason IN ('hard_bounce', 'complaint', 'manual')),
  source TEXT,
  note TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  FOREIGN KEY (site_id) REFERENCES sites(id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_suppressions_site_email
  ON suppressions(site_id, lower(email));

-- 8. Performance indexes for event-window segments & frequency capping
CREATE INDEX IF NOT EXISTS idx_inbound_site_email_event_time
  ON inbound_events(site_id, lower(recipient_email), event_name, created_at);

CREATE INDEX IF NOT EXISTS idx_send_logs_capping
  ON send_logs(site_id, lower(recipient_email), category, created_at);

CREATE INDEX IF NOT EXISTS idx_segments_site
  ON segments(site_id);

CREATE INDEX IF NOT EXISTS idx_contact_tags_site_tag
  ON contact_tags(site_id, tag);

-- 9. Backfill contact_event_stats from pre-existing inbound_events
INSERT OR IGNORE INTO contact_event_stats (
  site_id, recipient_email, event_name, total_count, first_seen_at, last_seen_at
)
SELECT
  site_id,
  LOWER(recipient_email),
  event_name,
  COUNT(*),
  MIN(created_at),
  MAX(created_at)
FROM inbound_events
GROUP BY site_id, LOWER(recipient_email), event_name;
