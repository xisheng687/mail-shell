import type {
  CampaignStatus,
  ConditionOp,
  EmailCategory,
  JobStatus,
  ProviderType,
  RuleCondition,
  SegmentPredicate,
  SegmentPredicateKind,
  SendLogStatus,
  SuppressionReason,
  TemplateStatus,
} from '@shared/types';

export function formatDelay(minutes: number): string {
  if (!minutes || minutes <= 0) return '立即发送';
  if (minutes < 60) return `${minutes} 分钟后`;
  if (minutes % 1440 === 0) {
    const days = minutes / 1440;
    return `${days} 天后`;
  }
  if (minutes % 60 === 0) {
    const hours = minutes / 60;
    return `${hours} 小时后`;
  }
  const days = Math.floor(minutes / 1440);
  const remHours = Math.floor((minutes % 1440) / 60);
  const remMins = minutes % 60;
  const parts: string[] = [];
  if (days > 0) parts.push(`${days} 天`);
  if (remHours > 0) parts.push(`${remHours} 小时`);
  if (remMins > 0) parts.push(`${remMins} 分钟`);
  return `${parts.join(' ')}后`;
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  return `${mm}-${dd} ${hh}:${mi}`;
}

export function formatFullDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd} ${hh}:${mi}:${ss}`;
}

export function formatYearMonth(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '未排期';
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  return `${yyyy} 年 ${mm} 月`;
}

export function formatPercent(val: number | undefined | null): string {
  if (val == null || Number.isNaN(val)) return '0.0%';
  return `${val.toFixed(1)}%`;
}

export function formatShortDate(dateStr: string): string {
  const parts = dateStr.split('-');
  if (parts.length === 3) return `${parts[1]}/${parts[2]}`;
  return dateStr;
}

export const PROVIDER_META: Record<
  ProviderType,
  { label: string; shortLabel: string; pillClass: string; recommended?: boolean; description: string }
> = {
  cloudflare: {
    label: 'Cloudflare Email Sending',
    shortLabel: 'Cloudflare',
    pillClass: 'ms-pill-acc',
    recommended: true,
    description: '首选推荐 · 原生集成 Cloudflare Workers 边缘发信与 REST API，零额外供应商锁定',
  },
  resend: {
    label: 'Resend API',
    shortLabel: 'Resend',
    pillClass: 'ms-pill-purple',
    description: '开发者友好的事务邮件 API，支持快速域名验证与投递日志',
  },
  webhook: {
    label: 'Custom Webhook',
    shortLabel: 'Webhook',
    pillClass: 'ms-pill-warn',
    description: '将渲染后的邮件 JSON 转发到任意自建发信网关或 n8n / Make 流程',
  },
  smtp: {
    label: 'SMTP / HTTP Relay',
    shortLabel: 'SMTP',
    pillClass: 'ms-pill',
    description: '通过 HTTP-to-SMTP 中继转发至任意标准 SMTP 邮局（如 SES / Postmark / 自建）',
  },
  mock: {
    label: 'Local Mock (本地模拟)',
    shortLabel: 'Mock',
    pillClass: 'ms-pill',
    description: '本地开发与演示模式：不消耗额度，直接写入发送日志并支持打开/点击追踪测试',
  },
};

export const JOB_STATUS_META: Record<JobStatus, { label: string; pillClass: string }> = {
  pending: { label: '待发送', pillClass: 'ms-pill-warn' },
  sent: { label: '已发送', pillClass: 'ms-pill-good' },
  cancelled: { label: '已取消', pillClass: 'ms-pill' },
  failed: { label: '发送失败', pillClass: 'ms-pill-crit' },
};

export const LOG_STATUS_META: Record<SendLogStatus, { label: string; pillClass: string }> = {
  sent: { label: '已送达', pillClass: 'ms-pill-good' },
  failed: { label: '失败', pillClass: 'ms-pill-crit' },
};

export const TEMPLATE_STATUS_META: Record<TemplateStatus, { label: string; pillClass: string }> = {
  published: { label: '已发布', pillClass: 'ms-pill-good' },
  draft: { label: '草稿', pillClass: 'ms-pill' },
};

export const CAMPAIGN_STATUS_META: Record<CampaignStatus, { label: string; pillClass: string }> = {
  scheduled: { label: '已排期', pillClass: 'ms-pill-acc' },
  sending: { label: '发送中', pillClass: 'ms-pill-warn' },
  sent: { label: '已完成', pillClass: 'ms-pill-good' },
  cancelled: { label: '已取消', pillClass: 'ms-pill' },
};

export const SUPPRESSION_REASON_META: Record<
  SuppressionReason,
  { label: string; pillClass: string }
> = {
  hard_bounce: { label: '硬退信 (Hard Bounce)', pillClass: 'ms-pill-crit' },
  complaint: { label: '垃圾投诉 (Complaint)', pillClass: 'ms-pill-warn' },
  manual: { label: '手动压制 (Manual)', pillClass: 'ms-pill' },
};

export const SEGMENT_KIND_META: Record<
  SegmentPredicateKind,
  { label: string; pillClass: string }
> = {
  attr: { label: '系统属性', pillClass: 'ms-pill-acc' },
  trait: { label: '自定义属性', pillClass: 'ms-pill-purple' },
  event: { label: '行为频次', pillClass: 'ms-pill-warn' },
  tag: { label: '静态标签', pillClass: 'ms-pill-good' },
};

export const SEGMENT_OP_LABELS: Record<string, string> = {
  eq: '=',
  neq: '≠',
  in: '属于',
  contains: '包含',
  gt: '>',
  lt: '<',
  gte: '≥',
  lte: '≤',
  exists: '存在',
  within_days: '近 N 天内',
  older_than_days: '超过 N 天前',
  count_gte: '次数 ≥',
  count_lte: '次数 ≤',
  count_eq: '次数 =',
  not_performed: '从未触发',
};

export function formatSegmentPredicate(p: SegmentPredicate): string {
  const opLabel = SEGMENT_OP_LABELS[p.op] || p.op;
  if (p.kind === 'tag') {
    const valStr = Array.isArray(p.value) ? p.value.join(', ') : String(p.value ?? p.field);
    return p.op === 'neq' ? `无标签 ${valStr}` : `标签 ${valStr}`;
  }
  if (p.kind === 'event') {
    const win = p.window_days ? ` (近${p.window_days}天)` : '';
    if (p.op === 'not_performed') return `从未触发 ${p.field}${win}`;
    return `事件 ${p.field} ${opLabel} ${String(p.value ?? 1)}${win}`;
  }
  if (p.op === 'exists') return `${p.field} 存在`;
  if (p.op === 'within_days') return `${p.field} 在近 ${String(p.value ?? 7)} 天内`;
  if (p.op === 'older_than_days') return `${p.field} 超过 ${String(p.value ?? 30)} 天前`;
  const valStr = Array.isArray(p.value) ? p.value.join(', ') : String(p.value ?? '');
  return `${p.field} ${opLabel} ${valStr}`;
}

export const CONDITION_OP_META: Record<ConditionOp, { label: string; short: string }> = {
  eq: { label: '等于 (=)', short: '=' },
  neq: { label: '不等于 (≠)', short: '≠' },
  in: { label: '属于列表 (in)', short: 'in' },
  contains: { label: '包含 (contains)', short: '包含' },
  gt: { label: '大于 (>)', short: '>' },
  lt: { label: '小于 (<)', short: '<' },
  exists: { label: '存在 (exists)', short: '存在' },
};

export const EMAIL_CATEGORY_META: Record<
  EmailCategory,
  { label: string; shortLabel: string; pillClass: string; policyHint: string }
> = {
  transactional: {
    label: '交易邮件 (Transactional)',
    shortLabel: '交易',
    pillClass: 'ms-pill-acc',
    policyHint: '验证码/账单/安全通知：忽略退订与静默时段，默认关闭追踪像素',
  },
  marketing: {
    label: '营销邮件 (Marketing)',
    shortLabel: '营销',
    pillClass: 'ms-pill-purple',
    policyHint: '生命周期/促活/群发：遵守退订与本地静默时段，自动附带一键退订头',
  },
};

export function minutesToTimeStr(mins: number | undefined | null, fallback = '22:00'): string {
  if (mins == null || Number.isNaN(mins)) return fallback;
  const clamped = ((Math.floor(mins) % 1440) + 1440) % 1440;
  const hh = String(Math.floor(clamped / 60)).padStart(2, '0');
  const mm = String(clamped % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function timeStrToMinutes(str: string, fallback: number): number {
  const parts = str.split(':');
  if (parts.length !== 2) return fallback;
  const hh = Number(parts[0]);
  const mm = Number(parts[1]);
  if (Number.isNaN(hh) || Number.isNaN(mm)) return fallback;
  return Math.max(0, Math.min(1439, hh * 60 + mm));
}

export const COUNTRY_META: Record<string, { code: string; label: string }> = {
  CN: { code: 'CN', label: '中国大陆' },
  TW: { code: 'TW', label: '中国台湾' },
  HK: { code: 'HK', label: '中国香港' },
  MO: { code: 'MO', label: '中国澳门' },
  US: { code: 'US', label: '美国' },
  JP: { code: 'JP', label: '日本' },
  MY: { code: 'MY', label: '马来西亚' },
  SG: { code: 'SG', label: '新加坡' },
  KR: { code: 'KR', label: '韩国' },
  GB: { code: 'GB', label: '英国' },
  DE: { code: 'DE', label: '德国' },
  FR: { code: 'FR', label: '法国' },
  UNKNOWN: { code: '—', label: '未知地区' },
};

export const LOCALE_PRESETS = [
  { code: 'zh-TW', label: '繁體中文 (台灣) · zh-TW' },
  { code: 'zh-Hant-HK', label: '繁體中文 (香港) · zh-Hant-HK' },
  { code: 'zh-Hans-MY', label: '简体中文 (马来西亚) · zh-Hans-MY' },
  { code: 'zh-Hans', label: '简体中文 · zh-Hans' },
  { code: 'en', label: 'English · en' },
  { code: 'ja', label: '日本語 · ja' },
  { code: 'ar', label: 'العربية (RTL) · ar' },
];

export const TIMEZONE_PRESETS = [
  'Asia/Taipei',
  'Asia/Hong_Kong',
  'Asia/Kuala_Lumpur',
  'Asia/Tokyo',
  'Asia/Singapore',
  'America/Los_Angeles',
  'America/New_York',
  'Europe/London',
  'UTC',
];

export const CURRENCY_PRESETS = ['USD', 'TWD', 'HKD', 'MYR', 'JPY', 'SGD', 'EUR', 'GBP', 'CNY'];

export const COMMON_CONDITION_FIELDS = [
  'country',
  'locale',
  'has_workspace',
  'has_team_members',
  'onboarding_completed',
  'plan',
  'projects_count',
  'trial_days_left',
];

export function formatCondition(cond: RuleCondition): string {
  const op = CONDITION_OP_META[cond.op]?.short || cond.op;
  if (cond.op === 'exists') return `${cond.field} 存在`;
  const valStr = Array.isArray(cond.value)
    ? cond.value.join(', ')
    : String(cond.value ?? '');
  return `${cond.field} ${op} ${valStr}`;
}

export function formatCountry(code: string | null | undefined): string {
  if (!code) return '—';
  const upper = code.toUpperCase();
  if (upper === 'UNKNOWN') return '未知';
  return upper;
}

export function formatCountryOption(code: string): string {
  const upper = code.toUpperCase();
  const meta = COUNTRY_META[upper];
  return meta ? `${meta.code} · ${meta.label}` : upper;
}

/** Extract {{variable}} names from subject + html */
export function extractVariables(text: string): string[] {
  const regex = /\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g;
  const set = new Set<string>();
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    set.add(match[1]);
  }
  return Array.from(set);
}

export function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Client-side variable interpolation for instant live preview (HTML-escaped by default for body) */
export function interpolatePreview(
  template: string,
  vars: Record<string, string>,
  escapeForHtml = false,
): string {
  return template.replace(/\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g, (full, key: string) => {
    const val = vars[key];
    if (val === undefined || val === '') return full;
    return escapeForHtml ? escapeHtml(val) : val;
  });
}

export const COMMON_EVENTS = [
  { value: 'user.signup', label: 'user.signup · 新用户注册' },
  { value: 'workspace.created', label: 'workspace.created · 创建工作区' },
  { value: 'team.invited', label: 'team.invited · 邀请团队成员' },
  { value: 'checkout.started', label: 'checkout.started · 开始结账' },
  { value: 'checkout.completed', label: 'checkout.completed · 完成付款' },
  { value: 'order.paid', label: 'order.paid · 订单支付成功' },
  { value: 'payment.failed', label: 'payment.failed · 付款失败' },
  { value: 'feature.used', label: 'feature.used · 核心功能使用' },
];

export const DELAY_PRESETS = [
  { minutes: 0, label: '立即发送' },
  { minutes: 30, label: '30 分钟后' },
  { minutes: 60, label: '1 小时后' },
  { minutes: 1440, label: '1 天后' },
  { minutes: 4320, label: '3 天后' },
  { minutes: 10080, label: '7 天后' },
];
