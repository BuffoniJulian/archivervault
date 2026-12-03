import dns from 'node:dns/promises';
import net from 'node:net';
import path from 'node:path';

const PRIVATE_V4_CIDR = [
  /^127\./,
  /^10\./,
  /^0\./,
  /^169\.254\./,
  /^192\.168\./,
  /^172\.(1[6-9]|2\d|3[0-1])\./,
  /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./,
];

function isPrivateIpAddress(ip: string): boolean {
  const normalized = ip.replace(/^::ffff:/i, '');
  if (net.isIPv4(normalized)) {
    return PRIVATE_V4_CIDR.some((rx) => rx.test(normalized));
  }
  if (net.isIPv6(normalized)) {
    const lower = normalized.toLowerCase();
    return (
      lower === '::1' ||
      lower === '::' ||
      lower.startsWith('fe80:') ||
      lower.startsWith('fc') ||
      lower.startsWith('fd')
    );
  }
  return false;
}

export interface UrlValidationResult {
  valid: boolean;
  parsed?: URL;
  error?: string;
}

export function validateTargetUrlSyntax(rawUrl: string): UrlValidationResult {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { valid: false, error: 'URL cannot be empty.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, error: 'Invalid URL format. Include http:// or https://.' };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { valid: false, error: 'Only http:// and https:// URLs are allowed.' };
  }

  const hostname = parsed.hostname.toLowerCase();
  if (
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal')
  ) {
    return { valid: false, error: 'Localhost and internal hostnames are blocked.' };
  }

  if (net.isIP(hostname) && isPrivateIpAddress(hostname)) {
    return { valid: false, error: 'Private and loopback IP targets are blocked.' };
  }

  return { valid: true, parsed };
}

export async function assertSafeOutboundUrl(rawUrl: string): Promise<URL> {
  const syntax = validateTargetUrlSyntax(rawUrl);
  if (!syntax.valid || !syntax.parsed) {
    throw new Error(syntax.error || 'Invalid URL.');
  }

  const hostname = syntax.parsed.hostname;
  if (net.isIP(hostname)) {
    if (isPrivateIpAddress(hostname)) {
      throw new Error('Outbound requests to private IP ranges are blocked.');
    }
    return syntax.parsed;
  }

  try {
    const records = await dns.lookup(hostname, { all: true });
    for (const record of records) {
      if (isPrivateIpAddress(record.address)) {
        throw new Error(`Resolved host ${hostname} points to a private network address.`);
      }
    }
  } catch (err) {
    if (err instanceof Error && err.message.includes('private network')) {
      throw err;
    }
    // Let fetch handle actual DNS NXDOMAIN errors cleanly if lookup failed externally
  }

  return syntax.parsed;
}

export function validateSnareBridgeUrl(rawUrl: string): UrlValidationResult {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { valid: false, error: 'Snare Bridge URL cannot be empty.' };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, error: 'Invalid Snare Bridge URL.' };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { valid: false, error: 'Snare Bridge must use http:// or https://.' };
  }
  const host = parsed.hostname.toLowerCase();
  if (host === '169.254.169.254' || host.startsWith('169.254.')) {
    return { valid: false, error: 'Cloud metadata addresses are blocked.' };
  }
  return { valid: true, parsed };
}

export function resolveSafePath(baseDir: string, relativePath = ''): string {
  const normalizedBase = path.resolve(baseDir);
  const cleanedRelative = relativePath.replace(/^[/\\]+/, '');
  const resolved = path.resolve(normalizedBase, cleanedRelative);
  if (resolved !== normalizedBase && !resolved.startsWith(normalizedBase + path.sep)) {
    throw new Error('Access denied: path escapes archive directory.');
  }
  return resolved;
}

export function sanitizeFilename(input: string, fallback = 'archived_item'): string {
  const stripped = input
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^[._]+|[._]+$/g, '')
    .slice(0, 120);
  return stripped || fallback;
}
