import {
  AlertCircle,
  CheckCircle2,
  Clock,
  FolderOpen,
  KeyRound,
  Loader2,
  Plus,
  RotateCcw,
  Search,
  Trash2,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import type { CookieProfileSummary, DownloadJob, JobStatus } from '../types.ts';
import { api, formatBytes, formatTimestamp } from '../utils/api.ts';

interface QueueViewProps {
  jobs: DownloadJob[];
  cookieProfiles: CookieProfileSummary[];
  loading: boolean;
  onOpenAddModal: () => void;
  onOpenLibraryPath: (subdir: string) => void;
  onJobsChanged: () => void;
  onToast: (message: string, kind?: 'info' | 'error') => void;
}

type StatusFilter = 'all' | JobStatus;

export function QueueView({
  jobs,
  cookieProfiles,
  loading,
  onOpenAddModal,
  onOpenLibraryPath,
  onJobsChanged,
  onToast,
}: QueueViewProps) {
  const [filter, setFilter] = useState<StatusFilter>('all');
  const [search, setSearch] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  const counts = useMemo(() => {
    let queued = 0;
    let running = 0;
    let completed = 0;
    let failed = 0;
    for (const j of jobs) {
      if (j.status === 'queued') queued += 1;
      else if (j.status === 'running') running += 1;
      else if (j.status === 'completed') completed += 1;
      else if (j.status === 'failed') failed += 1;
    }
    return { queued, running, completed, failed };
  }, [jobs]);

  const filteredJobs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return jobs.filter((job) => {
      if (filter !== 'all' && job.status !== filter) return false;
      if (!q) return true;
      return (
        job.url.toLowerCase().includes(q) ||
        job.title.toLowerCase().includes(q) ||
        job.pluginName.toLowerCase().includes(q) ||
        (job.cookieProfileName || '').toLowerCase().includes(q)
      );
    });
  }, [jobs, filter, search]);

  async function handleRetry(id: string) {
    setBusyId(id);
    try {
      await api.retryJob(id);
      onJobsChanged();
      onToast('Job re-queued.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Retry failed', 'error');
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete(id: string) {
    setBusyId(id);
    try {
      await api.deleteJob(id);
      onJobsChanged();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Delete failed', 'error');
    } finally {
      setBusyId(null);
    }
  }

  async function handleClearFinished() {
    try {
      await api.clearFinishedJobs();
      onJobsChanged();
      onToast('Cleared completed and failed jobs.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to clear jobs', 'error');
    }
  }

  function renderStatusLabel(job: DownloadJob) {
    switch (job.status) {
      case 'running':
        return (
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-400">
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            <span>Running</span>
          </span>
        );
      case 'queued':
        return (
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-400">
            <Clock className="h-3.5 w-3.5" />
            <span>Queued</span>
          </span>
        );
      case 'completed':
        return (
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-400">
            <CheckCircle2 className="h-3.5 w-3.5" />
            <span>Completed</span>
          </span>
        );
      case 'failed':
        return (
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-red-400">
            <AlertCircle className="h-3.5 w-3.5" />
            <span>Failed</span>
          </span>
        );
    }
  }

  return (
    <div className="space-y-6">
      {/* Summary Strip */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="rounded-lg border border-slate-800 bg-[#111827] px-4 py-3.5">
          <div className="text-xs text-slate-400">Active & Queued</div>
          <div className="mt-1 font-mono text-2xl font-semibold text-slate-100 tabular-nums">
            {counts.running + counts.queued}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            {counts.running} running · {counts.queued} waiting
          </div>
        </div>
        <div className="rounded-lg border border-slate-800 bg-[#111827] px-4 py-3.5">
          <div className="text-xs text-slate-400">Archived Jobs</div>
          <div className="mt-1 font-mono text-2xl font-semibold text-emerald-400 tabular-nums">
            {counts.completed}
          </div>
          <div className="mt-1 text-xs text-slate-500">Saved to downloads folder</div>
        </div>
        <div className="rounded-lg border border-slate-800 bg-[#111827] px-4 py-3.5">
          <div className="text-xs text-slate-400">Failed Attempts</div>
          <div className="mt-1 font-mono text-2xl font-semibold text-red-400 tabular-nums">
            {counts.failed}
          </div>
          <div className="mt-1 text-xs text-slate-500">Ready for one-click retry</div>
        </div>
        <div className="rounded-lg border border-slate-800 bg-[#111827] px-4 py-3.5">
          <div className="text-xs text-slate-400">Cookie Vaults</div>
          <div className="mt-1 font-mono text-2xl font-semibold text-slate-100 tabular-nums">
            {cookieProfiles.filter((p) => p.enabled).length}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            {cookieProfiles.reduce((acc, p) => acc + p.cookieCount, 0)} active cookies
          </div>
        </div>
      </div>

      {/* Filter & Search Toolbar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-1 rounded-md border border-slate-800 bg-[#111827] p-1">
          {(
            [
              { id: 'all', label: `All (${jobs.length})` },
              { id: 'running', label: `Running (${counts.running})` },
              { id: 'queued', label: `Queued (${counts.queued})` },
              { id: 'completed', label: `Completed (${counts.completed})` },
              { id: 'failed', label: `Failed (${counts.failed})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`rounded px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                filter === tab.id
                  ? 'bg-slate-800 text-slate-100'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <div className="relative flex-1 sm:w-64">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter URL, plugin, or cookie..."
              className="w-full rounded-md border border-slate-800 bg-[#111827] py-1.5 pl-8 pr-3 text-xs text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
            />
          </div>
          {(counts.completed > 0 || counts.failed > 0) && (
            <button
              type="button"
              onClick={handleClearFinished}
              className="rounded-md border border-slate-800 bg-[#111827] px-3 py-1.5 text-xs font-medium text-slate-300 transition-colors hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              Clear Finished
            </button>
          )}
        </div>
      </div>

      {/* Queue Data Table */}
      <div className="overflow-hidden rounded-lg border border-slate-800 bg-[#111827]">
        {loading ? (
          <div className="divide-y divide-slate-800/80">
            {[0, 1, 2].map((idx) => (
              <div key={idx} className="flex items-center justify-between px-4 py-3.5">
                <div className="h-4 w-1/3 animate-pulse rounded bg-slate-800" />
                <div className="h-4 w-24 animate-pulse rounded bg-slate-800" />
              </div>
            ))}
          </div>
        ) : filteredJobs.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
            <div className="text-sm font-medium text-slate-200">
              {jobs.length === 0 ? 'Download queue is empty' : 'No jobs match your filter'}
            </div>
            <p className="mt-1 max-w-md text-xs text-slate-400">
              {jobs.length === 0
                ? 'Submit any media or webpage URL to route it through your priority plugins and Cookie-Editor vaults.'
                : 'Try switching status tabs or clearing your search query.'}
            </p>
            {jobs.length === 0 && (
              <button
                type="button"
                onClick={onOpenAddModal}
                className="mt-4 inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-blue-500 whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add First URL</span>
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-800 bg-[#0F1522] text-slate-400">
                  <th className="px-4 py-2.5 font-medium">Target & Metadata</th>
                  <th className="px-4 py-2.5 font-medium">Cookies</th>
                  <th className="px-4 py-2.5 font-medium">Status</th>
                  <th className="px-4 py-2.5 font-medium text-right">Size / Progress</th>
                  <th className="px-4 py-2.5 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {filteredJobs.map((job) => (
                  <tr
                    key={job.id}
                    className="transition-colors hover:bg-slate-800/35"
                  >
                    <td className="max-w-md px-4 py-3 align-top">
                      <div className="truncate font-medium text-slate-100" title={job.title}>
                        {job.title}
                      </div>
                      <div className="mt-0.5 truncate font-mono text-[11px] text-slate-400" title={job.url}>
                        {job.url}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                        <span>{job.pluginName}</span>
                        <span aria-hidden="true">·</span>
                        <span>{job.outputSubdir}</span>
                        <span aria-hidden="true">·</span>
                        <span>{formatTimestamp(job.createdAt)}</span>
                      </div>
                      {job.errorMessage && (
                        <div className="mt-1.5 text-[11px] text-red-400">
                          {job.errorMessage}
                        </div>
                      )}
                    </td>

                    <td className="px-4 py-3 align-top whitespace-nowrap">
                      {job.cookieProfileName ? (
                        <span className="inline-flex items-center gap-1.5 text-slate-200">
                          <KeyRound className="h-3.5 w-3.5 text-emerald-400" />
                          <span>{job.cookieProfileName}</span>
                        </span>
                      ) : (
                        <span className="text-slate-500">None</span>
                      )}
                    </td>

                    <td className="px-4 py-3 align-top whitespace-nowrap">
                      {renderStatusLabel(job)}
                    </td>

                    <td className="px-4 py-3 text-right align-top whitespace-nowrap">
                      <div className="font-mono text-slate-200 tabular-nums">
                        {job.status === 'completed'
                          ? formatBytes(job.fileSize)
                          : `${job.progress}%`}
                      </div>
                      {job.status === 'running' && (
                        <div className="ml-auto mt-1.5 h-1.5 w-24 overflow-hidden rounded-full bg-slate-800">
                          <div
                            className="h-full bg-blue-500 transition-all duration-200"
                            style={{ width: `${job.progress}%` }}
                          />
                        </div>
                      )}
                    </td>

                    <td className="px-4 py-3 text-right align-top whitespace-nowrap">
                      <div className="inline-flex items-center justify-end gap-1">
                        {job.status === 'completed' && job.outputPath && (
                          <button
                            type="button"
                            onClick={() => {
                              const parts = job.outputPath!.split('/');
                              parts.pop();
                              onOpenLibraryPath(parts.join('/'));
                            }}
                            title="Open in Archive Library"
                            className="rounded p-1.5 text-slate-400 transition-colors hover:bg-slate-800 hover:text-slate-100"
                          >
                            <FolderOpen className="h-3.5 w-3.5" />
                          </button>
                        )}
                        {job.status === 'failed' && (
                          <button
                            type="button"
                            disabled={busyId === job.id}
                            onClick={() => handleRetry(job.id)}
                            title="Retry job"
                            className="rounded p-1.5 text-slate-400 transition-colors hover:bg-slate-800 hover:text-blue-400"
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={busyId === job.id}
                          onClick={() => handleDelete(job.id)}
                          title="Remove from queue"
                          className="rounded p-1.5 text-slate-400 transition-colors hover:bg-slate-800 hover:text-red-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
