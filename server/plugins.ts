import type { PluginConfig, UrlMatchPreview } from '../src/types.ts';
import { matchCookieProfileForUrl } from './cookies.ts';
import { validateTargetUrlSyntax } from './security.ts';
import type { CookieProfile } from '../src/types.ts';

function patternToRegex(pattern: string): RegExp {
  const trimmed = pattern.trim();
  if (trimmed === '*') {
    return /.*/i;
  }
  const escaped = trimmed
    .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
    .replace(/\*/g, '.*');
  return new RegExp(escaped, 'i');
}

export function matchPluginPattern(targetUrl: string, pattern: string): boolean {
  const trimmed = pattern.trim();
  if (!trimmed) return false;
  if (trimmed === '*') return true;
  const rx = patternToRegex(trimmed);
  return rx.test(targetUrl);
}

export function sortPluginsByPriority(plugins: PluginConfig[]): PluginConfig[] {
  return [...plugins].sort((a, b) => a.priority - b.priority);
}

export function resolvePluginForUrl(
  targetUrl: string,
  plugins: PluginConfig[],
  overridePluginId?: string | null,
): { plugin: PluginConfig | null; matchedPattern: string | null } {
  const ordered = sortPluginsByPriority(plugins);

  if (overridePluginId) {
    const found = ordered.find((p) => p.id === overridePluginId && p.enabled);
    if (found) {
      return { plugin: found, matchedPattern: 'manual override' };
    }
  }

  for (const plugin of ordered) {
    if (!plugin.enabled) continue;
    for (const pattern of plugin.urlPatterns) {
      if (matchPluginPattern(targetUrl, pattern)) {
        return { plugin, matchedPattern: pattern };
      }
    }
  }

  return { plugin: null, matchedPattern: null };
}

export function buildUrlMatchPreview(
  rawUrl: string,
  plugins: PluginConfig[],
  cookieProfiles: CookieProfile[],
  cookieMode: 'auto' | 'manual' | 'none' = 'auto',
  overrideCookieId?: string | null,
  overridePluginId?: string | null,
): UrlMatchPreview {
  const syntax = validateTargetUrlSyntax(rawUrl);
  if (!syntax.valid || !syntax.parsed) {
    return {
      valid: false,
      error: syntax.error,
      matchedPlugin: null,
      matchedCookieProfile: null,
      pluginEvaluations: [],
    };
  }

  const ordered = sortPluginsByPriority(plugins);
  const pluginEvaluations = ordered.map((p) => {
    const matchedPattern = p.enabled
      ? p.urlPatterns.find((pat) => matchPluginPattern(rawUrl, pat)) || null
      : null;
    return {
      id: p.id,
      name: p.name,
      priority: p.priority,
      enabled: p.enabled,
      matched: Boolean(matchedPattern),
      matchedPattern,
    };
  });

  const resolved = resolvePluginForUrl(rawUrl, ordered, overridePluginId);
  const matchedCookie = matchCookieProfileForUrl(
    rawUrl,
    cookieProfiles,
    cookieMode,
    overrideCookieId,
  );

  return {
    valid: true,
    hostname: syntax.parsed.hostname,
    matchedPlugin: resolved.plugin
      ? {
          id: resolved.plugin.id,
          name: resolved.plugin.name,
          engine: resolved.plugin.engine,
          priority: resolved.plugin.priority,
          injectCookies: resolved.plugin.injectCookies,
          outputSubdir: resolved.plugin.outputSubdir,
        }
      : null,
    matchedCookieProfile: matchedCookie
      ? {
          id: matchedCookie.id,
          name: matchedCookie.name,
          domains: matchedCookie.domains,
          healthStatus: matchedCookie.healthStatus,
          cookieCount: matchedCookie.cookieCount,
        }
      : null,
    pluginEvaluations,
  };
}
