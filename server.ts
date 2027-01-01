import 'dotenv/config';
import express, { type Request, type Response, type NextFunction } from 'express';
import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import fs from 'node:fs/promises';
import path from 'node:path';
import net from 'node:net';
import { fileURLToPath } from 'node:url';
import type {
  AutomationConfig,
  AutomationRunLog,
  CareersStatus,
  CareersUpdateEvent,
  CompanyRecord,
  TrackerState,
} from './src/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';
const DATA_DIR = path.resolve(__dirname, 'data', 'users');

interface AuthenticatedUser {
  userKey: string;
  email: string;
  name?: string;
}

interface AuthedRequest extends Request {
  user?: AuthenticatedUser;
}

const tokenCache = new Map<string, { user: AuthenticatedUser; expiresAt: number }>();
const activeJobs = new Set<string>();

interface YcCompanyRaw {
  id: number;
  name: string;
  slug: string;
  website?: string;
  all_locations?: string;
  one_liner?: string;
  long_description?: string;
  team_size?: number;
  industry?: string;
  subindustry?: string;
  tags?: string[];
  top_company?: boolean;
  isHiring?: boolean;
  batch?: string;
  status?: string;
  industries?: string[];
  regions?: string[];
  stage?: string;
  url?: string;
}

const ycCache: {
  all: { data: YcCompanyRaw[]; expiresAt: number } | null;
  hiring: { data: YcCompanyRaw[]; expiresAt: number } | null;
} = { all: null, hiring: null };

async function getYcDirectory(hiringOnly: boolean): Promise<YcCompanyRaw[]> {
  const key = hiringOnly ? 'hiring' : 'all';
  const cached = ycCache[key];
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }
  const url = hiringOnly
    ? 'https://yc-oss.github.io/api/companies/hiring.json'
    : 'https://yc-oss.github.io/api/companies/all.json';

  const resp = await fetch(url, {
    headers: { 'User-Agent': 'TechScout/1.0' },
    signal: AbortSignal.timeout(15000),
  });
  if (!resp.ok) {
    throw new Error(`Startup directory returned HTTP ${resp.status}. Please try again.`);
  }
  const json = (await resp.json()) as YcCompanyRaw[];
  const list = Array.isArray(json)
    ? json.filter((c) => c && c.name && c.website && c.status !== 'Inactive')
    : [];
  ycCache[key] = { data: list, expiresAt: Date.now() + 6 * 60 * 60 * 1000 };
  return list;
}

function normalizeCompanyName(name: string): string {
  return name
    .toLowerCase()
    .replace(/\b(inc|incorporated|llc|ltd|limited|corp|corporation|co|gmbh|pty|plc|labs)\b\.?/g, '')
    .replace(/[^a-z0-9]/g, '')
    .trim();
}

function matchesTechSector(c: YcCompanyRaw, sector: string): boolean {
  if (!sector || sector === 'All Sectors') return true;
  const hay = [
    c.industry || '',
    c.subindustry || '',
    ...(c.industries || []),
    ...(c.tags || []),
    c.one_liner || '',
    c.long_description || '',
  ]
    .join(' ')
    .toLowerCase();

  const rules: Record<string, RegExp> = {
    'AI & Machine Learning': /\b(ai|artificial intelligence|machine learning|ml|llm|generative|deep learning|neural|nlp|computer vision|gpt|agent)\b/,
    'Developer Tools & Infra': /\b(developer tools|devtools|infrastructure|api|sdk|database|ci\/cd|observability|open source|devops|compiler|runtime|git|testing)\b/,
    'Cloud & SaaS': /\b(b2b|saas|cloud|enterprise|workflow|productivity|software|automation|collaboration|platform)\b/,
    'FinTech & Payments': /\b(fintech|payments|banking|finance|billing|accounting|lending|treasury|insurance|payroll|credit)\b/,
    'Cybersecurity': /\b(security|cybersecurity|infosec|encryption|auth|identity|compliance|fraud|zero trust|vulnerability)\b/,
    'Data & Analytics': /\b(data|analytics|warehouse|etl|bi|business intelligence|sql|metrics|pipeline|streaming|vector)\b/,
    'Robotics & Autonomous Systems': /\b(robotics|robot|autonomous|drone|self-driving|lidar|industrial automation|warehouse)\b/,
    'Biotech & HealthTech': /\b(biotech|healthtech|healthcare|medical|genomics|therapeutics|diagnostics|clinical|bio|pharma|drug)\b/,
    'Climate & CleanTech': /\b(climate|cleantech|energy|solar|battery|carbon|sustainability|grid|ev|electric vehicle|green)\b/,
    'Web3 & Cryptography': /\b(web3|crypto|blockchain|defi|cryptography|zero[- ]knowledge|zk|solana|ethereum)\b/,
    'Hardware & Semiconductors': /\b(hardware|semiconductor|chip|silicon|fpga|electronics|manufacturing|iot|sensor|quantum)\b/,
    'E-Commerce & Marketplaces': /\b(e-?commerce|marketplace|retail|commerce|logistics|supply chain|fulfillment|shopify|checkout)\b/,
  };

  const re = rules[sector];
  return re ? re.test(hay) : hay.includes(sector.toLowerCase());
}

function matchesRegion(c: YcCompanyRaw, region: string): boolean {
  if (!region || region === 'Global') return true;
  const regionsJoined = (c.regions || []).join(' ').toLowerCase();
  const loc = (c.all_locations || '').toLowerCase();
  const combined = `${regionsJoined} ${loc}`;

  switch (region) {
    case 'United States':
      return /united states|usa|\bus\b|san francisco|new york|austin|seattle|boston|los angeles|chicago|ca,|ny,|tx,|wa,|ma,/.test(combined);
    case 'India':
      return /india|bengaluru|bangalore|mumbai|delhi|hyderabad|pune|chennai|gurgaon|gurugram|noida/.test(combined);
    case 'Europe':
      return /europe|germany|france|netherlands|spain|sweden|switzerland|ireland|poland|berlin|paris|london|amsterdam|stockholm|zurich|munich/.test(combined);
    case 'United Kingdom':
      return /united kingdom|\buk\b|england|london|cambridge|oxford|edinburgh|manchester/.test(combined);
    case 'Southeast Asia':
      return /southeast asia|singapore|indonesia|vietnam|thailand|philippines|malaysia|jakarta|ho chi minh|bangkok/.test(combined);
    case 'Canada':
      return /canada|toronto|vancouver|montreal|waterloo|ottawa/.test(combined);
    case 'Remote-first':
      return /remote/.test(combined);
    default:
      return combined.includes(region.toLowerCase());
  }
}

function matchesStage(c: YcCompanyRaw, stage: string): boolean {
  if (!stage || stage === 'Any') return true;
  const s = (c.stage || '').toLowerCase();
  const size = c.team_size || 0;
  const batchYearMatch = /20(\d{2})/.exec(c.batch || '');
  const batchYear = batchYearMatch ? Number(`20${batchYearMatch[1]}`) : 0;

  switch (stage) {
    case 'Seed':
      return s === 'early' && (size <= 25 || batchYear >= 2023);
    case 'Series A':
      return s === 'early' && size > 15 && size <= 75;
    case 'Series B':
      return s === 'growth' && size <= 200;
    case 'Series C+':
    case 'Growth':
      return s === 'growth' || size >= 150;
    case 'Public Tech':
      return (c.status || '').toLowerCase() === 'public';
    default:
      return true;
  }
}

function mapYcToSector(c: YcCompanyRaw, requestedSector: string): string {
  if (requestedSector && requestedSector !== 'All Sectors') return requestedSector;
  const sub = c.subindustry || '';
  if (sub.includes('->')) return sub.split('->')[1].trim();
  return c.industry || 'Technology';
}

function discoverFromYcDirectory(
  directory: YcCompanyRaw[],
  params: {
    query?: string;
    sector: string;
    region: string;
    stage?: string;
    count: number;
    existingDomains: Set<string>;
    existingNames: Set<string>;
  }
): {
  candidates: Array<{
    companyName: string;
    website: string;
    careersUrl: string;
    sector: string;
    stage: string;
    location: string;
    techFocus: string;
    sourceUrl?: string;
  }>;
  availableCount: number;
  duplicatesSkipped: number;
} {
  const tokens = (params.query || '')
    .toLowerCase()
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);

  let matched: YcCompanyRaw[] = [];
  for (const c of directory) {
    if (!matchesTechSector(c, params.sector)) continue;
    if (!matchesRegion(c, params.region)) continue;
    if (!matchesStage(c, params.stage || 'Any')) continue;
    if (tokens.length > 0) {
      const hay = [
        c.name,
        c.one_liner || '',
        c.long_description || '',
        c.all_locations || '',
        c.batch || '',
        c.industry || '',
        c.subindustry || '',
        ...(c.tags || []),
      ]
        .join(' ')
        .toLowerCase();
      if (!tokens.every((tok) => hay.includes(tok))) continue;
    }
    matched.push(c);
  }

  // Prioritize hiring startups, then newer/larger technical teams deterministically
  matched.sort((a, b) => {
    const hDiff = (b.isHiring ? 1 : 0) - (a.isHiring ? 1 : 0);
    if (hDiff !== 0) return hDiff;
    const tDiff = (b.top_company ? 1 : 0) - (a.top_company ? 1 : 0);
    if (tDiff !== 0) return tDiff;
    return (b.team_size || 0) - (a.team_size || 0);
  });

  const seenBatchDomains = new Set<string>();
  const seenBatchNames = new Set<string>();
  const candidates: Array<{
    companyName: string;
    website: string;
    careersUrl: string;
    sector: string;
    stage: string;
    location: string;
    techFocus: string;
    sourceUrl?: string;
  }> = [];
  let duplicatesSkipped = 0;
  let availableCount = 0;

  for (const c of matched) {
    const website = normalizeUrl(c.website || '');
    if (!website) continue;
    const domain = extractDomain(website);
    const normName = normalizeCompanyName(c.name);
    if (!domain || !normName) continue;

    if (
      params.existingDomains.has(domain) ||
      params.existingNames.has(normName) ||
      seenBatchDomains.has(domain) ||
      seenBatchNames.has(normName)
    ) {
      duplicatesSkipped++;
      continue;
    }

    availableCount++;
    if (candidates.length >= params.count) continue;

    seenBatchDomains.add(domain);
    seenBatchNames.add(normName);

    const ycProfileUrl = c.url || (c.slug ? `https://www.ycombinator.com/companies/${c.slug}` : undefined);
    const careersUrl = c.slug
      ? `https://www.ycombinator.com/companies/${c.slug}/jobs`
      : `${website.replace(/\/$/, '')}/careers`;

    const techFocus = (c.one_liner || c.long_description || 'Technical startup building software products.')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 180);

    const stageLabel =
      (c.status || '').toLowerCase() === 'public'
        ? 'Public Tech'
        : c.stage && c.stage !== 'Unspecified'
          ? c.stage === 'Early'
            ? c.batch || 'Early Stage'
            : c.stage
          : c.batch || 'Startup';

    candidates.push({
      companyName: c.name.trim().slice(0, 120),
      website,
      careersUrl,
      sector: mapYcToSector(c, params.sector),
      stage: stageLabel.slice(0, 40),
      location: (c.all_locations || params.region || 'Global').trim().slice(0, 80),
      techFocus,
      sourceUrl: ycProfileUrl,
    });
  }

  return { candidates, availableCount, duplicatesSkipped };
}

function sha256(input: string): string {
  return crypto.createHash('sha256').update(input).digest('hex');
}

function defaultConfig(): AutomationConfig {
  return {
    enabled: true,
    dailyTimeUtc: '09:00',
    autoDiscoverEnabled: true,
    discoverySectors: ['AI & Machine Learning', 'Developer Tools & Infra', 'Cloud & SaaS'],
    discoveryRegion: 'Global',
    batchSize: 12,
    nextRunAt: computeNextRunAt('09:00'),
  };
}

function defaultState(): TrackerState {
  return {
    companies: [],
    updates: [],
    config: defaultConfig(),
    runs: [],
  };
}

function computeNextRunAt(dailyTimeUtc: string, now = new Date()): string {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(dailyTimeUtc || '09:00');
  const hh = match ? Number(match[1]) : 9;
  const mm = match ? Number(match[2]) : 0;
  const next = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), hh, mm, 0, 0));
  if (next.getTime() <= now.getTime()) {
    next.setUTCDate(next.getUTCDate() + 1);
  }
  return next.toISOString();
}

function getUserFilePath(userKey: string): string {
  if (!/^[a-f0-9]{64}$/.test(userKey)) {
    throw new Error('Invalid user key');
  }
  return path.join(DATA_DIR, `${userKey}.json`);
}

async function ensureDataDir(): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true });
}

async function loadState(userKey: string): Promise<TrackerState> {
  await ensureDataDir();
  const filePath = getUserFilePath(userKey);
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    const parsed = JSON.parse(raw) as Partial<TrackerState>;
    const config: AutomationConfig = {
      ...defaultConfig(),
      ...(parsed.config ?? {}),
    };
    config.nextRunAt = computeNextRunAt(config.dailyTimeUtc);
    return {
      companies: Array.isArray(parsed.companies) ? parsed.companies : [],
      updates: Array.isArray(parsed.updates) ? parsed.updates : [],
      config,
      runs: Array.isArray(parsed.runs) ? parsed.runs : [],
    };
  } catch (err: any) {
    if (err?.code === 'ENOENT') {
      return defaultState();
    }
    throw err;
  }
}

async function saveState(userKey: string, state: TrackerState): Promise<void> {
  await ensureDataDir();
  const filePath = getUserFilePath(userKey);
  const tmpPath = `${filePath}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  state.config.nextRunAt = computeNextRunAt(state.config.dailyTimeUtc);
  // Keep updates & runs bounded so file stays lean while supporting 100+ tracked companies
  if (state.updates.length > 1500) {
    state.updates = state.updates.slice(0, 1500);
  }
  if (state.runs.length > 100) {
    state.runs = state.runs.slice(0, 100);
  }
  await fs.writeFile(tmpPath, JSON.stringify(state, null, 2), 'utf8');
  await fs.rename(tmpPath, filePath);
}

async function verifyBearerToken(req: AuthedRequest, res: Response, next: NextFunction): Promise<void> {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Missing Google sign-in token. Please sign in again.' });
    return;
  }
  const token = authHeader.slice(7).trim();
  if (!token || token.length < 20) {
    res.status(401).json({ error: 'Invalid sign-in token. Please sign in again.' });
    return;
  }

  const tokenHash = sha256(token);
  const cached = tokenCache.get(tokenHash);
  if (cached && cached.expiresAt > Date.now()) {
    req.user = cached.user;
    next();
    return;
  }

  try {
    const resp = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(5000),
    });

    if (resp.status === 401 || resp.status === 403) {
      // Also accept tokeninfo check if userinfo scope isn't granted
      const infoResp = await fetch(
        `https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(token)}`,
        { signal: AbortSignal.timeout(5000) }
      );
      if (!infoResp.ok) {
        res.status(401).json({ error: 'Your Google session expired. Please sign in again.' });
        return;
      }
      const info = (await infoResp.json()) as { sub?: string; email?: string; aud?: string };
      const identity = info.sub || info.email;
      if (!identity) {
        res.status(401).json({ error: 'Unable to verify Google account.' });
        return;
      }
      const user: AuthenticatedUser = {
        userKey: sha256(identity),
        email: info.email || 'Google User',
      };
      tokenCache.set(tokenHash, { user, expiresAt: Date.now() + 5 * 60 * 1000 });
      req.user = user;
      next();
      return;
    }

    if (!resp.ok) {
      res.status(401).json({ error: 'Could not verify Google sign-in token.' });
      return;
    }

    const profile = (await resp.json()) as { sub?: string; email?: string; name?: string };
    const identity = profile.sub || profile.email;
    if (!identity) {
      res.status(401).json({ error: 'Missing account identifier from Google.' });
      return;
    }

    const user: AuthenticatedUser = {
      userKey: sha256(identity),
      email: profile.email || 'Google User',
      name: profile.name,
    };
    tokenCache.set(tokenHash, { user, expiresAt: Date.now() + 5 * 60 * 1000 });
    req.user = user;
    next();
  } catch (err) {
    console.error('Token verification failed:', err);
    res.status(401).json({ error: 'Unable to verify sign-in token right now.' });
  }
}

function normalizeUrl(raw: string): string | null {
  if (!raw || typeof raw !== 'string') return null;
  let trimmed = raw.trim();
  if (!trimmed) return null;
  if (!/^https?:\/\//i.test(trimmed)) {
    trimmed = `https://${trimmed}`;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    parsed.hash = '';
    return parsed.toString();
  } catch {
    return null;
  }
}

function extractDomain(rawUrl: string): string | null {
  const normalized = normalizeUrl(rawUrl);
  if (!normalized) return null;
  try {
    const host = new URL(normalized).hostname.toLowerCase();
    return host.replace(/^www\./, '');
  } catch {
    return null;
  }
}

function isPrivateIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    if (parts[0] === 10) return true;
    if (parts[0] === 127) return true;
    if (parts[0] === 0) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    if (parts[0] >= 224) return true;
    return false;
  }
  if (net.isIPv6(ip)) {
    const lower = ip.toLowerCase();
    if (lower === '::1' || lower === '::') return true;
    if (lower.startsWith('fc') || lower.startsWith('fd')) return true;
    if (lower.startsWith('fe80:')) return true;
    if (lower.startsWith('::ffff:')) {
      return isPrivateIp(lower.slice(7));
    }
    return false;
  }
  return true;
}

async function assertSafeExternalUrl(rawUrl: string): Promise<URL> {
  const normalized = normalizeUrl(rawUrl);
  if (!normalized) throw new Error('Invalid URL');
  const parsed = new URL(normalized);
  const host = parsed.hostname.toLowerCase();

  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal'
  ) {
    throw new Error('Blocked internal hostname');
  }

  if (net.isIP(host)) {
    if (isPrivateIp(host)) {
      throw new Error('Blocked private IP address');
    }
    return parsed;
  }

  const resolved = await dns.lookup(host, { all: true });
  if (resolved.length === 0) {
    throw new Error('Could not resolve hostname');
  }
  for (const entry of resolved) {
    if (isPrivateIp(entry.address)) {
      throw new Error('Hostname resolves to a private network address');
    }
  }
  return parsed;
}

async function safeFetchCareersHtml(
  initialUrl: string,
  timeoutMs = 7000
): Promise<{ status: number; html: string; finalUrl: string }> {
  let currentUrl = initialUrl;
  for (let hop = 0; hop < 4; hop++) {
    const parsed = await assertSafeExternalUrl(currentUrl);
    const resp = await fetch(parsed.toString(), {
      method: 'GET',
      redirect: 'manual',
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        Accept: 'text/html,application/xhtml+xml,application/json,text/plain;q=0.9,*/*;q=0.5',
      },
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (resp.status >= 300 && resp.status < 400) {
      const loc = resp.headers.get('location');
      if (!loc) return { status: resp.status, html: '', finalUrl: currentUrl };
      currentUrl = new URL(loc, parsed.toString()).toString();
      continue;
    }

    const contentType = resp.headers.get('content-type') || '';
    if (!resp.ok) {
      return { status: resp.status, html: '', finalUrl: parsed.toString() };
    }
    if (!/html|text|json|xml/i.test(contentType)) {
      return { status: resp.status, html: '', finalUrl: parsed.toString() };
    }

    const reader = resp.body?.getReader();
    if (!reader) {
      return { status: resp.status, html: '', finalUrl: parsed.toString() };
    }
    const chunks: Uint8Array[] = [];
    let totalBytes = 0;
    const MAX_BYTES = 1_500_000;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        totalBytes += value.byteLength;
        if (totalBytes > MAX_BYTES) {
          await reader.cancel();
          break;
        }
        chunks.push(value);
      }
    }
    const html = Buffer.concat(chunks.map((c) => Buffer.from(c))).toString('utf8');
    return { status: resp.status, html, finalUrl: parsed.toString() };
  }
  throw new Error('Too many redirects');
}

function decodeHtmlEntities(str: string): string {
  return str
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseCareersPageSignals(html: string, finalUrl = ''): {
  normalizedText: string;
  contentHash: string;
  detectedRolesCount: number;
  sampleRoles: string[];
  looksLikeSpaShell: boolean;
} {
  // Fast, exact parser for Y Combinator jobs pages (structured data-page JSON)
  if (/ycombinator\.com\/companies\/[^/]+\/jobs/i.test(finalUrl)) {
    const dpMatch = /data-page="([^"]+)"/.exec(html);
    if (dpMatch) {
      try {
        const decoded = dpMatch[1]
          .replace(/&quot;/g, '"')
          .replace(/&amp;/g, '&')
          .replace(/&#39;/g, "'")
          .replace(/&lt;/g, '<')
          .replace(/&gt;/g, '>');
        const parsed = JSON.parse(decoded);
        const postings: Array<{ id?: number; title?: string; location?: string }> =
          parsed?.props?.jobPostings || [];
        if (Array.isArray(postings)) {
          const titles = postings
            .map((p) => String(p?.title || '').trim())
            .filter(Boolean);
          const sortedSeed = postings
            .map((p) => `${p?.id ?? ''}:${p?.title ?? ''}:${p?.location ?? ''}`)
            .sort()
            .join('|');
          const contentHash = sha256(`YC:${postings.length}:${sortedSeed}`).slice(0, 16);
          return {
            normalizedText: titles.join(' · ').slice(0, 4000),
            contentHash,
            detectedRolesCount: postings.length,
            sampleRoles: titles.slice(0, 5),
            looksLikeSpaShell: false,
          };
        }
      } catch {
        // Fall through to generic HTML parser
      }
    }
  }

  // Remove scripts, styles, SVGs, comments
  const cleaned = html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<svg[\s\S]*?<\/svg>/gi, ' ');

  const roleRegex =
    /(software engineer|senior engineer|staff engineer|principal engineer|frontend|backend|full[- ]?stack|machine learning|ml engineer|ai engineer|data engineer|data scientist|devops|site reliability|sre|platform engineer|security engineer|systems engineer|product manager|product designer|solutions architect|research scientist|robotics|firmware|embedded|mobile engineer|ios engineer|android engineer|infrastructure engineer|cloud engineer|qa engineer|applied scientist)/i;

  const anchorRoles = new Set<string>();
  const anchorPattern = /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let match: RegExpExecArray | null;
  let jobHrefCount = 0;

  while ((match = anchorPattern.exec(cleaned)) !== null) {
    const href = (match[1] || '').toLowerCase();
    const rawLabel = match[2].replace(/<[^>]+>/g, ' ');
    const label = decodeHtmlEntities(rawLabel);

    const isJobHref =
      /(jobs?|careers?|positions?|openings?|roles?|greenhouse\.io|lever\.co|ashbyhq\.com|workdayjobs|smartrecruiters|breezy\.hr|rippling|bamboohr|jobvite)/i.test(
        href
      ) && !/^(mailto:|#|javascript:)/.test(href);

    if (isJobHref && label.length >= 4 && label.length <= 90) {
      if (roleRegex.test(label)) {
        anchorRoles.add(label);
        jobHrefCount++;
      } else if (
        !/^(apply|apply now|learn more|careers|jobs|view all|see all|home|about|contact|back|privacy|terms|sign in|login)$/i.test(
          label
        ) &&
        /\/(jobs?|positions?|openings?|roles?)\/[a-z0-9_-]{3,}/i.test(href)
      ) {
        anchorRoles.add(label);
        jobHrefCount++;
      }
    }
  }

  // Also scan headings/list items for role titles if links are wrapped oddly
  if (anchorRoles.size < 3) {
    const headingPattern = /<(h[2-4]|li|span|div)[^>]*>([^<]{6,80})<\/\1>/gi;
    while ((match = headingPattern.exec(cleaned)) !== null) {
      const text = decodeHtmlEntities(match[2]);
      if (roleRegex.test(text) && !/privacy|cookie|copyright|newsletter|subscribe|blog/i.test(text)) {
        anchorRoles.add(text);
        if (anchorRoles.size >= 30) break;
      }
    }
  }

  const textOnly = decodeHtmlEntities(cleaned.replace(/<[^>]+>/g, ' '));
  // Extract stable hash over detected roles + relevant career keywords + truncated normalized body
  const roleList = Array.from(anchorRoles).slice(0, 40).sort();
  const hashSeed =
    roleList.length > 0
      ? `ROLES:${roleList.join('|')}||LEN:${Math.round(textOnly.length / 500)}`
      : textOnly.slice(0, 12000).replace(/\d{1,2}:\d{2}(\s?[AP]M)?/gi, '');

  const contentHash = sha256(hashSeed).slice(0, 16);
  const looksLikeSpaShell = textOnly.length < 350 && anchorRoles.size === 0;

  return {
    normalizedText: textOnly.slice(0, 4000),
    contentHash,
    detectedRolesCount: Math.max(anchorRoles.size, jobHrefCount > 0 ? jobHrefCount : 0),
    sampleRoles: Array.from(anchorRoles).slice(0, 5),
    looksLikeSpaShell,
  };
}

const ATS_HOST_REGEX =
  /(ashbyhq\.com|greenhouse\.io|lever\.co|rippling\.com|workable\.com|breezy\.hr|bamboohr\.com|smartrecruiters\.com|gem\.com|dover\.com|jobvite\.com|icims\.com|myworkdayjobs\.com|recruitee\.com|personio\.|pinpointhq\.com|teamtailor\.com|wellfound\.com|jobs\.polymer\.co|apply\.workable\.com|careers\.page)/i;

function isYcJobsUrl(url: string): boolean {
  return /ycombinator\.com\/companies\/[^/]+\/jobs/i.test(url || '');
}

function isOfficialCareersUrl(careersUrl: string, companyDomain: string): boolean {
  if (!careersUrl || isYcJobsUrl(careersUrl)) return false;
  try {
    const parsed = new URL(careersUrl);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
    const domain = companyDomain.toLowerCase().replace(/^www\./, '');
    if (ATS_HOST_REGEX.test(host)) return true;
    if (host === domain || host.endsWith(`.${domain}`)) return true;
    return false;
  } catch {
    return false;
  }
}

function looksLikeSoft404(html: string): boolean {
  const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  const title = titleMatch ? titleMatch[1].replace(/\s+/g, ' ').trim().toLowerCase() : '';
  if (/(^404\b|\bnot found\b|page not found|error 404|doesn't exist)/.test(title)) {
    return true;
  }
  return false;
}

async function tryFetchAtsJobs(careersUrl: string): Promise<{
  detectedRolesCount: number;
  sampleRoles: string[];
  contentHash: string;
} | null> {
  try {
    // Ashby: https://jobs.ashbyhq.com/<slug>
    const ashbyMatch = /jobs\.ashbyhq\.com\/([^/?#]+)/i.exec(careersUrl);
    if (ashbyMatch) {
      const slug = ashbyMatch[1];
      const resp = await fetch(
        `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(slug)}`,
        { signal: AbortSignal.timeout(5000) }
      );
      if (resp.ok) {
        const json = (await resp.json()) as { jobs?: Array<{ title?: string; id?: string }> };
        const jobs = Array.isArray(json.jobs) ? json.jobs : [];
        const titles = jobs.map((j) => String(j.title || '').trim()).filter(Boolean);
        return {
          detectedRolesCount: jobs.length,
          sampleRoles: titles.slice(0, 5),
          contentHash: sha256(`ASHBY:${jobs.length}:${titles.sort().join('|')}`).slice(0, 16),
        };
      }
    }

    // Greenhouse: https://boards.greenhouse.io/<slug> or job-boards.greenhouse.io/<slug>
    const ghMatch = /(?:job-)?boards\.greenhouse\.io\/([^/?#]+)/i.exec(careersUrl);
    if (ghMatch) {
      const slug = ghMatch[1];
      const resp = await fetch(
        `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(slug)}/jobs`,
        { signal: AbortSignal.timeout(5000) }
      );
      if (resp.ok) {
        const json = (await resp.json()) as { jobs?: Array<{ title?: string; id?: number }> };
        const jobs = Array.isArray(json.jobs) ? json.jobs : [];
        const titles = jobs.map((j) => String(j.title || '').trim()).filter(Boolean);
        return {
          detectedRolesCount: jobs.length,
          sampleRoles: titles.slice(0, 5),
          contentHash: sha256(`GH:${jobs.length}:${titles.sort().join('|')}`).slice(0, 16),
        };
      }
    }

    // Lever: https://jobs.lever.co/<slug>
    const leverMatch = /jobs\.lever\.co\/([^/?#]+)/i.exec(careersUrl);
    if (leverMatch) {
      const slug = leverMatch[1];
      const resp = await fetch(
        `https://api.lever.co/v0/postings/${encodeURIComponent(slug)}?mode=json`,
        { signal: AbortSignal.timeout(5000) }
      );
      if (resp.ok) {
        const jobs = (await resp.json()) as Array<{ text?: string; id?: string }>;
        if (Array.isArray(jobs)) {
          const titles = jobs.map((j) => String(j.text || '').trim()).filter(Boolean);
          return {
            detectedRolesCount: jobs.length,
            sampleRoles: titles.slice(0, 5),
            contentHash: sha256(`LEVER:${jobs.length}:${titles.sort().join('|')}`).slice(0, 16),
          };
        }
      }
    }
  } catch {
    return null;
  }
  return null;
}

function extractCareersLinksFromHomepage(html: string, baseUrl: string, companyDomain: string): string[] {
  const scored: Array<{ url: string; score: number }> = [];
  const seen = new Set<string>();
  const anchorRe = /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let m: RegExpExecArray | null;

  while ((m = anchorRe.exec(html)) !== null) {
    const rawHref = (m[1] || '').trim();
    if (!rawHref || /^(mailto:|tel:|javascript:|#)/i.test(rawHref)) continue;
    const rawText = decodeHtmlEntities(m[2].replace(/<[^>]+>/g, ' '));
    const combined = `${rawHref} ${rawText}`.toLowerCase();

    let abs: string;
    try {
      const u = new URL(rawHref, baseUrl);
      u.hash = '';
      if (u.protocol !== 'http:' && u.protocol !== 'https:') continue;
      abs = u.toString();
    } catch {
      continue;
    }

    if (seen.has(abs)) continue;
    if (/linkedin\.com|twitter\.com|x\.com|facebook\.com|instagram\.com|youtube\.com|ycombinator\.com/i.test(abs)) {
      continue;
    }

    let score = 0;
    try {
      const parsed = new URL(abs);
      const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
      const pathLower = parsed.pathname.toLowerCase();
      const sameDomain = host === companyDomain || host.endsWith(`.${companyDomain}`);

      if (ATS_HOST_REGEX.test(host)) {
        score += 100;
      } else if (sameDomain && /(^|\/)(careers?|jobs?|join-?us|work-with-us|open-roles|open-positions)(\/|\.|$)/i.test(pathLower)) {
        score += 80;
      } else if (sameDomain && /^(careers?|jobs?)\./i.test(host)) {
        score += 85;
      } else if (sameDomain && /\b(careers?|jobs?|we.?re hiring|join us|open roles|open positions|work with us)\b/i.test(rawText)) {
        score += 55;
      } else if (/(ashbyhq|greenhouse|lever|rippling|workable|dover|gem\.com|breezy)/i.test(combined)) {
        score += 90;
      }

      // Deprioritize blog posts or non-careers pages mentioning hiring
      if (/\/(blog|news|press|articles|docs|help|support|privacy|terms|pricing|features)\b/i.test(pathLower)) {
        score -= 70;
      }
      // Prefer shallow careers landing paths
      if (sameDomain && parsed.pathname === '/') {
        score = 0;
      }
    } catch {
      continue;
    }

    if (score >= 50) {
      seen.add(abs);
      scored.push({ url: abs, score });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, 5).map((s) => s.url);
}

async function resolveAndVerifyOfficialCareersPage(
  website: string,
  companyDomain: string
): Promise<{
  found: true;
  careersUrl: string;
  httpStatus: number;
  contentHash: string;
  detectedRolesCount: number;
  sampleRoles: string[];
  checkMethod: 'direct' | 'ats';
} | {
  found: false;
  httpStatus?: number;
  reason: string;
}> {
  const cleanSite = normalizeUrl(website);
  if (!cleanSite) return { found: false, reason: 'Invalid website URL' };
  const baseOrigin = new URL(cleanSite).origin;

  const candidateUrls: string[] = [];
  let homepageReachable = false;
  let homepageStatus: number | undefined;
  let homepageFinalUrl = cleanSite;

  try {
    const home = await safeFetchCareersHtml(cleanSite, 5000);
    homepageStatus = home.status;
    homepageFinalUrl = home.finalUrl;
    if (home.status >= 200 && home.status < 300 && home.html) {
      homepageReachable = true;
      const extracted = extractCareersLinksFromHomepage(home.html, home.finalUrl, companyDomain);
      candidateUrls.push(...extracted);
    }
  } catch {
    // Homepage unreachable or blocked; still probe standard /careers paths
  }

  const standardPaths = ['/careers', '/jobs', '/company/careers', '/about/careers'];
  for (const p of standardPaths) {
    const url = `${baseOrigin}${p}`;
    if (!candidateUrls.includes(url)) {
      candidateUrls.push(url);
    }
  }

  // Validate candidate URLs in order (ATS API first, then direct HTML)
  for (const cand of candidateUrls.slice(0, 6)) {
    if (!isOfficialCareersUrl(cand, companyDomain)) continue;

    // Try fast structured ATS JSON API first
    const ats = await tryFetchAtsJobs(cand);
    if (ats) {
      return {
        found: true,
        careersUrl: cand,
        httpStatus: 200,
        contentHash: ats.contentHash,
        detectedRolesCount: ats.detectedRolesCount,
        sampleRoles: ats.sampleRoles,
        checkMethod: 'ats',
      };
    }

    try {
      const resp = await safeFetchCareersHtml(cand, 5000);
      if (resp.status >= 200 && resp.status < 300 && resp.html) {
        if (looksLikeSoft404(resp.html)) continue;
        // Skip if a guessed /careers path just redirected back to the homepage root
        try {
          const finalParsed = new URL(resp.finalUrl);
          const homeParsed = new URL(homepageFinalUrl);
          const isRedirectedToHome =
            finalParsed.hostname === homeParsed.hostname &&
            (finalParsed.pathname === '/' || finalParsed.pathname === '') &&
            standardPaths.some((sp) => cand.endsWith(sp));
          if (isRedirectedToHome) continue;
        } catch {
          // ignore URL parse error
        }

        const parsed = parseCareersPageSignals(resp.html, resp.finalUrl);
        return {
          found: true,
          careersUrl: resp.finalUrl,
          httpStatus: resp.status,
          contentHash: parsed.contentHash,
          detectedRolesCount: parsed.detectedRolesCount,
          sampleRoles: parsed.sampleRoles,
          checkMethod: 'direct',
        };
      }
    } catch {
      continue;
    }
  }

  return {
    found: false,
    httpStatus: homepageStatus,
    reason: homepageReachable
      ? 'No live careers page found on website'
      : homepageStatus
        ? `Website returned HTTP ${homepageStatus}`
        : 'Website unreachable or no careers page found',
  };
}

async function checkSingleCompanyCareers(company: CompanyRecord): Promise<{
  updatedCompany: CompanyRecord;
  event: CareersUpdateEvent;
}> {
  const nowIso = new Date().toISOString();
  const prevHash = company.contentHash;
  const prevRoles = company.detectedRolesCount || 0;
  const prevCheckedAt = company.lastCheckedAt;
  const hadOfficial = isOfficialCareersUrl(company.careersUrl, company.domain);

  let httpStatus: number | undefined;
  let newHash = prevHash;
  let detectedRolesCount = 0;
  let sampleRoles: string[] = [];
  let status: CareersStatus = 'Active';
  let changeType: CareersUpdateEvent['changeType'] = prevHash ? 'Unchanged' : 'Baseline';
  let summary = '';
  let checkMethod: 'direct' | 'ats' | 'search' = 'direct';
  let careersUrl = company.careersUrl;
  let hasVerifiedCareersPage = Boolean(company.hasVerifiedCareersPage);

  // If the stored URL is missing or still a YC directory placeholder, resolve the real official careers page!
  if (!hadOfficial) {
    const resolved = await resolveAndVerifyOfficialCareersPage(company.website, company.domain);
    if (resolved.found) {
      careersUrl = resolved.careersUrl;
      httpStatus = resolved.httpStatus;
      newHash = resolved.contentHash;
      detectedRolesCount = resolved.detectedRolesCount;
      sampleRoles = resolved.sampleRoles;
      checkMethod = resolved.checkMethod;
      hasVerifiedCareersPage = true;
      status = 'Active';
      changeType = prevHash ? 'Updated' : 'Baseline';
      summary =
        detectedRolesCount > 0
          ? `Official careers page verified · ${detectedRolesCount} role${detectedRolesCount === 1 ? '' : 's'} found`
          : 'Official careers page verified (reachable)';
    } else {
      hasVerifiedCareersPage = false;
      httpStatus = resolved.httpStatus;
      status = 'No Careers Page';
      changeType = 'Missing';
      summary = resolved.reason;
    }

    const updatedCompany: CompanyRecord = {
      ...company,
      careersUrl,
      status,
      httpStatus,
      contentHash: newHash,
      detectedRolesCount,
      sampleRoles: sampleRoles.length > 0 ? sampleRoles : [],
      changeSummary: summary,
      previousCheckedAt: prevCheckedAt,
      lastCheckedAt: nowIso,
      checkMethod,
      hasVerifiedCareersPage,
    };

    return {
      updatedCompany,
      event: {
        id: crypto.randomUUID(),
        companyId: company.id,
        companyName: company.companyName,
        careersUrl,
        checkedAt: nowIso,
        changeType,
        rolesCount: detectedRolesCount,
        previousRolesCount: prevCheckedAt ? prevRoles : undefined,
        sampleRoles: updatedCompany.sampleRoles,
        summary,
        httpStatus,
      },
    };
  }

  // Already has an official careers/ATS URL: check ATS JSON API first, then direct HTML
  try {
    const ats = await tryFetchAtsJobs(company.careersUrl);
    if (ats) {
      httpStatus = 200;
      checkMethod = 'ats';
      hasVerifiedCareersPage = true;
      newHash = ats.contentHash;
      detectedRolesCount = ats.detectedRolesCount;
      sampleRoles = ats.sampleRoles;

      if (!prevHash || !company.hasVerifiedCareersPage) {
        status = 'Active';
        changeType = 'Baseline';
        summary = `Verified ATS board · ${detectedRolesCount} open role${detectedRolesCount === 1 ? '' : 's'}`;
      } else if (newHash !== prevHash) {
        status = 'Updated';
        changeType = 'Updated';
        const delta = detectedRolesCount - prevRoles;
        summary =
          delta > 0
            ? `Open roles updated · +${delta} (${detectedRolesCount} total)`
            : delta < 0
              ? `Open roles updated · ${delta} (${detectedRolesCount} total)`
              : `Roles changed · ${detectedRolesCount} open roles`;
      } else {
        status = 'No Change';
        changeType = 'Unchanged';
        summary = `No change · ${detectedRolesCount} open role${detectedRolesCount === 1 ? '' : 's'}`;
      }
    } else {
      const fetched = await safeFetchCareersHtml(company.careersUrl, 7000);
      httpStatus = fetched.status;

      if (fetched.status >= 200 && fetched.status < 300 && fetched.html && !looksLikeSoft404(fetched.html)) {
        hasVerifiedCareersPage = true;
        const parsed = parseCareersPageSignals(fetched.html, fetched.finalUrl);
        newHash = parsed.contentHash;
        detectedRolesCount = parsed.detectedRolesCount;
        sampleRoles = parsed.sampleRoles;

        if (!prevHash) {
          status = 'Active';
          changeType = 'Baseline';
          summary =
            detectedRolesCount > 0
              ? `Baseline captured · ${detectedRolesCount} role${detectedRolesCount === 1 ? '' : 's'} detected`
              : 'Baseline captured · Careers page reachable';
        } else if (newHash !== prevHash) {
          status = 'Updated';
          changeType = 'Updated';
          const delta = detectedRolesCount - prevRoles;
          if (delta > 0) {
            summary = `Careers page updated · +${delta} role${delta === 1 ? '' : 's'} (${detectedRolesCount} total)`;
          } else if (delta < 0) {
            summary = `Careers page updated · ${delta} role${Math.abs(delta) === 1 ? '' : 's'} (${detectedRolesCount} total)`;
          } else {
            summary = `Careers page content changed · ${detectedRolesCount} roles listed`;
          }
        } else {
          status = 'No Change';
          changeType = 'Unchanged';
          summary =
            detectedRolesCount > 0
              ? `No change since last check · ${detectedRolesCount} role${detectedRolesCount === 1 ? '' : 's'}`
              : 'No change since last check';
        }
      } else if (fetched.status === 404 || (fetched.status === 200 && looksLikeSoft404(fetched.html))) {
        // Re-resolve in case the company moved their careers URL
        const resolved = await resolveAndVerifyOfficialCareersPage(company.website, company.domain);
        if (resolved.found) {
          careersUrl = resolved.careersUrl;
          httpStatus = resolved.httpStatus;
          newHash = resolved.contentHash;
          detectedRolesCount = resolved.detectedRolesCount;
          sampleRoles = resolved.sampleRoles;
          checkMethod = resolved.checkMethod;
          hasVerifiedCareersPage = true;
          status = 'Updated';
          changeType = 'Updated';
          summary = `Moved careers URL verified · ${detectedRolesCount} role${detectedRolesCount === 1 ? '' : 's'}`;
        } else {
          hasVerifiedCareersPage = false;
          status = 'No Careers Page';
          changeType = 'Missing';
          summary = `Old URL returned HTTP ${fetched.status}; no replacement found`;
        }
      } else if (fetched.status === 403 || fetched.status === 429) {
        hasVerifiedCareersPage = true;
        status = 'Blocked';
        changeType = 'Blocked';
        summary = `Direct check blocked (HTTP ${fetched.status})`;
      } else {
        hasVerifiedCareersPage = false;
        status = 'Error';
        changeType = 'Error';
        summary = `Returned HTTP ${fetched.status}`;
      }
    }
  } catch (err: any) {
    status = 'Error';
    changeType = 'Error';
    summary = err?.name === 'TimeoutError' ? 'Request timed out' : err?.message || 'Unable to reach page';
  }

  const updatedCompany: CompanyRecord = {
    ...company,
    careersUrl,
    status,
    httpStatus,
    contentHash: newHash,
    detectedRolesCount,
    sampleRoles: sampleRoles.length > 0 ? sampleRoles : company.sampleRoles,
    changeSummary: summary,
    previousCheckedAt: prevCheckedAt,
    lastCheckedAt: nowIso,
    checkMethod,
    hasVerifiedCareersPage,
  };

  const event: CareersUpdateEvent = {
    id: crypto.randomUUID(),
    companyId: company.id,
    companyName: company.companyName,
    careersUrl,
    checkedAt: nowIso,
    changeType,
    rolesCount: detectedRolesCount,
    previousRolesCount: prevCheckedAt ? prevRoles : undefined,
    sampleRoles: updatedCompany.sampleRoles,
    summary,
    httpStatus,
  };

  return { updatedCompany, event };
}

async function runBatchChecks(
  state: TrackerState,
  companyIds?: string[],
  maxCount = 25
): Promise<{
  checked: number;
  updated: number;
  errors: number;
  blocked: number;
  events: CareersUpdateEvent[];
}> {
  const targets = companyIds && companyIds.length > 0
    ? state.companies.filter((c) => companyIds.includes(c.id))
    : [...state.companies]
        .sort((a, b) => {
          const ta = a.lastCheckedAt ? new Date(a.lastCheckedAt).getTime() : 0;
          const tb = b.lastCheckedAt ? new Date(b.lastCheckedAt).getTime() : 0;
          return ta - tb;
        })
        .slice(0, maxCount);

  let checked = 0;
  let updated = 0;
  let errors = 0;
  let blocked = 0;
  const events: CareersUpdateEvent[] = [];

  // Process with bounded concurrency (6 at a time for fast 100+ company sweeps)
  const concurrency = 6;
  for (let i = 0; i < targets.length; i += concurrency) {
    const slice = targets.slice(i, i + concurrency);
    const results = await Promise.all(slice.map((c) => checkSingleCompanyCareers(c)));
    for (const { updatedCompany, event } of results) {
      const idx = state.companies.findIndex((c) => c.id === updatedCompany.id);
      if (idx !== -1) {
        state.companies[idx] = updatedCompany;
      }
      events.push(event);
      checked++;
      if (event.changeType === 'Updated') updated++;
      if (event.changeType === 'Error') errors++;
      if (event.changeType === 'Blocked') blocked++;
    }
  }

  state.updates = [...events.reverse(), ...state.updates].slice(0, 1500);
  return { checked, updated, errors, blocked, events };
}

function addDiscoveredCompaniesToState(
  state: TrackerState,
  candidates: Array<{
    companyName: string;
    website: string;
    careersUrl: string;
    sector: string;
    stage: string;
    location: string;
    techFocus: string;
    sourceUrl?: string;
    httpStatus?: number;
    contentHash?: string;
    detectedRolesCount?: number;
    sampleRoles?: string[];
    checkMethod?: 'direct' | 'ats' | 'search';
    hasVerifiedCareersPage?: boolean;
    changeSummary?: string;
    status?: CareersStatus;
    lastCheckedAt?: string;
  }>
): { added: CompanyRecord[]; duplicatesSkipped: number } {
  const existingDomains = new Set(state.companies.map((c) => c.domain.toLowerCase()));
  const existingNames = new Set(state.companies.map((c) => normalizeCompanyName(c.companyName)));
  const added: CompanyRecord[] = [];
  let duplicatesSkipped = 0;
  const nowIso = new Date().toISOString();

  for (const item of candidates) {
    const domain = extractDomain(item.website);
    const normName = normalizeCompanyName(item.companyName);
    if (!domain || !normName) continue;
    if (existingDomains.has(domain) || existingNames.has(normName)) {
      duplicatesSkipped++;
      continue;
    }
    existingDomains.add(domain);
    existingNames.add(normName);
    const record: CompanyRecord = {
      id: crypto.randomUUID(),
      companyName: item.companyName,
      domain,
      website: item.website,
      careersUrl: item.careersUrl,
      sector: item.sector,
      stage: item.stage,
      location: item.location,
      techFocus: item.techFocus,
      status: item.status || 'Pending',
      httpStatus: item.httpStatus,
      contentHash: item.contentHash,
      detectedRolesCount: item.detectedRolesCount || 0,
      sampleRoles: item.sampleRoles || [],
      changeSummary: item.changeSummary || 'Not checked yet',
      addedAt: nowIso,
      lastCheckedAt: item.lastCheckedAt,
      sourceUrl: item.sourceUrl,
      checkMethod: item.checkMethod,
      hasVerifiedCareersPage: item.hasVerifiedCareersPage,
    };
    state.companies.unshift(record);
    added.push(record);
  }

  return { added, duplicatesSkipped };
}

async function runFullAutomationForUser(
  userKey: string,
  trigger: 'manual' | 'daily_schedule'
): Promise<{ state: TrackerState; runLog: AutomationRunLog }> {
  if (activeJobs.has(userKey)) {
    throw new Error('An automation run is already in progress for this workspace.');
  }
  activeJobs.add(userKey);
  const startedAt = new Date().toISOString();

  try {
    const state = await loadState(userKey);
    let companiesDiscovered = 0;
    let errors = 0;

    if (state.config.autoDiscoverEnabled && state.config.discoverySectors.length > 0) {
      // Rotate through configured sectors by day-of-year so daily runs expand coverage with zero repeats
      const dayOfYear = Math.floor(
        (Date.now() - Date.UTC(new Date().getUTCFullYear(), 0, 0)) / 86_400_000
      );
      const sector = state.config.discoverySectors[dayOfYear % state.config.discoverySectors.length];
      try {
        const targetCount = Math.min(state.config.batchSize || 25, 100);
        const directory = await getYcDirectory(true);
        const dirResult = discoverFromYcDirectory(directory, {
          sector,
          region: state.config.discoveryRegion || 'Global',
          count: Math.min(targetCount * 3, 250),
          existingDomains: new Set(state.companies.map((c) => c.domain.toLowerCase())),
          existingNames: new Set(state.companies.map((c) => normalizeCompanyName(c.companyName))),
        });
        const verifiedCandidates: any[] = [];
        const nowIso = new Date().toISOString();
        for (let i = 0; i < dirResult.candidates.length && verifiedCandidates.length < targetCount; i += 8) {
          const slice = dirResult.candidates.slice(i, i + 8);
          const resolvedList = await Promise.all(
            slice.map(async (cand) => {
              const domain = extractDomain(cand.website);
              if (!domain) return null;
              const resolved = await resolveAndVerifyOfficialCareersPage(cand.website, domain);
              if (!resolved.found) return null;
              return {
                ...cand,
                careersUrl: resolved.careersUrl,
                httpStatus: resolved.httpStatus,
                contentHash: resolved.contentHash,
                detectedRolesCount: resolved.detectedRolesCount,
                sampleRoles: resolved.sampleRoles,
                checkMethod: resolved.checkMethod,
                hasVerifiedCareersPage: true,
                status: 'Active' as CareersStatus,
                lastCheckedAt: nowIso,
                changeSummary:
                  resolved.detectedRolesCount > 0
                    ? `Official careers verified · ${resolved.detectedRolesCount} role${resolved.detectedRolesCount === 1 ? '' : 's'}`
                    : 'Official careers page verified',
              };
            })
          );
          for (const item of resolvedList) {
            if (item && verifiedCandidates.length < targetCount) {
              verifiedCandidates.push(item);
            }
          }
        }
        const inserted = addDiscoveredCompaniesToState(state, verifiedCandidates);
        companiesDiscovered = inserted.added.length;
      } catch (err) {
        console.error('Daily discovery step error:', err);
        errors++;
      }
    }

    const checkStats = await runBatchChecks(state, undefined, 50);
    errors += checkStats.errors;

    const completedAt = new Date().toISOString();
    const summaryParts = [];
    if (companiesDiscovered > 0) summaryParts.push(`${companiesDiscovered} new startups discovered`);
    summaryParts.push(`${checkStats.checked} careers pages checked`);
    if (checkStats.updated > 0) summaryParts.push(`${checkStats.updated} updated`);
    if (errors > 0) summaryParts.push(`${errors} error${errors === 1 ? '' : 's'}`);
    const summary = summaryParts.join(' · ');

    const runLog: AutomationRunLog = {
      id: crypto.randomUUID(),
      startedAt,
      completedAt,
      trigger,
      companiesDiscovered,
      careersChecked: checkStats.checked,
      changesDetected: checkStats.updated,
      errors,
      summary,
    };

    state.runs.unshift(runLog);
    state.config.lastRunAt = completedAt;
    state.config.lastRunStatus = errors > 0 && checkStats.checked === 0 ? 'Error' : errors > 0 ? 'Partial' : 'Success';
    state.config.lastRunSummary = summary;
    state.config.nextRunAt = computeNextRunAt(state.config.dailyTimeUtc);

    await saveState(userKey, state);
    return { state, runLog };
  } finally {
    activeJobs.delete(userKey);
  }
}

function startDailyScheduler(): void {
  setInterval(async () => {
    try {
      await ensureDataDir();
      const files = await fs.readdir(DATA_DIR);
      const now = new Date();
      const todayUtc = now.toISOString().slice(0, 10);
      const currentMinutes = now.getUTCHours() * 60 + now.getUTCMinutes();

      for (const file of files) {
        if (!file.endsWith('.json')) continue;
        const userKey = file.slice(0, -5);
        if (!/^[a-f0-9]{64}$/.test(userKey) || activeJobs.has(userKey)) continue;

        try {
          const state = await loadState(userKey);
          if (!state.config.enabled) continue;
          if (state.companies.length === 0 && !state.config.autoDiscoverEnabled) continue;

          const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(state.config.dailyTimeUtc || '09:00');
          const targetMinutes = match ? Number(match[1]) * 60 + Number(match[2]) : 9 * 60;
          const lastRunDay = state.config.lastRunAt ? state.config.lastRunAt.slice(0, 10) : '';

          if (currentMinutes >= targetMinutes && lastRunDay !== todayUtc) {
            console.log(`[Scheduler] Running daily automation for workspace ${userKey.slice(0, 8)}...`);
            runFullAutomationForUser(userKey, 'daily_schedule').catch((err) => {
              console.error(`[Scheduler] Daily run failed for ${userKey.slice(0, 8)}:`, err);
            });
          }
        } catch (err) {
          console.error(`[Scheduler] Error reading ${file}:`, err);
        }
      }
    } catch (err) {
      console.error('[Scheduler] Tick failed:', err);
    }
  }, 60_000);
}

const app = express();
app.use(express.json({ limit: '2mb' }));

// Health check
app.get('/api/health', (_req: Request, res: Response) => {
  res.json({ ok: true, time: new Date().toISOString() });
});

// Get workspace state
app.get('/api/state', verifyBearerToken, async (req: AuthedRequest, res: Response) => {
  try {
    const state = await loadState(req.user!.userKey);
    res.json(state);
  } catch (err: any) {
    console.error('GET /api/state failed:', err);
    res.status(500).json({ error: err?.message || 'Failed to load workspace data.' });
  }
});

// Discover tech companies & startups from the free live Y Combinator Open Startup Directory
app.post('/api/discover', verifyBearerToken, async (req: AuthedRequest, res: Response) => {
  const userKey = req.user!.userKey;
  try {
    const { query, sector, region, stage, count, hiringOnly } = req.body ?? {};
    const state = await loadState(userKey);
    const targetSector = typeof sector === 'string' && sector.trim() ? sector.trim() : 'All Sectors';
    const targetRegion = typeof region === 'string' && region.trim() ? region.trim() : 'Global';
    const targetStage = typeof stage === 'string' ? stage : 'Any';

    // Free live Y Combinator Open Startup Directory (6,430+ real companies)
    const dirCount = Math.min(Math.max(Number(count) || 50, 1), 250);
    const wantHiringOnly = hiringOnly !== false;
    const requireCareersPage = req.body?.requireCareersPage !== false;
    const directory = await getYcDirectory(wantHiringOnly);

    const existingDomains = new Set(state.companies.map((c) => c.domain.toLowerCase()));
    const existingNames = new Set(state.companies.map((c) => normalizeCompanyName(c.companyName)));

    // Fetch a larger pool when filtering strictly to verified live official careers pages
    const poolSize = requireCareersPage ? Math.min(Math.max(dirCount * 3, 60), 450) : dirCount;

    const dirResult = discoverFromYcDirectory(directory, {
      query: typeof query === 'string' ? query : undefined,
      sector: targetSector,
      region: targetRegion,
      stage: targetStage,
      count: poolSize,
      existingDomains,
      existingNames,
    });

    let finalCandidates: Array<{
      companyName: string;
      website: string;
      careersUrl: string;
      sector: string;
      stage: string;
      location: string;
      techFocus: string;
      sourceUrl?: string;
      httpStatus?: number;
      contentHash?: string;
      detectedRolesCount?: number;
      sampleRoles?: string[];
      checkMethod?: 'direct' | 'ats' | 'search';
      hasVerifiedCareersPage?: boolean;
      changeSummary?: string;
      status?: CareersStatus;
      lastCheckedAt?: string;
    }> = [];
    let skippedNoCareers = 0;

    if (requireCareersPage) {
      const concurrency = 10;
      const nowIso = new Date().toISOString();
      for (let i = 0; i < dirResult.candidates.length && finalCandidates.length < dirCount; i += concurrency) {
        const chunk = dirResult.candidates.slice(i, i + concurrency);
        const checks = await Promise.all(
          chunk.map(async (cand) => {
            const domain = extractDomain(cand.website);
            if (!domain) return null;
            const resolved = await resolveAndVerifyOfficialCareersPage(cand.website, domain);
            if (!resolved.found) return null;
            return {
              ...cand,
              careersUrl: resolved.careersUrl,
              httpStatus: resolved.httpStatus,
              contentHash: resolved.contentHash,
              detectedRolesCount: resolved.detectedRolesCount,
              sampleRoles: resolved.sampleRoles,
              checkMethod: resolved.checkMethod,
              hasVerifiedCareersPage: true,
              status: 'Active' as CareersStatus,
              lastCheckedAt: nowIso,
              changeSummary:
                resolved.detectedRolesCount > 0
                  ? `Official careers verified · ${resolved.detectedRolesCount} role${resolved.detectedRolesCount === 1 ? '' : 's'}`
                  : 'Official careers page verified',
            };
          })
        );
        for (const item of checks) {
          if (item && finalCandidates.length < dirCount) {
            finalCandidates.push(item);
          } else if (!item) {
            skippedNoCareers++;
          }
        }
      }
    } else {
      finalCandidates = dirResult.candidates.slice(0, dirCount);
    }

    const { added, duplicatesSkipped } = addDiscoveredCompaniesToState(state, finalCandidates);
    await saveState(userKey, state);

    res.json({
      added,
      duplicatesSkipped: duplicatesSkipped + dirResult.duplicatesSkipped,
      skippedNoCareers,
      totalCompanies: state.companies.length,
      rawCount: finalCandidates.length,
      availableCount: Math.max(0, dirResult.availableCount - added.length - skippedNoCareers),
      sourceLabel: requireCareersPage
        ? 'Verified Official Careers Pages (YC Directory)'
        : wantHiringOnly
          ? 'YC Hiring Directory (Live)'
          : 'YC Full Startup Directory (Live)',
      sources: [
        {
          url: 'https://www.ycombinator.com/companies',
          title: 'Y Combinator Startup Directory (websites resolved to official careers pages)',
        },
      ],
    });
  } catch (err: any) {
    console.error('POST /api/discover failed:', err);
    const msg = err?.message || 'Discovery failed.';
    if (/RESOURCE_EXHAUSTED|429/i.test(msg)) {
      res.status(429).json({ error: 'Rate limit reached. Please wait a moment and try again.' });
      return;
    }
    res.status(500).json({ error: msg });
  }
});

// Add a company manually
app.post('/api/companies', verifyBearerToken, async (req: AuthedRequest, res: Response) => {
  try {
    const { companyName, website, careersUrl, sector, stage, location, techFocus } = req.body ?? {};
    const name = String(companyName || '').trim();
    const normWebsite = normalizeUrl(String(website || ''));
    if (!name || !normWebsite) {
      res.status(400).json({ error: 'Company name and a valid website URL are required.' });
      return;
    }
    const normCareers =
      normalizeUrl(String(careersUrl || '')) || `${normWebsite.replace(/\/$/, '')}/careers`;
    const domain = extractDomain(normWebsite);
    if (!domain) {
      res.status(400).json({ error: 'Could not extract a valid domain from the website URL.' });
      return;
    }

    const state = await loadState(req.user!.userKey);
    if (state.companies.some((c) => c.domain.toLowerCase() === domain.toLowerCase())) {
      res.status(409).json({ error: `${domain} is already in your tracker.` });
      return;
    }

    const record: CompanyRecord = {
      id: crypto.randomUUID(),
      companyName: name.slice(0, 120),
      domain,
      website: normWebsite,
      careersUrl: normCareers,
      sector: String(sector || 'Technology').trim().slice(0, 80),
      stage: String(stage || 'Startup').trim().slice(0, 40),
      location: String(location || 'Global').trim().slice(0, 80),
      techFocus: String(techFocus || '').trim().slice(0, 180) || 'Technical product company.',
      status: 'Pending',
      detectedRolesCount: 0,
      sampleRoles: [],
      changeSummary: 'Not checked yet',
      addedAt: new Date().toISOString(),
    };

    state.companies.unshift(record);
    await saveState(req.user!.userKey, state);
    res.status(201).json(record);
  } catch (err: any) {
    console.error('POST /api/companies failed:', err);
    res.status(500).json({ error: err?.message || 'Failed to add company.' });
  }
});

// Delete a company
app.delete('/api/companies/:id', verifyBearerToken, async (req: AuthedRequest, res: Response) => {
  try {
    const id = String(req.params.id || '');
    const state = await loadState(req.user!.userKey);
    const before = state.companies.length;
    state.companies = state.companies.filter((c) => c.id !== id);
    if (state.companies.length === before) {
      res.status(404).json({ error: 'Company not found.' });
      return;
    }
    state.updates = state.updates.filter((u) => u.companyId !== id);
    await saveState(req.user!.userKey, state);
    res.json({ ok: true, id });
  } catch (err: any) {
    console.error('DELETE /api/companies/:id failed:', err);
    res.status(500).json({ error: err?.message || 'Failed to remove company.' });
  }
});

// Remove all companies that do not have a verified official careers page
app.post('/api/companies/prune-missing-careers', verifyBearerToken, async (req: AuthedRequest, res: Response) => {
  try {
    const state = await loadState(req.user!.userKey);
    const keepIds = new Set<string>();
    const kept: CompanyRecord[] = [];
    for (const c of state.companies) {
      const hasOfficial =
        c.status !== 'No Careers Page' &&
        (c.hasVerifiedCareersPage === true || isOfficialCareersUrl(c.careersUrl, c.domain));
      if (hasOfficial) {
        kept.push(c);
        keepIds.add(c.id);
      }
    }
    const removed = state.companies.length - kept.length;
    state.companies = kept;
    state.updates = state.updates.filter((u) => keepIds.has(u.companyId));
    await saveState(req.user!.userKey, state);
    res.json({ removed, remaining: kept.length, companies: kept, updates: state.updates });
  } catch (err: any) {
    console.error('POST /api/companies/prune-missing-careers failed:', err);
    res.status(500).json({ error: err?.message || 'Failed to remove companies without careers pages.' });
  }
});

// Check careers pages for selected or stale companies
app.post('/api/check-careers', verifyBearerToken, async (req: AuthedRequest, res: Response) => {
  const userKey = req.user!.userKey;
  if (activeJobs.has(userKey)) {
    res.status(409).json({ error: 'A tracking check is already running. Please wait.' });
    return;
  }
  activeJobs.add(userKey);
  try {
    const { companyIds, maxCount } = req.body ?? {};
    const state = await loadState(userKey);
    if (state.companies.length === 0) {
      res.json({ checked: 0, updated: 0, errors: 0, blocked: 0, events: [], companies: [] });
      return;
    }

    const ids = Array.isArray(companyIds) ? companyIds.map(String) : undefined;
    const stats = await runBatchChecks(state, ids, Math.min(Number(maxCount) || 50, 200));
    await saveState(userKey, state);

    res.json({
      ...stats,
      companies: state.companies,
    });
  } catch (err: any) {
    console.error('POST /api/check-careers failed:', err);
    res.status(500).json({ error: err?.message || 'Careers check failed.' });
  } finally {
    activeJobs.delete(userKey);
  }
});

// Save automation config (schedule, sectors, linked spreadsheet metadata)
app.put('/api/config', verifyBearerToken, async (req: AuthedRequest, res: Response) => {
  try {
    const state = await loadState(req.user!.userKey);
    const body = req.body ?? {};

    const next: AutomationConfig = {
      ...state.config,
      enabled: typeof body.enabled === 'boolean' ? body.enabled : state.config.enabled,
      dailyTimeUtc:
        typeof body.dailyTimeUtc === 'string' && /^([01]\d|2[0-3]):([0-5]\d)$/.test(body.dailyTimeUtc)
          ? body.dailyTimeUtc
          : state.config.dailyTimeUtc,
      autoDiscoverEnabled:
        typeof body.autoDiscoverEnabled === 'boolean'
          ? body.autoDiscoverEnabled
          : state.config.autoDiscoverEnabled,
      discoverySectors: Array.isArray(body.discoverySectors)
        ? body.discoverySectors.map(String).filter(Boolean).slice(0, 12)
        : state.config.discoverySectors,
      discoveryRegion:
        typeof body.discoveryRegion === 'string' && body.discoveryRegion.trim()
          ? body.discoveryRegion.trim().slice(0, 60)
          : state.config.discoveryRegion,
      batchSize:
        typeof body.batchSize === 'number'
          ? Math.max(5, Math.min(200, Math.round(body.batchSize)))
          : state.config.batchSize,
      spreadsheetId:
        body.spreadsheetId === null
          ? undefined
          : typeof body.spreadsheetId === 'string'
            ? body.spreadsheetId.trim().slice(0, 120) || undefined
            : state.config.spreadsheetId,
      spreadsheetTitle:
        body.spreadsheetTitle === null
          ? undefined
          : typeof body.spreadsheetTitle === 'string'
            ? body.spreadsheetTitle.trim().slice(0, 200) || undefined
            : state.config.spreadsheetTitle,
      companiesSheetName:
        typeof body.companiesSheetName === 'string'
          ? body.companiesSheetName.trim().slice(0, 100) || undefined
          : state.config.companiesSheetName,
      updatesSheetName:
        typeof body.updatesSheetName === 'string'
          ? body.updatesSheetName.trim().slice(0, 100) || undefined
          : state.config.updatesSheetName,
      lastSheetsSyncAt:
        typeof body.lastSheetsSyncAt === 'string'
          ? body.lastSheetsSyncAt
          : state.config.lastSheetsSyncAt,
    };

    next.nextRunAt = computeNextRunAt(next.dailyTimeUtc);
    state.config = next;
    await saveState(req.user!.userKey, state);
    res.json(next);
  } catch (err: any) {
    console.error('PUT /api/config failed:', err);
    res.status(500).json({ error: err?.message || 'Failed to update automation settings.' });
  }
});

// Trigger full daily automation immediately
app.post('/api/automation/run-now', verifyBearerToken, async (req: AuthedRequest, res: Response) => {
  try {
    const result = await runFullAutomationForUser(req.user!.userKey, 'manual');
    res.json(result);
  } catch (err: any) {
    console.error('POST /api/automation/run-now failed:', err);
    const status = /already in progress/i.test(err?.message || '') ? 409 : 500;
    res.status(status).json({ error: err?.message || 'Automation run failed.' });
  }
});

// Import companies from a Google Sheet (array of parsed rows sent from client)
app.post('/api/companies/import', verifyBearerToken, async (req: AuthedRequest, res: Response) => {
  try {
    const { rows } = req.body ?? {};
    if (!Array.isArray(rows) || rows.length === 0) {
      res.status(400).json({ error: 'No rows provided to import.' });
      return;
    }
    const state = await loadState(req.user!.userKey);
    const candidates = rows
      .slice(0, 500)
      .map((item: any) => {
        const companyName = String(item?.companyName || '').trim();
        const website = normalizeUrl(String(item?.website || ''));
        if (!companyName || !website) return null;
        const careersUrl =
          normalizeUrl(String(item?.careersUrl || '')) || `${website.replace(/\/$/, '')}/careers`;
        return {
          companyName: companyName.slice(0, 120),
          website,
          careersUrl,
          sector: String(item?.sector || 'Technology').trim().slice(0, 80),
          stage: String(item?.stage || 'Startup').trim().slice(0, 40),
          location: String(item?.location || 'Global').trim().slice(0, 80),
          techFocus: String(item?.techFocus || 'Imported technical company.').trim().slice(0, 180),
        };
      })
      .filter((c): c is NonNullable<typeof c> => Boolean(c));

    const { added, duplicatesSkipped } = addDiscoveredCompaniesToState(state, candidates);
    await saveState(req.user!.userKey, state);
    res.json({ added, duplicatesSkipped, totalCompanies: state.companies.length });
  } catch (err: any) {
    console.error('POST /api/companies/import failed:', err);
    res.status(500).json({ error: err?.message || 'Import failed.' });
  }
});

async function startServer() {
  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`TechScout server listening on http://0.0.0.0:${PORT}`);
    startDailyScheduler();
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
