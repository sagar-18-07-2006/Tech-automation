import { useMemo, useState } from 'react';
import { ArrowUpRight } from 'lucide-react';
import type { CareersUpdateEvent } from '../types';

interface CareersLogViewProps {
  updates: CareersUpdateEvent[];
  isLoading: boolean;
  onCheckAll: () => void;
  hasCompanies: boolean;
}

type LogFilter = 'all' | 'Updated' | 'Baseline' | 'Unchanged' | 'issues';

function changeTypeColor(type: CareersUpdateEvent['changeType']): string {
  switch (type) {
    case 'Updated':
      return 'text-blue-700 font-semibold';
    case 'Baseline':
      return 'text-emerald-700 font-medium';
    case 'Unchanged':
      return 'text-slate-600';
    case 'Blocked':
      return 'text-amber-700 font-medium';
    case 'Missing':
      return 'text-slate-500 font-medium';
    case 'Error':
      return 'text-red-700 font-medium';
  }
}

export function CareersLogView({ updates, isLoading, onCheckAll, hasCompanies }: CareersLogViewProps) {
  const [filter, setFilter] = useState<LogFilter>('all');

  const filtered = useMemo(() => {
    return updates.filter((u) => {
      if (filter === 'all') return true;
      if (filter === 'issues') return u.changeType === 'Blocked' || u.changeType === 'Error';
      return u.changeType === filter;
    });
  }, [updates, filter]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-slate-900">Careers Page Updates</h2>
          <p className="mt-1 text-sm text-slate-600">
            Chronological history of every careers page check, role count delta, and detected change.
          </p>
        </div>

        <div className="flex items-center gap-0.5 p-1 bg-slate-100 rounded-lg self-start sm:self-auto overflow-x-auto">
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'Updated', label: 'Updated' },
              { id: 'Baseline', label: 'Baseline' },
              { id: 'Unchanged', label: 'Unchanged' },
              { id: 'issues', label: 'Issues' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setFilter(item.id)}
              className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                filter === item.id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {isLoading ? (
          <div className="p-6 space-y-3 animate-pulse">
            {[...Array(5)].map((_, idx) => (
              <div key={idx} className="h-8 bg-slate-100 rounded" />
            ))}
          </div>
        ) : updates.length === 0 ? (
          <div className="px-6 py-16 text-center max-w-md mx-auto">
            <h3 className="text-base font-semibold text-slate-900">No careers checks recorded yet</h3>
            <p className="mt-2 text-sm text-slate-600">
              {hasCompanies
                ? 'Run a careers check to capture baseline fingerprints and detect future changes automatically.'
                : 'Discover startups first, then TechScout will monitor their careers pages daily.'}
            </p>
            {hasCompanies && (
              <button
                type="button"
                onClick={onCheckAll}
                className="mt-5 px-4 py-2 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors"
              >
                Run Careers Check Now
              </button>
            )}
          </div>
        ) : filtered.length === 0 ? (
          <div className="px-6 py-12 text-center text-sm text-slate-600">
            No log entries match this filter.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[760px]">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-medium text-slate-600">
                  <th className="py-2.5 px-4">Checked (UTC)</th>
                  <th className="py-2.5 px-4">Company</th>
                  <th className="py-2.5 px-4">Change</th>
                  <th className="py-2.5 px-4 text-right">Roles</th>
                  <th className="py-2.5 px-4">Summary &amp; Sample Roles</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filtered.map((evt) => {
                  const delta =
                    typeof evt.previousRolesCount === 'number'
                      ? evt.rolesCount - evt.previousRolesCount
                      : null;
                  return (
                    <tr key={evt.id} className="hover:bg-slate-50/60">
                      <td className="py-2.5 px-4 font-mono text-xs text-slate-500 tabular-nums whitespace-nowrap align-top">
                        {evt.checkedAt.replace('T', ' ').slice(0, 16)}
                      </td>
                      <td className="py-2.5 px-4 align-top whitespace-nowrap">
                        <a
                          href={evt.careersUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-medium text-slate-900 hover:text-blue-700 inline-flex items-center gap-1"
                        >
                          {evt.companyName}
                          <ArrowUpRight className="w-3 h-3 text-slate-400" />
                        </a>
                        {evt.httpStatus && (
                          <div className="text-xs font-mono text-slate-400 mt-0.5 tabular-nums">
                            HTTP {evt.httpStatus}
                          </div>
                        )}
                      </td>
                      <td className={`py-2.5 px-4 text-xs align-top whitespace-nowrap ${changeTypeColor(evt.changeType)}`}>
                        {evt.changeType}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono text-xs text-slate-800 tabular-nums whitespace-nowrap align-top">
                        <span>{evt.rolesCount}</span>
                        {delta !== null && delta !== 0 && (
                          <span className={`ml-1.5 ${delta > 0 ? 'text-emerald-700' : 'text-red-600'}`}>
                            ({delta > 0 ? `+${delta}` : delta})
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-4 align-top text-xs text-slate-600">
                        <div className="text-slate-800">{evt.summary}</div>
                        {evt.sampleRoles && evt.sampleRoles.length > 0 && (
                          <div className="text-slate-500 mt-0.5 truncate max-w-lg">
                            {evt.sampleRoles.slice(0, 3).join(' · ')}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
