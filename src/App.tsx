import { useCallback, useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Activity,
  Building2,
  CalendarClock,
  Download,
  FileSpreadsheet,
  Loader2,
  LogOut,
  Menu,
  Search,
  X,
} from 'lucide-react';
import { clearAccessToken, googleSignIn, initAuth, logout } from './lib/auth';
import { api } from './lib/api';
import { exportToCsv, exportToExcel } from './lib/excel';
import {
  createTrackerSpreadsheet,
  getSpreadsheetMetadata,
  readCompaniesFromSheet,
  writeTrackerDataToSpreadsheet,
  type SpreadsheetMeta,
} from './lib/sheets';
import type {
  AutomationConfig,
  AutomationRunLog,
  CareersUpdateEvent,
  CompanyRecord,
  DiscoveryResult,
} from './types';
import { SignedOutLanding } from './components/SignedOutLanding';
import { CompaniesView } from './components/CompaniesView';
import { DiscoverView } from './components/DiscoverView';
import { CareersLogView } from './components/CareersLogView';
import { AutomationView } from './components/AutomationView';
import { ConfirmModal } from './components/ConfirmModal';

type NavTab = 'companies' | 'discover' | 'log' | 'automation';

interface NoticeBanner {
  type: 'success' | 'error' | 'info';
  message: string;
  linkUrl?: string;
  linkLabel?: string;
}

const DEFAULT_CONFIG: AutomationConfig = {
  enabled: true,
  dailyTimeUtc: '09:00',
  autoDiscoverEnabled: true,
  discoverySectors: ['AI & Machine Learning', 'Developer Tools & Infra', 'Cloud & SaaS'],
  discoveryRegion: 'Global',
  batchSize: 50,
};

export default function App() {
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [needsAuth, setNeedsAuth] = useState(true);
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<NavTab>('companies');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [companies, setCompanies] = useState<CompanyRecord[]>([]);
  const [updates, setUpdates] = useState<CareersUpdateEvent[]>([]);
  const [config, setConfig] = useState<AutomationConfig>(DEFAULT_CONFIG);
  const [runs, setRuns] = useState<AutomationRunLog[]>([]);

  const [isLoadingState, setIsLoadingState] = useState(false);
  const [isDiscovering, setIsDiscovering] = useState(false);
  const [sweepProgress, setSweepProgress] = useState<{
    current: number;
    total: number;
    sector: string;
  } | null>(null);
  const [lastDiscovery, setLastDiscovery] = useState<DiscoveryResult | null>(null);
  const [isCheckingCareers, setIsCheckingCareers] = useState(false);
  const [checkingIds, setCheckingIds] = useState<string[]>([]);
  const [isRunningAutomation, setIsRunningAutomation] = useState(false);
  const [isSyncingSheets, setIsSyncingSheets] = useState(false);
  const [isImportingSheet, setIsImportingSheet] = useState(false);

  const [notice, setNotice] = useState<NoticeBanner | null>(null);

  // Explicit confirmation dialogs
  const [deleteTarget, setDeleteTarget] = useState<CompanyRecord | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [pruneCount, setPruneCount] = useState<number | null>(null);
  const [isPruning, setIsPruning] = useState(false);
  const [syncConfirm, setSyncConfirm] = useState<{
    meta: SpreadsheetMeta;
    companiesTab: string;
    updatesTab: string;
  } | null>(null);

  const handleAuthExpired = useCallback((message?: string) => {
    clearAccessToken();
    setToken(null);
    setUser(null);
    setNeedsAuth(true);
    setAuthNotice(message || 'Your Google session expired. Please sign in again to continue.');
  }, []);

  const fetchState = useCallback(
    async (accessToken: string) => {
      setIsLoadingState(true);
      try {
        const state = await api.getState(accessToken);
        setCompanies(state.companies);
        setUpdates(state.updates);
        setConfig(state.config);
        setRuns(state.runs);
      } catch (err: any) {
        if (err?.status === 401) {
          handleAuthExpired();
          return;
        }
        setNotice({ type: 'error', message: err?.message || 'Failed to load workspace data.' });
      } finally {
        setIsLoadingState(false);
      }
    },
    [handleAuthExpired]
  );

  useEffect(() => {
    const unsubscribe = initAuth(
      (signedInUser, accessToken) => {
        setUser(signedInUser);
        setToken(accessToken);
        setNeedsAuth(false);
        setIsCheckingAuth(false);
        fetchState(accessToken);
      },
      () => {
        setUser(null);
        setToken(null);
        setNeedsAuth(true);
        setIsCheckingAuth(false);
      }
    );
    return unsubscribe;
  }, [fetchState]);

  const handleLogin = async () => {
    setIsLoggingIn(true);
    setAuthNotice(null);
    try {
      const result = await googleSignIn();
      if (result) {
        setUser(result.user);
        setToken(result.accessToken);
        setNeedsAuth(false);
        setNotice(null);
        await fetchState(result.accessToken);
      }
    } catch (err: any) {
      console.error('Login failed:', err);
      setAuthNotice('Sign-in was cancelled or blocked. Please allow pop-ups and try again.');
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleLogout = async () => {
    await logout();
    setUser(null);
    setToken(null);
    setCompanies([]);
    setUpdates([]);
    setRuns([]);
    setConfig(DEFAULT_CONFIG);
    setLastDiscovery(null);
    setNeedsAuth(true);
    setNotice(null);
  };

  const handleDiscoverSingle = async (params: {
    query?: string;
    sector: string;
    region: string;
    stage: string;
    count: number;
    hiringOnly: boolean;
    requireCareersPage: boolean;
  }): Promise<DiscoveryResult | null> => {
    if (!token) return null;
    setIsDiscovering(true);
    setNotice(null);
    try {
      const res = await api.discover(token, params);
      setLastDiscovery(res);
      await fetchState(token);
      const skippedText =
        typeof res.skippedNoCareers === 'number' && res.skippedNoCareers > 0
          ? `, ${res.skippedNoCareers} skipped without careers pages`
          : '';
      setNotice({
        type: 'success',
        message: `Added ${res.added.length} startup${res.added.length === 1 ? '' : 's'} with verified careers pages (${res.duplicatesSkipped} already tracked${skippedText}).`,
      });
      return res;
    } catch (err: any) {
      if (err?.status === 401) {
        handleAuthExpired();
        return null;
      }
      setNotice({ type: 'error', message: err?.message || 'Discovery failed.' });
      return null;
    } finally {
      setIsDiscovering(false);
    }
  };

  const handleSweepMultipleSectors = async (params: {
    sectors: string[];
    region: string;
    stage: string;
    countPerSector: number;
    hiringOnly: boolean;
    requireCareersPage: boolean;
  }) => {
    if (!token) return;
    setIsDiscovering(true);
    setNotice(null);
    let totalAdded = 0;
    let totalSkipped = 0;
    let totalNoCareers = 0;
    let allAdded: CompanyRecord[] = [];
    let allSources: Array<{ url: string; title?: string }> = [];
    let lastLabel = '';

    try {
      for (let i = 0; i < params.sectors.length; i++) {
        const sector = params.sectors[i];
        setSweepProgress({ current: i + 1, total: params.sectors.length, sector });
        const res = await api.discover(token, {
          sector,
          region: params.region,
          stage: params.stage,
          count: params.countPerSector,
          hiringOnly: params.hiringOnly,
          requireCareersPage: params.requireCareersPage,
        });
        totalAdded += res.added.length;
        totalSkipped += res.duplicatesSkipped;
        totalNoCareers += res.skippedNoCareers || 0;
        allAdded = [...res.added, ...allAdded];
        allSources = [...allSources, ...res.sources];
        if (res.sourceLabel) lastLabel = res.sourceLabel;
      }
      await fetchState(token);
      const uniqueSources = Array.from(new Map(allSources.map((s) => [s.url, s])).values());
      setLastDiscovery({
        added: allAdded,
        duplicatesSkipped: totalSkipped,
        skippedNoCareers: totalNoCareers,
        totalCompanies: companies.length + totalAdded,
        rawCount: allAdded.length + totalSkipped,
        sources: uniqueSources,
        sourceLabel: lastLabel || 'Verified Official Careers Pages',
      });
      setNotice({
        type: 'success',
        message: `Sweep complete: ${totalAdded} new startups with verified careers pages added${totalNoCareers > 0 ? ` (${totalNoCareers} skipped without live careers pages)` : ''}.`,
      });
    } catch (err: any) {
      if (err?.status === 401) {
        handleAuthExpired();
        return;
      }
      setNotice({ type: 'error', message: err?.message || 'Sweep interrupted.' });
    } finally {
      setSweepProgress(null);
      setIsDiscovering(false);
    }
  };

  const handleAddCompany = async (payload: {
    companyName: string;
    website: string;
    careersUrl?: string;
    sector?: string;
    stage?: string;
    location?: string;
    techFocus?: string;
  }): Promise<boolean> => {
    if (!token) return false;
    setNotice(null);
    try {
      const created = await api.addCompany(token, payload);
      setCompanies((prev) => [created, ...prev]);
      setNotice({ type: 'success', message: `Added ${created.companyName} to tracker.` });
      return true;
    } catch (err: any) {
      if (err?.status === 401) {
        handleAuthExpired();
        return false;
      }
      setNotice({ type: 'error', message: err?.message || 'Could not add company.' });
      return false;
    }
  };

  const handleConfirmDelete = async () => {
    if (!token || !deleteTarget) return;
    setIsDeleting(true);
    try {
      await api.deleteCompany(token, deleteTarget.id);
      setCompanies((prev) => prev.filter((c) => c.id !== deleteTarget.id));
      setUpdates((prev) => prev.filter((u) => u.companyId !== deleteTarget.id));
      setNotice({ type: 'info', message: `Removed ${deleteTarget.companyName} from your tracker.` });
      setDeleteTarget(null);
    } catch (err: any) {
      if (err?.status === 401) {
        handleAuthExpired();
        return;
      }
      setNotice({ type: 'error', message: err?.message || 'Failed to remove company.' });
    } finally {
      setIsDeleting(false);
    }
  };

  const handleConfirmPrune = async () => {
    if (!token) return;
    setIsPruning(true);
    try {
      const res = await api.pruneMissingCareers(token);
      setCompanies(res.companies);
      setUpdates(res.updates);
      setPruneCount(null);
      setNotice({
        type: 'success',
        message: `Removed ${res.removed} unverified compan${res.removed === 1 ? 'y' : 'ies'}. ${res.remaining} verified companies with live careers pages remain.`,
      });
    } catch (err: any) {
      if (err?.status === 401) {
        handleAuthExpired();
        return;
      }
      setNotice({ type: 'error', message: err?.message || 'Failed to prune companies.' });
    } finally {
      setIsPruning(false);
    }
  };

  const handleCheckCareers = async (ids?: string[]) => {
    if (!token) return;
    setNotice(null);
    if (ids && ids.length > 0) {
      setCheckingIds((prev) => [...prev, ...ids]);
    } else {
      setIsCheckingCareers(true);
    }
    try {
      const res = await api.checkCareers(token, {
        companyIds: ids,
        maxCount: 100,
      });
      setCompanies(res.companies);
      setUpdates((prev) => [...res.events.slice().reverse(), ...prev].slice(0, 1500));
      setNotice({
        type: res.errors > 0 && res.checked === res.errors ? 'error' : 'success',
        message: `Checked ${res.checked} careers page${res.checked === 1 ? '' : 's'}: ${res.updated} updated, ${res.blocked} blocked, ${res.errors} error${res.errors === 1 ? '' : 's'}.`,
      });
    } catch (err: any) {
      if (err?.status === 401) {
        handleAuthExpired();
        return;
      }
      setNotice({ type: 'error', message: err?.message || 'Careers check failed.' });
    } finally {
      if (ids && ids.length > 0) {
        setCheckingIds((prev) => prev.filter((x) => !ids.includes(x)));
      } else {
        setIsCheckingCareers(false);
      }
    }
  };

  const handleSaveConfig = async (
    patch: Partial<AutomationConfig> & { spreadsheetId?: string | null; spreadsheetTitle?: string | null }
  ) => {
    if (!token) return;
    setNotice(null);
    try {
      const updated = await api.updateConfig(token, patch);
      setConfig(updated);
      setNotice({ type: 'success', message: 'Automation schedule saved.' });
    } catch (err: any) {
      if (err?.status === 401) {
        handleAuthExpired();
        return;
      }
      setNotice({ type: 'error', message: err?.message || 'Could not save settings.' });
    }
  };

  const handleRunAutomationNow = async () => {
    if (!token) return;
    setIsRunningAutomation(true);
    setNotice(null);
    try {
      const { state, runLog } = await api.runAutomationNow(token);
      setCompanies(state.companies);
      setUpdates(state.updates);
      setConfig(state.config);
      setRuns(state.runs);
      setNotice({
        type: 'success',
        message: `Automation run finished: ${runLog.summary}.`,
      });
    } catch (err: any) {
      if (err?.status === 401) {
        handleAuthExpired();
        return;
      }
      setNotice({ type: 'error', message: err?.message || 'Automation run failed.' });
    } finally {
      setIsRunningAutomation(false);
    }
  };

  const handleCreateNewSheet = async (title: string) => {
    if (!token) return;
    setIsSyncingSheets(true);
    setNotice(null);
    try {
      const { meta, companiesSheetName, updatesSheetName } = await createTrackerSpreadsheet(
        token,
        title,
        companies,
        updates
      );
      const syncTime = new Date().toISOString();
      const updatedCfg = await api.updateConfig(token, {
        spreadsheetId: meta.spreadsheetId,
        spreadsheetTitle: meta.title,
        companiesSheetName,
        updatesSheetName,
        lastSheetsSyncAt: syncTime,
      });
      setConfig(updatedCfg);
      setNotice({
        type: 'success',
        message: `Exported ${companies.length} companies to new Google Sheet "${meta.title}".`,
        linkUrl: meta.url,
        linkLabel: 'Open Google Sheet',
      });
    } catch (err: any) {
      if (err?.status === 401) {
        handleAuthExpired();
        return;
      }
      setNotice({ type: 'error', message: err?.message || 'Failed to create Google Sheet.' });
    } finally {
      setIsSyncingSheets(false);
    }
  };

  const handleRequestSyncExisting = async (spreadsheetId: string) => {
    if (!token) return;
    setIsSyncingSheets(true);
    setNotice(null);
    try {
      const meta = await getSpreadsheetMetadata(spreadsheetId, token);
      // Avoid hardcoding "Sheet1": prefer existing "Companies" tab or actual first sheet tab
      const existingCompaniesTab =
        meta.sheets.find((s) => s.title.toLowerCase() === 'companies')?.title ||
        meta.sheets[0]?.title ||
        'Companies';
      const existingUpdatesTab =
        meta.sheets.find((s) => s.title.toLowerCase() === 'careers updates')?.title ||
        'Careers Updates';

      setSyncConfirm({
        meta,
        companiesTab: existingCompaniesTab,
        updatesTab: existingUpdatesTab,
      });
    } catch (err: any) {
      if (err?.status === 401) {
        handleAuthExpired();
        return;
      }
      setNotice({
        type: 'error',
        message: err?.message || 'Could not access that Google Sheet. Check the URL and your access.',
      });
    } finally {
      setIsSyncingSheets(false);
    }
  };

  const handleConfirmSyncExisting = async () => {
    if (!token || !syncConfirm) return;
    setIsSyncingSheets(true);
    try {
      await writeTrackerDataToSpreadsheet(
        token,
        syncConfirm.meta,
        syncConfirm.companiesTab,
        syncConfirm.updatesTab,
        companies,
        updates
      );
      const syncTime = new Date().toISOString();
      const updatedCfg = await api.updateConfig(token, {
        spreadsheetId: syncConfirm.meta.spreadsheetId,
        spreadsheetTitle: syncConfirm.meta.title,
        companiesSheetName: syncConfirm.companiesTab,
        updatesSheetName: syncConfirm.updatesTab,
        lastSheetsSyncAt: syncTime,
      });
      setConfig(updatedCfg);
      setNotice({
        type: 'success',
        message: `Synced ${companies.length} companies and ${updates.length} log entries to "${syncConfirm.meta.title}".`,
        linkUrl: syncConfirm.meta.url,
        linkLabel: 'Open Google Sheet',
      });
      setSyncConfirm(null);
    } catch (err: any) {
      if (err?.status === 401) {
        handleAuthExpired();
        return;
      }
      setNotice({ type: 'error', message: err?.message || 'Sync to Google Sheets failed.' });
    } finally {
      setIsSyncingSheets(false);
    }
  };

  const handleImportFromSheet = async (spreadsheetId: string) => {
    if (!token) return;
    setIsImportingSheet(true);
    setNotice(null);
    try {
      const meta = await getSpreadsheetMetadata(spreadsheetId, token);
      const sourceTab =
        meta.sheets.find((s) => s.title.toLowerCase() === 'companies')?.title ||
        meta.sheets[0]?.title;
      if (!sourceTab) {
        throw new Error('Spreadsheet has no tabs to read.');
      }
      const rows = await readCompaniesFromSheet(token, spreadsheetId, sourceTab);
      if (rows.length === 0) {
        setNotice({
          type: 'info',
          message: `No valid company rows found in tab "${sourceTab}". Expected headers like Company Name and Website.`,
        });
        return;
      }
      const res = await api.importCompanies(token, rows);
      await fetchState(token);
      setNotice({
        type: 'success',
        message: `Imported ${res.added.length} companies from "${meta.title}" (${res.duplicatesSkipped} duplicates skipped).`,
      });
    } catch (err: any) {
      if (err?.status === 401) {
        handleAuthExpired();
        return;
      }
      setNotice({ type: 'error', message: err?.message || 'Could not import from Google Sheet.' });
    } finally {
      setIsImportingSheet(false);
    }
  };

  const handleHeaderSyncClick = () => {
    if (config.spreadsheetId) {
      handleRequestSyncExisting(config.spreadsheetId);
    } else {
      setActiveTab('automation');
      setNotice({
        type: 'info',
        message: 'Create a new Google Sheet or link an existing one below to sync your tracker.',
      });
    }
  };

  if (isCheckingAuth) {
    return (
      <div className="min-h-screen bg-[#f8fafc] flex items-center justify-center">
        <Loader2 className="w-6 h-6 animate-spin text-blue-700" />
      </div>
    );
  }

  if (needsAuth) {
    return (
      <SignedOutLanding onSignIn={handleLogin} isSigningIn={isLoggingIn} notice={authNotice} />
    );
  }

  const navItems: Array<{ id: NavTab; label: string; icon: typeof Building2; count?: number }> = [
    { id: 'companies', label: 'Companies', icon: Building2, count: companies.length },
    { id: 'discover', label: 'Discover', icon: Search },
    { id: 'log', label: 'Careers Log', icon: Activity, count: updates.length },
    { id: 'automation', label: 'Automation', icon: CalendarClock },
  ];

  const pageTitles: Record<NavTab, string> = {
    companies: 'Companies',
    discover: 'Discover Startups',
    log: 'Careers Log',
    automation: 'Automation & Sheets',
  };

  return (
    <div className="min-h-screen bg-[#f8fafc] text-slate-900 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-60 lg:flex-col lg:fixed lg:inset-y-0 bg-white border-r border-slate-200">
        <div className="h-14 px-6 flex items-center border-b border-slate-100">
          <span
            className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            TechScout
          </span>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`w-full px-3 py-2 rounded-lg text-sm font-medium flex items-center justify-between transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-blue-50 text-blue-800'
                    : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className={`w-4 h-4 ${active ? 'text-blue-700' : 'text-slate-400'}`} />
                  {item.label}
                </span>
                {typeof item.count === 'number' && item.count > 0 && (
                  <span className="text-xs font-mono tabular-nums text-slate-400">
                    {item.count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-100 space-y-3">
          <div className="min-w-0">
            <div className="text-xs font-semibold text-slate-900 truncate">
              {user?.displayName || 'Google Account'}
            </div>
            <div className="text-xs text-slate-500 truncate">{user?.email}</div>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg transition-colors inline-flex items-center justify-center gap-1.5"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign out
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/30"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative w-64 max-w-[80vw] bg-white border-r border-slate-200 flex flex-col h-full">
            <div className="h-14 px-5 flex items-center justify-between border-b border-slate-100">
              <span
                className="text-lg font-bold tracking-tight text-slate-900"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                TechScout
              </span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close navigation"
                className="p-1.5 text-slate-500 hover:text-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 px-3 py-4 space-y-1">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full px-3 py-2.5 rounded-lg text-sm font-medium flex items-center justify-between ${
                      active ? 'bg-blue-50 text-blue-800' : 'text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <Icon className="w-4 h-4" />
                      {item.label}
                    </span>
                    {typeof item.count === 'number' && item.count > 0 && (
                      <span className="text-xs font-mono tabular-nums text-slate-400">
                        {item.count}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
            <div className="p-4 border-t border-slate-100 space-y-2">
              <div className="text-xs font-medium text-slate-900 truncate">{user?.email}</div>
              <button
                type="button"
                onClick={handleLogout}
                className="w-full py-2 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 rounded-lg"
              >
                Sign out
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 lg:pl-60 flex flex-col min-w-0">
        <header className="sticky top-0 z-20 h-14 bg-white/95 backdrop-blur border-b border-slate-200 px-4 sm:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation"
              className="lg:hidden p-1.5 -ml-1 text-slate-600 hover:text-slate-900 rounded-md"
            >
              <Menu className="w-5 h-5" />
            </button>
            <h1 className="text-base font-semibold text-slate-900 truncate whitespace-nowrap">
              {pageTitles[activeTab]}
            </h1>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => exportToExcel(companies, updates, config)}
              disabled={companies.length === 0}
              className="h-9 px-3.5 text-xs font-medium text-slate-800 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5 text-slate-600" />
              <span className="hidden sm:inline">Export Excel</span>
              <span className="sm:hidden">Excel</span>
            </button>
            <button
              type="button"
              onClick={handleHeaderSyncClick}
              disabled={isSyncingSheets}
              className="h-9 px-3.5 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-60"
            >
              {isSyncingSheets ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <FileSpreadsheet className="w-3.5 h-3.5" />
              )}
              <span className="hidden sm:inline">Sync to Sheets</span>
              <span className="sm:hidden">Sheets</span>
            </button>
          </div>
        </header>

        <main className="flex-1 w-full max-w-[1280px] mx-auto px-4 sm:px-8 py-6 sm:py-8 space-y-6">
          {notice && (
            <div
              role="status"
              className={`px-4 py-3 rounded-lg border text-sm flex items-center justify-between gap-4 ${
                notice.type === 'error'
                  ? 'bg-red-50 border-red-200 text-red-900'
                  : notice.type === 'success'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                    : 'bg-blue-50 border-blue-200 text-blue-900'
              }`}
            >
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 min-w-0">
                <span>{notice.message}</span>
                {notice.linkUrl && (
                  <a
                    href={notice.linkUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-semibold underline whitespace-nowrap"
                  >
                    {notice.linkLabel || 'Open link'}
                  </a>
                )}
              </div>
              <button
                type="button"
                onClick={() => setNotice(null)}
                aria-label="Dismiss message"
                className="text-current opacity-60 hover:opacity-100 p-1 shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {activeTab === 'companies' && (
            <CompaniesView
              companies={companies}
              config={config}
              isLoading={isLoadingState}
              isChecking={isCheckingCareers}
              checkingIds={checkingIds}
              onCheckAll={() => handleCheckCareers()}
              onCheckSingle={(id) => handleCheckCareers([id])}
              onAddCompany={handleAddCompany}
              onRequestDelete={(c) => setDeleteTarget(c)}
              onRequestPruneMissing={(n) => setPruneCount(n)}
              onExportCsv={() => exportToCsv(companies)}
              onGoToDiscover={() => setActiveTab('discover')}
            />
          )}

          {activeTab === 'discover' && (
            <DiscoverView
              totalTracked={companies.length}
              isDiscovering={isDiscovering}
              sweepProgress={sweepProgress}
              onDiscoverSingle={handleDiscoverSingle}
              onSweepMultipleSectors={handleSweepMultipleSectors}
              lastResult={lastDiscovery}
              onGoToCompanies={() => setActiveTab('companies')}
            />
          )}

          {activeTab === 'log' && (
            <CareersLogView
              updates={updates}
              isLoading={isLoadingState}
              onCheckAll={() => handleCheckCareers()}
              hasCompanies={companies.length > 0}
            />
          )}

          {activeTab === 'automation' && (
            <AutomationView
              config={config}
              runs={runs}
              companiesCount={companies.length}
              updatesCount={updates.length}
              isRunningAutomation={isRunningAutomation}
              isSyncingSheets={isSyncingSheets}
              isImportingSheet={isImportingSheet}
              onSaveConfig={handleSaveConfig}
              onRunNow={handleRunAutomationNow}
              onCreateNewSheet={handleCreateNewSheet}
              onRequestSyncExisting={handleRequestSyncExisting}
              onImportFromSheet={handleImportFromSheet}
              onExportExcel={() => exportToExcel(companies, updates, config)}
            />
          )}
        </main>
      </div>

      {/* Explicit Confirmation Modal: Update Existing Google Sheet */}
      <ConfirmModal
        open={Boolean(syncConfirm)}
        title="Update Google Sheet?"
        description="This will replace the current data in the tabs listed below with your latest tracked companies and careers page updates."
        details={
          syncConfirm
            ? [
                { label: 'Spreadsheet', value: syncConfirm.meta.title },
                { label: 'Companies Tab', value: `${syncConfirm.companiesTab} (${companies.length} rows)` },
                { label: 'Updates Tab', value: `${syncConfirm.updatesTab} (${updates.length} rows)` },
              ]
            : undefined
        }
        confirmLabel="Confirm & Sync"
        isBusy={isSyncingSheets}
        onConfirm={handleConfirmSyncExisting}
        onCancel={() => setSyncConfirm(null)}
      />

      {/* Explicit Confirmation Modal: Remove Company */}
      <ConfirmModal
        open={Boolean(deleteTarget)}
        title={`Remove ${deleteTarget?.companyName || 'company'}?`}
        description="This removes the company and its careers update history from your TechScout tracker. Your existing Google Sheet will not be changed until you sync."
        confirmLabel="Remove"
        destructive
        isBusy={isDeleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />

      {/* Explicit Confirmation Modal: Remove Unverified / Missing Careers Pages */}
      <ConfirmModal
        open={pruneCount !== null}
        title={`Remove ${pruneCount ?? 0} companies without verified careers pages?`}
        description="This keeps only companies that have a verified official website or ATS careers page (such as Ashby, Greenhouse, or Lever) and removes unverified, placeholder, or missing entries. Your existing Google Sheet will not be modified until you sync."
        confirmLabel="Keep Verified Only"
        destructive
        isBusy={isPruning}
        onConfirm={handleConfirmPrune}
        onCancel={() => setPruneCount(null)}
      />
    </div>
  );
}
