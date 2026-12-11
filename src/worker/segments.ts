import type {
  Contact,
  ContactRow,
  SegmentDefinition,
  SegmentPredicate,
  SegmentPreviewResponse,
} from '../shared/types';
import { mapContactRow, nowIso } from './utils';

const ALLOWED_ATTR_COLUMNS = new Map<string, 'text' | 'number' | 'date' | 'bool'>([
  ['country', 'text'],
  ['locale', 'text'],
  ['timezone', 'text'],
  ['currency', 'text'],
  ['email', 'text'],
  ['name', 'text'],
  ['last_event', 'text'],
  ['created_at', 'date'],
  ['updated_at', 'date'],
  ['last_event_at', 'date'],
  ['last_opened_at', 'date'],
  ['last_clicked_at', 'date'],
  ['open_count_30d', 'number'],
  ['unsubscribed', 'bool'],
  ['marketing_eligible', 'bool'],
]);

const TRAIT_KEY_REGEX = /^[a-zA-Z0-9_.-]{1,80}$/;
const VALID_KINDS = new Set(['attr', 'trait', 'event', 'tag']);
const VALID_OPS = new Set([
  'eq',
  'neq',
  'contains',
  'in',
  'gt',
  'lt',
  'gte',
  'lte',
  'exists',
  'within_days',
  'older_than_days',
  'count_gte',
  'count_lte',
  'count_eq',
  'not_performed',
]);

export function validateSegmentDefinition(
  raw: unknown
): { ok: true; value: SegmentDefinition } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'Segment definition must be an object with logic and conditions' };
  }
  const obj = raw as Record<string, unknown>;
  const logic = obj.logic === 'or' ? 'or' : obj.logic === 'and' ? 'and' : null;
  if (!logic) {
    return { ok: false, error: 'Segment definition logic must be "and" or "or"' };
  }
  if (!Array.isArray(obj.conditions)) {
    return { ok: false, error: 'Segment definition conditions must be an array' };
  }
  if (obj.conditions.length > 50) {
    return { ok: false, error: 'Segment definition supports at most 50 conditions' };
  }

  const conditions: SegmentPredicate[] = [];
  for (const item of obj.conditions) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      return { ok: false, error: 'Each segment condition must be an object' };
    }
    const rec = item as Record<string, unknown>;
    const kind = typeof rec.kind === 'string' ? rec.kind.trim() : '';
    const field = typeof rec.field === 'string' ? rec.field.trim() : '';
    const op = typeof rec.op === 'string' ? rec.op.trim() : '';

    if (!VALID_KINDS.has(kind)) {
      return { ok: false, error: `Invalid segment predicate kind: ${kind || '(empty)'}` };
    }
    if (!VALID_OPS.has(op)) {
      return { ok: false, error: `Invalid segment predicate op: ${op || '(empty)'}` };
    }
    if (kind === 'attr' && !ALLOWED_ATTR_COLUMNS.has(field)) {
      return { ok: false, error: `Unsupported contact attribute field: ${field || '(empty)'}` };
    }
    if (kind === 'trait' && !TRAIT_KEY_REGEX.test(field)) {
      return { ok: false, error: `Invalid trait field name: ${field || '(empty)'}` };
    }
    if (kind === 'event' && !field) {
      return { ok: false, error: 'Event predicate requires non-empty event name in field' };
    }
    if (kind === 'tag' && !field && !rec.value) {
      return { ok: false, error: 'Tag predicate requires a tag name' };
    }

    let windowDays: number | undefined;
    if (rec.window_days !== undefined && rec.window_days !== null && rec.window_days !== '') {
      const wd = Number(rec.window_days);
      if (!Number.isFinite(wd) || wd < 1 || wd > 3650) {
        return { ok: false, error: 'window_days must be a number between 1 and 3650' };
      }
      windowDays = Math.floor(wd);
    }

    if (op === 'within_days' || op === 'older_than_days') {
      const daysVal = Number(rec.value ?? rec.window_days);
      if (!Number.isFinite(daysVal) || daysVal < 1 || daysVal > 3650) {
        return { ok: false, error: `${op} requires a numeric day value between 1 and 3650` };
      }
    }

    conditions.push({
      kind: kind as SegmentPredicate['kind'],
      field: field || 'tag',
      op: op as SegmentPredicate['op'],
      value: rec.value as SegmentPredicate['value'],
      ...(windowDays !== undefined ? { window_days: windowDays } : {}),
    });
  }

  return { ok: true, value: { logic, conditions } };
}

function cutoffIso(nowStr: string, days: number): string {
  const base = Date.parse(nowStr);
  const ms = Number.isNaN(base) ? Date.now() : base;
  return nowIso(new Date(ms - Math.max(0, days) * 86_400_000));
}

function parseListValue(val: unknown): string[] {
  if (Array.isArray(val)) {
    return val.map((v) => String(v).trim().toLowerCase()).filter(Boolean);
  }
  if (typeof val === 'string') {
    return val
      .split(',')
      .map((v) => v.trim().toLowerCase())
      .filter(Boolean);
  }
  if (val !== undefined && val !== null) {
    return [String(val).trim().toLowerCase()];
  }
  return [];
}

function isTruthyBool(val: unknown): boolean {
  return val === true || val === 1 || String(val).trim().toLowerCase() === 'true' || String(val).trim() === '1';
}

function isFalsyBool(val: unknown): boolean {
  return val === false || val === 0 || String(val).trim().toLowerCase() === 'false' || String(val).trim() === '0';
}

function compileAttrPredicate(
  pred: SegmentPredicate,
  nowStr: string
): { sql: string; binds: unknown[] } {
  const colType = ALLOWED_ATTR_COLUMNS.get(pred.field);
  if (!colType) return { sql: '1 = 0', binds: [] };
  const col = `c.${pred.field}`;

  switch (pred.op) {
    case 'exists': {
      const wantAbsent = isFalsyBool(pred.value);
      return {
        sql: wantAbsent
          ? `(${col} IS NULL OR CAST(${col} AS TEXT) = '')`
          : `(${col} IS NOT NULL AND CAST(${col} AS TEXT) != '')`,
        binds: [],
      };
    }

    case 'within_days': {
      const days = Number(pred.value ?? pred.window_days ?? 7);
      if (!Number.isFinite(days)) return { sql: '1 = 0', binds: [] };
      return { sql: `(${col} IS NOT NULL AND ${col} >= ?)`, binds: [cutoffIso(nowStr, days)] };
    }

    case 'older_than_days': {
      const days = Number(pred.value ?? pred.window_days ?? 30);
      if (!Number.isFinite(days)) return { sql: '1 = 0', binds: [] };
      return { sql: `(${col} IS NULL OR ${col} < ?)`, binds: [cutoffIso(nowStr, days)] };
    }

    case 'in': {
      const list = parseListValue(pred.value);
      if (list.length === 0) return { sql: '1 = 0', binds: [] };
      const placeholders = list.map(() => '?').join(', ');
      return { sql: `LOWER(COALESCE(CAST(${col} AS TEXT), '')) IN (${placeholders})`, binds: list };
    }

    case 'contains': {
      const needle = String(pred.value ?? '').trim().toLowerCase();
      if (!needle) return { sql: '1 = 0', binds: [] };
      return { sql: `LOWER(COALESCE(CAST(${col} AS TEXT), '')) LIKE ?`, binds: [`%${needle}%`] };
    }

    case 'eq':
    case 'neq': {
      const neg = pred.op === 'neq';
      if (colType === 'bool') {
        const target = isTruthyBool(pred.value) ? 1 : 0;
        return { sql: neg ? `${col} != ?` : `${col} = ?`, binds: [target] };
      }
      if (colType === 'number') {
        const num = Number(pred.value);
        if (!Number.isFinite(num)) return { sql: '1 = 0', binds: [] };
        return { sql: neg ? `${col} != ?` : `${col} = ?`, binds: [num] };
      }
      const str = String(pred.value ?? '').trim().toLowerCase();
      return {
        sql: neg
          ? `LOWER(COALESCE(${col}, '')) != ?`
          : `LOWER(COALESCE(${col}, '')) = ?`,
        binds: [str],
      };
    }

    case 'gt':
    case 'gte':
    case 'lt':
    case 'lte': {
      const opSql =
        pred.op === 'gt' ? '>' : pred.op === 'gte' ? '>=' : pred.op === 'lt' ? '<' : '<=';
      if (colType === 'number' || colType === 'bool') {
        const num = Number(pred.value);
        if (!Number.isFinite(num)) return { sql: '1 = 0', binds: [] };
        return { sql: `${col} ${opSql} ?`, binds: [num] };
      }
      return { sql: `(${col} IS NOT NULL AND ${col} ${opSql} ?)`, binds: [String(pred.value ?? '')] };
    }

    default:
      return { sql: '1 = 0', binds: [] };
  }
}

function compileTraitPredicate(pred: SegmentPredicate): { sql: string; binds: unknown[] } {
  if (!TRAIT_KEY_REGEX.test(pred.field)) return { sql: '1 = 0', binds: [] };
  const jsonPath = `$.${pred.field}`;
  const expr = 'json_extract(c.traits_json, ?)';

  switch (pred.op) {
    case 'exists': {
      const wantAbsent = isFalsyBool(pred.value);
      return {
        sql: wantAbsent
          ? `(${expr} IS NULL OR CAST(${expr} AS TEXT) = '')`
          : `(${expr} IS NOT NULL AND CAST(${expr} AS TEXT) != '')`,
        binds: [jsonPath, jsonPath],
      };
    }

    case 'eq':
    case 'neq': {
      const neg = pred.op === 'neq';
      if (isFalsyBool(pred.value)) {
        return {
          sql: neg
            ? `(${expr} IS NULL OR LOWER(CAST(${expr} AS TEXT)) NOT IN ('0', 'false'))`
            : `(${expr} IS NOT NULL AND LOWER(CAST(${expr} AS TEXT)) IN ('0', 'false'))`,
          binds: [jsonPath, jsonPath],
        };
      }
      if (isTruthyBool(pred.value)) {
        return {
          sql: neg
            ? `(${expr} IS NULL OR LOWER(CAST(${expr} AS TEXT)) NOT IN ('1', 'true'))`
            : `(${expr} IS NOT NULL AND LOWER(CAST(${expr} AS TEXT)) IN ('1', 'true'))`,
          binds: [jsonPath, jsonPath],
        };
      }
      const str = String(pred.value ?? '').trim().toLowerCase();
      return {
        sql: neg
          ? `LOWER(COALESCE(CAST(${expr} AS TEXT), '')) != ?`
          : `LOWER(COALESCE(CAST(${expr} AS TEXT), '')) = ?`,
        binds: [jsonPath, str],
      };
    }

    case 'in': {
      const list = parseListValue(pred.value);
      if (list.length === 0) return { sql: '1 = 0', binds: [] };
      const placeholders = list.map(() => '?').join(', ');
      return {
        sql: `LOWER(COALESCE(CAST(${expr} AS TEXT), '')) IN (${placeholders})`,
        binds: [jsonPath, ...list],
      };
    }

    case 'contains': {
      const needle = String(pred.value ?? '').trim().toLowerCase();
      if (!needle) return { sql: '1 = 0', binds: [] };
      return {
        sql: `LOWER(COALESCE(CAST(${expr} AS TEXT), '')) LIKE ?`,
        binds: [jsonPath, `%${needle}%`],
      };
    }

    case 'gt':
    case 'gte':
    case 'lt':
    case 'lte': {
      const num = Number(pred.value);
      if (!Number.isFinite(num)) return { sql: '1 = 0', binds: [] };
      const opSql =
        pred.op === 'gt' ? '>' : pred.op === 'gte' ? '>=' : pred.op === 'lt' ? '<' : '<=';
      return {
        sql: `(${expr} IS NOT NULL AND CAST(${expr} AS REAL) ${opSql} ?)`,
        binds: [jsonPath, jsonPath, num],
      };
    }

    default:
      return { sql: '1 = 0', binds: [] };
  }
}

function compileEventPredicate(
  pred: SegmentPredicate,
  nowStr: string
): { sql: string; binds: unknown[] } {
  const eventName = pred.field.trim();
  if (!eventName) return { sql: '1 = 0', binds: [] };

  const hasWindow = pred.window_days !== undefined && pred.window_days > 0;

  if (pred.op === 'not_performed') {
    if (hasWindow) {
      const cut = cutoffIso(nowStr, pred.window_days!);
      return {
        sql: `NOT EXISTS (
          SELECT 1 FROM inbound_events ie
          WHERE ie.site_id = c.site_id
            AND LOWER(ie.recipient_email) = LOWER(c.email)
            AND ie.event_name = ?
            AND ie.created_at >= ?
        )`,
        binds: [eventName, cut],
      };
    }
    return {
      sql: `NOT EXISTS (
        SELECT 1 FROM contact_event_stats ces
        WHERE ces.site_id = c.site_id
          AND LOWER(ces.recipient_email) = LOWER(c.email)
          AND ces.event_name = ?
          AND ces.total_count > 0
      )`,
      binds: [eventName],
    };
  }

  if (pred.op === 'within_days') {
    const days = Number(pred.value ?? pred.window_days ?? 7);
    if (!Number.isFinite(days)) return { sql: '1 = 0', binds: [] };
    return {
      sql: `EXISTS (
        SELECT 1 FROM contact_event_stats ces
        WHERE ces.site_id = c.site_id
          AND LOWER(ces.recipient_email) = LOWER(c.email)
          AND ces.event_name = ?
          AND ces.last_seen_at >= ?
      )`,
      binds: [eventName, cutoffIso(nowStr, days)],
    };
  }

  if (pred.op === 'older_than_days') {
    const days = Number(pred.value ?? pred.window_days ?? 30);
    if (!Number.isFinite(days)) return { sql: '1 = 0', binds: [] };
    return {
      sql: `NOT EXISTS (
        SELECT 1 FROM contact_event_stats ces
        WHERE ces.site_id = c.site_id
          AND LOWER(ces.recipient_email) = LOWER(c.email)
          AND ces.event_name = ?
          AND ces.last_seen_at >= ?
      )`,
      binds: [eventName, cutoffIso(nowStr, days)],
    };
  }

  const countOpMap: Record<string, string> = {
    count_gte: '>=',
    gte: '>=',
    gt: '>',
    count_lte: '<=',
    lte: '<=',
    lt: '<',
    count_eq: '=',
    eq: '=',
    neq: '!=',
  };
  const sqlOp = countOpMap[pred.op];
  if (!sqlOp) return { sql: '1 = 0', binds: [] };

  const threshold = Number(pred.value ?? 1);
  if (!Number.isFinite(threshold)) return { sql: '1 = 0', binds: [] };

  if (hasWindow) {
    const cut = cutoffIso(nowStr, pred.window_days!);
    return {
      sql: `(
        SELECT COUNT(*) FROM inbound_events ie
        WHERE ie.site_id = c.site_id
          AND LOWER(ie.recipient_email) = LOWER(c.email)
          AND ie.event_name = ?
          AND ie.created_at >= ?
      ) ${sqlOp} ?`,
      binds: [eventName, cut, threshold],
    };
  }

  return {
    sql: `COALESCE((
      SELECT ces.total_count FROM contact_event_stats ces
      WHERE ces.site_id = c.site_id
        AND LOWER(ces.recipient_email) = LOWER(c.email)
        AND ces.event_name = ?
    ), 0) ${sqlOp} ?`,
    binds: [eventName, threshold],
  };
}

function compileTagPredicate(pred: SegmentPredicate): { sql: string; binds: unknown[] } {
  if (pred.op === 'in') {
    const list = parseListValue(pred.value);
    if (list.length === 0) return { sql: '1 = 0', binds: [] };
    const placeholders = list.map(() => '?').join(', ');
    return {
      sql: `EXISTS (
        SELECT 1 FROM contact_tags ct
        WHERE ct.site_id = c.site_id AND ct.contact_id = c.id AND LOWER(ct.tag) IN (${placeholders})
      )`,
      binds: list,
    };
  }

  const tagName = String(pred.value ?? pred.field ?? '').trim().toLowerCase();
  if (!tagName) return { sql: '1 = 0', binds: [] };

  const neg = pred.op === 'neq' || pred.op === 'not_performed';
  return {
    sql: `${neg ? 'NOT ' : ''}EXISTS (
      SELECT 1 FROM contact_tags ct
      WHERE ct.site_id = c.site_id AND ct.contact_id = c.id AND LOWER(ct.tag) = ?
    )`,
    binds: [tagName],
  };
}

/**
 * Compile a validated SegmentDefinition into a strictly parameterized SQLite WHERE clause
 * against `contacts c`. Zero string interpolation of user values.
 */
export function compileSegmentToSql(
  siteId: string,
  definition: SegmentDefinition,
  now?: string
): { whereSql: string; binds: unknown[] } {
  const nowStr = now ?? nowIso();
  const baseWhere = 'c.site_id = ?';
  const binds: unknown[] = [siteId];

  if (!definition.conditions || definition.conditions.length === 0) {
    return { whereSql: baseWhere, binds };
  }

  const clauses: string[] = [];
  for (const pred of definition.conditions) {
    let part: { sql: string; binds: unknown[] };
    switch (pred.kind) {
      case 'attr':
        part = compileAttrPredicate(pred, nowStr);
        break;
      case 'trait':
        part = compileTraitPredicate(pred);
        break;
      case 'event':
        part = compileEventPredicate(pred, nowStr);
        break;
      case 'tag':
        part = compileTagPredicate(pred);
        break;
      default:
        part = { sql: '1 = 0', binds: [] };
    }
    clauses.push(`(${part.sql})`);
    binds.push(...part.binds);
  }

  const joiner = definition.logic === 'or' ? ' OR ' : ' AND ';
  return {
    whereSql: `${baseWhere} AND (${clauses.join(joiner)})`,
    binds,
  };
}

/**
 * Single-contact segment evaluator reusing `compileSegmentToSql` so Rules and Campaigns
 * share 100% identical SQL semantics with zero duplicated filter logic.
 */
export async function evaluateContactAgainstSegment(
  db: D1Database,
  siteId: string,
  contactId: string,
  definition: SegmentDefinition,
  now?: string
): Promise<boolean> {
  const { whereSql, binds } = compileSegmentToSql(siteId, definition, now);
  const hit = await db
    .prepare(`SELECT 1 AS matched FROM contacts c WHERE c.id = ? AND ${whereSql} LIMIT 1`)
    .bind(contactId, ...binds)
    .first<{ matched: number }>();
  return Boolean(hit?.matched);
}

/** Preview live audience count & sample contacts for a segment definition. */
export async function previewSegment(
  db: D1Database,
  siteId: string,
  definition: SegmentDefinition,
  limit: number = 10,
  now?: string
): Promise<SegmentPreviewResponse> {
  const safeLimit = Math.min(Math.max(limit, 1), 50);
  const { whereSql, binds } = compileSegmentToSql(siteId, definition, now);

  const countRow = await db
    .prepare(`SELECT COUNT(*) AS cnt FROM contacts c WHERE ${whereSql}`)
    .bind(...binds)
    .first<{ cnt: number }>();

  const { results: sampleRows } = await db
    .prepare(`SELECT c.* FROM contacts c WHERE ${whereSql} ORDER BY c.updated_at DESC LIMIT ?`)
    .bind(...binds, safeLimit)
    .all<ContactRow>();

  const sample: Contact[] = sampleRows.map(mapContactRow);
  return {
    count: Number(countRow?.cnt ?? 0),
    sample,
    sql_preview: whereSql,
  };
}
