import { useEffect, useMemo, useState } from 'react';
import {
  Plus,
  Cloud,
  Check,
  Copy,
  KeyRound,
  RefreshCw,
  Save,
  Trash2,
  Code,
  ExternalLink,
  Layers,
} from 'lucide-react';
import type {
  CloudflareProviderConfig,
  ProviderConfig,
  ProviderType,
  ResendProviderConfig,
  Site,
  SmtpProviderConfig,
  WebhookProviderConfig,
} from '@shared/types';
import type { MailShellApi } from '../lib/api';
import {
  minutesToTimeStr,
  PROVIDER_META,
  TIMEZONE_PRESETS,
  timeStrToMinutes,
} from '../lib/format';
import { Modal } from '../components/Drawer';
import { useToast } from '../components/Toast';
import { useI18n } from '../i18n';
import { Badge, Button, SegmentedControl, SelectableCard, SubPanel } from '../ui';

interface SitesProvidersPageProps {
  api: MailShellApi;
  sites: Site[];
  selectedSiteId: string;
  onDataChanged: () => void;
}

const PROVIDER_ORDER: ProviderType[] = ['cloudflare', 'resend', 'webhook', 'smtp', 'mock'];

export function SitesProvidersPage({
  api,
  sites,
  selectedSiteId,
  onDataChanged,
}: SitesProvidersPageProps) {
  const toast = useToast();
  const { t } = useI18n();
  const [activeId, setActiveId] = useState<string>('');

  // Editable fields for active site
  const [name, setName] = useState('');
  const [domain, setDomain] = useState('');
  const [fromName, setFromName] = useState('');
  const [fromEmail, setFromEmail] = useState('');
  const [providerType, setProviderType] = useState<ProviderType>('cloudflare');
  const [cfg, setCfg] = useState<Record<string, unknown>>({});
  const [defaultTimezone, setDefaultTimezone] = useState('UTC');
  const [quietStart, setQuietStart] = useState('22:00');
  const [quietEnd, setQuietEnd] = useState('08:00');
  const [maxPer24h, setMaxPer24h] = useState<number>(0);
  const [maxPer7d, setMaxPer7d] = useState<number>(0);
  const [marketingPostal, setMarketingPostal] = useState('');
  const [dataHookUrl, setDataHookUrl] = useState('');
  const [dataHookSecret, setDataHookSecret] = useState('');
  const [outboundWebhookUrl, setOutboundWebhookUrl] = useState('');
  const [outboundWebhookSecret, setOutboundWebhookSecret] = useState('');
  const [saving, setSaving] = useState(false);
  const [rotating, setRotating] = useState(false);

  // Copy state
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [snippetTab, setSnippetTab] = useState<'api' | 'iframe' | 'react'>('api');

  // Create site modal
  const [createOpen, setCreateOpen] = useState(false);
  const [newSlug, setNewSlug] = useState('');
  const [newName, setNewName] = useState('');
  const [newDomain, setNewDomain] = useState('');
  const [newFromName, setNewFromName] = useState('');
  const [newFromEmail, setNewFromEmail] = useState('');
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    if (selectedSiteId && sites.some((s) => s.id === selectedSiteId)) {
      setActiveId(selectedSiteId);
    }
  }, [selectedSiteId, sites]);

  useEffect(() => {
    if (!activeId && sites.length > 0) {
      setActiveId(sites[0].id);
    } else if (activeId && sites.length > 0 && !sites.some((s) => s.id === activeId)) {
      setActiveId(sites[0].id);
    }
  }, [sites, activeId]);

  const activeSite = useMemo(
    () => sites.find((s) => s.id === activeId) || sites[0] || null,
    [sites, activeId],
  );

  useEffect(() => {
    if (!activeSite) return;
    setName(activeSite.name);
    setDomain(activeSite.domain);
    setFromName(activeSite.from_name);
    setFromEmail(activeSite.from_email);
    setProviderType(activeSite.provider_type);
    setCfg({ ...(activeSite.provider_config as Record<string, unknown>) });
    setDefaultTimezone(activeSite.default_timezone || 'UTC');
    setQuietStart(minutesToTimeStr(activeSite.quiet_hours_start, '22:00'));
    setQuietEnd(minutesToTimeStr(activeSite.quiet_hours_end, '08:00'));
    setMaxPer24h(activeSite.max_marketing_per_24h ?? 0);
    setMaxPer7d(activeSite.max_marketing_per_7d ?? 0);
    setMarketingPostal(activeSite.marketing_postal_address || '');
    setDataHookUrl(activeSite.data_hook_url || '');
    setDataHookSecret('');
    setOutboundWebhookUrl(activeSite.outbound_webhook_url || '');
    setOutboundWebhookSecret('');
  }, [activeSite]);

  const origin =
    typeof window !== 'undefined'
      ? api.baseUrl || window.location.origin
      : 'https://mailshell.your-domain.workers.dev';

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      toast('已复制到剪贴板', 'success');
      window.setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      toast('复制失败，请手动选中复制', 'error');
    }
  };

  const handleSave = async () => {
    if (!activeSite) return;
    setSaving(true);
    try {
      // Strip redacted placeholder values so saving doesn't overwrite real secrets on backend
      const cleanCfg: Record<string, unknown> = { ...cfg };
      for (const secretField of ['apiToken', 'apiKey', 'secret', 'password']) {
        const val = cleanCfg[secretField];
        if (typeof val === 'string' && (val.includes('••') || val.includes('***') || val.trim() === '')) {
          delete cleanCfg[secretField];
        }
      }
      await api.updateSite(activeSite.id, {
        name: name.trim(),
        domain: domain.trim(),
        from_name: fromName.trim(),
        from_email: fromEmail.trim(),
        provider_type: providerType,
        provider_config: cleanCfg as ProviderConfig,
        default_timezone: defaultTimezone.trim() || null,
        quiet_hours_start: timeStrToMinutes(quietStart, 1320),
        quiet_hours_end: timeStrToMinutes(quietEnd, 480),
        max_marketing_per_24h: Math.max(0, Number(maxPer24h) || 0),
        max_marketing_per_7d: Math.max(0, Number(maxPer7d) || 0),
        marketing_postal_address: marketingPostal.trim() || null,
        data_hook_url: dataHookUrl.trim() || null,
        ...(dataHookSecret.trim() ? { data_hook_secret: dataHookSecret.trim() } : {}),
        outbound_webhook_url: outboundWebhookUrl.trim() || null,
        ...(outboundWebhookSecret.trim()
          ? { outbound_webhook_secret: outboundWebhookSecret.trim() }
          : {}),
      });
      toast(`已保存「${name.trim()}」的发件通道与全球化策略配置`, 'success');
      onDataChanged();
    } catch (err) {
      toast(err instanceof Error ? err.message : '保存站点配置失败', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleRotateKey = async () => {
    if (!activeSite) return;
    if (!window.confirm('重置 API Key 后旧密钥将立即失效，确定继续吗？')) return;
    setRotating(true);
    try {
      await api.rotateSiteKey(activeSite.id);
      toast('已生成新的 API Key', 'success');
      onDataChanged();
    } catch (err) {
      toast(err instanceof Error ? err.message : '重置失败', 'error');
    } finally {
      setRotating(false);
    }
  };

  const handleDeleteSite = async () => {
    if (!activeSite) return;
    if (!window.confirm(`确定删除站点「${activeSite.name}」及其下模板和规则吗？`)) return;
    try {
      await api.deleteSite(activeSite.id);
      toast('站点已删除', 'success');
      setActiveId('');
      onDataChanged();
    } catch (err) {
      toast(err instanceof Error ? err.message : '删除站点失败', 'error');
    }
  };

  const handleCreateSite = async () => {
    if (!newSlug.trim() || !newName.trim() || !newFromEmail.trim()) {
      toast('请填写站点标识、名称与发件邮箱', 'error');
      return;
    }
    setCreating(true);
    try {
      const res = await api.createSite({
        slug: newSlug.trim().toLowerCase(),
        name: newName.trim(),
        domain: newDomain.trim() || newFromEmail.split('@')[1] || 'example.com',
        from_name: newFromName.trim() || newName.trim(),
        from_email: newFromEmail.trim(),
        provider_type: 'mock',
        provider_config: {},
      });
      toast(`已添加站点「${res.site.name}」（默认本地 Mock 模式，可随时切换至真实发件通道）`, 'success');
      setCreateOpen(false);
      setNewSlug('');
      setNewName('');
      setNewDomain('');
      setNewFromName('');
      setNewFromEmail('');
      setActiveId(res.site.id);
      onDataChanged();
    } catch (err) {
      toast(err instanceof Error ? err.message : '创建站点失败', 'error');
    } finally {
      setCreating(false);
    }
  };

  const apiSnippet = activeSite
    ? `await fetch("${origin}/api/events", {
  method: "POST",
  headers: { "Content-Type": "application/json", "X-API-Key": "${activeSite.api_key}" },
  body: JSON.stringify({ site: "${activeSite.slug}", event: "user.signup", email: "alice@example.com", vars: { name: "Alice" } })
});`
    : '';

  const iframeSnippet = activeSite
    ? `<iframe src="${origin}/?embed=1&site=${activeSite.slug}" width="100%" height="760" style="border:1px solid #DEE0E3;border-radius:8px;"></iframe>`
    : '';

  const reactSnippet = activeSite
    ? `import { MailShellApp } from '@mailshell/web';

<MailShellApp apiBase="${origin}" siteSlug="${activeSite.slug}" embedded />`
    : '';

  const cfCfg = cfg as Partial<CloudflareProviderConfig>;
  const resendCfg = cfg as Partial<ResendProviderConfig>;
  const webhookCfg = cfg as Partial<WebhookProviderConfig>;
  const smtpCfg = cfg as Partial<SmtpProviderConfig>;

  return (
    <div className="flex flex-col gap-5">
      {/* Site Switcher Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {sites.map((s) => {
            const active = activeSite?.id === s.id;
            const pMeta = PROVIDER_META[s.provider_type] || PROVIDER_META.mock;
            return (
              <SelectableCard
                key={s.id}
                selected={active}
                onClick={() => setActiveId(s.id)}
                className="px-3.5 py-2.5 flex items-center gap-2.5"
              >
                <div>
                  <div
                    className={`text-[13px] font-semibold leading-5 ${
                      active ? 'text-[var(--ms-accent-hover)]' : 'text-[var(--ms-text-primary)]'
                    }`}
                  >
                    {s.name}
                  </div>
                  <div className="text-[11px] text-[var(--ms-text-muted)] font-mono">{s.slug}</div>
                </div>
                <span className={`ms-pill ${pMeta.pillClass}`}>{pMeta.shortLabel}</span>
              </SelectableCard>
            );
          })}
        </div>

        <Button variant="primary" onClick={() => setCreateOpen(true)}>
          <Plus className="w-4 h-4" strokeWidth={2} />
          {t('sites.createBtn')}
        </Button>
      </div>

      {activeSite && (
        <div className="grid grid-cols-1 xl:grid-cols-5 gap-4 items-start">
          {/* Left 3 cols: Site & Provider Configuration */}
          <div className="ms-panel xl:col-span-3 flex flex-col gap-5">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-[var(--ms-divider)]">
              <div>
                <h2 className="text-[15px] font-semibold text-[var(--ms-text-primary)] m-0">
                  {activeSite.name} · 发件身份与通道配置
                </h2>
                <p className="text-[12px] text-[var(--ms-text-muted)] m-0 mt-0.5">
                  BYO-Email 架构：每个站点可独立绑定 Cloudflare Email Sending 或其他发件服务
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  className="ms-btn ms-btn-sm ms-btn-danger"
                  onClick={handleDeleteSite}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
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

            {/* Basic Identity */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="flex flex-col gap-1">
                <span className="text-[12px] text-[var(--ms-text-muted)]">站点名称</span>
                <input
                  className="ms-input"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-[12px] text-[var(--ms-text-muted)]">绑定域名</span>
                <input
                  className="ms-input font-mono text-[12px]"
                  value={domain}
                  onChange={(e) => setDomain(e.target.value)}
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-[12px] text-[var(--ms-text-muted)]">发件人名称 (From Name)</span>
                <input
                  className="ms-input"
                  value={fromName}
                  onChange={(e) => setFromName(e.target.value)}
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-[12px] text-[var(--ms-text-muted)]">发件邮箱 (From Email)</span>
                <input
                  className="ms-input font-mono text-[12px]"
                  value={fromEmail}
                  onChange={(e) => setFromEmail(e.target.value)}
                />
              </label>
            </div>

            {/* Provider Selector Cards */}
            <div className="flex flex-col gap-2">
              <span className="text-[12px] font-medium text-[var(--ms-text-primary)]">选择发件通道 (Provider)</span>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {PROVIDER_ORDER.map((type) => {
                  const meta = PROVIDER_META[type];
                  const selected = providerType === type;
                  return (
                    <SelectableCard
                      key={type}
                      selected={selected}
                      onClick={() => setProviderType(type)}
                      className={`p-3.5 ${type === 'cloudflare' ? 'sm:col-span-2' : ''}`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          {type === 'cloudflare' && (
                            <Cloud
                              className="w-4 h-4 text-[var(--ms-accent)] shrink-0"
                              strokeWidth={1.75}
                            />
                          )}
                          <span className="text-[13px] font-semibold text-[var(--ms-text-primary)]">
                            {meta.label}
                          </span>
                          {meta.recommended && <Badge tone="info">推荐 · 首选</Badge>}
                        </div>
                        {selected && (
                          <Check className="w-4 h-4 text-[var(--ms-accent)]" strokeWidth={2.2} />
                        )}
                      </div>
                      <p className="text-[12px] text-[var(--ms-text-muted)] mt-1 mb-0 leading-5">
                        {meta.description}
                      </p>
                    </SelectableCard>
                  );
                })}
              </div>
            </div>

            {/* Provider-specific fields */}
            <div className="ms-subpanel p-4 flex flex-col gap-3">
              {providerType === 'cloudflare' && (
                <>
                  <div className="text-[13px] font-medium text-[var(--ms-text-primary)]">
                    Cloudflare Email Sending 参数
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <label className="flex flex-col gap-1">
                      <span className="text-[12px] text-[var(--ms-text-muted)]">Account ID</span>
                      <input
                        className="ms-input font-mono text-[12px]"
                        value={cfCfg.accountId || ''}
                        onChange={(e) => setCfg({ ...cfg, accountId: e.target.value })}
                        placeholder="留空则读取 Worker 环境变量 CF_ACCOUNT_ID"
                      />
                    </label>
                    <label className="flex flex-col gap-1">
                      <span className="text-[12px] text-[var(--ms-text-muted)]">API Token</span>
                      <input
                        type="password"
                        className="ms-input font-mono text-[12px]"
                        value={cfCfg.apiToken || ''}
                        onChange={(e) => setCfg({ ...cfg, apiToken: e.target.value })}
                        placeholder="留空则读取 Secret CF_API_TOKEN"
                      />
                    </label>
                  </div>
                  <label className="flex items-center gap-2 text-[12px] text-[#51565D] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={cfCfg.fallbackToMock !== false}
                      onChange={(e) => setCfg({ ...cfg, fallbackToMock: e.target.checked })}
                      className="accent-[var(--ms-accent)]"
                    />
                    本地开发缺少凭证时自动降级为 Mock 投递（确保本地调试零阻塞）
                  </label>
                </>
              )}

              {providerType === 'resend' && (
                <label className="flex flex-col gap-1">
                  <span className="text-[12px] text-[var(--ms-text-muted)]">Resend API Key</span>
                  <input
                    type="password"
                    className="ms-input font-mono text-[12px]"
                    value={resendCfg.apiKey || ''}
                    onChange={(e) => setCfg({ ...cfg, apiKey: e.target.value })}
                    placeholder="re_xxxxxxxxx（留空则使用 RESEND_API_KEY）"
                  />
                </label>
              )}

              {providerType === 'webhook' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="flex flex-col gap-1">
                    <span className="text-[12px] text-[var(--ms-text-muted)]">Webhook URL</span>
                    <input
                      className="ms-input font-mono text-[12px]"
                      value={webhookCfg.url || ''}
                      onChange={(e) => setCfg({ ...cfg, url: e.target.value })}
                      placeholder="https://hooks.example.com/mail"
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-[12px] text-[var(--ms-text-muted)]">Signing Secret (可选)</span>
                    <input
                      type="password"
                      className="ms-input font-mono text-[12px]"
                      value={webhookCfg.secret || ''}
                      onChange={(e) => setCfg({ ...cfg, secret: e.target.value })}
                      placeholder="X-MailShell-Secret"
                    />
                  </label>
                </div>
              )}

              {providerType === 'smtp' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="flex flex-col gap-1">
                    <span className="text-[12px] text-[var(--ms-text-muted)]">HTTP-to-SMTP Relay URL</span>
                    <input
                      className="ms-input font-mono text-[12px]"
                      value={smtpCfg.relayUrl || ''}
                      onChange={(e) => setCfg({ ...cfg, relayUrl: e.target.value })}
                      placeholder="https://smtp-relay.example.com/send"
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-[12px] text-[var(--ms-text-muted)]">SMTP Host</span>
                    <input
                      className="ms-input font-mono text-[12px]"
                      value={smtpCfg.host || ''}
                      onChange={(e) => setCfg({ ...cfg, host: e.target.value })}
                      placeholder="smtp.example.com"
                    />
                  </label>
                </div>
              )}

              {providerType === 'mock' && (
                <div className="text-[12px] text-[#51565D]">
                  Local Mock 模式已启用：所有发送请求都会立即标记成功并写入 <code>send_logs</code>，非常适合联调规则与打开/点击追踪。
                </div>
              )}
            </div>

            {/* V1.2 Quiet Hours, Timezone & Symmetric Inbound/Outbound Hooks */}
            <div className="ms-subpanel p-4 flex flex-col gap-3.5">
              <div>
                <div className="text-[13px] font-semibold text-[var(--ms-text-primary)]">
                  全球化静默时段与双向 Hook（Inbound Pull / Outbound Webhook）
                </div>
                <div className="text-[11px] text-[var(--ms-text-muted)] mt-0.5">
                  营销邮件自动按收件人本地时区避开静默时段；通过双向签名 Hook 实现与宿主业务系统彻底解耦
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <label className="flex flex-col gap-1">
                  <span className="text-[12px] text-[var(--ms-text-muted)]">默认时区 (Default Timezone)</span>
                  <input
                    list="ms-tz-presets"
                    className="ms-input font-mono text-[12px]"
                    value={defaultTimezone}
                    onChange={(e) => setDefaultTimezone(e.target.value)}
                    placeholder="Asia/Taipei"
                  />
                  <datalist id="ms-tz-presets">
                    {TIMEZONE_PRESETS.map((tz) => (
                      <option key={tz} value={tz} />
                    ))}
                  </datalist>
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-[12px] text-[var(--ms-text-muted)]">静默开始 (本地时间)</span>
                  <input
                    type="time"
                    className="ms-input font-mono text-[12px]"
                    value={quietStart}
                    onChange={(e) => setQuietStart(e.target.value)}
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-[12px] text-[var(--ms-text-muted)]">静默结束 (次日恢复)</span>
                  <input
                    type="time"
                    className="ms-input font-mono text-[12px]"
                    value={quietEnd}
                    onChange={(e) => setQuietEnd(e.target.value)}
                  />
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-[var(--ms-divider)]">
                <label className="flex flex-col gap-1">
                  <span className="text-[12px] text-[var(--ms-text-muted)]">
                    营销频控：24 小时上限 (0 = 不限制)
                  </span>
                  <input
                    type="number"
                    min={0}
                    className="ms-input font-mono text-[12px]"
                    value={maxPer24h}
                    onChange={(e) => setMaxPer24h(Math.max(0, Number(e.target.value) || 0))}
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-[12px] text-[var(--ms-text-muted)]">
                    营销频控：7 天上限 (交易邮件始终豁免)
                  </span>
                  <input
                    type="number"
                    min={0}
                    className="ms-input font-mono text-[12px]"
                    value={maxPer7d}
                    onChange={(e) => setMaxPer7d(Math.max(0, Number(e.target.value) || 0))}
                  />
                </label>
              </div>

              <label className="flex flex-col gap-1">
                <span className="text-[12px] text-[var(--ms-text-muted)]">
                  营销合规邮寄地址 (CAN-SPAM / GDPR Postal Address，可选)
                </span>
                <input
                  className="ms-input text-[12px]"
                  value={marketingPostal}
                  onChange={(e) => setMarketingPostal(e.target.value)}
                  placeholder="例如：100 Market St, San Francisco, CA 94105"
                />
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-[var(--ms-divider)]">
                <label className="flex flex-col gap-1">
                  <span className="text-[12px] text-[var(--ms-text-muted)]">
                    Inbound Pre-Send Data Hook URL
                  </span>
                  <input
                    className="ms-input font-mono text-[12px]"
                    value={dataHookUrl}
                    onChange={(e) => setDataHookUrl(e.target.value)}
                    placeholder="https://api.your-saas.com/mailshell/hydrate"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-[12px] text-[var(--ms-text-muted)]">
                    Data Hook HMAC Secret{' '}
                    {activeSite.has_data_hook_secret && (
                      <span className="text-[#1F7A14]">(已配置)</span>
                    )}
                  </span>
                  <input
                    type="password"
                    className="ms-input font-mono text-[12px]"
                    value={dataHookSecret}
                    onChange={(e) => setDataHookSecret(e.target.value)}
                    placeholder={
                      activeSite.has_data_hook_secret
                        ? '已配置密钥（留空保持不变）'
                        : '用于 X-MailShell-Signature 验签'
                    }
                  />
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="flex flex-col gap-1">
                  <span className="text-[12px] text-[var(--ms-text-muted)]">
                    Outbound Event Webhook URL
                  </span>
                  <input
                    className="ms-input font-mono text-[12px]"
                    value={outboundWebhookUrl}
                    onChange={(e) => setOutboundWebhookUrl(e.target.value)}
                    placeholder="https://api.your-saas.com/mailshell/events"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-[12px] text-[var(--ms-text-muted)]">
                    Outbound Webhook HMAC Secret{' '}
                    {activeSite.has_outbound_webhook_secret && (
                      <span className="text-[#1F7A14]">(已配置)</span>
                    )}
                  </span>
                  <input
                    type="password"
                    className="ms-input font-mono text-[12px]"
                    value={outboundWebhookSecret}
                    onChange={(e) => setOutboundWebhookSecret(e.target.value)}
                    placeholder={
                      activeSite.has_outbound_webhook_secret
                        ? '已配置密钥（留空保持不变）'
                        : '回推 sent / opened / clicked / unsubscribed'
                    }
                  />
                </label>
              </div>
            </div>

            {/* Site API Key */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--ms-divider)]">
              <div className="flex items-center gap-2 min-w-0">
                <KeyRound className="w-4 h-4 text-[var(--ms-text-muted)] shrink-0" />
                <span className="text-[12px] text-[var(--ms-text-muted)] shrink-0">Site API Key:</span>
                <code className="text-[12px] bg-[#F2F3F5] px-2 py-0.5 rounded text-[var(--ms-text-primary)] truncate max-w-[220px]">
                  {activeSite.api_key}
                </code>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  className="ms-btn ms-btn-sm"
                  onClick={() => copyText('apikey', activeSite.api_key)}
                >
                  {copiedKey === 'apikey' ? (
                    <Check className="w-3.5 h-3.5 text-[#2EA121]" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  复制
                </button>
                <button
                  type="button"
                  className="ms-btn ms-btn-sm"
                  onClick={handleRotateKey}
                  disabled={rotating}
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${rotating ? 'animate-spin' : ''}`} />
                  轮换密钥
                </button>
              </div>
            </div>
          </div>

          {/* Right 2 cols: Integration & Embed Snippets */}
          <div className="ms-panel xl:col-span-2 flex flex-col gap-4">
            <div>
              <h2 className="text-[15px] font-semibold text-[var(--ms-text-primary)] m-0 flex items-center gap-1.5">
                <Code className="w-4 h-4 text-[var(--ms-accent)]" />
                {t('sites.embedSnippetsTitle')}
              </h2>
              <p className="text-[12px] text-[var(--ms-text-muted)] m-0 mt-0.5">
                3 行代码上报业务事件，或 1 行代码将 MailShell 面板直接嵌入你的 SaaS 后台
              </p>
            </div>

            <SegmentedControl
              role="tablist"
              className="self-start"
              value={snippetTab}
              onChange={setSnippetTab}
              options={[
                { value: 'api', label: t('sites.snippetEventApi') },
                { value: 'iframe', label: t('sites.snippetIframe') },
                { value: 'react', label: t('sites.snippetReact') },
              ]}
            />

            {snippetTab === 'api' && (
              <div className="flex flex-col gap-2.5">
                <div className="flex items-center justify-between text-[12px] text-[var(--ms-text-muted)]">
                  <span>在业务后端调用 POST /api/events</span>
                  <button
                    type="button"
                    className="ms-btn ms-btn-sm"
                    onClick={() => copyText('api', apiSnippet)}
                  >
                    {copiedKey === 'api' ? (
                      <Check className="w-3.5 h-3.5 text-[#2EA121]" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    复制代码
                  </button>
                </div>
                <pre className="m-0 p-3.5 rounded-[8px] bg-[var(--ms-text-primary)] text-[#EBEBEB] text-[12px] leading-[1.6] overflow-x-auto">
                  <code>{apiSnippet}</code>
                </pre>
              </div>
            )}

            {snippetTab === 'iframe' && (
              <div className="flex flex-col gap-2.5">
                <div className="flex items-center justify-between text-[12px] text-[var(--ms-text-muted)]">
                  <span>隐藏外层侧栏并锁定到「{activeSite.name}」</span>
                  <button
                    type="button"
                    className="ms-btn ms-btn-sm"
                    onClick={() => copyText('iframe', iframeSnippet)}
                  >
                    {copiedKey === 'iframe' ? (
                      <Check className="w-3.5 h-3.5 text-[#2EA121]" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    复制 iframe
                  </button>
                </div>
                <pre className="m-0 p-3.5 rounded-[8px] bg-[var(--ms-text-primary)] text-[#EBEBEB] text-[12px] leading-[1.6] overflow-x-auto whitespace-pre-wrap break-all">
                  <code>{iframeSnippet}</code>
                </pre>
                <a
                  href={`/?embed=1&site=${encodeURIComponent(activeSite.slug)}`}
                  target="_blank"
                  rel="noreferrer"
                  className="ms-btn ms-btn-sm self-start no-underline"
                >
                  <ExternalLink className="w-3.5 h-3.5 text-[var(--ms-accent)]" />
                  新窗口预览嵌入模式 (?embed=1&amp;site={activeSite.slug})
                </a>
              </div>
            )}

            {snippetTab === 'react' && (
              <div className="flex flex-col gap-2.5">
                <div className="flex items-center justify-between text-[12px] text-[var(--ms-text-muted)]">
                  <span>作为独立 React 面板挂载到任意管理后台</span>
                  <button
                    type="button"
                    className="ms-btn ms-btn-sm"
                    onClick={() => copyText('react', reactSnippet)}
                  >
                    {copiedKey === 'react' ? (
                      <Check className="w-3.5 h-3.5 text-[#2EA121]" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    复制组件
                  </button>
                </div>
                <pre className="m-0 p-3.5 rounded-[8px] bg-[var(--ms-text-primary)] text-[#EBEBEB] text-[12px] leading-[1.6] overflow-x-auto">
                  <code>{reactSnippet}</code>
                </pre>
              </div>
            )}

            <SubPanel className="p-3.5 text-[12px] text-[var(--ms-text-muted)] flex items-start gap-2">
              <Layers className="w-4 h-4 text-[var(--ms-accent)] shrink-0 mt-0.5" strokeWidth={1.75} />
              <span>
                支持跨站 CORS 调用（通过 Worker 环境变量 <code>CORS_ORIGINS</code> 控制），可作为多站点统一邮件壳独立部署，或嵌入每个 SaaS 产品的运营设置页。
              </span>
            </SubPanel>
          </div>
        </div>
      )}

      {/* Create Site Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="添加新站点"
        subtitle="为新的 SaaS 产品或业务线创建独立的模板、规则与发件通道"
        footer={
          <>
            <button type="button" className="ms-btn" onClick={() => setCreateOpen(false)}>
              取消
            </button>
            <button
              type="button"
              className="ms-btn ms-btn-primary"
              onClick={handleCreateSite}
              disabled={creating}
            >
              {creating ? '创建中...' : '创建站点'}
            </button>
          </>
        }
      >
        <div className="flex flex-col gap-3.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="flex flex-col gap-1">
              <span className="text-[12px] font-medium text-[var(--ms-text-primary)]">站点名称</span>
              <input
                className="ms-input"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="例如：Acme SaaS"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[12px] font-medium text-[var(--ms-text-primary)]">站点标识 (slug)</span>
              <input
                className="ms-input font-mono text-[12px]"
                value={newSlug}
                onChange={(e) => setNewSlug(e.target.value)}
                placeholder="例如：acme"
              />
            </label>
          </div>
          <label className="flex flex-col gap-1">
            <span className="text-[12px] font-medium text-[var(--ms-text-primary)]">发件邮箱 (From Email)</span>
            <input
              className="ms-input font-mono text-[12px]"
              value={newFromEmail}
              onChange={(e) => setNewFromEmail(e.target.value)}
              placeholder="hello@yourdomain.com"
            />
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="flex flex-col gap-1">
              <span className="text-[12px] font-medium text-[var(--ms-text-primary)]">发件人名称</span>
              <input
                className="ms-input"
                value={newFromName}
                onChange={(e) => setNewFromName(e.target.value)}
                placeholder="Acme Team"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[12px] font-medium text-[var(--ms-text-primary)]">绑定域名</span>
              <input
                className="ms-input font-mono text-[12px]"
                value={newDomain}
                onChange={(e) => setNewDomain(e.target.value)}
                placeholder="yourdomain.com"
              />
            </label>
          </div>
        </div>
      </Modal>
    </div>
  );
}
