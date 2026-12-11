import type { RuleCondition } from '../shared/types';

function normalizeScalar(value: unknown): string {
  if (value === undefined || value === null) return '';
  return String(value).trim().toLowerCase();
}

function getFieldValue(ctx: Record<string, unknown>, field: string): unknown {
  if (Object.prototype.hasOwnProperty.call(ctx, field)) {
    return ctx[field];
  }
  const lower = field.toLowerCase();
  for (const [k, v] of Object.entries(ctx)) {
    if (k.toLowerCase() === lower) return v;
  }
  return undefined;
}

/**
 * Evaluate a single rule/campaign condition against a flat attribute context
 * (combining country, locale, event vars, and contact traits).
 */
export function evaluateCondition(cond: RuleCondition, ctx: Record<string, unknown>): boolean {
  if (!cond || typeof cond.field !== 'string' || !cond.field.trim()) return false;
  const actual = getFieldValue(ctx, cond.field.trim());
  const expected = cond.value;

  switch (cond.op) {
    case 'exists': {
      const present = actual !== undefined && actual !== null && String(actual).trim() !== '';
      if (expected === false || normalizeScalar(expected) === 'false') {
        return !present;
      }
      return present;
    }

    case 'eq': {
      if (actual === undefined || actual === null) {
        return expected === undefined || expected === null || expected === '';
      }
      return normalizeScalar(actual) === normalizeScalar(expected);
    }

    case 'neq': {
      if (actual === undefined || actual === null) {
        return expected !== undefined && expected !== null && expected !== '';
      }
      return normalizeScalar(actual) !== normalizeScalar(expected);
    }

    case 'contains': {
      if (actual === undefined || actual === null) return false;
      const needle = normalizeScalar(expected);
      if (Array.isArray(actual)) {
        return actual.some((item) => normalizeScalar(item) === needle);
      }
      return normalizeScalar(actual).includes(needle);
    }

    case 'in': {
      if (actual === undefined || actual === null) return false;
      const actualNorm = normalizeScalar(actual);
      let list: string[];
      if (Array.isArray(expected)) {
        list = expected.map((item) => normalizeScalar(item)).filter(Boolean);
      } else if (typeof expected === 'string') {
        list = expected
          .split(',')
          .map((item) => item.trim().toLowerCase())
          .filter(Boolean);
      } else if (expected !== undefined && expected !== null) {
        list = [normalizeScalar(expected)];
      } else {
        list = [];
      }
      return list.includes(actualNorm);
    }

    case 'gt': {
      const a = Number(actual);
      const b = Number(expected);
      if (!Number.isFinite(a) || !Number.isFinite(b)) return false;
      return a > b;
    }

    case 'lt': {
      const a = Number(actual);
      const b = Number(expected);
      if (!Number.isFinite(a) || !Number.isFinite(b)) return false;
      return a < b;
    }

    default:
      return false;
  }
}

/**
 * Evaluate a list of conditions (logical AND). Empty list always matches.
 */
export function evaluateConditions(
  conditions: RuleCondition[] | undefined | null,
  ctx: Record<string, unknown>
): boolean {
  if (!conditions || conditions.length === 0) return true;
  return conditions.every((cond) => evaluateCondition(cond, ctx));
}
