import { useEffect, useState } from 'react';
import {
  ArrowUpRight,
  Check,
  Copy,
  Download,
  FileSpreadsheet,
  Loader2,
  Play,
  RefreshCw,
} from 'lucide-react';
import {
  REGIONS,
  TECH_SECTORS,
  type AutomationConfig,
  type AutomationRunLog,
} from '../types';
import { extractSpreadsheetId, generateAppsScriptSnippet } from '../lib/sheets';

interface AutomationViewProps {
  config: AutomationConfig;
  runs: AutomationRunLog[];
  companiesCount: number;
  updatesCount: number;
  isRunningAutomation: boolean;
  isSyncingSheets: boolean;
  isImportingSheet: boolean;
  onSaveConfig: (patch: Partial<AutomationConfig> & { spreadsheetId?: string | null; spreadsheetTitle?: string | null }) => Promise<void>;
  onRunNow: () => void;
  onCreateNewSheet: (title: string) => void;
  onRequestSyncExisting: (spreadsheetId: string) => void;
  onImportFromSheet: (spreadsheetId: string) => void;
  onExportExcel: () => void;
}

export function AutomationView({
  config,
  runs,
  companiesCount,
  updatesCount,
  isRunningAutomation,
  isSyncingSheets,
  isImportingSheet,
  onSaveConfig,
  onRunNow,
  onCreateNewSheet,
  onRequestSyncExisting,
  onImportFromSheet,
  onExportExcel,
}: AutomationViewProps) {
  const [enabled, setEnabled] = useState(config.enabled);
  const [dailyTimeUtc, setDailyTimeUtc] = useState(config.dailyTimeUtc);
  const [autoDiscoverEnabled, setAutoDiscoverEnabled] = useState(config.autoDiscoverEnabled);
  const [discoveryRegion, setDiscoveryRegion] = useState(config.discoveryRegion);
  const [batchSize, setBatchSize] = useState(config.batchSize);
  const [discoverySectors, setDiscoverySectors] = useState<string[]>(config.discoverySectors);
  const [sheetInput, setSheetInput] = useState(config.spreadsheetId || '');
  const [newSheetTitle, setNewSheetTitle] = useState('TechScout — Startup & Careers Tracker');
  const [savingConfig, setSavingConfig] = useState(false);
  const [copiedScript, setCopiedScript] = useState(false);
  const [inputError, setInputError] = useState<string | null>(null);

  useEffect(() => {
    setEnabled(config.enabled);
    setDailyTimeUtc(config.dailyTimeUtc);
    setAutoDiscoverEnabled(config.autoDiscoverEnabled);
    setDiscoveryRegion(config.discoveryRegion);
    setBatchSize(config.batchSize);
    setDiscoverySectors(config.discoverySectors);
    if (config.spreadsheetId && !sheetInput) {
      setSheetInput(config.spreadsheetId);
    }
  }, [config]);

  const toggleSector = (sector: string) => {
    setDiscoverySectors((prev) =>
      prev.includes(sector) ? prev.filter((s) => s !== sector) : [...prev, sector]
    );
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingConfig(true);
    try {
      await onSaveConfig({
        enabled,
        dailyTimeUtc,
        autoDiscoverEnabled,
        discoveryRegion,
        batchSize,
        discoverySectors,
      });
    } finally {
      setSavingConfig(false);
    }
  };

  const handleSyncExistingClick = () => {
    setInputError(null);
    const id = extractSpreadsheetId(sheetInput);
    if (!id) {
      setInputError('Paste a valid Google Sheets URL or spreadsheet ID.');
      return;
    }
    onRequestSyncExisting(id);
  };

  const handleImportClick = () => {
    setInputError(null);
    const id = extractSpreadsheetId(sheetInput);
    if (!id) {
      setInputError('Paste a valid Google Sheets URL or spreadsheet ID to import from.');
      return;
    }
    onImportFromSheet(id);
  };

  const handleCopyScript = async () => {
    const script = generateAppsScriptSnippet(config.spreadsheetId);
    try {
      await navigator.clipboard.writeText(script);
      setCopiedScript(true);
      setTimeout(() => setCopiedScript(false), 2000);
    } catch {
      setCopiedScript(false);
    }
  };

  return (
    <div className="space-y-8">
      {/* Google Sheets & Excel Export Section */}
      <section className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <h2 className="text-xl font-semibold text-slate-900">Google Sheets &amp; Excel Export</h2>
            <p className="mt-1 text-sm text-slate-600">
              Export your tracked companies and careers updates directly to Google Sheets or download a multi-sheet Excel workbook.
            </p>
          </div>
          <button
            type="button"
            onClick={onExportExcel}
            disabled={companiesCount === 0}
            className="h-9 px-4 text-sm font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors inline-flex items-center gap-2 whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <Download className="w-4 h-4 text-slate-600" />
            Download Excel (.xlsx)
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Create new Google Sheet */}
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="flex items-start gap-3">
              <FileSpreadsheet className="w-5 h-5 text-emerald-700 mt-0.5 shrink-0" />
              <div>
                <h3 className="text-sm font-semibold text-slate-900">Create New Google Sheet</h3>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                  Creates a fresh spreadsheet with formatted <span className="font-mono">Companies</span> and <span className="font-mono">Careers Updates</span> tabs populated with all {companiesCount} tracked companies.
                </p>
              </div>
            </div>
            <div className="space-y-2">
              <input
                type="text"
                value={newSheetTitle}
                onChange={(e) => setNewSheetTitle(e.target.value)}
                placeholder="Spreadsheet title"
                className="w-full h-10 px-3 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              />
              <button
                type="button"
                onClick={() => onCreateNewSheet(newSheetTitle.trim() || 'TechScout — Startup & Careers Tracker')}
                disabled={isSyncingSheets}
                className="w-full h-10 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors inline-flex items-center justify-center gap-2 disabled:opacity-60"
              >
                {isSyncingSheets ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <FileSpreadsheet className="w-4 h-4" />
                )}
                Export to New Google Sheet
              </button>
            </div>
            {config.spreadsheetId && (
              <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-4 text-xs">
                <div className="min-w-0">
                  <div className="text-slate-500">Linked sheet</div>
                  <div className="font-medium text-slate-900 truncate">
                    {config.spreadsheetTitle || config.spreadsheetId}
                  </div>
                </div>
                <a
                  href={`https://docs.google.com/spreadsheets/d/${config.spreadsheetId}/edit`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-blue-700 hover:underline font-medium inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                >
                  Open Sheet
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </a>
              </div>
            )}
          </div>

          {/* Sync / Import existing Google Sheet */}
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">Link Existing Google Sheet</h3>
              <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                Paste any Google Sheets URL or ID to update it with your latest data (you will be asked to confirm before overwriting) or import companies from it.
              </p>
            </div>
            <div className="space-y-2">
              <input
                type="text"
                value={sheetInput}
                onChange={(e) => {
                  setSheetInput(e.target.value);
                  setInputError(null);
                }}
                placeholder="https://docs.google.com/spreadsheets/d/..."
                className="w-full h-10 px-3 text-sm font-mono bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              />
              {inputError && <p className="text-xs text-red-600">{inputError}</p>}
              <div className="flex flex-col sm:flex-row gap-2">
                <button
                  type="button"
                  onClick={handleSyncExistingClick}
                  disabled={isSyncingSheets || isImportingSheet}
                  className="flex-1 h-10 px-4 text-sm font-medium text-slate-900 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors inline-flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  <RefreshCw className="w-4 h-4 text-slate-600" />
                  Sync &amp; Update Sheet
                </button>
                <button
                  type="button"
                  onClick={handleImportClick}
                  disabled={isImportingSheet || isSyncingSheets}
                  className="flex-1 h-10 px-4 text-sm font-medium text-slate-700 bg-slate-50 border border-slate-200 hover:bg-slate-100 rounded-lg transition-colors inline-flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  {isImportingSheet && <Loader2 className="w-4 h-4 animate-spin" />}
                  Import From Sheet
                </button>
              </div>
            </div>
            <div className="pt-3 border-t border-slate-100 text-xs text-slate-500 tabular-nums">
              {config.lastSheetsSyncAt
                ? `Last synced to Google Sheets: ${config.lastSheetsSyncAt.replace('T', ' ').slice(0, 16)} UTC`
                : `Ready to sync ${companiesCount} companies and ${updatesCount} update logs.`}
            </div>
          </div>
        </div>
      </section>

      {/* Daily Automation Schedule */}
      <form
        onSubmit={handleSave}
        className="bg-white border border-slate-200 rounded-xl p-6 space-y-6"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 pb-4">
          <div>
            <h3 className="text-base font-semibold text-slate-900">Daily Automation Schedule</h3>
            <p className="text-sm text-slate-600 mt-0.5">
              Automatically discover new startups and check careers pages once per day while the server is active.
            </p>
          </div>
          <button
            type="button"
            onClick={onRunNow}
            disabled={isRunningAutomation}
            className="h-9 px-4 text-sm font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors inline-flex items-center gap-2 whitespace-nowrap shrink-0 disabled:opacity-60"
          >
            {isRunningAutomation ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Play className="w-3.5 h-3.5" />
            )}
            {isRunningAutomation ? 'Running...' : 'Run Daily Job Now'}
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
          <label className="flex items-start gap-3 cursor-pointer">
            <input
              type="checkbox"
              checked={enabled}
              onChange={(e) => setEnabled(e.target.checked)}
              className="mt-1 w-4 h-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
            />
            <div>
              <span className="text-sm font-medium text-slate-900 block">Enable daily run</span>
              <span className="text-xs text-slate-500">Runs automatically every 24h</span>
            </div>
          </label>

          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-slate-700">Daily Time (UTC)</span>
            <input
              type="time"
              value={dailyTimeUtc}
              onChange={(e) => setDailyTimeUtc(e.target.value)}
              className="w-full h-10 px-3 text-sm font-mono bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
            />
          </label>

          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-slate-700">Discovery Region</span>
            <select
              value={discoveryRegion}
              onChange={(e) => setDiscoveryRegion(e.target.value)}
              className="w-full h-10 px-3 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
            >
              {REGIONS.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </label>

          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-slate-700">New Startups / Day</span>
            <select
              value={batchSize}
              onChange={(e) => setBatchSize(Number(e.target.value))}
              className="w-full h-10 px-3 text-sm font-mono bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
            >
              <option value={15}>15 per day</option>
              <option value={25}>25 per day</option>
              <option value={50}>50 per day</option>
              <option value={100}>100 per day</option>
              <option value={200}>200 per day</option>
            </select>
          </label>
        </div>

        <div className="space-y-3">
          <label className="inline-flex items-center gap-2.5 cursor-pointer">
            <input
              type="checkbox"
              checked={autoDiscoverEnabled}
              onChange={(e) => setAutoDiscoverEnabled(e.target.checked)}
              className="w-4 h-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
            />
            <span className="text-sm font-medium text-slate-900">
              Automatically discover new startups during each daily run (rotates across selected sectors)
            </span>
          </label>

          {autoDiscoverEnabled && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
              {TECH_SECTORS.map((sec) => {
                const checked = discoverySectors.includes(sec);
                return (
                  <label
                    key={sec}
                    className={`flex items-center gap-2.5 px-3 py-2 rounded-lg border text-xs cursor-pointer transition-colors ${
                      checked
                        ? 'bg-blue-50/70 border-blue-200 text-slate-900'
                        : 'bg-white border-slate-200 text-slate-600 hover:border-slate-300'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleSector(sec)}
                      className="w-3.5 h-3.5 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                    />
                    <span className="truncate">{sec}</span>
                  </label>
                );
              })}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-slate-100">
          <div className="text-xs text-slate-500 font-mono tabular-nums">
            {config.enabled && config.nextRunAt
              ? `Next scheduled check: ${config.nextRunAt.replace('T', ' ').slice(0, 16)} UTC`
              : 'Daily schedule is paused.'}
          </div>
          <button
            type="submit"
            disabled={savingConfig}
            className="h-9 px-5 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors inline-flex items-center gap-2 whitespace-nowrap disabled:opacity-60"
          >
            {savingConfig && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            Save Schedule
          </button>
        </div>
      </form>

      {/* Run History */}
      <section className="space-y-3">
        <h3 className="text-base font-semibold text-slate-900">Recent Automation Runs</h3>
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          {runs.length === 0 ? (
            <div className="px-6 py-10 text-center text-sm text-slate-500">
              No automated runs logged yet. Click &ldquo;Run Daily Job Now&rdquo; to execute your first full discovery and careers check cycle.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse min-w-[640px]">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-medium text-slate-600">
                    <th className="py-2.5 px-4">Completed (UTC)</th>
                    <th className="py-2.5 px-4">Trigger</th>
                    <th className="py-2.5 px-4 text-right">New</th>
                    <th className="py-2.5 px-4 text-right">Checked</th>
                    <th className="py-2.5 px-4 text-right">Updated</th>
                    <th className="py-2.5 px-4">Summary</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {runs.map((run) => (
                    <tr key={run.id} className="hover:bg-slate-50/60">
                      <td className="py-2.5 px-4 font-mono text-slate-600 tabular-nums whitespace-nowrap">
                        {run.completedAt.replace('T', ' ').slice(0, 16)}
                      </td>
                      <td className="py-2.5 px-4 text-slate-700 whitespace-nowrap">
                        {run.trigger === 'daily_schedule' ? 'Daily Schedule' : 'Manual'}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-800">
                        {run.companiesDiscovered}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-800">
                        {run.careersChecked}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-blue-700 font-medium">
                        {run.changesDetected}
                      </td>
                      <td className="py-2.5 px-4 text-slate-600">{run.summary}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>

      {/* Optional Google Apps Script for offline Sheet checks */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-slate-900">Standalone Google Apps Script (Optional)</h3>
            <p className="text-xs text-slate-600 mt-0.5">
              Paste this into your Google Sheet under Extensions &rarr; Apps Script and add a daily time trigger to ping careers pages even when your browser is closed.
            </p>
          </div>
          <button
            type="button"
            onClick={handleCopyScript}
            className="h-8 px-3 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            {copiedScript ? <Check className="w-3.5 h-3.5 text-emerald-700" /> : <Copy className="w-3.5 h-3.5" />}
            {copiedScript ? 'Copied' : 'Copy Script'}
          </button>
        </div>
        <pre className="p-4 bg-slate-900 text-slate-100 rounded-xl overflow-x-auto text-xs font-mono leading-relaxed">
          {generateAppsScriptSnippet(config.spreadsheetId)}
        </pre>
      </section>
    </div>
  );
}
