import { Search, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { LogLevel, LogSource, ServerLogEntry } from '../types.ts';
import { api } from '../utils/api.ts';

interface ConsoleViewProps {
  logs: ServerLogEntry[];
  onRefresh: () => void;
}

export function ConsoleView({ logs, onRefresh }: ConsoleViewProps) {
  const [levelFilter, setLevelFilter] = useState<'all' | LogLevel>('all');
  const [sourceFilter, setSourceFilter] = useState<'all' | LogSource>('all');
  const [search, setSearch] = useState('');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return logs.filter((entry) => {
      if (levelFilter !== 'all' && entry.level !== levelFilter) return false;
      if (sourceFilter !== 'all' && entry.source !== sourceFilter) return false;
      if (!q) return true;
      return entry.message.toLowerCase().includes(q) || entry.source.toLowerCase().includes(q);
    });
  }, [logs, levelFilter, sourceFilter, search]);

  async function handleClear() {
    await api.clearLogs();
    onRefresh();
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-base font-semibold text-slate-100">Server Console Logs</h2>
          <p className="mt-0.5 text-xs text-slate-400">
            Live event stream for queue execution, plugin routing, cookie injection, and cron triggers.
          </p>
        </div>
        <button
          type="button"
          onClick={handleClear}
          className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-[#111827] px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-800 whitespace-nowrap shrink-0"
        >
          <Trash2 className="h-3.5 w-3.5" />
          <span>Clear Logs</span>
        </button>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center rounded border border-slate-800 bg-[#111827] p-0.5">
            {(['all', 'info', 'warn', 'error'] as const).map((lvl) => (
              <button
                key={lvl}
                type="button"
                onClick={() => setLevelFilter(lvl)}
                className={`rounded px-2.5 py-1 text-xs font-medium capitalize ${
                  levelFilter === lvl ? 'bg-slate-800 text-slate-100' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {lvl}
              </button>
            ))}
          </div>

          <select
            value={sourceFilter}
            onChange={(e) => setSourceFilter(e.target.value as 'all' | LogSource)}
            className="rounded border border-slate-800 bg-[#111827] px-2.5 py-1.5 text-xs text-slate-200 focus:border-blue-500 focus:outline-none"
          >
            <option value="all">All Sources</option>
            <option value="queue">Queue</option>
            <option value="plugin">Plugin</option>
            <option value="cookies">Cookies</option>
            <option value="scheduler">Scheduler</option>
            <option value="system">System</option>
          </select>
        </div>

        <div className="relative sm:w-64">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter log messages..."
            className="w-full rounded-md border border-slate-800 bg-[#111827] py-1.5 pl-8 pr-3 text-xs text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
          />
        </div>
      </div>

      <div className="max-h-[560px] overflow-y-auto rounded-lg border border-slate-800 bg-[#080B11] p-4 font-mono text-xs leading-relaxed">
        {filtered.length === 0 ? (
          <div className="py-12 text-center text-slate-500">No log entries match your filter.</div>
        ) : (
          <div className="space-y-1.5">
            {filtered.map((entry) => {
              const levelColor =
                entry.level === 'error'
                  ? 'text-red-400'
                  : entry.level === 'warn'
                    ? 'text-amber-400'
                    : 'text-emerald-400';
              return (
                <div key={entry.id} className="flex flex-col gap-1 border-b border-slate-900 pb-1.5 sm:flex-row sm:gap-3">
                  <span className="shrink-0 text-slate-500 tabular-nums">
                    {new Date(entry.timestamp).toLocaleTimeString()}
                  </span>
                  <span className={`w-12 shrink-0 uppercase ${levelColor}`}>{entry.level}</span>
                  <span className="w-20 shrink-0 text-blue-400">[{entry.source}]</span>
                  <span className="break-all text-slate-200">{entry.message}</span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
