import { execFile, spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import type {
  CookieProfile,
  DownloadJob,
  LogLevel,
  LogSource,
  PluginConfig,
  RuntimeCapabilities,
  ScheduleEntry,
} from '../src/types.ts';
import {
  buildCookieHeaderForUrl,
  matchCookieProfileForUrl,
  writeTempNetscapeCookieFile,
} from './cookies.ts';
import { computeNextRun, matchesCronAt, parseCronExpression } from './cron.ts';
import { resolvePluginForUrl } from './plugins.ts';
import {
  assertSafeOutboundUrl,
  resolveSafePath,
  sanitizeFilename,
} from './security.ts';
import type { ArchiverStore } from './store.ts';

const execFileAsync = promisify(execFile);

async function checkBinary(cmd: string): Promise<boolean> {
  try {
    await execFileAsync(cmd, ['--version'], { timeout: 2500 });
    return true;
  } catch {
    return false;
  }
}

function extensionFromContentType(contentType: string): string {
  const mime = contentType.split(';')[0].trim().toLowerCase();
  const map: Record<string, string> = {
    'text/html': '.html',
    'application/xhtml+xml': '.html',
    'application/json': '.json',
    'text/plain': '.txt',
    'image/jpeg': '.jpg',
    'image/png': '.png',
    'image/webp': '.webp',
    'image/gif': '.gif',
    'image/svg+xml': '.svg',
    'video/mp4': '.mp4',
    'video/webm': '.webm',
    'audio/mpeg': '.mp3',
    'audio/ogg': '.ogg',
    'audio/wav': '.wav',
    'application/pdf': '.pdf',
    'application/zip': '.zip',
  };
  return map[mime] || '';
}

function sortSubdirByExtension(
  baseSubdir: string,
  ext: string,
  plugin: PluginConfig,
): string {
  const shouldSort =
    plugin.options.sortByExtension !== undefined
      ? plugin.options.sortByExtension
      : plugin.engine === 'files';

  if (!shouldSort) return baseSubdir;

  const normalizedExt = (ext.startsWith('.') ? ext : `.${ext}`).toLowerCase();
  const routes = plugin.options.extensionRoutes || [
    { folder: 'Images', extensions: ['.jpg', '.jpeg', '.png', '.webp', '.gif', '.svg', '.bmp', '.avif', '.ico'] },
    { folder: 'Videos', extensions: ['.mp4', '.webm', '.mkv', '.mov', '.avi', '.m4v'] },
    { folder: 'Audio', extensions: ['.mp3', '.ogg', '.wav', '.flac', '.m4a', '.aac', '.opus'] },
    { folder: 'Documents', extensions: ['.pdf', '.txt', '.md', '.csv', '.json', '.doc', '.docx', '.epub'] },
    { folder: 'Archives', extensions: ['.zip', '.tar', '.gz', '.7z', '.rar'] },
    { folder: 'Webpages', extensions: ['.html', '.htm'] },
  ];

  let matchedFolder = 'Other';
  for (const rule of routes) {
    if (
      rule.extensions.some((candidate) => {
        const clean = candidate.trim().toLowerCase();
        const withDot = clean.startsWith('.') ? clean : `.${clean}`;
        return withDot === normalizedExt;
      })
    ) {
      matchedFolder = rule.folder.trim() || 'Other';
      break;
    }
  }

  const cleanBase = baseSubdir.trim().replace(/^[/\\]+|[/\\]+$/g, '');
  if (!cleanBase || cleanBase === '.') {
    return matchedFolder;
  }
  return `${cleanBase}/${matchedFolder}`;
}

export class JobExecutor extends EventEmitter {
  private store: ArchiverStore;
  private activeCount = 0;
  private processingQueue = false;
  private schedulerTimer: ReturnType<typeof setInterval> | null = null;
  private lastSchedulerMinute = '';
  private capabilities: RuntimeCapabilities;

  constructor(store: ArchiverStore) {
    super();
    this.store = store;
    const settings = store.getState().settings;
    this.capabilities = {
      ytDlpAvailable: false,
      galleryDlAvailable: false,
      ffmpegAvailable: false,
      downloadsDir: settings.downloadsDir,
      dataDir: settings.dataDir,
      uptimeSeconds: 0,
    };
    void this.refreshCapabilities();
  }

  public async refreshCapabilities(): Promise<RuntimeCapabilities> {
    const [ytDlp, galleryDl, ffmpeg] = await Promise.all([
      checkBinary('yt-dlp'),
      checkBinary('gallery-dl'),
      checkBinary('ffmpeg'),
    ]);
    const settings = this.store.getState().settings;
    this.capabilities = {
      ytDlpAvailable: ytDlp,
      galleryDlAvailable: galleryDl,
      ffmpegAvailable: ffmpeg,
      downloadsDir: settings.downloadsDir,
      dataDir: settings.dataDir,
      uptimeSeconds: Math.floor(process.uptime()),
    };
    return this.capabilities;
  }

  public getCapabilities(): RuntimeCapabilities {
    return {
      ...this.capabilities,
      uptimeSeconds: Math.floor(process.uptime()),
    };
  }

  private log(level: LogLevel, source: LogSource, message: string): void {
    const entry = this.store.appendLog(level, source, message);
    this.emit('sse', { type: 'log:appended', payload: entry });
  }

  private emitJobUpdate(job: DownloadJob): void {
    this.store.save();
    this.emit('sse', { type: 'job:updated', payload: job });
  }

  public enqueueUrl(params: {
    url: string;
    cookieMode?: 'auto' | 'manual' | 'none';
    cookieProfileId?: string | null;
    pluginOverrideId?: string | null;
    outputSubdirOverride?: string | null;
    scheduleId?: string | null;
  }): DownloadJob {
    const state = this.store.getState();
    const { plugin } = resolvePluginForUrl(params.url, state.plugins, params.pluginOverrideId);
    const chosenPlugin: PluginConfig =
      plugin ||
      state.plugins[state.plugins.length - 1];

    const cookieMode = params.cookieMode || 'auto';
    const matchedCookie =
      chosenPlugin.injectCookies && cookieMode !== 'none'
        ? matchCookieProfileForUrl(
            params.url,
            state.cookieProfiles,
            cookieMode,
            params.cookieProfileId,
          )
        : null;

    let initialTitle = params.url;
    try {
      const u = new URL(params.url);
      initialTitle = `${u.hostname}${u.pathname === '/' ? '' : u.pathname}`;
    } catch {
      initialTitle = params.url;
    }

    const job: DownloadJob = {
      id: `job_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      url: params.url.trim(),
      title: initialTitle,
      status: 'queued',
      progress: 0,
      pluginId: chosenPlugin.id,
      pluginName: chosenPlugin.name,
      cookieProfileId: matchedCookie ? matchedCookie.id : null,
      cookieProfileName: matchedCookie ? matchedCookie.name : null,
      cookieMode,
      outputSubdir: params.outputSubdirOverride?.trim() || chosenPlugin.outputSubdir,
      outputPath: null,
      fileSize: null,
      mediaType: null,
      executionEngine: chosenPlugin.engine,
      errorMessage: null,
      scheduleId: params.scheduleId || null,
      createdAt: new Date().toISOString(),
      startedAt: null,
      completedAt: null,
    };

    state.jobs.unshift(job);
    if (state.jobs.length > 250) {
      state.jobs = state.jobs.slice(0, 250);
    }

    this.log(
      'info',
      'queue',
      `Queued ${job.url} -> plugin [${job.pluginName}]${
        job.cookieProfileName ? ` with cookies [${job.cookieProfileName}]` : ' (no cookies)'
      }`,
    );
    this.emitJobUpdate(job);
    void this.pumpQueue();
    return job;
  }

  public retryJob(jobId: string): DownloadJob | null {
    const state = this.store.getState();
    const job = state.jobs.find((j) => j.id === jobId);
    if (!job) return null;
    job.status = 'queued';
    job.progress = 0;
    job.errorMessage = null;
    job.startedAt = null;
    job.completedAt = null;
    this.log('info', 'queue', `Re-queued job ${job.id} (${job.url})`);
    this.emitJobUpdate(job);
    void this.pumpQueue();
    return job;
  }

  public async pumpQueue(): Promise<void> {
    if (this.processingQueue) return;
    this.processingQueue = true;

    try {
      const state = this.store.getState();
      const maxConcurrent = Math.max(1, state.settings.maxConcurrentJobs || 2);

      while (this.activeCount < maxConcurrent) {
        const nextJob = state.jobs
          .slice()
          .reverse()
          .find((j) => j.status === 'queued');
        if (!nextJob) break;

        this.activeCount += 1;
        void this.executeJob(nextJob).finally(() => {
          this.activeCount -= 1;
          void this.pumpQueue();
        });
      }
    } finally {
      this.processingQueue = false;
    }
  }

  private async executeJob(job: DownloadJob): Promise<void> {
    const state = this.store.getState();
    const plugin =
      state.plugins.find((p) => p.id === job.pluginId) || state.plugins[0];
    const cookieProfile: CookieProfile | null = job.cookieProfileId
      ? state.cookieProfiles.find((c) => c.id === job.cookieProfileId) || null
      : null;

    job.status = 'running';
    job.progress = 5;
    job.startedAt = new Date().toISOString();
    job.errorMessage = null;
    this.emitJobUpdate(job);

    if (cookieProfile) {
      cookieProfile.lastUsedAt = new Date().toISOString();
      this.store.save();
    }

    try {
      // 1. Native CLI yt-dlp / gallery-dl in Docker container
      if (plugin.engine === 'yt-dlp' && this.capabilities.ytDlpAvailable) {
        await this.executeCliEngine('yt-dlp', job, plugin, cookieProfile);
        return;
      }
      if (plugin.engine === 'gallery-dl' && this.capabilities.galleryDlAvailable) {
        await this.executeCliEngine('gallery-dl', job, plugin, cookieProfile);
        return;
      }

      // 2. Built-in Node HTTP Cookie-Authenticated Archiver
      await this.executeHttpArchiver(job, plugin, cookieProfile);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Download execution failed';
      job.status = 'failed';
      job.errorMessage = message;
      job.completedAt = new Date().toISOString();
      this.log('error', 'plugin', `Job failed (${job.url}): ${message}`);
      this.emitJobUpdate(job);
    }
  }

  private async executeCliEngine(
    binary: 'yt-dlp' | 'gallery-dl',
    job: DownloadJob,
    plugin: PluginConfig,
    cookieProfile: CookieProfile | null,
  ): Promise<void> {
    const safeUrl = await assertSafeOutboundUrl(job.url);
    const settings = this.store.getState().settings;
    const downloadsRoot = path.resolve(settings.downloadsDir);
    const targetDir = resolveSafePath(downloadsRoot, job.outputSubdir || plugin.outputSubdir);
    await fs.mkdir(targetDir, { recursive: true });

    let tempCookieFile: string | null = null;
    if (cookieProfile && plugin.injectCookies) {
      const tempDir = path.join(path.resolve(settings.dataDir), 'tmp-cookies');
      tempCookieFile = await writeTempNetscapeCookieFile(cookieProfile, tempDir);
      this.log(
        'info',
        'cookies',
        `Injected ${cookieProfile.cookieCount} cookies from [${cookieProfile.name}] for ${binary}`,
      );
    }

    const args: string[] = [];
    if (binary === 'yt-dlp') {
      args.push('--newline', '--no-warnings');
      if (plugin.options.quality) {
        args.push('-f', plugin.options.quality);
      }
      if (plugin.options.embedMetadata) {
        args.push('--embed-metadata');
      }
      if (plugin.options.writeInfoJson) {
        args.push('--write-info-json');
      }
      if (plugin.options.extractAudio) {
        args.push('-x');
      }
      if (tempCookieFile) {
        args.push('--cookies', tempCookieFile);
      }
      args.push('-o', path.join(targetDir, '%(title).80s [%(id)s].%(ext)s'));
      args.push(safeUrl.toString());
    } else {
      args.push('-d', targetDir);
      if (plugin.options.writeInfoJson) {
        args.push('--write-metadata');
      }
      if (tempCookieFile) {
        args.push('--cookies', tempCookieFile);
      }
      args.push(safeUrl.toString());
    }

    try {
      await new Promise<void>((resolve, reject) => {
        const child = spawn(binary, args, { shell: false });
        let lastLines: string[] = [];

        child.stdout.on('data', (chunk: Buffer) => {
          const text = chunk.toString('utf-8');
          for (const line of text.split(/\r?\n/)) {
            const trimmed = line.trim();
            if (!trimmed) continue;
            lastLines.push(trimmed);
            if (lastLines.length > 20) lastLines = lastLines.slice(-20);

            const pctMatch = /(\d+(?:\.\d+)?)%/.exec(trimmed);
            if (pctMatch) {
              const pct = Math.min(99, Math.max(5, Math.round(Number(pctMatch[1]))));
              if (pct !== job.progress) {
                job.progress = pct;
                this.emitJobUpdate(job);
              }
            }
          }
        });

        child.stderr.on('data', (chunk: Buffer) => {
          const text = chunk.toString('utf-8').trim();
          if (text) {
            this.log('warn', 'plugin', `${binary}: ${text.slice(0, 220)}`);
          }
        });

        child.on('error', (err) => reject(err));
        child.on('close', (code) => {
          if (code === 0) resolve();
          else reject(new Error(`${binary} exited with code ${code}: ${lastLines.slice(-2).join(' ')}`));
        });
      });

      const entries = await fs.readdir(targetDir, { withFileTypes: true });
      const latest = entries
        .filter((e) => e.isFile())
        .map((e) => e.name)
        .sort()
        .pop();

      if (latest) {
        const full = path.join(targetDir, latest);
        const stat = await fs.stat(full);
        job.outputPath = path.relative(downloadsRoot, full);
        job.fileSize = stat.size;
      }
      job.status = 'completed';
      job.progress = 100;
      job.executionEngine = binary;
      job.mediaType = binary === 'yt-dlp' ? 'Video / Media' : 'Gallery Archive';
      job.completedAt = new Date().toISOString();
      this.log('info', 'plugin', `Completed via ${binary}: ${job.outputPath || job.url}`);
      this.emitJobUpdate(job);
    } finally {
      if (tempCookieFile) {
        await fs.unlink(tempCookieFile).catch(() => {});
      }
    }
  }

  private async executeHttpArchiver(
    job: DownloadJob,
    plugin: PluginConfig,
    cookieProfile: CookieProfile | null,
  ): Promise<void> {
    const safeUrl = await assertSafeOutboundUrl(job.url);
    const state = this.store.getState();
    const downloadsRoot = path.resolve(state.settings.downloadsDir);

    const headers: Record<string, string> = {
      'User-Agent': plugin.options.userAgent || state.settings.defaultUserAgent,
      Accept: '*/*',
    };

    if (cookieProfile && plugin.injectCookies) {
      const cookieHeader = buildCookieHeaderForUrl(cookieProfile, safeUrl.toString());
      if (cookieHeader) {
        headers.Cookie = cookieHeader;
        this.log(
          'info',
          'cookies',
          `Attached matching cookies from [${cookieProfile.name}] for ${safeUrl.hostname}`,
        );
      } else {
        this.log(
          'warn',
          'cookies',
          `Profile [${cookieProfile.name}] had no active non-expired cookies matching ${safeUrl.hostname}`,
        );
      }
    }

    job.progress = 20;
    this.emitJobUpdate(job);

    const response = await fetch(safeUrl.toString(), {
      method: 'GET',
      headers,
      redirect: 'follow',
      signal: AbortSignal.timeout(30_000),
    });

    if (response.url) {
      await assertSafeOutboundUrl(response.url);
    }

    if (!response.ok) {
      throw new Error(`Upstream server responded with HTTP ${response.status} ${response.statusText}`);
    }

    const contentType = response.headers.get('content-type') || 'application/octet-stream';
    const contentLength = Number(response.headers.get('content-length') || '0');
    const arrayBuffer = await response.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    job.progress = 75;
    this.emitJobUpdate(job);

    const urlBaseName = path.basename(safeUrl.pathname) || safeUrl.hostname;
    let ext = path.extname(urlBaseName);
    if (!ext) {
      ext = extensionFromContentType(contentType) || '.bin';
    }

    const baseWithoutExt = sanitizeFilename(
      ext ? urlBaseName.slice(0, urlBaseName.length - path.extname(urlBaseName).length) : urlBaseName,
      safeUrl.hostname,
    );

    const resolvedSubdir = sortSubdirByExtension(
      job.outputSubdir || plugin.outputSubdir,
      ext,
      plugin,
    );
    const targetDir = resolveSafePath(downloadsRoot, resolvedSubdir);
    await fs.mkdir(targetDir, { recursive: true });

    const timestampTag = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const finalFileName = `${baseWithoutExt}_${timestampTag}${ext}`;
    const finalPath = resolveSafePath(targetDir, finalFileName);
    await fs.writeFile(finalPath, buffer);

    let extractedTitle = baseWithoutExt;
    if (contentType.includes('text/html')) {
      const htmlSnippet = buffer.toString('utf-8', 0, Math.min(buffer.length, 150_000));
      const titleMatch = /<title[^>]*>([^<]+)<\/title>/i.exec(htmlSnippet);
      if (titleMatch?.[1]) {
        extractedTitle = titleMatch[1].trim().replace(/\s+/g, ' ').slice(0, 120);
      }

      if (plugin.options.writeInfoJson) {
        const metaSidecar = {
          url: job.url,
          finalUrl: response.url || job.url,
          title: extractedTitle,
          contentType,
          archivedAt: new Date().toISOString(),
          plugin: plugin.id,
          cookieProfile: cookieProfile ? cookieProfile.name : null,
          byteSize: buffer.length,
        };
        await fs.writeFile(
          `${finalPath}.meta.json`,
          JSON.stringify(metaSidecar, null, 2),
          'utf-8',
        );
      }
    }

    job.title = extractedTitle;
    job.status = 'completed';
    job.progress = 100;
    job.outputPath = path.relative(downloadsRoot, finalPath);
    job.fileSize = buffer.length || contentLength;
    job.mediaType = contentType.split(';')[0].trim();
    job.executionEngine = 'http-archiver';
    job.completedAt = new Date().toISOString();

    this.log(
      'info',
      'plugin',
      `Archived ${job.outputPath} (${job.fileSize} bytes) via ${plugin.name}`,
    );
    this.emitJobUpdate(job);
  }

  public startSchedulerLoop(): void {
    if (this.schedulerTimer) return;
    this.tickSchedules();
    this.schedulerTimer = setInterval(() => this.tickSchedules(), 15_000);
  }

  public stopSchedulerLoop(): void {
    if (this.schedulerTimer) {
      clearInterval(this.schedulerTimer);
      this.schedulerTimer = null;
    }
  }

  private tickSchedules(): void {
    const now = new Date();
    const minuteKey = `${now.getFullYear()}-${now.getMonth()}-${now.getDate()}-${now.getHours()}-${now.getMinutes()}`;
    if (minuteKey === this.lastSchedulerMinute) return;
    this.lastSchedulerMinute = minuteKey;

    const state = this.store.getState();
    let changed = false;

    for (const schedule of state.schedules) {
      if (!schedule.enabled) continue;
      const parsed = parseCronExpression(schedule.cronExpression);
      if (!parsed) continue;
      if (matchesCronAt(parsed, now)) {
        this.runScheduleNow(schedule);
        changed = true;
      }
    }

    if (changed) {
      this.store.save();
    }
  }

  public runScheduleNow(schedule: ScheduleEntry): DownloadJob {
    schedule.lastRunAt = new Date().toISOString();
    schedule.nextRunAt = computeNextRun(schedule.cronExpression, new Date());
    schedule.runCount += 1;

    this.log('info', 'scheduler', `Triggered schedule [${schedule.name}] -> ${schedule.url}`);
    this.emit('sse', { type: 'schedule:updated', payload: schedule });

    return this.enqueueUrl({
      url: schedule.url,
      cookieMode: schedule.cookieMode,
      cookieProfileId: schedule.cookieProfileId,
      pluginOverrideId: schedule.pluginOverrideId,
      outputSubdirOverride: schedule.outputSubdir || null,
      scheduleId: schedule.id,
    });
  }
}
