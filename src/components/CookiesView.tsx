import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  EyeOff,
  FileUp,
  KeyRound,
  Plus,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import type { CookieHealthStatus, CookieProfileSummary } from '../types.ts';
import { api, formatEpochSeconds, formatTimestamp } from '../utils/api.ts';

interface CookiesViewProps {
  profiles: CookieProfileSummary[];
  onRefresh: () => void;
  onToast: (msg: string, kind?: 'info' | 'error') => void;
}

const SAMPLE_COOKIE_EDITOR_JSON = JSON.stringify(
  [
    {
      domain: '.example.com',
      expirationDate: Math.floor(Date.now() / 1000) + 60 * 60 * 24 * 60,
      hostOnly: false,
      httpOnly: true,
      name: 'session_id',
      path: '/',
      sameSite: 'lax',
      secure: true,
      session: false,
      value: 'replace_with_cookie_editor_export',
    },
    {
      domain: 'media.example.com',
      expirationDate: Math.floor(Date.now() / 1000) + 60 * 60 * 24 * 60,
      hostOnly: true,
      httpOnly: false,
      name: 'member_tier',
      path: '/',
      sameSite: 'lax',
      secure: true,
      session: false,
      value: 'supporter',
    },
  ],
  null,
  2,
);

function parseLocalPreview(raw: string): {
  valid: boolean;
  count: number;
  domains: string[];
  error?: string;
} {
  if (!raw.trim()) return { valid: false, count: 0, domains: [] };
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return { valid: false, count: 0, domains: [], error: 'JSON root must be an array.' };
    }
    const domains = new Set<string>();
    for (const item of parsed) {
      if (!item || typeof item !== 'object' || typeof item.name !== 'string' || typeof item.domain !== 'string') {
        return {
          valid: false,
          count: 0,
          domains: [],
          error: 'Each item must include "name", "value", and "domain".',
        };
      }
      domains.add(item.domain.trim().toLowerCase().replace(/^\.+/, ''));
    }
    return { valid: parsed.length > 0, count: parsed.length, domains: Array.from(domains).sort() };
  } catch {
    return { valid: false, count: 0, domains: [], error: 'Invalid JSON syntax.' };
  }
}

export function CookiesView({ profiles, onRefresh, onToast }: CookiesViewProps) {
  const [importOpen, setImportOpen] = useState(false);
  const [name, setName] = useState('');
  const [notes, setNotes] = useState('');
  const [rawJson, setRawJson] = useState('');
  const [extraDomains, setExtraDomains] = useState('');
  const [saving, setSaving] = useState(false);

  const [inspectProfile, setInspectProfile] = useState<CookieProfileSummary | null>(null);
  const [revealedMap, setRevealedMap] = useState<Record<string, string>>({});
  const [revealing, setRevealing] = useState(false);
  const [editingDomains, setEditingDomains] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const localPreview = useMemo(() => parseLocalPreview(rawJson), [rawJson]);

  function renderHealth(status: CookieHealthStatus) {
    switch (status) {
      case 'valid':
        return (
          <span className="inline-flex items-center gap-1.5 text-emerald-400">
            <CheckCircle2 className="h-3.5 w-3.5" />
            <span>Active</span>
          </span>
        );
      case 'session':
        return (
          <span className="inline-flex items-center gap-1.5 text-blue-400">
            <KeyRound className="h-3.5 w-3.5" />
            <span>Session</span>
          </span>
        );
      case 'expiring':
        return (
          <span className="inline-flex items-center gap-1.5 text-amber-400">
            <AlertTriangle className="h-3.5 w-3.5" />
            <span>Expiring Soon</span>
          </span>
        );
      case 'expired':
        return (
          <span className="inline-flex items-center gap-1.5 text-red-400">
            <ShieldAlert className="h-3.5 w-3.5" />
            <span>Expired</span>
          </span>
        );
    }
  }

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setRawJson(text);
    if (!name.trim()) {
      setName(file.name.replace(/\.json$/i, ''));
    }
    e.target.value = '';
  }

  async function handleCreateProfile(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      onToast('Give this Cookie Profile a name.', 'error');
      return;
    }
    setSaving(true);
    try {
      const customDomains = extraDomains
        .split(',')
        .map((d) => d.trim())
        .filter(Boolean);
      await api.createCookieProfile({
        name: name.trim(),
        notes: notes.trim(),
        rawJson,
        customDomains,
      });
      setName('');
      setNotes('');
      setRawJson('');
      setExtraDomains('');
      setImportOpen(false);
      onRefresh();
      onToast('Cookie-Editor profile imported.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to import cookies', 'error');
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleEnabled(profile: CookieProfileSummary) {
    try {
      await api.updateCookieProfile(profile.id, { enabled: !profile.enabled });
      onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Update failed', 'error');
    }
  }

  async function handleDeleteProfile(profile: CookieProfileSummary) {
    try {
      await api.deleteCookieProfile(profile.id);
      if (inspectProfile?.id === profile.id) {
        setInspectProfile(null);
      }
      onRefresh();
      onToast(`Removed profile "${profile.name}".`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Delete failed', 'error');
    }
  }

  async function handleRevealValues(profileId: string) {
    setRevealing(true);
    try {
      const data = await api.revealCookieProfile(profileId);
      const next: Record<string, string> = {};
      for (const c of data.cookies) {
        next[`${c.domain}:${c.name}`] = c.value;
      }
      setRevealedMap(next);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to reveal cookies', 'error');
    } finally {
      setRevealing(false);
    }
  }

  async function handleSaveDomains() {
    if (!inspectProfile) return;
    const domains = editingDomains
      .split(',')
      .map((d) => d.trim())
      .filter(Boolean);
    if (domains.length === 0) {
      onToast('Specify at least one domain.', 'error');
      return;
    }
    try {
      const res = await api.updateCookieProfile(inspectProfile.id, { domains });
      setInspectProfile(res.profile);
      onRefresh();
      onToast('Updated domain matching rules.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to update domains', 'error');
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-base font-semibold text-slate-100">Cookie-Editor JSON Vaults</h2>
          <p className="mt-0.5 text-xs text-slate-400">
            Import browser cookies exported with Cookie-Editor so plugins and scheduled jobs can access private or subscriber-only media.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setImportOpen(true)}
          className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-blue-500 whitespace-nowrap shrink-0"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>Import Cookie-Editor JSON</span>
        </button>
      </div>

      {/* Vault Table */}
      <div className="overflow-hidden rounded-lg border border-slate-800 bg-[#111827]">
        {profiles.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
            <KeyRound className="h-8 w-8 text-slate-600" />
            <div className="mt-3 text-sm font-medium text-slate-200">
              No Cookie-Editor profiles stored yet
            </div>
            <p className="mt-1 max-w-md text-xs text-slate-400">
              In your browser, open the Cookie-Editor extension on a logged-in site, click Export → JSON, and paste or upload it here.
            </p>
            <button
              type="button"
              onClick={() => setImportOpen(true)}
              className="mt-4 inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-blue-500 whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Import First Cookie Profile</span>
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-800 bg-[#0F1522] text-slate-400">
                  <th className="px-4 py-2.5 font-medium">Profile & Matched Domains</th>
                  <th className="px-4 py-2.5 font-medium">Health</th>
                  <th className="px-4 py-2.5 font-medium text-right">Cookies</th>
                  <th className="px-4 py-2.5 font-medium">Earliest Expiry</th>
                  <th className="px-4 py-2.5 font-medium">Last Used</th>
                  <th className="px-4 py-2.5 font-medium text-right">Controls</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {profiles.map((profile) => (
                  <tr key={profile.id} className="transition-colors hover:bg-slate-800/35">
                    <td className="px-4 py-3 align-top">
                      <div className="font-medium text-slate-100">{profile.name}</div>
                      <div className="mt-0.5 font-mono text-[11px] text-slate-400">
                        {profile.domains.join(' · ')}
                      </div>
                      {profile.notes && (
                        <div className="mt-1 text-[11px] text-slate-500">{profile.notes}</div>
                      )}
                    </td>
                    <td className="px-4 py-3 align-top whitespace-nowrap">
                      {renderHealth(profile.healthStatus)}
                    </td>
                    <td className="px-4 py-3 text-right align-top font-mono text-slate-200 tabular-nums">
                      {profile.cookieCount}
                    </td>
                    <td className="px-4 py-3 align-top font-mono text-slate-300 tabular-nums whitespace-nowrap">
                      {formatEpochSeconds(profile.earliestExpiry)}
                    </td>
                    <td className="px-4 py-3 align-top text-slate-400 whitespace-nowrap">
                      {formatTimestamp(profile.lastUsedAt)}
                    </td>
                    <td className="px-4 py-3 text-right align-top whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleToggleEnabled(profile)}
                          className={`rounded border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                            profile.enabled
                              ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20'
                              : 'border-slate-700 bg-slate-800 text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {profile.enabled ? 'Enabled' : 'Disabled'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setInspectProfile(profile);
                            setEditingDomains(profile.domains.join(', '));
                            setRevealedMap({});
                          }}
                          className="rounded border border-slate-700 px-2.5 py-1 text-[11px] font-medium text-slate-300 transition-colors hover:bg-slate-800"
                        >
                          Inspect
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteProfile(profile)}
                          title="Delete profile"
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

      {/* Import Cookie-Editor JSON Modal */}
      {importOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-2xl rounded-lg border border-slate-800 bg-[#111827] shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-800 px-6 py-4">
              <div>
                <h3 className="text-base font-semibold text-slate-100">
                  Import Cookie-Editor JSON Profile
                </h3>
                <p className="mt-0.5 text-xs text-slate-400">
                  Paste the JSON array copied from the Cookie-Editor browser extension or upload a `.json` file.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setImportOpen(false)}
                className="rounded p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleCreateProfile} className="space-y-4 p-6">
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="cookie-profile-name" className="block text-xs font-medium text-slate-300">
                    Profile Name
                  </label>
                  <input
                    id="cookie-profile-name"
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Patreon Account or YouTube Member"
                    className="mt-1.5 w-full rounded-md border border-slate-800 bg-[#0B0F17] px-3 py-2 text-xs text-slate-100 placeholder:text-slate-600 focus:border-blue-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="cookie-extra-domains" className="block text-xs font-medium text-slate-300">
                    Extra Match Domains (optional, comma-separated)
                  </label>
                  <input
                    id="cookie-extra-domains"
                    type="text"
                    value={extraDomains}
                    onChange={(e) => setExtraDomains(e.target.value)}
                    placeholder="e.g. patreon.com, c10.patreonusercontent.com"
                    className="mt-1.5 w-full rounded-md border border-slate-800 bg-[#0B0F17] px-3 py-2 text-xs text-slate-100 placeholder:text-slate-600 focus:border-blue-500 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between">
                  <label htmlFor="cookie-json-textarea" className="block text-xs font-medium text-slate-300">
                    Cookie-Editor JSON Payload
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".json,application/json"
                      onChange={handleFileUpload}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex items-center gap-1 rounded border border-slate-700 px-2.5 py-1 text-[11px] text-slate-300 hover:bg-slate-800"
                    >
                      <FileUp className="h-3 w-3" />
                      <span>Upload .json</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setRawJson(SAMPLE_COOKIE_EDITOR_JSON);
                        if (!name.trim()) setName('Example Cookie Profile');
                      }}
                      className="rounded border border-slate-700 px-2.5 py-1 text-[11px] text-slate-300 hover:bg-slate-800"
                    >
                      Load Schema Example
                    </button>
                  </div>
                </div>

                <textarea
                  id="cookie-json-textarea"
                  rows={8}
                  value={rawJson}
                  onChange={(e) => setRawJson(e.target.value)}
                  placeholder='[{"name":"session_id","value":"...","domain":".site.com","path":"/","secure":true,"httpOnly":true}]'
                  className="mt-1.5 w-full rounded-md border border-slate-800 bg-[#0B0F17] px-3 py-2.5 font-mono text-[11px] text-slate-100 placeholder:text-slate-600 focus:border-blue-500 focus:outline-none"
                />

                {rawJson.trim() && (
                  <div className="mt-2 rounded-md border border-slate-800 bg-[#0B0F17] px-3 py-2 text-xs">
                    {localPreview.valid ? (
                      <div className="text-emerald-400">
                        Parsed {localPreview.count} cookies across domains: {localPreview.domains.join(', ')}
                      </div>
                    ) : (
                      <div className="text-red-400">{localPreview.error}</div>
                    )}
                  </div>
                )}
              </div>

              <div>
                <label htmlFor="cookie-notes" className="block text-xs font-medium text-slate-300">
                  Notes (optional)
                </label>
                <input
                  id="cookie-notes"
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Account reminder or renewal notes"
                  className="mt-1.5 w-full rounded-md border border-slate-800 bg-[#0B0F17] px-3 py-2 text-xs text-slate-100 placeholder:text-slate-600 focus:border-blue-500 focus:outline-none"
                />
              </div>

              <div className="flex items-center justify-end gap-3 border-t border-slate-800 pt-4">
                <button
                  type="button"
                  onClick={() => setImportOpen(false)}
                  className="rounded-md border border-slate-700 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving || !localPreview.valid}
                  className="rounded-md bg-blue-600 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {saving ? 'Importing...' : 'Save Cookie Profile'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Profile Inspector Drawer */}
      {inspectProfile && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-xs">
          <div className="flex h-full w-full max-w-2xl flex-col border-l border-slate-800 bg-[#111827] shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-800 px-6 py-4">
              <div>
                <h3 className="text-base font-semibold text-slate-100">{inspectProfile.name}</h3>
                <p className="mt-0.5 text-xs text-slate-400">
                  {inspectProfile.cookieCount} cookies · Values remain masked unless explicitly revealed
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInspectProfile(null)}
                className="rounded p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 space-y-5 overflow-y-auto p-6">
              <div>
                <label className="block text-xs font-medium text-slate-300">
                  Domain Matching Rules (comma-separated)
                </label>
                <div className="mt-1.5 flex gap-2">
                  <input
                    type="text"
                    value={editingDomains}
                    onChange={(e) => setEditingDomains(e.target.value)}
                    className="flex-1 rounded-md border border-slate-800 bg-[#0B0F17] px-3 py-2 font-mono text-xs text-slate-100 focus:border-blue-500 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleSaveDomains}
                    className="rounded-md border border-slate-700 px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800 whitespace-nowrap"
                  >
                    Save Domains
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-300">Stored Cookie Entries</span>
                {Object.keys(revealedMap).length === 0 ? (
                  <button
                    type="button"
                    disabled={revealing}
                    onClick={() => handleRevealValues(inspectProfile.id)}
                    className="inline-flex items-center gap-1.5 rounded border border-slate-700 px-2.5 py-1 text-xs text-slate-300 hover:bg-slate-800"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    <span>{revealing ? 'Revealing...' : 'Reveal Values'}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setRevealedMap({})}
                    className="inline-flex items-center gap-1.5 rounded border border-slate-700 px-2.5 py-1 text-xs text-slate-300 hover:bg-slate-800"
                  >
                    <EyeOff className="h-3.5 w-3.5" />
                    <span>Mask Values</span>
                  </button>
                )}
              </div>

              <div className="overflow-hidden rounded-md border border-slate-800 bg-[#0B0F17]">
                <table className="w-full border-collapse text-left text-[11px]">
                  <thead>
                    <tr className="border-b border-slate-800 text-slate-400">
                      <th className="px-3 py-2 font-medium">Name</th>
                      <th className="px-3 py-2 font-medium">Domain</th>
                      <th className="px-3 py-2 font-medium">Value</th>
                      <th className="px-3 py-2 font-medium">Expiry</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {inspectProfile.cookiesPreview.map((c, idx) => {
                      const revealed = revealedMap[`${c.domain}:${c.name}`];
                      return (
                        <tr key={`${c.domain}-${c.name}-${idx}`}>
                          <td className="px-3 py-2 font-mono text-slate-200">{c.name}</td>
                          <td className="px-3 py-2 font-mono text-slate-400">{c.domain}</td>
                          <td className="max-w-[180px] truncate px-3 py-2 font-mono text-slate-300">
                            {revealed !== undefined ? revealed : c.maskedValue}
                          </td>
                          <td className="px-3 py-2 font-mono text-slate-400 whitespace-nowrap">
                            {c.isExpired ? (
                              <span className="text-red-400">Expired</span>
                            ) : (
                              formatEpochSeconds(c.expirationDate)
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
