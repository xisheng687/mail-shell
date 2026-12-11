import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Plus,
  ArrowRight,
  Clock,
  ShieldOff,
  FileCode2,
  Zap,
  Pencil,
  Trash2,
  Workflow,
  Filter,
  Eye,
  X,
  Users,
  ShieldCheck,
} from 'lucide-react';
import type {
  ConditionOp,
  EmailCategory,
  RuleCondition,
  RuleWithTemplate,
  Segment,
  Site,
  TemplateWithStats,
} from '@shared/types';
import type { MailShellApi } from '../lib/api';
import {
  COMMON_CONDITION_FIELDS,
  COMMON_EVENTS,
  CONDITION_OP_META,
  DELAY_PRESETS,
  EMAIL_CATEGORY_META,
  formatCondition,
  formatDelay,
} from '../lib/format';
import { Drawer, Modal } from '../components/Drawer';
import { useToast } from '../components/Toast';
import { useI18n } from '../i18n';
import { Badge, Button, SegmentedControl } from '../ui';

interface RulesPageProps {
  api: MailShellApi;
  sites: Site[];
  selectedSiteId: string;
  refreshKey: number;
  mode?: EmailCategory;
  onDataChanged: () => void;
}

const CONDITION_OPS: ConditionOp[] = ['eq', 'neq', 'in', 'contains', 'gt', 'lt', 'exists'];

const CONDITION_PRESETS: Array<{ label: string; cond: RuleCondition }> = [
  { label: '+ 仅 TW/HK 地区', cond: { field: 'country', op: 'in', value: ['TW', 'HK'] } },
  { label: '+ 未创建工作区', cond: { field: 'has_workspace', op: 'eq', value: false } },
  { label: '+ 未邀请团队成员', cond: { field: 'has_team_members', op: 'eq', value: false } },
  { label: '+ 免费版用户', cond: { field: 'plan', op: 'eq', value: 'free' } },
];

function serializeCondValue(val: RuleCondition['value']): string {
  if (val === undefined || val === null) return '';
  if (Array.isArray(val)) return val.join(', ');
  return String(val);
}

function parseCondValue(op: ConditionOp, raw: string): RuleCondition['value'] {
  if (op === 'exists') return true;
  if (op === 'in') {
    return raw
      .split(/[,，]/)
      .map((s) => s.trim())
      .filter(Boolean);
  }
  const trimmed = raw.trim();
  if (trimmed === 'true') return true;
  if (trimmed === 'false') return false;
  if ((op === 'gt' || op === 'lt') && trimmed !== '' && !Number.isNaN(Number(trimmed))) {
    return Number(trimmed);
  }
  return trimmed;
}

export function RulesPage({
  api,
  sites,
  selectedSiteId,
  refreshKey,
  mode: initialMode,
  onDataChanged,
}: RulesPageProps) {
  const toast = useToast();
  const { t } = useI18n();
  const [activeMode, setActiveMode] = useState<EmailCategory>(initialMode || 'marketing');
  useEffect(() => {
    if (initialMode) setActiveMode(initialMode);
  }, [initialMode]);
  const mode = activeMode;
  const [rules, setRules] = useState<RuleWithTemplate[]>([]);
  const [templates, setTemplates] = useState<TemplateWithStats[]>([]);
  const [segments, setSegments] = useState<Segment[]>([]);
  const [loading, setLoading] = useState(true);

  // Quick template preview modal
  const [previewTpl, setPreviewTpl] = useState<TemplateWithStats | null>(null);

  // Drawer state
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editingRule, setEditingRule] = useState<RuleWithTemplate | null>(null);
  const [siteId, setSiteId] = useState('');
  const [name, setName] = useState('');
  const [triggerEvent, setTriggerEvent] = useState('user.signup');
  const [templateId, setTemplateId] = useState('');
  const [segmentId, setSegmentId] = useState('');
  const [delayMinutes, setDelayMinutes] = useState<number>(0);
  const [cancelOnEvent, setCancelOnEvent] = useState('');
  const [conditions, setConditions] = useState<Array<{ field: string; op: ConditionOp; rawValue: string }>>([]);
  const [useDataHook, setUseDataHook] = useState(false);
  const [enabled, setEnabled] = useState(true);
  const [saving, setSaving] = useState(false);

  const siteMap = useMemo(() => {
    const m = new Map<string, Site>();
    sites.forEach((s) => m.set(s.id, s));
    return m;
  }, [sites]);

  const templateMap = useMemo(() => {
    const m = new Map<string, TemplateWithStats>();
    templates.forEach((t) => m.set(t.id, t));
    return m;
  }, [templates]);

  const segmentMap = useMemo(() => {
    const m = new Map<string, Segment>();
    segments.forEach((s) => m.set(s.id, s));
    return m;
  }, [segments]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [rulesRes, tplRes, segRes] = await Promise.all([
        api.listRules(selectedSiteId || undefined),
        api.listTemplates(),
        api.listSegments().catch(() => ({ segments: [] })),
      ]);
      setRules(rulesRes.rules);
      setTemplates(tplRes.templates);
      setSegments(segRes.segments);
    } catch (err) {
      toast(err instanceof Error ? err.message : '加载规则失败', 'error');
    } finally {
      setLoading(false);
    }
  }, [api, selectedSiteId, toast]);

  useEffect(() => {
    load();
  }, [load, refreshKey]);

  const siteTemplates = useMemo(
    () =>
      templates.filter((t) => {
        if (siteId && t.site_id !== siteId) return false;
        if (mode && (t.category || 'marketing') !== mode) return false;
        return true;
      }),
    [templates, siteId, mode],
  );

  const siteSegments = useMemo(
    () => segments.filter((s) => !siteId || s.site_id === siteId),
    [segments, siteId],
  );

  const visibleRules = useMemo(() => {
    if (!mode) return rules;
    return rules.filter((r) => {
      const tpl = templateMap.get(r.template_id);
      const cat = r.category || r.template_category || tpl?.category || 'marketing';
      return cat === mode;
    });
  }, [rules, mode, templateMap]);

  const openCreate = () => {
    const defaultSite = selectedSiteId || sites[0]?.id || '';
    const matchingTpls = templates.filter(
      (t) => t.site_id === defaultSite && (!mode || (t.category || 'marketing') === mode),
    );
    const firstTpl =
      matchingTpls[0] ||
      templates.find((t) => !mode || (t.category || 'marketing') === mode) ||
      templates[0];
    setEditingRule(null);
    setSiteId(defaultSite);
    setName('');
    setTriggerEvent(mode === 'transactional' ? 'auth.otp_requested' : 'user.signup');
    setTemplateId(firstTpl?.id || '');
    setSegmentId('');
    setDelayMinutes(0);
    setCancelOnEvent('');
    setConditions([]);
    setUseDataHook(false);
    setEnabled(true);
    setDrawerOpen(true);
  };

  const openEdit = (rule: RuleWithTemplate) => {
    setEditingRule(rule);
    setSiteId(rule.site_id);
    setName(rule.name);
    setTriggerEvent(rule.trigger_event);
    setTemplateId(rule.template_id);
    setSegmentId(rule.segment_id || '');
    setDelayMinutes(rule.delay_minutes);
    setCancelOnEvent(rule.cancel_on_event || '');
    setConditions(
      (rule.conditions || []).map((c) => ({
        field: c.field,
        op: c.op,
        rawValue: serializeCondValue(c.value),
      })),
    );
    setUseDataHook(Boolean(rule.use_data_hook));
    setEnabled(rule.enabled);
    setDrawerOpen(true);
  };

  const addConditionRow = (preset?: RuleCondition) => {
    setConditions((prev) => [
      ...prev,
      preset
        ? { field: preset.field, op: preset.op, rawValue: serializeCondValue(preset.value) }
        : { field: 'country', op: 'eq', rawValue: 'TW' },
    ]);
  };

  const updateConditionRow = (
    idx: number,
    patch: Partial<{ field: string; op: ConditionOp; rawValue: string }>,
  ) => {
    setConditions((prev) => prev.map((row, i) => (i === idx ? { ...row, ...patch } : row)));
  };

  const removeConditionRow = (idx: number) => {
    setConditions((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleToggle = async (rule: RuleWithTemplate) => {
    try {
      await api.updateRule(rule.id, { enabled: !rule.enabled });
      setRules((prev) =>
        prev.map((r) => (r.id === rule.id ? { ...r, enabled: !rule.enabled } : r)),
      );
      toast(rule.enabled ? `已暂停规则「${rule.name}」` : `已启用规则「${rule.name}」`, 'success');
      onDataChanged();
    } catch (err) {
      toast(err instanceof Error ? err.message : '切换状态失败', 'error');
    }
  };

  const handleDelete = async (rule: RuleWithTemplate) => {
    if (!window.confirm(`确定删除自动化规则「${rule.name}」吗？`)) return;
    try {
      await api.deleteRule(rule.id);
      toast('规则已删除', 'success');
      await load();
      onDataChanged();
    } catch (err) {
      toast(err instanceof Error ? err.message : '删除规则失败', 'error');
    }
  };

  const handleSave = async () => {
    if (!siteId || !name.trim() || !triggerEvent.trim() || !templateId) {
      toast('请完整填写规则名称、站点、触发事件与发送模板', 'error');
      return;
    }
    const builtConditions: RuleCondition[] = conditions
      .filter((c) => c.field.trim())
      .map((c) => ({
        field: c.field.trim(),
        op: c.op,
        value: parseCondValue(c.op, c.rawValue),
      }));

    setSaving(true);
    try {
      if (editingRule) {
        await api.updateRule(editingRule.id, {
          name: name.trim(),
          trigger_event: triggerEvent.trim(),
          template_id: templateId,
          segment_id: mode === 'transactional' ? null : segmentId || null,
          delay_minutes: Math.max(0, Number(delayMinutes) || 0),
          cancel_on_event: cancelOnEvent.trim() || null,
          conditions: builtConditions,
          use_data_hook: delayMinutes > 0 ? useDataHook : false,
          enabled,
        });
        toast('规则已更新', 'success');
      } else {
        await api.createRule({
          site_id: siteId,
          name: name.trim(),
          trigger_event: triggerEvent.trim(),
          template_id: templateId,
          segment_id: mode === 'transactional' ? null : segmentId || null,
          delay_minutes: Math.max(0, Number(delayMinutes) || 0),
          cancel_on_event: cancelOnEvent.trim() || null,
          conditions: builtConditions,
          use_data_hook: delayMinutes > 0 ? useDataHook : false,
          enabled,
        });
        toast('规则已创建', 'success');
      }
      setDrawerOpen(false);
      await load();
      onDataChanged();
    } catch (err) {
      toast(err instanceof Error ? err.message : '保存规则失败', 'error');
    } finally {
      setSaving(false);
    }
  };

  const isTransactional = mode === 'transactional';
  const transactionalCount = rules.filter((r) => {
    const tpl = templateMap.get(r.template_id);
    return (r.category || r.template_category || tpl?.category || 'marketing') === 'transactional';
  }).length;
  const marketingCount = rules.length - transactionalCount;

  const activeCount = rules.filter((r) => r.enabled).length;

  return (
    <div className="flex flex-col gap-4">
      {/* Flagship Automations Header: Apple Segmented Switcher + Live Summary Pills */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SegmentedControl
          role="tablist"
          ariaLabel={t('rules.title')}
          value={activeMode}
          onChange={setActiveMode}
          options={[
            {
              value: 'transactional',
              label: t('rules.tabTransactional'),
              icon: <ShieldCheck className="w-4 h-4" strokeWidth={1.75} />,
              badge: (
                <Badge tone="info" className="!text-[11px]">
                  {transactionalCount}
                </Badge>
              ),
            },
            {
              value: 'marketing',
              label: t('rules.tabMarketing'),
              icon: <Workflow className="w-4 h-4" strokeWidth={1.75} />,
              badge: (
                <Badge tone="purple" className="!text-[11px]">
                  {marketingCount}
                </Badge>
              ),
            },
          ]}
        />

        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="success" className="!h-7 !px-2.5 !text-[12px]">
            {t('common.active')} {activeCount} / {rules.length}
          </Badge>
          <Button variant="primary" className="shrink-0" onClick={openCreate}>
            <Plus className="w-4 h-4" strokeWidth={2} />
            {t('rules.createBtn')}
          </Button>
        </div>
      </div>

      {/* Mode Policy Banner */}
      <div
        className={`flex items-start gap-2.5 px-4 py-3 rounded-[14px] border ${
          isTransactional
            ? 'bg-[var(--ms-accent-tint)] border-[var(--ms-accent-border)]'
            : 'bg-white/80 border-[#0F172A]/[0.08]'
        }`}
      >
        {isTransactional ? (
          <ShieldCheck className="w-4 h-4 text-[var(--ms-accent)] shrink-0 mt-0.5" strokeWidth={1.75} />
        ) : (
          <Workflow className="w-4 h-4 text-[#7F3BF5] shrink-0 mt-0.5" strokeWidth={1.75} />
        )}
        <div className="text-[13px] font-medium text-[var(--ms-text-primary)]">
          {isTransactional
            ? t('rules.policyTransactionalHint')
            : t('rules.policyMarketingHint')}
        </div>
      </div>

      {loading ? (
        <div className="flex flex-col gap-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="ms-panel h-[116px] animate-pulse bg-[var(--ms-surface-subpanel)]" />
          ))}
        </div>
      ) : visibleRules.length === 0 ? (
        <div className="ms-panel py-12 flex flex-col items-center justify-center text-center gap-2">
          <Workflow className="w-8 h-8 text-[#BBBFC4]" />
          <div className="text-[14px] font-medium text-[var(--ms-text-primary)]">
            {isTransactional ? '暂无交易直发规则' : '暂无自动化规则'}
          </div>
          <div className="text-[12px] text-[var(--ms-text-muted)]">
            {isTransactional
              ? '创建第一条交易直发，例如「OTP 验证码」或「订单支付成功发票」'
              : '创建第一条自动化规则，例如「新用户注册 3 天后未创建工作区则自动提醒」'}
          </div>
          <button type="button" className="ms-btn ms-btn-primary mt-2" onClick={openCreate}>
            <Plus className="w-4 h-4" />
            {isTransactional ? '新建交易直发' : '新建自动化规则'}
          </button>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {visibleRules.map((rule) => {
            const site = siteMap.get(rule.site_id);
            const tpl = templateMap.get(rule.template_id);
            const seg = rule.segment_id ? segmentMap.get(rule.segment_id) : null;
            const condList = rule.conditions || [];

            return (
              <div
                key={rule.id}
                className={`ms-panel flex flex-col gap-3 transition-opacity ${
                  rule.enabled ? '' : 'opacity-65 bg-[var(--ms-surface-subpanel)]'
                }`}
              >
                {/* Card Header */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className={`w-2 h-2 rounded-full shrink-0 ${
                        rule.enabled ? 'bg-[#2EA121]' : 'bg-[#BBBFC4]'
                      }`}
                    />
                    <h3 className="text-[15px] font-medium text-[var(--ms-text-primary)] m-0 truncate">
                      {rule.name}
                    </h3>
                    <span className="ms-pill">{rule.site_name || site?.name || rule.site_id}</span>
                    {(() => {
                      const cat =
                        rule.category || rule.template_category || tpl?.category || 'marketing';
                      const meta = EMAIL_CATEGORY_META[cat];
                      return (
                        <span
                          className={`ms-pill ${meta.pillClass}`}
                          title={meta.policyHint}
                        >
                          {meta.shortLabel}
                        </span>
                      );
                    })()}
                    {rule.use_data_hook && (
                      <span className="ms-pill ms-pill-warn" title="发送前自动向业务方拉取最新变量或跳过">
                        Data Hook
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5">
                    {tpl && (
                      <button
                        type="button"
                        className="ms-btn ms-btn-sm ms-btn-ghost"
                        onClick={() => setPreviewTpl(tpl)}
                        title="快速预览此规则发送的邮件模板"
                      >
                        <Eye className="w-3.5 h-3.5 text-[var(--ms-accent)]" />
                        预览模板
                      </button>
                    )}
                    <button
                      type="button"
                      role="switch"
                      aria-checked={rule.enabled}
                      onClick={() => handleToggle(rule)}
                      className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors cursor-pointer border-0 mx-1 ${
                        rule.enabled ? 'bg-[var(--ms-accent)]' : 'bg-[#BBBFC4]'
                      }`}
                      title={rule.enabled ? '点击暂停规则' : '点击启用规则'}
                    >
                      <span
                        className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                          rule.enabled ? 'translate-x-[18px]' : 'translate-x-[3px]'
                        }`}
                      />
                    </button>
                    <button
                      type="button"
                      className="ms-btn ms-btn-sm ms-btn-ghost"
                      onClick={() => openEdit(rule)}
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      编辑
                    </button>
                    <button
                      type="button"
                      className="ms-btn ms-btn-sm ms-btn-ghost ms-btn-danger"
                      onClick={() => handleDelete(rule)}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Visual Flow Pipeline */}
                <div className="flex flex-wrap items-center gap-2 text-[12px] bg-[var(--ms-surface-subpanel)] rounded-[6px] px-3.5 py-2.5 border border-[var(--ms-border-card)]">
                  {/* Trigger */}
                  <div className="inline-flex items-center gap-1.5 bg-white border border-[var(--ms-border-card)] rounded-[6px] px-2.5 py-1">
                    <Zap className="w-3.5 h-3.5 text-[var(--ms-accent)]" />
                    <span className="text-[var(--ms-text-muted)]">触发</span>
                    <code className="font-mono font-medium text-[var(--ms-text-primary)]">
                      {rule.trigger_event}
                    </code>
                  </div>

                  {/* V1.3 Bound Segment */}
                  {(seg || rule.segment_name) && (
                    <>
                      <ArrowRight className="w-3.5 h-3.5 text-[var(--ms-text-placeholder)] shrink-0" />
                      <div className="inline-flex items-center gap-1.5 bg-[#D9F5D6]/60 border border-[#2EA121]/30 rounded-[6px] px-2.5 py-1 text-[#1F7A14]">
                        <Users className="w-3.5 h-3.5 shrink-0" />
                        <span className="font-medium">
                          分群: {rule.segment_name || seg?.name}
                        </span>
                      </div>
                    </>
                  )}

                  {/* V1.1 Attribute Conditions */}
                  {condList.length > 0 && (
                    <>
                      <ArrowRight className="w-3.5 h-3.5 text-[var(--ms-text-placeholder)] shrink-0" />
                      <div className="inline-flex flex-wrap items-center gap-1 bg-[#EFE6FE]/60 border border-[#7F3BF5]/25 rounded-[6px] px-2.5 py-1 text-[#5B21B6]">
                        <Filter className="w-3.5 h-3.5 shrink-0 text-[#7F3BF5]" />
                        {condList.map((c, idx) => (
                          <span key={idx} className="inline-flex items-center gap-1">
                            {idx > 0 && <span className="text-[#7F3BF5]/60 font-medium">且</span>}
                            <code className="font-mono text-[11px] bg-white/80 px-1.5 py-0 rounded">
                              {formatCondition(c)}
                            </code>
                          </span>
                        ))}
                      </div>
                    </>
                  )}

                  <ArrowRight className="w-3.5 h-3.5 text-[var(--ms-text-placeholder)] shrink-0" />

                  {/* Delay */}
                  <div className="inline-flex items-center gap-1.5 bg-white border border-[var(--ms-border-card)] rounded-[6px] px-2.5 py-1">
                    <Clock className="w-3.5 h-3.5 text-[#FF8800]" />
                    <span className="font-medium text-[var(--ms-text-primary)]">
                      {formatDelay(rule.delay_minutes)}
                    </span>
                  </div>

                  {/* Optional Cancel Condition */}
                  {rule.cancel_on_event && (
                    <>
                      <ArrowRight className="w-3.5 h-3.5 text-[var(--ms-text-placeholder)] shrink-0" />
                      <div className="inline-flex items-center gap-1.5 bg-[#FDE2E2]/55 border border-[#F54A45]/25 rounded-[6px] px-2.5 py-1 text-[#B42B26]">
                        <ShieldOff className="w-3.5 h-3.5" />
                        <span>若发生</span>
                        <code className="font-mono font-medium">{rule.cancel_on_event}</code>
                        <span>则取消</span>
                      </div>
                    </>
                  )}

                  <ArrowRight className="w-3.5 h-3.5 text-[var(--ms-text-placeholder)] shrink-0" />

                  {/* Template */}
                  <button
                    type="button"
                    onClick={() => tpl && setPreviewTpl(tpl)}
                    className="inline-flex items-center gap-1.5 bg-[var(--ms-accent-tint)] hover:bg-[var(--ms-info-bg)] border border-[var(--ms-accent-border)] rounded-[6px] px-2.5 py-1 text-[var(--ms-info-fg)] cursor-pointer"
                  >
                    <FileCode2 className="w-3.5 h-3.5" />
                    <span className="font-medium">
                      {rule.template_name || rule.template_key || rule.template_id}
                    </span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Create / Edit Rule Drawer */}
      <Drawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title={editingRule ? '编辑自动化规则' : '新建自动化规则'}
        subtitle="配置事件触发器、属性筛选条件、延迟时长、取消条件与目标邮件模板"
        widthClass="w-full max-w-[620px]"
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
              {saving ? '保存中...' : editingRule ? '保存修改' : '创建规则'}
            </button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <label className="flex flex-col gap-1">
            <span className="text-[12px] font-medium text-[var(--ms-text-primary)]">规则名称</span>
            <input
              className="ms-input"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="例如：注册 3 天未创建工作区跟进提醒"
            />
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-[12px] font-medium text-[var(--ms-text-primary)]">所属站点</span>
            <select
              className="ms-select"
              value={siteId}
              disabled={Boolean(editingRule)}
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
            <span className="text-[12px] font-medium text-[var(--ms-text-primary)]">触发事件 (trigger_event)</span>
            <input
              className="ms-input font-mono text-[12px]"
              value={triggerEvent}
              onChange={(e) => setTriggerEvent(e.target.value)}
              placeholder="user.signup"
            />
            <div className="flex flex-wrap gap-1.5 mt-1">
              {COMMON_EVENTS.map((ev) => (
                <button
                  key={ev.value}
                  type="button"
                  onClick={() => setTriggerEvent(ev.value)}
                  className="text-[11px] px-2 py-0.5 rounded bg-[#F2F3F5] hover:bg-[var(--ms-info-bg)] text-[#51565D] hover:text-[var(--ms-info-fg)] border-0 cursor-pointer"
                >
                  {ev.value}
                </button>
              ))}
            </div>
          </label>

          {/* V1.3 Optional Bound Segment (for Marketing rules) */}
          {!isTransactional && (
            <label className="flex flex-col gap-1">
              <span className="text-[12px] font-medium text-[var(--ms-text-primary)]">
                绑定人群分群 Segment（可选，仅命中该分群的联系人触发）
              </span>
              <select
                className="ms-select"
                value={segmentId}
                onChange={(e) => setSegmentId(e.target.value)}
              >
                <option value="">不限定分群（仅按下方属性条件过滤）</option>
                {siteSegments.map((seg) => (
                  <option key={seg.id} value={seg.id}>
                    {seg.name} ({seg.cached_count} 人 · {seg.key})
                  </option>
                ))}
              </select>
            </label>
          )}

          {/* V1.1 Visual Attribute Condition Builder ("点点点") */}
          <div className="flex flex-col gap-2 bg-[var(--ms-surface-subpanel)] border border-[var(--ms-border-card)] rounded-[8px] p-3.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12px] font-medium text-[var(--ms-text-primary)] inline-flex items-center gap-1.5">
                <Filter className="w-3.5 h-3.5 text-[#7F3BF5]" />
                触发属性条件（AND 全部满足才发送，留空则不限）
              </span>
              <button
                type="button"
                className="ms-btn ms-btn-sm"
                onClick={() => addConditionRow()}
              >
                <Plus className="w-3 h-3" />
                添加条件
              </button>
            </div>

            {/* Quick Click Presets */}
            <div className="flex flex-wrap gap-1.5">
              {CONDITION_PRESETS.map((p) => (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => addConditionRow(p.cond)}
                  className="text-[11px] px-2 py-0.5 rounded bg-white border border-[var(--ms-border-card)] hover:border-[var(--ms-accent)] text-[#51565D] hover:text-[var(--ms-info-fg)] cursor-pointer"
                >
                  {p.label}
                </button>
              ))}
            </div>

            {conditions.length === 0 ? (
              <div className="text-[12px] text-[var(--ms-text-placeholder)] py-1">
                未配置额外过滤条件：所有触发该事件的用户都会命中此规则
              </div>
            ) : (
              <div className="flex flex-col gap-2 mt-1">
                <datalist id="ms-cond-fields">
                  {COMMON_CONDITION_FIELDS.map((f) => (
                    <option key={f} value={f} />
                  ))}
                </datalist>
                {conditions.map((row, idx) => (
                  <div key={idx} className="grid grid-cols-[1fr_118px_1fr_28px] gap-1.5 items-center">
                    <input
                      list="ms-cond-fields"
                      className="ms-input !h-8 font-mono text-[12px]"
                      value={row.field}
                      onChange={(e) => updateConditionRow(idx, { field: e.target.value })}
                      placeholder="字段如 country"
                    />
                    <select
                      className="ms-select !h-8 text-[12px]"
                      value={row.op}
                      onChange={(e) =>
                        updateConditionRow(idx, { op: e.target.value as ConditionOp })
                      }
                    >
                      {CONDITION_OPS.map((op) => (
                        <option key={op} value={op}>
                          {CONDITION_OP_META[op].label}
                        </option>
                      ))}
                    </select>
                    <input
                      className="ms-input !h-8 font-mono text-[12px]"
                      value={row.op === 'exists' ? 'true' : row.rawValue}
                      disabled={row.op === 'exists'}
                      onChange={(e) => updateConditionRow(idx, { rawValue: e.target.value })}
                      placeholder={row.op === 'in' ? 'TW, HK' : 'false / TW'}
                    />
                    <button
                      type="button"
                      onClick={() => removeConditionRow(idx)}
                      className="w-7 h-7 flex items-center justify-center rounded-[6px] text-[var(--ms-text-placeholder)] hover:text-[#B42B26] hover:bg-[#FDE2E2] bg-transparent border-0 cursor-pointer"
                      aria-label="删除条件"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="flex flex-col gap-1.5">
            <span className="text-[12px] font-medium text-[var(--ms-text-primary)]">
              延迟时间（分钟，0 = 立即发送）
            </span>
            <input
              type="number"
              min={0}
              className="ms-input"
              value={delayMinutes}
              onChange={(e) => setDelayMinutes(Math.max(0, Number(e.target.value) || 0))}
            />
            <div className="flex flex-wrap gap-1.5">
              {DELAY_PRESETS.map((p) => (
                <button
                  key={p.minutes}
                  type="button"
                  onClick={() => setDelayMinutes(p.minutes)}
                  className="ms-chip !h-6 !text-[11px] !px-2"
                  aria-pressed={delayMinutes === p.minutes}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          <label className="flex flex-col gap-1">
            <span className="text-[12px] font-medium text-[var(--ms-text-primary)]">
              取消条件事件（可选，cancel_on_event）
            </span>
            <input
              className="ms-input font-mono text-[12px]"
              value={cancelOnEvent}
              onChange={(e) => setCancelOnEvent(e.target.value)}
              placeholder="例如：checkout.completed（延迟期间用户完成付款则取消发送）"
            />
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-[12px] font-medium text-[var(--ms-text-primary)]">发送邮件模板</span>
            <select
              className="ms-select"
              value={templateId}
              onChange={(e) => setTemplateId(e.target.value)}
            >
              <option value="">请选择模板</option>
              {siteTemplates.map((t) => (
                <option key={t.id} value={t.id}>
                  [{EMAIL_CATEGORY_META[t.category || 'marketing'].shortLabel}] {t.name} ({t.key})
                </option>
              ))}
            </select>
            {templateId && templateMap.get(templateId) && (
              <span className="text-[11px] text-[var(--ms-text-muted)] mt-0.5">
                继承策略：
                {EMAIL_CATEGORY_META[templateMap.get(templateId)?.category || 'marketing'].policyHint}
              </span>
            )}
          </label>

          {delayMinutes > 0 && (
            <label className="flex items-start gap-2 p-3 rounded-[6px] bg-[#FEEAD2]/45 border border-[#FF8800]/25 cursor-pointer">
              <input
                type="checkbox"
                checked={useDataHook}
                onChange={(e) => setUseDataHook(e.target.checked)}
                className="w-4 h-4 mt-0.5 accent-[var(--ms-accent)]"
              />
              <span className="text-[12px] text-[var(--ms-text-primary)] leading-5">
                <strong>发送前拉取最新数据 (Pre-Send Data Hook)</strong>
                <span className="block text-[var(--ms-text-muted)]">
                  延迟到期发送前调用站点配置的 <code>data_hook_url</code>，可注入最新账单/使用状态或返回{' '}
                  <code>{`{ skip: true }`}</code> 取消过期发送
                </span>
              </span>
            </label>
          )}

          <label className="flex items-center gap-2 pt-1 cursor-pointer">
            <input
              type="checkbox"
              checked={enabled}
              onChange={(e) => setEnabled(e.target.checked)}
              className="w-4 h-4 accent-[var(--ms-accent)]"
            />
            <span className="text-[13px] text-[var(--ms-text-primary)]">创建后立即启用此规则</span>
          </label>
        </div>
      </Drawer>

      {/* Quick Template Preview Modal */}
      <Modal
        open={Boolean(previewTpl)}
        onClose={() => setPreviewTpl(null)}
        title={previewTpl ? `模板预览 · ${previewTpl.name}` : '模板预览'}
        subtitle={previewTpl ? `主题: ${previewTpl.subject}` : undefined}
        maxWidthClass="max-w-[700px]"
      >
        {previewTpl && (
          <div className="bg-[#EFF0F1] rounded-[8px] border border-[var(--ms-border-card)] p-3">
            <iframe
              title="规则关联模板预览"
              sandbox=""
              srcDoc={previewTpl.html_body}
              className="w-full h-[420px] bg-white rounded-[6px] border border-[var(--ms-border-card)]"
            />
          </div>
        )}
      </Modal>
    </div>
  );
}
