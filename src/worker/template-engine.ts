import type { TemplateVariantsMap, TextDirection } from '../shared/types';
import { isValidHttpUrl } from './utils';

const VAR_PATTERN = /\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g;
const MAX_TEMPLATE_BYTES = 64 * 1024;
const MAX_BLOCK_DEPTH = 3;
const MAX_EACH_ITEMS = 50;
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const RTL_LANGUAGES = new Set(['ar', 'he', 'fa', 'ur', 'iw', 'ps', 'dv']);

const ZERO_DECIMAL_CURRENCIES = new Set([
  'BIF', 'CLP', 'DJF', 'GNF', 'JPY', 'KMF', 'KRW', 'MGA', 'PYG', 'RWF', 'UGX', 'VND', 'VUV', 'XAF', 'XOF', 'XPF',
]);
const THREE_DECIMAL_CURRENCIES = new Set(['BHD', 'IQD', 'JOD', 'KWD', 'LYD', 'OMR', 'TND']);

/** Escape HTML special characters for safe variable interpolation into HTML templates. */
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Decode basic HTML entities inside an extracted href attribute before validating/encoding. */
function decodeBasicEntities(value: string): string {
  return value
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

/** Determine text direction (`rtl` for Arabic/Hebrew/Persian/Urdu, `ltr` otherwise). */
export function getTextDirection(locale?: string | null): TextDirection {
  const lang = (locale ?? '').trim().toLowerCase().split(/[-_]/)[0];
  return RTL_LANGUAGES.has(lang) ? 'rtl' : 'ltr';
}

/** Format integer minor units (e.g. 1234 USD -> "$12.34", 1234 JPY -> "¥1,234") via Intl.NumberFormat. */
export function formatMoneyMinor(
  amountMinor: unknown,
  currency: unknown,
  locale?: string | null
): string {
  const num = Number(amountMinor);
  const curr = String(currency ?? 'USD').trim().toUpperCase();
  if (!Number.isFinite(num) || !/^[A-Z]{3}$/.test(curr)) {
    return `${amountMinor ?? ''} ${curr}`.trim();
  }
  const decimals = ZERO_DECIMAL_CURRENCIES.has(curr)
    ? 0
    : THREE_DECIMAL_CURRENCIES.has(curr)
      ? 3
      : 2;
  const major = num / Math.pow(10, decimals);
  const loc = (locale ?? 'en').trim() || 'en';
  try {
    return new Intl.NumberFormat(loc, {
      style: 'currency',
      currency: curr,
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    }).format(major);
  } catch {
    return `${curr} ${major.toFixed(decimals)}`;
  }
}

/** Extract unique `{{variable}}` names from one or more template strings. */
export function extractVariables(...sources: string[]): string[] {
  const found = new Set<string>();
  const skip = new Set(['else', 'this']);
  for (const src of sources) {
    if (!src) continue;
    let match: RegExpExecArray | null;
    const regex = new RegExp(VAR_PATTERN.source, 'g');
    while ((match = regex.exec(src)) !== null) {
      const key = match[1];
      if (!skip.has(key) && !key.startsWith('this.')) {
        found.add(key);
      }
    }
  }
  return Array.from(found);
}

/** Safe own-property dot-path lookup blocking prototype pollution keys. */
function resolvePath(
  path: string,
  root: Record<string, unknown>,
  itemScope?: { item: unknown; index: number }
): { found: boolean; value: unknown } {
  const trimmed = path.trim();
  if (!trimmed) return { found: false, value: undefined };

  if (trimmed === '@index' && itemScope) {
    return { found: true, value: itemScope.index };
  }
  if (trimmed === 'this' && itemScope) {
    return { found: true, value: itemScope.item };
  }

  let segments = trimmed.split('.');
  let current: unknown = root;

  if (segments[0] === 'this' && itemScope) {
    current = itemScope.item;
    segments = segments.slice(1);
  } else if (
    itemScope &&
    itemScope.item !== null &&
    typeof itemScope.item === 'object' &&
    !Array.isArray(itemScope.item) &&
    Object.prototype.hasOwnProperty.call(itemScope.item, segments[0])
  ) {
    current = itemScope.item;
  }

  for (const seg of segments) {
    if (!seg || FORBIDDEN_KEYS.has(seg)) return { found: false, value: undefined };
    if (current === null || current === undefined || typeof current !== 'object') {
      return { found: false, value: undefined };
    }
    if (!Object.prototype.hasOwnProperty.call(current, seg)) {
      return { found: false, value: undefined };
    }
    current = (current as Record<string, unknown>)[seg];
  }

  return { found: true, value: current };
}

function isTruthy(val: unknown): boolean {
  if (val === undefined || val === null || val === false || val === 0 || val === '' || val === 'false') {
    return false;
  }
  if (Array.isArray(val)) return val.length > 0;
  return true;
}

/** Find matching closing tag for `{{#if ...}}` or `{{#each ...}}`, respecting nesting. */
function findMatchingEnd(
  source: string,
  startIdx: number,
  tagName: 'if' | 'each'
): { elseIdx: number; endIdx: number; endCloseIdx: number } | null {
  const tokenRegex = /\{\{\s*(#if\b|#each\b|else|\/if|\/each)\b[^}]*\}\}/g;
  tokenRegex.lastIndex = startIdx;
  let depth = 1;
  let elseIdx = -1;
  let match: RegExpExecArray | null;

  while ((match = tokenRegex.exec(source)) !== null) {
    const directive = match[1];
    if (directive === '#if' || directive === '#each') {
      depth++;
    } else if (directive === 'else' && depth === 1 && tagName === 'if' && elseIdx === -1) {
      elseIdx = match.index;
    } else if ((directive === '/if' && tagName === 'if') || (directive === '/each' && tagName === 'each')) {
      depth--;
      if (depth === 0) {
        return {
          elseIdx,
          endIdx: match.index,
          endCloseIdx: match.index + match[0].length,
        };
      }
    } else if (directive === '/if' || directive === '/each') {
      depth--;
    }
  }
  return null;
}

function renderTemplateBlock(
  source: string,
  root: Record<string, unknown>,
  options: { escapeValues: boolean; locale?: string | null; defaultCurrency?: string | null },
  depth: number,
  inEach: boolean,
  itemScope?: { item: unknown; index: number }
): string {
  if (depth > MAX_BLOCK_DEPTH) return source;

  const tagRegex = /\{\{\s*(#if\s+([^}]+)|#each\s+([^}]+)|formatMoney\s+([^}]+)|([^#/{}][^}]*))\s*\}\}/g;
  let out = '';
  let cursor = 0;

  while (cursor < source.length) {
    tagRegex.lastIndex = cursor;
    const match = tagRegex.exec(source);
    if (!match) {
      out += source.slice(cursor);
      break;
    }

    out += source.slice(cursor, match.index);
    const fullTag = match[0];
    const tagEnd = match.index + fullTag.length;

    if (match[2] !== undefined) {
      // {{#if path}}
      const condPath = match[2].trim();
      const bounds = findMatchingEnd(source, tagEnd, 'if');
      if (!bounds) {
        out += fullTag;
        cursor = tagEnd;
        continue;
      }

      const resolved = resolvePath(condPath, root, itemScope);
      let branch = '';
      if (isTruthy(resolved.value)) {
        branch = bounds.elseIdx !== -1 ? source.slice(tagEnd, bounds.elseIdx) : source.slice(tagEnd, bounds.endIdx);
      } else if (bounds.elseIdx !== -1) {
        const elseClose = source.indexOf('}}', bounds.elseIdx) + 2;
        branch = source.slice(elseClose, bounds.endIdx);
      }

      out += renderTemplateBlock(branch, root, options, depth + 1, inEach, itemScope);
      cursor = bounds.endCloseIdx;
      continue;
    }

    if (match[3] !== undefined) {
      // {{#each path}}
      const listPath = match[3].trim();
      const bounds = findMatchingEnd(source, tagEnd, 'each');
      if (!bounds || inEach) {
        // Reject nested #each or unclosed block safely
        out += bounds ? '' : fullTag;
        cursor = bounds ? bounds.endCloseIdx : tagEnd;
        continue;
      }

      const body = source.slice(tagEnd, bounds.endIdx);
      const resolved = resolvePath(listPath, root, itemScope);
      if (Array.isArray(resolved.value)) {
        const items = resolved.value.slice(0, MAX_EACH_ITEMS);
        for (let i = 0; i < items.length; i++) {
          out += renderTemplateBlock(body, root, options, depth + 1, true, { item: items[i], index: i });
        }
      }

      cursor = bounds.endCloseIdx;
      continue;
    }

    if (match[4] !== undefined) {
      // {{formatMoney amount_minor currency [locale]}}
      const argTokens = match[4].trim().split(/\s+/).filter(Boolean);
      const resolveArg = (token?: string): unknown => {
        if (!token) return undefined;
        if ((token.startsWith('"') && token.endsWith('"')) || (token.startsWith("'") && token.endsWith("'"))) {
          return token.slice(1, -1);
        }
        if (/^-?\d+(\.\d+)?$/.test(token)) return Number(token);
        const looked = resolvePath(token, root, itemScope);
        return looked.found ? looked.value : token;
      };

      const amountVal = resolveArg(argTokens[0]);
      const currencyVal = resolveArg(argTokens[1]) ?? options.defaultCurrency ?? root.currency ?? 'USD';
      const localeVal = (resolveArg(argTokens[2]) as string | undefined) ?? options.locale ?? 'en';
      const formatted = formatMoneyMinor(amountVal, currencyVal, String(localeVal));
      out += options.escapeValues ? escapeHtml(formatted) : formatted;
      cursor = tagEnd;
      continue;
    }

    // Simple {{path}} variable
    const varPath = match[5].trim();
    const resolved = resolvePath(varPath, root, itemScope);
    if (resolved.found && resolved.value !== undefined && resolved.value !== null) {
      const str = String(resolved.value);
      out += options.escapeValues ? escapeHtml(str) : str;
    } else if (resolved.found) {
      out += '';
    } else {
      out += fullTag;
    }
    cursor = tagEnd;
  }

  return out;
}

/** Zero-eval safe template renderer supporting `{{var}}`, `{{#if}}`, `{{#each}}`, and `{{formatMoney}}`. */
export function renderSafeTemplate(
  source: string,
  vars: Record<string, unknown>,
  options: { escapeValues: boolean; locale?: string | null; defaultCurrency?: string | null }
): string {
  if (!source) return '';
  if (new TextEncoder().encode(source).byteLength > MAX_TEMPLATE_BYTES) {
    throw new Error('Template source exceeds maximum 64 KiB limit');
  }
  return renderTemplateBlock(source, vars, options, 0, false);
}

/** Interpolate `{{var}}` placeholders (and safe blocks/helpers) in plain text or email subject lines. */
export function interpolateText(
  template: string,
  vars: Record<string, unknown>,
  locale?: string | null,
  currency?: string | null
): string {
  return renderSafeTemplate(template, vars, {
    escapeValues: false,
    locale,
    defaultCurrency: currency,
  });
}

/** Interpolate `{{var}}` placeholders (and safe blocks/helpers) in HTML with HTML-escaping. */
export function interpolateHtml(
  html: string,
  vars: Record<string, unknown>,
  locale?: string | null,
  currency?: string | null
): string {
  return renderSafeTemplate(html, vars, {
    escapeValues: true,
    locale,
    defaultCurrency: currency,
  });
}

/**
 * Rewrite `<a href="...">` links to `/t/c/:logId?url=...` for click tracking.
 * Respects `data-no-track` on anchor tags and only rewrites safe http/https URLs.
 */
export function rewriteLinks(html: string, logId: string, publicUrl: string): string {
  const baseUrl = publicUrl.replace(/\/+$/, '');
  const anchorRegex = /<a\b([^>]*?\s)href\s*=\s*(["'])(.*?)\2([^>]*?)>/gi;

  return html.replace(
    anchorRegex,
    (fullMatch, beforeHref: string, quote: string, rawHref: string, afterHref: string) => {
      const attrs = `${beforeHref} ${afterHref}`;
      if (/\bdata-no-track\b/i.test(attrs)) {
        return fullMatch;
      }

      const decodedUrl = decodeBasicEntities(rawHref.trim());
      if (!isValidHttpUrl(decodedUrl)) {
        return fullMatch;
      }

      if (decodedUrl.startsWith(`${baseUrl}/t/c/`) || decodedUrl.startsWith(`${baseUrl}/t/u/`)) {
        return fullMatch;
      }

      const trackedUrl = `${baseUrl}/t/c/${encodeURIComponent(logId)}?url=${encodeURIComponent(decodedUrl)}`;
      return `<a${beforeHref}href=${quote}${trackedUrl}${quote}${afterHref}>`;
    }
  );
}

/**
 * Inject a 1x1 open-tracking pixel before `</body>` (or append to end if no `</body>` tag).
 */
export function injectTrackingPixel(html: string, logId: string, publicUrl: string): string {
  const baseUrl = publicUrl.replace(/\/+$/, '');
  const pixelTag = `<img src="${baseUrl}/t/o/${encodeURIComponent(logId)}.gif" width="1" height="1" alt="" style="display:none;width:1px;height:1px;border:0;opacity:0;" />`;

  if (/<\/body>/i.test(html)) {
    return html.replace(/<\/body>/i, `${pixelTag}</body>`);
  }
  return `${html}${pixelTag}`;
}

/** Apply `dir="rtl"` to HTML document or fragment when rendering RTL languages. */
export function applyTextDirection(html: string, dir: TextDirection): string {
  if (dir !== 'rtl') return html;
  if (/<html\b[^>]*>/i.test(html)) {
    return html.replace(/<html\b([^>]*)>/i, (full, attrs: string) =>
      /\bdir\s*=/i.test(attrs) ? full : `<html dir="rtl"${attrs}>`
    );
  }
  if (/<body\b[^>]*>/i.test(html)) {
    return html.replace(/<body\b([^>]*)>/i, (full, attrs: string) =>
      /\bdir\s*=/i.test(attrs) ? full : `<body dir="rtl"${attrs}>`
    );
  }
  return `<div dir="rtl">${html}</div>`;
}

/** Build ordered BCP-47 locale fallback candidates (normalized to lowercase). */
export function buildLocaleFallbackChain(locale: string): string[] {
  const norm = locale.trim().replace(/_/g, '-');
  if (!norm) return [];
  const lower = norm.toLowerCase();
  const candidates: string[] = [lower];

  // Explicit Chinese script & regional fallbacks per Global SOP
  if (lower.startsWith('zh-hans')) {
    candidates.push('zh-hans', 'zh-cn', 'zh');
  } else if (lower === 'zh-cn' || lower === 'zh-sg' || lower === 'zh-my') {
    candidates.push('zh-hans', 'zh-cn', 'zh');
  } else if (lower === 'zh-hant-hk' || lower === 'zh-hk' || lower === 'zh-mo') {
    candidates.push('zh-hant-hk', 'zh-hk', 'zh-hant', 'zh-tw', 'zh');
  } else if (lower === 'zh-hant-tw' || lower === 'zh-tw') {
    candidates.push('zh-hant-tw', 'zh-tw', 'zh-hant', 'zh');
  } else if (lower.startsWith('zh-hant')) {
    candidates.push('zh-hant', 'zh-tw', 'zh');
  } else if (lower === 'en-au' || lower === 'en-nz' || lower === 'en-gb') {
    candidates.push('en-gb', 'en');
  }

  // Progressive subtag stripping (e.g. zh-hans-my -> zh-hans -> zh)
  const parts = lower.split('-');
  for (let len = parts.length - 1; len >= 1; len--) {
    candidates.push(parts.slice(0, len).join('-'));
  }

  return Array.from(new Set(candidates));
}

export interface ResolvedTemplateContent {
  subject: string;
  html_body: string;
  text_body: string;
  matched_locale: string | null;
  dir: TextDirection;
}

/**
 * Resolve multi-language template variant using BCP-47 locale fallback chain:
 * e.g. `zh-Hans-MY -> zh-Hans -> zh-CN -> default`, `zh-Hant-HK -> zh-Hant -> zh-TW -> default`,
 * `en-AU -> en-GB -> en -> default`.
 */
export function resolveTemplateVariant(
  template: {
    subject: string;
    html_body: string;
    text_body: string;
    variants?: TemplateVariantsMap;
    base_locale?: string | null;
  },
  locale?: string | null
): ResolvedTemplateContent {
  const variants = template.variants;
  const target = locale?.trim();

  if (target && variants && typeof variants === 'object') {
    const byLower = new Map<string, [string, TemplateVariantsMap[string]]>();
    for (const [k, v] of Object.entries(variants)) {
      if (v) byLower.set(k.trim().toLowerCase().replace(/_/g, '-'), [k, v]);
    }

    const chain = buildLocaleFallbackChain(target);
    for (const candidate of chain) {
      const hit = byLower.get(candidate);
      if (hit) {
        const [matchedKey, variant] = hit;
        return {
          subject: variant.subject || template.subject,
          html_body: variant.html_body || template.html_body,
          text_body: variant.text_body ?? template.text_body,
          matched_locale: matchedKey,
          dir: getTextDirection(matchedKey),
        };
      }
    }
  }

  const effectiveLocale = target || template.base_locale || 'en';
  return {
    subject: template.subject,
    html_body: template.html_body,
    text_body: template.text_body,
    matched_locale: null,
    dir: getTextDirection(effectiveLocale),
  };
}

export interface RenderEmailOptions {
  subject: string;
  htmlBody: string;
  textBody?: string;
  vars?: Record<string, unknown>;
  locale?: string | null;
  currency?: string | null;
  dir?: TextDirection;
  logId?: string;
  publicUrl?: string;
  enableTracking?: boolean;
}

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
  dir: TextDirection;
}

/**
 * Render an email template with safe variable/block/money interpolation, RTL support,
 * and optional open/click tracking.
 */
export function renderEmail(options: RenderEmailOptions): RenderedEmail {
  const vars = options.vars ?? {};
  const dir = options.dir ?? getTextDirection(options.locale);
  const subject = interpolateText(options.subject, vars, options.locale, options.currency);
  let html = interpolateHtml(options.htmlBody, vars, options.locale, options.currency);
  const text = interpolateText(options.textBody ?? '', vars, options.locale, options.currency);

  html = applyTextDirection(html, dir);

  if (options.enableTracking && options.logId && options.publicUrl) {
    html = rewriteLinks(html, options.logId, options.publicUrl);
    html = injectTrackingPixel(html, options.logId, options.publicUrl);
  }

  return { subject, html, text, dir };
}
