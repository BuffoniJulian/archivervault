import type {
  AppSettings,
  ArchiveEntry,
  CookieProfileSummary,
  DependencyInfo,
  DependencyUpdateResult,
  DownloadJob,
  PluginConfig,
  RuntimeCapabilities,
  ScheduleEntry,
  ServerLogEntry,
  UrlMatchPreview,
} from '../types.ts';

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(
      typeof data?.error === 'string' ? data.error : `Request failed (${res.status})`,
    );
  }
  return data as T;
}

export const api = {
  getHealth: () => requestJson<{ ok: boolean; capabilities: RuntimeCapabilities }>('/api/health'),

  // Jobs
  getJobs: () => requestJson<{ jobs: DownloadJob[] }>('/api/jobs'),
  previewUrl: (payload: {
    url: string;
    cookieMode?: 'auto' | 'manual' | 'none';
    cookieProfileId?: string | null;
    pluginOverrideId?: string | null;
  }) =>
    requestJson<UrlMatchPreview>('/api/jobs/preview', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  createJobs: (payload: {
    urls: string[];
    cookieMode: 'auto' | 'manual' | 'none';
    cookieProfileId: string | null;
    pluginOverrideId: string | null;
    outputSubdirOverride?: string | null;
  }) =>
    requestJson<{ jobs: DownloadJob[] }>('/api/jobs', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  retryJob: (id: string) =>
    requestJson<{ job: DownloadJob }>(`/api/jobs/${encodeURIComponent(id)}/retry`, {
      method: 'POST',
    }),
  deleteJob: (id: string) =>
    requestJson<{ ok: boolean }>(`/api/jobs/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  clearFinishedJobs: () =>
    requestJson<{ jobs: DownloadJob[] }>('/api/jobs', { method: 'DELETE' }),

  // Cookies
  getCookies: () => requestJson<{ profiles: CookieProfileSummary[] }>('/api/cookies'),
  createCookieProfile: (payload: {
    name: string;
    notes: string;
    rawJson: string;
    customDomains?: string[];
  }) =>
    requestJson<{ profile: CookieProfileSummary }>('/api/cookies', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  revealCookieProfile: (id: string) =>
    requestJson<{
      id: string;
      name: string;
      cookies: Array<{ name: string; value: string; domain: string; path: string }>;
    }>(`/api/cookies/${encodeURIComponent(id)}/reveal`),
  updateCookieProfile: (
    id: string,
    payload: {
      name?: string;
      notes?: string;
      enabled?: boolean;
      domains?: string[];
      rawJson?: string;
    },
  ) =>
    requestJson<{ profile: CookieProfileSummary }>(
      `/api/cookies/${encodeURIComponent(id)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      },
    ),
  deleteCookieProfile: (id: string) =>
    requestJson<{ ok: boolean }>(`/api/cookies/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  // Plugins
  getPlugins: () => requestJson<{ plugins: PluginConfig[] }>('/api/plugins'),
  reorderPlugins: (orderedIds: string[]) =>
    requestJson<{ plugins: PluginConfig[] }>('/api/plugins/reorder', {
      method: 'PUT',
      body: JSON.stringify({ orderedIds }),
    }),
  updatePlugin: (id: string, payload: Partial<PluginConfig>) =>
    requestJson<{ plugin: PluginConfig }>(`/api/plugins/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  // Schedules
  getSchedules: () => requestJson<{ schedules: ScheduleEntry[] }>('/api/schedules'),
  validateCron: (expression: string) =>
    requestJson<{ valid: boolean; nextRunAt: string | null; error?: string }>(
      '/api/schedules/validate-cron',
      {
        method: 'POST',
        body: JSON.stringify({ expression }),
      },
    ),
  createSchedule: (payload: {
    name: string;
    url: string;
    cronExpression: string;
    presetLabel: string;
    pluginOverrideId: string | null;
    cookieProfileId: string | null;
    cookieMode: 'auto' | 'manual' | 'none';
    outputSubdir: string;
    enabled: boolean;
  }) =>
    requestJson<{ schedule: ScheduleEntry }>('/api/schedules', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateSchedule: (id: string, payload: Partial<ScheduleEntry>) =>
    requestJson<{ schedule: ScheduleEntry }>(
      `/api/schedules/${encodeURIComponent(id)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      },
    ),
  runScheduleNow: (id: string) =>
    requestJson<{ schedule: ScheduleEntry; job: DownloadJob }>(
      `/api/schedules/${encodeURIComponent(id)}/run`,
      { method: 'POST' },
    ),
  deleteSchedule: (id: string) =>
    requestJson<{ ok: boolean }>(`/api/schedules/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  // Archive Files
  listFiles: (dirPath = '') =>
    requestJson<{ currentPath: string; entries: ArchiveEntry[] }>(
      `/api/files?path=${encodeURIComponent(dirPath)}`,
    ),
  renameFile: (relativePath: string, newName: string) =>
    requestJson<{ ok: boolean; newPath: string }>('/api/files/rename', {
      method: 'PATCH',
      body: JSON.stringify({ relativePath, newName }),
    }),
  deleteFile: (relativePath: string) =>
    requestJson<{ ok: boolean }>(`/api/files?path=${encodeURIComponent(relativePath)}`, {
      method: 'DELETE',
    }),

  // Logs & Settings
  getLogs: () => requestJson<{ logs: ServerLogEntry[] }>('/api/logs'),
  clearLogs: () => requestJson<{ logs: ServerLogEntry[] }>('/api/logs', { method: 'DELETE' }),
  getSettings: () => requestJson<{ settings: AppSettings }>('/api/settings'),
  updateSettings: (payload: Partial<AppSettings>) =>
    requestJson<{ settings: AppSettings }>('/api/settings', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  getDependencies: (forceCheck = false) =>
    requestJson<{ dependencies: DependencyInfo[] }>(
      `/api/dependencies${forceCheck ? '?check=1' : ''}`,
    ),
  updateDependency: (target: 'yt-dlp' | 'gallery-dl' | 'all') =>
    requestJson<{
      ok: boolean;
      results: DependencyUpdateResult[];
      dependencies: DependencyInfo[];
      capabilities: RuntimeCapabilities;
    }>('/api/dependencies/update', {
      method: 'POST',
      body: JSON.stringify({ target }),
    }),
  getCosmosDeploy: () =>
    requestJson<{
      dockerfile: string;
      composeYaml: string;
      cosmosJson: string;
      envFile: string;
    }>('/api/deploy/cosmos'),
};

export function formatBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined) return '—';
  if (bytes === 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const idx = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const val = bytes / Math.pow(1024, idx);
  return `${val >= 10 || idx === 0 ? val.toFixed(0) : val.toFixed(1)} ${units[idx]}`;
}

export function formatTimestamp(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatEpochSeconds(epochSec: number | null | undefined): string {
  if (!epochSec) return 'Session only';
  const d = new Date(epochSec * 1000);
  if (Number.isNaN(d.getTime())) return 'Unknown';
  return d.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}
