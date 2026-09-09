import type { RuleIndex } from '../domain/matching';
import type { Action, ResponseKind, RuntimeRule } from '../domain/schema';
import { applyActions } from '../domain/transform';

export interface FetchRuntime {
  ruleIndex: RuleIndex;
  debug?: (...values: unknown[]) => void;
}

export async function interceptFetch(
  realFetch: typeof fetch,
  input: RequestInfo | URL,
  init: RequestInit | undefined,
  runtime: FetchRuntime,
): Promise<Response> {
  const selectionPromise = runtime.ruleIndex.select(input, init).catch((error: unknown) => {
    runtime.debug?.('request inspection failed', error);
    return null;
  });
  const responsePromise = realFetch(input, init);
  const selection = await selectionPromise;
  if (!selection) return responsePromise;

  const response = await responsePromise;
  if (skipBodyRewrite(selection.request.method, response.status)) return response;
  const kind = inferResponseKind(selection.rule, response.headers.get('content-type'));
  const actions = compatibleActions(selection.rule.actions, kind);
  if (actions.length === 0) return response;

  try {
    const body = kind === 'json' ? await response.clone().json() : await response.clone().text();
    const transformed = applyActions(body, actions, kind);
    if (!transformed.changed) return response;
    runtime.debug?.('response modified', selection.rule.id, selection.request.url);
    return createModifiedResponse(response, transformed.value, kind);
  } catch (error) {
    runtime.debug?.('response transformation failed', selection.rule.id, error);
    return response;
  }
}

export function inferResponseKind(
  rule: Pick<RuntimeRule, 'responseType' | 'actions'>,
  contentType: string | null,
): ResponseKind {
  if (rule.responseType !== 'auto') return rule.responseType;
  if (contentType && /(?:^|[+/])json\b/i.test(contentType)) return 'json';
  return rule.actions.some((action) => action.type !== 'regex') ? 'json' : 'text';
}

export function compatibleActions(actions: Action[], kind: ResponseKind): Action[] {
  return kind === 'json'
    ? actions.filter((action) => action.type !== 'regex')
    : actions.filter((action) => action.type === 'regex');
}

export function skipBodyRewrite(method: string, status: number): boolean {
  return method.toUpperCase() === 'HEAD' || status === 204 || status === 205 || status === 304;
}

export function createModifiedResponse(
  original: Response,
  value: unknown,
  kind: ResponseKind,
): Response {
  const headers = new Headers(original.headers);
  headers.delete('content-length');
  headers.delete('content-encoding');
  if (kind === 'json' && !headers.has('content-type')) {
    headers.set('content-type', 'application/json; charset=utf-8');
  }
  const body = kind === 'json' ? (JSON.stringify(value) ?? 'null') : String(value);
  const modified = new Response(body, {
    status: original.status,
    statusText: original.statusText,
    headers,
  });

  preserveReadonlyMetadata(modified, original, 'url');
  preserveReadonlyMetadata(modified, original, 'redirected');
  preserveReadonlyMetadata(modified, original, 'type');
  return modified;
}

function preserveReadonlyMetadata(
  target: Response,
  source: Response,
  key: 'url' | 'redirected' | 'type',
): void {
  try {
    Object.defineProperty(target, key, { configurable: true, value: source[key] });
  } catch {
    // Some browser engines expose non-configurable Response metadata. The rebuilt response still works.
  }
}
