import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ComponentType,
  type CSSProperties,
} from 'react';
import {
  LayoutDashboard,
  FileCode2,
  Workflow,
  CalendarRange,
  Filter,
  Users,
  History,
  Server,
  FlaskConical,
  Plus,
  Zap,
  Globe,
  Cloud,
  ChevronDown,
  ChevronRight,
  Languages,
} from 'lucide-react';
import type { EmailCategory, MailShellAppProps, MailShellTab, Site } from '@shared/types';
import {
  ApiClientError,
  createApiClient,
  getStoredAdminKey,
  setStoredAdminKey,
} from './lib/api';
import { I18nProvider, useI18n, type TranslationKey, type UiLocaleCode } from './i18n';
import { BrandMark } from './components/BrandMark';
import { Modal } from './components/Drawer';
import { ToastProvider } from './components/Toast';
import { OverviewPage } from './pages/OverviewPage';
import { TemplatesPage } from './pages/TemplatesPage';
import { RulesPage } from './pages/RulesPage';
import { CampaignsPage } from './pages/CampaignsPage';
import { SegmentsPage } from './pages/SegmentsPage';
import { ContactsPage } from './pages/ContactsPage';
import { LogsJobsPage } from './pages/LogsJobsPage';
import { SitesProvidersPage } from './pages/SitesProvidersPage';
import { ImportSimulatePage } from './pages/ImportSimulatePage';

export interface MailShellExtendedProps extends MailShellAppProps {
  /** Initial UI language code (e.g. 'en', 'zh-CN', 'ja'); also configurable via ?lang= */
  locale?: UiLocaleCode;
  /** Runtime CSS custom property overrides (e.g. { '--ms-accent': '#6366F1', '--ms-radius-button': '10px' }) */
  uiTokens?: Record<string, string>;
}

interface NavItem {
  id: MailShellTab;
  labelKey: TranslationKey;
  subtitleKey: TranslationKey;
  group: 'core' | 'growth';
  icon: ComponentType<{ className?: string; strokeWidth?: number }>;
}

const NAV_ITEMS: NavItem[] = [
  {
    id: 'overview',
    labelKey: 'nav.overview',
    subtitleKey: 'overview.subtitle',
    group: 'core',
    icon: LayoutDashboard,
  },
  {
    id: 'templates',
    labelKey: 'nav.templates',
    subtitleKey: 'templates.subtitle',
    group: 'core',
    icon: FileCode2,
  },
  {
    id: 'rules',
    labelKey: 'nav.rules',
    subtitleKey: 'rules.subtitle',
    group: 'core',
    icon: Workflow,
  },
  {
    id: 'logs',
    labelKey: 'nav.logs',
    subtitleKey: 'logs.subtitle',
    group: 'core',
    icon: History,
  },
  {
    id: 'sites',
    labelKey: 'nav.sites',
    subtitleKey: 'sites.subtitle',
    group: 'core',
    icon: Server,
  },
  {
    id: 'segments',
    labelKey: 'nav.segments',
    subtitleKey: 'segments.subtitle',
    group: 'growth',
    icon: Filter,
  },
  {
    id: 'campaigns',
    labelKey: 'nav.campaigns',
    subtitleKey: 'campaigns.subtitle',
    group: 'growth',
    icon: CalendarRange,
  },
  {
    id: 'contacts',
    labelKey: 'nav.contacts',
    subtitleKey: 'contacts.subtitle',
    group: 'growth',
    icon: Users,
  },
  {
    id: 'import',
    labelKey: 'nav.import',
    subtitleKey: 'import.subtitle',
    group: 'growth',
    icon: FlaskConical,
  },
];

const VALID_TABS = new Set<MailShellTab>([
  'overview',
  'transactional',
  'templates',
  'rules',
  'campaigns',
  'segments',
  'contacts',
  'logs',
  'sites',
  'import',
]);

function readUrlParams() {
  if (typeof window === 'undefined') {
    return { embed: false, site: '', tab: null as MailShellTab | null };
  }
  const sp = new URLSearchParams(window.location.search);
  const embed = sp.get('embed') === '1' || sp.get('embed') === 'true';
  const site = sp.get('site') || '';
  const rawTab = sp.get('tab') as MailShellTab | null;
  const tab = rawTab && VALID_TABS.has(rawTab) ? rawTab : null;
  return { embed, site, tab };
}

function MailShellInner(props: MailShellExtendedProps) {
  const { locale, setLocale, locales, t } = useI18n();
  const urlParams = useMemo(() => readUrlParams(), []);
  const isEmbedded = props.embedded ?? urlParams.embed;
  const lockedSiteSlug = (props.siteSlug ?? urlParams.site).trim();
  const api = useMemo(() => createApiClient(props.apiBase ?? ''), [props.apiBase]);

  const rawInitial = props.initialTab ?? urlParams.tab ?? 'overview';
  const [activeTab, setActiveTab] = useState<MailShellTab>(
    rawInitial === 'transactional' ? 'rules' : rawInitial,
  );
  const [rulesInitialMode, setRulesInitialMode] = useState<EmailCategory>(
    rawInitial === 'transactional' ? 'transactional' : 'marketing',
  );
  const [growthExpanded, setGrowthExpanded] = useState(true);
  const [sites, setSites] = useState<Site[]>([]);
  const [selectedSiteId, setSelectedSiteId] = useState<string>('');
  const [pendingCount, setPendingCount] = useState<number>(0);
  const [upcomingCampaignsCount, setUpcomingCampaignsCount] = useState<number>(0);
  const [refreshKey, setRefreshKey] = useState(0);
  const [createTemplateSignal, setCreateTemplateSignal] = useState(0);
  const [authRequired, setAuthRequired] = useState(false);
  const [adminKeyDraft, setAdminKeyDraft] = useState(() => getStoredAdminKey());

  const handleNavigate = useCallback((tab: MailShellTab) => {
    if (tab === 'transactional') {
      setRulesInitialMode('transactional');
      setActiveTab('rules');
      return;
    }
    if (tab === 'rules') {
      setRulesInitialMode('marketing');
    }
    setActiveTab(tab);
  }, []);

  const loadBootstrap = useCallback(async () => {
    try {
      const [sitesRes, overviewRes] = await Promise.all([
        api.listSites(),
        api.getOverview(),
      ]);
      setAuthRequired(false);
      setSites(sitesRes.sites);
      setPendingCount(overviewRes.totals.pending_jobs);
      setUpcomingCampaignsCount(overviewRes.totals.upcoming_campaigns_count ?? 0);

      if (lockedSiteSlug) {
        const matched = sitesRes.sites.find(
          (s) => s.slug.toLowerCase() === lockedSiteSlug.toLowerCase() || s.id === lockedSiteSlug,
        );
        if (matched) setSelectedSiteId(matched.id);
      }
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 401) {
        setAuthRequired(true);
      }
    }
  }, [api, lockedSiteSlug]);

  useEffect(() => {
    loadBootstrap();
  }, [loadBootstrap, refreshKey]);

  const handleDataChanged = useCallback(() => {
    setRefreshKey((k) => k + 1);
  }, []);

  const currentNav = NAV_ITEMS.find((n) => n.id === activeTab) || NAV_ITEMS[0];
  const lockedSite = useMemo(
    () =>
      lockedSiteSlug
        ? sites.find(
            (s) =>
              s.slug.toLowerCase() === lockedSiteSlug.toLowerCase() || s.id === lockedSiteSlug,
          ) || null
        : null,
    [sites, lockedSiteSlug],
  );

  const handleQuickNewTemplate = () => {
    handleNavigate('templates');
    setCreateTemplateSignal((n) => n + 1);
  };

  const handleQuickSimulate = () => {
    handleNavigate('import');
  };

  const effectiveSiteId = lockedSite ? lockedSite.id : selectedSiteId;

  const renderNavItem = (item: NavItem) => {
    const Icon = item.icon;
    const active = activeTab === item.id;
    return (
      <button
        key={item.id}
        type="button"
        className="ms-nav-item"
        aria-current={active ? 'page' : undefined}
        onClick={() => handleNavigate(item.id)}
      >
        <Icon className="w-4 h-4 shrink-0" strokeWidth={1.75} />
        <span className="flex-1 truncate">{t(item.labelKey)}</span>
        {item.id === 'logs' && pendingCount > 0 && (
          <span className="text-[11px] leading-4 min-w-[18px] text-center px-1.5 rounded-full bg-[#D83931] text-white font-medium">
            {pendingCount}
          </span>
        )}
        {item.id === 'campaigns' && upcomingCampaignsCount > 0 && (
          <span className="text-[11px] leading-4 min-w-[18px] text-center px-1.5 rounded-full bg-[var(--ms-info-bg)] text-[var(--ms-accent-active)] font-medium">
            {upcomingCampaignsCount}
          </span>
        )}
      </button>
    );
  };

  return (
    <div
      data-theme="apple-glass"
      style={props.uiTokens as CSSProperties | undefined}
      className={
        isEmbedded
          ? 'min-h-screen text-[var(--ms-text-primary)] flex flex-col'
          : 'min-h-screen text-[var(--ms-text-primary)] grid grid-cols-1 md:grid-cols-[244px_minmax(0,1fr)]'
      }
    >
      {/* Standalone Floating Apple Liquid Glass Sidebar */}
      {!isEmbedded && (
        <aside className="ms-shell-sidebar px-3 py-4 flex flex-col md:sticky md:top-0 md:h-screen md:overflow-y-auto">
          {/* Brand Lockup */}
          <div className="flex items-center gap-2.5 px-2.5 pb-4">
            <BrandMark size={24} />
            <div className="min-w-0 flex items-baseline gap-1.5">
              <span className="text-[15px] font-semibold tracking-tight text-[var(--ms-text-primary)]">
                {t('app.name')}
              </span>
              <span className="text-[11px] text-[var(--ms-text-placeholder)] font-medium">v1.4</span>
            </div>
          </div>

          {/* 2-Section Clean Navigation (Core + Collapsible Growth) */}
          <nav className="flex flex-col gap-4 flex-1" aria-label="Primary Navigation">
            <div className="flex flex-col gap-0.5">
              <div className="px-2.5 pt-1 pb-1 text-[11px] font-medium uppercase tracking-wider text-[var(--ms-text-muted)]">
                {t('nav.groupCore')}
              </div>
              {NAV_ITEMS.filter((n) => n.group === 'core').map(renderNavItem)}
            </div>

            <div className="flex flex-col gap-0.5">
              <button
                type="button"
                onClick={() => setGrowthExpanded((v) => !v)}
                className="flex items-center justify-between px-2.5 pt-1 pb-1 text-[11px] font-medium uppercase tracking-wider text-[var(--ms-text-muted)] hover:text-[var(--ms-text-primary)] bg-transparent border-0 cursor-pointer w-full text-left"
              >
                <span>{t('nav.groupGrowth')}</span>
                {growthExpanded ? (
                  <ChevronDown className="w-3.5 h-3.5" strokeWidth={1.75} />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5" strokeWidth={1.75} />
                )}
              </button>
              {growthExpanded &&
                NAV_ITEMS.filter((n) => n.group === 'growth').map(renderNavItem)}
            </div>
          </nav>

          {/* Bottom Footer: Clean 10-Language Selector + Runtime Status */}
          <div className="mt-4 pt-3 border-t border-[#0F172A]/[0.08] px-1 flex flex-col gap-2.5">
            <div className="relative flex items-center">
              <Languages
                className="w-4 h-4 text-[var(--ms-text-muted)] absolute left-3 pointer-events-none"
                strokeWidth={1.75}
              />
              <select
                aria-label={t('theme.language')}
                className="ms-select ms-pill-control !pl-9 !text-[12.5px]"
                value={locale}
                onChange={(e) => setLocale(e.target.value as UiLocaleCode)}
              >
                {locales.map((item) => (
                  <option key={item.code} value={item.code}>
                    {item.nativeLabel}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center justify-between text-[11px] text-[var(--ms-text-muted)] px-1.5">
              <div className="flex items-center gap-1.5 min-w-0">
                <Cloud className="w-3.5 h-3.5 text-[var(--ms-accent)] shrink-0" strokeWidth={1.75} />
                <span className="truncate">Cloudflare Workers · D1</span>
              </div>
              <span className="w-2 h-2 rounded-full bg-[#2EA121] shrink-0" />
            </div>
          </div>
        </aside>
      )}

      {/* Main Content Area */}
      <main className="ms-shell-main min-w-0 flex flex-col">
        {/* Topbar */}
        <header
          className={`ms-shell-topbar sticky top-0 z-20 ${
            isEmbedded ? 'px-4 pt-2.5 pb-0' : 'ms-shell-topbar-standalone px-6 py-3'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            {/* Title / Embedded Brand */}
            <div className="min-w-0 flex items-center gap-2.5">
              {isEmbedded && <BrandMark size={20} />}
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h1 className="text-[18px] sm:text-[20px] font-semibold leading-7 text-[var(--ms-text-primary)] m-0">
                    {isEmbedded ? t('app.name') : t(currentNav.labelKey)}
                  </h1>
                  {isEmbedded && (
                    <span className="text-[12px] text-[var(--ms-text-placeholder)] hidden sm:inline">
                      {t(currentNav.labelKey)}
                    </span>
                  )}
                </div>
                {!isEmbedded && (
                  <p className="text-[12px] text-[var(--ms-text-muted)] m-0 mt-0.5 truncate">
                    {t(currentNav.subtitleKey)}
                  </p>
                )}
              </div>
            </div>

            {/* Unified 36px Pill Top-Right Controls */}
            <div className="flex flex-wrap items-center gap-2">
              {lockedSite ? (
                <span className="ms-pill ms-pill-acc !h-9 !px-3.5 !text-[13px] inline-flex items-center gap-1.5">
                  <Globe className="w-4 h-4" strokeWidth={1.75} />
                  {lockedSite.name} ({lockedSite.slug})
                </span>
              ) : (
                <div className="relative flex items-center">
                  <Globe
                    className="w-4 h-4 text-[var(--ms-text-muted)] absolute left-3 pointer-events-none"
                    strokeWidth={1.75}
                  />
                  <select
                    aria-label={t('app.allSites')}
                    className="ms-select ms-pill-control !w-auto min-w-[152px] !pl-9 !text-[13px]"
                    value={selectedSiteId}
                    onChange={(e) => setSelectedSiteId(e.target.value)}
                  >
                    <option value="">{t('app.allSites')}</option>
                    {sites.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {isEmbedded && (
                <div className="relative flex items-center">
                  <Languages
                    className="w-4 h-4 text-[var(--ms-text-muted)] absolute left-3 pointer-events-none"
                    strokeWidth={1.75}
                  />
                  <select
                    aria-label={t('theme.language')}
                    className="ms-select ms-pill-control !w-auto !pl-9 !text-[13px]"
                    value={locale}
                    onChange={(e) => setLocale(e.target.value as UiLocaleCode)}
                  >
                    {locales.map((item) => (
                      <option key={item.code} value={item.code}>
                        {item.nativeLabel}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <button type="button" className="ms-btn" onClick={handleQuickSimulate}>
                <Zap className="w-4 h-4 text-[var(--ms-accent)]" strokeWidth={1.75} />
                {t('nav.simulateEvent')}
              </button>

              <button
                type="button"
                className="ms-btn ms-btn-primary"
                onClick={handleQuickNewTemplate}
              >
                <Plus className="w-4 h-4" strokeWidth={2} />
                {t('nav.newTemplate')}
              </button>
            </div>
          </div>

          {/* Embedded Mode Horizontal Underline Tabs */}
          {isEmbedded && (
            <div className="ms-tabs !border-b-0 mt-2 overflow-x-auto" role="tablist">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    aria-selected={activeTab === item.id}
                    className="ms-tab !text-[13px] !py-2"
                    onClick={() => handleNavigate(item.id)}
                  >
                    <Icon className="w-4 h-4" strokeWidth={1.75} />
                    {t(item.labelKey)}
                    {item.id === 'logs' && pendingCount > 0 && (
                      <span className="ms-pill ms-pill-warn">{pendingCount}</span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </header>

        {/* Active View Body */}
        <div className={isEmbedded ? 'p-4 flex-1' : 'px-5 md:px-6 py-5 flex-1 max-w-[1440px] w-full'}>
          {activeTab === 'overview' && (
            <OverviewPage
              api={api}
              selectedSiteId={effectiveSiteId}
              sites={sites}
              refreshKey={refreshKey}
              onNavigate={handleNavigate}
              onSelectSite={lockedSite ? undefined : (id) => setSelectedSiteId(id)}
            />
          )}

          {activeTab === 'templates' && (
            <TemplatesPage
              api={api}
              sites={sites}
              selectedSiteId={effectiveSiteId}
              refreshKey={refreshKey}
              createSignal={createTemplateSignal}
              onDataChanged={handleDataChanged}
            />
          )}

          {activeTab === 'rules' && (
            <RulesPage
              api={api}
              sites={sites}
              selectedSiteId={effectiveSiteId}
              refreshKey={refreshKey}
              mode={rulesInitialMode}
              onDataChanged={handleDataChanged}
            />
          )}

          {activeTab === 'campaigns' && (
            <CampaignsPage
              api={api}
              sites={sites}
              selectedSiteId={effectiveSiteId}
              refreshKey={refreshKey}
              onDataChanged={handleDataChanged}
            />
          )}

          {activeTab === 'segments' && (
            <SegmentsPage
              api={api}
              sites={sites}
              selectedSiteId={effectiveSiteId}
              refreshKey={refreshKey}
              onDataChanged={handleDataChanged}
            />
          )}

          {activeTab === 'contacts' && (
            <ContactsPage
              api={api}
              sites={sites}
              selectedSiteId={effectiveSiteId}
              refreshKey={refreshKey}
              onDataChanged={handleDataChanged}
            />
          )}

          {activeTab === 'logs' && (
            <LogsJobsPage
              api={api}
              selectedSiteId={effectiveSiteId}
              refreshKey={refreshKey}
              onDataChanged={handleDataChanged}
            />
          )}

          {activeTab === 'sites' && (
            <SitesProvidersPage
              api={api}
              sites={sites}
              selectedSiteId={effectiveSiteId}
              onDataChanged={handleDataChanged}
            />
          )}

          {activeTab === 'import' && (
            <ImportSimulatePage
              api={api}
              sites={sites}
              selectedSiteId={effectiveSiteId}
              onDataChanged={handleDataChanged}
            />
          )}
        </div>
      </main>

      {/* Admin API Key Auth Modal (triggered only when Worker returns 401) */}
      <Modal
        open={authRequired}
        onClose={() => setAuthRequired(false)}
        title={t('auth.title')}
        subtitle={t('auth.subtitle')}
        maxWidthClass="max-w-[440px]"
        footer={
          <button
            type="button"
            className="ms-btn ms-btn-primary"
            onClick={() => {
              setStoredAdminKey(adminKeyDraft);
              setAuthRequired(false);
              setRefreshKey((k) => k + 1);
            }}
          >
            {t('auth.signInBtn')}
          </button>
        }
      >
        <label className="flex flex-col gap-1.5">
          <span className="text-[12px] font-medium text-[var(--ms-text-primary)]">Admin API Key</span>
          <input
            type="password"
            className="ms-input font-mono text-[12px]"
            value={adminKeyDraft}
            onChange={(e) => setAdminKeyDraft(e.target.value)}
            placeholder={t('auth.tokenPlaceholder')}
          />
          <span className="text-[11px] text-[var(--ms-text-placeholder)]">{t('auth.requiredHint')}</span>
        </label>
      </Modal>
    </div>
  );
}

export function MailShellApp(props: MailShellExtendedProps) {
  return (
    <I18nProvider initialLocale={props.locale}>
      <ToastProvider>
        <MailShellInner {...props} />
      </ToastProvider>
    </I18nProvider>
  );
}
