import type {
  CampaignListResponse,
  CampaignResponse,
  CancelJobResponse,
  ContactListResponse,
  ContactResponse,
  CreateCampaignRequest,
  CreateContactRequest,
  CreateRuleRequest,
  CreateSegmentRequest,
  CreateSiteRequest,
  CreateSuppressionRequest,
  CreateTemplateRequest,
  ImportBundleRequest,
  ImportBundleResponse,
  InboundEventListResponse,
  IngestEventRequest,
  IngestEventResponse,
  JobListResponse,
  LogDetailResponse,
  LogListResponse,
  MailShellBundle,
  OverviewResponse,
  ProcessQueueResponse,
  RuleListResponse,
  RuleResponse,
  SegmentListResponse,
  SegmentPreviewRequest,
  SegmentPreviewResponse,
  SegmentResponse,
  SendTestEmailRequest,
  SendTestEmailResponse,
  SiteListResponse,
  SiteResponse,
  SiteSchemaResponse,
  SuppressionListResponse,
  SuppressionResponse,
  TemplateListResponse,
  TemplatePreviewRequest,
  TemplatePreviewResponse,
  TemplateResponse,
  UpdateCampaignRequest,
  UpdateContactRequest,
  UpdateRuleRequest,
  UpdateSegmentRequest,
  UpdateSiteRequest,
  UpdateTemplateRequest,
} from '@shared/types';

export class ApiClientError extends Error {
  status: number;
  details?: string;
  constructor(message: string, status: number, details?: string) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.details = details;
  }
}

const ADMIN_KEY_STORAGE = 'mailshell_admin_key';

export function getStoredAdminKey(): string {
  if (typeof window === 'undefined') return '';
  try {
    return window.localStorage.getItem(ADMIN_KEY_STORAGE) || '';
  } catch {
    return '';
  }
}

export function setStoredAdminKey(key: string): void {
  if (typeof window === 'undefined') return;
  try {
    const trimmed = key.trim();
    if (trimmed) window.localStorage.setItem(ADMIN_KEY_STORAGE, trimmed);
    else window.localStorage.removeItem(ADMIN_KEY_STORAGE);
  } catch {
    // ignore storage errors in sandboxed iframes
  }
}

export function createApiClient(apiBase = '', adminKeyOverride?: string) {
  const base = apiBase.replace(/\/+$/, '');

  async function request<T>(path: string, init?: RequestInit): Promise<T> {
    const url = `${base}${path}`;
    const headers = new Headers(init?.headers);
    if (init?.body && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
    const adminKey = adminKeyOverride || getStoredAdminKey();
    if (adminKey && !headers.has('Authorization')) {
      headers.set('Authorization', `Bearer ${adminKey}`);
    }
    const res = await fetch(url, { ...init, headers });
    const text = await res.text();
    let data: unknown = null;
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = { error: text };
      }
    }
    if (!res.ok) {
      const errObj = (data && typeof data === 'object' ? data : {}) as {
        error?: string;
        details?: string;
      };
      throw new ApiClientError(
        errObj.error || `请求失败 (${res.status})`,
        res.status,
        errObj.details,
      );
    }
    return data as T;
  }

  return {
    baseUrl: base,

    getOverview(siteId?: string) {
      const qs = siteId ? `?site_id=${encodeURIComponent(siteId)}` : '';
      return request<OverviewResponse>(`/api/overview${qs}`);
    },

    // Sites
    listSites() {
      return request<SiteListResponse>('/api/sites');
    },
    createSite(body: CreateSiteRequest) {
      return request<SiteResponse>('/api/sites', {
        method: 'POST',
        body: JSON.stringify(body),
      });
    },
    updateSite(id: string, body: UpdateSiteRequest) {
      return request<SiteResponse>(`/api/sites/${encodeURIComponent(id)}`, {
        method: 'PUT',
        body: JSON.stringify(body),
      });
    },
    deleteSite(id: string) {
      return request<{ ok: boolean }>(`/api/sites/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
    },
    rotateSiteKey(id: string) {
      return request<SiteResponse>(`/api/sites/${encodeURIComponent(id)}/rotate-key`, {
        method: 'POST',
      });
    },

    // Templates
    listTemplates(siteId?: string) {
      const qs = siteId ? `?site_id=${encodeURIComponent(siteId)}` : '';
      return request<TemplateListResponse>(`/api/templates${qs}`);
    },
    createTemplate(body: CreateTemplateRequest) {
      return request<TemplateResponse>('/api/templates', {
        method: 'POST',
        body: JSON.stringify(body),
      });
    },
    updateTemplate(id: string, body: UpdateTemplateRequest) {
      return request<TemplateResponse>(`/api/templates/${encodeURIComponent(id)}`, {
        method: 'PUT',
        body: JSON.stringify(body),
      });
    },
    deleteTemplate(id: string) {
      return request<{ ok: boolean }>(`/api/templates/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
    },
    sendTestEmail(id: string, body: SendTestEmailRequest) {
      return request<SendTestEmailResponse>(
        `/api/templates/${encodeURIComponent(id)}/test-send`,
        {
          method: 'POST',
          body: JSON.stringify(body),
        },
      );
    },
    previewTemplate(body: TemplatePreviewRequest) {
      return request<TemplatePreviewResponse>('/api/templates/preview', {
        method: 'POST',
        body: JSON.stringify(body),
      });
    },

    // Rules
    listRules(siteId?: string) {
      const qs = siteId ? `?site_id=${encodeURIComponent(siteId)}` : '';
      return request<RuleListResponse>(`/api/rules${qs}`);
    },
    createRule(body: CreateRuleRequest) {
      return request<RuleResponse>('/api/rules', {
        method: 'POST',
        body: JSON.stringify(body),
      });
    },
    updateRule(id: string, body: UpdateRuleRequest) {
      return request<RuleResponse>(`/api/rules/${encodeURIComponent(id)}`, {
        method: 'PUT',
        body: JSON.stringify(body),
      });
    },
    deleteRule(id: string) {
      return request<{ ok: boolean }>(`/api/rules/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
    },

    // Contacts (V1.1)
    listContacts(params?: {
      siteId?: string;
      country?: string;
      locale?: string;
      search?: string;
      unsubscribed?: string;
    }) {
      const sp = new URLSearchParams();
      if (params?.siteId) sp.set('site_id', params.siteId);
      if (params?.country && params.country !== 'all') sp.set('country', params.country);
      if (params?.locale && params.locale !== 'all') sp.set('locale', params.locale);
      if (params?.search) sp.set('search', params.search);
      if (params?.unsubscribed && params.unsubscribed !== 'all') {
        sp.set('unsubscribed', params.unsubscribed);
      }
      const qs = sp.toString() ? `?${sp.toString()}` : '';
      return request<ContactListResponse>(`/api/contacts${qs}`);
    },
    createContact(body: CreateContactRequest) {
      return request<ContactResponse>('/api/contacts', {
        method: 'POST',
        body: JSON.stringify(body),
      });
    },
    updateContact(id: string, body: UpdateContactRequest) {
      return request<ContactResponse>(`/api/contacts/${encodeURIComponent(id)}`, {
        method: 'PUT',
        body: JSON.stringify(body),
      });
    },
    deleteContact(id: string) {
      return request<{ ok: boolean }>(`/api/contacts/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
    },
    addContactTag(contactId: string, tag: string) {
      return request<{ ok: boolean; tags: string[] }>(
        `/api/contacts/${encodeURIComponent(contactId)}/tags`,
        {
          method: 'POST',
          body: JSON.stringify({ tag }),
        },
      );
    },
    removeContactTag(contactId: string, tag: string) {
      return request<{ ok: boolean; tags: string[] }>(
        `/api/contacts/${encodeURIComponent(contactId)}/tags/${encodeURIComponent(tag)}`,
        { method: 'DELETE' },
      );
    },

    // Segments, Suppressions & Schema Discovery (V1.3)
    listSegments(siteId?: string) {
      const qs = siteId ? `?site_id=${encodeURIComponent(siteId)}` : '';
      return request<SegmentListResponse>(`/api/segments${qs}`);
    },
    createSegment(body: CreateSegmentRequest) {
      return request<SegmentResponse>('/api/segments', {
        method: 'POST',
        body: JSON.stringify(body),
      });
    },
    updateSegment(id: string, body: UpdateSegmentRequest) {
      return request<SegmentResponse>(`/api/segments/${encodeURIComponent(id)}`, {
        method: 'PUT',
        body: JSON.stringify(body),
      });
    },
    deleteSegment(id: string) {
      return request<{ ok: boolean }>(`/api/segments/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
    },
    previewSegment(body: SegmentPreviewRequest) {
      return request<SegmentPreviewResponse>('/api/segments/preview', {
        method: 'POST',
        body: JSON.stringify(body),
      });
    },
    getSiteSchema(siteId?: string) {
      const qs = siteId ? `?site_id=${encodeURIComponent(siteId)}` : '';
      return request<SiteSchemaResponse>(`/api/schema${qs}`);
    },
    listSuppressions(siteId?: string) {
      const qs = siteId ? `?site_id=${encodeURIComponent(siteId)}` : '';
      return request<SuppressionListResponse>(`/api/suppressions${qs}`);
    },
    createSuppression(body: CreateSuppressionRequest) {
      return request<SuppressionResponse>('/api/suppressions', {
        method: 'POST',
        body: JSON.stringify(body),
      });
    },
    deleteSuppression(id: string) {
      return request<{ ok: boolean }>(`/api/suppressions/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
    },

    // Campaigns (V1.1)
    listCampaigns(params?: { siteId?: string; status?: string }) {
      const sp = new URLSearchParams();
      if (params?.siteId) sp.set('site_id', params.siteId);
      if (params?.status && params.status !== 'all') sp.set('status', params.status);
      const qs = sp.toString() ? `?${sp.toString()}` : '';
      return request<CampaignListResponse>(`/api/campaigns${qs}`);
    },
    createCampaign(body: CreateCampaignRequest) {
      return request<CampaignResponse>('/api/campaigns', {
        method: 'POST',
        body: JSON.stringify(body),
      });
    },
    updateCampaign(id: string, body: UpdateCampaignRequest) {
      return request<CampaignResponse>(`/api/campaigns/${encodeURIComponent(id)}`, {
        method: 'PUT',
        body: JSON.stringify(body),
      });
    },
    cancelCampaign(id: string) {
      return request<CampaignResponse>(`/api/campaigns/${encodeURIComponent(id)}/cancel`, {
        method: 'POST',
      });
    },
    runCampaignNow(id: string) {
      return request<{ ok: boolean; campaign: CampaignResponse['campaign']; sent: number; failed: number }>(
        `/api/campaigns/${encodeURIComponent(id)}/run-now`,
        { method: 'POST' },
      );
    },

    // Jobs
    listJobs(params?: { siteId?: string; status?: string }) {
      const sp = new URLSearchParams();
      if (params?.siteId) sp.set('site_id', params.siteId);
      if (params?.status && params.status !== 'all') sp.set('status', params.status);
      const qs = sp.toString() ? `?${sp.toString()}` : '';
      return request<JobListResponse>(`/api/jobs${qs}`);
    },
    processJobs(siteId?: string) {
      return request<ProcessQueueResponse>('/api/jobs/process', {
        method: 'POST',
        body: siteId ? JSON.stringify({ site_id: siteId }) : undefined,
      });
    },
    cancelJob(id: string) {
      return request<CancelJobResponse>(`/api/jobs/${encodeURIComponent(id)}/cancel`, {
        method: 'POST',
      });
    },

    // Logs
    listLogs(params?: { siteId?: string; status?: string; search?: string }) {
      const sp = new URLSearchParams();
      if (params?.siteId) sp.set('site_id', params.siteId);
      if (params?.status && params.status !== 'all') sp.set('status', params.status);
      if (params?.search) sp.set('q', params.search);
      const qs = sp.toString() ? `?${sp.toString()}` : '';
      return request<LogListResponse>(`/api/logs${qs}`);
    },
    getLogDetail(id: string) {
      return request<LogDetailResponse>(`/api/logs/${encodeURIComponent(id)}`);
    },

    // Events
    ingestEvent(body: IngestEventRequest) {
      return request<IngestEventResponse>('/api/events', {
        method: 'POST',
        body: JSON.stringify(body),
      });
    },
    listEvents(siteId?: string) {
      const qs = siteId ? `?site_id=${encodeURIComponent(siteId)}` : '';
      return request<InboundEventListResponse>(`/api/events${qs}`);
    },

    // Import / Export
    exportBundle(siteId?: string) {
      const qs = siteId ? `?site_id=${encodeURIComponent(siteId)}` : '';
      return request<MailShellBundle>(`/api/export${qs}`);
    },
    importBundle(body: ImportBundleRequest) {
      return request<ImportBundleResponse>('/api/import', {
        method: 'POST',
        body: JSON.stringify(body),
      });
    },

    // Tracking pixel simulator
    async triggerOpenPixel(logId: string): Promise<boolean> {
      const res = await fetch(
        `${base}/t/o/${encodeURIComponent(logId)}.gif?sim=${Date.now()}`,
        { cache: 'no-store' },
      );
      return res.ok;
    },
  };
}

export type MailShellApi = ReturnType<typeof createApiClient>;
