import type { RuntimeRule } from './schema';

export interface RequestSnapshot {
  url: string;
  method: string;
  query: Record<string, string>;
  headers: Record<string, string>;
  postForm: Record<string, string>;
}

export interface RuleSelection {
  rule: RuntimeRule;
  request: RequestSnapshot;
}

interface CompiledEntry {
  key: string;
  matches: (value: string) => boolean;
}

interface CompiledRule {
  rule: RuntimeRule;
  urlMatches: (value: string) => boolean;
  query: CompiledEntry[];
  headers: CompiledEntry[];
  postForm: CompiledEntry[];
}

export interface RuleIndex {
  readonly size: number;
  select(
    input: RequestInfo | URL,
    init?: RequestInit,
  ): RuleSelection | null | Promise<RuleSelection | null>;
}

export function createRuleIndex(rules: RuntimeRule[], baseHref?: string): RuleIndex {
  const compiled = rules.map(compileRule);
  return {
    size: compiled.length,
    select(input, init) {
      if (compiled.length === 0) return null;
      const request = inspectRequest(input, init, baseHref);
      for (let index = 0; index < compiled.length; index += 1) {
        const candidate = compiled[index];
        if (!candidate || !matchesMetadata(candidate, request)) continue;
        if (candidate.postForm.length === 0) return { rule: candidate.rule, request };
        // Stop at the first candidate requiring a body. Later rules cannot force an
        // unnecessary clone/read when an earlier metadata-only rule already wins.
        return readPostForm(input, init, request.headers).then((form) => {
          request.postForm = form;
          for (let cursor = index; cursor < compiled.length; cursor += 1) {
            const next = compiled[cursor];
            if (next && matchesMetadata(next, request) && matchesPartial(next.postForm, form)) {
              return { rule: next.rule, request };
            }
          }
          return null;
        });
      }
      return null;
    },
  };
}

export function matchWildcard(pattern: string, value: string): boolean {
  return compileWildcard(pattern)(value);
}

export function inspectRequest(
  input: RequestInfo | URL,
  init: RequestInit | undefined,
  baseHref = currentBaseHref(),
): RequestSnapshot {
  const request = isRequest(input) ? input : null;
  const rawUrl =
    typeof input === 'string'
      ? input
      : input instanceof URL
        ? input.href
        : (request?.url ?? String(input));
  const url = normalizeUrl(rawUrl, baseHref);
  const parsedUrl = safeUrl(url);
  const query: Record<string, string> = Object.create(null);
  parsedUrl?.searchParams.forEach((value, key) => {
    query[key] = value;
  });

  const headers = headersToRecord(init?.headers === undefined ? request?.headers : init.headers);
  const body = init?.body;
  if (body != null && !Object.hasOwn(headers, 'content-type')) {
    // Fetch adds these after applying the caller's replacement headers.
    if (body instanceof URLSearchParams)
      headers['content-type'] = 'application/x-www-form-urlencoded;charset=UTF-8';
    else if (body instanceof Blob && body.type) headers['content-type'] = body.type;
    else if (typeof body === 'string') headers['content-type'] = 'text/plain;charset=UTF-8';
    else if (body instanceof FormData) headers['content-type'] = 'multipart/form-data';
  }
  return {
    url: parsedUrl?.href ?? url,
    method: (init?.method ?? request?.method ?? 'GET').toUpperCase(),
    query,
    headers,
    postForm: {},
  };
}

export function headersToRecord(
  headers: HeadersInit | Headers | undefined,
): Record<string, string> {
  const result: Record<string, string> = Object.create(null);
  if (!headers) return result;
  const values = headers instanceof Headers ? headers : new Headers(headers);
  values.forEach((value, key) => {
    result[key.toLowerCase()] = value;
  });
  return result;
}

function compileRule(rule: RuntimeRule): CompiledRule {
  return {
    rule,
    urlMatches: compileWildcard(rule.match.url),
    query: compileMap(rule.match.query),
    headers: compileMap(rule.match.headers, true),
    postForm: compileMap(rule.match.postForm),
  };
}

function compileMap(
  input: Record<string, string> | undefined,
  lowercaseKeys = false,
): CompiledEntry[] {
  if (!input) return [];
  return Object.entries(input).map(([key, value]) => ({
    key: lowercaseKeys ? key.toLowerCase() : key,
    matches: compileWildcard(value),
  }));
}

function compileWildcard(pattern: string): (value: string) => boolean {
  if (pattern === '*') return () => true;
  const source = pattern
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*/g, '.*')
    .replace(/\?/g, '.');
  try {
    const regex = new RegExp(`^${source}$`, 'i');
    return (value) => regex.test(value);
  } catch {
    return () => false;
  }
}

function matchesMetadata(rule: CompiledRule, request: RequestSnapshot): boolean {
  if (!rule.urlMatches(request.url)) return false;
  const method = rule.rule.match.method;
  if (method !== '*' && method !== request.method) return false;
  return matchesPartial(rule.query, request.query) && matchesPartial(rule.headers, request.headers);
}

function matchesPartial(entries: CompiledEntry[], target: Record<string, string>): boolean {
  return entries.every((entry) => {
    const value = target[entry.key];
    return Object.hasOwn(target, entry.key) && value !== undefined && entry.matches(value);
  });
}

async function readPostForm(
  input: RequestInfo | URL,
  init: RequestInit | undefined,
  headers: Record<string, string>,
): Promise<Record<string, string>> {
  const type = headers['content-type']?.split(';', 1)[0]?.trim().toLowerCase();
  if (type !== 'application/x-www-form-urlencoded' && type !== 'multipart/form-data') return {};
  try {
    const body = init?.body;
    if (body instanceof URLSearchParams && type === 'application/x-www-form-urlencoded')
      return searchParamsToRecord(body);
    if (body instanceof FormData && type === 'multipart/form-data') return formDataToRecord(body);
    if (typeof body === 'string' && type === 'application/x-www-form-urlencoded')
      return searchParamsToRecord(new URLSearchParams(body));
    // Read only a separate branch. Request.formData() would use the original headers
    // even when fetch(request, init) replaces them.
    if (body instanceof ReadableStream) return {};
    const source = body ?? (isRequest(input) ? input.clone().body : null);
    if (!source) return {};
    return formDataToRecord(await new Response(source, { headers }).formData());
  } catch {
    return {};
  }
}

function searchParamsToRecord(params: URLSearchParams): Record<string, string> {
  const result: Record<string, string> = Object.create(null);
  params.forEach((value, key) => {
    result[key] = value;
  });
  return result;
}

function formDataToRecord(form: FormData): Record<string, string> {
  const result: Record<string, string> = Object.create(null);
  for (const [key, value] of form.entries()) {
    if (typeof value === 'string') result[key] = value;
  }
  return result;
}

export function normalizeUrl(value: string, baseHref = currentBaseHref()): string {
  try {
    return new URL(value, baseHref).href;
  } catch {
    return value;
  }
}

function safeUrl(value: string): URL | null {
  try {
    return new URL(value);
  } catch {
    return null;
  }
}

function isRequest(input: RequestInfo | URL): input is Request {
  return typeof Request !== 'undefined' && input instanceof Request;
}

function currentBaseHref(): string {
  return globalThis.document?.baseURI ?? globalThis.location?.href ?? 'http://localhost/';
}
