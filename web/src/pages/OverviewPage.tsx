import { useCallback, useEffect, useState } from 'react';
import {
  Send,
  MailOpen,
  MousePointerClick,
  Clock,
  RefreshCw,
  ArrowUpRight,
  Zap,
  FileCode2,
  CheckCircle2,
  AlertTriangle,
  ShieldCheck,
  CalendarRange,
  Users,
  Globe2,
  Rocket,
  Copy,
  Check,
  X,
  Server,
} from 'lucide-react';
import type { DailySendMetric, MailShellTab, OverviewResponse, Site } from '@shared/types';
import type { MailShellApi } from '../lib/api';
import {
  COUNTRY_META,
  formatCountry,
  formatCountryOption,
  formatDateTime,
  formatPercent,
  formatShortDate,
  LOG_STATUS_META,
  PROVIDER_META,
} from '../lib/format';
import { useToast } from '../components/Toast';
import { useI18n } from '../i18n';

interface OverviewPageProps {
  api: MailShellApi;
  selectedSiteId: string;
  sites: Site[];
  refreshKey: number;
  onNavigate: (tab: MailShellTab) => void;
  onSelectSite?: (siteId: string) => void;
}

const QUICKSTART_DISMISSED_KEY = 'mailshell_quickstart_dismissed';

export function OverviewPage({
  api,
  selectedSiteId,
  sites,
  refreshKey,
  onNavigate,
  onSelectSite,
}: OverviewPageProps) {
  const toast = useToast();
  const { t } = useI18n();
  const [data, setData] = useState<OverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [hoveredDay, setHoveredDay] = useState<DailySendMetric | null>(null);
  const [copiedSdk, setCopiedSdk] = useState(false);
  const [quickstartDismissed, setQuickstartDismissed] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      return window.localStorage.getItem(QUICKSTART_DISMISSED_KEY) === '1';
    } catch {
      return false;
    }
  });

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getOverview(selectedSiteId || undefined);
      setData(res);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '加载概览失败';
      setError(msg);
      toast(msg, 'error');
    } finally {
      setLoading(false);
    }
  }, [api, selectedSiteId, toast]);

  useEffect(() => {
    load();
  }, [load, refreshKey]);

  if (loading && !data) {
    return (
      <div className="flex flex-col gap-5">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
          {[1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="ms-kpi h-[108px] animate-pulse bg-[var(--ms-surface-subpanel)]" />
          ))}
        </div>
        <div className="ms-panel h-[260px] animate-pulse bg-[var(--ms-surface-subpanel)]" />
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="ms-panel flex items-center justify-between gap-4 bg-[#FDE2E2]/50 border-[#F54A45]/30">
        <div className="flex items-center gap-2.5 text-[#B42B26] text-[13px]">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
        <button type="button" className="ms-btn ms-btn-sm" onClick={load}>
          <RefreshCw className="w-3.5 h-3.5" />
          重试
        </button>
      </div>
    );
  }

  if (!data) return null;

  const { totals, daily_metrics, by_site, by_country = [], recent_logs, upcoming_jobs } = data;
  const failedCount = totals.failed_count ?? totals.total_failed ?? 0;
  const totalAttempts = totals.total_sent + failedCount;
  const successRate =
    totals.success_rate ?? (totalAttempts > 0 ? (totals.total_sent / totalAttempts) * 100 : 100);
  const upcomingCampaigns = totals.upcoming_campaigns_count ?? 0;
  const totalContacts = totals.total_contacts ?? 0;

  const maxDaily = Math.max(
    4,
    ...daily_metrics.map((d) => Math.max(d.sent + d.failed, d.opens, d.clicks)),
  );
  const dailyTotals = daily_metrics.reduce(
    (acc, d) => ({
      sent: acc.sent + d.sent,
      opens: acc.opens + d.opens,
      clicks: acc.clicks + d.clicks,
    }),
    { sent: 0, opens: 0, clicks: 0 },
  );
  const knownRegionsCount = by_country.filter(
    (c) => c.country && c.country.toUpperCase() !== 'UNKNOWN',
  ).length;
  const displayedRegionsCount = knownRegionsCount || by_country.length;

  const activeSiteObj = sites.find((s) => s.id === selectedSiteId) || sites[0] || null;
  const origin =
    typeof window !== 'undefined'
      ? api.baseUrl || window.location.origin
      : 'https://mailshell.your-domain.workers.dev';
  const quickSnippet = activeSiteObj
    ? `await fetch("${origin}/api/events", { method: "POST", headers: { "Content-Type": "application/json", "X-API-Key": "${activeSiteObj.api_key}" }, body: JSON.stringify({ site: "${activeSiteObj.slug}", event: "user.signup", email: "alice@example.com", vars: { name: "Alice" } }) });`
    : '';

  const dismissQuickstart = () => {
    setQuickstartDismissed(true);
    try {
      window.localStorage.setItem(QUICKSTART_DISMISSED_KEY, '1');
    } catch {
      // ignore
    }
  };

  const copyQuickSnippet = async () => {
    if (!quickSnippet) return;
    try {
      await navigator.clipboard.writeText(quickSnippet);
      setCopiedSdk(true);
      toast('已复制 3 行事件接入代码', 'success');
      window.setTimeout(() => setCopiedSdk(false), 1800);
    } catch {
      toast('复制失败，请前往站点与通道页复制', 'error');
    }
  };

  return (
    <div className="flex flex-col gap-5">
      {/* 5-Minute Real-Email Quickstart Card (dismissible) */}
      {!quickstartDismissed && (
        <div className="ms-panel !bg-[var(--ms-accent-tint)] !border-[var(--ms-accent-border)] flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Rocket className="w-4 h-4 text-[var(--ms-accent)] shrink-0" />
              <span className="text-[14px] font-semibold text-[var(--ms-text-primary)]">
                {t('quickstart.title')}
              </span>
              {activeSiteObj && (
                <span className="ms-pill ms-pill-acc">
                  {activeSiteObj.name} ·{' '}
                  {(PROVIDER_META[activeSiteObj.provider_type] || PROVIDER_META.mock).shortLabel}
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={dismissQuickstart}
              className="w-6 h-6 flex items-center justify-center rounded-[6px] text-[var(--ms-text-muted)] hover:bg-[var(--ms-divider)] hover:text-[var(--ms-text-primary)] bg-transparent border-0 cursor-pointer"
              title={t('quickstart.dismiss')}
              aria-label={t('quickstart.dismiss')}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
            <button
              type="button"
              onClick={() => onNavigate('sites')}
              className="p-3 rounded-[10px] bg-white/90 border border-[var(--ms-border-card)] hover:border-[var(--ms-accent)] text-left cursor-pointer transition-colors flex flex-col gap-1"
            >
              <div className="flex items-center justify-between">
                <span className="text-[12px] font-semibold text-[var(--ms-accent)]">
                  {t('quickstart.step1Title')}
                </span>
                <Server className="w-3.5 h-3.5 text-[var(--ms-text-placeholder)]" />
              </div>
              <span className="text-[12px] text-[var(--ms-text-muted)]">{t('quickstart.step1Desc')}</span>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('templates')}
              className="p-3 rounded-[10px] bg-white/90 border border-[var(--ms-border-card)] hover:border-[var(--ms-accent)] text-left cursor-pointer transition-colors flex flex-col gap-1"
            >
              <div className="flex items-center justify-between">
                <span className="text-[12px] font-semibold text-[var(--ms-accent)]">
                  {t('quickstart.step2Title')}
                </span>
                <Send className="w-3.5 h-3.5 text-[var(--ms-text-placeholder)]" />
              </div>
              <span className="text-[12px] text-[var(--ms-text-muted)]">{t('quickstart.step2Desc')}</span>
            </button>

            <div className="p-3 rounded-[10px] bg-white/90 border border-[var(--ms-border-card)] flex flex-col justify-between gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12px] font-semibold text-[var(--ms-accent)]">
                  {t('quickstart.step3Title')}
                </span>
                <button
                  type="button"
                  className="ms-btn ms-btn-sm !h-6 !px-2 !text-[11px]"
                  onClick={copyQuickSnippet}
                  disabled={!quickSnippet}
                >
                  {copiedSdk ? (
                    <Check className="w-3 h-3 text-[#2EA121]" />
                  ) : (
                    <Copy className="w-3 h-3" />
                  )}
                  {copiedSdk ? t('common.copied') : t('common.copy')}
                </button>
              </div>
              <code className="text-[11px] text-[#51565D] bg-[var(--ms-surface-subpanel)] px-2 py-1 rounded truncate block">
                POST /api/events · {activeSiteObj?.slug || 'site'} · user.signup
              </code>
            </div>
          </div>
        </div>
      )}

      {/* KPI Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
        <button
          type="button"
          onClick={() => onNavigate('logs')}
          className="ms-kpi ms-kpi-clickable text-left cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <span className="text-[12px] text-[var(--ms-text-muted)]">{t('overview.kpiTotalSent')}</span>
            <span className="w-7 h-7 rounded-[8px] bg-[var(--ms-accent-tint)] text-[var(--ms-accent)] flex items-center justify-center">
              <Send className="w-3.5 h-3.5" />
            </span>
          </div>
          <div className="text-[26px] font-semibold leading-[34px] text-[var(--ms-text-primary)] mt-1">
            {totals.total_sent.toLocaleString()}
          </div>
          <div className="flex items-center gap-1.5 text-[12px] text-[var(--ms-text-muted)] mt-0.5">
            <span>{totals.templates} {t('nav.templates')}</span>
            <span className="text-[var(--ms-border-card)]">·</span>
            <span>{totals.active_rules} {t('nav.rules')}</span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('logs')}
          className="ms-kpi ms-kpi-clickable text-left cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <span className="text-[12px] text-[var(--ms-text-muted)]">{t('overview.kpiSuccessRate')}</span>
            <span className="w-7 h-7 rounded-[8px] bg-[#D9F5D6] text-[#1F7A14] flex items-center justify-center">
              <ShieldCheck className="w-3.5 h-3.5" />
            </span>
          </div>
          <div className="text-[26px] font-semibold leading-[34px] text-[var(--ms-text-primary)] mt-1">
            {formatPercent(successRate)}
          </div>
          <div className="flex items-center gap-1.5 text-[12px] text-[var(--ms-text-muted)] mt-0.5">
            <span>{t('logs.statusSent')} {totals.total_sent}</span>
            <span className="text-[var(--ms-border-card)]">·</span>
            <span className={failedCount > 0 ? 'text-[#B42B26] font-medium' : ''}>
              {t('logs.statusFailed')} {failedCount}
            </span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('logs')}
          className="ms-kpi ms-kpi-clickable text-left cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <span className="text-[12px] text-[var(--ms-text-muted)]">{t('overview.kpiOpenRate')}</span>
            <span className="w-7 h-7 rounded-[8px] bg-[#D7F2F9] text-[#0B88AE] flex items-center justify-center">
              <MailOpen className="w-3.5 h-3.5" />
            </span>
          </div>
          <div className="text-[26px] font-semibold leading-[34px] text-[var(--ms-text-primary)] mt-1">
            {formatPercent(totals.open_rate)}
          </div>
          <div className="text-[12px] text-[var(--ms-text-muted)] mt-0.5">
            {t('logs.opens')}: <strong className="font-medium text-[var(--ms-text-primary)]">{totals.unique_opens}</strong>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('logs')}
          className="ms-kpi ms-kpi-clickable text-left cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <span className="text-[12px] text-[var(--ms-text-muted)]">{t('overview.kpiClickRate')}</span>
            <span className="w-7 h-7 rounded-[8px] bg-[#EFE6FE] text-[#7F3BF5] flex items-center justify-center">
              <MousePointerClick className="w-3.5 h-3.5" />
            </span>
          </div>
          <div className="text-[26px] font-semibold leading-[34px] text-[var(--ms-text-primary)] mt-1">
            {formatPercent(totals.click_rate)}
          </div>
          <div className="text-[12px] text-[var(--ms-text-muted)] mt-0.5">
            {t('logs.clicks')}: <strong className="font-medium text-[var(--ms-text-primary)]">{totals.unique_clicks}</strong>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('campaigns')}
          className="ms-kpi ms-kpi-clickable text-left cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <span className="text-[12px] text-[var(--ms-text-muted)]">{t('overview.kpiPendingJobs')}</span>
            <span className="w-7 h-7 rounded-[8px] bg-[#FEEAD2] text-[#A35A00] flex items-center justify-center">
              <Clock className="w-3.5 h-3.5" />
            </span>
          </div>
          <div className="text-[26px] font-semibold leading-[34px] text-[var(--ms-text-primary)] mt-1">
            {totals.pending_jobs.toLocaleString()}
          </div>
          <div className="flex items-center gap-1.5 text-[12px] text-[var(--ms-text-muted)] mt-0.5">
            <span className="inline-flex items-center gap-0.5">
              <CalendarRange className="w-3 h-3 text-[var(--ms-accent)]" />
              {upcomingCampaigns}
            </span>
            <span className="text-[var(--ms-border-card)]">·</span>
            <span className="inline-flex items-center gap-0.5">
              <Users className="w-3 h-3 text-[var(--ms-text-muted)]" />
              {totalContacts}
            </span>
          </div>
        </button>
      </div>

      {/* 7-Day Trend Chart + Upcoming Queue */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="ms-panel lg:col-span-2 flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div>
              <h2 className="text-[15px] font-medium text-[var(--ms-text-primary)] m-0">
                {t('overview.trendTitle')}
              </h2>
              <p className="text-[12px] text-[var(--ms-text-muted)] m-0 mt-0.5">
                {t('overview.trendSubtitle')}
              </p>
            </div>
            <div className="flex items-center gap-3.5 text-[12px] text-[var(--ms-text-muted)]">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-[2px] bg-[var(--ms-accent)]" />
                {t('logs.statusSent')}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-[2px] bg-[#2EA121]" />
                {t('logs.opens')}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-[2px] bg-[#7F3BF5]" />
                {t('logs.clicks')}
              </span>
            </div>
          </div>

          <div className="relative flex-1 min-h-[210px] flex flex-col justify-end">
            <div className="h-6 mb-2 flex items-center justify-between text-[12px]">
              {hoveredDay ? (
                <div className="inline-flex items-center gap-3 px-2.5 py-0.5 rounded-full bg-[var(--ms-text-primary)] text-white">
                  <span className="font-medium">{hoveredDay.date}</span>
                  <span>发送 {hoveredDay.sent}</span>
                  <span className="text-[#8FD884]">打开 {hoveredDay.opens}</span>
                  <span className="text-[#C8AEFF]">点击 {hoveredDay.clicks}</span>
                  {hoveredDay.failed > 0 && (
                    <span className="text-[#FF9C98]">失败 {hoveredDay.failed}</span>
                  )}
                </div>
              ) : (
                <div className="inline-flex items-center gap-2.5 text-[var(--ms-text-muted)]">
                  <span>
                    7 日合计：<strong className="text-[var(--ms-text-primary)] font-medium">{dailyTotals.sent}</strong> 发
                  </span>
                  <span className="text-[var(--ms-border-control)]">·</span>
                  <span>
                    <strong className="text-[#1F7A14] font-medium">{dailyTotals.opens}</strong> 开
                  </span>
                  <span className="text-[var(--ms-border-control)]">·</span>
                  <span>
                    <strong className="text-[#7F3BF5] font-medium">{dailyTotals.clicks}</strong> 点
                  </span>
                </div>
              )}
              <span className="text-[11px] text-[var(--ms-text-placeholder)] hidden sm:inline">
                悬停查看单日
              </span>
            </div>

            {daily_metrics.length === 0 ? (
              <div className="h-[170px] flex items-center justify-center text-[13px] text-[var(--ms-text-placeholder)] bg-[var(--ms-surface-subpanel)] rounded-[12px]">
                暂无近 7 天发送数据
              </div>
            ) : (
              <div className="relative">
                {/* Subtle 100% & 50% horizontal reference gridlines */}
                <div className="pointer-events-none absolute inset-x-0 top-2 h-[142px] flex flex-col justify-between">
                  <div className="border-t border-dashed border-[var(--ms-divider)] flex justify-end">
                    <span className="text-[10px] font-mono text-[var(--ms-text-placeholder)] -mt-2 bg-[var(--ms-surface-card)] px-1">
                      {maxDaily}
                    </span>
                  </div>
                  <div className="border-t border-dashed border-[var(--ms-divider)] flex justify-end">
                    <span className="text-[10px] font-mono text-[var(--ms-text-placeholder)] -mt-2 bg-[var(--ms-surface-card)] px-1">
                      {Math.round(maxDaily / 2)}
                    </span>
                  </div>
                  <div />
                </div>

                <div className="relative z-10 grid grid-cols-7 gap-2 items-end h-[170px] pt-2 border-b border-[var(--ms-divider)]">
                  {daily_metrics.map((day) => {
                    const sentH = Math.max(day.sent > 0 ? 8 : 2, (day.sent / maxDaily) * 136);
                    const openH = Math.max(day.opens > 0 ? 8 : 2, (day.opens / maxDaily) * 136);
                    const clickH = Math.max(day.clicks > 0 ? 8 : 2, (day.clicks / maxDaily) * 136);
                    const active = hoveredDay?.date === day.date;

                    return (
                      <div
                        key={day.date}
                        onMouseEnter={() => setHoveredDay(day)}
                        onMouseLeave={() => setHoveredDay(null)}
                        className={`flex flex-col items-center justify-end h-full px-1 rounded-t-[10px] transition-colors cursor-default ${
                          active ? 'bg-[var(--ms-accent-tint)]' : ''
                        }`}
                      >
                        <div className="flex items-end justify-center gap-1 w-full h-[142px]">
                          <div
                            className="w-2.5 sm:w-3 rounded-t-[4px] bg-[var(--ms-accent)] transition-all"
                            style={{ height: `${sentH}px` }}
                            title={`发送: ${day.sent}`}
                          />
                          <div
                            className="w-2.5 sm:w-3 rounded-t-[4px] bg-[#2EA121] transition-all"
                            style={{ height: `${openH}px` }}
                            title={`打开: ${day.opens}`}
                          />
                          <div
                            className="w-2.5 sm:w-3 rounded-t-[4px] bg-[#7F3BF5] transition-all"
                            style={{ height: `${clickH}px` }}
                            title={`点击: ${day.clicks}`}
                          />
                        </div>
                        <span className="text-[11px] text-[var(--ms-text-muted)] mt-2 pb-1">
                          {formatShortDate(day.date)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Upcoming Scheduled Jobs */}
        <div className="ms-panel flex flex-col">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-[15px] font-medium text-[var(--ms-text-primary)] m-0">
              {t('overview.upcomingJobsTitle')}
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('logs')}
              className="text-[12px] text-[var(--ms-accent)] hover:text-[var(--ms-accent-hover)] inline-flex items-center gap-0.5 cursor-pointer bg-transparent border-0 p-0"
            >
              {t('overview.viewAll')}
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {upcoming_jobs.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center py-8 text-[var(--ms-text-placeholder)] text-[13px] gap-2">
              <CheckCircle2 className="w-6 h-6 text-[#BBBFC4]" />
              <span>当前没有待发送的延迟任务</span>
              <button
                type="button"
                className="ms-btn ms-btn-sm mt-1"
                onClick={() => onNavigate('import')}
              >
                <Zap className="w-3.5 h-3.5 text-[var(--ms-accent)]" />
                模拟触发事件
              </button>
            </div>
          ) : (
            <div className="flex flex-col divide-y divide-[var(--ms-divider)]">
              {upcoming_jobs.slice(0, 5).map((job) => (
                <div key={job.id} className="py-2.5 first:pt-0 last:pb-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[13px] font-medium text-[var(--ms-text-primary)] truncate">
                      {job.recipient_email}
                    </span>
                    <div className="flex items-center gap-1 shrink-0">
                      {job.country && (
                        <span className="ms-pill">{formatCountry(job.country)}</span>
                      )}
                      <span className="ms-pill ms-pill-warn">待发</span>
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2 mt-1 text-[12px] text-[var(--ms-text-muted)]">
                    <span className="truncate">
                      {job.template_name || job.template_key || job.template_id}
                    </span>
                    <span className="shrink-0 text-[var(--ms-text-placeholder)]">{formatDateTime(job.run_at)}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* V1.1: Country / Region Breakdown + Per-site Breakdown */}
      <div className="grid grid-cols-1 xl:grid-cols-5 gap-4 items-start">
        {/* Country Breakdown */}
        <div className="ms-panel !p-0 overflow-hidden xl:col-span-2">
          <div className="flex items-center justify-between px-5 py-3.5 border-b border-[var(--ms-divider)]">
            <div>
              <h2 className="text-[15px] font-medium text-[var(--ms-text-primary)] m-0 flex items-center gap-2">
                <Globe2 className="w-4 h-4 text-[var(--ms-accent)]" />
                <span>{t('overview.byCountryTitle')}</span>
                <span className="ms-pill ms-pill-acc !text-[11px] font-medium">
                  {displayedRegionsCount} 个国家/地区
                </span>
              </h2>
              <p className="text-[12px] text-[var(--ms-text-muted)] m-0 mt-0.5">
                自动识别国家/地区并统计送达成功率与互动率
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('contacts')}
              className="text-[12px] text-[var(--ms-accent)] hover:text-[var(--ms-accent-hover)] inline-flex items-center gap-0.5 cursor-pointer bg-transparent border-0 p-0"
            >
              用户列表
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="ms-table">
              <thead>
                <tr>
                  <th>国家 / 地区</th>
                  <th className="text-right">送达 / 失败</th>
                  <th className="text-right">成功率</th>
                  <th className="text-right">打开率</th>
                  <th className="text-right">点击率</th>
                </tr>
              </thead>
              <tbody>
                {by_country.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="text-center py-8 text-[var(--ms-text-placeholder)]">
                      暂无国家/地区统计
                    </td>
                  </tr>
                ) : (
                  by_country.map((c) => {
                    const code = c.country.toUpperCase();
                    const meta = COUNTRY_META[code];
                    return (
                      <tr key={c.country}>
                        <td className="font-medium text-[var(--ms-text-primary)] whitespace-nowrap">
                          <div className="inline-flex items-center gap-2">
                            <code className="ms-pill !font-mono !text-[11px] !px-2">
                              {meta ? meta.code : code}
                            </code>
                            <span>{meta ? meta.label : formatCountryOption(code)}</span>
                          </div>
                        </td>
                        <td className="text-right whitespace-nowrap">
                          <span className="font-medium text-[var(--ms-text-primary)]">{c.sent}</span>
                          {c.failed > 0 && (
                            <span className="text-[#B42B26] text-[12px] ml-1">/ {c.failed}</span>
                          )}
                        </td>
                        <td className="text-right">
                          <span
                            className={`ms-pill ${
                              c.success_rate >= 95
                                ? 'ms-pill-good'
                                : c.success_rate >= 80
                                  ? 'ms-pill-warn'
                                  : 'ms-pill-crit'
                            }`}
                          >
                            {formatPercent(c.success_rate)}
                          </span>
                        </td>
                        <td className="text-right text-[#1F7A14] font-medium">
                          {formatPercent(c.open_rate)}
                        </td>
                        <td className="text-right text-[#7F3BF5] font-medium">
                          {formatPercent(c.click_rate)}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Per-site Performance Breakdown */}
        <div className="ms-panel !p-0 overflow-hidden xl:col-span-3">
          <div className="flex items-center justify-between px-5 py-3.5 border-b border-[var(--ms-divider)]">
            <div>
              <h2 className="text-[15px] font-medium text-[var(--ms-text-primary)] m-0">
                {t('overview.bySiteTitle')}
              </h2>
              <p className="text-[12px] text-[var(--ms-text-muted)] m-0 mt-0.5">
                按接入站点汇总模板、自动化规则、发信通道及互动转化
              </p>
            </div>
            <button
              type="button"
              className="ms-btn ms-btn-sm"
              onClick={() => onNavigate('sites')}
            >
              管理站点与通道
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="ms-table">
              <thead>
                <tr>
                  <th>站点</th>
                  <th>发件通道</th>
                  <th className="text-right">模板 / 规则</th>
                  <th className="text-right">待发</th>
                  <th className="text-right">总发送</th>
                  <th className="text-right">打开率</th>
                  <th className="text-right">点击率</th>
                </tr>
              </thead>
              <tbody>
                {by_site.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="text-center py-8 text-[var(--ms-text-placeholder)]">
                      暂无站点数据
                    </td>
                  </tr>
                ) : (
                  by_site.map((site) => {
                    const pMeta = PROVIDER_META[site.provider_type] || PROVIDER_META.mock;
                    return (
                      <tr
                        key={site.site_id}
                        onClick={() => onSelectSite?.(site.site_id)}
                        className={onSelectSite ? 'cursor-pointer' : ''}
                      >
                        <td>
                          <div className="flex items-center gap-2">
                            <span className="font-medium text-[var(--ms-text-primary)]">{site.name}</span>
                            <code className="text-[11px] px-1.5 py-0.5 rounded bg-[#F2F3F5] text-[var(--ms-text-muted)]">
                              {site.slug}
                            </code>
                          </div>
                        </td>
                        <td>
                          <span className={`ms-pill ${pMeta.pillClass}`}>{pMeta.shortLabel}</span>
                        </td>
                        <td className="text-right text-[var(--ms-text-muted)]">
                          {site.template_count} / {site.active_rule_count}
                        </td>
                        <td className="text-right">
                          {site.pending_job_count > 0 ? (
                            <span className="ms-pill ms-pill-warn">{site.pending_job_count}</span>
                          ) : (
                            <span className="text-[var(--ms-text-placeholder)]">0</span>
                          )}
                        </td>
                        <td className="text-right font-medium">{site.sent_count}</td>
                        <td className="text-right text-[#1F7A14] font-medium">
                          {formatPercent(site.open_rate)}
                        </td>
                        <td className="text-right text-[#7F3BF5] font-medium">
                          {formatPercent(site.click_rate)}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Recent Send Activity Feed */}
      <div className="ms-panel !p-0 overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-[var(--ms-divider)]">
          <h2 className="text-[15px] font-medium text-[var(--ms-text-primary)] m-0">
            {t('overview.recentLogsTitle')}
          </h2>
          <button
            type="button"
            onClick={() => onNavigate('logs')}
            className="text-[12px] text-[var(--ms-accent)] hover:text-[var(--ms-accent-hover)] inline-flex items-center gap-0.5 cursor-pointer bg-transparent border-0 p-0"
          >
            {t('overview.viewAll')}
            <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="ms-table">
            <thead>
              <tr>
                <th>收件人</th>
                <th>主题 / 模板</th>
                <th>站点 / 地区</th>
                <th>状态</th>
                <th className="text-right">打开 / 点击</th>
                <th className="text-right">发送时间</th>
              </tr>
            </thead>
            <tbody>
              {recent_logs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="text-center py-8 text-[var(--ms-text-placeholder)]">
                    暂无发送记录
                  </td>
                </tr>
              ) : (
                recent_logs.slice(0, 8).map((log) => {
                  const st = LOG_STATUS_META[log.status] || LOG_STATUS_META.sent;
                  return (
                    <tr key={log.id}>
                      <td className="font-medium text-[var(--ms-text-primary)]">{log.recipient_email}</td>
                      <td>
                        <div className="text-[var(--ms-text-primary)] truncate max-w-[300px]">{log.subject}</div>
                        {log.error_message && (
                          <div className="text-[11px] text-[#B42B26] truncate max-w-[300px] mt-0.5">
                            错误: {log.error_message}
                          </div>
                        )}
                        {!log.error_message && log.template_name && (
                          <div className="text-[11px] text-[var(--ms-text-placeholder)] flex items-center gap-1 mt-0.5">
                            <FileCode2 className="w-3 h-3" />
                            {log.template_name}
                          </div>
                        )}
                      </td>
                      <td>
                        <div className="flex items-center gap-1.5">
                          <span className="ms-pill">
                            {log.site_name || log.site_slug || log.site_id}
                          </span>
                          {log.country && (
                            <span className="ms-pill">{formatCountry(log.country)}</span>
                          )}
                        </div>
                      </td>
                      <td>
                        <span className={`ms-pill ${st.pillClass}`}>{st.label}</span>
                      </td>
                      <td className="text-right">
                        <span className="text-[#1F7A14] font-medium">{log.open_count}</span>
                        <span className="text-[#BBBFC4] mx-1">/</span>
                        <span className="text-[#7F3BF5] font-medium">{log.click_count}</span>
                      </td>
                      <td className="text-right text-[var(--ms-text-muted)] whitespace-nowrap">
                        {formatDateTime(log.created_at)}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
