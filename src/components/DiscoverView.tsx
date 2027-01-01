import { useState } from 'react';
import { ArrowUpRight, Loader2, Search, Layers } from 'lucide-react';
import { REGIONS, TECH_SECTORS, type CompanyRecord, type DiscoveryResult } from '../types';

interface DiscoverViewProps {
  totalTracked: number;
  isDiscovering: boolean;
  sweepProgress: { current: number; total: number; sector: string } | null;
  onDiscoverSingle: (params: {
    query?: string;
    sector: string;
    region: string;
    stage: string;
    count: number;
    hiringOnly: boolean;
    requireCareersPage: boolean;
  }) => Promise<DiscoveryResult | null>;
  onSweepMultipleSectors: (params: {
    sectors: string[];
    region: string;
    stage: string;
    countPerSector: number;
    hiringOnly: boolean;
    requireCareersPage: boolean;
  }) => Promise<void>;
  lastResult: DiscoveryResult | null;
  onGoToCompanies: () => void;
}

const STAGES = ['Any', 'Seed', 'Series A', 'Series B', 'Series C+', 'Growth', 'Public Tech'];
const DIRECTORY_SIZES = [25, 50, 100, 150, 250];

export function DiscoverView({
  totalTracked,
  isDiscovering,
  sweepProgress,
  onDiscoverSingle,
  onSweepMultipleSectors,
  lastResult,
  onGoToCompanies,
}: DiscoverViewProps) {
  const [hiringOnly, setHiringOnly] = useState(true);
  const [requireCareersPage, setRequireCareersPage] = useState(true);
  const [sector, setSector] = useState<string>('All Sectors');
  const [region, setRegion] = useState<string>('Global');
  const [stage, setStage] = useState<string>('Any');
  const [count, setCount] = useState<number>(100);
  const [customQuery, setCustomQuery] = useState<string>('');
  const [selectedSweepSectors, setSelectedSweepSectors] = useState<string[]>([
    'AI & Machine Learning',
    'Developer Tools & Infra',
    'Cloud & SaaS',
    'FinTech & Payments',
    'Cybersecurity',
  ]);
  const [recentAdded, setRecentAdded] = useState<CompanyRecord[]>([]);
  const [showAllResults, setShowAllResults] = useState(false);

  const toggleSweepSector = (name: string) => {
    setSelectedSweepSectors((prev) =>
      prev.includes(name) ? prev.filter((s) => s !== name) : [...prev, name]
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setShowAllResults(false);
    const res = await onDiscoverSingle({
      query: customQuery.trim() || undefined,
      sector,
      region,
      stage,
      count,
      hiringOnly,
      requireCareersPage,
    });
    if (res && res.added.length > 0) {
      setRecentAdded(res.added);
    }
  };

  const handleSweepAll = async () => {
    if (selectedSweepSectors.length === 0) return;
    setShowAllResults(false);
    setRecentAdded([]);
    await onSweepMultipleSectors({
      sectors: selectedSweepSectors,
      region,
      stage,
      countPerSector: Math.min(count, 50),
      hiringOnly,
      requireCareersPage,
    });
  };

  const allDisplayed = recentAdded.length > 0 ? recentAdded : lastResult?.added ?? [];
  const displayedAdded = showAllResults ? allDisplayed : allDisplayed.slice(0, 25);

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-slate-900">Discover Tech Startups</h2>
          <p className="mt-1 text-sm text-slate-600 max-w-2xl">
            Pull batches of 25 to 500 verified real tech startups at a time. Every company is strictly deduplicated by domain and name so repeated runs never add duplicates.
          </p>
        </div>
        <div className="text-sm text-slate-600 shrink-0 tabular-nums">
          Currently tracking <span className="font-semibold text-slate-900 font-mono">{totalTracked}</span> unique companies
        </div>
      </div>

      {/* Single Batch Discovery Form */}
      <form
        onSubmit={handleSubmit}
        className="bg-white border border-slate-200 rounded-xl p-6 space-y-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-100">
          <div className="text-xs font-medium text-slate-700">
            Live Startup Directory <span className="text-slate-400 font-normal ml-1">6,400+ real startups · Free public API</span>
          </div>

          <div className="flex flex-wrap items-center gap-4">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-900 cursor-pointer">
              <input
                type="checkbox"
                checked={requireCareersPage}
                onChange={(e) => setRequireCareersPage(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
              />
              Verified official careers page only
            </label>
            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-600 cursor-pointer">
              <input
                type="checkbox"
                checked={hiringOnly}
                onChange={(e) => setHiringOnly(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
              />
              Hiring only
            </label>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-slate-700">Sector</span>
            <select
              value={sector}
              onChange={(e) => setSector(e.target.value)}
              disabled={isDiscovering}
              className="w-full h-10 px-3 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
            >
              <option value="All Sectors">All Sectors</option>
              {TECH_SECTORS.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </label>

          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-slate-700">Region</span>
            <select
              value={region}
              onChange={(e) => setRegion(e.target.value)}
              disabled={isDiscovering}
              className="w-full h-10 px-3 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
            >
              {REGIONS.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </label>

          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-slate-700">Stage</span>
            <select
              value={stage}
              onChange={(e) => setStage(e.target.value)}
              disabled={isDiscovering}
              className="w-full h-10 px-3 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
            >
              {STAGES.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>
          </label>

          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-slate-700">Batch Size</span>
            <select
              value={count}
              onChange={(e) => setCount(Number(e.target.value))}
              disabled={isDiscovering}
              className="w-full h-10 px-3 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
            >
              {DIRECTORY_SIZES.map((n) => (
                <option key={n} value={n}>
                  {n} companies
                </option>
              ))}
            </select>
          </label>
        </div>

        <label className="block space-y-1.5">
          <span className="text-xs font-medium text-slate-700">
            Keyword Filter (optional)
          </span>
          <input
            type="text"
            value={customQuery}
            onChange={(e) => setCustomQuery(e.target.value)}
            disabled={isDiscovering}
            placeholder="e.g. rust, llm, kubernetes, api, fintech, robotics, bangalore, 2025"
            className="w-full h-10 px-3.5 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
          />
        </label>

        <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
          <p className="text-xs text-slate-500">
            Pulls from the live public startup directory and verifies each company's official careers page or ATS board directly—no paid API keys or billing required.
          </p>
          <button
            type="submit"
            disabled={isDiscovering}
            className="px-5 py-2.5 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors inline-flex items-center gap-2 whitespace-nowrap shrink-0 disabled:opacity-60"
          >
            {isDiscovering && !sweepProgress ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Search className="w-4 h-4" />
            )}
            {isDiscovering && !sweepProgress ? 'Finding startups...' : `Find ${count} Startups`}
          </button>
        </div>
      </form>

      {/* Multi-sector sweep */}
      <section className="pt-2 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <h3 className="text-base font-semibold text-slate-900">Multi-Sector Sweep</h3>
            <p className="mt-1 text-sm text-slate-600">
              Automatically pull fresh non-repeating startups across multiple sectors in one click (up to {Math.min(count, 50)} per sector).
            </p>
          </div>
          <button
            type="button"
            onClick={handleSweepAll}
            disabled={isDiscovering || selectedSweepSectors.length === 0}
            className="px-4 py-2 text-sm font-medium text-slate-900 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors inline-flex items-center gap-2 whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            {sweepProgress ? (
              <Loader2 className="w-4 h-4 animate-spin text-blue-700" />
            ) : (
              <Layers className="w-4 h-4 text-slate-600" />
            )}
            {sweepProgress
              ? `Sweeping ${sweepProgress.current}/${sweepProgress.total}: ${sweepProgress.sector}`
              : `Sweep ${selectedSweepSectors.length} Selected Sectors`}
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
          {TECH_SECTORS.map((item) => {
            const active = selectedSweepSectors.includes(item);
            return (
              <label
                key={item}
                className={`flex items-center gap-3 px-3.5 py-2.5 rounded-lg border text-sm cursor-pointer transition-colors ${
                  active
                    ? 'bg-blue-50/70 border-blue-200 text-slate-900'
                    : 'bg-white border-slate-200 text-slate-600 hover:border-slate-300'
                }`}
              >
                <input
                  type="checkbox"
                  checked={active}
                  disabled={isDiscovering}
                  onChange={() => toggleSweepSector(item)}
                  className="w-4 h-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                />
                <span className="truncate">{item}</span>
              </label>
            );
          })}
        </div>
      </section>

      {/* Latest discovery results */}
      {lastResult && (
        <section className="pt-4 border-t border-slate-200 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="text-sm text-slate-700 tabular-nums">
              Added <span className="font-semibold text-slate-900 font-mono">{lastResult.added.length}</span> new companies
              <span className="mx-2 text-slate-300">·</span>
              <span className="font-mono">{lastResult.duplicatesSkipped}</span> already tracked
              {typeof lastResult.skippedNoCareers === 'number' && lastResult.skippedNoCareers > 0 && (
                <>
                  <span className="mx-2 text-slate-300">·</span>
                  <span className="font-mono">{lastResult.skippedNoCareers}</span> skipped (no live careers page)
                </>
              )}
              {typeof lastResult.availableCount === 'number' && (
                <>
                  <span className="mx-2 text-slate-300">·</span>
                  <span className="font-mono">{lastResult.availableCount}</span> more available
                </>
              )}
              <span className="mx-2 text-slate-300">·</span>
              <span className="font-mono">{lastResult.totalCompanies}</span> total tracked
            </div>
            <button
              type="button"
              onClick={onGoToCompanies}
              className="text-sm font-medium text-blue-700 hover:text-blue-800 whitespace-nowrap"
            >
              View full company list
            </button>
          </div>

          {allDisplayed.length > 0 && (
            <div className="space-y-3">
              <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-600">
                      <th className="py-2.5 px-4">Company</th>
                      <th className="py-2.5 px-4">Sector · Stage</th>
                      <th className="py-2.5 px-4">Location</th>
                      <th className="py-2.5 px-4">Website</th>
                      <th className="py-2.5 px-4">Careers Page</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-sm">
                    {displayedAdded.map((c) => (
                      <tr key={c.id} className="hover:bg-slate-50/60">
                        <td className="py-2.5 px-4">
                          <div className="font-medium text-slate-900">{c.companyName}</div>
                          <div className="text-xs text-slate-500 max-w-xs truncate">{c.techFocus}</div>
                        </td>
                        <td className="py-2.5 px-4 text-xs text-slate-600 whitespace-nowrap">
                          {c.sector} <span className="text-slate-300 mx-1">·</span> {c.stage}
                        </td>
                        <td className="py-2.5 px-4 text-xs text-slate-600 whitespace-nowrap max-w-[180px] truncate">
                          {c.location}
                        </td>
                        <td className="py-2.5 px-4 text-xs font-mono whitespace-nowrap">
                          <a
                            href={c.website}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-blue-700 hover:underline inline-flex items-center gap-1"
                          >
                            {c.domain}
                            <ArrowUpRight className="w-3 h-3" />
                          </a>
                        </td>
                        <td className="py-2.5 px-4 text-xs font-mono whitespace-nowrap">
                          <a
                            href={c.careersUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-slate-700 hover:text-blue-700 hover:underline inline-flex items-center gap-1 max-w-[220px]"
                          >
                            <span className="truncate">{c.careersUrl.replace(/^https?:\/\//, '')}</span>
                            <ArrowUpRight className="w-3 h-3 shrink-0" />
                          </a>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {allDisplayed.length > 25 && (
                <div className="flex justify-center">
                  <button
                    type="button"
                    onClick={() => setShowAllResults((v) => !v)}
                    className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors"
                  >
                    {showAllResults
                      ? 'Show first 25 only'
                      : `Show all ${allDisplayed.length} added companies`}
                  </button>
                </div>
              )}
            </div>
          )}

          {lastResult.sources && lastResult.sources.length > 0 && (
            <div className="text-xs text-slate-500 space-y-1.5">
              <div className="font-medium text-slate-700">
                Source: {lastResult.sourceLabel || 'Verified directory'}
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-1">
                {lastResult.sources.slice(0, 8).map((src) => (
                  <a
                    key={src.url}
                    href={src.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-slate-600 hover:text-blue-700 hover:underline inline-flex items-center gap-1 max-w-[260px]"
                  >
                    <span className="truncate">{src.title || src.url.replace(/^https?:\/\//, '')}</span>
                    <ArrowUpRight className="w-3 h-3 shrink-0" />
                  </a>
                ))}
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
