import { useEffect, useState } from 'react';
import {
  Zap,
  MailOpen,
  Download,
  Upload,
  FileSpreadsheet,
  CheckCircle2,
  Clock,
  ShieldOff,
  Send,
} from 'lucide-react';
import type {
  ImportBundleResponse,
  IngestEventResponse,
  MailShellBundle,
  Site,
} from '@shared/types';
import type { MailShellApi } from '../lib/api';
import {
  COMMON_EVENTS,
  COUNTRY_META,
  CURRENCY_PRESETS,
  formatDateTime,
  LOCALE_PRESETS,
  TIMEZONE_PRESETS,
} from '../lib/format';
import { useToast } from '../components/Toast';
import { useI18n } from '../i18n';

interface ImportSimulatePageProps {
  api: MailShellApi;
  sites: Site[];
  selectedSiteId: string;
  onDataChanged: () => void;
}

const SAMPLE_CSV = `email,event,site,name,workspace_name
alice@example.com,user.signup,acme,Alice,Acme Workspace
bob@example.com,checkout.started,acme,Bob,Pulse Team`;

export function ImportSimulatePage({
  api,
  sites,
  selectedSiteId,
  onDataChanged,
}: ImportSimulatePageProps) {
  const toast = useToast();
  const { t } = useI18n();

  // Event simulator state
  const [simSite, setSimSite] = useState('');
  const [simEvent, setSimEvent] = useState('user.signup');
  const [simEmail, setSimEmail] = useState('demo-user@example.com');
  const [simCountry, setSimCountry] = useState('US');
  const [simLocale, setSimLocale] = useState('zh-Hans');
  const [simCurrency, setSimCurrency] = useState('USD');
  const [simTimezone, setSimTimezone] = useState('America/Los_Angeles');
  const [simScopeKey, setSimScopeKey] = useState('');
  const [simVarsText, setSimVarsText] = useState(
    JSON.stringify({ name: 'Alex Chen', workspace_name: 'Acme Workspace', cta_url: 'https://example.com/start' }, null, 2),
  );
  const [simulating, setSimulating] = useState(false);
  const [simResult, setSimResult] = useState<IngestEventResponse | null>(null);
  const [openedLogCounts, setOpenedLogCounts] = useState<Record<string, number>>({});
  const [openingLogId, setOpeningLogId] = useState<string | null>(null);

  // JSON bundle import/export state
  const [exporting, setExporting] = useState(false);
  const [jsonInput, setJsonInput] = useState('');
  const [importMode, setImportMode] = useState<'merge' | 'replace'>('merge');
  const [importingJson, setImportingJson] = useState(false);
  const [jsonImportRes, setJsonImportRes] = useState<ImportBundleResponse | null>(null);

  // CSV batch import state
  const [csvText, setCsvText] = useState(SAMPLE_CSV);
  const [csvDefaultSite, setCsvDefaultSite] = useState('');
  const [csvDefaultEvent, setCsvDefaultEvent] = useState('user.signup');
  const [importingCsv, setImportingCsv] = useState(false);
  const [csvImportRes, setCsvImportRes] = useState<ImportBundleResponse | null>(null);

  useEffect(() => {
    const active = sites.find((s) => s.id === selectedSiteId) || sites[0];
    if (active) {
      setSimSite((prev) => prev || active.slug);
      setCsvDefaultSite((prev) => prev || active.slug);
    }
  }, [sites, selectedSiteId]);

  useEffect(() => {
    if (selectedSiteId) {
      const active = sites.find((s) => s.id === selectedSiteId);
      if (active) {
        setSimSite(active.slug);
        setCsvDefaultSite(active.slug);
      }
    }
  }, [selectedSiteId, sites]);

  const handleSimulate = async () => {
    if (!simSite || !simEvent.trim() || !simEmail.trim()) {
      toast('请填写站点、事件名和收件人邮箱', 'error');
      return;
    }
    let vars: Record<string, string> = {};
    if (simVarsText.trim()) {
      try {
        vars = JSON.parse(simVarsText);
      } catch {
        toast('模板变量 JSON 格式无效，请检查语法', 'error');
        return;
      }
    }
    setSimulating(true);
    try {
      const res = await api.ingestEvent({
        site: simSite,
        event: simEvent.trim(),
        email: simEmail.trim(),
        ui_locale: simLocale || undefined,
        country: simCountry || undefined,
        currency: simCurrency || undefined,
        timezone: simTimezone || undefined,
        scope_key: simScopeKey.trim() || undefined,
        vars,
        process_immediate: true,
      });
      setSimResult(res);
      toast(
        `事件已触发：立即发送 ${res.sent_logs.length} 封，入队 ${res.scheduled_jobs.length} 条，取消 ${res.cancelled_job_ids.length} 条`,
        'success',
      );
      onDataChanged();
    } catch (err) {
      toast(err instanceof Error ? err.message : '模拟触发失败', 'error');
    } finally {
      setSimulating(false);
    }
  };

  const handleTriggerOpen = async (logId: string) => {
    setOpeningLogId(logId);
    try {
      const ok = await api.triggerOpenPixel(logId);
      if (ok) {
        setOpenedLogCounts((prev) => ({ ...prev, [logId]: (prev[logId] || 0) + 1 }));
        toast('已命中 /t/o/:logId.gif 追踪像素，打开次数 +1！', 'success');
        onDataChanged();
      } else {
        toast('像素请求失败', 'error');
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : '像素请求失败', 'error');
    } finally {
      setOpeningLogId(null);
    }
  };

  const handleExport = async () => {
    setExporting(true);
    try {
      const bundle = await api.exportBundle(selectedSiteId || undefined);
      const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `mailshell-bundle-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      toast(`已导出 ${bundle.sites.length} 个站点的配置包`, 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : '导出失败', 'error');
    } finally {
      setExporting(false);
    }
  };

  const handleImportJson = async () => {
    if (!jsonInput.trim()) {
      toast('请粘贴或上传 JSON 配置包', 'error');
      return;
    }
    let parsed: MailShellBundle;
    try {
      parsed = JSON.parse(jsonInput);
    } catch {
      toast('JSON 解析失败，请检查格式', 'error');
      return;
    }
    setImportingJson(true);
    try {
      const res = await api.importBundle({ bundle: parsed, mode: importMode });
      setJsonImportRes(res);
      toast(
        `导入完成：站点 ${res.imported_sites}，模板 ${res.imported_templates}，规则 ${res.imported_rules}`,
        'success',
      );
      onDataChanged();
    } catch (err) {
      toast(err instanceof Error ? err.message : '导入 JSON 失败', 'error');
    } finally {
      setImportingJson(false);
    }
  };

  const handleImportCsv = async () => {
    if (!csvText.trim()) {
      toast('请输入或上传 CSV 数据', 'error');
      return;
    }
    setImportingCsv(true);
    try {
      const res = await api.importBundle({
        csv: csvText,
        default_site: csvDefaultSite || undefined,
        default_event: csvDefaultEvent.trim() || 'user.signup',
      });
      setCsvImportRes(res);
      toast(
        `批量导入完成：处理 ${res.imported_events ?? 0} 条事件，创建 ${res.scheduled_jobs ?? 0} 条任务`,
        'success',
      );
      onDataChanged();
    } catch (err) {
      toast(err instanceof Error ? err.message : '导入 CSV 失败', 'error');
    } finally {
      setImportingCsv(false);
    }
  };

  const handleFileUpload = (
    e: React.ChangeEvent<HTMLInputElement>,
    setter: (val: string) => void,
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') setter(reader.result);
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  return (
    <div className="flex flex-col gap-5">
      {/* Section 1: Interactive Event Simulator */}
      <div className="ms-panel flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[var(--ms-divider)]">
          <div>
            <h2 className="text-[15px] font-semibold text-[var(--ms-text-primary)] m-0 flex items-center gap-1.5">
              <Zap className="w-4 h-4 text-[var(--ms-accent)]" />
              {t('import.simulateTitle')}
            </h2>
            <p className="text-[12px] text-[var(--ms-text-muted)] m-0 mt-0.5">
              向 <code>POST /api/events</code> 发送真实测试事件，立即验证规则匹配、延迟入队、取消逻辑与打开像素追踪
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
          {/* Form */}
          <div className="flex flex-col gap-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="flex flex-col gap-1">
                <span className="text-[12px] text-[var(--ms-text-muted)]">目标站点</span>
                <select
                  className="ms-select"
                  value={simSite}
                  onChange={(e) => setSimSite(e.target.value)}
                >
                  {sites.map((s) => (
                    <option key={s.id} value={s.slug}>
                      {s.name} ({s.slug})
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-1">
                <span className="text-[12px] text-[var(--ms-text-muted)]">收件人邮箱</span>
                <input
                  type="email"
                  className="ms-input"
                  value={simEmail}
                  onChange={(e) => setSimEmail(e.target.value)}
                  placeholder="user@example.com"
                />
              </label>
            </div>

            <label className="flex flex-col gap-1">
              <span className="text-[12px] text-[var(--ms-text-muted)]">事件名称 (event)</span>
              <input
                className="ms-input font-mono text-[12px]"
                value={simEvent}
                onChange={(e) => setSimEvent(e.target.value)}
              />
              <div className="flex flex-wrap gap-1.5 mt-1">
                {COMMON_EVENTS.map((ev) => (
                  <button
                    key={ev.value}
                    type="button"
                    onClick={() => setSimEvent(ev.value)}
                    className={`ms-chip !h-6 !text-[11px] !px-2`}
                    aria-pressed={simEvent === ev.value}
                  >
                    {ev.value}
                  </button>
                ))}
              </div>
            </label>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <label className="flex flex-col gap-1">
                <span className="text-[11px] text-[var(--ms-text-muted)]">国家 Country</span>
                <select
                  className="ms-select !h-8 text-[12px]"
                  value={simCountry}
                  onChange={(e) => setSimCountry(e.target.value)}
                >
                  {Object.entries(COUNTRY_META)
                    .filter(([k]) => k !== 'UNKNOWN')
                    .map(([code, meta]) => (
                      <option key={code} value={code}>
                        {code}
                      </option>
                    ))}
                </select>
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-[11px] text-[var(--ms-text-muted)]">语言 ui_locale</span>
                <select
                  className="ms-select !h-8 text-[12px]"
                  value={simLocale}
                  onChange={(e) => setSimLocale(e.target.value)}
                >
                  {LOCALE_PRESETS.map((l) => (
                    <option key={l.code} value={l.code}>
                      {l.code}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-[11px] text-[var(--ms-text-muted)]">货币 Currency</span>
                <select
                  className="ms-select !h-8 text-[12px]"
                  value={simCurrency}
                  onChange={(e) => setSimCurrency(e.target.value)}
                >
                  {CURRENCY_PRESETS.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-[11px] text-[var(--ms-text-muted)]">时区 Timezone</span>
                <select
                  className="ms-select !h-8 font-mono text-[11px]"
                  value={simTimezone}
                  onChange={(e) => setSimTimezone(e.target.value)}
                >
                  {TIMEZONE_PRESETS.map((tz) => (
                    <option key={tz} value={tz}>
                      {tz}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <label className="flex flex-col gap-1">
              <span className="text-[12px] text-[var(--ms-text-muted)]">
                自定义变量 (vars JSON) · 可选 scope_key:{' '}
                <input
                  className="ms-input !inline-block !w-[160px] !h-6 ml-1 font-mono text-[11px]"
                  value={simScopeKey}
                  onChange={(e) => setSimScopeKey(e.target.value)}
                  placeholder="order_123"
                />
              </span>
              <textarea
                className="ms-textarea font-mono text-[12px] min-h-[104px]"
                value={simVarsText}
                onChange={(e) => setSimVarsText(e.target.value)}
                spellCheck={false}
              />
            </label>

            <button
              type="button"
              className="ms-btn ms-btn-primary self-start"
              onClick={handleSimulate}
              disabled={simulating}
            >
              <Zap className="w-4 h-4" />
              {simulating ? t('common.loading') : t('import.simulateBtn')}
            </button>
          </div>

          {/* Live Execution Result */}
          <div className="bg-[var(--ms-surface-subpanel)] rounded-[8px] border border-[var(--ms-border-card)] p-4 min-h-[260px] flex flex-col gap-3">
            <div className="text-[13px] font-medium text-[var(--ms-text-primary)]">执行结果回执</div>
            {!simResult ? (
              <div className="flex-1 flex flex-col items-center justify-center text-center text-[12px] text-[var(--ms-text-placeholder)] py-8 gap-1.5">
                <Send className="w-6 h-6 text-[#BBBFC4]" />
                <span>点击左侧「模拟触发事件」即可实时查看规则执行结果</span>
                <span>0 延迟规则会立即发送，并可直接在此点击模拟打开追踪像素</span>
              </div>
            ) : (
              <div className="flex flex-col gap-3 text-[12px]">
                <div className="flex items-center gap-2 text-[#1F7A14] bg-[#D9F5D6]/70 px-3 py-2 rounded-[6px]">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>
                    事件 <code className="font-mono">{simResult.event.event_name}</code> 已记录
                    (ID: {simResult.event.id.slice(0, 8)})
                  </span>
                </div>

                {/* Cancelled jobs */}
                {simResult.cancelled_job_ids.length > 0 && (
                  <div className="flex items-center gap-2 text-[#B42B26] bg-[#FDE2E2]/70 px-3 py-2 rounded-[6px]">
                    <ShieldOff className="w-4 h-4 shrink-0" />
                    <span>
                      已自动取消 {simResult.cancelled_job_ids.length} 条匹配的延迟待发任务
                    </span>
                  </div>
                )}

                {/* Immediately Sent Logs with Simulate Open Pixel */}
                {simResult.sent_logs.length > 0 && (
                  <div className="flex flex-col gap-2">
                    <div className="font-medium text-[var(--ms-text-primary)]">
                      已立即发送 ({simResult.sent_logs.length})
                    </div>
                    {simResult.sent_logs.map((log) => (
                      <div
                        key={log.id}
                        className="bg-white border border-[var(--ms-border-card)] rounded-[6px] p-3 flex flex-col gap-2"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="font-medium text-[var(--ms-text-primary)] truncate">{log.subject}</div>
                            <div className="text-[var(--ms-text-muted)] mt-0.5">
                              收件人: {log.recipient_email} · Log: <code>{log.id}</code>
                            </div>
                          </div>
                          <span className="ms-pill ms-pill-good shrink-0">已发送</span>
                        </div>
                        <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--ms-divider)]">
                          <span className="text-[var(--ms-text-muted)]">
                            打开次数：
                            <strong className="text-[#1F7A14]">
                              {log.open_count + (openedLogCounts[log.id] || 0)}
                            </strong>
                          </span>
                          <button
                            type="button"
                            className="ms-btn ms-btn-sm ms-btn-primary"
                            disabled={openingLogId === log.id}
                            onClick={() => handleTriggerOpen(log.id)}
                          >
                            <MailOpen className="w-3.5 h-3.5" />
                            {openingLogId === log.id ? '请求中...' : '模拟打开邮件 (Pixel)'}
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {/* Scheduled Jobs Created */}
                {simResult.scheduled_jobs.length > 0 && (
                  <div className="flex flex-col gap-2">
                    <div className="font-medium text-[var(--ms-text-primary)]">
                      已创建队列任务 ({simResult.scheduled_jobs.length})
                    </div>
                    {simResult.scheduled_jobs.map((job) => (
                      <div
                        key={job.id}
                        className="bg-white border border-[var(--ms-border-card)] rounded-[6px] p-2.5 flex items-center justify-between gap-2"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <Clock className="w-3.5 h-3.5 text-[#FF8800] shrink-0" />
                          <span className="truncate">{job.recipient_email}</span>
                          <span className="text-[var(--ms-text-placeholder)]">
                            计划于 {formatDateTime(job.run_at)}
                          </span>
                        </div>
                        <span className="ms-pill ms-pill-warn shrink-0">{job.status}</span>
                      </div>
                    ))}
                  </div>
                )}

                {simResult.sent_logs.length === 0 &&
                  simResult.scheduled_jobs.length === 0 &&
                  simResult.cancelled_job_ids.length === 0 && (
                    <div className="text-[var(--ms-text-muted)] bg-white border border-[var(--ms-border-card)] rounded-[6px] p-3">
                      当前站点没有启用的规则匹配事件 <code>{simResult.event.event_name}</code>。可前往「自动化规则」添加对应规则。
                    </div>
                  )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Section 2: JSON Bundle & CSV Import/Export */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
        {/* JSON Bundle Import / Export */}
        <div className="ms-panel flex flex-col gap-3.5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-[15px] font-semibold text-[var(--ms-text-primary)] m-0">
                JSON 配置包导入 / 导出
              </h2>
              <p className="text-[12px] text-[var(--ms-text-muted)] m-0 mt-0.5">
                一键迁移站点配置、HTML 模板库与自动化规则
              </p>
            </div>
            <button
              type="button"
              className="ms-btn ms-btn-sm"
              onClick={handleExport}
              disabled={exporting}
            >
              <Download className="w-3.5 h-3.5 text-[var(--ms-accent)]" />
              {exporting ? t('common.loading') : t('import.exportBtn')}
            </button>
          </div>

          <textarea
            className="ms-textarea font-mono text-[12px] min-h-[150px]"
            value={jsonInput}
            onChange={(e) => setJsonInput(e.target.value)}
            placeholder='粘贴 MailShell JSON Bundle（{ "version": "1.0", "sites": [...] }）...'
            spellCheck={false}
          />

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <label className="ms-btn ms-btn-sm cursor-pointer">
                <Upload className="w-3.5 h-3.5" />
                选择 JSON 文件
                <input
                  type="file"
                  accept=".json,application/json"
                  className="hidden"
                  onChange={(e) => handleFileUpload(e, setJsonInput)}
                />
              </label>
              <select
                className="ms-select !w-auto !h-7 text-[12px]"
                value={importMode}
                onChange={(e) => setImportMode(e.target.value as 'merge' | 'replace')}
              >
                <option value="merge">合并模式 (Merge)</option>
                <option value="replace">覆盖模式 (Replace)</option>
              </select>
            </div>

            <button
              type="button"
              className="ms-btn ms-btn-sm ms-btn-primary"
              onClick={handleImportJson}
              disabled={importingJson}
            >
              {importingJson ? '导入中...' : '导入配置包'}
            </button>
          </div>

          {jsonImportRes && (
            <div className="text-[12px] bg-[#D9F5D6]/60 text-[#1F7A14] rounded-[6px] px-3 py-2">
              导入成功：站点 {jsonImportRes.imported_sites} · 模板 {jsonImportRes.imported_templates}{' '}
              · 规则 {jsonImportRes.imported_rules}
            </div>
          )}
        </div>

        {/* CSV Batch Contacts / Events Import */}
        <div className="ms-panel flex flex-col gap-3.5">
          <div>
            <h2 className="text-[15px] font-semibold text-[var(--ms-text-primary)] m-0 flex items-center gap-1.5">
              <FileSpreadsheet className="w-4 h-4 text-[#2EA121]" />
              CSV 联系人 / 事件批量导入
            </h2>
            <p className="text-[12px] text-[var(--ms-text-muted)] m-0 mt-0.5">
              支持列 <code>email,event,site,name,...</code>，其余列自动作为模板变量传入
            </p>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <label className="flex flex-col gap-1">
              <span className="text-[11px] text-[var(--ms-text-muted)]">默认站点 (CSV 缺省时使用)</span>
              <select
                className="ms-select !h-8 text-[12px]"
                value={csvDefaultSite}
                onChange={(e) => setCsvDefaultSite(e.target.value)}
              >
                {sites.map((s) => (
                  <option key={s.id} value={s.slug}>
                    {s.name} ({s.slug})
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[11px] text-[var(--ms-text-muted)]">默认事件名</span>
              <input
                className="ms-input !h-8 font-mono text-[12px]"
                value={csvDefaultEvent}
                onChange={(e) => setCsvDefaultEvent(e.target.value)}
              />
            </label>
          </div>

          <textarea
            className="ms-textarea font-mono text-[12px] min-h-[120px]"
            value={csvText}
            onChange={(e) => setCsvText(e.target.value)}
            spellCheck={false}
          />

          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="ms-btn ms-btn-sm cursor-pointer">
              <Upload className="w-3.5 h-3.5" />
              上传 CSV 文件
              <input
                type="file"
                accept=".csv,text/csv"
                className="hidden"
                onChange={(e) => handleFileUpload(e, setCsvText)}
              />
            </label>
            <button
              type="button"
              className="ms-btn ms-btn-sm ms-btn-primary"
              onClick={handleImportCsv}
              disabled={importingCsv}
            >
              {importingCsv ? '导入中...' : '批量导入并触发'}
            </button>
          </div>

          {csvImportRes && (
            <div className="text-[12px] bg-[#D9F5D6]/60 text-[#1F7A14] rounded-[6px] px-3 py-2">
              批量导入成功：事件 {csvImportRes.imported_events ?? 0} 条 · 生成任务{' '}
              {csvImportRes.scheduled_jobs ?? 0} 条
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
