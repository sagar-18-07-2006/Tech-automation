import type {
  AutomationConfig,
  AutomationRunLog,
  CheckBatchResult,
  CompanyRecord,
  DiscoveryResult,
  TrackerState,
} from '../types';

async function apiRequest<T>(
  path: string,
  token: string,
  options: RequestInit = {}
): Promise<T> {
  const resp = await fetch(path, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      ...(options.headers || {}),
    },
  });
  const text = await resp.text();
  let json: any = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  if (!resp.ok) {
    const err = new Error(json?.error || `Request failed (${resp.status})`);
    (err as any).status = resp.status;
    throw err;
  }
  return json as T;
}

export const api = {
  getState(token: string) {
    return apiRequest<TrackerState>('/api/state', token);
  },
  discover(
    token: string,
    payload: {
      query?: string;
      sector: string;
      region: string;
      stage?: string;
      count: number;
      hiringOnly?: boolean;
      requireCareersPage?: boolean;
    }
  ) {
    return apiRequest<DiscoveryResult>('/api/discover', token, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  addCompany(
    token: string,
    payload: {
      companyName: string;
      website: string;
      careersUrl?: string;
      sector?: string;
      stage?: string;
      location?: string;
      techFocus?: string;
    }
  ) {
    return apiRequest<CompanyRecord>('/api/companies', token, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  deleteCompany(token: string, id: string) {
    return apiRequest<{ ok: boolean; id: string }>(`/api/companies/${encodeURIComponent(id)}`, token, {
      method: 'DELETE',
    });
  },
  pruneMissingCareers(token: string) {
    return apiRequest<{ removed: number; remaining: number; companies: CompanyRecord[]; updates: any[] }>(
      '/api/companies/prune-missing-careers',
      token,
      { method: 'POST' }
    );
  },
  checkCareers(token: string, payload: { companyIds?: string[]; maxCount?: number }) {
    return apiRequest<CheckBatchResult>('/api/check-careers', token, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  updateConfig(token: string, payload: Partial<AutomationConfig> & { spreadsheetId?: string | null; spreadsheetTitle?: string | null }) {
    return apiRequest<AutomationConfig>('/api/config', token, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },
  runAutomationNow(token: string) {
    return apiRequest<{ state: TrackerState; runLog: AutomationRunLog }>('/api/automation/run-now', token, {
      method: 'POST',
    });
  },
  importCompanies(
    token: string,
    rows: Array<{
      companyName: string;
      website: string;
      careersUrl?: string;
      sector?: string;
      stage?: string;
      location?: string;
      techFocus?: string;
    }>
  ) {
    return apiRequest<{ added: CompanyRecord[]; duplicatesSkipped: number; totalCompanies: number }>(
      '/api/companies/import',
      token,
      {
        method: 'POST',
        body: JSON.stringify({ rows }),
      }
    );
  },
};
