import { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus, Search, Users, Trash2, RefreshCw, Tag, X, ShieldBan } from 'lucide-react';
import type { ContactWithSite, Site, Suppression, SuppressionReason } from '@shared/types';
import type { MailShellApi } from '../lib/api';
import {
  COUNTRY_META,
  CURRENCY_PRESETS,
  formatCountry,
  formatDateTime,
  LOCALE_PRESETS,
  SUPPRESSION_REASON_META,
  TIMEZONE_PRESETS,
} from '../lib/format';
import { Modal } from '../components/Drawer';
import { useToast } from '../components/Toast';
import { useI18n } from '../i18n';

interface ContactsPageProps {
  api: MailShellApi;
  sites: Site[];
  selectedSiteId: string;
  refreshKey: number;
  onDataChanged: () => void;
}

export function ContactsPage({
  api,
  sites,
  selectedSiteId,
  refreshKey,
  onDataChanged,
}: ContactsPageProps) {
  const toast = useToast();
  const { t } = useI18n();
  const [subTab, setSubTab] = useState<'contacts' | 'suppressions'>('contacts');

  // Contacts state
  const [contacts, setContacts] = useState<ContactWithSite[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [countryFilter, setCountryFilter] = useState('all');
  const [subFilter, setSubFilter] = useState<'all' | '0' | '1'>('all');
  const [addingTagFor, setAddingTagFor] = useState<string | null>(null);
  const [tagDraft, setTagDraft] = useState('');

  // Suppressions state
  const [suppressions, setSuppressions] = useState<Suppression[]>([]);
  const [loadingSup, setLoadingSup] = useState(true);
  const [supModalOpen, setSupModalOpen] = useState(false);
  const [supSiteId, setSupSiteId] = useState('');
  const [supEmail, setSupEmail] = useState('');
  const [supReason, setSupReason] = useState<SuppressionReason>('manual');
  const [supNote, setSupNote] = useState('');
  const [savingSup, setSavingSup] = useState(false);

  // Create contact modal
  const [createOpen, setCreateOpen] = useState(false);
  const [newSiteId, setNewSiteId] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newName, setNewName] = useState('');
  const [newCountry, setNewCountry] = useState('TW');
  const [newLocale, setNewLocale] = useState('zh-TW');
  const [newCurrency, setNewCurrency] = useState('TWD');
  const [newTimezone, setNewTimezone] = useState('Asia/Taipei');
  const [creating, setCreating] = useState(false);

  const siteMap = useMemo(() => {
    const m = new Map<string, Site>();
    sites.forEach((s) => m.set(s.id, s));
    return m;
  }, [sites]);

  const loadContacts = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.listContacts({
        siteId: selectedSiteId || undefined,
        country: countryFilter,
        search: search.trim() || undefined,
        unsubscribed: subFilter,
      });
      setContacts(res.contacts);
    } catch (err) {
      toast(err instanceof Error ? err.message : '加载注册用户失败', 'error');
    } finally {
      setLoading(false);
    }
  }, [api, selectedSiteId, countryFilter, search, subFilter, toast]);

  const loadSuppressions = useCallback(async () => {
    setLoadingSup(true);
    try {
      const res = await api.listSuppressions(selectedSiteId || undefined);
      setSuppressions(res.suppressions);
    } catch (err) {
      toast(err instanceof Error ? err.message : '加载压制名单失败', 'error');
    } finally {
      setLoadingSup(false);
    }
  }, [api, selectedSiteId, toast]);

  useEffect(() => {
    loadContacts();
  }, [loadContacts, refreshKey]);

  useEffect(() => {
    loadSuppressions();
  }, [loadSuppressions, refreshKey]);

  const handleToggleUnsubscribe = async (contact: ContactWithSite) => {
    const nextVal = !contact.unsubscribed;
    try {
      await api.updateContact(contact.id, { unsubscribed: nextVal });
      setContacts((prev) =>
        prev.map((c) => (c.id === contact.id ? { ...c, unsubscribed: nextVal } : c)),
      );
      toast(
        nextVal
          ? `${contact.email} 已设为退订（不再接收营销自动化与排期邮件）`
          : `${contact.email} 已恢复订阅`,
        'success',
      );
      onDataChanged();
    } catch (err) {
      toast(err instanceof Error ? err.message : '更新订阅状态失败', 'error');
    }
  };

  const handleAddTag = async (contactId: string) => {
    const clean = tagDraft.trim();
    if (!clean) return;
    try {
      const res = await api.addContactTag(contactId, clean);
      setContacts((prev) =>
        prev.map((c) => (c.id === contactId ? { ...c, tags: res.tags } : c)),
      );
      setTagDraft('');
      setAddingTagFor(null);
      toast(`已添加标签「${clean}」`, 'success');
      onDataChanged();
    } catch (err) {
      toast(err instanceof Error ? err.message : '添加标签失败', 'error');
    }
  };

  const handleRemoveTag = async (contactId: string, tag: string) => {
    try {
      const res = await api.removeContactTag(contactId, tag);
      setContacts((prev) =>
        prev.map((c) => (c.id === contactId ? { ...c, tags: res.tags } : c)),
      );
      toast(`已移除标签「${tag}」`, 'success');
      onDataChanged();
    } catch (err) {
      toast(err instanceof Error ? err.message : '移除标签失败', 'error');
    }
  };

  const handleDelete = async (contact: ContactWithSite) => {
    if (!window.confirm(`确定删除联系人 ${contact.email} 吗？`)) return;
    try {
      await api.deleteContact(contact.id);
      toast('联系人已删除', 'success');
      await loadContacts();
      onDataChanged();
    } catch (err) {
      toast(err instanceof Error ? err.message : '删除失败', 'error');
    }
  };

  const handleCreate = async () => {
    const targetSite = newSiteId || selectedSiteId || sites[0]?.id;
    if (!targetSite || !newEmail.trim()) {
      toast('请选择站点并填写邮箱地址', 'error');
      return;
    }
    setCreating(true);
    try {
      await api.createContact({
        site_id: targetSite,
        email: newEmail.trim(),
        name: newName.trim() || null,
        country: newCountry || null,
        locale: newLocale || null,
        currency: newCurrency || null,
        timezone: newTimezone || null,
      });
      toast('已添加注册用户', 'success');
      setCreateOpen(false);
      setNewEmail('');
      setNewName('');
      await loadContacts();
      onDataChanged();
    } catch (err) {
      toast(err instanceof Error ? err.message : '添加失败', 'error');
    } finally {
      setCreating(false);
    }
  };

  const handleCreateSuppression = async () => {
    const targetSite = supSiteId || selectedSiteId || sites[0]?.id;
    if (!targetSite || !supEmail.trim()) {
      toast('请选择站点并填写邮箱地址', 'error');
      return;
    }
    setSavingSup(true);
    try {
      await api.createSuppression({
        site_id: targetSite,
        email: supEmail.trim(),
        reason: supReason,
        source: 'console',
        note: supNote.trim() || null,
      });
      toast(`已将 ${supEmail.trim()} 加入压制黑名单`, 'success');
      setSupModalOpen(false);
      setSupEmail('');
      setSupNote('');
      await loadSuppressions();
      onDataChanged();
    } catch (err) {
      toast(err instanceof Error ? err.message : '添加压制名单失败', 'error');
    } finally {
      setSavingSup(false);
    }
  };

  const handleDeleteSuppression = async (sup: Suppression) => {
    if (!window.confirm(`确定将 ${sup.email} 移出压制名单吗？`)) return;
    try {
      await api.deleteSuppression(sup.id);
      toast(`已移出压制名单：${sup.email}`, 'success');
      await loadSuppressions();
      onDataChanged();
    } catch (err) {
      toast(err instanceof Error ? err.message : '移除失败', 'error');
    }
  };

  return (
    <div className="flex flex-col gap-4">
      {/* Sub-tabs: Contacts & Suppressions */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--ms-border-card)]">
        <div className="ms-tabs !border-b-0" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'contacts'}
            className="ms-tab"
            onClick={() => setSubTab('contacts')}
          >
            <Users className="w-3.5 h-3.5" />
            {t('contacts.tabContacts')}
            <span className="ms-pill">{contacts.length}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'suppressions'}
            className="ms-tab"
            onClick={() => setSubTab('suppressions')}
          >
            <ShieldBan className="w-3.5 h-3.5" />
            {t('contacts.tabSuppressions')}
            {suppressions.length > 0 && (
              <span className="ms-pill ms-pill-crit">{suppressions.length}</span>
            )}
          </button>
        </div>

        <div className="flex items-center gap-2 pb-2">
          <button
            type="button"
            className="ms-btn ms-btn-sm"
            onClick={() => (subTab === 'contacts' ? loadContacts() : loadSuppressions())}
          >
            <RefreshCw className="w-3.5 h-3.5" />
            {t('common.refresh')}
          </button>
          {subTab === 'contacts' ? (
            <button
              type="button"
              className="ms-btn ms-btn-sm ms-btn-primary"
              onClick={() => {
                setNewSiteId(selectedSiteId || sites[0]?.id || '');
                setCreateOpen(true);
              }}
            >
              <Plus className="w-3.5 h-3.5" />
              {t('contacts.createContactBtn')}
            </button>
          ) : (
            <button
              type="button"
              className="ms-btn ms-btn-sm ms-btn-primary"
              onClick={() => {
                setSupSiteId(selectedSiteId || sites[0]?.id || '');
                setSupModalOpen(true);
              }}
            >
              <Plus className="w-3.5 h-3.5" />
              {t('contacts.addSuppressionBtn')}
            </button>
          )}
        </div>
      </div>

      {/* Contacts Sub-tab */}
      {subTab === 'contacts' && (
        <>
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
                placeholder="搜索邮箱或姓名..."
              />
            </div>

            <select
              className="ms-select ms-pill-control !w-auto min-w-[140px]"
              value={countryFilter}
              onChange={(e) => setCountryFilter(e.target.value)}
              aria-label="按国家筛选"
            >
              <option value="all">全部国家/地区</option>
              {Object.entries(COUNTRY_META)
                .filter(([k]) => k !== 'UNKNOWN')
                .map(([code, meta]) => (
                  <option key={code} value={code}>
                    {meta.code} · {meta.label}
                  </option>
                ))}
            </select>

            <div className="ms-seg" role="group" aria-label={t('common.status')}>
              {(
                [
                  ['all', t('common.all')],
                  ['0', t('contacts.subscribed')],
                  ['1', t('contacts.unsubscribed')],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  aria-pressed={subFilter === val}
                  onClick={() => setSubFilter(val)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="ms-table-wrap">
            <table className="ms-table">
              <thead>
                <tr>
                  <th>邮箱 / 姓名</th>
                  <th>站点</th>
                  <th>国家 / 语言 / 货币 / 时区</th>
                  <th>标签 (Tags)</th>
                  <th>功能使用特征 (Traits)</th>
                  <th>最近事件</th>
                  <th>订阅状态</th>
                  <th className="text-right">操作</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr>
                    <td colSpan={8} className="text-center py-8 text-[var(--ms-text-placeholder)]">
                      加载中...
                    </td>
                  </tr>
                ) : contacts.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="text-center py-10 text-[var(--ms-text-placeholder)]">
                      <div className="flex flex-col items-center gap-1.5">
                        <Users className="w-6 h-6 text-[#BBBFC4]" />
                        <span>暂无匹配的注册用户</span>
                      </div>
                    </td>
                  </tr>
                ) : (
                  contacts.map((c) => {
                    const site = siteMap.get(c.site_id);
                    const traitEntries = Object.entries(c.traits || {});
                    const tags = c.tags || [];
                    return (
                      <tr key={c.id} className={c.unsubscribed ? 'opacity-65' : ''}>
                        <td>
                          <div className="font-medium text-[var(--ms-text-primary)]">{c.email}</div>
                          {c.name && <div className="text-[12px] text-[var(--ms-text-muted)]">{c.name}</div>}
                        </td>
                        <td>
                          <span className="ms-pill">{c.site_name || site?.name || c.site_id}</span>
                        </td>
                        <td>
                          <div className="flex flex-wrap items-center gap-1">
                            {c.country && (
                              <span className="ms-pill">{formatCountry(c.country)}</span>
                            )}
                            {c.locale && <span className="ms-pill ms-pill-acc">{c.locale}</span>}
                            {c.currency && (
                              <span className="ms-pill ms-pill-good">{c.currency}</span>
                            )}
                            {!c.country && !c.locale && !c.currency && (
                              <span className="text-[var(--ms-text-placeholder)]">—</span>
                            )}
                          </div>
                          {c.timezone && (
                            <div className="text-[11px] text-[var(--ms-text-placeholder)] font-mono mt-0.5">
                              {c.timezone}
                            </div>
                          )}
                        </td>
                        <td>
                          <div className="flex flex-wrap items-center gap-1 max-w-[180px]">
                            {tags.map((t) => (
                              <span
                                key={t}
                                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[var(--ms-info-bg)] text-[var(--ms-info-fg)] text-[11px]"
                              >
                                <Tag className="w-2.5 h-2.5" />
                                {t}
                                <button
                                  type="button"
                                  onClick={() => handleRemoveTag(c.id, t)}
                                  className="bg-transparent border-0 p-0 text-[var(--ms-info-fg)] hover:text-[#B42B26] cursor-pointer leading-none"
                                  aria-label={`移除标签 ${t}`}
                                >
                                  <X className="w-2.5 h-2.5" />
                                </button>
                              </span>
                            ))}
                            {addingTagFor === c.id ? (
                              <form
                                className="inline-flex items-center gap-1"
                                onSubmit={(e) => {
                                  e.preventDefault();
                                  handleAddTag(c.id);
                                }}
                              >
                                <input
                                  autoFocus
                                  className="ms-input !h-6 !w-[76px] !px-1.5 text-[11px]"
                                  value={tagDraft}
                                  onChange={(e) => setTagDraft(e.target.value)}
                                  placeholder="vip"
                                  onBlur={() => {
                                    if (!tagDraft.trim()) setAddingTagFor(null);
                                  }}
                                />
                                <button
                                  type="submit"
                                  className="ms-btn ms-btn-sm ms-btn-primary !h-6 !px-1.5 !text-[11px]"
                                >
                                  +
                                </button>
                              </form>
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  setAddingTagFor(c.id);
                                  setTagDraft('');
                                }}
                                className="text-[11px] px-1.5 py-0.5 rounded border border-dashed border-[#BBBFC4] text-[var(--ms-text-muted)] hover:border-[var(--ms-accent)] hover:text-[var(--ms-accent)] bg-transparent cursor-pointer"
                              >
                                + 标签
                              </button>
                            )}
                          </div>
                        </td>
                        <td>
                          {traitEntries.length === 0 ? (
                            <span className="text-[12px] text-[var(--ms-text-placeholder)]">—</span>
                          ) : (
                            <div className="flex flex-wrap gap-1 max-w-[240px]">
                              {traitEntries.slice(0, 4).map(([k, v]) => {
                                const boolTrue = v === true || v === 'true';
                                const boolFalse = v === false || v === 'false';
                                return (
                                  <code
                                    key={k}
                                    title={`${k}: ${String(v)}`}
                                    className={`text-[11px] px-2 py-0.5 rounded-full font-mono max-w-[210px] truncate inline-block ${
                                      boolTrue
                                        ? 'bg-[#D9F5D6] text-[#1F7A14]'
                                        : boolFalse
                                          ? 'bg-[#FEEAD2] text-[#A35A00]'
                                          : 'bg-[#F2F3F5] text-[#51565D]'
                                    }`}
                                  >
                                    {k}:{String(v)}
                                  </code>
                                );
                              })}
                            </div>
                          )}
                        </td>
                        <td>
                          {c.last_event ? (
                            <div>
                              <code className="text-[11px] text-[var(--ms-text-primary)] bg-[#F2F3F5] px-1.5 py-0.5 rounded">
                                {c.last_event}
                              </code>
                              <div className="text-[11px] text-[var(--ms-text-placeholder)] mt-0.5">
                                {formatDateTime(c.last_event_at)}
                              </div>
                            </div>
                          ) : (
                            <span className="text-[var(--ms-text-placeholder)]">—</span>
                          )}
                        </td>
                        <td>
                          <button
                            type="button"
                            onClick={() => handleToggleUnsubscribe(c)}
                            className={`ms-pill cursor-pointer border-0 ${
                              c.unsubscribed ? 'ms-pill-crit' : 'ms-pill-good'
                            }`}
                            title="点击切换退订/订阅状态"
                          >
                            {c.unsubscribed ? '已退订' : '已订阅'}
                          </button>
                        </td>
                        <td className="text-right">
                          <button
                            type="button"
                            className="ms-btn ms-btn-sm ms-btn-ghost ms-btn-danger"
                            onClick={() => handleDelete(c)}
                            title="删除联系人"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </>
      )}

      {/* Suppressions Sub-tab */}
      {subTab === 'suppressions' && (
        <div className="flex flex-col gap-3">
          <div className="px-4 py-2.5 rounded-[8px] bg-[#FDE2E2]/45 border border-[#F54A45]/25 text-[12px] text-[#B42B26]">
            压制名单中的邮箱将被发信引擎在投递前自动拦截（防止向硬退信或垃圾投诉地址重复发送，保护发信域名信誉）。
          </div>

          <div className="ms-table-wrap">
            <table className="ms-table">
              <thead>
                <tr>
                  <th>邮箱地址</th>
                  <th>站点</th>
                  <th>压制原因</th>
                  <th>来源 / 备注</th>
                  <th className="text-right">加入时间</th>
                  <th className="text-right">操作</th>
                </tr>
              </thead>
              <tbody>
                {loadingSup ? (
                  <tr>
                    <td colSpan={6} className="text-center py-8 text-[var(--ms-text-placeholder)]">
                      加载中...
                    </td>
                  </tr>
                ) : suppressions.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="text-center py-10 text-[var(--ms-text-placeholder)]">
                      当前没有被压制的邮箱地址
                    </td>
                  </tr>
                ) : (
                  suppressions.map((sup) => {
                    const site = siteMap.get(sup.site_id);
                    const rMeta =
                      SUPPRESSION_REASON_META[sup.reason] || SUPPRESSION_REASON_META.manual;
                    return (
                      <tr key={sup.id}>
                        <td className="font-medium text-[var(--ms-text-primary)] font-mono text-[13px]">
                          {sup.email}
                        </td>
                        <td>
                          <span className="ms-pill">{site?.name || sup.site_id}</span>
                        </td>
                        <td>
                          <span className={`ms-pill ${rMeta.pillClass}`}>{rMeta.label}</span>
                        </td>
                        <td className="text-[var(--ms-text-muted)] text-[12px]">
                          {sup.note || sup.source || '—'}
                        </td>
                        <td className="text-right text-[var(--ms-text-muted)] whitespace-nowrap">
                          {formatDateTime(sup.created_at)}
                        </td>
                        <td className="text-right">
                          <button
                            type="button"
                            className="ms-btn ms-btn-sm ms-btn-ghost ms-btn-danger"
                            onClick={() => handleDeleteSuppression(sup)}
                          >
                            移出名单
                          </button>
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

      {/* Add Contact Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="添加注册用户"
        subtitle="通常由业务事件 POST /api/events 自动入库，也可在此手动添加"
        footer={
          <>
            <button type="button" className="ms-btn" onClick={() => setCreateOpen(false)}>
              取消
            </button>
            <button
              type="button"
              className="ms-btn ms-btn-primary"
              onClick={handleCreate}
              disabled={creating}
            >
              {creating ? '保存中...' : '保存用户'}
            </button>
          </>
        }
      >
        <div className="flex flex-col gap-3.5">
          <label className="flex flex-col gap-1">
            <span className="text-[12px] font-medium text-[var(--ms-text-primary)]">所属站点</span>
            <select
              className="ms-select"
              value={newSiteId}
              onChange={(e) => setNewSiteId(e.target.value)}
            >
              {sites.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.slug})
                </option>
              ))}
            </select>
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="flex flex-col gap-1">
              <span className="text-[12px] font-medium text-[var(--ms-text-primary)]">邮箱地址</span>
              <input
                type="email"
                className="ms-input"
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
                placeholder="alex@example.com"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[12px] font-medium text-[var(--ms-text-primary)]">姓名 (可选)</span>
              <input
                className="ms-input"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Alex Chen"
              />
            </label>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="flex flex-col gap-1">
              <span className="text-[12px] font-medium text-[var(--ms-text-primary)]">国家 / 地区</span>
              <select
                className="ms-select"
                value={newCountry}
                onChange={(e) => setNewCountry(e.target.value)}
              >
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
              <span className="text-[12px] font-medium text-[var(--ms-text-primary)]">语言 Locale</span>
              <select
                className="ms-select"
                value={newLocale}
                onChange={(e) => setNewLocale(e.target.value)}
              >
                {LOCALE_PRESETS.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="flex flex-col gap-1">
              <span className="text-[12px] font-medium text-[var(--ms-text-primary)]">货币 Currency</span>
              <select
                className="ms-select"
                value={newCurrency}
                onChange={(e) => setNewCurrency(e.target.value)}
              >
                {CURRENCY_PRESETS.map((cur) => (
                  <option key={cur} value={cur}>
                    {cur}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[12px] font-medium text-[var(--ms-text-primary)]">时区 Timezone</span>
              <select
                className="ms-select font-mono text-[12px]"
                value={newTimezone}
                onChange={(e) => setNewTimezone(e.target.value)}
              >
                {TIMEZONE_PRESETS.map((tz) => (
                  <option key={tz} value={tz}>
                    {tz}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>
      </Modal>

      {/* Add Suppression Modal */}
      <Modal
        open={supModalOpen}
        onClose={() => setSupModalOpen(false)}
        title="添加退信 / 压制邮箱"
        subtitle="加入压制名单后，该站点发往此邮箱的任务将自动拦截，防止损害发信信誉"
        footer={
          <>
            <button type="button" className="ms-btn" onClick={() => setSupModalOpen(false)}>
              取消
            </button>
            <button
              type="button"
              className="ms-btn ms-btn-primary"
              onClick={handleCreateSuppression}
              disabled={savingSup}
            >
              {savingSup ? '提交中...' : '加入压制名单'}
            </button>
          </>
        }
      >
        <div className="flex flex-col gap-3.5">
          <label className="flex flex-col gap-1">
            <span className="text-[12px] font-medium text-[var(--ms-text-primary)]">所属站点</span>
            <select
              className="ms-select"
              value={supSiteId}
              onChange={(e) => setSupSiteId(e.target.value)}
            >
              {sites.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.slug})
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-[12px] font-medium text-[var(--ms-text-primary)]">邮箱地址</span>
            <input
              type="email"
              className="ms-input font-mono text-[12px]"
              value={supEmail}
              onChange={(e) => setSupEmail(e.target.value)}
              placeholder="bounced@example.com"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-[12px] font-medium text-[var(--ms-text-primary)]">压制原因</span>
            <select
              className="ms-select"
              value={supReason}
              onChange={(e) => setSupReason(e.target.value as SuppressionReason)}
            >
              <option value="hard_bounce">{SUPPRESSION_REASON_META.hard_bounce.label}</option>
              <option value="complaint">{SUPPRESSION_REASON_META.complaint.label}</option>
              <option value="manual">{SUPPRESSION_REASON_META.manual.label}</option>
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-[12px] font-medium text-[var(--ms-text-primary)]">备注 (可选)</span>
            <input
              className="ms-input"
              value={supNote}
              onChange={(e) => setSupNote(e.target.value)}
              placeholder="例如：SMTP 550 Mailbox does not exist"
            />
          </label>
        </div>
      </Modal>
    </div>
  );
}
