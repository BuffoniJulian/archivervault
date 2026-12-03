import {
  CalendarClock,
  FolderOpen,
  KeyRound,
  Layers,
  ListChecks,
  Menu,
  Plus,
  Settings,
  Terminal,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { AddUrlModal } from './components/AddUrlModal.tsx';
import { ConsoleView } from './components/ConsoleView.tsx';
import { CookiesView } from './components/CookiesView.tsx';
import { LibraryView } from './components/LibraryView.tsx';
import { PluginsView } from './components/PluginsView.tsx';
import { QueueView } from './components/QueueView.tsx';
import { SchedulerView } from './components/SchedulerView.tsx';
import { SettingsView } from './components/SettingsView.tsx';
import type {
  AppSettings,
  CookieProfileSummary,
  DownloadJob,
  PluginConfig,
  RuntimeCapabilities,
  ScheduleEntry,
  ServerLogEntry,
} from './types.ts';
import { api } from './utils/api.ts';

type ActiveTab =
  | 'queue'
  | 'cookies'
  | 'scheduler'
  | 'plugins'
  | 'library'
  | 'console'
  | 'settings';

const NAV_ITEMS: Array<{
  id: ActiveTab;
  label: string;
  icon: typeof ListChecks;
}> = [
  { id: 'queue', label: 'Queue & Submit', icon: ListChecks },
  { id: 'cookies', label: 'Cookie Vaults', icon: KeyRound },
  { id: 'scheduler', label: 'Scheduler', icon: CalendarClock },
  { id: 'plugins', label: 'Plugins', icon: Layers },
  { id: 'library', label: 'Archive Library', icon: FolderOpen },
  { id: 'console', label: 'Server Console', icon: Terminal },
  { id: 'settings', label: 'Settings & Cosmos', icon: Settings },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('queue');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [libraryPath, setLibraryPath] = useState('');

  const [jobs, setJobs] = useState<DownloadJob[]>([]);
  const [cookieProfiles, setCookieProfiles] = useState<CookieProfileSummary[]>([]);
  const [plugins, setPlugins] = useState<PluginConfig[]>([]);
  const [schedules, setSchedules] = useState<ScheduleEntry[]>([]);
  const [logs, setLogs] = useState<ServerLogEntry[]>([]);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [capabilities, setCapabilities] = useState<RuntimeCapabilities | null>(null);
  const [loading, setLoading] = useState(true);

  const [toast, setToast] = useState<{ id: number; message: string; kind: 'info' | 'error' } | null>(
    null,
  );

  const showToast = useCallback((message: string, kind: 'info' | 'error' = 'info') => {
    const id = Date.now();
    setToast({ id, message, kind });
    setTimeout(() => {
      setToast((prev) => (prev?.id === id ? null : prev));
    }, 3600);
  }, []);

  const refreshAll = useCallback(async () => {
    try {
      const [jobsRes, cookiesRes, pluginsRes, schedulesRes, logsRes, settingsRes, healthRes] =
        await Promise.all([
          api.getJobs(),
          api.getCookies(),
          api.getPlugins(),
          api.getSchedules(),
          api.getLogs(),
          api.getSettings(),
          api.getHealth(),
        ]);
      setJobs(jobsRes.jobs);
      setCookieProfiles(cookiesRes.profiles);
      setPlugins(pluginsRes.plugins);
      setSchedules(schedulesRes.schedules);
      setLogs(logsRes.logs);
      setSettings(settingsRes.settings);
      setCapabilities(healthRes.capabilities);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to load workspace data', 'error');
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    void refreshAll();
  }, [refreshAll]);

  // Real-time Server-Sent Events for live progress, logs, and schedules
  useEffect(() => {
    const es = new EventSource('/api/events');
    es.onmessage = (evt) => {
      try {
        const parsed = JSON.parse(evt.data) as { type: string; payload: unknown };
        if (parsed.type === 'job:updated') {
          const updatedJob = parsed.payload as DownloadJob;
          setJobs((prev) => {
            const idx = prev.findIndex((j) => j.id === updatedJob.id);
            if (idx === -1) return [updatedJob, ...prev];
            const copy = [...prev];
            copy[idx] = updatedJob;
            return copy;
          });
        } else if (parsed.type === 'log:appended') {
          const logEntry = parsed.payload as ServerLogEntry;
          setLogs((prev) => [logEntry, ...prev].slice(0, 500));
        } else if (parsed.type === 'schedule:updated') {
          const updatedSched = parsed.payload as ScheduleEntry;
          setSchedules((prev) =>
            prev.map((s) => (s.id === updatedSched.id ? updatedSched : s)),
          );
        }
      } catch {
        // Ignore keepalive or malformed events
      }
    };
    return () => es.close();
  }, []);

  const activeNav = NAV_ITEMS.find((n) => n.id === activeTab)!;

  function renderSidebarContent(onSelect?: () => void) {
    const activeJobCount = jobs.filter((j) => j.status === 'queued' || j.status === 'running').length;
    return (
      <div className="flex h-full flex-col">
        <div className="flex h-16 items-center border-b border-slate-800 px-6">
          <span className="text-lg font-bold tracking-tight text-slate-100 whitespace-nowrap">
            ArchiverVault
          </span>
        </div>

        <nav className="flex-1 space-y-1 p-3" aria-label="Primary Navigation">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveTab(item.id);
                  onSelect?.();
                }}
                className={`flex w-full items-center justify-between rounded-md px-3 py-2.5 text-left text-xs font-medium transition-colors whitespace-nowrap ${
                  isActive
                    ? 'bg-slate-800/90 text-slate-100'
                    : 'text-slate-400 hover:bg-slate-800/40 hover:text-slate-200'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className={`h-4 w-4 shrink-0 ${isActive ? 'text-blue-400' : 'text-slate-500'}`} />
                  <span>{item.label}</span>
                </span>
                {item.id === 'queue' && activeJobCount > 0 && (
                  <span className="font-mono text-[11px] text-blue-400 tabular-nums">
                    {activeJobCount}
                  </span>
                )}
                {item.id === 'cookies' && cookieProfiles.length > 0 && (
                  <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                    {cookieProfiles.length}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="border-t border-slate-800 px-4 py-3 text-[11px] text-slate-500">
          <div>Standalone Archiver</div>
          <div className="mt-0.5 truncate font-mono text-slate-400">
            {settings ? `Concurrency: ${settings.maxConcurrentJobs} · Cookies Ready` : 'Cookie-Editor Ready'}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen bg-[#0B0F17] text-slate-100">
      {/* Desktop Sidebar */}
      <aside className="hidden w-64 shrink-0 border-r border-slate-800 bg-[#0F1522] lg:block">
        {renderSidebarContent()}
      </aside>

      {/* Mobile Sidebar Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/70"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-10 w-64 border-r border-slate-800 bg-[#0F1522]">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              className="absolute right-3 top-4 rounded p-1.5 text-slate-400 hover:bg-slate-800"
              aria-label="Close navigation"
            >
              <X className="h-4 w-4" />
            </button>
            {renderSidebarContent(() => setMobileMenuOpen(false))}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Bar Contract: Breadcrumb / Title — Spacer — 1 Primary Action */}
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-8 border-b border-slate-800 bg-[#0B0F17]/95 px-6 backdrop-blur-xs">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="rounded p-1.5 text-slate-400 hover:bg-slate-800 lg:hidden"
              aria-label="Open navigation"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex items-center gap-2 text-sm truncate">
              <span className="font-medium text-slate-400 lg:hidden">ArchiverVault</span>
              <span className="text-slate-600 lg:hidden">/</span>
              <h1 className="font-semibold text-slate-100 truncate">{activeNav.label}</h1>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setAddModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-blue-500 whitespace-nowrap shrink-0"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add URL</span>
          </button>
        </header>

        <main className="flex-1 p-6">
          <div className="mx-auto max-w-6xl">
            {activeTab === 'queue' && (
              <QueueView
                jobs={jobs}
                cookieProfiles={cookieProfiles}
                loading={loading}
                onOpenAddModal={() => setAddModalOpen(true)}
                onOpenLibraryPath={(subdir) => {
                  setLibraryPath(subdir);
                  setActiveTab('library');
                }}
                onJobsChanged={() => void refreshAll()}
                onToast={showToast}
              />
            )}

            {activeTab === 'cookies' && (
              <CookiesView
                profiles={cookieProfiles}
                onRefresh={() => void refreshAll()}
                onToast={showToast}
              />
            )}

            {activeTab === 'scheduler' && (
              <SchedulerView
                schedules={schedules}
                plugins={plugins}
                cookieProfiles={cookieProfiles}
                onRefresh={() => void refreshAll()}
                onToast={showToast}
              />
            )}

            {activeTab === 'plugins' && (
              <PluginsView
                plugins={plugins}
                onRefresh={() => void refreshAll()}
                onToast={showToast}
              />
            )}

            {activeTab === 'library' && (
              <LibraryView initialPath={libraryPath} onToast={showToast} />
            )}

            {activeTab === 'console' && (
              <ConsoleView logs={logs} onRefresh={() => void refreshAll()} />
            )}

            {activeTab === 'settings' && (
              <SettingsView
                settings={settings}
                capabilities={capabilities}
                onRefresh={() => void refreshAll()}
                onToast={showToast}
              />
            )}
          </div>
        </main>
      </div>

      {/* Add URL Modal */}
      <AddUrlModal
        open={addModalOpen}
        onClose={() => setAddModalOpen(false)}
        plugins={plugins}
        cookieProfiles={cookieProfiles}
        onSubmitted={(count) => {
          showToast(`Queued ${count} URL${count === 1 ? '' : 's'} for archiving.`);
          void refreshAll();
        }}
        onError={(msg) => showToast(msg, 'error')}
      />

      {/* Toast Notification */}
      {toast && (
        <div
          role="status"
          className={`fixed bottom-5 right-5 z-50 rounded-md border px-4 py-2.5 text-xs font-medium shadow-xl ${
            toast.kind === 'error'
              ? 'border-red-500/40 bg-[#1F1215] text-red-200'
              : 'border-slate-700 bg-[#111827] text-slate-100'
          }`}
        >
          {toast.message}
        </div>
      )}
    </div>
  );
}
