import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import { promisify } from 'node:util';
import type { DependencyInfo, DependencyUpdateResult } from '../src/types.ts';

const execFileAsync = promisify(execFile);

interface PyPiCacheEntry {
  version: string;
  releaseDate: string | null;
  fetchedAt: number;
}

const pypiCache: Partial<Record<'yt-dlp' | 'gallery-dl', PyPiCacheEntry>> = {};
const CACHE_TTL_MS = 10 * 60 * 1000;

async function fileExists(p: string): Promise<boolean> {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}

async function resolvePipCommand(): Promise<{ cmd: string; baseArgs: string[] } | null> {
  if (await fileExists('/opt/venv/bin/pip')) {
    return { cmd: '/opt/venv/bin/pip', baseArgs: ['install', '--no-cache-dir', '--upgrade'] };
  }
  for (const pipCmd of ['pip3', 'pip']) {
    try {
      await execFileAsync(pipCmd, ['--version'], { timeout: 2500 });
      return {
        cmd: pipCmd,
        baseArgs: ['install', '--no-cache-dir', '--break-system-packages', '--upgrade'],
      };
    } catch {
      // Try next
    }
  }
  return null;
}

export async function getBinaryVersion(id: 'yt-dlp' | 'gallery-dl' | 'ffmpeg'): Promise<string | null> {
  const args = id === 'ffmpeg' ? ['-version'] : ['--version'];
  try {
    const { stdout } = await execFileAsync(id, args, { timeout: 3000 });
    const firstLine = stdout.split(/\r?\n/)[0]?.trim() || '';
    if (!firstLine) return null;
    if (id === 'ffmpeg') {
      const m = /ffmpeg version\s+([^\s]+)/i.exec(firstLine);
      return m?.[1] || firstLine.slice(0, 40);
    }
    return firstLine.split(/\s+/)[0] || firstLine;
  } catch {
    return null;
  }
}

async function fetchLatestPyPiRelease(
  pkg: 'yt-dlp' | 'gallery-dl',
  forceRefresh = false,
): Promise<{ version: string | null; releaseDate: string | null; checkedAt: string }> {
  const cached = pypiCache[pkg];
  const now = Date.now();
  if (!forceRefresh && cached && now - cached.fetchedAt < CACHE_TTL_MS) {
    return {
      version: cached.version,
      releaseDate: cached.releaseDate,
      checkedAt: new Date(cached.fetchedAt).toISOString(),
    };
  }

  const endpoint =
    pkg === 'yt-dlp'
      ? 'https://pypi.org/pypi/yt-dlp/json'
      : 'https://pypi.org/pypi/gallery-dl/json';

  try {
    const res = await fetch(endpoint, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) {
      return {
        version: cached?.version ?? null,
        releaseDate: cached?.releaseDate ?? null,
        checkedAt: new Date().toISOString(),
      };
    }
    const data = (await res.json()) as {
      info?: { version?: string };
      urls?: Array<{ upload_time_iso_8601?: string }>;
    };
    const version = typeof data.info?.version === 'string' ? data.info.version.trim() : null;
    const releaseDate =
      typeof data.urls?.[0]?.upload_time_iso_8601 === 'string'
        ? data.urls[0].upload_time_iso_8601
        : null;

    if (version) {
      pypiCache[pkg] = { version, releaseDate, fetchedAt: now };
    }
    return {
      version,
      releaseDate,
      checkedAt: new Date(now).toISOString(),
    };
  } catch {
    return {
      version: cached?.version ?? null,
      releaseDate: cached?.releaseDate ?? null,
      checkedAt: new Date().toISOString(),
    };
  }
}

function normalizeVer(v: string | null): string {
  if (!v) return '';
  return v.trim().replace(/^v/i, '').replace(/\.0+(\d)/g, '.$1');
}

export async function getDependenciesStatus(forceUpstreamCheck = false): Promise<DependencyInfo[]> {
  const [ytInstalled, galInstalled, ffmpegInstalled, ytLatest, galLatest] = await Promise.all([
    getBinaryVersion('yt-dlp'),
    getBinaryVersion('gallery-dl'),
    getBinaryVersion('ffmpeg'),
    fetchLatestPyPiRelease('yt-dlp', forceUpstreamCheck),
    fetchLatestPyPiRelease('gallery-dl', forceUpstreamCheck),
  ]);

  return [
    {
      id: 'yt-dlp',
      name: 'yt-dlp',
      installed: Boolean(ytInstalled),
      installedVersion: ytInstalled,
      latestVersion: ytLatest.version,
      latestReleaseDate: ytLatest.releaseDate,
      updateAvailable: Boolean(
        ytInstalled &&
          ytLatest.version &&
          normalizeVer(ytInstalled) !== normalizeVer(ytLatest.version),
      ),
      updatableInApp: true,
      lastCheckedAt: ytLatest.checkedAt,
    },
    {
      id: 'gallery-dl',
      name: 'gallery-dl',
      installed: Boolean(galInstalled),
      installedVersion: galInstalled,
      latestVersion: galLatest.version,
      latestReleaseDate: galLatest.releaseDate,
      updateAvailable: Boolean(
        galInstalled &&
          galLatest.version &&
          normalizeVer(galInstalled) !== normalizeVer(galLatest.version),
      ),
      updatableInApp: true,
      lastCheckedAt: galLatest.checkedAt,
    },
    {
      id: 'ffmpeg',
      name: 'ffmpeg',
      installed: Boolean(ffmpegInstalled),
      installedVersion: ffmpegInstalled,
      latestVersion: null,
      latestReleaseDate: null,
      updateAvailable: false,
      updatableInApp: false,
      lastCheckedAt: null,
    },
  ];
}

export async function runDependencyUpdate(
  target: 'yt-dlp' | 'gallery-dl' | 'all',
  onLog: (level: 'info' | 'warn' | 'error', msg: string) => void,
): Promise<DependencyUpdateResult[]> {
  const targets: Array<'yt-dlp' | 'gallery-dl'> =
    target === 'all' ? ['yt-dlp', 'gallery-dl'] : [target];

  const pip = await resolvePipCommand();
  const results: DependencyUpdateResult[] = [];

  for (const pkg of targets) {
    const previousVersion = await getBinaryVersion(pkg);
    onLog('info', `Checking update for ${pkg} (current: ${previousVersion || 'not installed'})...`);

    if (!pip && !(pkg === 'yt-dlp' && previousVersion)) {
      const msg = `${pkg} & pip3 are not installed in this runtime (Node-only preview). Inside the Cosmos Docker container, this button upgrades ${pkg} in /opt/venv automatically.`;
      onLog('warn', msg);
      results.push({
        id: pkg,
        ok: false,
        previousVersion,
        currentVersion: previousVersion,
        output: msg,
      });
      continue;
    }

    try {
      let stdout = '';
      let stderr = '';

      if (pip) {
        const execRes = await execFileAsync(pip.cmd, [...pip.baseArgs, pkg], {
          timeout: 120_000,
        });
        stdout = execRes.stdout || '';
        stderr = execRes.stderr || '';
      } else {
        const execRes = await execFileAsync('yt-dlp', ['-U'], { timeout: 120_000 });
        stdout = execRes.stdout || '';
        stderr = execRes.stderr || '';
      }

      const currentVersion = await getBinaryVersion(pkg);
      const summaryLine =
        `${stdout}\n${stderr}`
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean)
          .slice(-3)
          .join(' | ') || `${pkg} updated.`;

      onLog(
        'info',
        `${pkg} update finished (${previousVersion || 'none'} -> ${currentVersion || 'unknown'}): ${summaryLine}`,
      );
      results.push({
        id: pkg,
        ok: true,
        previousVersion,
        currentVersion,
        output: summaryLine,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : `Failed to update ${pkg}`;
      onLog('error', `Failed to update ${pkg}: ${msg}`);
      results.push({
        id: pkg,
        ok: false,
        previousVersion,
        currentVersion: previousVersion,
        output: msg,
      });
    }
  }

  return results;
}
