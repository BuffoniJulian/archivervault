import {
  ChevronRight,
  Download,
  File,
  FileText,
  Film,
  Folder,
  FolderOpen,
  Grid,
  Image as ImageIcon,
  List,
  Music,
  Pencil,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { ArchiveEntry } from '../types.ts';
import { api, formatBytes, formatTimestamp } from '../utils/api.ts';

interface LibraryViewProps {
  initialPath: string;
  onToast: (msg: string, kind?: 'info' | 'error') => void;
}

type CategoryFilter = 'all' | 'image' | 'video' | 'audio' | 'document';

export function LibraryView({ initialPath, onToast }: LibraryViewProps) {
  const [currentPath, setCurrentPath] = useState(initialPath);
  const [entries, setEntries] = useState<ArchiveEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<CategoryFilter>('all');
  const [viewMode, setViewMode] = useState<'list' | 'grid'>('list');

  const [selectedFile, setSelectedFile] = useState<ArchiveEntry | null>(null);
  const [textPreview, setTextPreview] = useState<string | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [newName, setNewName] = useState('');

  useEffect(() => {
    setCurrentPath(initialPath);
  }, [initialPath]);

  async function loadDir(dirPath: string) {
    setLoading(true);
    try {
      const res = await api.listFiles(dirPath);
      setCurrentPath(res.currentPath);
      setEntries(res.entries);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to read archive folder', 'error');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadDir(currentPath);
  }, [currentPath]);

  useEffect(() => {
    if (!selectedFile || selectedFile.category !== 'document') {
      setTextPreview(null);
      return;
    }
    if (selectedFile.extension.toLowerCase() === '.pdf') {
      setTextPreview(null);
      return;
    }
    fetch(`/api/files/raw?path=${encodeURIComponent(selectedFile.relativePath)}`)
      .then((r) => r.text())
      .then((txt) => setTextPreview(txt.slice(0, 60_000)))
      .catch(() => setTextPreview('Unable to load text preview.'));
  }, [selectedFile]);

  const filteredEntries = useMemo(() => {
    const q = search.trim().toLowerCase();
    return entries.filter((item) => {
      if (category !== 'all' && !item.isDirectory && item.category !== category) {
        return false;
      }
      if (!q) return true;
      return item.name.toLowerCase().includes(q);
    });
  }, [entries, category, search]);

  const breadcrumbs = currentPath ? currentPath.split('/').filter(Boolean) : [];

  function renderIcon(item: ArchiveEntry) {
    if (item.isDirectory) return <Folder className="h-4 w-4 text-blue-400" />;
    switch (item.category) {
      case 'image':
        return <ImageIcon className="h-4 w-4 text-emerald-400" />;
      case 'video':
        return <Film className="h-4 w-4 text-purple-400" />;
      case 'audio':
        return <Music className="h-4 w-4 text-amber-400" />;
      case 'document':
        return <FileText className="h-4 w-4 text-slate-300" />;
      default:
        return <File className="h-4 w-4 text-slate-400" />;
    }
  }

  async function handleDelete(item: ArchiveEntry) {
    try {
      await api.deleteFile(item.relativePath);
      if (selectedFile?.relativePath === item.relativePath) {
        setSelectedFile(null);
      }
      await loadDir(currentPath);
      onToast(`Deleted ${item.name}.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Delete failed', 'error');
    }
  }

  async function handleRenameSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedFile || !newName.trim()) return;
    try {
      await api.renameFile(selectedFile.relativePath, newName.trim());
      setRenaming(false);
      setSelectedFile(null);
      await loadDir(currentPath);
      onToast('Renamed file.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Rename failed', 'error');
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-base font-semibold text-slate-100">Archive Library</h2>
          <p className="mt-0.5 text-xs text-slate-400">
            Browse and preview downloaded media stored inside your configured downloads volume.
          </p>
        </div>
        <button
          type="button"
          onClick={() => loadDir(currentPath)}
          className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-[#111827] px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 whitespace-nowrap shrink-0"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          <span>Refresh Folder</span>
        </button>
      </div>

      {/* Breadcrumbs + Filters */}
      <div className="flex flex-col gap-3 rounded-lg border border-slate-800 bg-[#111827] p-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-1 text-xs">
          <button
            type="button"
            onClick={() => setCurrentPath('')}
            className="rounded px-2 py-1 font-medium text-slate-300 hover:bg-slate-800 hover:text-white"
          >
            Downloads
          </button>
          {breadcrumbs.map((seg, i) => {
            const target = breadcrumbs.slice(0, i + 1).join('/');
            return (
              <div key={target} className="flex items-center gap-1">
                <ChevronRight className="h-3.5 w-3.5 text-slate-600" />
                <button
                  type="button"
                  onClick={() => setCurrentPath(target)}
                  className="rounded px-2 py-1 font-medium text-slate-300 hover:bg-slate-800 hover:text-white"
                >
                  {seg}
                </button>
              </div>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center rounded border border-slate-800 bg-[#0B0F17] p-0.5">
            {(['all', 'image', 'video', 'audio', 'document'] as const).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                className={`rounded px-2.5 py-1 text-[11px] font-medium capitalize transition-colors ${
                  category === cat ? 'bg-slate-800 text-slate-100' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          <div className="relative w-48">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search files..."
              className="w-full rounded border border-slate-800 bg-[#0B0F17] py-1.5 pl-8 pr-2.5 text-xs text-slate-100 placeholder:text-slate-600 focus:border-blue-500 focus:outline-none"
            />
          </div>

          <div className="flex items-center rounded border border-slate-800 bg-[#0B0F17] p-0.5">
            <button
              type="button"
              onClick={() => setViewMode('list')}
              className={`rounded p-1.5 ${viewMode === 'list' ? 'bg-slate-800 text-slate-100' : 'text-slate-400'}`}
              title="List view"
            >
              <List className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode('grid')}
              className={`rounded p-1.5 ${viewMode === 'grid' ? 'bg-slate-800 text-slate-100' : 'text-slate-400'}`}
              title="Grid view"
            >
              <Grid className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Directory Listing */}
      {loading ? (
        <div className="rounded-lg border border-slate-800 bg-[#111827] p-8 text-center text-xs text-slate-400">
          Loading directory contents...
        </div>
      ) : filteredEntries.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-lg border border-slate-800 bg-[#111827] px-6 py-16 text-center">
          <FolderOpen className="h-8 w-8 text-slate-600" />
          <div className="mt-3 text-sm font-medium text-slate-200">
            This folder is empty
          </div>
          <p className="mt-1 max-w-md text-xs text-slate-400">
            Completed downloads will appear here automatically organized by plugin folder.
          </p>
        </div>
      ) : viewMode === 'grid' ? (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
          {filteredEntries.map((item) => (
            <div
              key={item.relativePath}
              onClick={() => {
                if (item.isDirectory) setCurrentPath(item.relativePath);
                else {
                  setSelectedFile(item);
                  setRenaming(false);
                }
              }}
              className="group cursor-pointer overflow-hidden rounded-lg border border-slate-800 bg-[#111827] transition-colors hover:border-slate-700"
            >
              <div className="flex h-32 items-center justify-center border-b border-slate-800 bg-[#0B0F17]">
                {!item.isDirectory && item.category === 'image' ? (
                  <img
                    src={`/api/files/raw?path=${encodeURIComponent(item.relativePath)}`}
                    alt={item.name}
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover"
                  />
                ) : (
                  renderIcon(item)
                )}
              </div>
              <div className="p-3">
                <div className="truncate text-xs font-medium text-slate-100" title={item.name}>
                  {item.name}
                </div>
                <div className="mt-1 flex items-center justify-between text-[11px] text-slate-500">
                  <span className="font-mono tabular-nums">
                    {item.isDirectory ? 'Folder' : formatBytes(item.size)}
                  </span>
                  <span>{formatTimestamp(item.modifiedAt)}</span>
                </div>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="overflow-hidden rounded-lg border border-slate-800 bg-[#111827]">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-800 bg-[#0F1522] text-slate-400">
                <th className="px-4 py-2.5 font-medium">Name</th>
                <th className="px-4 py-2.5 font-medium">Type</th>
                <th className="px-4 py-2.5 font-medium text-right">Size</th>
                <th className="px-4 py-2.5 font-medium">Modified</th>
                <th className="px-4 py-2.5 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {filteredEntries.map((item) => (
                <tr
                  key={item.relativePath}
                  onClick={() => {
                    if (item.isDirectory) setCurrentPath(item.relativePath);
                    else {
                      setSelectedFile(item);
                      setRenaming(false);
                    }
                  }}
                  className="cursor-pointer transition-colors hover:bg-slate-800/35"
                >
                  <td className="px-4 py-2.5">
                    <div className="flex items-center gap-2.5">
                      {renderIcon(item)}
                      <span className="truncate font-medium text-slate-100">{item.name}</span>
                    </div>
                  </td>
                  <td className="px-4 py-2.5 capitalize text-slate-400">{item.category}</td>
                  <td className="px-4 py-2.5 text-right font-mono text-slate-300 tabular-nums">
                    {item.isDirectory ? '—' : formatBytes(item.size)}
                  </td>
                  <td className="px-4 py-2.5 text-slate-400 whitespace-nowrap">
                    {formatTimestamp(item.modifiedAt)}
                  </td>
                  <td
                    className="px-4 py-2.5 text-right whitespace-nowrap"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className="inline-flex items-center gap-1">
                      {!item.isDirectory && (
                        <a
                          href={`/api/files/download?path=${encodeURIComponent(item.relativePath)}`}
                          className="rounded p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
                          title="Download file"
                        >
                          <Download className="h-3.5 w-3.5" />
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={() => handleDelete(item)}
                        className="rounded p-1.5 text-slate-400 hover:bg-slate-800 hover:text-red-400"
                        title="Delete"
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

      {/* Inline Media Preview Drawer */}
      {selectedFile && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/65 backdrop-blur-xs">
          <div className="flex h-full w-full max-w-2xl flex-col border-l border-slate-800 bg-[#111827] shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-800 px-6 py-4">
              <div className="min-w-0 pr-4">
                <h3 className="truncate text-sm font-semibold text-slate-100">{selectedFile.name}</h3>
                <p className="mt-0.5 font-mono text-[11px] text-slate-400">
                  {selectedFile.relativePath} · {formatBytes(selectedFile.size)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedFile(null)}
                className="rounded p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6">
              <div className="flex min-h-[280px] items-center justify-center overflow-hidden rounded-lg border border-slate-800 bg-[#0B0F17] p-4">
                {selectedFile.category === 'image' ? (
                  <img
                    src={`/api/files/raw?path=${encodeURIComponent(selectedFile.relativePath)}`}
                    alt={selectedFile.name}
                    referrerPolicy="no-referrer"
                    className="max-h-[460px] w-auto rounded object-contain"
                  />
                ) : selectedFile.category === 'video' ? (
                  <video
                    controls
                    src={`/api/files/raw?path=${encodeURIComponent(selectedFile.relativePath)}`}
                    className="max-h-[460px] w-full rounded"
                  />
                ) : selectedFile.category === 'audio' ? (
                  <audio
                    controls
                    src={`/api/files/raw?path=${encodeURIComponent(selectedFile.relativePath)}`}
                    className="w-full"
                  />
                ) : textPreview !== null ? (
                  <pre className="max-h-[460px] w-full overflow-auto whitespace-pre-wrap break-all font-mono text-[11px] leading-relaxed text-slate-200">
                    {textPreview}
                  </pre>
                ) : (
                  <div className="text-center text-xs text-slate-400">
                    Inline preview is unavailable for {selectedFile.mimeType}. Use Download below.
                  </div>
                )}
              </div>

              {renaming ? (
                <form onSubmit={handleRenameSubmit} className="mt-4 flex gap-2">
                  <input
                    type="text"
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    className="flex-1 rounded-md border border-slate-700 bg-[#0B0F17] px-3 py-2 text-xs text-slate-100 focus:border-blue-500 focus:outline-none"
                  />
                  <button
                    type="submit"
                    className="rounded-md bg-blue-600 px-3 py-2 text-xs font-medium text-white hover:bg-blue-500"
                  >
                    Save
                  </button>
                  <button
                    type="button"
                    onClick={() => setRenaming(false)}
                    className="rounded-md border border-slate-700 px-3 py-2 text-xs text-slate-300"
                  >
                    Cancel
                  </button>
                </form>
              ) : null}
            </div>

            <div className="flex items-center justify-between border-t border-slate-800 px-6 py-4">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setNewName(selectedFile.name);
                    setRenaming(true);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800"
                >
                  <Pencil className="h-3.5 w-3.5" />
                  <span>Rename</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleDelete(selectedFile)}
                  className="inline-flex items-center gap-1.5 rounded-md border border-red-500/30 px-3 py-2 text-xs font-medium text-red-400 hover:bg-red-500/10"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Delete</span>
                </button>
              </div>
              <a
                href={`/api/files/download?path=${encodeURIComponent(selectedFile.relativePath)}`}
                className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-500"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Download File</span>
              </a>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
