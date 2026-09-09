import type { Rule } from './schema';

export function parsePageHosts(text: string): string[] | undefined {
  const hosts = text
    .split(/[\s,]+/)
    .map((host) => normalizeHostPattern(host) ?? host.trim().toLowerCase())
    .filter((value): value is string => value !== null);
  const unique = [...new Set(hosts)];
  return unique.length > 0 ? unique : undefined;
}

export function formatPageHosts(hosts: string[] | undefined): string {
  return hosts?.join(', ') ?? '';
}

export function ruleAppliesToHost(rule: Pick<Rule, 'scope'>, pageHost: string): boolean {
  const patterns = rule.scope?.pageHosts;
  if (!patterns || patterns.length === 0) return true;
  const host = normalizeHostname(pageHost);
  return patterns.some((pattern) => {
    if (pattern === '*') return true;
    if (pattern.startsWith('*.')) {
      const base = pattern.slice(2);
      return host === base || host.endsWith(`.${base}`);
    }
    return host === pattern;
  });
}

export function normalizeHostPattern(input: string): string | null {
  const value = input.trim().toLowerCase();
  if (!value) return null;
  if (value === '*') return value;
  const wildcard = value.startsWith('*.');
  const host = normalizeHostname(wildcard ? value.slice(2) : value);
  if (!host || /[\s/*]/.test(host)) return null;
  return wildcard ? `*.${host}` : host;
}

function normalizeHostname(input: string): string {
  const value = input.trim().toLowerCase();
  try {
    return new URL(value.includes('://') ? value : `https://${value}`).hostname
      .toLowerCase()
      .replace(/^\[(.*)]$/, '$1')
      .replace(/\.$/, '');
  } catch {
    return value.replace(/^\[(.*)]$/, '$1').replace(/\.$/, '');
  }
}
