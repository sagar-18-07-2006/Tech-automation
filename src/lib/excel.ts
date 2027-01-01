import * as XLSX from 'xlsx';
import type { AutomationConfig, CareersUpdateEvent, CompanyRecord } from '../types';
import { buildCompanyRows, buildUpdateRows } from './sheets';

export function exportToExcel(
  companies: CompanyRecord[],
  updates: CareersUpdateEvent[],
  config: AutomationConfig
): void {
  const wb = XLSX.utils.book_new();

  // Sheet 1: Companies
  const companyData = buildCompanyRows(companies);
  const wsCompanies = XLSX.utils.aoa_to_sheet(companyData);
  wsCompanies['!cols'] = [
    { wch: 24 }, // Name
    { wch: 30 }, // Website
    { wch: 36 }, // Careers URL
    { wch: 24 }, // Sector
    { wch: 14 }, // Stage
    { wch: 20 }, // Location
    { wch: 44 }, // Tech Focus
    { wch: 14 }, // Status
    { wch: 14 }, // Detected Roles
    { wch: 40 }, // Sample Roles
    { wch: 36 }, // Change Summary
    { wch: 18 }, // Last Checked
    { wch: 18 }, // Added Date
    { wch: 22 }, // Domain
    { wch: 32 }, // Source URL
  ];
  XLSX.utils.book_append_sheet(wb, wsCompanies, 'Companies');

  // Sheet 2: Careers Updates
  const updateData = buildUpdateRows(updates);
  const wsUpdates = XLSX.utils.aoa_to_sheet(updateData);
  wsUpdates['!cols'] = [
    { wch: 18 },
    { wch: 24 },
    { wch: 36 },
    { wch: 14 },
    { wch: 12 },
    { wch: 14 },
    { wch: 40 },
    { wch: 40 },
    { wch: 12 },
  ];
  XLSX.utils.book_append_sheet(wb, wsUpdates, 'Careers Updates');

  // Sheet 3: Summary
  const sectorCounts = new Map<string, number>();
  for (const c of companies) {
    sectorCounts.set(c.sector, (sectorCounts.get(c.sector) || 0) + 1);
  }
  const summaryRows: (string | number)[][] = [
    ['TechScout Export Summary'],
    ['Generated At (UTC)', new Date().toISOString().replace('T', ' ').slice(0, 16)],
    ['Total Companies Tracked', companies.length],
    ['Total Careers Updates Logged', updates.length],
    ['Companies Updated Recently', companies.filter((c) => c.status === 'Updated').length],
    ['Active Careers Pages', companies.filter((c) => c.status === 'Active' || c.status === 'Updated' || c.status === 'No Change').length],
    ['Total Detected Open Roles', companies.reduce((sum, c) => sum + (c.detectedRolesCount || 0), 0)],
    ['Daily Automation Enabled', config.enabled ? 'Yes' : 'No'],
    ['Daily Run Time (UTC)', config.dailyTimeUtc],
    ['Linked Google Sheet ID', config.spreadsheetId || 'Not linked'],
    [],
    ['Sector Breakdown', 'Companies'],
    ...Array.from(sectorCounts.entries()).sort((a, b) => b[1] - a[1]),
  ];
  const wsSummary = XLSX.utils.aoa_to_sheet(summaryRows);
  wsSummary['!cols'] = [{ wch: 32 }, { wch: 28 }];
  XLSX.utils.book_append_sheet(wb, wsSummary, 'Summary');

  const dateStamp = new Date().toISOString().slice(0, 10);
  XLSX.writeFile(wb, `techscout-startups-${dateStamp}.xlsx`);
}

export function exportToCsv(companies: CompanyRecord[]): void {
  const rows = buildCompanyRows(companies);
  const ws = XLSX.utils.aoa_to_sheet(rows);
  const csv = XLSX.utils.sheet_to_csv(ws);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `techscout-startups-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
