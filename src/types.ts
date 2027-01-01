export type CareersStatus =
  | 'Pending'
  | 'Active'
  | 'Updated'
  | 'No Change'
  | 'No Careers Page'
  | 'Blocked'
  | 'Error';

export type ChangeType =
  | 'Baseline'
  | 'Updated'
  | 'Unchanged'
  | 'Missing'
  | 'Blocked'
  | 'Error';

export interface CompanyRecord {
  id: string;
  companyName: string;
  domain: string;
  website: string;
  careersUrl: string;
  sector: string;
  stage: string;
  location: string;
  techFocus: string;
  status: CareersStatus;
  httpStatus?: number;
  contentHash?: string;
  detectedRolesCount: number;
  sampleRoles: string[];
  changeSummary: string;
  lastCheckedAt?: string;
  previousCheckedAt?: string;
  addedAt: string;
  sourceUrl?: string;
  checkMethod?: 'direct' | 'ats' | 'search';
  hasVerifiedCareersPage?: boolean;
}

export interface CareersUpdateEvent {
  id: string;
  companyId: string;
  companyName: string;
  careersUrl: string;
  checkedAt: string;
  changeType: ChangeType;
  rolesCount: number;
  previousRolesCount?: number;
  sampleRoles: string[];
  summary: string;
  httpStatus?: number;
}

export interface AutomationConfig {
  enabled: boolean;
  dailyTimeUtc: string;
  autoDiscoverEnabled: boolean;
  discoverySectors: string[];
  discoveryRegion: string;
  batchSize: number;
  spreadsheetId?: string;
  spreadsheetTitle?: string;
  companiesSheetName?: string;
  updatesSheetName?: string;
  lastRunAt?: string;
  lastRunStatus?: 'Success' | 'Partial' | 'Error';
  lastRunSummary?: string;
  lastSheetsSyncAt?: string;
  nextRunAt?: string;
}

export interface AutomationRunLog {
  id: string;
  startedAt: string;
  completedAt: string;
  trigger: 'manual' | 'daily_schedule';
  companiesDiscovered: number;
  careersChecked: number;
  changesDetected: number;
  errors: number;
  summary: string;
}

export interface TrackerState {
  companies: CompanyRecord[];
  updates: CareersUpdateEvent[];
  config: AutomationConfig;
  runs: AutomationRunLog[];
}

export interface DiscoveryResult {
  added: CompanyRecord[];
  duplicatesSkipped: number;
  skippedNoCareers?: number;
  totalCompanies: number;
  sources: Array<{ url: string; title?: string }>;
  rawCount: number;
  availableCount?: number;
  sourceLabel?: string;
}

export interface CheckBatchResult {
  checked: number;
  updated: number;
  errors: number;
  blocked: number;
  events: CareersUpdateEvent[];
  companies: CompanyRecord[];
}

export const TECH_SECTORS = [
  'AI & Machine Learning',
  'Developer Tools & Infra',
  'Cloud & SaaS',
  'FinTech & Payments',
  'Cybersecurity',
  'Data & Analytics',
  'Robotics & Autonomous Systems',
  'Biotech & HealthTech',
  'Climate & CleanTech',
  'Web3 & Cryptography',
  'Hardware & Semiconductors',
  'E-Commerce & Marketplaces',
] as const;

export const REGIONS = [
  'Global',
  'United States',
  'India',
  'Europe',
  'United Kingdom',
  'Southeast Asia',
  'Canada',
  'Remote-first',
] as const;
