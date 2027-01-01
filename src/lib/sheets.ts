import type { CareersUpdateEvent, CompanyRecord } from '../types';

export interface SheetTabMeta {
  sheetId: number;
  title: string;
  index: number;
}

export interface SpreadsheetMeta {
  spreadsheetId: string;
  title: string;
  url: string;
  sheets: SheetTabMeta[];
}

export function extractSpreadsheetId(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  const urlMatch = /\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/.exec(trimmed);
  if (urlMatch) return urlMatch[1];
  if (/^[a-zA-Z0-9-_]{20,}$/.test(trimmed)) return trimmed;
  return null;
}

function escapeSheetTitleForRange(title: string): string {
  const escaped = title.replace(/'/g, "''");
  return `'${escaped}'`;
}

async function sheetsFetch(url: string, accessToken: string, options: RequestInit = {}) {
  const resp = await fetch(url, {
    ...options,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });
  if (resp.status === 401) {
    const err = new Error('Google session expired. Please sign in again.');
    (err as any).status = 401;
    throw err;
  }
  const text = await resp.text();
  let json: any = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  if (!resp.ok) {
    const msg = json?.error?.message || `Google Sheets error (${resp.status})`;
    const err = new Error(msg);
    (err as any).status = resp.status;
    throw err;
  }
  return json;
}

export async function getSpreadsheetMetadata(
  spreadsheetId: string,
  accessToken: string
): Promise<SpreadsheetMeta> {
  const data = await sheetsFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}?fields=spreadsheetId,properties.title,sheets.properties(sheetId,title,index)`,
    accessToken
  );
  const sheets: SheetTabMeta[] = (data.sheets ?? []).map((s: any) => ({
    sheetId: s.properties.sheetId,
    title: s.properties.title,
    index: s.properties.index,
  }));
  return {
    spreadsheetId: data.spreadsheetId,
    title: data.properties?.title || 'Untitled Spreadsheet',
    url: `https://docs.google.com/spreadsheets/d/${data.spreadsheetId}/edit`,
    sheets,
  };
}

export function buildCompanyRows(companies: CompanyRecord[]): (string | number)[][] {
  const header = [
    'Company Name',
    'Website',
    'Careers URL',
    'Sector',
    'Stage',
    'HQ Location',
    'Tech Focus',
    'Careers Status',
    'Detected Roles',
    'Sample Open Roles',
    'Change Summary',
    'Last Checked (UTC)',
    'Added Date (UTC)',
    'Domain',
    'Source URL',
  ];
  const rows = companies.map((c) => [
    c.companyName,
    c.website,
    c.careersUrl,
    c.sector,
    c.stage,
    c.location,
    c.techFocus,
    c.status,
    c.detectedRolesCount || 0,
    (c.sampleRoles || []).join('; '),
    c.changeSummary || '',
    c.lastCheckedAt ? c.lastCheckedAt.replace('T', ' ').slice(0, 16) : '',
    c.addedAt ? c.addedAt.replace('T', ' ').slice(0, 16) : '',
    c.domain,
    c.sourceUrl || '',
  ]);
  return [header, ...rows];
}

export function buildUpdateRows(updates: CareersUpdateEvent[]): (string | number)[][] {
  const header = [
    'Checked At (UTC)',
    'Company',
    'Careers URL',
    'Change Type',
    'Roles Count',
    'Previous Count',
    'Sample Roles',
    'Summary',
    'HTTP Status',
  ];
  const rows = updates.map((u) => [
    u.checkedAt ? u.checkedAt.replace('T', ' ').slice(0, 16) : '',
    u.companyName,
    u.careersUrl,
    u.changeType,
    u.rolesCount,
    u.previousRolesCount ?? '',
    (u.sampleRoles || []).join('; '),
    u.summary,
    u.httpStatus ?? '',
  ]);
  return [header, ...rows];
}

export async function createTrackerSpreadsheet(
  accessToken: string,
  title: string,
  companies: CompanyRecord[],
  updates: CareersUpdateEvent[]
): Promise<{
  meta: SpreadsheetMeta;
  companiesSheetName: string;
  updatesSheetName: string;
}> {
  const companiesSheetName = 'Companies';
  const updatesSheetName = 'Careers Updates';

  const created = await sheetsFetch('https://sheets.googleapis.com/v4/spreadsheets', accessToken, {
    method: 'POST',
    body: JSON.stringify({
      properties: { title },
      sheets: [
        {
          properties: {
            title: companiesSheetName,
            gridProperties: { frozenRowCount: 1, rowCount: Math.max(100, companies.length + 20), columnCount: 16 },
          },
        },
        {
          properties: {
            title: updatesSheetName,
            gridProperties: { frozenRowCount: 1, rowCount: Math.max(100, updates.length + 20), columnCount: 10 },
          },
        },
      ],
    }),
  });

  const meta: SpreadsheetMeta = {
    spreadsheetId: created.spreadsheetId,
    title: created.properties?.title || title,
    url: `https://docs.google.com/spreadsheets/d/${created.spreadsheetId}/edit`,
    sheets: (created.sheets ?? []).map((s: any) => ({
      sheetId: s.properties.sheetId,
      title: s.properties.title,
      index: s.properties.index,
    })),
  };

  await writeTrackerDataToSpreadsheet(accessToken, meta, companiesSheetName, updatesSheetName, companies, updates);
  await formatHeaderRows(accessToken, meta);

  return { meta, companiesSheetName, updatesSheetName };
}

async function formatHeaderRows(accessToken: string, meta: SpreadsheetMeta): Promise<void> {
  const requests = meta.sheets.map((sheet) => ({
    repeatCell: {
      range: {
        sheetId: sheet.sheetId,
        startRowIndex: 0,
        endRowIndex: 1,
      },
      cell: {
        userEnteredFormat: {
          backgroundColor: { red: 0.06, green: 0.09, blue: 0.16 },
          textFormat: {
            bold: true,
            foregroundColor: { red: 1, green: 1, blue: 1 },
          },
        },
      },
      fields: 'userEnteredFormat(backgroundColor,textFormat)',
    },
  }));

  if (requests.length > 0) {
    await sheetsFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(meta.spreadsheetId)}:batchUpdate`,
      accessToken,
      {
        method: 'POST',
        body: JSON.stringify({ requests }),
      }
    );
  }
}

export async function writeTrackerDataToSpreadsheet(
  accessToken: string,
  meta: SpreadsheetMeta,
  companiesSheetName: string,
  updatesSheetName: string | undefined,
  companies: CompanyRecord[],
  updates: CareersUpdateEvent[]
): Promise<void> {
  const existingTitles = new Set(meta.sheets.map((s) => s.title));
  const addSheetRequests: any[] = [];

  if (!existingTitles.has(companiesSheetName)) {
    addSheetRequests.push({ addSheet: { properties: { title: companiesSheetName } } });
  }
  if (updatesSheetName && !existingTitles.has(updatesSheetName)) {
    addSheetRequests.push({ addSheet: { properties: { title: updatesSheetName } } });
  }

  if (addSheetRequests.length > 0) {
    await sheetsFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(meta.spreadsheetId)}:batchUpdate`,
      accessToken,
      {
        method: 'POST',
        body: JSON.stringify({ requests: addSheetRequests }),
      }
    );
  }

  const companyRange = `${escapeSheetTitleForRange(companiesSheetName)}!A1:O`;
  await sheetsFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(meta.spreadsheetId)}/values/${encodeURIComponent(companyRange)}:clear`,
    accessToken,
    { method: 'POST' }
  );

  const dataPayload: Array<{ range: string; values: (string | number)[][] }> = [
    {
      range: `${escapeSheetTitleForRange(companiesSheetName)}!A1`,
      values: buildCompanyRows(companies),
    },
  ];

  if (updatesSheetName) {
    const updateRange = `${escapeSheetTitleForRange(updatesSheetName)}!A1:I`;
    await sheetsFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(meta.spreadsheetId)}/values/${encodeURIComponent(updateRange)}:clear`,
      accessToken,
      { method: 'POST' }
    );
    dataPayload.push({
      range: `${escapeSheetTitleForRange(updatesSheetName)}!A1`,
      values: buildUpdateRows(updates),
    });
  }

  await sheetsFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(meta.spreadsheetId)}/values:batchUpdate`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        valueInputOption: 'USER_ENTERED',
        data: dataPayload,
      }),
    }
  );
}

export async function readCompaniesFromSheet(
  accessToken: string,
  spreadsheetId: string,
  sheetName: string
): Promise<
  Array<{
    companyName: string;
    website: string;
    careersUrl: string;
    sector: string;
    stage: string;
    location: string;
    techFocus: string;
  }>
> {
  const range = `${escapeSheetTitleForRange(sheetName)}!A1:H500`;
  const data = await sheetsFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(range)}`,
    accessToken
  );
  const values: string[][] = Array.isArray(data.values) ? data.values : [];
  if (values.length < 2) return [];

  const header = values[0].map((h) => String(h || '').toLowerCase().trim());
  const findCol = (patterns: RegExp[], fallback: number) => {
    const idx = header.findIndex((h) => patterns.some((p) => p.test(h)));
    return idx >= 0 ? idx : fallback;
  };

  const nameIdx = findCol([/company/, /^name$/], 0);
  const webIdx = findCol([/website/, /^url$/, /site/], 1);
  const careersIdx = findCol([/career/, /job/], 2);
  const sectorIdx = findCol([/sector/, /category/, /industry/], 3);
  const stageIdx = findCol([/stage/, /funding/], 4);
  const locIdx = findCol([/location/, /hq/, /city/, /country/], 5);
  const focusIdx = findCol([/focus/, /tech/, /description/], 6);

  return values
    .slice(1)
    .map((row) => ({
      companyName: String(row[nameIdx] || '').trim(),
      website: String(row[webIdx] || '').trim(),
      careersUrl: String(row[careersIdx] || '').trim(),
      sector: String(row[sectorIdx] || '').trim(),
      stage: String(row[stageIdx] || '').trim(),
      location: String(row[locIdx] || '').trim(),
      techFocus: String(row[focusIdx] || '').trim(),
    }))
    .filter((r) => r.companyName && r.website);
}

export function generateAppsScriptSnippet(spreadsheetId?: string): string {
  const idLiteral = spreadsheetId || 'YOUR_SPREADSHEET_ID';
  return `// Optional: Paste into Extensions > Apps Script inside your Google Sheet
// Then add a Time-driven trigger (Day timer) for daily automated careers checks.
function checkTrackedCareersDaily() {
  var ss = SpreadsheetApp.openById('${idLiteral}');
  var sheet = ss.getSheetByName('Companies');
  if (!sheet) return;
  var values = sheet.getDataRange().getValues();
  if (values.length < 2) return;

  var updatesSheet = ss.getSheetByName('Careers Updates') || ss.insertSheet('Careers Updates');
  var now = new Date().toISOString().replace('T', ' ').slice(0, 16);

  for (var i = 1; i < values.length; i++) {
    var company = values[i][0];
    var careersUrl = values[i][2];
    if (!careersUrl) continue;
    try {
      var res = UrlFetchApp.fetch(careersUrl, { muteHttpExceptions: true, followRedirects: true });
      var code = res.getResponseCode();
      var status = (code >= 200 && code < 300) ? 'Active' : (code === 403 ? 'Blocked' : 'Error');
      sheet.getRange(i + 1, 8).setValue(status);
      sheet.getRange(i + 1, 11).setValue('Daily ping HTTP ' + code);
      sheet.getRange(i + 1, 12).setValue(now);
      updatesSheet.appendRow([now, company, careersUrl, status, '', '', '', 'HTTP ' + code, code]);
    } catch (e) {
      sheet.getRange(i + 1, 8).setValue('Error');
      sheet.getRange(i + 1, 11).setValue(String(e).slice(0, 120));
      sheet.getRange(i + 1, 12).setValue(now);
    }
  }
}`;
}
