import fs from 'node:fs';
import path from 'node:path';
import type {
  AppSettings,
  CookieProfile,
  DownloadJob,
  ExtensionFolderRule,
  LogLevel,
  LogSource,
  PluginConfig,
  ScheduleEntry,
  ServerLogEntry,
} from '../src/types.ts';

export interface PersistedState {
  jobs: DownloadJob[];
  cookieProfiles: CookieProfile[];
  plugins: PluginConfig[];
  schedules: ScheduleEntry[];
  logs: ServerLogEntry[];
  settings: AppSettings;
}

const DEFAULT_DATA_DIR = path.resolve(
  process.env.ARCHIVER_DATA_DIR || process.env.DATA_DIR || './data',
);
const DEFAULT_DOWNLOADS_DIR = path.resolve(
  process.env.ARCHIVER_DOWNLOADS_DIR || process.env.DOWNLOAD_LOCATION || './downloads',
);
const DEFAULT_PLUGINS_DIR = path.resolve(process.env.PLUGINS_DIR || './plugins');

export const DEFAULT_EXTENSION_ROUTES: ExtensionFolderRule[] = [
  { folder: 'Images', extensions: ['.jpg', '.jpeg', '.png', '.webp', '.gif', '.svg', '.bmp', '.avif', '.ico'] },
  { folder: 'Videos', extensions: ['.mp4', '.webm', '.mkv', '.mov', '.avi', '.m4v'] },
  { folder: 'Audio', extensions: ['.mp3', '.ogg', '.wav', '.flac', '.m4a', '.aac', '.opus'] },
  { folder: 'Documents', extensions: ['.pdf', '.txt', '.md', '.csv', '.json', '.doc', '.docx', '.epub'] },
  { folder: 'Archives', extensions: ['.zip', '.tar', '.gz', '.7z', '.rar'] },
  { folder: 'Webpages', extensions: ['.html', '.htm'] },
];

export function createDefaultPlugins(): PluginConfig[] {
  return [
    {
      id: 'yt-dlp',
      name: 'yt-dlp Media Engine',
      description: 'Extracts high-resolution video, audio, playlists, and private memberships using Cookie-Editor profiles.',
      engine: 'yt-dlp',
      priority: 1,
      enabled: true,
      urlPatterns: [
        'youtube.com',
        'youtu.be',
        'twitch.tv',
        'vimeo.com',
        'tiktok.com',
        'reddit.com/r/*/comments',
        'patreon.com',
        'soundcloud.com',
      ],
      injectCookies: true,
      outputSubdir: 'Videos',
      options: {
        quality: 'bestvideo+bestaudio/best',
        format: 'mp4',
        embedMetadata: true,
        writeInfoJson: true,
        extractAudio: false,
      },
    },
    {
      id: 'gallery-dl',
      name: 'gallery-dl Image Ripper',
      description: 'Downloads full multi-image galleries, artist sets, and authenticated posts.',
      engine: 'gallery-dl',
      priority: 2,
      enabled: true,
      urlPatterns: [
        'pixiv.net',
        'deviantart.com',
        'instagram.com',
        'imgur.com',
        'x.com',
        'twitter.com',
        'tumblr.com',
        'kemono.su',
      ],
      injectCookies: true,
      outputSubdir: 'Galleries',
      options: {
        writeInfoJson: true,
        maxFiles: 200,
      },
    },
    {
      id: 'social-snapshot',
      name: 'Social & Article Snapshot',
      description: 'Captures webpages, social threads, OpenGraph assets, and HTML snapshots with cookie headers.',
      engine: 'snapshot',
      priority: 3,
      enabled: true,
      urlPatterns: ['bsky.app', 'mastodon.social', 'substack.com', 'medium.com', 'threads.net'],
      injectCookies: true,
      outputSubdir: 'Social',
      options: {
        writeInfoJson: true,
      },
    },
    {
      id: 'wayback-capture',
      name: 'Archive.org Mirror',
      description: 'Fetches archived snapshots and historical media resources from Wayback Machine mirrors.',
      engine: 'wayback',
      priority: 4,
      enabled: true,
      urlPatterns: ['web.archive.org', 'archive.is', 'archive.ph'],
      injectCookies: false,
      outputSubdir: 'Snapshots',
      options: {
        writeInfoJson: true,
      },
    },
    {
      id: 'files-fallback',
      name: 'Universal Files Fallback',
      description: 'Catches any direct file or webpage URL and routes downloads into extension-based subfolders.',
      engine: 'files',
      priority: 5,
      enabled: true,
      urlPatterns: ['*'],
      injectCookies: true,
      outputSubdir: 'Files',
      options: {
        writeInfoJson: true,
        sortByExtension: true,
        extensionRoutes: DEFAULT_EXTENSION_ROUTES.map((r) => ({ folder: r.folder, extensions: [...r.extensions] })),
      },
    },
  ];
}

function parseEnvInt(value: string | undefined, fallback: number, min: number, max: number): number {
  if (!value) return fallback;
  const parsed = Number.parseInt(value, 10);
  if (Number.isNaN(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

export function createDefaultSettings(): AppSettings {
  return {
    downloadsDir: DEFAULT_DOWNLOADS_DIR,
    dataDir: DEFAULT_DATA_DIR,
    maxConcurrentJobs: parseEnvInt(process.env.MAX_CONCURRENT_DOWNLOADS, 10, 1, 20),
    autoRetryFailed: false,
    autoUpdateExtractors: process.env.AUTO_UPDATE_EXTRACTORS === 'true',
    defaultUserAgent:
      process.env.DEFAULT_USER_AGENT?.trim() ||
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    cosmos: {
      hostDownloadsPath:
        process.env.COSMOS_HOST_DOWNLOADS_PATH?.trim() || '/cosmos-storage/stash/data/snare',
      hostDataPath: process.env.COSMOS_HOST_DATA_PATH?.trim() || '/cosmos-storage/snare/data',
      hostPluginsPath: process.env.COSMOS_HOST_PLUGINS_PATH?.trim() || '/cosmos-storage/plugins',
      networkName: process.env.COSMOS_NETWORK?.trim() || 'cosmos-app-default',
      containerPort: parseEnvInt(process.env.COSMOS_PORT || process.env.PORT, 3000, 1024, 65535),
      puid: parseEnvInt(process.env.PUID, 1000, 0, 65535),
      pgid: parseEnvInt(process.env.PGID, 1000, 0, 65535),
    },
  };
}

export class ArchiverStore {
  private stateFilePath: string;
  private state: PersistedState;

  constructor(dataDir = DEFAULT_DATA_DIR) {
    fs.mkdirSync(dataDir, { recursive: true });
    this.stateFilePath = path.join(dataDir, 'archiver-state.json');
    this.state = this.load();
    fs.mkdirSync(this.state.settings.downloadsDir, { recursive: true });
    fs.mkdirSync(this.state.settings.dataDir, { recursive: true });
    fs.mkdirSync(DEFAULT_PLUGINS_DIR, { recursive: true });
  }

  private load(): PersistedState {
    if (fs.existsSync(this.stateFilePath)) {
      try {
        const raw = fs.readFileSync(this.stateFilePath, 'utf-8');
        const parsed = JSON.parse(raw) as Partial<PersistedState>;
        const defaults = createDefaultSettings();
        return {
          jobs: Array.isArray(parsed.jobs) ? parsed.jobs : [],
          cookieProfiles: Array.isArray(parsed.cookieProfiles) ? parsed.cookieProfiles : [],
          plugins:
            Array.isArray(parsed.plugins) && parsed.plugins.length > 0
              ? parsed.plugins.map((p) =>
                  p.id === 'files-fallback' && !p.options?.extensionRoutes
                    ? {
                        ...p,
                        options: {
                          ...p.options,
                          sortByExtension: p.options?.sortByExtension ?? true,
                          extensionRoutes: DEFAULT_EXTENSION_ROUTES.map((r) => ({
                            folder: r.folder,
                            extensions: [...r.extensions],
                          })),
                        },
                      }
                    : p,
                )
              : createDefaultPlugins(),
          schedules: Array.isArray(parsed.schedules) ? parsed.schedules : [],
          logs: Array.isArray(parsed.logs) ? parsed.logs : [],
          settings: {
            ...defaults,
            ...(parsed.settings || {}),
            cosmos: {
              ...defaults.cosmos,
              ...(parsed.settings?.cosmos || {}),
            },
          },
        };
      } catch {
        // Fall back to fresh state if corrupted
      }
    }

    const fresh: PersistedState = {
      jobs: [],
      cookieProfiles: [],
      plugins: createDefaultPlugins(),
      schedules: [],
      logs: [
        {
          id: `log_${Date.now()}`,
          timestamp: new Date().toISOString(),
          level: 'info',
          source: 'system',
          message: 'ArchiverVault initialized. Ready for URLs, schedules, and Cookie-Editor profiles.',
        },
      ],
      settings: createDefaultSettings(),
    };
    this.writeAtomic(fresh);
    return fresh;
  }

  private writeAtomic(data: PersistedState): void {
    const dir = path.dirname(this.stateFilePath);
    fs.mkdirSync(dir, { recursive: true });
    const tmpPath = `${this.stateFilePath}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf-8');
    fs.renameSync(tmpPath, this.stateFilePath);
  }

  public save(): void {
    this.writeAtomic(this.state);
  }

  public getState(): PersistedState {
    return this.state;
  }

  public appendLog(level: LogLevel, source: LogSource, message: string): ServerLogEntry {
    const entry: ServerLogEntry = {
      id: `log_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      timestamp: new Date().toISOString(),
      level,
      source,
      message,
    };
    this.state.logs.unshift(entry);
    if (this.state.logs.length > 500) {
      this.state.logs = this.state.logs.slice(0, 500);
    }
    this.save();
    return entry;
  }
}
