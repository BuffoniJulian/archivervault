import {
  ArrowUpCircle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  Loader2,
  RefreshCw,
  Save,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import type {
  AppSettings,
  DependencyInfo,
  DependencyUpdateResult,
  RuntimeCapabilities,
} from '../types.ts';
import { api, formatTimestamp } from '../utils/api.ts';

interface SettingsViewProps {
  settings: AppSettings | null;
  capabilities: RuntimeCapabilities | null;
  onRefresh: () => void;
  onToast: (msg: string, kind?: 'info' | 'error') => void;
}

type ExportTab = 'compose' | 'env' | 'cosmos_json' | 'dockerfile';

export function SettingsView({
  settings,
  capabilities,
  onRefresh,
  onToast,
}: SettingsViewProps) {
  const [downloadsDir, setDownloadsDir] = useState('');
  const [maxConcurrentJobs, setMaxConcurrentJobs] = useState(10);
  const [autoUpdateExtractors, setAutoUpdateExtractors] = useState(false);

  const [hostDownloadsPath, setHostDownloadsPath] = useState('/cosmos-storage/stash/data/snare');
  const [hostDataPath, setHostDataPath] = useState('/cosmos-storage/snare/data');
  const [hostPluginsPath, setHostPluginsPath] = useState('/cosmos-storage/plugins');
  const [networkName, setNetworkName] = useState('cosmos-app-default');
  const [containerPort, setContainerPort] = useState(3000);
  const [puid, setPuid] = useState(1000);
  const [pgid, setPgid] = useState(1000);

  const [deps, setDeps] = useState<DependencyInfo[]>([]);
  const [checkingDeps, setCheckingDeps] = useState(false);
  const [updatingTarget, setUpdatingTarget] = useState<string | null>(null);
  const [updateResults, setUpdateResults] = useState<DependencyUpdateResult[] | null>(null);

  const [saving, setSaving] = useState(false);
  const [exportTab, setExportTab] = useState<ExportTab>('compose');
  const [deploySpec, setDeploySpec] = useState<{
    dockerfile: string;
    composeYaml: string;
    cosmosJson: string;
    envFile: string;
  } | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    if (!settings) return;
    setDownloadsDir(settings.downloadsDir);
    setMaxConcurrentJobs(settings.maxConcurrentJobs);
    setAutoUpdateExtractors(Boolean(settings.autoUpdateExtractors));
    setHostDownloadsPath(settings.cosmos.hostDownloadsPath);
    setHostDataPath(settings.cosmos.hostDataPath);
    setHostPluginsPath(settings.cosmos.hostPluginsPath || '/cosmos-storage/plugins');
    setNetworkName(settings.cosmos.networkName || 'cosmos-app-default');
    setContainerPort(settings.cosmos.containerPort);
    setPuid(settings.cosmos.puid);
    setPgid(settings.cosmos.pgid);
  }, [settings]);

  useEffect(() => {
    api
      .getCosmosDeploy()
      .then((res) => setDeploySpec(res))
      .catch(() => {});
  }, [settings]);

  useEffect(() => {
    api
      .getDependencies(false)
      .then((res) => setDeps(res.dependencies))
      .catch(() => {});
  }, []);

  async function handleCheckDeps() {
    setCheckingDeps(true);
    try {
      const res = await api.getDependencies(true);
      setDeps(res.dependencies);
      onToast('Checked upstream releases for yt-dlp and gallery-dl.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to check releases', 'error');
    } finally {
      setCheckingDeps(false);
    }
  }

  async function handleUpdateDep(target: 'yt-dlp' | 'gallery-dl' | 'all') {
    setUpdatingTarget(target);
    setUpdateResults(null);
    try {
      const res = await api.updateDependency(target);
      setDeps(res.dependencies);
      setUpdateResults(res.results);
      onRefresh();
      onToast(
        res.ok
          ? `Successfully updated ${target === 'all' ? 'yt-dlp & gallery-dl' : target}.`
          : 'Update check completed with runtime notes below.',
        res.ok ? 'info' : 'error',
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Update failed', 'error');
    } finally {
      setUpdatingTarget(null);
    }
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await api.updateSettings({
        downloadsDir,
        maxConcurrentJobs,
        autoUpdateExtractors,
        cosmos: {
          hostDownloadsPath,
          hostDataPath,
          hostPluginsPath,
          networkName,
          containerPort,
          puid,
          pgid,
        },
      });
      const deploy = await api.getCosmosDeploy();
      setDeploySpec(deploy);
      onRefresh();
      onToast('Settings saved and standalone Cosmos stack updated.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to save settings', 'error');
    } finally {
      setSaving(false);
    }
  }

  function copyText(key: string, value: string) {
    void navigator.clipboard.writeText(value);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1500);
  }

  function downloadFile(filename: string, content: string) {
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }

  const activeExport = deploySpec
    ? exportTab === 'compose'
      ? {
          filename: 'docker-compose.yml',
          content: deploySpec.composeYaml,
          description:
            'Drop-in standalone replacement for Snare, snare-registry, and The-Archiver. Reads overrides from .env and keeps your /cosmos-storage/stash/data/snare folder for FileBrowser.',
        }
      : exportTab === 'env'
        ? {
            filename: '.env',
            content: deploySpec.envFile,
            description:
              'Complete environment variable definition matching your current settings. Save alongside docker-compose.yml in your GitHub repo or Cosmos host.',
          }
        : exportTab === 'cosmos_json'
          ? {
              filename: 'cosmos-archivervault.json',
              content: deploySpec.cosmosJson,
              description:
                'Single-container Cosmos service JSON pre-configured with your bind mounts and cosmos-app-default network.',
            }
          : {
              filename: 'Dockerfile',
              content: deploySpec.dockerfile,
              description:
                'Self-contained Dockerfile bundling Node.js, Python /opt/venv, yt-dlp, gallery-dl, and ffmpeg so one-click updates work inside Cosmos.',
            }
    : null;

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-base font-semibold text-slate-100">Settings, Extractors & Cosmos Deployment</h2>
        <p className="mt-0.5 text-xs text-slate-400">
          Update yt-dlp and gallery-dl directly from the console and configure your standalone container paths.
        </p>
      </div>

      {/* Extractor Dependencies Manager */}
      <div className="overflow-hidden rounded-lg border border-slate-800 bg-[#111827]">
        <div className="flex flex-col gap-3 border-b border-slate-800 bg-[#0F1522] px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="text-sm font-semibold text-slate-100">Extractor Dependencies (yt-dlp & gallery-dl)</h3>
            <p className="mt-0.5 text-xs text-slate-400">
              Keep video and gallery extractors current without rebuilding your container.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={checkingDeps}
              onClick={handleCheckDeps}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
            >
              {checkingDeps ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5" />
              )}
              <span>Check Updates</span>
            </button>
            <button
              type="button"
              disabled={updatingTarget !== null}
              onClick={() => handleUpdateDep('all')}
              className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-blue-500 disabled:opacity-50 whitespace-nowrap"
            >
              {updatingTarget === 'all' ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <ArrowUpCircle className="h-3.5 w-3.5" />
              )}
              <span>Update All Extractors</span>
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-800 text-slate-400">
                <th className="px-5 py-2.5 font-medium">Dependency</th>
                <th className="px-5 py-2.5 font-medium">Installed Version</th>
                <th className="px-5 py-2.5 font-medium">Latest PyPI Release</th>
                <th className="px-5 py-2.5 font-medium">Status</th>
                <th className="px-5 py-2.5 font-medium text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {deps.map((dep) => (
                <tr key={dep.id}>
                  <td className="px-5 py-3 font-mono font-medium text-slate-100">{dep.name}</td>
                  <td className="px-5 py-3 font-mono text-slate-300 tabular-nums">
                    {dep.installedVersion || 'Not installed in preview'}
                  </td>
                  <td className="px-5 py-3 font-mono text-slate-300 tabular-nums">
                    {dep.latestVersion ? (
                      <span>
                        {dep.latestVersion}
                        {dep.latestReleaseDate && (
                          <span className="ml-2 font-sans text-[11px] text-slate-500">
                            ({formatTimestamp(dep.latestReleaseDate)})
                          </span>
                        )}
                      </span>
                    ) : (
                      'System binary'
                    )}
                  </td>
                  <td className="px-5 py-3 whitespace-nowrap">
                    {!dep.installed ? (
                      <span className="text-slate-400">Bundled in Docker image</span>
                    ) : dep.updateAvailable ? (
                      <span className="inline-flex items-center gap-1.5 text-amber-400">
                        <ArrowUpCircle className="h-3.5 w-3.5" />
                        <span>Update available</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 text-emerald-400">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        <span>Up to date</span>
                      </span>
                    )}
                  </td>
                  <td className="px-5 py-3 text-right whitespace-nowrap">
                    {dep.updatableInApp ? (
                      <button
                        type="button"
                        disabled={updatingTarget !== null}
                        onClick={() => handleUpdateDep(dep.id as 'yt-dlp' | 'gallery-dl')}
                        className="inline-flex items-center gap-1.5 rounded border border-slate-700 px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-50"
                      >
                        {updatingTarget === dep.id ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <ArrowUpCircle className="h-3 w-3" />
                        )}
                        <span>Update {dep.name}</span>
                      </button>
                    ) : (
                      <span className="text-[11px] text-slate-500">Managed by OS</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {updateResults && (
          <div className="space-y-1.5 border-t border-slate-800 bg-[#080B11] px-5 py-3 font-mono text-[11px]">
            {updateResults.map((r) => (
              <div key={r.id} className={r.ok ? 'text-emerald-400' : 'text-amber-400'}>
                [{r.id}] {r.output}
              </div>
            ))}
          </div>
        )}
      </div>

      <form onSubmit={handleSave} className="space-y-6">
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="space-y-4 rounded-lg border border-slate-800 bg-[#111827] p-5">
            <h3 className="text-sm font-semibold text-slate-100">Local Runtime & Concurrency</h3>

            <div>
              <label htmlFor="settings-downloads" className="block text-xs font-medium text-slate-300">
                Server Downloads Directory
              </label>
              <input
                id="settings-downloads"
                type="text"
                value={downloadsDir}
                onChange={(e) => setDownloadsDir(e.target.value)}
                className="mt-1.5 w-full rounded-md border border-slate-800 bg-[#0B0F17] px-3 py-2 font-mono text-xs text-slate-100 focus:border-blue-500 focus:outline-none"
              />
              {capabilities && (
                <div className="mt-1 font-mono text-[11px] text-slate-500">
                  Active path: {capabilities.downloadsDir}
                </div>
              )}
            </div>

            <div>
              <label htmlFor="settings-concurrency" className="block text-xs font-medium text-slate-300">
                Max Concurrent Downloads (MAX_CONCURRENT_DOWNLOADS)
              </label>
              <input
                id="settings-concurrency"
                type="number"
                min={1}
                max={20}
                value={maxConcurrentJobs}
                onChange={(e) => setMaxConcurrentJobs(Number(e.target.value))}
                className="mt-1.5 w-32 rounded-md border border-slate-800 bg-[#0B0F17] px-3 py-2 font-mono text-xs text-slate-100 focus:border-blue-500 focus:outline-none"
              />
            </div>

            <label className="flex items-center gap-2.5 pt-1 text-xs text-slate-200">
              <input
                type="checkbox"
                checked={autoUpdateExtractors}
                onChange={(e) => setAutoUpdateExtractors(e.target.checked)}
                className="h-4 w-4 rounded border-slate-700 bg-[#0B0F17]"
              />
              <span>Auto-update yt-dlp & gallery-dl on container startup</span>
            </label>
          </div>

          <div className="space-y-4 rounded-lg border border-slate-800 bg-[#111827] p-5">
            <h3 className="text-sm font-semibold text-slate-100">Replacing Snare & The-Archiver</h3>
            <p className="text-xs leading-relaxed text-slate-400">
              Once deployed on Cosmos with the bind mounts below, you can stop and remove your old <span className="font-mono text-slate-200">Snare</span>, <span className="font-mono text-slate-200">snare-registry</span>, and <span className="font-mono text-slate-200">The-Archiver</span> containers. Your existing downloads in <span className="font-mono text-slate-200">/cosmos-storage/stash/data/snare</span> stay intact for your FileBrowser container.
            </p>
            <div className="rounded-md border border-slate-800 bg-[#0B0F17] px-3.5 py-2.5 font-mono text-[11px] text-slate-300">
              1 Container · Node 22 + /opt/venv (yt-dlp + gallery-dl) + ffmpeg + Cookie-Editor Vaults
            </div>
          </div>
        </div>

        {/* Cosmos Host Volume Mapping */}
        <div className="space-y-4 rounded-lg border border-slate-800 bg-[#111827] p-5">
          <div>
            <h3 className="text-sm font-semibold text-slate-100">Cosmos Host Bind Mounts & Network</h3>
            <p className="mt-0.5 text-xs text-slate-400">
              Pre-filled with your existing Cosmos host paths so this single container takes over seamlessly.
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <label htmlFor="cosmos-dl" className="block text-xs font-medium text-slate-300">
                Host Downloads Path
              </label>
              <input
                id="cosmos-dl"
                type="text"
                value={hostDownloadsPath}
                onChange={(e) => setHostDownloadsPath(e.target.value)}
                className="mt-1.5 w-full rounded-md border border-slate-800 bg-[#0B0F17] px-3 py-2 font-mono text-xs text-slate-100 focus:border-blue-500 focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="cosmos-data" className="block text-xs font-medium text-slate-300">
                Host Data / Cookie Vault Path
              </label>
              <input
                id="cosmos-data"
                type="text"
                value={hostDataPath}
                onChange={(e) => setHostDataPath(e.target.value)}
                className="mt-1.5 w-full rounded-md border border-slate-800 bg-[#0B0F17] px-3 py-2 font-mono text-xs text-slate-100 focus:border-blue-500 focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="cosmos-plugins" className="block text-xs font-medium text-slate-300">
                Host Plugins Path
              </label>
              <input
                id="cosmos-plugins"
                type="text"
                value={hostPluginsPath}
                onChange={(e) => setHostPluginsPath(e.target.value)}
                className="mt-1.5 w-full rounded-md border border-slate-800 bg-[#0B0F17] px-3 py-2 font-mono text-xs text-slate-100 focus:border-blue-500 focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="cosmos-net" className="block text-xs font-medium text-slate-300">
                Cosmos Docker Network
              </label>
              <input
                id="cosmos-net"
                type="text"
                value={networkName}
                onChange={(e) => setNetworkName(e.target.value)}
                className="mt-1.5 w-full rounded-md border border-slate-800 bg-[#0B0F17] px-3 py-2 font-mono text-xs text-slate-100 focus:border-blue-500 focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="cosmos-port" className="block text-xs font-medium text-slate-300">
                Web UI Port
              </label>
              <input
                id="cosmos-port"
                type="number"
                value={containerPort}
                onChange={(e) => setContainerPort(Number(e.target.value))}
                className="mt-1.5 w-full rounded-md border border-slate-800 bg-[#0B0F17] px-3 py-2 font-mono text-xs text-slate-100 focus:border-blue-500 focus:outline-none"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="cosmos-puid" className="block text-xs font-medium text-slate-300">
                  PUID
                </label>
                <input
                  id="cosmos-puid"
                  type="number"
                  value={puid}
                  onChange={(e) => setPuid(Number(e.target.value))}
                  className="mt-1.5 w-full rounded-md border border-slate-800 bg-[#0B0F17] px-3 py-2 font-mono text-xs text-slate-100 focus:border-blue-500 focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="cosmos-pgid" className="block text-xs font-medium text-slate-300">
                  PGID
                </label>
                <input
                  id="cosmos-pgid"
                  type="number"
                  value={pgid}
                  onChange={(e) => setPgid(Number(e.target.value))}
                  className="mt-1.5 w-full rounded-md border border-slate-800 bg-[#0B0F17] px-3 py-2 font-mono text-xs text-slate-100 focus:border-blue-500 focus:outline-none"
                />
              </div>
            </div>
          </div>

          <div className="flex justify-end border-t border-slate-800 pt-4">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-blue-500 disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" />
              <span>{saving ? 'Saving...' : 'Save Settings & Update Export'}</span>
            </button>
          </div>
        </div>
      </form>

      {/* Standalone Single-Container Exporter */}
      {activeExport && (
        <div className="overflow-hidden rounded-lg border border-slate-800 bg-[#111827]">
          <div className="flex flex-col gap-3 border-b border-slate-800 bg-[#0F1522] px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-1 rounded border border-slate-800 bg-[#0B0F17] p-0.5">
              {(
                [
                  { id: 'compose', label: 'docker-compose.yml' },
                  { id: 'env', label: '.env' },
                  { id: 'cosmos_json', label: 'Cosmos JSON' },
                  { id: 'dockerfile', label: 'Dockerfile' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setExportTab(tab.id)}
                  className={`rounded px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    exportTab === tab.id
                      ? 'bg-slate-800 text-slate-100'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => copyText(exportTab, activeExport.content)}
                className="inline-flex items-center gap-1 rounded border border-slate-700 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-800"
              >
                {copiedKey === exportTab ? (
                  <Check className="h-3.5 w-3.5 text-emerald-400" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                <span>{copiedKey === exportTab ? 'Copied' : 'Copy'}</span>
              </button>
              <button
                type="button"
                onClick={() => downloadFile(activeExport.filename, activeExport.content)}
                className="inline-flex items-center gap-1 rounded border border-slate-700 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-800"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Download {activeExport.filename}</span>
              </button>
            </div>
          </div>

          <div className="border-b border-slate-800/80 px-4 py-2 text-xs text-slate-400">
            {activeExport.description}
          </div>

          <pre className="max-h-[420px] overflow-auto bg-[#080B11] p-4 font-mono text-[11px] leading-relaxed text-slate-200">
            {activeExport.content}
          </pre>
        </div>
      )}

      {/* Environment Variables Reference */}
      <div className="overflow-hidden rounded-lg border border-slate-800 bg-[#111827]">
        <div className="border-b border-slate-800 bg-[#0F1522] px-5 py-3.5">
          <h3 className="text-sm font-semibold text-slate-100">Defined Environment Variables</h3>
          <p className="mt-0.5 text-xs text-slate-400">
            All variables are documented in <span className="font-mono text-slate-300">.env.example</span> and wired into <span className="font-mono text-slate-300">docker-compose.yml</span> and the GitHub Actions container build.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-800 text-slate-400">
                <th className="px-5 py-2.5 font-medium">Variable</th>
                <th className="px-5 py-2.5 font-medium">Current / Container Value</th>
                <th className="px-5 py-2.5 font-medium">Purpose</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {[
                { key: 'PORT / HOSTNAME', val: `${containerPort} / 0.0.0.0`, desc: 'Server listen port and bind address' },
                { key: 'ARCHIVER_DATA_DIR', val: '/data', desc: 'Database, job queue, logs, and Cookie-Editor vaults' },
                { key: 'ARCHIVER_DOWNLOADS_DIR', val: '/downloads', desc: 'Archived media output root (DOWNLOAD_LOCATION also supported)' },
                { key: 'PLUGINS_DIR', val: '/plugins', desc: 'Mounted plugins directory for container deploys' },
                { key: 'MAX_CONCURRENT_DOWNLOADS', val: String(maxConcurrentJobs), desc: 'Maximum parallel download workers (1–20)' },
                { key: 'AUTO_UPDATE_EXTRACTORS', val: autoUpdateExtractors ? 'true' : 'false', desc: 'Upgrade yt-dlp & gallery-dl automatically on container start' },
                { key: 'PUID / PGID', val: `${puid} / ${pgid}`, desc: 'Host UID/GID permissions for Cosmos bind mounts' },
                { key: 'COSMOS_HOST_DOWNLOADS_PATH', val: hostDownloadsPath, desc: 'Host downloads bind mount shared with FileBrowser' },
                { key: 'COSMOS_HOST_DATA_PATH', val: hostDataPath, desc: 'Host persistent data and cookie vault bind mount' },
                { key: 'COSMOS_NETWORK', val: networkName, desc: 'External Cosmos Docker network name' },
              ].map((row) => (
                <tr key={row.key}>
                  <td className="px-5 py-2.5 font-mono text-slate-200 whitespace-nowrap">{row.key}</td>
                  <td className="px-5 py-2.5 font-mono text-blue-300 tabular-nums">{row.val}</td>
                  <td className="px-5 py-2.5 text-slate-400">{row.desc}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
