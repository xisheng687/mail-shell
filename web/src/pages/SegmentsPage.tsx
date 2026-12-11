import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Plus,
  Users,
  Sparkles,
  Pencil,
  Trash2,
  X,
  Braces,
  SlidersHorizontal,
  RefreshCw,
  Tag,
  Activity,
  Globe2,
  UserPlus,
  Clock,
  Filter,
} from 'lucide-react';
import type {
  Segment,
  SegmentDefinition,
  SegmentPredicate,
  SegmentPredicateKind,
  SegmentPreviewResponse,
  SegmentType,
  Site,
  SiteSchemaResponse,
} from '@shared/types';
import type { MailShellApi } from '../lib/api';
import {
  formatCountry,
  formatDateTime,
  formatSegmentPredicate,
  SEGMENT_KIND_META,
  SEGMENT_OP_LABELS,
} from '../lib/format';
import { Drawer } from '../components/Drawer';
import { useToast } from '../components/Toast';
import { useI18n } from '../i18n';

interface SegmentsPageProps {
  api: MailShellApi;
  sites: Site[];
  selectedSiteId: string;
  refreshKey: number;
  onDataChanged: () => void;
}

interface PresetTemplate {
  key: string;
  name: string;
  description: string;
  badge: string;
  definition: SegmentDefinition;
  icon: 'new' | 'sleep' | 'power' | 'onboard' | 'geo';
}

const PRESET_GALLERY: PresetTemplate[] = [
  {
    key: 'new_signups_7d',
    name: '近 7 天新注册用户',
    description: '刚注册 7 天内的新客，适合新手引导与首单转化',
    badge: '新客周期',
    icon: 'new',
    definition: {
      logic: 'and',
      conditions: [{ kind: 'attr', field: 'created_at', op: 'within_days', value: 7 }],
    },
  },
  {
    key: 'inactive_30d',
    name: '30 天沉默用户',
    description: '超过 30 天未产生任何活跃事件，适合唤醒与防流失',
    badge: '防流失',
    icon: 'sleep',
    definition: {
      logic: 'and',
      conditions: [{ kind: 'attr', field: 'last_event_at', op: 'older_than_days', value: 30 }],
    },
  },
  {
    key: 'power_users_7d',
    name: '深度活跃用户 (≥3次/7天)',
    description: '近 7 天核心功能使用 ≥ 3 次，适合升级 Pro 或口碑推荐',
    badge: '使用深度',
    icon: 'power',
    definition: {
      logic: 'and',
      conditions: [
        { kind: 'event', field: 'feature.used', op: 'count_gte', value: 3, window_days: 7 },
      ],
    },
  },
  {
    key: 'incomplete_onboarding',
    name: '未完成引导用户',
    description: '已注册但尚未启用关键功能（自定义属性 + 未触发事件）',
    badge: '激活促活',
    icon: 'onboard',
    definition: {
      logic: 'and',
      conditions: [{ kind: 'trait', field: 'onboarding_completed', op: 'eq', value: false }],
    },
  },
  {
    key: 'geo_locale_cohort',
    name: '国家 × 语言精准分群',
    description: '按国家（定价/促销）与语言（正文语种）独立组合筛选',
    badge: '全球化',
    icon: 'geo',
    definition: {
      logic: 'and',
      conditions: [
        { kind: 'attr', field: 'country', op: 'in', value: ['TW', 'HK'] },
        { kind: 'attr', field: 'unsubscribed', op: 'eq', value: false },
      ],
    },
  },
];

const SYSTEM_ATTR_FIELDS = [
  'country',
  'locale',
  'timezone',
  'currency',
  'created_at',
  'last_event_at',
  'last_opened_at',
  'last_clicked_at',
  'open_count_30d',
  'unsubscribed',
  'marketing_eligible',
];

const OPS_BY_KIND: Record<SegmentPredicateKind, string[]> = {
  attr: ['eq', 'neq', 'in', 'contains', 'gt', 'lt', 'gte', 'lte', 'within_days', 'older_than_days', 'exists'],
  trait: ['eq', 'neq', 'in', 'contains', 'gt', 'lt', 'gte', 'lte', 'exists'],
  event: ['count_gte', 'count_lte', 'count_eq', 'not_performed'],
  tag: ['eq', 'neq', 'in'],
};

interface EditablePredicate {
  kind: SegmentPredicateKind;
  field: string;
  op: string;
  rawValue: string;
  windowDays: string;
}

function toEditable(p: SegmentPredicate): EditablePredicate {
  return {
    kind: p.kind,
    field: p.field,
    op: String(p.op),
    rawValue: Array.isArray(p.value)
      ? p.value.join(', ')
      : p.value !== undefined && p.value !== null
        ? String(p.value)
        : '',
    windowDays: p.window_days ? String(p.window_days) : '',
  };
}

function fromEditable(row: EditablePredicate): SegmentPredicate {
  const op = row.op;
  let value: SegmentPredicate['value'] = row.rawValue.trim();

  if (op === 'exists' || op === 'not_performed') {
    value = true;
  } else if (op === 'in') {
    value = row.rawValue
      .split(/[,，]/)
      .map((s) => s.trim())
      .filter(Boolean);
  } else if (value === 'true') {
    value = true;
  } else if (value === 'false') {
    value = false;
  } else if (
    ['gt', 'lt', 'gte', 'lte', 'within_days', 'older_than_days', 'count_gte', 'count_lte', 'count_eq'].includes(
      op,
    ) &&
    value !== '' &&
    !Number.isNaN(Number(value))
  ) {
    value = Number(value);
  }

  const pred: SegmentPredicate = {
    kind: row.kind,
    field: row.kind === 'tag' ? row.field.trim() || 'tag' : row.field.trim(),
    op,
    value,
  };
  if (row.kind === 'event' && row.windowDays.trim() && Number(row.windowDays) > 0) {
    pred.window_days = Number(row.windowDays);
  }
  return pred;
}

export function SegmentsPage({
  api,
  sites,
  selectedSiteId,
  refreshKey,
  onDataChanged,
}: SegmentsPageProps) {
  const toast = useToast();
  const { t } = useI18n();
  const [segments, setSegments] = useState<Segment[]>([]);
  const [loading, setLoading] = useState(true);

  // Builder Drawer state
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editing, setEditing] = useState<Segment | null>(null);
  const [siteId, setSiteId] = useState('');
  const [name, setName] = useState('');
  const [keySlug, setKeySlug] = useState('');
  const [description, setDescription] = useState('');
  const [segType, setSegType] = useState<SegmentType>('dynamic');
  const [logic, setLogic] = useState<'and' | 'or'>('and');
  const [rows, setRows] = useState<EditablePredicate[]>([]);
  const [dslMode, setDslMode] = useState(false);
  const [dslText, setDslText] = useState('');
  const [dslError, setDslError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Auto-discovered site schema (events, traits, tags, countries, locales)
  const [schema, setSchema] = useState<SiteSchemaResponse | null>(null);

  // Live preview state
  const [preview, setPreview] = useState<SegmentPreviewResponse | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const previewSeqRef = useRef(0);

  const siteMap = useMemo(() => {
    const m = new Map<string, Site>();
    sites.forEach((s) => m.set(s.id, s));
    return m;
  }, [sites]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.listSegments(selectedSiteId || undefined);
      setSegments(res.segments);
    } catch (err) {
      toast(err instanceof Error ? err.message : '加载人群分群失败', 'error');
    } finally {
      setLoading(false);
    }
  }, [api, selectedSiteId, toast]);

  useEffect(() => {
    load();
  }, [load, refreshKey]);

  // Fetch schema whenever drawer opens or siteId changes
  useEffect(() => {
    if (!drawerOpen || !siteId) return;
    let cancelled = false;
    api
      .getSiteSchema(siteId)
      .then((res) => {
        if (!cancelled) setSchema(res);
      })
      .catch(() => {
        if (!cancelled) setSchema(null);
      });
    return () => {
      cancelled = true;
    };
  }, [drawerOpen, siteId, api]);

  // Build current SegmentDefinition
  const currentDefinition = useMemo<SegmentDefinition | null>(() => {
    if (dslMode) {
      try {
        const parsed = JSON.parse(dslText) as SegmentDefinition;
        if (parsed && (parsed.logic === 'and' || parsed.logic === 'or') && Array.isArray(parsed.conditions)) {
          return parsed;
        }
        return null;
      } catch {
        return null;
      }
    }
    return {
      logic,
      conditions: rows.filter((r) => r.kind === 'tag' || r.field.trim()).map(fromEditable),
    };
  }, [dslMode, dslText, logic, rows]);

  // Live audience preview (debounced, sequence-guarded against stale responses)
  useEffect(() => {
    const seq = ++previewSeqRef.current;
    if (!drawerOpen || !siteId || !currentDefinition) {
      setPreview(null);
      setPreviewLoading(false);
      return;
    }
    setPreviewLoading(true);
    const timer = window.setTimeout(async () => {
      try {
        const res = await api.previewSegment({
          site_id: siteId,
          definition: currentDefinition,
          limit: 6,
        });
        if (previewSeqRef.current === seq) {
          setPreview(res);
        }
      } catch {
        if (previewSeqRef.current === seq) {
          setPreview(null);
        }
      } finally {
        if (previewSeqRef.current === seq) {
          setPreviewLoading(false);
        }
      }
    }, 260);
    return () => {
      window.clearTimeout(timer);
      previewSeqRef.current += 1;
    };
  }, [drawerOpen, siteId, currentDefinition, api]);

  const openCreate = (preset?: PresetTemplate) => {
    const defaultSite = selectedSiteId || sites[0]?.id || '';
    setEditing(null);
    setSiteId(defaultSite);
    setName(preset ? preset.name : '');
    setKeySlug(preset ? `${preset.key}_${Date.now().toString().slice(-3)}` : `seg_${Date.now().toString().slice(-4)}`);
    setDescription(preset ? preset.description : '');
    setSegType('dynamic');
    const def: SegmentDefinition = preset
      ? preset.definition
      : { logic: 'and', conditions: [{ kind: 'attr', field: 'country', op: 'eq', value: 'TW' }] };
    setLogic(def.logic);
    setRows(def.conditions.map(toEditable));
    setDslMode(false);
    setDslText(JSON.stringify(def, null, 2));
    setDslError(null);
    setPreview(null);
    setDrawerOpen(true);
  };

  const openEdit = (seg: Segment) => {
    setEditing(seg);
    setSiteId(seg.site_id);
    setName(seg.name);
    setKeySlug(seg.key);
    setDescription(seg.description || '');
    setSegType(seg.type);
    const def = seg.definition || { logic: 'and', conditions: [] };
    setLogic(def.logic || 'and');
    setRows((def.conditions || []).map(toEditable));
    setDslMode(false);
    setDslText(JSON.stringify(def, null, 2));
    setDslError(null);
    setPreview(null);
    setDrawerOpen(true);
  };

  const toggleDslMode = () => {
    if (!dslMode) {
      const def: SegmentDefinition = {
        logic,
        conditions: rows.filter((r) => r.kind === 'tag' || r.field.trim()).map(fromEditable),
      };
      setDslText(JSON.stringify(def, null, 2));
      setDslError(null);
      setDslMode(true);
    } else {
      try {
        const parsed = JSON.parse(dslText) as SegmentDefinition;
        if (!parsed || (parsed.logic !== 'and' && parsed.logic !== 'or') || !Array.isArray(parsed.conditions)) {
          setDslError('JSON 必须包含 logic ("and"|"or") 和 conditions 数组');
          return;
        }
        setLogic(parsed.logic);
        setRows(parsed.conditions.map(toEditable));
        setDslError(null);
        setDslMode(false);
      } catch {
        setDslError('JSON 语法无效，请检查括号与引号');
      }
    }
  };

  const addRow = (kind: SegmentPredicateKind = 'attr') => {
    const defaultField =
      kind === 'attr'
        ? 'country'
        : kind === 'trait'
          ? schema?.traits[0]?.key || 'has_workspace'
          : kind === 'event'
            ? schema?.events[0]?.event_name || 'feature.used'
            : 'tag';
    const defaultOp = kind === 'event' ? 'count_gte' : 'eq';
    const defaultVal =
      kind === 'tag'
        ? schema?.tags[0] || 'vip'
        : kind === 'event'
          ? '3'
          : kind === 'trait'
            ? 'false'
            : 'TW';
    setRows((prev) => [
      ...prev,
      {
        kind,
        field: defaultField,
        op: defaultOp,
        rawValue: defaultVal,
        windowDays: kind === 'event' ? '7' : '',
      },
    ]);
  };

  const updateRow = (idx: number, patch: Partial<EditablePredicate>) => {
    setRows((prev) =>
      prev.map((r, i) => {
        if (i !== idx) return r;
        const next = { ...r, ...patch };
        if (patch.kind && patch.kind !== r.kind) {
          next.op = OPS_BY_KIND[patch.kind][0];
          next.field =
            patch.kind === 'tag'
              ? 'tag'
              : patch.kind === 'event'
                ? schema?.events[0]?.event_name || 'feature.used'
                : patch.kind === 'trait'
                  ? schema?.traits[0]?.key || 'plan'
                  : 'country';
          next.windowDays = patch.kind === 'event' ? '7' : '';
        }
        return next;
      }),
    );
  };

  const removeRow = (idx: number) => {
    setRows((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSave = async () => {
    if (!siteId || !name.trim() || !keySlug.trim()) {
      toast('请填写分群名称、Key 和所属站点', 'error');
      return;
    }
    if (!currentDefinition) {
      toast('分群条件 DSL 格式无效，请检查 JSON', 'error');
      return;
    }
    setSaving(true);
    try {
      if (editing) {
        await api.updateSegment(editing.id, {
          key: keySlug.trim(),
          name: name.trim(),
          description: description.trim() || null,
          type: segType,
          definition: currentDefinition,
        });
        toast(`已更新人群分群「${name.trim()}」`, 'success');
      } else {
        await api.createSegment({
          site_id: siteId,
          key: keySlug.trim(),
          name: name.trim(),
          description: description.trim() || null,
          type: segType,
          definition: currentDefinition,
        });
        toast(`已创建人群分群「${name.trim()}」`, 'success');
      }
      setDrawerOpen(false);
      await load();
      onDataChanged();
    } catch (err) {
      toast(err instanceof Error ? err.message : '保存分群失败', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (seg: Segment) => {
    if (!window.confirm(`确定删除人群分群「${seg.name}」吗？`)) return;
    try {
      await api.deleteSegment(seg.id);
      toast('人群分群已删除', 'success');
      await load();
      onDataChanged();
    } catch (err) {
      toast(err instanceof Error ? err.message : '删除分群失败', 'error');
    }
  };

  const renderPresetIcon = (icon: PresetTemplate['icon']) => {
    switch (icon) {
      case 'new':
        return <UserPlus className="w-4 h-4 text-[var(--ms-accent)]" />;
      case 'sleep':
        return <Clock className="w-4 h-4 text-[#FF8800]" />;
      case 'power':
        return <Activity className="w-4 h-4 text-[#2EA121]" />;
      case 'onboard':
        return <Filter className="w-4 h-4 text-[#7F3BF5]" />;
      case 'geo':
        return <Globe2 className="w-4 h-4 text-[#0B88AE]" />;
    }
  };

  return (
    <div className="flex flex-col gap-5">
      {/* 1-Click 80% Preset Gallery */}
      <div className="ms-panel flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-[15px] font-semibold text-[var(--ms-text-primary)] m-0 flex items-center gap-1.5">
              <Sparkles className="w-4 h-4 text-[var(--ms-accent)]" />
              {t('segments.presetsTitle')}
            </h2>
            <p className="text-[12px] text-[var(--ms-text-muted)] m-0 mt-0.5">
              {t('segments.subtitle')}
            </p>
          </div>
          <button type="button" className="ms-btn ms-btn-primary" onClick={() => openCreate()}>
            <Plus className="w-4 h-4" />
            {t('segments.createBtn')}
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-2.5">
          {PRESET_GALLERY.map((preset) => (
            <button
              key={preset.key}
              type="button"
              onClick={() => openCreate(preset)}
              className="p-3 rounded-[8px] border border-[var(--ms-border-card)] bg-[var(--ms-surface-subpanel)] hover:bg-[var(--ms-accent-tint)] hover:border-[var(--ms-accent)] text-left cursor-pointer transition-all flex flex-col justify-between gap-2"
            >
              <div className="flex items-center justify-between gap-1.5">
                {renderPresetIcon(preset.icon)}
                <span className="ms-pill">{preset.badge}</span>
              </div>
              <div>
                <div className="text-[13px] font-semibold text-[var(--ms-text-primary)]">{preset.name}</div>
                <div className="text-[11px] text-[var(--ms-text-muted)] mt-0.5 line-clamp-2 leading-4">
                  {preset.description}
                </div>
              </div>
            </button>
          ))}
        </div>
      </div>

      {/* Saved Segments List */}
      <div className="flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <h2 className="text-[15px] font-semibold text-[var(--ms-text-primary)] m-0">
            {t('segments.title')} ({segments.length})
          </h2>
          <button type="button" className="ms-btn ms-btn-sm" onClick={load}>
            <RefreshCw className="w-3.5 h-3.5" />
            {t('common.refresh')}
          </button>
        </div>

        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="ms-panel h-[142px] animate-pulse bg-[var(--ms-surface-subpanel)]" />
            ))}
          </div>
        ) : segments.length === 0 ? (
          <div className="ms-panel py-12 flex flex-col items-center justify-center text-center gap-2">
            <Users className="w-8 h-8 text-[#BBBFC4]" />
            <div className="text-[14px] font-medium text-[var(--ms-text-primary)]">暂无已保存的人群分群</div>
            <div className="text-[12px] text-[var(--ms-text-muted)]">
              可点击上方预设快速创建，或自定义组合系统属性、SaaS 业务 Traits 与行为频次
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {segments.map((seg) => {
              const site = siteMap.get(seg.site_id);
              const preds = seg.definition?.conditions || [];
              return (
                <div key={seg.id} className="ms-panel flex flex-col justify-between gap-3">
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h3 className="text-[15px] font-semibold text-[var(--ms-text-primary)] m-0 truncate">
                            {seg.name}
                          </h3>
                          <span className="ms-pill">
                            {seg.type === 'static' ? '静态标签' : '动态分群'}
                          </span>
                          <span className="ms-pill">{site?.name || seg.site_id}</span>
                        </div>
                        <code className="text-[11px] text-[var(--ms-text-placeholder)]">{seg.key}</code>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <span className="ms-pill ms-pill-acc !text-[12px] !px-2">
                          <Users className="w-3 h-3" />
                          {seg.cached_count} 人
                        </span>
                        <button
                          type="button"
                          className="ms-btn ms-btn-sm ms-btn-ghost"
                          onClick={() => openEdit(seg)}
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          className="ms-btn ms-btn-sm ms-btn-ghost ms-btn-danger"
                          onClick={() => handleDelete(seg)}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {seg.description && (
                      <p className="text-[12px] text-[var(--ms-text-muted)] mt-1.5 mb-0">{seg.description}</p>
                    )}

                    {/* Predicates */}
                    <div className="flex flex-wrap items-center gap-1.5 mt-3">
                      <span className="text-[11px] font-semibold uppercase text-[var(--ms-text-placeholder)]">
                        {seg.definition?.logic === 'or' ? '任一满足 (OR)' : '全部满足 (AND)'}:
                      </span>
                      {preds.length === 0 ? (
                        <span className="ms-pill">全部用户</span>
                      ) : (
                        preds.map((p, idx) => (
                          <span
                            key={idx}
                            className={`ms-pill ${
                              SEGMENT_KIND_META[p.kind]?.pillClass || ''
                            }`}
                          >
                            {formatSegmentPredicate(p)}
                          </span>
                        ))
                      )}
                    </div>
                  </div>

                  <div className="flex items-center justify-between pt-2.5 border-t border-[var(--ms-divider)] text-[11px] text-[var(--ms-text-placeholder)]">
                    <span>可直接绑定到「自动化规则」与「排期计划」</span>
                    <span>更新于 {formatDateTime(seg.updated_at)}</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Segment Builder Drawer */}
      <Drawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title={editing ? `编辑分群 · ${editing.name}` : '新建动态人群分群'}
        subtitle="支持系统属性、无限自定义 Traits、行为频次窗口与标签，实时预览命中人数"
        widthClass="w-full max-w-[700px]"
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
              {saving ? '保存中...' : editing ? '保存修改' : '保存分群'}
            </button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="flex flex-col gap-1">
              <span className="text-[12px] font-medium text-[var(--ms-text-primary)]">所属站点</span>
              <select
                className="ms-select"
                value={siteId}
                disabled={Boolean(editing)}
                onChange={(e) => setSiteId(e.target.value)}
              >
                {sites.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.slug})
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[12px] font-medium text-[var(--ms-text-primary)]">分群名称</span>
              <input
                className="ms-input"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="例如：深度活跃用户"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[12px] font-medium text-[var(--ms-text-primary)]">唯一 Key</span>
              <input
                className="ms-input font-mono text-[12px]"
                value={keySlug}
                onChange={(e) => setKeySlug(e.target.value)}
                placeholder="power_users_7d"
              />
            </label>
          </div>

          <label className="flex flex-col gap-1">
            <span className="text-[12px] font-medium text-[var(--ms-text-primary)]">说明 (可选)</span>
            <input
              className="ms-input"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="简述该分群的运营用途..."
            />
          </label>

          {/* Builder / JSON DSL Panel */}
          <div className="bg-[var(--ms-surface-subpanel)] border border-[var(--ms-border-card)] rounded-[8px] p-3.5 flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-[12px] font-semibold text-[var(--ms-text-primary)]">筛选条件</span>
                {!dslMode && (
                  <div className="ms-seg">
                    <button
                      type="button"
                      aria-pressed={logic === 'and'}
                      onClick={() => setLogic('and')}
                    >
                      全部满足 (AND)
                    </button>
                    <button
                      type="button"
                      aria-pressed={logic === 'or'}
                      onClick={() => setLogic('or')}
                    >
                      任一满足 (OR)
                    </button>
                  </div>
                )}
              </div>

              <button type="button" className="ms-btn ms-btn-sm" onClick={toggleDslMode}>
                {dslMode ? (
                  <>
                    <SlidersHorizontal className="w-3.5 h-3.5 text-[var(--ms-accent)]" />
                    切回可视化构建器
                  </>
                ) : (
                  <>
                    <Braces className="w-3.5 h-3.5 text-[var(--ms-accent)]" />
                    JSON DSL 模式
                  </>
                )}
              </button>
            </div>

            {dslMode ? (
              <div className="flex flex-col gap-1.5">
                <textarea
                  className="ms-textarea font-mono text-[12px] min-h-[160px]"
                  value={dslText}
                  onChange={(e) => {
                    setDslText(e.target.value);
                    setDslError(null);
                  }}
                  spellCheck={false}
                />
                {dslError && <div className="text-[12px] text-[#B42B26]">{dslError}</div>}
              </div>
            ) : (
              <>
                {/* Auto-complete datalists powered by GET /api/schema */}
                <datalist id="ms-seg-attrs">
                  {SYSTEM_ATTR_FIELDS.map((f) => (
                    <option key={f} value={f} />
                  ))}
                </datalist>
                <datalist id="ms-seg-traits">
                  {(schema?.traits || []).map((t) => (
                    <option key={t.key} value={t.key} />
                  ))}
                </datalist>
                <datalist id="ms-seg-events">
                  {(schema?.events || []).map((e) => (
                    <option key={e.event_name} value={e.event_name} />
                  ))}
                </datalist>
                <datalist id="ms-seg-tags">
                  {(schema?.tags || []).map((t) => (
                    <option key={t} value={t} />
                  ))}
                </datalist>

                {rows.length === 0 ? (
                  <div className="text-[12px] text-[var(--ms-text-placeholder)] py-2">
                    未添加条件：匹配当前站点全部联系人
                  </div>
                ) : (
                  <div className="flex flex-col gap-2">
                    {rows.map((row, idx) => {
                      const ops = OPS_BY_KIND[row.kind];
                      const listId =
                        row.kind === 'attr'
                          ? 'ms-seg-attrs'
                          : row.kind === 'trait'
                            ? 'ms-seg-traits'
                            : row.kind === 'event'
                              ? 'ms-seg-events'
                              : undefined;
                      const hideVal = row.op === 'exists' || row.op === 'not_performed';

                      return (
                        <div
                          key={idx}
                          className="bg-white border border-[var(--ms-border-card)] rounded-[6px] p-2 flex flex-wrap items-center gap-1.5"
                        >
                          <select
                            className="ms-select !w-[112px] !h-8 text-[12px]"
                            value={row.kind}
                            onChange={(e) =>
                              updateRow(idx, { kind: e.target.value as SegmentPredicateKind })
                            }
                          >
                            <option value="attr">系统属性</option>
                            <option value="trait">自定义 Trait</option>
                            <option value="event">行为频次</option>
                            <option value="tag">静态标签</option>
                          </select>

                          {row.kind !== 'tag' && (
                            <input
                              list={listId}
                              className="ms-input !w-[146px] !h-8 font-mono text-[12px]"
                              value={row.field}
                              onChange={(e) => updateRow(idx, { field: e.target.value })}
                              placeholder={
                                row.kind === 'event' ? '事件名' : row.kind === 'trait' ? 'Trait 键名' : '系统字段'
                              }
                            />
                          )}

                          <select
                            className="ms-select !w-[118px] !h-8 text-[12px]"
                            value={row.op}
                            onChange={(e) => updateRow(idx, { op: e.target.value })}
                          >
                            {ops.map((op) => (
                              <option key={op} value={op}>
                                {SEGMENT_OP_LABELS[op] || op}
                              </option>
                            ))}
                          </select>

                          {!hideVal && (
                            <input
                              list={row.kind === 'tag' ? 'ms-seg-tags' : undefined}
                              className="ms-input !flex-1 min-w-[96px] !h-8 font-mono text-[12px]"
                              value={row.rawValue}
                              onChange={(e) => updateRow(idx, { rawValue: e.target.value })}
                              placeholder={
                                row.op === 'in'
                                  ? 'TW, HK'
                                  : row.kind === 'tag'
                                    ? 'vip'
                                    : row.kind === 'event'
                                      ? '3'
                                      : '值'
                              }
                            />
                          )}

                          {row.kind === 'event' && (
                            <div className="flex items-center gap-1">
                              <span className="text-[11px] text-[var(--ms-text-muted)] shrink-0">近</span>
                              <input
                                type="number"
                                min={1}
                                className="ms-input !w-[56px] !h-8 font-mono text-[12px] !px-2"
                                value={row.windowDays}
                                onChange={(e) => updateRow(idx, { windowDays: e.target.value })}
                                placeholder="全部"
                              />
                              <span className="text-[11px] text-[var(--ms-text-muted)] shrink-0">天</span>
                            </div>
                          )}

                          <button
                            type="button"
                            onClick={() => removeRow(idx)}
                            className="w-7 h-7 flex items-center justify-center rounded-[6px] text-[var(--ms-text-placeholder)] hover:text-[#B42B26] hover:bg-[#FDE2E2] bg-transparent border-0 cursor-pointer ml-auto"
                            aria-label="删除条件"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  <button type="button" className="ms-btn ms-btn-sm" onClick={() => addRow('attr')}>
                    <Plus className="w-3 h-3" />
                    系统属性
                  </button>
                  <button type="button" className="ms-btn ms-btn-sm" onClick={() => addRow('trait')}>
                    <Plus className="w-3 h-3 text-[#7F3BF5]" />
                    自定义 Trait
                  </button>
                  <button type="button" className="ms-btn ms-btn-sm" onClick={() => addRow('event')}>
                    <Plus className="w-3 h-3 text-[#FF8800]" />
                    行为频次
                  </button>
                  <button type="button" className="ms-btn ms-btn-sm" onClick={() => addRow('tag')}>
                    <Tag className="w-3 h-3 text-[#2EA121]" />
                    静态标签
                  </button>
                </div>

                {/* Schema discovery hint */}
                {schema && (schema.traits.length > 0 || schema.events.length > 0) && (
                  <div className="text-[11px] text-[var(--ms-text-muted)] pt-2 border-t border-[var(--ms-divider)]">
                    自动发现站点 Schema：
                    {schema.events.length > 0 && (
                      <span className="ml-1">
                        事件 {schema.events.slice(0, 4).map((e) => e.event_name).join(', ')}
                      </span>
                    )}
                    {schema.traits.length > 0 && (
                      <span className="ml-2">
                        · Traits {schema.traits.slice(0, 4).map((t) => t.key).join(', ')}
                      </span>
                    )}
                  </div>
                )}
              </>
            )}
          </div>

          {/* Live Audience Preview Panel */}
          <div className="border border-[var(--ms-accent-border)] bg-[var(--ms-accent-tint)] rounded-[8px] p-3.5 flex flex-col gap-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[13px] font-semibold text-[var(--ms-info-fg)] flex items-center gap-1.5">
                <Users className="w-4 h-4" />
                实时命中人数预览
              </span>
              <span className="text-[15px] font-semibold text-[var(--ms-info-fg)]">
                {previewLoading ? '计算中...' : preview ? `${preview.count} 位用户` : '—'}
              </span>
            </div>

            {preview && preview.sample.length > 0 ? (
              <div className="bg-white rounded-[6px] border border-[var(--ms-border-card)] divide-y divide-[var(--ms-divider)] text-[12px]">
                {preview.sample.map((c) => (
                  <div key={c.id} className="px-3 py-1.5 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <span className="font-medium text-[var(--ms-text-primary)]">{c.email}</span>
                      {c.name && <span className="text-[var(--ms-text-muted)] ml-1.5">{c.name}</span>}
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      {c.country && <span className="ms-pill">{formatCountry(c.country)}</span>}
                      {c.locale && <span className="ms-pill ms-pill-acc">{c.locale}</span>}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-[12px] text-[var(--ms-text-muted)]">
                {previewLoading ? '正在实时评估匹配联系人...' : '当前条件暂未命中任何联系人'}
              </div>
            )}
          </div>
        </div>
      </Drawer>
    </div>
  );
}
