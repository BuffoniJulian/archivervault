import dotenv from 'dotenv';
import express from 'express';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import type { ArchiveEntry, CookieProfile, ScheduleEntry } from './src/types.ts';
import {
  evaluateCookieHealth,
  parseCookieEditorJson,
  toCookieProfileSummary,
} from './server/cookies.ts';
import {
  generateCosmosCompose,
  generateCosmosDockerfile,
  generateCosmosJson,
  generateEnvFile,
} from './server/cosmos.ts';
import { computeNextRun, validateCronExpression } from './server/cron.ts';
import { getDependenciesStatus, runDependencyUpdate } from './server/dependencies.ts';
import { JobExecutor } from './server/executor.ts';
import { buildUrlMatchPreview, sortPluginsByPriority } from './server/plugins.ts';
import {
  resolveSafePath,
  sanitizeFilename,
  validateTargetUrlSyntax,
} from './server/security.ts';
import { ArchiverStore } from './server/store.ts';

dotenv.config();

const PORT = Number(process.env.PORT || 3000);
const HOSTNAME = process.env.HOSTNAME || '0.0.0.0';
const isProduction = process.env.NODE_ENV === 'production';

function classifyFile(ext: string): {
  category: ArchiveEntry['category'];
  mimeType: string;
} {
  const lower = ext.toLowerCase();
  const imageMap: Record<string, string> = {
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.png': 'image/png',
    '.webp': 'image/webp',
    '.gif': 'image/gif',
    '.svg': 'image/svg+xml',
  };
  if (imageMap[lower]) return { category: 'image', mimeType: imageMap[lower] };

  const videoMap: Record<string, string> = {
    '.mp4': 'video/mp4',
    '.webm': 'video/webm',
    '.mov': 'video/quicktime',
    '.mkv': 'video/x-matroska',
  };
  if (videoMap[lower]) return { category: 'video', mimeType: videoMap[lower] };

  const audioMap: Record<string, string> = {
    '.mp3': 'audio/mpeg',
    '.ogg': 'audio/ogg',
    '.wav': 'audio/wav',
    '.m4a': 'audio/mp4',
    '.flac': 'audio/flac',
  };
  if (audioMap[lower]) return { category: 'audio', mimeType: audioMap[lower] };

  const docMap: Record<string, string> = {
    '.html': 'text/html',
    '.htm': 'text/html',
    '.json': 'application/json',
    '.txt': 'text/plain',
    '.md': 'text/markdown',
    '.pdf': 'application/pdf',
  };
  if (docMap[lower]) return { category: 'document', mimeType: docMap[lower] };

  return { category: 'other', mimeType: 'application/octet-stream' };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '5mb' }));

  const store = new ArchiverStore();
  const executor = new JobExecutor(store);
  executor.startSchedulerLoop();

  if (store.getState().settings.autoUpdateExtractors) {
    void runDependencyUpdate('all', (level, msg) => {
      const entry = store.appendLog(level, 'system', msg);
      executor.emit('sse', { type: 'log:appended', payload: entry });
    }).then(() => executor.refreshCapabilities());
  }

  // Health & Capabilities
  app.get('/api/health', async (_req, res) => {
    const caps = await executor.refreshCapabilities();
    res.json({ ok: true, capabilities: caps });
  });

  // Extractor Dependencies (yt-dlp, gallery-dl, ffmpeg)
  app.get('/api/dependencies', async (req, res) => {
    const forceCheck = req.query.check === '1' || req.query.check === 'true';
    const dependencies = await getDependenciesStatus(forceCheck);
    res.json({ dependencies });
  });

  app.post('/api/dependencies/update', async (req, res) => {
    const targetRaw = req.body?.target;
    const target =
      targetRaw === 'yt-dlp' || targetRaw === 'gallery-dl' || targetRaw === 'all'
        ? targetRaw
        : null;
    if (!target) {
      res.status(400).json({ error: 'Invalid target. Must be yt-dlp, gallery-dl, or all.' });
      return;
    }

    const results = await runDependencyUpdate(target, (level, msg) => {
      const entry = store.appendLog(level, 'system', msg);
      executor.emit('sse', { type: 'log:appended', payload: entry });
    });

    const [capabilities, dependencies] = await Promise.all([
      executor.refreshCapabilities(),
      getDependenciesStatus(true),
    ]);

    res.json({
      ok: results.every((r) => r.ok),
      results,
      dependencies,
      capabilities,
    });
  });

  // Server-Sent Events (SSE) for real-time Queue, Logs, and Schedules
  app.get('/api/events', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();

    const onEvent = (event: { type: string; payload: unknown }) => {
      res.write(`data: ${JSON.stringify(event)}\n\n`);
    };

    executor.on('sse', onEvent);
    const keepAlive = setInterval(() => {
      res.write(': ping\n\n');
    }, 20_000);

    req.on('close', () => {
      clearInterval(keepAlive);
      executor.off('sse', onEvent);
    });
  });

  // Jobs API
  app.get('/api/jobs', (_req, res) => {
    res.json({ jobs: store.getState().jobs });
  });

  app.post('/api/jobs/preview', (req, res) => {
    const { url, cookieMode = 'auto', cookieProfileId = null, pluginOverrideId = null } =
      req.body || {};
    if (typeof url !== 'string') {
      res.status(400).json({ error: 'url must be a string' });
      return;
    }
    const state = store.getState();
    const preview = buildUrlMatchPreview(
      url,
      state.plugins,
      state.cookieProfiles,
      cookieMode,
      cookieProfileId,
      pluginOverrideId,
    );
    res.json(preview);
  });

  app.post('/api/jobs', (req, res) => {
    const {
      urls,
      url,
      cookieMode = 'auto',
      cookieProfileId = null,
      pluginOverrideId = null,
      outputSubdirOverride = null,
    } = req.body || {};

    const rawList: string[] = Array.isArray(urls)
      ? urls
      : typeof url === 'string'
        ? [url]
        : [];

    const cleaned = rawList
      .map((u) => (typeof u === 'string' ? u.trim() : ''))
      .filter(Boolean);

    if (cleaned.length === 0) {
      res.status(400).json({ error: 'Provide at least one valid http/https URL.' });
      return;
    }

    for (const candidate of cleaned) {
      const check = validateTargetUrlSyntax(candidate);
      if (!check.valid) {
        res.status(400).json({ error: `${candidate}: ${check.error}` });
        return;
      }
    }

    const created = cleaned.map((u) =>
      executor.enqueueUrl({
        url: u,
        cookieMode,
        cookieProfileId,
        pluginOverrideId,
        outputSubdirOverride,
      }),
    );

    res.status(201).json({ jobs: created });
  });

  app.post('/api/jobs/:id/retry', (req, res) => {
    const updated = executor.retryJob(req.params.id);
    if (!updated) {
      res.status(404).json({ error: 'Job not found' });
      return;
    }
    res.json({ job: updated });
  });

  app.delete('/api/jobs/:id', (req, res) => {
    const state = store.getState();
    const idx = state.jobs.findIndex((j) => j.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Job not found' });
      return;
    }
    state.jobs.splice(idx, 1);
    store.save();
    res.json({ ok: true });
  });

  app.delete('/api/jobs', (_req, res) => {
    const state = store.getState();
    state.jobs = state.jobs.filter((j) => j.status === 'queued' || j.status === 'running');
    store.save();
    res.json({ jobs: state.jobs });
  });

  // Cookie Profiles API (Cookie-Editor JSON Vault)
  app.get('/api/cookies', (_req, res) => {
    const profiles = store.getState().cookieProfiles.map(toCookieProfileSummary);
    res.json({ profiles });
  });

  app.post('/api/cookies', (req, res) => {
    const { name, notes = '', rawJson, customDomains } = req.body || {};
    if (typeof name !== 'string' || !name.trim()) {
      res.status(400).json({ error: 'Profile name is required.' });
      return;
    }

    const parsed = parseCookieEditorJson(rawJson);
    if (!parsed.valid) {
      res.status(400).json({ error: parsed.error });
      return;
    }

    const extraDomains = Array.isArray(customDomains)
      ? customDomains
          .map((d) => (typeof d === 'string' ? d.trim().toLowerCase().replace(/^\.+/, '') : ''))
          .filter(Boolean)
      : [];

    const mergedDomains = Array.from(new Set([...parsed.domains, ...extraDomains])).sort();
    const now = new Date().toISOString();

    const profile: CookieProfile = {
      id: `cookie_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      name: name.trim(),
      notes: typeof notes === 'string' ? notes.trim() : '',
      domains: mergedDomains,
      cookies: parsed.cookies,
      cookieCount: parsed.cookies.length,
      earliestExpiry: parsed.earliestExpiry,
      healthStatus: parsed.healthStatus,
      enabled: true,
      lastUsedAt: null,
      createdAt: now,
      updatedAt: now,
    };

    const state = store.getState();
    state.cookieProfiles.unshift(profile);
    store.appendLog(
      'info',
      'cookies',
      `Imported Cookie-Editor profile [${profile.name}] (${profile.cookieCount} cookies across ${profile.domains.join(', ')})`,
    );
    store.save();

    res.status(201).json({ profile: toCookieProfileSummary(profile) });
  });

  app.get('/api/cookies/:id/reveal', (req, res) => {
    const profile = store.getState().cookieProfiles.find((c) => c.id === req.params.id);
    if (!profile) {
      res.status(404).json({ error: 'Cookie profile not found' });
      return;
    }
    res.json({
      id: profile.id,
      name: profile.name,
      cookies: profile.cookies.map((c) => ({
        name: c.name,
        value: c.value,
        domain: c.domain,
        path: c.path || '/',
      })),
    });
  });

  app.patch('/api/cookies/:id', (req, res) => {
    const state = store.getState();
    const profile = state.cookieProfiles.find((c) => c.id === req.params.id);
    if (!profile) {
      res.status(404).json({ error: 'Cookie profile not found' });
      return;
    }

    const { name, notes, enabled, domains, rawJson } = req.body || {};

    if (typeof name === 'string' && name.trim()) {
      profile.name = name.trim();
    }
    if (typeof notes === 'string') {
      profile.notes = notes.trim();
    }
    if (typeof enabled === 'boolean') {
      profile.enabled = enabled;
    }
    if (rawJson !== undefined) {
      const parsed = parseCookieEditorJson(rawJson);
      if (!parsed.valid) {
        res.status(400).json({ error: parsed.error });
        return;
      }
      profile.cookies = parsed.cookies;
      profile.cookieCount = parsed.cookies.length;
      profile.domains = parsed.domains;
      profile.earliestExpiry = parsed.earliestExpiry;
      profile.healthStatus = parsed.healthStatus;
    }
    if (Array.isArray(domains)) {
      const cleanedDomains = domains
        .map((d) => (typeof d === 'string' ? d.trim().toLowerCase().replace(/^\.+/, '') : ''))
        .filter(Boolean);
      if (cleanedDomains.length > 0) {
        profile.domains = Array.from(new Set(cleanedDomains)).sort();
      }
    }

    const health = evaluateCookieHealth(profile.cookies);
    profile.earliestExpiry = health.earliestExpiry;
    profile.healthStatus = health.healthStatus;
    profile.updatedAt = new Date().toISOString();

    store.appendLog('info', 'cookies', `Updated cookie profile [${profile.name}]`);
    store.save();

    res.json({ profile: toCookieProfileSummary(profile) });
  });

  app.delete('/api/cookies/:id', (req, res) => {
    const state = store.getState();
    const idx = state.cookieProfiles.findIndex((c) => c.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Cookie profile not found' });
      return;
    }
    const [removed] = state.cookieProfiles.splice(idx, 1);
    store.appendLog('warn', 'cookies', `Deleted cookie profile [${removed.name}]`);
    store.save();
    res.json({ ok: true });
  });

  // Plugins API
  app.get('/api/plugins', (_req, res) => {
    res.json({ plugins: sortPluginsByPriority(store.getState().plugins) });
  });

  app.put('/api/plugins/reorder', (req, res) => {
    const { orderedIds } = req.body || {};
    if (!Array.isArray(orderedIds)) {
      res.status(400).json({ error: 'orderedIds must be an array of plugin IDs.' });
      return;
    }

    const state = store.getState();
    const map = new Map(state.plugins.map((p) => [p.id, p]));
    const reordered = orderedIds
      .map((id) => (typeof id === 'string' ? map.get(id) : undefined))
      .filter((p): p is NonNullable<typeof p> => Boolean(p));

    // Append any missing plugins at the end so nothing gets dropped
    for (const p of state.plugins) {
      if (!reordered.some((r) => r.id === p.id)) {
        reordered.push(p);
      }
    }

    reordered.forEach((p, idx) => {
      p.priority = idx + 1;
    });

    state.plugins = reordered;
    store.appendLog(
      'info',
      'plugin',
      `Reordered plugin priority: ${reordered.map((p) => p.name).join(' -> ')}`,
    );
    store.save();
    res.json({ plugins: reordered });
  });

  app.patch('/api/plugins/:id', (req, res) => {
    const state = store.getState();
    const plugin = state.plugins.find((p) => p.id === req.params.id);
    if (!plugin) {
      res.status(404).json({ error: 'Plugin not found' });
      return;
    }

    const { enabled, injectCookies, outputSubdir, urlPatterns, options } = req.body || {};
    if (typeof enabled === 'boolean') plugin.enabled = enabled;
    if (typeof injectCookies === 'boolean') plugin.injectCookies = injectCookies;
    if (typeof outputSubdir === 'string' && outputSubdir.trim()) {
      const trimmedSubdir = outputSubdir.trim();
      plugin.outputSubdir =
        trimmedSubdir === '.' ? '.' : sanitizeFilename(trimmedSubdir, plugin.outputSubdir);
    }
    if (Array.isArray(urlPatterns)) {
      plugin.urlPatterns = urlPatterns
        .map((pat) => (typeof pat === 'string' ? pat.trim() : ''))
        .filter(Boolean);
    }
    if (options && typeof options === 'object') {
      const nextOptions = { ...plugin.options, ...options };
      if (Array.isArray(options.extensionRoutes)) {
        nextOptions.extensionRoutes = options.extensionRoutes
          .filter(
            (r: unknown): r is { folder: string; extensions: string[] } =>
              Boolean(r) &&
              typeof r === 'object' &&
              typeof (r as { folder?: unknown }).folder === 'string' &&
              Array.isArray((r as { extensions?: unknown }).extensions),
          )
          .map((r: { folder: string; extensions: string[] }) => ({
            folder: sanitizeFilename(r.folder.trim(), 'Other'),
            extensions: r.extensions
              .map((e) => (typeof e === 'string' ? e.trim().toLowerCase() : ''))
              .filter(Boolean)
              .map((e) => (e.startsWith('.') ? e : `.${e}`)),
          }))
          .filter((r: { folder: string; extensions: string[] }) => r.extensions.length > 0);
      }
      plugin.options = nextOptions;
    }

    store.appendLog('info', 'plugin', `Updated configuration for plugin [${plugin.name}]`);
    store.save();
    res.json({ plugin });
  });

  // Schedules API
  app.get('/api/schedules', (_req, res) => {
    res.json({ schedules: store.getState().schedules });
  });

  app.post('/api/schedules/validate-cron', (req, res) => {
    const { expression } = req.body || {};
    if (typeof expression !== 'string') {
      res.status(400).json({ valid: false, error: 'Cron expression must be a string.' });
      return;
    }
    res.json(validateCronExpression(expression));
  });

  app.post('/api/schedules', (req, res) => {
    const {
      name,
      url,
      cronExpression,
      presetLabel = 'Custom',
      pluginOverrideId = null,
      cookieProfileId = null,
      cookieMode = 'auto',
      outputSubdir = '',
      enabled = true,
    } = req.body || {};

    if (typeof name !== 'string' || !name.trim()) {
      res.status(400).json({ error: 'Schedule name is required.' });
      return;
    }
    const urlCheck = validateTargetUrlSyntax(String(url || ''));
    if (!urlCheck.valid) {
      res.status(400).json({ error: urlCheck.error });
      return;
    }
    const cronCheck = validateCronExpression(String(cronExpression || ''));
    if (!cronCheck.valid) {
      res.status(400).json({ error: cronCheck.error });
      return;
    }

    const schedule: ScheduleEntry = {
      id: `sched_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      name: name.trim(),
      url: String(url).trim(),
      cronExpression: String(cronExpression).trim(),
      presetLabel: String(presetLabel || 'Custom'),
      pluginOverrideId: pluginOverrideId || null,
      cookieProfileId: cookieProfileId || null,
      cookieMode,
      outputSubdir: typeof outputSubdir === 'string' ? outputSubdir.trim() : '',
      enabled: Boolean(enabled),
      lastRunAt: null,
      nextRunAt: cronCheck.nextRunAt,
      runCount: 0,
      createdAt: new Date().toISOString(),
    };

    const state = store.getState();
    state.schedules.unshift(schedule);
    store.appendLog(
      'info',
      'scheduler',
      `Created schedule [${schedule.name}] (${schedule.cronExpression}) for ${schedule.url}`,
    );
    store.save();
    res.status(201).json({ schedule });
  });

  app.patch('/api/schedules/:id', (req, res) => {
    const state = store.getState();
    const schedule = state.schedules.find((s) => s.id === req.params.id);
    if (!schedule) {
      res.status(404).json({ error: 'Schedule not found' });
      return;
    }

    const {
      name,
      url,
      cronExpression,
      presetLabel,
      pluginOverrideId,
      cookieProfileId,
      cookieMode,
      outputSubdir,
      enabled,
    } = req.body || {};

    if (typeof name === 'string' && name.trim()) schedule.name = name.trim();
    if (typeof url === 'string') {
      const urlCheck = validateTargetUrlSyntax(url);
      if (!urlCheck.valid) {
        res.status(400).json({ error: urlCheck.error });
        return;
      }
      schedule.url = url.trim();
    }
    if (typeof cronExpression === 'string') {
      const cronCheck = validateCronExpression(cronExpression);
      if (!cronCheck.valid) {
        res.status(400).json({ error: cronCheck.error });
        return;
      }
      schedule.cronExpression = cronExpression.trim();
      schedule.nextRunAt = cronCheck.nextRunAt;
    }
    if (typeof presetLabel === 'string') schedule.presetLabel = presetLabel;
    if (pluginOverrideId !== undefined) schedule.pluginOverrideId = pluginOverrideId || null;
    if (cookieProfileId !== undefined) schedule.cookieProfileId = cookieProfileId || null;
    if (cookieMode === 'auto' || cookieMode === 'manual' || cookieMode === 'none') {
      schedule.cookieMode = cookieMode;
    }
    if (typeof outputSubdir === 'string') schedule.outputSubdir = outputSubdir.trim();
    if (typeof enabled === 'boolean') {
      schedule.enabled = enabled;
      if (enabled) {
        schedule.nextRunAt = computeNextRun(schedule.cronExpression, new Date());
      }
    }

    store.save();
    res.json({ schedule });
  });

  app.post('/api/schedules/:id/run', (req, res) => {
    const schedule = store.getState().schedules.find((s) => s.id === req.params.id);
    if (!schedule) {
      res.status(404).json({ error: 'Schedule not found' });
      return;
    }
    const job = executor.runScheduleNow(schedule);
    res.json({ schedule, job });
  });

  app.delete('/api/schedules/:id', (req, res) => {
    const state = store.getState();
    const idx = state.schedules.findIndex((s) => s.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Schedule not found' });
      return;
    }
    const [removed] = state.schedules.splice(idx, 1);
    store.appendLog('info', 'scheduler', `Deleted schedule [${removed.name}]`);
    store.save();
    res.json({ ok: true });
  });

  // Archive File Browser API (strictly confined to downloadsDir)
  app.get('/api/files', async (req, res) => {
    try {
      const downloadsDir = path.resolve(store.getState().settings.downloadsDir);
      await fs.mkdir(downloadsDir, { recursive: true });
      const rel = typeof req.query.path === 'string' ? req.query.path : '';
      const targetDir = resolveSafePath(downloadsDir, rel);

      const dirents = await fs.readdir(targetDir, { withFileTypes: true });
      const entries: ArchiveEntry[] = [];

      for (const d of dirents) {
        const full = path.join(targetDir, d.name);
        const stat = await fs.stat(full).catch(() => null);
        if (!stat) continue;
        const relativePath = path.relative(downloadsDir, full).split(path.sep).join('/');
        const ext = d.isDirectory() ? '' : path.extname(d.name);
        const info = d.isDirectory()
          ? { category: 'folder' as const, mimeType: 'inode/directory' }
          : classifyFile(ext);

        entries.push({
          name: d.name,
          relativePath,
          isDirectory: d.isDirectory(),
          size: d.isDirectory() ? 0 : stat.size,
          modifiedAt: stat.mtime.toISOString(),
          extension: ext,
          category: info.category,
          mimeType: info.mimeType,
        });
      }

      entries.sort((a, b) => {
        if (a.isDirectory !== b.isDirectory) return a.isDirectory ? -1 : 1;
        return new Date(b.modifiedAt).getTime() - new Date(a.modifiedAt).getTime();
      });

      res.json({
        currentPath: path.relative(downloadsDir, targetDir).split(path.sep).join('/'),
        entries,
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to read directory' });
    }
  });

  app.get('/api/files/raw', async (req, res) => {
    try {
      const downloadsDir = path.resolve(store.getState().settings.downloadsDir);
      const rel = typeof req.query.path === 'string' ? req.query.path : '';
      if (!rel) {
        res.status(400).json({ error: 'path query parameter is required' });
        return;
      }
      const targetFile = resolveSafePath(downloadsDir, rel);
      const stat = await fs.stat(targetFile);
      if (!stat.isFile()) {
        res.status(400).json({ error: 'Not a file' });
        return;
      }
      const ext = path.extname(targetFile);
      const { mimeType } = classifyFile(ext);
      // Serve HTML as text/plain in preview so untrusted archived HTML never executes scripts on app origin
      const safeMime = mimeType === 'text/html' ? 'text/plain; charset=utf-8' : mimeType;
      res.setHeader('Content-Type', safeMime);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.sendFile(targetFile);
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : 'File not found' });
    }
  });

  app.get('/api/files/download', async (req, res) => {
    try {
      const downloadsDir = path.resolve(store.getState().settings.downloadsDir);
      const rel = typeof req.query.path === 'string' ? req.query.path : '';
      const targetFile = resolveSafePath(downloadsDir, rel);
      const stat = await fs.stat(targetFile);
      if (!stat.isFile()) {
        res.status(400).json({ error: 'Not a file' });
        return;
      }
      res.download(targetFile);
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : 'File not found' });
    }
  });

  app.patch('/api/files/rename', async (req, res) => {
    try {
      const { relativePath, newName } = req.body || {};
      if (typeof relativePath !== 'string' || typeof newName !== 'string' || !newName.trim()) {
        res.status(400).json({ error: 'relativePath and newName are required' });
        return;
      }
      const downloadsDir = path.resolve(store.getState().settings.downloadsDir);
      const srcPath = resolveSafePath(downloadsDir, relativePath);
      const safeTargetName = sanitizeFilename(newName.trim());
      const destPath = resolveSafePath(
        downloadsDir,
        path.join(path.dirname(relativePath), safeTargetName),
      );
      await fs.rename(srcPath, destPath);
      res.json({ ok: true, newPath: path.relative(downloadsDir, destPath).split(path.sep).join('/') });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Rename failed' });
    }
  });

  app.delete('/api/files', async (req, res) => {
    try {
      const rel = typeof req.query.path === 'string' ? req.query.path : '';
      if (!rel) {
        res.status(400).json({ error: 'Cannot delete root downloads directory' });
        return;
      }
      const downloadsDir = path.resolve(store.getState().settings.downloadsDir);
      const targetPath = resolveSafePath(downloadsDir, rel);
      await fs.rm(targetPath, { recursive: true, force: true });
      store.appendLog('info', 'system', `Removed archived path: ${rel}`);
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Delete failed' });
    }
  });

  // Logs API
  app.get('/api/logs', (_req, res) => {
    res.json({ logs: store.getState().logs });
  });

  app.delete('/api/logs', (_req, res) => {
    store.getState().logs = [];
    store.appendLog('info', 'system', 'Console log history cleared.');
    res.json({ logs: store.getState().logs });
  });

  // Settings & Cosmos Deploy API
  app.get('/api/settings', (_req, res) => {
    res.json({ settings: store.getState().settings });
  });

  app.patch('/api/settings', async (req, res) => {
    const state = store.getState();
    const incoming = req.body || {};

    if (typeof incoming.maxConcurrentJobs === 'number') {
      state.settings.maxConcurrentJobs = Math.min(20, Math.max(1, Math.floor(incoming.maxConcurrentJobs)));
    }
    if (typeof incoming.autoRetryFailed === 'boolean') {
      state.settings.autoRetryFailed = incoming.autoRetryFailed;
    }
    if (typeof incoming.autoUpdateExtractors === 'boolean') {
      state.settings.autoUpdateExtractors = incoming.autoUpdateExtractors;
    }
    if (typeof incoming.defaultUserAgent === 'string' && incoming.defaultUserAgent.trim()) {
      state.settings.defaultUserAgent = incoming.defaultUserAgent.trim();
    }
    if (typeof incoming.downloadsDir === 'string' && incoming.downloadsDir.trim()) {
      const nextDir = path.resolve(incoming.downloadsDir.trim());
      await fs.mkdir(nextDir, { recursive: true });
      state.settings.downloadsDir = nextDir;
    }
    if (incoming.cosmos && typeof incoming.cosmos === 'object') {
      state.settings.cosmos = {
        hostDownloadsPath:
          typeof incoming.cosmos.hostDownloadsPath === 'string' &&
          incoming.cosmos.hostDownloadsPath.trim()
            ? incoming.cosmos.hostDownloadsPath.trim()
            : state.settings.cosmos.hostDownloadsPath,
        hostDataPath:
          typeof incoming.cosmos.hostDataPath === 'string' &&
          incoming.cosmos.hostDataPath.trim()
            ? incoming.cosmos.hostDataPath.trim()
            : state.settings.cosmos.hostDataPath,
        hostPluginsPath:
          typeof incoming.cosmos.hostPluginsPath === 'string' &&
          incoming.cosmos.hostPluginsPath.trim()
            ? incoming.cosmos.hostPluginsPath.trim()
            : state.settings.cosmos.hostPluginsPath,
        networkName:
          typeof incoming.cosmos.networkName === 'string' &&
          incoming.cosmos.networkName.trim()
            ? incoming.cosmos.networkName.trim()
            : state.settings.cosmos.networkName,
        containerPort:
          typeof incoming.cosmos.containerPort === 'number'
            ? Math.min(65535, Math.max(1024, Math.floor(incoming.cosmos.containerPort)))
            : state.settings.cosmos.containerPort,
        puid:
          typeof incoming.cosmos.puid === 'number'
            ? Math.max(0, Math.floor(incoming.cosmos.puid))
            : state.settings.cosmos.puid,
        pgid:
          typeof incoming.cosmos.pgid === 'number'
            ? Math.max(0, Math.floor(incoming.cosmos.pgid))
            : state.settings.cosmos.pgid,
      };
    }

    store.appendLog('info', 'system', 'Application settings updated.');
    store.save();
    await executor.refreshCapabilities();
    res.json({ settings: state.settings });
  });

  app.get('/api/deploy/cosmos', (_req, res) => {
    const settings = store.getState().settings;
    res.json({
      dockerfile: generateCosmosDockerfile(),
      composeYaml: generateCosmosCompose(settings),
      cosmosJson: generateCosmosJson(settings),
      envFile: generateEnvFile(settings),
    });
  });

  const httpServer = http.createServer(app);

  // Vite / Static Frontend
  if (!isProduction) {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: { server: httpServer },
        hmr: process.env.DISABLE_HMR === 'true' ? false : { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve('dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, HOSTNAME, () => {
    console.log(`ArchiverVault listening on http://${HOSTNAME}:${PORT}`);
  });
}

void startServer();
