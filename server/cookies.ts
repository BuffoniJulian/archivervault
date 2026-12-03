import fs from 'node:fs/promises';
import path from 'node:path';
import type {
  CookieEditorItem,
  CookieHealthStatus,
  CookieProfile,
  CookieProfileSummary,
  MaskedCookieItem,
} from '../src/types.ts';

export function normalizeCookieDomain(domain: string): string {
  return domain.trim().toLowerCase().replace(/^\.+/, '');
}

export function parseCookieEditorJson(rawInput: unknown): {
  valid: boolean;
  cookies: CookieEditorItem[];
  domains: string[];
  earliestExpiry: number | null;
  healthStatus: CookieHealthStatus;
  error?: string;
} {
  let parsed: unknown = rawInput;
  if (typeof rawInput === 'string') {
    const trimmed = rawInput.trim();
    if (!trimmed) {
      return {
        valid: false,
        cookies: [],
        domains: [],
        earliestExpiry: null,
        healthStatus: 'expired',
        error: 'Cookie-Editor JSON payload cannot be empty.',
      };
    }
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      return {
        valid: false,
        cookies: [],
        domains: [],
        earliestExpiry: null,
        healthStatus: 'expired',
        error: 'Invalid JSON syntax. Paste the JSON array exported by Cookie-Editor.',
      };
    }
  }

  if (!Array.isArray(parsed)) {
    return {
      valid: false,
      cookies: [],
      domains: [],
      earliestExpiry: null,
      healthStatus: 'expired',
      error: 'Expected a JSON array of cookie objects from Cookie-Editor.',
    };
  }

  if (parsed.length === 0) {
    return {
      valid: false,
      cookies: [],
      domains: [],
      earliestExpiry: null,
      healthStatus: 'expired',
      error: 'Cookie array is empty. Export at least one cookie.',
    };
  }

  const normalized: CookieEditorItem[] = [];
  const domainSet = new Set<string>();

  for (let i = 0; i < parsed.length; i++) {
    const entry = parsed[i];
    if (!entry || typeof entry !== 'object') {
      return {
        valid: false,
        cookies: [],
        domains: [],
        earliestExpiry: null,
        healthStatus: 'expired',
        error: `Item at index ${i} is not a valid cookie object.`,
      };
    }
    const rec = entry as Record<string, unknown>;
    if (typeof rec.name !== 'string' || !rec.name.trim()) {
      return {
        valid: false,
        cookies: [],
        domains: [],
        earliestExpiry: null,
        healthStatus: 'expired',
        error: `Cookie at index ${i} is missing a string "name".`,
      };
    }
    if (typeof rec.value !== 'string') {
      return {
        valid: false,
        cookies: [],
        domains: [],
        earliestExpiry: null,
        healthStatus: 'expired',
        error: `Cookie "${rec.name}" is missing a string "value".`,
      };
    }
    if (typeof rec.domain !== 'string' || !rec.domain.trim()) {
      return {
        valid: false,
        cookies: [],
        domains: [],
        earliestExpiry: null,
        healthStatus: 'expired',
        error: `Cookie "${rec.name}" is missing a "domain" field.`,
      };
    }

    const exp =
      typeof rec.expirationDate === 'number' && Number.isFinite(rec.expirationDate)
        ? rec.expirationDate
        : undefined;

    normalized.push({
      name: rec.name.trim(),
      value: rec.value,
      domain: rec.domain.trim(),
      hostOnly: Boolean(rec.hostOnly),
      path: typeof rec.path === 'string' && rec.path ? rec.path : '/',
      secure: Boolean(rec.secure),
      httpOnly: Boolean(rec.httpOnly),
      sameSite: typeof rec.sameSite === 'string' ? rec.sameSite : null,
      session: typeof rec.session === 'boolean' ? rec.session : exp === undefined,
      firstPartyDomain: typeof rec.firstPartyDomain === 'string' ? rec.firstPartyDomain : undefined,
      storeId: typeof rec.storeId === 'string' ? rec.storeId : null,
      expirationDate: exp,
    });

    domainSet.add(normalizeCookieDomain(rec.domain));
  }

  const stats = evaluateCookieHealth(normalized);

  return {
    valid: true,
    cookies: normalized,
    domains: Array.from(domainSet).sort(),
    earliestExpiry: stats.earliestExpiry,
    healthStatus: stats.healthStatus,
  };
}

export function evaluateCookieHealth(cookies: CookieEditorItem[]): {
  earliestExpiry: number | null;
  healthStatus: CookieHealthStatus;
} {
  const nowSec = Math.floor(Date.now() / 1000);
  const dated = cookies
    .map((c) => c.expirationDate)
    .filter((exp): exp is number => typeof exp === 'number' && Number.isFinite(exp));

  if (dated.length === 0) {
    return { earliestExpiry: null, healthStatus: 'session' };
  }

  const earliestExpiry = Math.min(...dated);
  const allExpired = dated.every((exp) => exp <= nowSec);
  if (allExpired || earliestExpiry <= nowSec) {
    return { earliestExpiry, healthStatus: 'expired' };
  }

  const sevenDaysSec = 7 * 24 * 60 * 60;
  if (earliestExpiry - nowSec <= sevenDaysSec) {
    return { earliestExpiry, healthStatus: 'expiring' };
  }

  return { earliestExpiry, healthStatus: 'valid' };
}

export function maskSecretValue(value: string): string {
  if (!value) return '••••';
  if (value.length <= 4) return '••••';
  return `••••${value.slice(-4)}`;
}

export function toCookieProfileSummary(profile: CookieProfile): CookieProfileSummary {
  const nowSec = Math.floor(Date.now() / 1000);
  const health = evaluateCookieHealth(profile.cookies);
  const cookiesPreview: MaskedCookieItem[] = profile.cookies.map((c) => ({
    name: c.name,
    maskedValue: maskSecretValue(c.value),
    domain: c.domain,
    path: c.path || '/',
    secure: Boolean(c.secure),
    httpOnly: Boolean(c.httpOnly),
    sameSite: c.sameSite || 'unspecified',
    session: Boolean(c.session || !c.expirationDate),
    expirationDate: c.expirationDate ?? null,
    isExpired: typeof c.expirationDate === 'number' ? c.expirationDate <= nowSec : false,
  }));

  return {
    id: profile.id,
    name: profile.name,
    notes: profile.notes,
    domains: profile.domains,
    cookieCount: profile.cookies.length,
    earliestExpiry: health.earliestExpiry,
    healthStatus: health.healthStatus,
    enabled: profile.enabled,
    lastUsedAt: profile.lastUsedAt,
    createdAt: profile.createdAt,
    updatedAt: profile.updatedAt,
    cookiesPreview,
  };
}

export function domainMatchesHostname(domainPattern: string, hostname: string): boolean {
  const cleanHost = hostname.toLowerCase();
  const cleanPattern = domainPattern.trim().toLowerCase().replace(/^\*\./, '').replace(/^\.+/, '');
  if (!cleanPattern) return false;
  return cleanHost === cleanPattern || cleanHost.endsWith(`.${cleanPattern}`);
}

export function matchCookieProfileForUrl(
  targetUrl: string,
  profiles: CookieProfile[],
  mode: 'auto' | 'manual' | 'none' = 'auto',
  overrideProfileId?: string | null,
): CookieProfile | null {
  if (mode === 'none') return null;

  if (mode === 'manual' && overrideProfileId) {
    return profiles.find((p) => p.id === overrideProfileId && p.enabled) || null;
  }

  if (overrideProfileId) {
    const direct = profiles.find((p) => p.id === overrideProfileId && p.enabled);
    if (direct) return direct;
  }

  let hostname: string;
  try {
    hostname = new URL(targetUrl).hostname.toLowerCase();
  } catch {
    return null;
  }

  // Score profiles by specificity (longest matching domain wins)
  let bestProfile: CookieProfile | null = null;
  let bestScore = -1;

  for (const profile of profiles) {
    if (!profile.enabled) continue;
    for (const dom of profile.domains) {
      if (domainMatchesHostname(dom, hostname)) {
        const score = normalizeCookieDomain(dom).length;
        if (score > bestScore) {
          bestScore = score;
          bestProfile = profile;
        }
      }
    }
  }

  return bestProfile;
}

export function buildCookieHeaderForUrl(profile: CookieProfile, targetUrl: string): string {
  let parsed: URL;
  try {
    parsed = new URL(targetUrl);
  } catch {
    return '';
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const hostname = parsed.hostname.toLowerCase();
  const reqPath = parsed.pathname || '/';
  const isHttps = parsed.protocol === 'https:';

  const matching = profile.cookies.filter((c) => {
    if (c.secure && !isHttps) return false;
    if (typeof c.expirationDate === 'number' && c.expirationDate <= nowSec) return false;
    if (!domainMatchesHostname(c.domain, hostname)) return false;
    const cookiePath = c.path || '/';
    return reqPath.startsWith(cookiePath);
  });

  return matching.map((c) => `${c.name}=${c.value}`).join('; ');
}

export async function writeTempNetscapeCookieFile(
  profile: CookieProfile,
  tempDir: string,
): Promise<string> {
  await fs.mkdir(tempDir, { recursive: true });
  const lines = [
    '# Netscape HTTP Cookie File',
    '# Generated by ArchiverVault from Cookie-Editor JSON profile',
  ];

  const defaultFutureExpiry = Math.floor(Date.now() / 1000) + 30 * 24 * 60 * 60;

  for (const c of profile.cookies) {
    const rawDomain = c.domain.trim();
    const includeSubdomains = rawDomain.startsWith('.') || !c.hostOnly ? 'TRUE' : 'FALSE';
    const domainField = includeSubdomains === 'TRUE' && !rawDomain.startsWith('.')
      ? `.${rawDomain}`
      : rawDomain;
    const pathField = c.path || '/';
    const secureField = c.secure ? 'TRUE' : 'FALSE';
    const expiryField =
      typeof c.expirationDate === 'number' && Number.isFinite(c.expirationDate)
        ? Math.floor(c.expirationDate)
        : defaultFutureExpiry;

    const cleanValue = c.value.replace(/[\r\n\t]/g, '');
    lines.push(
      `${domainField}\t${includeSubdomains}\t${pathField}\t${secureField}\t${expiryField}\t${c.name}\t${cleanValue}`,
    );
  }

  const filePath = path.join(tempDir, `cookies_${profile.id}_${Date.now()}.txt`);
  await fs.writeFile(filePath, lines.join('\n') + '\n', { mode: 0o600 });
  return filePath;
}
