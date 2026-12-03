import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  FolderTree,
  GripVertical,
  KeyRound,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import type {
  DependencyInfo,
  ExtensionFolderRule,
  PluginConfig,
  UrlMatchPreview,
} from '../types.ts';
import { api } from '../utils/api.ts';

interface PluginsViewProps {
  plugins: PluginConfig[];
  onRefresh: () => void;
  onToast: (msg: string, kind?: 'info' | 'error') => void;
}

const FALLBACK_EXTENSION_RULES: ExtensionFolderRule[] = [
  { folder: 'Images', extensions: ['.jpg', '.jpeg', '.png', '.webp', '.gif', '.svg', '.bmp', '.avif', '.ico'] },
  { folder: 'Videos', extensions: ['.mp4', '.webm', '.mkv', '.mov', '.avi', '.m4v'] },
  { folder: 'Audio', extensions: ['.mp3', '.ogg', '.wav', '.flac', '.m4a', '.aac', '.opus'] },
  { folder: 'Documents', extensions: ['.pdf', '.txt', '.md', '.csv', '.json', '.doc', '.docx', '.epub'] },
  { folder: 'Archives', extensions: ['.zip', '.tar', '.gz', '.7z', '.rar'] },
  { folder: 'Webpages', extensions: ['.html', '.htm'] },
];

export function PluginsView({ plugins, onRefresh, onToast }: PluginsViewProps) {
  const [dragId, setDragId] = useState<string | null>(null);
  const [testUrl, setTestUrl] = useState('');
  const [matchPreview, setMatchPreview] = useState<UrlMatchPreview | null>(null);

  const [deps, setDeps] = useState<DependencyInfo[]>([]);
  const [updatingDeps, setUpdatingDeps] = useState(false);

  const [editingPlugin, setEditingPlugin] = useState<PluginConfig | null>(null);
  const [patternsText, setPatternsText] = useState('');
  const [outputSubdir, setOutputSubdir] = useState('');
  const [quality, setQuality] = useState('');
  const [writeInfoJson, setWriteInfoJson] = useState(true);
  const [embedMetadata, setEmbedMetadata] = useState(true);
  const [extractAudio, setExtractAudio] = useState(false);
  const [sortByExtension, setSortByExtension] = useState(true);
  const [extensionRoutes, setExtensionRoutes] = useState<Array<{ folder: string; extensionsText: string }>>([]);

  useEffect(() => {
    api
      .getDependencies(false)
      .then((res) => setDeps(res.dependencies))
      .catch(() => {});
  }, []);

  useEffect(() => {
    const trimmed = testUrl.trim();
    if (!trimmed) {
      setMatchPreview(null);
      return;
    }
    const timer = setTimeout(() => {
      api
        .previewUrl({ url: trimmed })
        .then((res) => setMatchPreview(res))
        .catch(() => setMatchPreview(null));
    }, 220);
    return () => clearTimeout(timer);
  }, [testUrl]);

  async function handleQuickUpdateExtractors() {
    setUpdatingDeps(true);
    try {
      const res = await api.updateDependency('all');
      setDeps(res.dependencies);
      onRefresh();
      const summary = res.results.map((r) => `${r.id}: ${r.output}`).join(' · ');
      onToast(res.ok ? 'Updated yt-dlp and gallery-dl.' : summary, res.ok ? 'info' : 'error');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Dependency update failed', 'error');
    } finally {
      setUpdatingDeps(false);
    }
  }

  async function commitOrder(nextList: PluginConfig[]) {
    try {
      await api.reorderPlugins(nextList.map((p) => p.id));
      onRefresh();
      onToast('Plugin priority order updated.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Reorder failed', 'error');
    }
  }

  function handleDrop(targetId: string) {
    if (!dragId || dragId === targetId) return;
    const next = [...plugins];
    const fromIdx = next.findIndex((p) => p.id === dragId);
    const toIdx = next.findIndex((p) => p.id === targetId);
    if (fromIdx === -1 || toIdx === -1) return;
    const [moved] = next.splice(fromIdx, 1);
    next.splice(toIdx, 0, moved);
    setDragId(null);
    void commitOrder(next);
  }

  function movePlugin(idx: number, delta: -1 | 1) {
    const target = idx + delta;
    if (target < 0 || target >= plugins.length) return;
    const next = [...plugins];
    const [moved] = next.splice(idx, 1);
    next.splice(target, 0, moved);
    void commitOrder(next);
  }

  async function handleToggle(plugin: PluginConfig, field: 'enabled' | 'injectCookies') {
    try {
      await api.updatePlugin(plugin.id, { [field]: !plugin[field] });
      onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Update failed', 'error');
    }
  }

  function openConfig(plugin: PluginConfig) {
    setEditingPlugin(plugin);
    setPatternsText(plugin.urlPatterns.join('\n'));
    setOutputSubdir(plugin.outputSubdir);
    setQuality(plugin.options.quality || '');
    setWriteInfoJson(Boolean(plugin.options.writeInfoJson));
    setEmbedMetadata(Boolean(plugin.options.embedMetadata));
    setExtractAudio(Boolean(plugin.options.extractAudio));
    setSortByExtension(
      plugin.options.sortByExtension !== undefined
        ? plugin.options.sortByExtension
        : plugin.engine === 'files',
    );
    const rules = plugin.options.extensionRoutes || FALLBACK_EXTENSION_RULES;
    setExtensionRoutes(
      rules.map((r) => ({
        folder: r.folder,
        extensionsText: r.extensions.join(', '),
      })),
    );
  }

  async function saveConfig(e: React.FormEvent) {
    e.preventDefault();
    if (!editingPlugin) return;
    try {
      const urlPatterns = patternsText
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean);

      const parsedRules: ExtensionFolderRule[] = extensionRoutes
        .map((r) => ({
          folder: r.folder.trim(),
          extensions: r.extensionsText
            .split(',')
            .map((ext) => ext.trim().toLowerCase())
            .filter(Boolean)
            .map((ext) => (ext.startsWith('.') ? ext : `.${ext}`)),
        }))
        .filter((r) => r.folder && r.extensions.length > 0);

      await api.updatePlugin(editingPlugin.id, {
        urlPatterns,
        outputSubdir: outputSubdir.trim() || '.',
        options: {
          ...editingPlugin.options,
          quality: quality.trim() || undefined,
          writeInfoJson,
          embedMetadata,
          extractAudio,
          sortByExtension: editingPlugin.engine === 'files' ? sortByExtension : editingPlugin.options.sortByExtension,
          extensionRoutes: editingPlugin.engine === 'files' ? parsedRules : editingPlugin.options.extensionRoutes,
        },
      });
      setEditingPlugin(null);
      onRefresh();
      onToast(`Saved settings for ${editingPlugin.name}.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to save plugin settings', 'error');
    }
  }

  const ytDep = deps.find((d) => d.id === 'yt-dlp');
  const galDep = deps.find((d) => d.id === 'gallery-dl');

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-base font-semibold text-slate-100">Plugin Priority & URL Routing</h2>
          <p className="mt-0.5 text-xs text-slate-400">
            Drag rows to reorder evaluation priority. Incoming URLs are claimed by the first enabled plugin whose pattern matches.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {(ytDep || galDep) && (
            <div className="hidden items-center gap-2 font-mono text-[11px] text-slate-400 xl:flex">
              <span>
                yt-dlp: {ytDep?.installedVersion || (ytDep?.latestVersion ? `latest ${ytDep.latestVersion}` : 'container')}
              </span>
              <span>·</span>
              <span>
                gallery-dl: {galDep?.installedVersion || (galDep?.latestVersion ? `latest ${galDep.latestVersion}` : 'container')}
              </span>
            </div>
          )}
          <button
            type="button"
            disabled={updatingDeps}
            onClick={handleQuickUpdateExtractors}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-[#111827] px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            {updatingDeps ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" />
            )}
            <span>{updatingDeps ? 'Updating...' : 'Update yt-dlp & gallery-dl'}</span>
          </button>
        </div>
      </div>

      {/* Live URL Pattern Tester */}
      <div className="rounded-lg border border-slate-800 bg-[#111827] p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
            <input
              type="text"
              value={testUrl}
              onChange={(e) => setTestUrl(e.target.value)}
              placeholder="Test URL routing (e.g. https://www.patreon.com/posts/12345 or https://site.com/photo.png)"
              className="w-full rounded-md border border-slate-800 bg-[#0B0F17] py-2 pl-9 pr-3 font-mono text-xs text-slate-100 placeholder:text-slate-600 focus:border-blue-500 focus:outline-none"
            />
          </div>
          {matchPreview && matchPreview.valid && matchPreview.matchedPlugin && (
            <div className="flex items-center gap-2 text-xs text-emerald-400 whitespace-nowrap">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>
                Winner: <strong>{matchPreview.matchedPlugin.name}</strong> (#{matchPreview.matchedPlugin.priority})
              </span>
            </div>
          )}
        </div>
        {matchPreview && !matchPreview.valid && (
          <p className="mt-2 text-xs text-red-400">{matchPreview.error}</p>
        )}
      </div>

      {/* Draggable Plugin Stack */}
      <div className="divide-y divide-slate-800 overflow-hidden rounded-lg border border-slate-800 bg-[#111827]">
        {plugins.map((plugin, idx) => {
          const evalRow = matchPreview?.pluginEvaluations.find((e) => e.id === plugin.id);
          const isWinner = matchPreview?.matchedPlugin?.id === plugin.id;
          const fileRules = plugin.engine === 'files'
            ? plugin.options.extensionRoutes || FALLBACK_EXTENSION_RULES
            : null;

          return (
            <div
              key={plugin.id}
              draggable
              onDragStart={() => setDragId(plugin.id)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={() => handleDrop(plugin.id)}
              onDragEnd={() => setDragId(null)}
              className={`flex flex-col gap-4 px-4 py-4 transition-colors lg:flex-row lg:items-center lg:justify-between ${
                dragId === plugin.id
                  ? 'bg-slate-800/70 opacity-70'
                  : isWinner
                    ? 'bg-blue-500/5'
                    : 'hover:bg-slate-800/30'
              }`}
            >
              <div className="flex items-start gap-3">
                <div
                  className="mt-1 cursor-grab text-slate-500 hover:text-slate-300"
                  title="Drag to reorder priority"
                >
                  <GripVertical className="h-4 w-4" />
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-semibold text-slate-400 tabular-nums">
                      #{plugin.priority}
                    </span>
                    <span className="text-sm font-semibold text-slate-100">{plugin.name}</span>
                    <span className="text-xs text-slate-500">·</span>
                    <span className="font-mono text-xs text-slate-400">
                      {plugin.outputSubdir === '.' ? '/downloads/' : `${plugin.outputSubdir}/`}
                    </span>
                    {isWinner && (
                      <span className="text-xs font-medium text-blue-400">
                        · Matched ({evalRow?.matchedPattern})
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-xs text-slate-400">{plugin.description}</p>
                  <div className="mt-1.5 font-mono text-[11px] text-slate-500">
                    Patterns: {plugin.urlPatterns.join(', ')}
                  </div>
                  {fileRules && plugin.options.sortByExtension !== false && (
                    <div className="mt-1.5 flex items-center gap-1.5 text-[11px] text-slate-400">
                      <FolderTree className="h-3.5 w-3.5 shrink-0 text-blue-400" />
                      <span>
                        Extension folders: {fileRules.map((r) => r.folder).join(' · ')} · Other
                      </span>
                    </div>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 pl-7 lg:pl-0 shrink-0">
                <div className="flex items-center rounded border border-slate-800 bg-[#0B0F17]">
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => movePlugin(idx, -1)}
                    title="Move priority up"
                    className="p-1.5 text-slate-400 hover:text-slate-100 disabled:opacity-30"
                  >
                    <ArrowUp className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === plugins.length - 1}
                    onClick={() => movePlugin(idx, 1)}
                    title="Move priority down"
                    className="border-l border-slate-800 p-1.5 text-slate-400 hover:text-slate-100 disabled:opacity-30"
                  >
                    <ArrowDown className="h-3.5 w-3.5" />
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => handleToggle(plugin, 'injectCookies')}
                  className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-1.5 text-[11px] font-medium transition-colors whitespace-nowrap ${
                    plugin.injectCookies
                      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                      : 'border-slate-700 bg-slate-800/70 text-slate-400'
                  }`}
                >
                  <KeyRound className="h-3 w-3" />
                  <span>{plugin.injectCookies ? 'Cookies On' : 'Cookies Off'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleToggle(plugin, 'enabled')}
                  className={`rounded border px-2.5 py-1.5 text-[11px] font-medium transition-colors whitespace-nowrap ${
                    plugin.enabled
                      ? 'border-blue-500/40 bg-blue-500/10 text-blue-300'
                      : 'border-slate-700 bg-slate-800/70 text-slate-400'
                  }`}
                >
                  {plugin.enabled ? 'Enabled' : 'Disabled'}
                </button>

                <button
                  type="button"
                  onClick={() => openConfig(plugin)}
                  className="inline-flex items-center gap-1 rounded border border-slate-700 px-2.5 py-1.5 text-[11px] font-medium text-slate-300 hover:bg-slate-800 whitespace-nowrap"
                >
                  <SlidersHorizontal className="h-3 w-3" />
                  <span>Configure</span>
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Configure Plugin Drawer */}
      {editingPlugin && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-xs">
          <div className="flex h-full w-full max-w-xl flex-col border-l border-slate-800 bg-[#111827] shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-800 px-6 py-4">
              <div>
                <h3 className="text-base font-semibold text-slate-100">{editingPlugin.name}</h3>
                <p className="mt-0.5 text-xs text-slate-400">
                  Engine: {editingPlugin.engine} · Priority #{editingPlugin.priority}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingPlugin(null)}
                className="rounded p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={saveConfig} className="flex-1 space-y-5 overflow-y-auto p-6">
              <div>
                <label htmlFor="plugin-subdir" className="block text-xs font-medium text-slate-300">
                  Output Base Directory (use <span className="font-mono">.</span> to sort directly into Downloads root)
                </label>
                <input
                  id="plugin-subdir"
                  type="text"
                  value={outputSubdir}
                  onChange={(e) => setOutputSubdir(e.target.value)}
                  className="mt-1.5 w-full rounded-md border border-slate-800 bg-[#0B0F17] px-3 py-2 font-mono text-xs text-slate-100 focus:border-blue-500 focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="plugin-patterns" className="block text-xs font-medium text-slate-300">
                  URL Match Patterns (one per line, * wildcards supported)
                </label>
                <textarea
                  id="plugin-patterns"
                  rows={5}
                  value={patternsText}
                  onChange={(e) => setPatternsText(e.target.value)}
                  className="mt-1.5 w-full rounded-md border border-slate-800 bg-[#0B0F17] px-3 py-2 font-mono text-xs text-slate-100 focus:border-blue-500 focus:outline-none"
                />
              </div>

              {editingPlugin.engine === 'files' && (
                <div className="space-y-3 border-t border-slate-800 pt-4">
                  <div className="flex items-center justify-between">
                    <label className="flex items-center gap-2.5 text-xs font-medium text-slate-200">
                      <input
                        type="checkbox"
                        checked={sortByExtension}
                        onChange={(e) => setSortByExtension(e.target.checked)}
                        className="h-4 w-4 rounded border-slate-700 bg-[#0B0F17]"
                      />
                      <span>Route files into subfolders by extension</span>
                    </label>
                    <button
                      type="button"
                      onClick={() =>
                        setExtensionRoutes((prev) => [
                          ...prev,
                          { folder: 'Custom', extensionsText: '.cbz, .cbr' },
                        ])
                      }
                      className="inline-flex items-center gap-1 rounded border border-slate-700 px-2.5 py-1 text-[11px] text-slate-200 hover:bg-slate-800"
                    >
                      <Plus className="h-3 w-3" />
                      <span>Add Folder Rule</span>
                    </button>
                  </div>

                  {sortByExtension && (
                    <div className="space-y-2">
                      {extensionRoutes.map((rule, rIdx) => (
                        <div key={rIdx} className="flex items-center gap-2">
                          <input
                            type="text"
                            value={rule.folder}
                            onChange={(e) => {
                              const next = [...extensionRoutes];
                              next[rIdx] = { ...next[rIdx], folder: e.target.value };
                              setExtensionRoutes(next);
                            }}
                            placeholder="Folder"
                            className="w-32 rounded border border-slate-800 bg-[#0B0F17] px-2.5 py-1.5 text-xs text-slate-100 focus:border-blue-500 focus:outline-none"
                          />
                          <input
                            type="text"
                            value={rule.extensionsText}
                            onChange={(e) => {
                              const next = [...extensionRoutes];
                              next[rIdx] = { ...next[rIdx], extensionsText: e.target.value };
                              setExtensionRoutes(next);
                            }}
                            placeholder=".jpg, .png, .webp"
                            className="flex-1 rounded border border-slate-800 bg-[#0B0F17] px-2.5 py-1.5 font-mono text-[11px] text-slate-200 focus:border-blue-500 focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setExtensionRoutes((prev) => prev.filter((_, i) => i !== rIdx))
                            }
                            className="rounded p-1.5 text-slate-400 hover:bg-slate-800 hover:text-red-400"
                            title="Remove rule"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ))}
                      <p className="text-[11px] text-slate-500">
                        Unmatched extensions go to <span className="font-mono">Other/</span>.
                      </p>
                    </div>
                  )}
                </div>
              )}

              {editingPlugin.engine === 'yt-dlp' && (
                <div>
                  <label htmlFor="plugin-quality" className="block text-xs font-medium text-slate-300">
                    yt-dlp Format Selector
                  </label>
                  <input
                    id="plugin-quality"
                    type="text"
                    value={quality}
                    onChange={(e) => setQuality(e.target.value)}
                    placeholder="bestvideo+bestaudio/best"
                    className="mt-1.5 w-full rounded-md border border-slate-800 bg-[#0B0F17] px-3 py-2 font-mono text-xs text-slate-100 focus:border-blue-500 focus:outline-none"
                  />
                </div>
              )}

              <div className="space-y-2.5 border-t border-slate-800 pt-4 text-xs">
                <label className="flex items-center gap-2.5 text-slate-200">
                  <input
                    type="checkbox"
                    checked={writeInfoJson}
                    onChange={(e) => setWriteInfoJson(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-700 bg-[#0B0F17]"
                  />
                  <span>Write metadata sidecar (.meta.json / .info.json)</span>
                </label>
                {editingPlugin.engine === 'yt-dlp' && (
                  <>
                    <label className="flex items-center gap-2.5 text-slate-200">
                      <input
                        type="checkbox"
                        checked={embedMetadata}
                        onChange={(e) => setEmbedMetadata(e.target.checked)}
                        className="h-4 w-4 rounded border-slate-700 bg-[#0B0F17]"
                      />
                      <span>Embed media tags & thumbnail metadata</span>
                    </label>
                    <label className="flex items-center gap-2.5 text-slate-200">
                      <input
                        type="checkbox"
                        checked={extractAudio}
                        onChange={(e) => setExtractAudio(e.target.checked)}
                        className="h-4 w-4 rounded border-slate-700 bg-[#0B0F17]"
                      />
                      <span>Extract audio track only (-x)</span>
                    </label>
                  </>
                )}
              </div>

              <div className="flex items-center justify-end gap-3 border-t border-slate-800 pt-4">
                <button
                  type="button"
                  onClick={() => setEditingPlugin(null)}
                  className="rounded-md border border-slate-700 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-md bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-500"
                >
                  Save Plugin Config
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
