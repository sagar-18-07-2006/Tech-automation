import { useEffect, useMemo, useState } from 'react';
import {
  ArrowUpDown,
  ArrowUpRight,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { TECH_SECTORS, type AutomationConfig, type CompanyRecord } from '../types';

interface CompaniesViewProps {
  companies: CompanyRecord[];
  config: AutomationConfig;
  isLoading: boolean;
  isChecking: boolean;
  checkingIds: string[];
  onCheckAll: () => void;
  onCheckSingle: (companyId: string) => void;
  onAddCompany: (payload: {
    companyName: string;
    website: string;
    careersUrl?: string;
    sector?: string;
    stage?: string;
    location?: string;
    techFocus?: string;
  }) => Promise<boolean>;
  onRequestDelete: (company: CompanyRecord) => void;
  onRequestPruneMissing: (count: number) => void;
  onExportCsv: () => void;
  onGoToDiscover: () => void;
}

type StatusFilter = 'all' | 'verified' | 'updated' | 'missing' | 'pending';
type SortField = 'companyName' | 'detectedRolesCount' | 'lastCheckedAt' | 'addedAt';

function formatRelativeOrShortDate(iso?: string): string {
  if (!iso) return 'Never';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Never';
  const diffMs = Date.now() - date.getTime();
  const diffMin = Math.floor(diffMs / 60_000);
  if (diffMin < 1) return 'Just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return iso.slice(0, 10);
}

function statusTextColor(status: CompanyRecord['status']): string {
  switch (status) {
    case 'Updated':
      return 'text-blue-700 font-semibold';
    case 'Active':
    case 'No Change':
      return 'text-emerald-700 font-medium';
    case 'Blocked':
      return 'text-amber-700 font-medium';
    case 'No Careers Page':
    case 'Error':
      return 'text-red-700 font-medium';
    default:
      return 'text-slate-500';
  }
}

function isOfficialVerified(c: CompanyRecord): boolean {
  if (c.status === 'No Careers Page') return false;
  if (/ycombinator\.com\/companies\/[^/]+\/jobs/i.test(c.careersUrl || '')) return false;
  return c.hasVerifiedCareersPage === true || (c.status !== 'Pending' && Boolean(c.careersUrl));
}

export function CompaniesView({
  companies,
  config,
  isLoading,
  isChecking,
  checkingIds,
  onCheckAll,
  onCheckSingle,
  onAddCompany,
  onRequestDelete,
  onRequestPruneMissing,
  onExportCsv,
  onGoToDiscover,
}: CompaniesViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [sectorFilter, setSectorFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [sortField, setSortField] = useState<SortField>('addedAt');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [showAddForm, setShowAddForm] = useState(false);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);

  // Add form fields
  const [newName, setNewName] = useState('');
  const [newWebsite, setNewWebsite] = useState('');
  const [newCareers, setNewCareers] = useState('');
  const [newSector, setNewSector] = useState<string>(TECH_SECTORS[0]);
  const [newStage, setNewStage] = useState('Seed');
  const [newLocation, setNewLocation] = useState('');
  const [newFocus, setNewFocus] = useState('');
  const [isAdding, setIsAdding] = useState(false);

  const availableSectors = useMemo(() => {
    const set = new Set<string>(companies.map((c) => c.sector));
    return Array.from(set).sort();
  }, [companies]);

  const metrics = useMemo(() => {
    const updatedCount = companies.filter((c) => c.status === 'Updated').length;
    const totalRoles = companies.reduce((sum, c) => sum + (c.detectedRolesCount || 0), 0);
    const verifiedPages = companies.filter((c) => isOfficialVerified(c)).length;
    const missingOrUnverified = companies.length - verifiedPages;
    return { updatedCount, totalRoles, verifiedPages, missingOrUnverified };
  }, [companies]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return companies
      .filter((c) => {
        if (sectorFilter !== 'all' && c.sector !== sectorFilter) return false;
        if (statusFilter === 'verified' && !isOfficialVerified(c)) return false;
        if (statusFilter === 'updated' && c.status !== 'Updated') return false;
        if (statusFilter === 'missing' && isOfficialVerified(c)) return false;
        if (statusFilter === 'pending' && c.status !== 'Pending') return false;
        if (q) {
          const hay = `${c.companyName} ${c.domain} ${c.careersUrl} ${c.sector} ${c.location} ${c.techFocus} ${c.stage}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        let cmp = 0;
        if (sortField === 'companyName') {
          cmp = a.companyName.localeCompare(b.companyName);
        } else if (sortField === 'detectedRolesCount') {
          cmp = (a.detectedRolesCount || 0) - (b.detectedRolesCount || 0);
        } else if (sortField === 'lastCheckedAt') {
          cmp = (a.lastCheckedAt || '').localeCompare(b.lastCheckedAt || '');
        } else {
          cmp = (a.addedAt || '').localeCompare(b.addedAt || '');
        }
        return sortDir === 'asc' ? cmp : -cmp;
      });
  }, [companies, searchQuery, sectorFilter, statusFilter, sortField, sortDir]);

  useEffect(() => {
    setPage(1);
  }, [searchQuery, sectorFilter, statusFilter, pageSize]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const paginatedRows = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filtered.slice(start, start + pageSize);
  }, [filtered, safePage, pageSize]);

  const startRowNum = filtered.length === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const endRowNum = Math.min(safePage * pageSize, filtered.length);

  const toggleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDir(field === 'companyName' ? 'asc' : 'desc');
    }
  };

  const handleAddSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim() || !newWebsite.trim()) return;
    setIsAdding(true);
    try {
      const ok = await onAddCompany({
        companyName: newName.trim(),
        website: newWebsite.trim(),
        careersUrl: newCareers.trim() || undefined,
        sector: newSector,
        stage: newStage,
        location: newLocation.trim() || 'Global',
        techFocus: newFocus.trim() || undefined,
      });
      if (ok) {
        setNewName('');
        setNewWebsite('');
        setNewCareers('');
        setNewLocation('');
        setNewFocus('');
        setShowAddForm(false);
      }
    } finally {
      setIsAdding(false);
    }
  };

  const nextRunLabel = config.enabled
    ? `Daily ${config.dailyTimeUtc} UTC`
    : 'Paused';

  return (
    <div className="space-y-6">
      {/* Compact single-level KPI strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 border border-slate-200 rounded-xl bg-white divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
        <div className="px-5 py-4">
          <div className="text-xs font-medium text-slate-500">Tracked Companies</div>
          <div className="mt-1.5 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
            {isLoading ? '—' : companies.length}
          </div>
          <div className="mt-0.5 text-xs text-slate-500 tabular-nums">
            {metrics.verifiedPages} verified official careers pages
          </div>
        </div>
        <div className="px-5 py-4">
          <div className="text-xs font-medium text-slate-500">Careers Updated</div>
          <div className="mt-1.5 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
            {isLoading ? '—' : metrics.updatedCount}
          </div>
          <div className="mt-0.5 text-xs text-slate-500">Changed since prior check</div>
        </div>
        <div className="px-5 py-4">
          <div className="text-xs font-medium text-slate-500">Detected Roles</div>
          <div className="mt-1.5 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
            {isLoading ? '—' : metrics.totalRoles}
          </div>
          <div className="mt-0.5 text-xs text-slate-500">Across tracked job boards</div>
        </div>
        <div className="px-5 py-4">
          <div className="text-xs font-medium text-slate-500">Daily Automation</div>
          <div className="mt-1.5 text-lg font-semibold text-slate-900 font-mono tabular-nums leading-8">
            {nextRunLabel}
          </div>
          <div className="mt-0.5 text-xs text-slate-500 truncate">
            {config.lastRunAt ? `Last run ${formatRelativeOrShortDate(config.lastRunAt)}` : 'Not run yet'}
          </div>
        </div>
      </div>

      {/* Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 flex-1 min-w-0">
          <div className="relative flex-1 min-w-[200px] max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search companies, domains, or focus..."
              className="w-full h-9 pl-9 pr-3 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
            />
          </div>

          <select
            value={sectorFilter}
            onChange={(e) => setSectorFilter(e.target.value)}
            aria-label="Filter by sector"
            className="h-9 px-3 text-sm bg-white border border-slate-200 rounded-lg text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
          >
            <option value="all">All sectors</option>
            {availableSectors.map((sec) => (
              <option key={sec} value={sec}>
                {sec}
              </option>
            ))}
          </select>

          <div className="flex items-center gap-0.5 p-1 bg-slate-100 rounded-lg overflow-x-auto">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'verified', label: 'Verified Careers' },
                { id: 'updated', label: 'Updated' },
                { id: 'missing', label: 'No Careers' },
                { id: 'pending', label: 'Pending' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  statusFilter === tab.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          <button
            type="button"
            onClick={onCheckAll}
            disabled={isChecking || companies.length === 0}
            className="h-9 px-3.5 text-xs font-medium text-slate-800 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            {isChecking ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-700" />
            ) : (
              <RefreshCw className="w-3.5 h-3.5 text-slate-600" />
            )}
            {isChecking ? 'Verifying...' : 'Verify Careers'}
          </button>

          {metrics.missingOrUnverified > 0 && (
            <button
              type="button"
              onClick={() => onRequestPruneMissing(metrics.missingOrUnverified)}
              disabled={isChecking}
              className="h-9 px-3 text-xs font-medium text-red-700 bg-white border border-red-200 rounded-lg hover:bg-red-50 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Remove Unverified ({metrics.missingOrUnverified})
            </button>
          )}

          <button
            type="button"
            onClick={() => setShowAddForm((v) => !v)}
            className="h-9 px-3.5 text-xs font-medium text-slate-800 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            {showAddForm ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
            Add Company
          </button>

          <button
            type="button"
            onClick={onExportCsv}
            disabled={companies.length === 0}
            className="h-9 px-3 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5 text-slate-600" />
            CSV
          </button>
        </div>
      </div>

      {/* Inline Add Company Panel */}
      {showAddForm && (
        <form
          onSubmit={handleAddSubmit}
          className="bg-white border border-slate-200 rounded-xl p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900">Add a company manually</h3>
            <button
              type="button"
              onClick={() => setShowAddForm(false)}
              className="text-xs text-slate-500 hover:text-slate-800"
            >
              Cancel
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <input
              type="text"
              required
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Company name *"
              className="h-9 px-3 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
            />
            <input
              type="text"
              required
              value={newWebsite}
              onChange={(e) => setNewWebsite(e.target.value)}
              placeholder="Website URL (e.g. https://linear.app) *"
              className="h-9 px-3 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
            />
            <input
              type="text"
              value={newCareers}
              onChange={(e) => setNewCareers(e.target.value)}
              placeholder="Careers URL (defaults to /careers)"
              className="h-9 px-3 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
            />
            <select
              value={newSector}
              onChange={(e) => setNewSector(e.target.value)}
              className="h-9 px-3 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
            >
              {TECH_SECTORS.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
            <input
              type="text"
              value={newStage}
              onChange={(e) => setNewStage(e.target.value)}
              placeholder="Stage (e.g. Series A)"
              className="h-9 px-3 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
            />
            <input
              type="text"
              value={newLocation}
              onChange={(e) => setNewLocation(e.target.value)}
              placeholder="HQ location (e.g. San Francisco, US)"
              className="h-9 px-3 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
            />
          </div>
          <div className="flex flex-col sm:flex-row gap-3">
            <input
              type="text"
              value={newFocus}
              onChange={(e) => setNewFocus(e.target.value)}
              placeholder="Short description of technical work (optional)"
              className="flex-1 h-9 px-3 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
            />
            <button
              type="submit"
              disabled={isAdding}
              className="h-9 px-4 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 disabled:opacity-60"
            >
              {isAdding && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              Save Company
            </button>
          </div>
        </form>
      )}

      {/* Main Data Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {isLoading ? (
          <div className="divide-y divide-slate-100">
            {[...Array(6)].map((_, idx) => (
              <div key={idx} className="h-12 px-4 flex items-center gap-4 animate-pulse">
                <div className="w-40 h-3.5 bg-slate-100 rounded" />
                <div className="w-28 h-3.5 bg-slate-100 rounded" />
                <div className="w-36 h-3.5 bg-slate-100 rounded flex-1" />
                <div className="w-12 h-3.5 bg-slate-100 rounded" />
                <div className="w-24 h-3.5 bg-slate-100 rounded" />
              </div>
            ))}
          </div>
        ) : companies.length === 0 ? (
          <div className="px-6 py-16 text-center max-w-md mx-auto">
            <h3 className="text-base font-semibold text-slate-900">No companies tracked yet</h3>
            <p className="mt-2 text-sm text-slate-600 leading-relaxed">
              Run your first discovery sweep to populate real technical startups with verified websites and careers URLs, or add a company manually above.
            </p>
            <div className="mt-6 flex items-center justify-center gap-3">
              <button
                type="button"
                onClick={onGoToDiscover}
                className="px-4 py-2.5 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap"
              >
                Discover Startups
              </button>
              <button
                type="button"
                onClick={() => setShowAddForm(true)}
                className="px-4 py-2.5 text-sm font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap"
              >
                Add Manually
              </button>
            </div>
          </div>
        ) : filtered.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <p className="text-sm text-slate-600">No companies match your current search or filter.</p>
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setSectorFilter('all');
                setStatusFilter('all');
              }}
              className="mt-3 text-sm font-medium text-blue-700 hover:underline"
            >
              Clear filters
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[820px]">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-medium text-slate-600">
                  <th className="py-2.5 pl-4 pr-2 w-8" />
                  <th className="py-2.5 px-3">
                    <button
                      type="button"
                      onClick={() => toggleSort('companyName')}
                      className="inline-flex items-center gap-1 hover:text-slate-900"
                    >
                      Company
                      <ArrowUpDown className="w-3 h-3 text-slate-400" />
                    </button>
                  </th>
                  <th className="py-2.5 px-3">Sector · Stage</th>
                  <th className="py-2.5 px-3">Careers Page</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-3 text-right">
                    <button
                      type="button"
                      onClick={() => toggleSort('detectedRolesCount')}
                      className="inline-flex items-center gap-1 hover:text-slate-900 ml-auto"
                    >
                      Roles
                      <ArrowUpDown className="w-3 h-3 text-slate-400" />
                    </button>
                  </th>
                  <th className="py-2.5 px-3">
                    <button
                      type="button"
                      onClick={() => toggleSort('lastCheckedAt')}
                      className="inline-flex items-center gap-1 hover:text-slate-900"
                    >
                      Last Check
                      <ArrowUpDown className="w-3 h-3 text-slate-400" />
                    </button>
                  </th>
                  <th className="py-2.5 pl-3 pr-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {paginatedRows.map((c) => {
                  const isExpanded = expandedId === c.id;
                  const isRowChecking = checkingIds.includes(c.id);
                  return (
                    <CompanyRow
                      key={c.id}
                      company={c}
                      isExpanded={isExpanded}
                      isRowChecking={isRowChecking}
                      onToggleExpand={() => setExpandedId(isExpanded ? null : c.id)}
                      onCheck={() => onCheckSingle(c.id)}
                      onDelete={() => onRequestDelete(c)}
                    />
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {!isLoading && filtered.length > 0 && (
          <div className="px-4 py-3 border-t border-slate-200 bg-slate-50/50 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600">
            <div className="flex items-center gap-3 tabular-nums">
              <span>
                Showing <span className="font-mono font-medium text-slate-900">{startRowNum}–{endRowNum}</span> of{' '}
                <span className="font-mono font-medium text-slate-900">{filtered.length}</span>
              </span>
              <select
                value={pageSize}
                onChange={(e) => setPageSize(Number(e.target.value))}
                aria-label="Rows per page"
                className="h-7 px-2 bg-white border border-slate-200 rounded text-xs font-mono text-slate-700"
              >
                <option value={25}>25 / page</option>
                <option value={50}>50 / page</option>
                <option value={100}>100 / page</option>
                <option value={200}>200 / page</option>
              </select>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={safePage <= 1}
                className="h-7 px-2.5 bg-white border border-slate-200 rounded-md hover:bg-slate-50 disabled:opacity-40 inline-flex items-center gap-1"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                Prev
              </button>
              <span className="px-2 font-mono tabular-nums text-slate-700">
                {safePage} / {totalPages}
              </span>
              <button
                type="button"
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                disabled={safePage >= totalPages}
                className="h-7 px-2.5 bg-white border border-slate-200 rounded-md hover:bg-slate-50 disabled:opacity-40 inline-flex items-center gap-1"
              >
                Next
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

interface CompanyRowProps {
  company: CompanyRecord;
  isExpanded: boolean;
  isRowChecking: boolean;
  onToggleExpand: () => void;
  onCheck: () => void;
  onDelete: () => void;
}

function CompanyRow({
  company,
  isExpanded,
  isRowChecking,
  onToggleExpand,
  onCheck,
  onDelete,
}: CompanyRowProps) {
  return (
    <>
      <tr className={`hover:bg-slate-50/70 transition-colors ${isExpanded ? 'bg-slate-50/60' : ''}`}>
        <td className="py-2.5 pl-4 pr-2 align-middle">
          <button
            type="button"
            onClick={onToggleExpand}
            aria-label={isExpanded ? 'Collapse details' : 'Expand details'}
            className="text-slate-400 hover:text-slate-700 p-1 rounded"
          >
            {isExpanded ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
          </button>
        </td>
        <td className="py-2.5 px-3 align-middle">
          <div className="font-medium text-slate-900 leading-tight">{company.companyName}</div>
          <a
            href={company.website}
            target="_blank"
            rel="noopener noreferrer"
            className="text-xs font-mono text-slate-500 hover:text-blue-700 inline-flex items-center gap-0.5 mt-0.5"
          >
            {company.domain}
            <ArrowUpRight className="w-3 h-3" />
          </a>
        </td>
        <td className="py-2.5 px-3 align-middle text-xs text-slate-600 whitespace-nowrap">
          <span>{company.sector}</span>
          <span className="text-slate-300 mx-1.5">·</span>
          <span>{company.stage}</span>
        </td>
        <td className="py-2.5 px-3 align-middle whitespace-nowrap">
          {company.status === 'No Careers Page' ? (
            <span className="text-xs text-slate-400">No careers page</span>
          ) : /ycombinator\.com\/companies\/[^/]+\/jobs/i.test(company.careersUrl || '') ? (
            <button
              type="button"
              onClick={onCheck}
              className="text-xs text-amber-700 hover:underline font-medium"
            >
              Unverified — click Verify
            </button>
          ) : (
            <a
              href={company.careersUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="text-xs font-mono text-blue-700 hover:underline inline-flex items-center gap-1 max-w-[230px]"
            >
              <span className="truncate">{company.careersUrl.replace(/^https?:\/\/(www\.)?/, '')}</span>
              <ArrowUpRight className="w-3 h-3 shrink-0" />
            </a>
          )}
        </td>
        <td className="py-2.5 px-3 align-middle whitespace-nowrap">
          <div className={`text-xs ${statusTextColor(company.status)}`}>{company.status}</div>
          <div className="text-xs text-slate-500 truncate max-w-[180px]">{company.changeSummary}</div>
        </td>
        <td className="py-2.5 px-3 align-middle text-right font-mono text-xs text-slate-800 tabular-nums whitespace-nowrap">
          {company.detectedRolesCount || 0}
        </td>
        <td className="py-2.5 px-3 align-middle font-mono text-xs text-slate-500 tabular-nums whitespace-nowrap">
          {formatRelativeOrShortDate(company.lastCheckedAt)}
        </td>
        <td className="py-2.5 pl-3 pr-4 align-middle text-right whitespace-nowrap">
          <div className="inline-flex items-center gap-1">
            <a
              href={company.careersUrl}
              target="_blank"
              rel="noopener noreferrer"
              title="Open careers page"
              className="p-1.5 text-slate-500 hover:text-blue-700 rounded-md hover:bg-slate-100 transition-colors"
            >
              <ArrowUpRight className="w-4 h-4" />
            </a>
            <button
              type="button"
              onClick={onCheck}
              disabled={isRowChecking}
              title="Check careers page now"
              className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md hover:bg-slate-100 transition-colors disabled:opacity-40"
            >
              {isRowChecking ? (
                <Loader2 className="w-4 h-4 animate-spin text-blue-700" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5" />
              )}
            </button>
            <button
              type="button"
              onClick={onDelete}
              title="Remove company"
              className="p-1.5 text-slate-400 hover:text-red-600 rounded-md hover:bg-red-50 transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </td>
      </tr>

      {isExpanded && (
        <tr className="bg-slate-50/50">
          <td colSpan={8} className="px-10 py-4 border-t border-slate-100">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6 text-xs">
              <div className="space-y-1.5">
                <div className="font-semibold text-slate-700">Technical Focus</div>
                <p className="text-slate-600 leading-relaxed">{company.techFocus}</p>
                <div className="text-slate-500 pt-1">
                  HQ: {company.location}
                  {company.httpStatus ? ` · HTTP ${company.httpStatus}` : ''}
                  {company.checkMethod ? ` · via ${company.checkMethod}` : ''}
                </div>
              </div>
              <div className="space-y-1.5">
                <div className="font-semibold text-slate-700">Links</div>
                <div className="space-y-1 font-mono">
                  <a
                    href={company.website}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="block text-blue-700 hover:underline truncate"
                  >
                    Website: {company.website}
                  </a>
                  <a
                    href={company.careersUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="block text-blue-700 hover:underline truncate"
                  >
                    Careers: {company.careersUrl}
                  </a>
                  {company.sourceUrl && (
                    <a
                      href={company.sourceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="block text-slate-500 hover:text-blue-700 hover:underline truncate"
                    >
                      Source: {company.sourceUrl}
                    </a>
                  )}
                </div>
              </div>
              <div className="space-y-1.5">
                <div className="font-semibold text-slate-700">Sample Detected Roles</div>
                {company.sampleRoles && company.sampleRoles.length > 0 ? (
                  <ul className="space-y-1 text-slate-600">
                    {company.sampleRoles.map((role, i) => (
                      <li key={`${role}-${i}`} className="truncate">
                        {role}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-slate-500">No individual role titles extracted yet.</p>
                )}
              </div>
            </div>
          </td>
        </tr>
      )}
    </>
  );
}
