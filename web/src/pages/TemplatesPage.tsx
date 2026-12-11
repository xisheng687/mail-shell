import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Plus,
  Search,
  Monitor,
  Smartphone,
  Send,
  Save,
  Trash2,
  ArrowLeft,
  Sparkles,
  Code2,
  Eye,
  FileCode2,
  Languages,
  X,
  Braces,
} from 'lucide-react';
import type {
  EmailCategory,
  Site,
  TemplatePreviewResponse,
  TemplateStatus,
  TemplateVariantsMap,
  TemplateWithStats,
} from '@shared/types';
import type { MailShellApi } from '../lib/api';
import {
  CURRENCY_PRESETS,
  EMAIL_CATEGORY_META,
  extractVariables,
  formatDateTime,
  formatPercent,
  interpolatePreview,
  LOCALE_PRESETS,
  TEMPLATE_STATUS_META,
} from '../lib/format';
import { useToast } from '../components/Toast';
import { useI18n } from '../i18n';

interface TemplatesPageProps {
  api: MailShellApi;
  sites: Site[];
  selectedSiteId: string;
  refreshKey: number;
  createSignal: number;
  onDataChanged: () => void;
}

const STARTER_HTML = `<!doctype html>
<html>
  <body style="margin:0;padding:32px 16px;background:#f5f6f7;font-family:-apple-system,BlinkMacSystemFont,'Helvetica Neue','PingFang SC',sans-serif;color:#1f2329;">
    <div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #dee0e3;border-radius:10px;padding:32px;">
      <div style="font-size:12px;font-weight:600;color:#336df4;letter-spacing:0.04em;text-transform:uppercase;margin-bottom:8px;">MailShell Notification</div>
      <h1 style="margin:0 0 12px;font-size:22px;line-height:1.35;color:#1f2329;">你好 {{name}}，欢迎加入！</h1>
      <p style="margin:0 0 20px;font-size:15px;line-height:1.65;color:#51565d;">
        感谢你的注册。点击下方按钮即可快速进入控制台并完成首次配置。
      </p>
      <a href="{{cta_url}}" style="display:inline-block;background:#336df4;color:#ffffff;text-decoration:none;font-size:14px;font-weight:500;padding:10px 20px;border-radius:6px;">
        立即开始 →
      </a>
      <hr style="border:0;border-top:1px solid #eff0f1;margin:28px 0 16px;" />
      <p style="margin:0;font-size:12px;color:#8f959e;">
        如果按钮无法点击，请复制链接打开：{{cta_url}}
      </p>
    </div>
  </body>
</html>`;

const SAMPLE_INVOICE_VARS = {
  name: 'Alex Chen',
  invoice_id: 'INV-2026-8801',
  order_no: 'INV-2026-8801',
  amount_minor: 2990,
  currency: 'USD',
  billing_address: '100 Market St, San Francisco, CA',
  invoice_url: 'https://example.com/invoice/INV-2026-8801',
  cta_url: 'https://example.com/invoice/INV-2026-8801',
  items: [
    {
      name: 'Pro 年度订阅',
      title: 'Pro 年度订阅',
      qty: 1,
      amount_minor: 2490,
      amount_display: '$24.90',
    },
    {
      name: 'AI 扩展包',
      title: 'AI 扩展包',
      qty: 1,
      amount_minor: 500,
      amount_display: '$5.00',
    },
  ],
};

export function TemplatesPage({
  api,
  sites,
  selectedSiteId,
  refreshKey,
  createSignal,
  onDataChanged,
}: TemplatesPageProps) {
  const toast = useToast();
  const { t } = useI18n();
  const [templates, setTemplates] = useState<TemplateWithStats[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | TemplateStatus>('all');
  const [categoryFilter, setCategoryFilter] = useState<'all' | EmailCategory>('all');

  // Editor state
  const [editing, setEditing] = useState<TemplateWithStats | 'new' | null>(null);
  const [siteId, setSiteId] = useState('');
  const [name, setName] = useState('');
  const [keySlug, setKeySlug] = useState('');
  const [subject, setSubject] = useState('');
  const [htmlBody, setHtmlBody] = useState('');
  const [variants, setVariants] = useState<TemplateVariantsMap>({});
  const [category, setCategory] = useState<EmailCategory>('marketing');
  const [baseLocale, setBaseLocale] = useState<string>('en');
  const [activeLocale, setActiveLocale] = useState<string>('default');
  const [addLocaleOpen, setAddLocaleOpen] = useState(false);
  const [customLocale, setCustomLocale] = useState('');
  const [status, setStatus] = useState<TemplateStatus>('published');
  const [previewVars, setPreviewVars] = useState<Record<string, string>>({});
  const [jsonVarsMode, setJsonVarsMode] = useState(false);
  const [jsonVarsText, setJsonVarsText] = useState('');
  const [previewLocale, setPreviewLocale] = useState<string>('');
  const [previewCurrency, setPreviewCurrency] = useState<string>('USD');
  const [serverPreview, setServerPreview] = useState<TemplatePreviewResponse | null>(null);
  const previewSeqRef = useRef(0);
  const [viewport, setViewport] = useState<'desktop' | 'mobile'>('desktop');
  const [saving, setSaving] = useState(false);

  // Test email state
  const [testEmail, setTestEmail] = useState('test@example.com');
  const [sendingTest, setSendingTest] = useState(false);
  const [lastTestResult, setLastTestResult] = useState<{
    ok: boolean;
    provider: string;
    logId?: string;
    note?: string;
    error?: string;
  } | null>(null);

  const siteMap = useMemo(() => {
    const map = new Map<string, Site>();
    sites.forEach((s) => map.set(s.id, s));
    return map;
  }, [sites]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.listTemplates(selectedSiteId || undefined);
      setTemplates(res.templates);
    } catch (err) {
      toast(err instanceof Error ? err.message : '加载模板失败', 'error');
    } finally {
      setLoading(false);
    }
  }, [api, selectedSiteId, toast]);

  useEffect(() => {
    load();
  }, [load, refreshKey]);

  const openCreate = useCallback(() => {
    const defaultSite = selectedSiteId || sites[0]?.id || '';
    setEditing('new');
    setSiteId(defaultSite);
    setName('新欢迎邮件');
    setKeySlug(`custom_tpl_${Date.now().toString().slice(-4)}`);
    setSubject('欢迎加入，{{name}}！');
    setHtmlBody(STARTER_HTML);
    setVariants({});
    setCategory('marketing');
    setBaseLocale('zh-Hans');
    setActiveLocale('default');
    setPreviewLocale('');
    setPreviewCurrency('USD');
    setStatus('published');
    const defaults = {
      name: 'Alex Chen',
      cta_url: 'https://example.com/start',
    };
    setPreviewVars(defaults);
    setJsonVarsText(JSON.stringify(defaults, null, 2));
    setJsonVarsMode(false);
    setServerPreview(null);
  }, [selectedSiteId, sites]);

  useEffect(() => {
    if (createSignal > 0) {
      openCreate();
    }
  }, [createSignal, openCreate]);

  const openEdit = (tpl: TemplateWithStats) => {
    setEditing(tpl);
    setSiteId(tpl.site_id);
    setName(tpl.name);
    setKeySlug(tpl.key);
    setSubject(tpl.subject);
    setHtmlBody(tpl.html_body);
    setVariants(tpl.variants ? { ...tpl.variants } : {});
    setCategory(tpl.category || 'marketing');
    setBaseLocale(tpl.base_locale || 'en');
    setActiveLocale('default');
    setPreviewLocale('');
    setPreviewCurrency('USD');
    setAddLocaleOpen(false);
    setStatus(tpl.status);
    setServerPreview(null);

    const hasBlocks =
      tpl.html_body.includes('{{#each') ||
      tpl.html_body.includes('{{formatMoney') ||
      tpl.html_body.includes('{{#if');

    const detected = extractVariables(`${tpl.subject}\n${tpl.html_body}`);
    const mergedVars = Array.from(new Set([...(tpl.variables || []), ...detected]));
    const defaults: Record<string, string> = {};
    mergedVars.forEach((v) => {
      if (v === 'name' || v === 'user_name') defaults[v] = 'Alex Chen';
      else if (v.includes('url') || v.includes('link')) defaults[v] = 'https://example.com/action';
      else if (v.includes('workspace') || v.includes('project')) defaults[v] = 'Acme Workspace';
      else if (v.includes('plan')) defaults[v] = 'Pro Annual';
      else if (v.includes('code') || v.includes('otp')) defaults[v] = '482910';
      else if (v.includes('amount')) defaults[v] = '$29.00';
      else defaults[v] = `示例_${v}`;
    });
    setPreviewVars(defaults);
    if (hasBlocks) {
      setJsonVarsMode(true);
      setJsonVarsText(JSON.stringify({ ...defaults, ...SAMPLE_INVOICE_VARS }, null, 2));
    } else {
      setJsonVarsMode(false);
      setJsonVarsText(JSON.stringify(defaults, null, 2));
    }
  };

  // Active locale's subject & html
  const currentSubject =
    activeLocale === 'default' ? subject : (variants[activeLocale]?.subject ?? '');
  const currentHtml =
    activeLocale === 'default' ? htmlBody : (variants[activeLocale]?.html_body ?? '');

  const updateCurrentSubject = (val: string) => {
    if (activeLocale === 'default') {
      setSubject(val);
    } else {
      setVariants((prev) => ({
        ...prev,
        [activeLocale]: {
          subject: val,
          html_body: prev[activeLocale]?.html_body ?? htmlBody,
          text_body: prev[activeLocale]?.text_body,
        },
      }));
    }
  };

  const updateCurrentHtml = (val: string) => {
    if (activeLocale === 'default') {
      setHtmlBody(val);
    } else {
      setVariants((prev) => ({
        ...prev,
        [activeLocale]: {
          subject: prev[activeLocale]?.subject ?? subject,
          html_body: val,
          text_body: prev[activeLocale]?.text_body,
        },
      }));
    }
  };

  const handleAddLocale = (code: string) => {
    const clean = code.trim();
    if (!clean || clean === 'default') return;
    if (!variants[clean]) {
      setVariants((prev) => ({
        ...prev,
        [clean]: {
          subject,
          html_body: htmlBody,
        },
      }));
    }
    setActiveLocale(clean);
    setAddLocaleOpen(false);
    setCustomLocale('');
  };

  const handleRemoveLocale = (code: string) => {
    setVariants((prev) => {
      const next = { ...prev };
      delete next[code];
      return next;
    });
    if (activeLocale === code) setActiveLocale('default');
  };

  const detectedVars = useMemo(() => {
    const allText = [
      subject,
      htmlBody,
      ...Object.values(variants).map((v) => `${v.subject}\n${v.html_body}`),
    ].join('\n');
    return extractVariables(allText);
  }, [subject, htmlBody, variants]);

  const effectivePreviewVars = useMemo<Record<string, unknown>>(() => {
    if (jsonVarsMode) {
      try {
        const parsed = JSON.parse(jsonVarsText);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          return parsed as Record<string, unknown>;
        }
      } catch {
        // fallback to simple vars while editing JSON
      }
    }
    return previewVars;
  }, [jsonVarsMode, jsonVarsText, previewVars]);

  // Debounced server-side live preview (supports locale fallback chain, RTL, {{#if}}, {{#each}}, {{formatMoney}})
  useEffect(() => {
    if (editing === null) return;
    const effectiveLocale =
      previewLocale.trim() || (activeLocale !== 'default' ? activeLocale : baseLocale || 'en');
    const reqSeq = ++previewSeqRef.current;
    const timer = window.setTimeout(async () => {
      try {
        const res = await api.previewTemplate({
          subject,
          html_body: htmlBody,
          variants,
          base_locale: baseLocale || null,
          locale: effectiveLocale,
          currency: previewCurrency || 'USD',
          vars: effectivePreviewVars,
        });
        if (previewSeqRef.current === reqSeq) {
          setServerPreview(res);
        }
      } catch {
        if (previewSeqRef.current === reqSeq) {
          setServerPreview(null);
        }
      }
    }, 240);
    return () => window.clearTimeout(timer);
  }, [
    editing,
    api,
    subject,
    htmlBody,
    variants,
    baseLocale,
    activeLocale,
    previewLocale,
    previewCurrency,
    effectivePreviewVars,
  ]);

  const fallbackSubject = useMemo(
    () => interpolatePreview(currentSubject, previewVars),
    [currentSubject, previewVars],
  );

  const fallbackHtml = useMemo(
    () => interpolatePreview(currentHtml, previewVars, true),
    [currentHtml, previewVars],
  );

  const renderedSubject = serverPreview ? serverPreview.subject : fallbackSubject;
  const renderedHtml = serverPreview ? serverPreview.html : fallbackHtml;

  const handleSave = async () => {
    if (!siteId) {
      toast('请先选择所属站点', 'error');
      return;
    }
    if (!name.trim() || !keySlug.trim() || !subject.trim()) {
      toast('模板名称、Key 和默认邮件主题不能为空', 'error');
      return;
    }
    setSaving(true);
    try {
      if (editing === 'new') {
        const res = await api.createTemplate({
          site_id: siteId,
          key: keySlug.trim(),
          name: name.trim(),
          subject: subject.trim(),
          html_body: htmlBody,
          variables: detectedVars,
          variants,
          category,
          base_locale: baseLocale || null,
          status,
        });
        setEditing({
          ...res.template,
          sent_count: 0,
          pending_count: 0,
          open_rate: 0,
          rule_count: 0,
        });
        toast('模板已创建', 'success');
      } else if (editing) {
        const res = await api.updateTemplate(editing.id, {
          key: keySlug.trim(),
          name: name.trim(),
          subject: subject.trim(),
          html_body: htmlBody,
          variables: detectedVars,
          variants,
          category,
          base_locale: baseLocale || null,
          status,
        });
        setEditing({
          ...editing,
          ...res.template,
        });
        toast('模板及多语言变体已保存', 'success');
      }
      await load();
      onDataChanged();
    } catch (err) {
      toast(err instanceof Error ? err.message : '保存模板失败', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (tpl: TemplateWithStats) => {
    if (!window.confirm(`确定删除模板「${tpl.name}」吗？`)) return;
    try {
      await api.deleteTemplate(tpl.id);
      toast('模板已删除', 'success');
      if (editing && editing !== 'new' && editing.id === tpl.id) {
        setEditing(null);
      }
      await load();
      onDataChanged();
    } catch (err) {
      toast(err instanceof Error ? err.message : '删除失败', 'error');
    }
  };

  const handleSendTest = async () => {
    if (!editing || editing === 'new') {
      toast('请先保存模板后再发送测试邮件', 'info');
      return;
    }
    if (!testEmail.trim()) {
      toast('请输入测试收件邮箱', 'error');
      return;
    }
    setSendingTest(true);
    setLastTestResult(null);
    try {
      const targetLocale =
        previewLocale.trim() || (activeLocale === 'default' ? undefined : activeLocale);
      const flatVars: Record<string, string> = {};
      Object.entries(effectivePreviewVars).forEach(([k, v]) => {
        if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
          flatVars[k] = String(v);
        }
      });
      const res = await api.sendTestEmail(editing.id, {
        recipient_email: testEmail.trim(),
        vars: flatVars,
        locale: targetLocale,
      });
      const prov = res.log.provider_type || 'mock';
      setLastTestResult({
        ok: true,
        provider: prov,
        logId: res.log.id,
        note: res.provider_note,
      });
      toast(
        `测试邮件已通过 ${prov.toUpperCase()} 发出${res.provider_note ? ` (${res.provider_note})` : ''} · 日志 #${res.log.id.slice(0, 8)}`,
        'success',
      );
      onDataChanged();
    } catch (err) {
      const msg = err instanceof Error ? err.message : '发送测试邮件失败';
      setLastTestResult({ ok: false, provider: siteMap.get(siteId)?.provider_type || 'unknown', error: msg });
      toast(msg, 'error');
    } finally {
      setSendingTest(false);
    }
  };

  const filtered = useMemo(() => {
    return templates.filter((t) => {
      if (statusFilter !== 'all' && t.status !== statusFilter) return false;
      const tplCat = t.category || 'marketing';
      if (categoryFilter !== 'all' && tplCat !== categoryFilter) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        return (
          t.name.toLowerCase().includes(q) ||
          t.key.toLowerCase().includes(q) ||
          t.subject.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [templates, statusFilter, categoryFilter, search]);

  // Split-Pane Visual Template Editor & Live Preview
  if (editing !== null) {
    const isNew = editing === 'new';
    const localeKeys = Object.keys(variants);
    const catMeta = EMAIL_CATEGORY_META[category];

    return (
      <div className="flex flex-col gap-4">
        {/* Editor Top Action Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[var(--ms-divider)]">
          <div className="flex items-center gap-2.5 flex-wrap">
            <button
              type="button"
              className="ms-btn ms-btn-sm"
              onClick={() => setEditing(null)}
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              {t('common.back')}
            </button>
            <span className="text-[15px] font-semibold text-[var(--ms-text-primary)]">
              {isNew ? t('templates.createBtn') : `${t('templates.editorTitle')} · ${editing.name}`}
            </span>
            <span className={`ms-pill ${catMeta.pillClass}`}>{catMeta.shortLabel}</span>
            <span className={`ms-pill ${TEMPLATE_STATUS_META[status].pillClass}`}>
              {TEMPLATE_STATUS_META[status].label}
            </span>
          </div>

          <div className="flex items-center gap-2">
            {!isNew && (
              <button
                type="button"
                className="ms-btn ms-btn-sm ms-btn-danger"
                onClick={() => handleDelete(editing)}
              >
                <Trash2 className="w-3.5 h-3.5" />
                {t('common.delete')}
              </button>
            )}
            <button
              type="button"
              className="ms-btn ms-btn-sm ms-btn-primary"
              onClick={handleSave}
              disabled={saving}
            >
              <Save className="w-3.5 h-3.5" />
              {saving ? t('common.saving') : t('common.save')}
            </button>
          </div>
        </div>

        {/* V1.1/V1.2 Multi-language Variant Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-2 bg-[var(--ms-surface-subpanel)] border border-[var(--ms-border-card)] rounded-[8px] px-3 py-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[12px] text-[var(--ms-text-muted)] inline-flex items-center gap-1 mr-1">
              <Languages className="w-3.5 h-3.5 text-[var(--ms-accent)]" />
              语言版本:
            </span>
            <button
              type="button"
              className="ms-chip !h-7 !text-[12px]"
              aria-pressed={activeLocale === 'default'}
              onClick={() => setActiveLocale('default')}
            >
              默认 ({baseLocale || 'default'})
            </button>
            {localeKeys.map((loc) => (
              <div
                key={loc}
                className={`inline-flex items-center rounded-[6px] border text-[12px] h-7 overflow-hidden ${
                  activeLocale === loc
                    ? 'bg-[var(--ms-info-bg)] border-transparent text-[var(--ms-info-fg)] font-medium'
                    : 'bg-white border-[var(--ms-border-card)] text-[var(--ms-text-primary)]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => setActiveLocale(loc)}
                  className="px-2.5 h-full bg-transparent border-0 cursor-pointer text-inherit"
                >
                  {loc}
                </button>
                <button
                  type="button"
                  onClick={() => handleRemoveLocale(loc)}
                  className="px-1.5 h-full bg-transparent border-0 cursor-pointer text-[var(--ms-text-muted)] hover:text-[#B42B26]"
                  title={`删除 ${loc} 变体`}
                  aria-label={`删除 ${loc}`}
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            ))}

            {/* Add Locale Picker */}
            <div className="relative">
              <button
                type="button"
                className="ms-btn ms-btn-sm !h-7"
                onClick={() => setAddLocaleOpen((v) => !v)}
              >
                <Plus className="w-3 h-3" />
                添加语言
              </button>
              {addLocaleOpen && (
                <div
                  className="absolute left-0 top-full mt-1.5 z-30 w-[240px] bg-white border border-[var(--ms-border-card)] rounded-[8px] p-2 flex flex-col gap-1"
                  style={{ boxShadow: 'var(--shadow-s4)' }}
                >
                  {LOCALE_PRESETS.filter((p) => !variants[p.code]).map((p) => (
                    <button
                      key={p.code}
                      type="button"
                      onClick={() => handleAddLocale(p.code)}
                      className="text-left text-[12px] px-2.5 py-1.5 rounded-[6px] hover:bg-[var(--ms-divider)] bg-transparent border-0 cursor-pointer text-[var(--ms-text-primary)]"
                    >
                      {p.label}
                    </button>
                  ))}
                  <div className="flex items-center gap-1 pt-1.5 mt-1 border-t border-[var(--ms-divider)]">
                    <input
                      className="ms-input !h-7 text-[12px] font-mono"
                      value={customLocale}
                      onChange={(e) => setCustomLocale(e.target.value)}
                      placeholder="自定义如 ko / en-GB"
                    />
                    <button
                      type="button"
                      className="ms-btn ms-btn-sm ms-btn-primary !h-7"
                      onClick={() => handleAddLocale(customLocale)}
                    >
                      加
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>

          <span className="text-[11px] text-[var(--ms-text-placeholder)]">
            按 BCP-47 继承链匹配（如 zh-Hans-MY → zh-Hans → 默认），支持 RTL 自动排版
          </span>
        </div>

        {/* Split Pane */}
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 items-start">
          {/* Left Pane: Metadata + Category + Variables + HTML Code Editor */}
          <div className="ms-panel flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <span className="text-[14px] font-medium text-[var(--ms-text-primary)] inline-flex items-center gap-1.5">
                <Code2 className="w-4 h-4 text-[var(--ms-accent)]" />
                {activeLocale === 'default'
                  ? '模板配置与 HTML 源码 (默认)'
                  : `多语言变体源码 · ${activeLocale}`}
              </span>
              <button
                type="button"
                className="ms-btn ms-btn-sm ms-btn-ghost text-[var(--ms-accent)]"
                onClick={() => updateCurrentHtml(STARTER_HTML)}
                title="载入干净的响应式 HTML 骨架"
              >
                <Sparkles className="w-3.5 h-3.5" />
                套用简洁骨架
              </button>
            </div>

            {activeLocale === 'default' && (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <label className="flex flex-col gap-1">
                    <span className="text-[12px] text-[var(--ms-text-muted)]">所属站点</span>
                    <select
                      className="ms-select"
                      value={siteId}
                      onChange={(e) => setSiteId(e.target.value)}
                      disabled={!isNew}
                    >
                      {sites.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name} ({s.slug})
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="flex flex-col gap-1">
                    <span className="text-[12px] text-[var(--ms-text-muted)]">模板名称</span>
                    <input
                      className="ms-input"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="例如：新用户欢迎邮件"
                    />
                  </label>

                  <label className="flex flex-col gap-1">
                    <span className="text-[12px] text-[var(--ms-text-muted)]">模板 Key (唯一标识)</span>
                    <input
                      className="ms-input font-mono text-[12px]"
                      value={keySlug}
                      onChange={(e) => setKeySlug(e.target.value)}
                      placeholder="welcome_email"
                    />
                  </label>
                </div>

                {/* V1.2 Category & Base Locale */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <label className="flex flex-col gap-1 sm:col-span-2">
                    <span className="text-[12px] text-[var(--ms-text-muted)]">邮件类别 (Category)</span>
                    <select
                      className="ms-select"
                      value={category}
                      onChange={(e) => setCategory(e.target.value as EmailCategory)}
                    >
                      <option value="marketing">{EMAIL_CATEGORY_META.marketing.label}</option>
                      <option value="transactional">
                        {EMAIL_CATEGORY_META.transactional.label}
                      </option>
                    </select>
                    <span className="text-[11px] text-[var(--ms-text-placeholder)]">{catMeta.policyHint}</span>
                  </label>

                  <label className="flex flex-col gap-1">
                    <span className="text-[12px] text-[var(--ms-text-muted)]">默认语言 (base_locale)</span>
                    <input
                      className="ms-input font-mono text-[12px]"
                      value={baseLocale}
                      onChange={(e) => setBaseLocale(e.target.value)}
                      placeholder="en / zh-TW"
                    />
                  </label>
                </div>
              </>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <label className="flex flex-col gap-1 sm:col-span-3">
                <span className="text-[12px] text-[var(--ms-text-muted)]">
                  邮件主题 Subject（支持 {'{{变量}}'} 与 {'{{formatMoney amount_minor currency}}'}）
                </span>
                <input
                  className="ms-input"
                  value={currentSubject}
                  onChange={(e) => updateCurrentSubject(e.target.value)}
                  placeholder="欢迎加入，{{name}}！"
                />
              </label>

              <label className="flex flex-col gap-1">
                <span className="text-[12px] text-[var(--ms-text-muted)]">发布状态</span>
                <select
                  className="ms-select"
                  value={status}
                  onChange={(e) => setStatus(e.target.value as TemplateStatus)}
                >
                  <option value="published">已发布</option>
                  <option value="draft">草稿</option>
                </select>
              </label>
            </div>

            {/* Variables & JSON Sample Data */}
            <div className="bg-[var(--ms-surface-subpanel)] rounded-[6px] p-3 border border-[var(--ms-border-card)]">
              <div className="flex items-center justify-between mb-2">
                <span className="text-[12px] font-medium text-[var(--ms-text-primary)]">
                  预览变量数据（支持 {'{{#if}}'}、{'{{#each}}'}、{'{{formatMoney}}'}）
                </span>
                <button
                  type="button"
                  onClick={() => {
                    if (!jsonVarsMode) {
                      setJsonVarsText(JSON.stringify(effectivePreviewVars, null, 2));
                    }
                    setJsonVarsMode((v) => !v);
                  }}
                  className="text-[11px] text-[var(--ms-accent)] hover:text-[var(--ms-accent-hover)] inline-flex items-center gap-1 bg-transparent border-0 cursor-pointer p-0"
                >
                  <Braces className="w-3 h-3" />
                  {jsonVarsMode ? '切回表单模式' : '切换 JSON 样本模式'}
                </button>
              </div>

              {jsonVarsMode ? (
                <textarea
                  className="ms-textarea font-mono text-[11px] min-h-[110px]"
                  value={jsonVarsText}
                  onChange={(e) => setJsonVarsText(e.target.value)}
                  spellCheck={false}
                  placeholder='{ "name": "Alice", "amount_minor": 2990, "currency": "USD", "items": [] }'
                />
              ) : detectedVars.length === 0 ? (
                <div className="text-[12px] text-[var(--ms-text-placeholder)]">
                  在主题或 HTML 中写入 <code className="text-[var(--ms-accent)]">{'{{name}}'}</code> 即可自动识别并实时替换预览
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {detectedVars.map((v) => (
                    <div key={v} className="flex items-center gap-1.5">
                      <code className="text-[11px] px-1.5 py-1 rounded bg-[var(--ms-info-bg)] text-[var(--ms-info-fg)] shrink-0">
                        {`{{${v}}}`}
                      </code>
                      <input
                        className="ms-input !h-7 text-[12px]"
                        value={previewVars[v] ?? ''}
                        onChange={(e) =>
                          setPreviewVars((prev) => ({ ...prev, [v]: e.target.value }))
                        }
                        placeholder={`输入 ${v} 预览值`}
                      />
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* HTML Editor */}
            <label className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[12px] text-[var(--ms-text-muted)]">
                  HTML 正文（可直接粘贴 AI 生成的完整邮件 HTML）
                </span>
                <span className="text-[11px] text-[var(--ms-text-placeholder)]">
                  {category === 'transactional'
                    ? '交易类默认不注入追踪像素'
                    : '营销类自动注入追踪像素与退订头'}
                </span>
              </div>
              <textarea
                className="ms-textarea font-mono text-[12px] leading-[1.6] min-h-[300px]"
                value={currentHtml}
                onChange={(e) => updateCurrentHtml(e.target.value)}
                spellCheck={false}
                placeholder="粘贴或编写 HTML 邮件内容..."
              />
            </label>
          </div>

          {/* Right Pane: Real-time Server-Rendered Sandboxed Preview + Test Send */}
          <div className="ms-panel flex flex-col gap-3 sticky top-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-[14px] font-medium text-[var(--ms-text-primary)] inline-flex items-center gap-1.5">
                  <Eye className="w-4 h-4 text-[var(--ms-accent)]" />
                  {t('templates.previewTitle')}
                </span>
                {serverPreview && (
                  <>
                    <span className="ms-pill ms-pill-acc">
                      {t('templates.matchedLocale')}: {serverPreview.matched_locale}
                    </span>
                    <span
                      className={`ms-pill ${
                        serverPreview.dir === 'rtl' ? 'ms-pill-warn' : ''
                      }`}
                    >
                      {serverPreview.dir.toUpperCase()}
                    </span>
                  </>
                )}
              </div>
              <div className="ms-seg">
                <button
                  type="button"
                  aria-pressed={viewport === 'desktop'}
                  onClick={() => setViewport('desktop')}
                >
                  <Monitor className="w-3.5 h-3.5" />
                  {t('templates.desktopPreview')}
                </button>
                <button
                  type="button"
                  aria-pressed={viewport === 'mobile'}
                  onClick={() => setViewport('mobile')}
                >
                  <Smartphone className="w-3.5 h-3.5" />
                  {t('templates.mobilePreview')}
                </button>
              </div>
            </div>

            {/* Preview Locale & Currency Simulator Bar */}
            <div className="grid grid-cols-2 gap-2">
              <label className="flex items-center gap-1.5 text-[12px] text-[var(--ms-text-muted)]">
                <span className="shrink-0">模拟语言:</span>
                <input
                  list="ms-preview-locales"
                  className="ms-input !h-7 font-mono text-[12px]"
                  value={previewLocale}
                  onChange={(e) => setPreviewLocale(e.target.value)}
                  placeholder={activeLocale === 'default' ? baseLocale || 'en' : activeLocale}
                />
                <datalist id="ms-preview-locales">
                  {LOCALE_PRESETS.map((l) => (
                    <option key={l.code} value={l.code} />
                  ))}
                </datalist>
              </label>
              <label className="flex items-center gap-1.5 text-[12px] text-[var(--ms-text-muted)]">
                <span className="shrink-0">货币格式:</span>
                <select
                  className="ms-select !h-7 text-[12px]"
                  value={previewCurrency}
                  onChange={(e) => setPreviewCurrency(e.target.value)}
                >
                  {CURRENCY_PRESETS.map((cur) => (
                    <option key={cur} value={cur}>
                      {cur}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {/* Rendered Subject Header */}
            <div className="rounded-[6px] border border-[var(--ms-border-card)] bg-[var(--ms-surface-subpanel)] px-3 py-2 text-[12px]">
              <div className="flex items-center gap-2 text-[var(--ms-text-muted)]">
                <span className="shrink-0">主题:</span>
                <span className="font-medium text-[var(--ms-text-primary)] truncate">
                  {renderedSubject || '（未填写主题）'}
                </span>
              </div>
              <div className="flex items-center gap-2 text-[var(--ms-text-placeholder)] mt-0.5">
                <span className="shrink-0">发件人:</span>
                <span className="truncate">
                  {siteMap.get(siteId)?.from_name || 'MailShell'} &lt;
                  {siteMap.get(siteId)?.from_email || 'hello@example.com'}&gt;
                </span>
              </div>
            </div>

            {/* Strict Sandboxed Iframe Live Preview */}
            <div className="bg-[#EFF0F1] rounded-[8px] border border-[var(--ms-border-card)] p-3 flex justify-center overflow-hidden">
              <iframe
                title="邮件模板实时预览"
                sandbox=""
                srcDoc={renderedHtml}
                className="bg-white rounded-[6px] border border-[var(--ms-border-card)] transition-all duration-200"
                style={{
                  width: viewport === 'mobile' ? '375px' : '100%',
                  height: '440px',
                }}
              />
            </div>

            {/* Send Test Email Bar */}
            <div className="flex flex-col gap-2 pt-2 border-t border-[var(--ms-divider)]">
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="email"
                  className="ms-input flex-1 min-w-[180px]"
                  value={testEmail}
                  onChange={(e) => setTestEmail(e.target.value)}
                  placeholder={t('templates.testSendPlaceholder')}
                />
                <button
                  type="button"
                  className="ms-btn ms-btn-primary"
                  onClick={handleSendTest}
                  disabled={sendingTest || isNew}
                >
                  <Send className="w-3.5 h-3.5" />
                  {sendingTest ? t('common.saving') : t('templates.testSendBtn')}
                </button>
              </div>
              {lastTestResult && (
                <div
                  className={`text-[12px] px-3 py-2 rounded-[6px] border ${
                    lastTestResult.ok
                      ? lastTestResult.provider === 'mock'
                        ? 'bg-[#FEEAD2]/50 border-[#FF8800]/30 text-[#A35A00]'
                        : 'bg-[#D9F5D6]/60 border-[#2EA121]/30 text-[#1F7A14]'
                      : 'bg-[#FDE2E2]/60 border-[#F54A45]/30 text-[#B42B26]'
                  }`}
                >
                  {lastTestResult.ok ? (
                    <span>
                      <strong>{lastTestResult.provider === 'mock' ? '本地 Mock 模拟发送' : `真实通道 (${lastTestResult.provider}) 已发出`}</strong>
                      {lastTestResult.logId && <> · Log: <code>{lastTestResult.logId}</code></>}
                      {lastTestResult.note && <> · {lastTestResult.note}</>}
                    </span>
                  ) : (
                    <span>
                      <strong>发送失败 ({lastTestResult.provider})：</strong>
                      {lastTestResult.error}
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Templates List / Grid View
  return (
    <div className="flex flex-col gap-4">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative w-[240px]">
            <Search
              className="w-4 h-4 text-[var(--ms-text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              strokeWidth={1.75}
            />
            <input
              className="ms-input ms-pill-control !pl-9"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t('templates.searchPlaceholder')}
            />
          </div>
          <div className="ms-seg" role="group" aria-label={t('templates.fieldCategory')}>
            {(['all', 'transactional', 'marketing'] as const).map((cat) => (
              <button
                key={cat}
                type="button"
                aria-pressed={categoryFilter === cat}
                onClick={() => setCategoryFilter(cat)}
              >
                {cat === 'all'
                  ? t('templates.categoryAll')
                  : cat === 'transactional'
                    ? t('templates.categoryTransactional')
                    : t('templates.categoryMarketing')}
              </button>
            ))}
          </div>
          <div className="ms-seg" role="group" aria-label={t('common.status')}>
            {(['all', 'published', 'draft'] as const).map((st) => (
              <button
                key={st}
                type="button"
                aria-pressed={statusFilter === st}
                onClick={() => setStatusFilter(st)}
              >
                {st === 'all'
                  ? t('common.all')
                  : st === 'published'
                    ? t('common.published')
                    : t('common.draft')}
              </button>
            ))}
          </div>
        </div>

        <button type="button" className="ms-btn ms-btn-primary" onClick={openCreate}>
          <Plus className="w-4 h-4" strokeWidth={2} />
          {t('templates.createBtn')}
        </button>
      </div>

      {/* Template Grid */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {[1, 2, 3].map((i) => (
            <div key={i} className="ms-panel h-[196px] animate-pulse bg-[var(--ms-surface-subpanel)]" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="ms-panel py-12 flex flex-col items-center justify-center text-center gap-2">
          <FileCode2 className="w-8 h-8 text-[#BBBFC4]" />
          <div className="text-[14px] font-medium text-[var(--ms-text-primary)]">暂无匹配的邮件模板</div>
          <div className="text-[12px] text-[var(--ms-text-muted)]">
            创建一个新模板，或粘贴 AI 生成的 HTML 直接可视化预览
          </div>
          <button type="button" className="ms-btn ms-btn-primary mt-2" onClick={openCreate}>
            <Plus className="w-4 h-4" />
            新建模板
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filtered.map((tpl) => {
            const site = siteMap.get(tpl.site_id);
            const st = TEMPLATE_STATUS_META[tpl.status] || TEMPLATE_STATUS_META.published;
            const cat = EMAIL_CATEGORY_META[tpl.category || 'marketing'];
            const localeList = tpl.variants ? Object.keys(tpl.variants) : [];

            return (
              <div
                key={tpl.id}
                onClick={() => openEdit(tpl)}
                className="ms-panel ms-kpi-clickable cursor-pointer flex flex-col justify-between gap-3 group"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="text-[15px] font-medium text-[var(--ms-text-primary)] group-hover:text-[var(--ms-accent)] transition-colors truncate m-0">
                        {tpl.name}
                      </h3>
                      <code className="text-[11px] text-[var(--ms-text-muted)]">{tpl.key}</code>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <span className={`ms-pill ${cat.pillClass}`}>{cat.shortLabel}</span>
                      <span className={`ms-pill ${st.pillClass}`}>{st.label}</span>
                    </div>
                  </div>

                  <p className="text-[13px] text-[#51565D] mt-2 mb-0 line-clamp-2">
                    {tpl.subject}
                  </p>

                  {/* Inline Performance & Rule Stats Bar */}
                  <div className="flex flex-wrap items-center gap-1.5 mt-3 text-[11px]">
                    <span className="ms-pill">已发 {tpl.sent_count ?? 0}</span>
                    <span
                      className={`ms-pill ${(tpl.pending_count ?? 0) > 0 ? 'ms-pill-warn' : ''}`}
                    >
                      待发 {tpl.pending_count ?? 0}
                    </span>
                    <span className="ms-pill ms-pill-good">
                      打开率 {formatPercent(tpl.open_rate ?? 0)}
                    </span>
                    <span className="ms-pill ms-pill-acc">规则 {tpl.rule_count ?? 0}</span>
                  </div>

                  {/* Multi-language Variant Pills */}
                  {localeList.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1 mt-2">
                      <Languages className="w-3 h-3 text-[var(--ms-text-muted)]" />
                      {localeList.map((loc) => (
                        <span
                          key={loc}
                          className="text-[11px] px-1.5 py-0 rounded bg-[#EFE6FE] text-[#7F3BF5] font-mono"
                        >
                          {loc}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-between pt-2.5 border-t border-[var(--ms-divider)] text-[12px] text-[var(--ms-text-placeholder)]">
                  <span className="ms-pill">{site?.name || tpl.site_id}</span>
                  <span>更新于 {formatDateTime(tpl.updated_at)}</span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
