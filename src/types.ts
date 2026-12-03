export type JobStatus = 'queued' | 'running' | 'completed' | 'failed';

export type LogLevel = 'info' | 'warn' | 'error';

export type LogSource = 'queue' | 'scheduler' | 'plugin' | 'cookies' | 'system';

export interface CookieEditorItem {
  name: string;
  value: string;
  domain: string;
  hostOnly?: boolean;
  path?: string;
  secure?: boolean;
  httpOnly?: boolean;
  sameSite?: string | null;
  session?: boolean;
  firstPartyDomain?: string;
  partitionKey?: unknown;
  storeId?: string | null;
  expirationDate?: number;
}

export type CookieHealthStatus = 'valid' | 'expiring' | 'expired' | 'session';

export interface CookieProfile {
  id: string;
  name: string;
  notes: string;
  domains: string[];
  cookies: CookieEditorItem[];
  cookieCount: number;
  earliestExpiry: number | null;
  healthStatus: CookieHealthStatus;
  enabled: boolean;
  lastUsedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface MaskedCookieItem {
  name: string;
  maskedValue: string;
  domain: string;
  path: string;
  secure: boolean;
  httpOnly: boolean;
  sameSite: string;
  session: boolean;
  expirationDate: number | null;
  isExpired: boolean;
}

export interface CookieProfileSummary {
  id: string;
  name: string;
  notes: string;
  domains: string[];
  cookieCount: number;
  earliestExpiry: number | null;
  healthStatus: CookieHealthStatus;
  enabled: boolean;
  lastUsedAt: string | null;
  createdAt: string;
  updatedAt: string;
  cookiesPreview: MaskedCookieItem[];
}

export interface ExtensionFolderRule {
  folder: string;
  extensions: string[];
}

export interface PluginOptions {
  quality?: string;
  format?: string;
  embedMetadata?: boolean;
  writeInfoJson?: boolean;
  extractAudio?: boolean;
  maxFiles?: number;
  userAgent?: string;
  sortByExtension?: boolean;
  extensionRoutes?: ExtensionFolderRule[];
}

export interface PluginConfig {
  id: string;
  name: string;
  description: string;
  engine: 'yt-dlp' | 'gallery-dl' | 'snapshot' | 'wayback' | 'files';
  priority: number;
  enabled: boolean;
  urlPatterns: string[];
  injectCookies: boolean;
  outputSubdir: string;
  options: PluginOptions;
}

export interface DownloadJob {
  id: string;
  url: string;
  title: string;
  status: JobStatus;
  progress: number;
  pluginId: string;
  pluginName: string;
  cookieProfileId: string | null;
  cookieProfileName: string | null;
  cookieMode: 'auto' | 'manual' | 'none';
  outputSubdir: string;
  outputPath: string | null;
  fileSize: number | null;
  mediaType: string | null;
  executionEngine: string;
  errorMessage: string | null;
  scheduleId: string | null;
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
}

export interface ScheduleEntry {
  id: string;
  name: string;
  url: string;
  cronExpression: string;
  presetLabel: string;
  pluginOverrideId: string | null;
  cookieProfileId: string | null;
  cookieMode: 'auto' | 'manual' | 'none';
  outputSubdir: string;
  enabled: boolean;
  lastRunAt: string | null;
  nextRunAt: string | null;
  runCount: number;
  createdAt: string;
}

export interface ServerLogEntry {
  id: string;
  timestamp: string;
  level: LogLevel;
  source: LogSource;
  message: string;
}

export interface CosmosPathSettings {
  hostDownloadsPath: string;
  hostDataPath: string;
  hostPluginsPath: string;
  networkName: string;
  containerPort: number;
  puid: number;
  pgid: number;
}

export interface AppSettings {
  downloadsDir: string;
  dataDir: string;
  maxConcurrentJobs: number;
  autoRetryFailed: boolean;
  autoUpdateExtractors: boolean;
  defaultUserAgent: string;
  cosmos: CosmosPathSettings;
}

export interface DependencyInfo {
  id: 'yt-dlp' | 'gallery-dl' | 'ffmpeg';
  name: string;
  installed: boolean;
  installedVersion: string | null;
  latestVersion: string | null;
  latestReleaseDate: string | null;
  updateAvailable: boolean;
  updatableInApp: boolean;
  lastCheckedAt: string | null;
}

export interface DependencyUpdateResult {
  id: 'yt-dlp' | 'gallery-dl';
  ok: boolean;
  previousVersion: string | null;
  currentVersion: string | null;
  output: string;
}

export interface ArchiveEntry {
  name: string;
  relativePath: string;
  isDirectory: boolean;
  size: number;
  modifiedAt: string;
  extension: string;
  category: 'image' | 'video' | 'audio' | 'document' | 'folder' | 'other';
  mimeType: string;
}

export interface UrlMatchPreview {
  valid: boolean;
  error?: string;
  hostname?: string;
  matchedPlugin: {
    id: string;
    name: string;
    engine: string;
    priority: number;
    injectCookies: boolean;
    outputSubdir: string;
  } | null;
  matchedCookieProfile: {
    id: string;
    name: string;
    domains: string[];
    healthStatus: CookieHealthStatus;
    cookieCount: number;
  } | null;
  pluginEvaluations: Array<{
    id: string;
    name: string;
    priority: number;
    enabled: boolean;
    matched: boolean;
    matchedPattern: string | null;
  }>;
}

export interface RuntimeCapabilities {
  ytDlpAvailable: boolean;
  galleryDlAvailable: boolean;
  ffmpegAvailable: boolean;
  downloadsDir: string;
  dataDir: string;
  uptimeSeconds: number;
}
