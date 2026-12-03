import { KeyRound, Layers, Loader2, Plus, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { CookieProfileSummary, PluginConfig, UrlMatchPreview } from '../types.ts';
import { api } from '../utils/api.ts';

interface AddUrlModalProps {
  open: boolean;
  onClose: () => void;
  plugins: PluginConfig[];
  cookieProfiles: CookieProfileSummary[];
  onSubmitted: (count: number) => void;
  onError: (msg: string) => void;
}

export function AddUrlModal({
  open,
  onClose,
  plugins,
  cookieProfiles,
  onSubmitted,
  onError,
}: AddUrlModalProps) {
  const [urlText, setUrlText] = useState('');
  const [cookieMode, setCookieMode] = useState<'auto' | 'manual' | 'none'>('auto');
  const [cookieProfileId, setCookieProfileId] = useState<string>('');
  const [pluginOverrideId, setPluginOverrideId] = useState<string>('');
  const [outputSubdir, setOutputSubdir] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [preview, setPreview] = useState<UrlMatchPreview | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);

  const firstUrl = urlText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find(Boolean) || '';

  useEffect(() => {
    if (!open) return;
    if (!firstUrl) {
      setPreview(null);
      return;
    }

    const timer = setTimeout(() => {
      setPreviewLoading(true);
      api
        .previewUrl({
          url: firstUrl,
          cookieMode,
          cookieProfileId: cookieMode === 'manual' ? cookieProfileId || null : null,
          pluginOverrideId: pluginOverrideId || null,
        })
        .then((res) => setPreview(res))
        .catch(() => setPreview(null))
        .finally(() => setPreviewLoading(false));
    }, 220);

    return () => clearTimeout(timer);
  }, [open, firstUrl, cookieMode, cookieProfileId, pluginOverrideId]);

  if (!open) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const urls = urlText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    if (urls.length === 0) {
      onError('Enter at least one URL to archive.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await api.createJobs({
        urls,
        cookieMode,
        cookieProfileId: cookieMode === 'manual' ? cookieProfileId || null : null,
        pluginOverrideId: pluginOverrideId || null,
        outputSubdirOverride: outputSubdir.trim() || null,
      });
      setUrlText('');
      setOutputSubdir('');
      onSubmitted(res.jobs.length);
      onClose();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to queue URL(s).');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-url-title"
    >
      <div className="w-full max-w-2xl rounded-lg border border-slate-800 bg-[#111827] shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-6 py-4">
          <div>
            <h2 id="add-url-title" className="text-base font-semibold text-slate-100">
              Queue URLs for Archiving
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              Submit one or multiple URLs. Matching plugins and Cookie-Editor profiles resolve automatically.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1.5 text-slate-400 transition-colors hover:bg-slate-800 hover:text-slate-200"
            aria-label="Close modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-5 p-6">
          <div>
            <label htmlFor="archive-urls-input" className="block text-xs font-medium text-slate-300">
              Target URLs (one per line)
            </label>
            <textarea
              id="archive-urls-input"
              rows={3}
              value={urlText}
              onChange={(e) => setUrlText(e.target.value)}
              placeholder="https://www.patreon.com/posts/...&#10;https://example.com/media/photo.jpg"
              className="mt-1.5 w-full rounded-md border border-slate-800 bg-[#0B0F17] px-3 py-2.5 font-mono text-xs text-slate-100 placeholder:text-slate-600 focus:border-blue-500 focus:outline-none"
            />
          </div>

          {/* Live Route & Cookie Match Preview */}
          {firstUrl && (
            <div className="rounded-md border border-slate-800 bg-[#0B0F17] px-4 py-3 text-xs">
              {previewLoading ? (
                <div className="flex items-center gap-2 text-slate-400">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>Evaluating plugin priority and cookie domain rules...</span>
                </div>
              ) : preview && !preview.valid ? (
                <p className="text-red-400">{preview.error}</p>
              ) : preview ? (
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="flex items-start gap-2.5">
                    <Layers className="mt-0.5 h-3.5 w-3.5 shrink-0 text-blue-400" />
                    <div>
                      <div className="text-slate-400">Matched Plugin</div>
                      <div className="mt-0.5 font-medium text-slate-100">
                        {preview.matchedPlugin
                          ? `${preview.matchedPlugin.name} (#${preview.matchedPlugin.priority})`
                          : 'No active plugin'}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-start gap-2.5">
                    <KeyRound className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
                    <div>
                      <div className="text-slate-400">Cookie Authentication</div>
                      <div className="mt-0.5 font-medium text-slate-100">
                        {cookieMode === 'none'
                          ? 'Disabled for this job'
                          : preview.matchedCookieProfile
                            ? `${preview.matchedCookieProfile.name} (${preview.matchedCookieProfile.cookieCount} cookies)`
                            : 'No domain-matched profile'}
                      </div>
                    </div>
                  </div>
                </div>
              ) : null}
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-slate-300">
                Cookie Profile Strategy
              </label>
              <div className="mt-1.5 flex rounded-md border border-slate-800 bg-[#0B0F17] p-1">
                {(['auto', 'manual', 'none'] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setCookieMode(mode)}
                    className={`flex-1 rounded px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                      cookieMode === mode
                        ? 'bg-slate-800 text-slate-100'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {mode === 'auto' ? 'Auto Match' : mode === 'manual' ? 'Select Profile' : 'None'}
                  </button>
                ))}
              </div>
            </div>

            {cookieMode === 'manual' ? (
              <div>
                <label htmlFor="manual-cookie-select" className="block text-xs font-medium text-slate-300">
                  Specific Cookie Profile
                </label>
                <select
                  id="manual-cookie-select"
                  value={cookieProfileId}
                  onChange={(e) => setCookieProfileId(e.target.value)}
                  className="mt-1.5 w-full rounded-md border border-slate-800 bg-[#0B0F17] px-3 py-2 text-xs text-slate-100 focus:border-blue-500 focus:outline-none"
                >
                  <option value="">Choose a Cookie-Editor profile...</option>
                  {cookieProfiles
                    .filter((p) => p.enabled)
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.domains.join(', ')})
                      </option>
                    ))}
                </select>
              </div>
            ) : (
              <div>
                <label htmlFor="plugin-override-select" className="block text-xs font-medium text-slate-300">
                  Plugin Routing
                </label>
                <select
                  id="plugin-override-select"
                  value={pluginOverrideId}
                  onChange={(e) => setPluginOverrideId(e.target.value)}
                  className="mt-1.5 w-full rounded-md border border-slate-800 bg-[#0B0F17] px-3 py-2 text-xs text-slate-100 focus:border-blue-500 focus:outline-none"
                >
                  <option value="">Automatic (by priority order)</option>
                  {plugins
                    .filter((p) => p.enabled)
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        #{p.priority} {p.name}
                      </option>
                    ))}
                </select>
              </div>
            )}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            {cookieMode === 'manual' && (
              <div>
                <label htmlFor="plugin-override-select-2" className="block text-xs font-medium text-slate-300">
                  Plugin Routing
                </label>
                <select
                  id="plugin-override-select-2"
                  value={pluginOverrideId}
                  onChange={(e) => setPluginOverrideId(e.target.value)}
                  className="mt-1.5 w-full rounded-md border border-slate-800 bg-[#0B0F17] px-3 py-2 text-xs text-slate-100 focus:border-blue-500 focus:outline-none"
                >
                  <option value="">Automatic (by priority order)</option>
                  {plugins
                    .filter((p) => p.enabled)
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        #{p.priority} {p.name}
                      </option>
                    ))}
                </select>
              </div>
            )}

            <div className={cookieMode === 'manual' ? '' : 'sm:col-span-2'}>
              <label htmlFor="subdir-override" className="block text-xs font-medium text-slate-300">
                Custom Output Folder (optional)
              </label>
              <input
                id="subdir-override"
                type="text"
                value={outputSubdir}
                onChange={(e) => setOutputSubdir(e.target.value)}
                placeholder="Leave blank to use plugin default (e.g. Videos, Galleries)"
                className="mt-1.5 w-full rounded-md border border-slate-800 bg-[#0B0F17] px-3 py-2 text-xs text-slate-100 placeholder:text-slate-600 focus:border-blue-500 focus:outline-none"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-3 border-t border-slate-800 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-md border border-slate-700 px-4 py-2 text-xs font-medium text-slate-300 transition-colors hover:bg-slate-800 whitespace-nowrap"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || !firstUrl}
              className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap"
            >
              {submitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
              <span>Queue Archive Job</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
