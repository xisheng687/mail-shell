import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Plus,
  CalendarRange,
  Play,
  XCircle,
  List,
  Clock,
  Users,
  FileCode2,
  Globe2,
  Filter,
} from 'lucide-react';
import type {
  CampaignStatus,
  CampaignWithDetails,
  Segment,
  Site,
  TemplateWithStats,
} from '@shared/types';
import type { MailShellApi } from '../lib/api';
import {
  CAMPAIGN_STATUS_META,
  COUNTRY_META,
  formatCondition,
  formatCountry,
  formatFullDateTime,
  formatYearMonth,
  LOCALE_PRESETS,
} from '../lib/format';
import { Drawer } from '../components/Drawer';
import { useToast } from '../components/Toast';
import { useI18n } from '../i18n';

interface CampaignsPageProps {
  api: MailShellApi;
  sites: Site[];
  selectedSiteId: string;
  refreshKey: number;
  onDataChanged: () => void;
}

export function CampaignsPage({
  api,
  sites,
  selectedSiteId,
  refreshKey,
  onDataChanged,
}: CampaignsPageProps) {
  const toast = useToast();
  const { t } = useI18n();
  const [campaigns, setCampaigns] = useState<CampaignWithDetails[]>([]);
  const [templates, setTemplates] = useState<TemplateWithStats[]>([]);
  const [segments, setSegments] = useState<Segment[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<'all' | CampaignStatus>('all');
  const [viewMode, setViewMode] = useState<'timeline' | 'table'>('timeline');
  const [runningId, setRunningId] = useState<string | null>(null);

  // Create Drawer
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [siteId, setSiteId] = useState('');
  const [name, setName] = useState('');
  const [templateId, setTemplateId] = useState('');
  const [segmentId, setSegmentId] = useState('');
  const [targetCountry, setTargetCountry] = useState('');
  const [targetLocale, setTargetLocale] = useState('');
  const [scheduledLocal, setScheduledLocal] = useState('');
  const [saving, setSaving] = useState(false);

  const siteMap = useMemo(() => {
    const m = new Map<string, Site>();
    sites.forEach((s) => m.set(s.id, s));
    return m;
  }, [sites]);

  const segmentMap = useMemo(() => {
    const m = new Map<string, Segment>();
    segments.forEach((s) => m.set(s.id, s));
    return m;
  }, [segments]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [campRes, tplRes, segRes] = await Promise.all([
        api.listCampaigns({
          siteId: selectedSiteId || undefined,
          status: statusFilter,
        }),
        api.listTemplates(),
        api.listSegments().catch(() => ({ segments: [] })),
      ]);
      setCampaigns(campRes.campaigns);
      setTemplates(tplRes.templates);
      setSegments(segRes.segments);
    } catch (err) {
      toast(err instanceof Error ? err.message : '加载排期计划失败', 'error');
    } finally {
      setLoading(false);
    }
  }, [api, selectedSiteId, statusFilter, toast]);

  useEffect(() => {
    load();
  }, [load, refreshKey]);

  const siteTemplates = useMemo(
    () =>
      templates.filter(
        (t) =>
          (!siteId || t.site_id === siteId) && (t.category || 'marketing') === 'marketing',
      ),
    [templates, siteId],
  );

  const siteSegments = useMemo(
    () => segments.filter((s) => !siteId || s.site_id === siteId),
    [segments, siteId],
  );

  const openCreate = () => {
    const defaultSite = selectedSiteId || sites[0]?.id || '';
    const firstTpl =
      templates.find(
        (t) => t.site_id === defaultSite && (t.category || 'marketing') === 'marketing',
      ) || templates.find((t) => (t.category || 'marketing') === 'marketing');
    const nextMonth = new Date(Date.now() + 30 * 86400 * 1000);
    const localStr = new Date(nextMonth.getTime() - nextMonth.getTimezoneOffset() * 60000)
      .toISOString()
      .slice(0, 16);

    setSiteId(defaultSite);
    setName('');
    setTemplateId(firstTpl?.id || '');
    setSegmentId('');
    setTargetCountry('');
    setTargetLocale('');
    setScheduledLocal(localStr);
    setDrawerOpen(true);
  };

  const handleSave = async () => {
    if (!siteId || !name.trim() || !templateId || !scheduledLocal) {
      toast('请填写排期名称、站点、发送模板和计划时间', 'error');
      return;
    }
    const parsedDate = new Date(scheduledLocal);
    if (Number.isNaN(parsedDate.getTime())) {
      toast('计划发送时间格式无效', 'error');
      return;
    }
    setSaving(true);
    try {
      await api.createCampaign({
        site_id: siteId,
        name: name.trim(),
        template_id: templateId,
        segment_id: segmentId || null,
        target_country: targetCountry || null,
        target_locale: targetLocale || null,
        scheduled_at: parsedDate.toISOString(),
      });
      toast(`已创建排期计划「${name.trim()}」`, 'success');
      setDrawerOpen(false);
      await load();
      onDataChanged();
    } catch (err) {
      toast(err instanceof Error ? err.message : '创建排期失败', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleRunNow = async (c: CampaignWithDetails) => {
    if (!window.confirm(`确定立即启动排期「${c.name}」并按页入队发送吗？`)) return;
    setRunningId(c.id);
    try {
      const res = await api.runCampaignNow(c.id);
      const sentNum = typeof res.sent === 'number' ? res.sent : 0;
      toast(
        sentNum > 0
          ? `排期「${c.name}」已执行：发送 ${sentNum} 封，失败 ${res.failed ?? 0} 封`
          : `排期「${c.name}」已进入分批入队发送（受众按页入队并遵守静默时段）`,
        'success',
      );
      await load();
      onDataChanged();
    } catch (err) {
      toast(err instanceof Error ? err.message : '立即执行失败', 'error');
    } finally {
      setRunningId(null);
    }
  };

  const handleCancel = async (c: CampaignWithDetails) => {
    if (!window.confirm(`确定取消排期「${c.name}」吗？`)) return;
    try {
      await api.cancelCampaign(c.id);
      toast(`已取消排期「${c.name}」`, 'success');
      await load();
      onDataChanged();
    } catch (err) {
      toast(err instanceof Error ? err.message : '取消排期失败', 'error');
    }
  };

  // Group campaigns by YYYY 年 MM 月 sorted chronologically
  const groupedByMonth = useMemo(() => {
    const sorted = [...campaigns].sort(
      (a, b) => new Date(a.scheduled_at).getTime() - new Date(b.scheduled_at).getTime(),
    );
    const groups = new Map<string, CampaignWithDetails[]>();
    sorted.forEach((c) => {
      const key = formatYearMonth(c.scheduled_at);
      const list = groups.get(key) || [];
      list.push(c);
      groups.set(key, list);
    });
    return Array.from(groups.entries());
  }, [campaigns]);

  return (
    <div className="flex flex-col gap-4">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="ms-seg" role="group" aria-label={t('common.status')}>
          {(['all', 'scheduled', 'sending', 'sent', 'cancelled'] as const).map((st) => (
            <button
              key={st}
              type="button"
              aria-pressed={statusFilter === st}
              onClick={() => setStatusFilter(st)}
            >
              {st === 'all'
                ? t('common.all')
                : st === 'scheduled'
                  ? t('campaigns.statusScheduled')
                  : st === 'sending'
                    ? t('campaigns.statusSending')
                    : st === 'sent'
                      ? t('campaigns.statusSent')
                      : t('campaigns.statusCancelled')}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <div className="ms-seg">
            <button
              type="button"
              aria-pressed={viewMode === 'timeline'}
              onClick={() => setViewMode('timeline')}
            >
              <CalendarRange className="w-4 h-4" strokeWidth={1.75} />
              {t('campaigns.scheduleAt')}
            </button>
            <button
              type="button"
              aria-pressed={viewMode === 'table'}
              onClick={() => setViewMode('table')}
            >
              <List className="w-4 h-4" strokeWidth={1.75} />
              {t('common.all')}
            </button>
          </div>

          <button type="button" className="ms-btn ms-btn-primary" onClick={openCreate}>
            <Plus className="w-4 h-4" strokeWidth={2} />
            {t('campaigns.createBtn')}
          </button>
        </div>
      </div>

      {/* Content */}
      {loading ? (
        <div className="flex flex-col gap-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="ms-panel h-[108px] animate-pulse bg-[var(--ms-surface-subpanel)]" />
          ))}
        </div>
      ) : campaigns.length === 0 ? (
        <div className="ms-panel py-12 flex flex-col items-center justify-center text-center gap-2">
          <CalendarRange className="w-8 h-8 text-[#BBBFC4]" />
          <div className="text-[14px] font-medium text-[var(--ms-text-primary)]">暂无排期计划</div>
          <div className="text-[12px] text-[var(--ms-text-muted)]">
            提前规划未来数月甚至全年的节日关怀、开学季提醒、续费与版本更新邮件
          </div>
          <button type="button" className="ms-btn ms-btn-primary mt-2" onClick={openCreate}>
            <Plus className="w-4 h-4" />
            新建排期
          </button>
        </div>
      ) : viewMode === 'timeline' ? (
        <div className="flex flex-col gap-5">
          {groupedByMonth.map(([monthLabel, list]) => (
            <div key={monthLabel} className="flex flex-col gap-2.5">
              <div className="flex items-center gap-2">
                <span className="text-[13px] font-semibold text-[var(--ms-text-primary)] bg-[#F2F3F5] px-2.5 py-0.5 rounded-[6px]">
                  {monthLabel}
                </span>
                <span className="text-[12px] text-[var(--ms-text-placeholder)]">{list.length} 场排期</span>
                <div className="flex-1 h-px bg-[var(--ms-divider)]" />
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                {list.map((c) => {
                  const st = CAMPAIGN_STATUS_META[c.status] || CAMPAIGN_STATUS_META.scheduled;
                  const site = siteMap.get(c.site_id);
                  return (
                    <div key={c.id} className="ms-panel flex flex-col justify-between gap-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <h3 className="text-[15px] font-medium text-[var(--ms-text-primary)] m-0 truncate">
                              {c.name}
                            </h3>
                            <span className={`ms-pill ${st.pillClass}`}>{st.label}</span>
                            {c.status === 'sending' && c.audience_done === false && (
                              <span className="ms-pill ms-pill-warn">分批入队中</span>
                            )}
                          </div>
                          <div className="flex items-center gap-2 mt-1.5 text-[12px] text-[var(--ms-text-muted)]">
                            <Clock className="w-3.5 h-3.5 text-[var(--ms-accent)] shrink-0" />
                            <span>{formatFullDateTime(c.scheduled_at)}</span>
                          </div>
                        </div>

                        <span className="ms-pill shrink-0">
                          {c.site_name || site?.name || c.site_id}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 text-[12px]">
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[var(--ms-accent-tint)] text-[var(--ms-info-fg)]">
                          <FileCode2 className="w-3 h-3" />
                          {c.template_name || c.template_key || c.template_id}
                        </span>
                        {(c.segment_name || (c.segment_id && segmentMap.get(c.segment_id))) && (
                          <span className="ms-pill ms-pill-good">
                            <Users className="w-3 h-3" />
                            分群: {c.segment_name || segmentMap.get(c.segment_id!)?.name}
                          </span>
                        )}
                        {c.target_country && (
                          <span className="ms-pill">
                            <Globe2 className="w-3 h-3" />
                            {formatCountry(c.target_country)}
                          </span>
                        )}
                        {c.target_locale && (
                          <span className="ms-pill ms-pill-purple">{c.target_locale}</span>
                        )}
                        {c.target_filter &&
                          c.target_filter.map((f, idx) => (
                            <span key={idx} className="ms-pill">
                              <Filter className="w-3 h-3" />
                              {formatCondition(f)}
                            </span>
                          ))}
                      </div>

                      <div className="flex items-center justify-between pt-2.5 border-t border-[var(--ms-divider)] text-[12px]">
                        <span className="text-[var(--ms-text-muted)] inline-flex items-center gap-1">
                          <Users className="w-3.5 h-3.5" />
                          已发送 <strong className="text-[var(--ms-text-primary)]">{c.sent_count}</strong> / 预计{' '}
                          {c.total_recipients || '按匹配用户'}
                        </span>

                        {c.status === 'scheduled' && (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              className="ms-btn ms-btn-sm"
                              disabled={runningId === c.id}
                              onClick={() => handleRunNow(c)}
                            >
                              <Play className="w-3 h-3 text-[var(--ms-accent)]" />
                              {runningId === c.id ? '发送中...' : '立即执行'}
                            </button>
                            <button
                              type="button"
                              className="ms-btn ms-btn-sm ms-btn-danger"
                              onClick={() => handleCancel(c)}
                            >
                              <XCircle className="w-3 h-3" />
                              取消
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="ms-table-wrap">
          <table className="ms-table">
            <thead>
              <tr>
                <th>排期名称</th>
                <th>站点</th>
                <th>发送模板</th>
                <th>目标群体</th>
                <th>状态</th>
                <th className="text-right">已发 / 预计</th>
                <th className="text-right">计划发送时间</th>
                <th className="text-right">操作</th>
              </tr>
            </thead>
            <tbody>
              {campaigns.map((c) => {
                const st = CAMPAIGN_STATUS_META[c.status] || CAMPAIGN_STATUS_META.scheduled;
                const site = siteMap.get(c.site_id);
                return (
                  <tr key={c.id}>
                    <td className="font-medium text-[var(--ms-text-primary)]">{c.name}</td>
                    <td>
                      <span className="ms-pill">{c.site_name || site?.name || c.site_id}</span>
                    </td>
                    <td className="text-[#51565D]">
                      {c.template_name || c.template_key || c.template_id}
                    </td>
                    <td>
                      <div className="flex flex-wrap gap-1">
                        {c.target_country ? (
                          <span className="ms-pill">{formatCountry(c.target_country)}</span>
                        ) : (
                          <span className="ms-pill">全地区</span>
                        )}
                        {c.target_locale && (
                          <span className="ms-pill ms-pill-purple">{c.target_locale}</span>
                        )}
                      </div>
                    </td>
                    <td>
                      <span className={`ms-pill ${st.pillClass}`}>{st.label}</span>
                    </td>
                    <td className="text-right">
                      {c.sent_count} / {c.total_recipients || '—'}
                    </td>
                    <td className="text-right text-[var(--ms-text-muted)] whitespace-nowrap">
                      {formatFullDateTime(c.scheduled_at)}
                    </td>
                    <td className="text-right whitespace-nowrap">
                      {c.status === 'scheduled' ? (
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            className="ms-btn ms-btn-sm"
                            disabled={runningId === c.id}
                            onClick={() => handleRunNow(c)}
                          >
                            执行
                          </button>
                          <button
                            type="button"
                            className="ms-btn ms-btn-sm ms-btn-danger"
                            onClick={() => handleCancel(c)}
                          >
                            取消
                          </button>
                        </div>
                      ) : (
                        <span className="text-[12px] text-[var(--ms-text-placeholder)]">—</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Create Campaign Drawer */}
      <Drawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title="新建排期计划"
        subtitle="支持提前 1 年以上安排定投邮件，到达时间后由 Cron 自动向匹配订阅用户发送"
        footer={
          <>
            <button type="button" className="ms-btn" onClick={() => setDrawerOpen(false)}>
              取消
            </button>
            <button
              type="button"
              className="ms-btn ms-btn-primary"
              onClick={handleSave}
              disabled={saving}
            >
              {saving ? '保存中...' : '保存排期'}
            </button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <label className="flex flex-col gap-1">
            <span className="text-[12px] font-medium text-[var(--ms-text-primary)]">排期名称</span>
            <input
              className="ms-input"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="例如：2027 秋季开学季产品更新通知"
            />
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-[12px] font-medium text-[var(--ms-text-primary)]">所属站点</span>
            <select
              className="ms-select"
              value={siteId}
              onChange={(e) => {
                const nextSite = e.target.value;
                setSiteId(nextSite);
                const first = templates.find((t) => t.site_id === nextSite);
                if (first) setTemplateId(first.id);
              }}
            >
              {sites.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.slug})
                </option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-[12px] font-medium text-[var(--ms-text-primary)]">
              发送模板（仅限营销类 Marketing 模板）
            </span>
            <select
              className="ms-select"
              value={templateId}
              onChange={(e) => setTemplateId(e.target.value)}
            >
              <option value="">请选择营销模板</option>
              {siteTemplates.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} ({t.key})
                </option>
              ))}
            </select>
            <span className="text-[11px] text-[var(--ms-text-placeholder)]">
              交易类模板仅通过事件规则即时触发；排期群发自动按每位用户的语言选择变体并遵守本地静默时段
            </span>
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-[12px] font-medium text-[var(--ms-text-primary)]">
              绑定人群分群 Segment（可选，支持动态分群与行为频次筛选）
            </span>
            <select
              className="ms-select"
              value={segmentId}
              onChange={(e) => setSegmentId(e.target.value)}
            >
              <option value="">不限定分群（默认按下方地区/语言筛选）</option>
              {siteSegments.map((seg) => (
                <option key={seg.id} value={seg.id}>
                  {seg.name}（预计 {seg.cached_count} 人 · {seg.key}）
                </option>
              ))}
            </select>
          </label>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="flex flex-col gap-1">
              <span className="text-[12px] font-medium text-[var(--ms-text-primary)]">
                受众筛选：国家 / 地区 (可选)
              </span>
              <select
                className="ms-select"
                value={targetCountry}
                onChange={(e) => setTargetCountry(e.target.value)}
              >
                <option value="">全部地区</option>
                {Object.entries(COUNTRY_META)
                  .filter(([k]) => k !== 'UNKNOWN')
                  .map(([code, meta]) => (
                    <option key={code} value={code}>
                      {meta.code} · {meta.label}
                    </option>
                  ))}
              </select>
            </label>

            <label className="flex flex-col gap-1">
              <span className="text-[12px] font-medium text-[var(--ms-text-primary)]">
                受众筛选：语言 Locale (可选)
              </span>
              <select
                className="ms-select"
                value={targetLocale}
                onChange={(e) => setTargetLocale(e.target.value)}
              >
                <option value="">全部语言（按用户 locale 自动匹配）</option>
                {LOCALE_PRESETS.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <label className="flex flex-col gap-1">
            <span className="text-[12px] font-medium text-[var(--ms-text-primary)]">计划发送日期与时间</span>
            <input
              type="datetime-local"
              className="ms-input"
              value={scheduledLocal}
              onChange={(e) => setScheduledLocal(e.target.value)}
            />
            <span className="text-[11px] text-[var(--ms-text-placeholder)]">
              已退订 (unsubscribed) 的用户会在发送时自动跳过
            </span>
          </label>
        </div>
      </Drawer>
    </div>
  );
}
