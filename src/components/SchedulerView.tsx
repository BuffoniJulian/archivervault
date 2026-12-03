import {
  CalendarClock,
  KeyRound,
  Pencil,
  Play,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import type { CookieProfileSummary, PluginConfig, ScheduleEntry } from '../types.ts';
import { api, formatTimestamp } from '../utils/api.ts';

interface SchedulerViewProps {
  schedules: ScheduleEntry[];
  plugins: PluginConfig[];
  cookieProfiles: CookieProfileSummary[];
  onRefresh: () => void;
  onToast: (msg: string, kind?: 'info' | 'error') => void;
}

const PRESETS = [
  { label: 'Hourly', expression: '0 * * * *' },
  { label: 'Every 6 hours', expression: '0 */6 * * *' },
  { label: 'Every 12 hours', expression: '0 */12 * * *' },
  { label: 'Daily (Midnight)', expression: '0 0 * * *' },
  { label: 'Weekly (Sunday)', expression: '0 0 * * 0' },
];

export function SchedulerView({
  schedules,
  plugins,
  cookieProfiles,
  onRefresh,
  onToast,
}: SchedulerViewProps) {
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [presetLabel, setPresetLabel] = useState('Every 6 hours');
  const [cronExpression, setCronExpression] = useState('0 */6 * * *');
  const [cookieMode, setCookieMode] = useState<'auto' | 'manual' | 'none'>('auto');
  const [cookieProfileId, setCookieProfileId] = useState('');
  const [pluginOverrideId, setPluginOverrideId] = useState('');
  const [outputSubdir, setOutputSubdir] = useState('');

  const [cronStatus, setCronStatus] = useState<{
    valid: boolean;
    nextRunAt: string | null;
    error?: string;
  } | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!modalOpen) return;
    const timer = setTimeout(() => {
      api
        .validateCron(cronExpression)
        .then((res) => setCronStatus(res))
        .catch(() => setCronStatus(null));
    }, 180);
    return () => clearTimeout(timer);
  }, [modalOpen, cronExpression]);

  function openCreate() {
    setEditingId(null);
    setName('');
    setUrl('');
    setPresetLabel('Every 6 hours');
    setCronExpression('0 */6 * * *');
    setCookieMode('auto');
    setCookieProfileId('');
    setPluginOverrideId('');
    setOutputSubdir('');
    setModalOpen(true);
  }

  function openEdit(s: ScheduleEntry) {
    setEditingId(s.id);
    setName(s.name);
    setUrl(s.url);
    setPresetLabel(s.presetLabel);
    setCronExpression(s.cronExpression);
    setCookieMode(s.cookieMode);
    setCookieProfileId(s.cookieProfileId || '');
    setPluginOverrideId(s.pluginOverrideId || '');
    setOutputSubdir(s.outputSubdir || '');
    setModalOpen(true);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        name: name.trim(),
        url: url.trim(),
        cronExpression: cronExpression.trim(),
        presetLabel,
        pluginOverrideId: pluginOverrideId || null,
        cookieProfileId: cookieMode === 'manual' ? cookieProfileId || null : null,
        cookieMode,
        outputSubdir: outputSubdir.trim(),
        enabled: true,
      };
      if (editingId) {
        await api.updateSchedule(editingId, payload);
        onToast('Schedule updated.');
      } else {
        await api.createSchedule(payload);
        onToast('Schedule created.');
      }
      setModalOpen(false);
      onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to save schedule', 'error');
    } finally {
      setSaving(false);
    }
  }

  async function handleToggle(s: ScheduleEntry) {
    try {
      await api.updateSchedule(s.id, { enabled: !s.enabled });
      onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Toggle failed', 'error');
    }
  }

  async function handleRunNow(s: ScheduleEntry) {
    try {
      await api.runScheduleNow(s.id);
      onRefresh();
      onToast(`Triggered "${s.name}" and added URL to queue.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Run failed', 'error');
    }
  }

  async function handleDelete(s: ScheduleEntry) {
    try {
      await api.deleteSchedule(s.id);
      onRefresh();
      onToast(`Deleted schedule "${s.name}".`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Delete failed', 'error');
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-base font-semibold text-slate-100">Recurring Cron Scheduler</h2>
          <p className="mt-0.5 text-xs text-slate-400">
            Automatically re-queue channels, feeds, or private creator pages on presets or custom 5-field cron schedules.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-blue-500 whitespace-nowrap shrink-0"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>New Schedule</span>
        </button>
      </div>

      <div className="overflow-hidden rounded-lg border border-slate-800 bg-[#111827]">
        {schedules.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
            <CalendarClock className="h-8 w-8 text-slate-600" />
            <div className="mt-3 text-sm font-medium text-slate-200">
              No scheduled jobs configured
            </div>
            <p className="mt-1 max-w-md text-xs text-slate-400">
              Set up recurring archives for playlists, creator pages, or web snapshots with optional Cookie-Editor authentication.
            </p>
            <button
              type="button"
              onClick={openCreate}
              className="mt-4 inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-blue-500 whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Create First Schedule</span>
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-800 bg-[#0F1522] text-slate-400">
                  <th className="px-4 py-2.5 font-medium">Schedule & Target URL</th>
                  <th className="px-4 py-2.5 font-medium">Cadence / Cron</th>
                  <th className="px-4 py-2.5 font-medium">Cookies</th>
                  <th className="px-4 py-2.5 font-medium">Last / Next Run</th>
                  <th className="px-4 py-2.5 font-medium text-right">Runs</th>
                  <th className="px-4 py-2.5 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {schedules.map((s) => {
                  const boundProfile = s.cookieProfileId
                    ? cookieProfiles.find((c) => c.id === s.cookieProfileId)
                    : null;
                  return (
                    <tr key={s.id} className="transition-colors hover:bg-slate-800/35">
                      <td className="max-w-sm px-4 py-3 align-top">
                        <div className="font-medium text-slate-100">{s.name}</div>
                        <div className="mt-0.5 truncate font-mono text-[11px] text-slate-400" title={s.url}>
                          {s.url}
                        </div>
                      </td>
                      <td className="px-4 py-3 align-top whitespace-nowrap">
                        <div className="text-slate-200">{s.presetLabel}</div>
                        <div className="mt-0.5 font-mono text-[11px] text-slate-400">
                          {s.cronExpression}
                        </div>
                      </td>
                      <td className="px-4 py-3 align-top whitespace-nowrap">
                        {s.cookieMode === 'none' ? (
                          <span className="text-slate-500">Disabled</span>
                        ) : boundProfile ? (
                          <span className="inline-flex items-center gap-1.5 text-emerald-400">
                            <KeyRound className="h-3.5 w-3.5" />
                            <span>{boundProfile.name}</span>
                          </span>
                        ) : (
                          <span className="text-slate-300">Auto-match</span>
                        )}
                      </td>
                      <td className="px-4 py-3 align-top text-[11px] whitespace-nowrap">
                        <div className="text-slate-400">Last: {formatTimestamp(s.lastRunAt)}</div>
                        <div className="mt-0.5 text-slate-200">
                          Next: {s.enabled ? formatTimestamp(s.nextRunAt) : 'Paused'}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right align-top font-mono text-slate-200 tabular-nums">
                        {s.runCount}
                      </td>
                      <td className="px-4 py-3 text-right align-top whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleRunNow(s)}
                            className="inline-flex items-center gap-1 rounded border border-blue-500/40 bg-blue-500/10 px-2.5 py-1 text-[11px] font-medium text-blue-300 transition-colors hover:bg-blue-500/20"
                          >
                            <Play className="h-3 w-3" />
                            <span>Run Now</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleToggle(s)}
                            className={`rounded border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                              s.enabled
                                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                                : 'border-slate-700 bg-slate-800 text-slate-400'
                            }`}
                          >
                            {s.enabled ? 'Active' : 'Paused'}
                          </button>
                          <button
                            type="button"
                            onClick={() => openEdit(s)}
                            title="Edit schedule"
                            className="rounded p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(s)}
                            title="Delete schedule"
                            className="rounded p-1.5 text-slate-400 hover:bg-slate-800 hover:text-red-400"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Create / Edit Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-xl rounded-lg border border-slate-800 bg-[#111827] shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-800 px-6 py-4">
              <h3 className="text-base font-semibold text-slate-100">
                {editingId ? 'Edit Schedule' : 'Create Recurring Schedule'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-4 p-6">
              <div>
                <label htmlFor="sched-name" className="block text-xs font-medium text-slate-300">
                  Schedule Name
                </label>
                <input
                  id="sched-name"
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Daily Patreon Feed Check"
                  className="mt-1.5 w-full rounded-md border border-slate-800 bg-[#0B0F17] px-3 py-2 text-xs text-slate-100 focus:border-blue-500 focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="sched-url" className="block text-xs font-medium text-slate-300">
                  Target URL
                </label>
                <input
                  id="sched-url"
                  type="url"
                  required
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  placeholder="https://www.patreon.com/creator/posts"
                  className="mt-1.5 w-full rounded-md border border-slate-800 bg-[#0B0F17] px-3 py-2 font-mono text-xs text-slate-100 focus:border-blue-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300">Interval Presets</label>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {PRESETS.map((p) => (
                    <button
                      key={p.label}
                      type="button"
                      onClick={() => {
                        setPresetLabel(p.label);
                        setCronExpression(p.expression);
                      }}
                      className={`rounded border px-2.5 py-1 text-xs transition-colors ${
                        cronExpression === p.expression
                          ? 'border-blue-500 bg-blue-600/20 text-blue-300'
                          : 'border-slate-800 bg-[#0B0F17] text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label htmlFor="sched-cron" className="block text-xs font-medium text-slate-300">
                  Cron Expression (5-field)
                </label>
                <input
                  id="sched-cron"
                  type="text"
                  required
                  value={cronExpression}
                  onChange={(e) => {
                    setCronExpression(e.target.value);
                    const matchedPreset = PRESETS.find((p) => p.expression === e.target.value.trim());
                    setPresetLabel(matchedPreset ? matchedPreset.label : 'Custom Cron');
                  }}
                  className="mt-1.5 w-full rounded-md border border-slate-800 bg-[#0B0F17] px-3 py-2 font-mono text-xs text-slate-100 focus:border-blue-500 focus:outline-none"
                />
                {cronStatus && (
                  <div className={`mt-1.5 text-[11px] ${cronStatus.valid ? 'text-emerald-400' : 'text-red-400'}`}>
                    {cronStatus.valid
                      ? `Next scheduled execution: ${formatTimestamp(cronStatus.nextRunAt)}`
                      : cronStatus.error}
                  </div>
                )}
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="sched-cookie-mode" className="block text-xs font-medium text-slate-300">
                    Cookie Profile Binding
                  </label>
                  <select
                    id="sched-cookie-mode"
                    value={cookieMode === 'manual' ? `manual:${cookieProfileId}` : cookieMode}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === 'auto' || val === 'none') {
                        setCookieMode(val);
                        setCookieProfileId('');
                      } else if (val.startsWith('manual:')) {
                        setCookieMode('manual');
                        setCookieProfileId(val.slice(7));
                      }
                    }}
                    className="mt-1.5 w-full rounded-md border border-slate-800 bg-[#0B0F17] px-3 py-2 text-xs text-slate-100 focus:border-blue-500 focus:outline-none"
                  >
                    <option value="auto">Auto-match by domain</option>
                    <option value="none">No cookies</option>
                    {cookieProfiles.map((p) => (
                      <option key={p.id} value={`manual:${p.id}`}>
                        Bind: {p.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="sched-plugin" className="block text-xs font-medium text-slate-300">
                    Plugin Override
                  </label>
                  <select
                    id="sched-plugin"
                    value={pluginOverrideId}
                    onChange={(e) => setPluginOverrideId(e.target.value)}
                    className="mt-1.5 w-full rounded-md border border-slate-800 bg-[#0B0F17] px-3 py-2 text-xs text-slate-100 focus:border-blue-500 focus:outline-none"
                  >
                    <option value="">Automatic (Priority order)</option>
                    {plugins.map((p) => (
                      <option key={p.id} value={p.id}>
                        #{p.priority} {p.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex items-center justify-end gap-3 border-t border-slate-800 pt-4">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-md border border-slate-700 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving || (cronStatus !== null && !cronStatus.valid)}
                  className="rounded-md bg-blue-600 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {saving ? 'Saving...' : editingId ? 'Update Schedule' : 'Create Schedule'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
