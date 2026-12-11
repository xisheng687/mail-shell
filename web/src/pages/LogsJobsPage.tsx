import { useCallback, useEffect, useState } from 'react';
import {
  Play,
  RefreshCw,
  Search,
  XCircle,
  MailOpen,
  MousePointerClick,
  Eye,
  Clock,
  CheckCircle2,
  ExternalLink,
} from 'lucide-react';
import type {
  LogDetailResponse,
  ScheduledJobWithDetails,
  SendLogWithDetails,
} from '@shared/types';
import type { MailShellApi } from '../lib/api';
import {
  EMAIL_CATEGORY_META,
  formatCountry,
  formatDateTime,
  formatFullDateTime,
  JOB_STATUS_META,
  LOG_STATUS_META,
  PROVIDER_META,
} from '../lib/format';
import { Drawer } from '../components/Drawer';
import { useToast } from '../components/Toast';
import { useI18n } from '../i18n';

interface LogsJobsPageProps {
  api: MailShellApi;
  selectedSiteId: string;
  refreshKey: number;
  onDataChanged: () => void;
}

export function LogsJobsPage({
  api,
  selectedSiteId,
  refreshKey,
  onDataChanged,
}: LogsJobsPageProps) {
  const toast = useToast();
  const { t } = useI18n();
  const [subTab, setSubTab] = useState<'logs' | 'jobs'>('logs');

  // Jobs state
  const [jobs, setJobs] = useState<ScheduledJobWithDetails[]>([]);
  const [jobStatus, setJobStatus] = useState<string>('all');
  const [loadingJobs, setLoadingJobs] = useState(true);
  const [processing, setProcessing] = useState(false);

  // Logs state
  const [logs, setLogs] = useState<SendLogWithDetails[]>([]);
  const [logStatus, setLogStatus] = useState<string>('all');
  const [logSearch, setLogSearch] = useState('');
  const [loadingLogs, setLoadingLogs] = useState(true);

  // Detail drawer state
  const [detailOpen, setDetailOpen] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detail, setDetail] = useState<LogDetailResponse | null>(null);
  const [simulatingOpen, setSimulatingOpen] = useState<string | null>(null);

  const loadJobs = useCallback(async () => {
    setLoadingJobs(true);
    try {
      const res = await api.listJobs({
        siteId: selectedSiteId || undefined,
        status: jobStatus,
      });
      setJobs(res.jobs);
    } catch (err) {
      toast(err instanceof Error ? err.message : '加载队列失败', 'error');
    } finally {
      setLoadingJobs(false);
    }
  }, [api, selectedSiteId, jobStatus, toast]);

  const loadLogs = useCallback(async () => {
    setLoadingLogs(true);
    try {
      const res = await api.listLogs({
        siteId: selectedSiteId || undefined,
        status: logStatus,
        search: logSearch.trim() || undefined,
      });
      setLogs(res.logs);
    } catch (err) {
      toast(err instanceof Error ? err.message : '加载日志失败', 'error');
    } finally {
      setLoadingLogs(false);
    }
  }, [api, selectedSiteId, logStatus, logSearch, toast]);

  useEffect(() => {
    loadJobs();
  }, [loadJobs, refreshKey]);

  useEffect(() => {
    loadLogs();
  }, [loadLogs, refreshKey]);

  const handleProcessDue = async () => {
    setProcessing(true);
    try {
      const res = await api.processJobs(selectedSiteId || undefined);
      toast(
        `已扫描到期任务：处理 ${res.processed} 条（成功 ${res.sent}，失败 ${res.failed}）`,
        res.failed > 0 ? 'info' : 'success',
      );
      await Promise.all([loadJobs(), loadLogs()]);
      onDataChanged();
    } catch (err) {
      toast(err instanceof Error ? err.message : '执行队列失败', 'error');
    } finally {
      setProcessing(false);
    }
  };

  const handleCancelJob = async (job: ScheduledJobWithDetails) => {
    try {
      await api.cancelJob(job.id);
      toast(`已取消发往 ${job.recipient_email} 的待发任务`, 'success');
      await loadJobs();
      onDataChanged();
    } catch (err) {
      toast(err instanceof Error ? err.message : '取消失败', 'error');
    }
  };

  const openLogDetail = async (logId: string) => {
    setDetailOpen(true);
    setDetailLoading(true);
    try {
      const res = await api.getLogDetail(logId);
      setDetail(res);
    } catch (err) {
      toast(err instanceof Error ? err.message : '读取日志详情失败', 'error');
    } finally {
      setDetailLoading(false);
    }
  };

  const handleSimulateOpen = async (logId: string) => {
    setSimulatingOpen(logId);
    try {
      const ok = await api.triggerOpenPixel(logId);
      if (ok) {
        toast('已触发打开追踪像素 (/t/o/:id.gif)，打开次数 +1', 'success');
        await loadLogs();
        if (detail && detail.log.id === logId) {
          const updated = await api.getLogDetail(logId);
          setDetail(updated);
        }
        onDataChanged();
      } else {
        toast('打开像素请求返回异常', 'error');
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : '触发失败', 'error');
    } finally {
      setSimulatingOpen(null);
    }
  };

  const pendingCount = jobs.filter((j) => j.status === 'pending').length;

  return (
    <div className="flex flex-col gap-4">
      {/* Sub-tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--ms-border-card)]">
        <div className="ms-tabs !border-b-0" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'logs'}
            className="ms-tab"
            onClick={() => setSubTab('logs')}
          >
            {t('logs.tabLogs')}
            <span className="ms-pill">{logs.length}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'jobs'}
            className="ms-tab"
            onClick={() => setSubTab('jobs')}
          >
            {t('logs.tabJobs')}
            {pendingCount > 0 && <span className="ms-pill ms-pill-warn">{pendingCount}</span>}
          </button>
        </div>

        <div className="flex items-center gap-2 pb-2">
          {subTab === 'jobs' && (
            <button
              type="button"
              className="ms-btn ms-btn-sm ms-btn-primary"
              onClick={handleProcessDue}
              disabled={processing}
            >
              <Play className="w-3.5 h-3.5" />
              {processing ? t('common.loading') : t('logs.processDueJobs')}
            </button>
          )}
          <button
            type="button"
            className="ms-btn ms-btn-sm"
            onClick={() => (subTab === 'jobs' ? loadJobs() : loadLogs())}
          >
            <RefreshCw className="w-3.5 h-3.5" />
            {t('common.refresh')}
          </button>
        </div>
      </div>

      {/* Send Logs Tab */}
      {subTab === 'logs' && (
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="relative w-[250px]">
                <Search
                  className="w-4 h-4 text-[var(--ms-text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  strokeWidth={1.75}
                />
                <input
                  className="ms-input ms-pill-control !pl-9"
                  value={logSearch}
                  onChange={(e) => setLogSearch(e.target.value)}
                  placeholder={t('logs.searchPlaceholder')}
                />
              </div>
              <div className="ms-seg" role="group" aria-label={t('common.status')}>
                {(['all', 'sent', 'failed'] as const).map((st) => (
                  <button
                    key={st}
                    type="button"
                    aria-pressed={logStatus === st}
                    onClick={() => setLogStatus(st)}
                  >
                    {st === 'all'
                      ? t('logs.statusAll')
                      : st === 'sent'
                        ? t('logs.statusSent')
                        : t('logs.statusFailed')}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="ms-table-wrap">
            <table className="ms-table">
              <thead>
                <tr>
                  <th>收件人</th>
                  <th>邮件主题</th>
                  <th>站点 / 通道</th>
                  <th>状态</th>
                  <th className="text-right">打开</th>
                  <th className="text-right">点击</th>
                  <th className="text-right">发送时间</th>
                  <th className="text-right">操作</th>
                </tr>
              </thead>
              <tbody>
                {loadingLogs ? (
                  <tr>
                    <td colSpan={8} className="text-center py-8 text-[var(--ms-text-placeholder)]">
                      加载中...
                    </td>
                  </tr>
                ) : logs.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="text-center py-10 text-[var(--ms-text-placeholder)]">
                      暂无发送日志
                    </td>
                  </tr>
                ) : (
                  logs.map((log) => {
                    const st = LOG_STATUS_META[log.status] || LOG_STATUS_META.sent;
                    const prov = PROVIDER_META[log.provider_type] || PROVIDER_META.mock;
                    return (
                      <tr
                        key={log.id}
                        className="cursor-pointer"
                        onClick={() => openLogDetail(log.id)}
                      >
                        <td className="font-medium text-[var(--ms-text-primary)]">{log.recipient_email}</td>
                        <td>
                          <div className="max-w-[280px] truncate text-[var(--ms-text-primary)]">
                            {log.subject}
                          </div>
                          {log.error_message ? (
                            <div className="text-[11px] text-[#B42B26] truncate max-w-[280px] mt-0.5">
                              失败原因: {log.error_message}
                            </div>
                          ) : log.template_name ? (
                            <div className="text-[11px] text-[var(--ms-text-placeholder)]">{log.template_name}</div>
                          ) : null}
                        </td>
                        <td>
                          <div className="flex flex-wrap items-center gap-1">
                            <span className="ms-pill">
                              {log.site_name || log.site_slug || log.site_id}
                            </span>
                            {log.category && (
                              <span
                                className={`ms-pill ${
                                  EMAIL_CATEGORY_META[log.category].pillClass
                                }`}
                              >
                                {EMAIL_CATEGORY_META[log.category].shortLabel}
                              </span>
                            )}
                            <span className={`ms-pill ${prov.pillClass}`}>{prov.shortLabel}</span>
                            {log.country && (
                              <span className="ms-pill">{formatCountry(log.country)}</span>
                            )}
                            {(log.matched_locale || log.locale) && (
                              <span
                                className="ms-pill ms-pill-acc"
                                title={
                                  log.matched_locale
                                    ? `请求语言: ${log.locale || '—'} → 实际命中变体: ${log.matched_locale}`
                                    : undefined
                                }
                              >
                                {log.matched_locale
                                  ? `命中 ${log.matched_locale}`
                                  : log.locale}
                              </span>
                            )}
                          </div>
                        </td>
                        <td>
                          <span className={`ms-pill ${st.pillClass}`}>{st.label}</span>
                        </td>
                        <td className="text-right font-medium text-[#1F7A14]">
                          {log.open_count}
                        </td>
                        <td className="text-right font-medium text-[#7F3BF5]">
                          {log.click_count}
                        </td>
                        <td className="text-right text-[var(--ms-text-muted)] whitespace-nowrap">
                          {formatDateTime(log.created_at)}
                        </td>
                        <td
                          className="text-right whitespace-nowrap"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              className="ms-btn ms-btn-sm ms-btn-ghost"
                              disabled={simulatingOpen === log.id}
                              onClick={() => handleSimulateOpen(log.id)}
                              title="请求 /t/o/:id.gif 模拟用户打开邮件"
                            >
                              <MailOpen className="w-3.5 h-3.5 text-[#1F7A14]" />
                              模拟打开
                            </button>
                            <button
                              type="button"
                              className="ms-btn ms-btn-sm ms-btn-ghost"
                              onClick={() => openLogDetail(log.id)}
                            >
                              <Eye className="w-3.5 h-3.5" />
                              详情
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Scheduled Jobs Tab */}
      {subTab === 'jobs' && (
        <div className="flex flex-col gap-3">
          <div className="ms-seg self-start" role="group" aria-label={t('common.status')}>
            {(['all', 'pending', 'sent', 'cancelled', 'failed'] as const).map((st) => (
              <button
                key={st}
                type="button"
                aria-pressed={jobStatus === st}
                onClick={() => setJobStatus(st)}
              >
                {st === 'all' ? t('logs.statusAll') : JOB_STATUS_META[st].label}
              </button>
            ))}
          </div>

          <div className="ms-table-wrap">
            <table className="ms-table">
              <thead>
                <tr>
                  <th>收件人</th>
                  <th>站点 / 规则</th>
                  <th>模板</th>
                  <th>状态</th>
                  <th className="text-right">计划发送时间</th>
                  <th className="text-right">操作</th>
                </tr>
              </thead>
              <tbody>
                {loadingJobs ? (
                  <tr>
                    <td colSpan={6} className="text-center py-8 text-[var(--ms-text-placeholder)]">
                      加载中...
                    </td>
                  </tr>
                ) : jobs.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="text-center py-10 text-[var(--ms-text-placeholder)]">
                      暂无匹配的队列任务
                    </td>
                  </tr>
                ) : (
                  jobs.map((job) => {
                    const st = JOB_STATUS_META[job.status] || JOB_STATUS_META.pending;
                    return (
                      <tr key={job.id}>
                        <td className="font-medium text-[var(--ms-text-primary)]">{job.recipient_email}</td>
                        <td>
                          <div className="flex items-center gap-1.5">
                            <span className="ms-pill">
                              {job.site_name || job.site_slug || job.site_id}
                            </span>
                            {job.rule_name && (
                              <span className="text-[12px] text-[var(--ms-text-muted)] truncate max-w-[180px]">
                                {job.rule_name}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="text-[#51565D]">
                          {job.template_name || job.template_key || job.template_id}
                        </td>
                        <td>
                          <span className={`ms-pill ${st.pillClass}`}>{st.label}</span>
                          {job.error_message && (
                            <div className="text-[11px] text-[#B42B26] mt-0.5 max-w-[200px] truncate">
                              {job.error_message}
                            </div>
                          )}
                        </td>
                        <td className="text-right text-[var(--ms-text-muted)] whitespace-nowrap">
                          {formatDateTime(job.run_at)}
                        </td>
                        <td className="text-right">
                          {job.status === 'pending' ? (
                            <button
                              type="button"
                              className="ms-btn ms-btn-sm ms-btn-danger"
                              onClick={() => handleCancelJob(job)}
                            >
                              <XCircle className="w-3.5 h-3.5" />
                              取消
                            </button>
                          ) : (
                            <span className="text-[12px] text-[var(--ms-text-placeholder)]">
                              {job.sent_at ? formatDateTime(job.sent_at) : '—'}
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Log Detail Drawer */}
      <Drawer
        open={detailOpen}
        onClose={() => setDetailOpen(false)}
        title="发送日志详情"
        subtitle={detail ? `Log ID: ${detail.log.id}` : undefined}
      >
        {detailLoading || !detail ? (
          <div className="py-12 text-center text-[var(--ms-text-placeholder)] text-[13px]">加载详情中...</div>
        ) : (
          <div className="flex flex-col gap-5">
            <div className="bg-[var(--ms-surface-subpanel)] rounded-[8px] p-4 border border-[var(--ms-border-card)] flex flex-col gap-2.5 text-[13px]">
              <div className="flex items-center justify-between">
                <span className="text-[var(--ms-text-muted)]">收件人</span>
                <span className="font-medium text-[var(--ms-text-primary)]">{detail.log.recipient_email}</span>
              </div>
              <div className="flex items-center justify-between gap-4">
                <span className="text-[var(--ms-text-muted)] shrink-0">邮件主题</span>
                <span className="font-medium text-[var(--ms-text-primary)] text-right">
                  {detail.log.subject}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[var(--ms-text-muted)]">发件通道</span>
                <span
                  className={`ms-pill ${
                    (PROVIDER_META[detail.log.provider_type] || PROVIDER_META.mock).pillClass
                  }`}
                >
                  {(PROVIDER_META[detail.log.provider_type] || PROVIDER_META.mock).label}
                </span>
              </div>
              {(detail.log.category ||
                detail.log.country ||
                detail.log.locale ||
                detail.log.matched_locale) && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[var(--ms-text-muted)] shrink-0">类别 / 地区 / 命中语言</span>
                  <div className="flex flex-wrap items-center justify-end gap-1.5">
                    {detail.log.category && (
                      <span
                        className={`ms-pill ${
                          EMAIL_CATEGORY_META[detail.log.category].pillClass
                        }`}
                      >
                        {EMAIL_CATEGORY_META[detail.log.category].shortLabel}
                      </span>
                    )}
                    {detail.log.country && (
                      <span className="ms-pill">{formatCountry(detail.log.country)}</span>
                    )}
                    {detail.log.locale && (
                      <span className="ms-pill">请求 {detail.log.locale}</span>
                    )}
                    {detail.log.matched_locale && (
                      <span className="ms-pill ms-pill-acc">
                        命中 {detail.log.matched_locale}
                      </span>
                    )}
                  </div>
                </div>
              )}
              {detail.log.error_message && (
                <div className="p-2.5 rounded-[6px] bg-[#FDE2E2] text-[#B42B26] text-[12px]">
                  <strong>发送失败原因：</strong>
                  {detail.log.error_message}
                </div>
              )}
              <div className="flex items-center justify-between">
                <span className="text-[var(--ms-text-muted)]">发送时间</span>
                <span className="text-[var(--ms-text-primary)]">{formatFullDateTime(detail.log.created_at)}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[var(--ms-text-muted)]">首次 / 最近打开</span>
                <span className="text-[var(--ms-text-primary)]">
                  {formatDateTime(detail.log.first_opened_at)} /{' '}
                  {formatDateTime(detail.log.last_opened_at)}
                </span>
              </div>
            </div>

            {/* Stats & Pixel Action */}
            <div className="grid grid-cols-2 gap-3">
              <div className="ms-kpi !p-3">
                <span className="text-[12px] text-[var(--ms-text-muted)] flex items-center gap-1">
                  <MailOpen className="w-3.5 h-3.5 text-[#1F7A14]" />
                  累计打开
                </span>
                <span className="text-[22px] font-semibold text-[var(--ms-text-primary)]">
                  {detail.log.open_count}
                </span>
              </div>
              <div className="ms-kpi !p-3">
                <span className="text-[12px] text-[var(--ms-text-muted)] flex items-center gap-1">
                  <MousePointerClick className="w-3.5 h-3.5 text-[#7F3BF5]" />
                  累计点击
                </span>
                <span className="text-[22px] font-semibold text-[var(--ms-text-primary)]">
                  {detail.log.click_count}
                </span>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 p-3 rounded-[6px] bg-[var(--ms-accent-tint)] border border-[var(--ms-accent-border)]">
              <div className="min-w-0">
                <div className="text-[12px] font-medium text-[var(--ms-info-fg)]">打开追踪像素 URL</div>
                <code className="text-[11px] text-[var(--ms-accent-hover)] break-all">
                  {`${api.baseUrl}/t/o/${detail.log.id}.gif`}
                </code>
              </div>
              <button
                type="button"
                className="ms-btn ms-btn-sm ms-btn-primary shrink-0"
                disabled={simulatingOpen === detail.log.id}
                onClick={() => handleSimulateOpen(detail.log.id)}
              >
                模拟打开
              </button>
            </div>

            {/* Tracking Events Timeline */}
            <div>
              <h4 className="text-[13px] font-semibold text-[var(--ms-text-primary)] mb-2.5 mt-0">
                互动追踪时间线 ({detail.tracking_events.length})
              </h4>
              {detail.tracking_events.length === 0 ? (
                <div className="text-[12px] text-[var(--ms-text-placeholder)] bg-[var(--ms-surface-subpanel)] rounded-[6px] p-4 text-center">
                  尚未记录到打开或点击事件，可点击上方「模拟打开」立即测试
                </div>
              ) : (
                <div className="flex flex-col gap-2">
                  {detail.tracking_events.map((ev) => (
                    <div
                      key={ev.id}
                      className="flex items-start gap-2.5 p-2.5 rounded-[6px] border border-[var(--ms-border-card)] text-[12px]"
                    >
                      {ev.event_type === 'open' ? (
                        <CheckCircle2 className="w-4 h-4 text-[#2EA121] shrink-0 mt-0.5" />
                      ) : (
                        <ExternalLink className="w-4 h-4 text-[#7F3BF5] shrink-0 mt-0.5" />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium text-[var(--ms-text-primary)]">
                            {ev.event_type === 'open' ? '邮件被打开 (Open Pixel)' : '点击链接 (Click)'}
                          </span>
                          <span className="text-[var(--ms-text-placeholder)] inline-flex items-center gap-1 shrink-0">
                            <Clock className="w-3 h-3" />
                            {formatFullDateTime(ev.created_at)}
                          </span>
                        </div>
                        {ev.target_url && (
                          <div className="text-[var(--ms-accent)] truncate mt-0.5">{ev.target_url}</div>
                        )}
                        {ev.user_agent && (
                          <div className="text-[11px] text-[var(--ms-text-placeholder)] truncate mt-0.5">
                            UA: {ev.user_agent}
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </Drawer>
    </div>
  );
}
