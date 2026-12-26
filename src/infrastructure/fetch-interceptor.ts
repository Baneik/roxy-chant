import type { RuleIndex, RuleSelection } from '../domain/matching';
import type { Action, ResponseKind, RuntimeRule } from '../domain/schema';
import { applyActions } from '../domain/transform';

export interface FetchRuntime {
  ruleIndex: RuleIndex;
  debug?: (...values: unknown[]) => void;
}

export function interceptFetch(
  realFetch: typeof fetch,
  input: RequestInfo | URL,
  init: RequestInit | undefined,
  runtime: FetchRuntime,
): Promise<Response> {
  if (runtime.ruleIndex.size === 0) return realFetch(input, init);
  let inspectionInit = init;
  try {
    if (init?.body instanceof FormData) {
      // Only the native encoder knows the multipart boundary. Keep the original
      // fields for matching without cloning and re-reading uploaded files.
      input = new Request(input, init);
      inspectionInit = { body: init.body };
      init = undefined;
    } else {
      // Inspection and fetch must share entries from one-shot iterators.
      const headers = init?.headers;
      if (init && headers && !(headers instanceof Headers) && Symbol.iterator in headers) {
        init = Object.create(init, { headers: { value: new Headers(headers) } });
        inspectionInit = init;
      }
    }
  } catch (error) {
    return Promise.reject(error);
  }
  let selection: RuleSelection | null | Promise<RuleSelection | null>;
  try {
    selection = runtime.ruleIndex.select(input, inspectionInit);
  } catch (error) {
    runtime.debug?.('request inspection failed', error);
    return realFetch(input, init);
  }
  if (!selection) return realFetch(input, init);
  const selectionPromise = Promise.resolve(selection).catch((error: unknown) => {
    runtime.debug?.('request inspection failed', error);
    return null;
  });
  const responsePromise = realFetch(input, init);
  // Attach to both promises immediately, so a failing fetch is never left with
  // an unhandled rejection while a form stream is still being inspected.
  return responsePromise.then(async (response) => {
    const selected = await selectionPromise;
    return selected ? rewriteResponse(response, selected, runtime) : response;
  });
}

export async function rewriteResponse(
  response: Response,
  selection: RuleSelection,
  runtime: FetchRuntime,
): Promise<Response> {
  if (
    skipBodyRewrite(selection.request.method, response.status) ||
    response.type === 'opaque' ||
    response.type === 'opaqueredirect'
  )
    return response;
  if (/^text\/event-stream\b/i.test(response.headers.get('content-type') ?? '')) return response;
  const kind = inferResponseKind(selection.rule, response.headers.get('content-type'));
  const actions = compatibleActions(selection.rule.actions, kind);
  if (actions.length === 0) return response;

  try {
    const body = kind === 'json' ? await response.clone().json() : await response.clone().text();
    const transformed = applyActions(body, actions, kind, { mutate: true });
    if (!transformed.changed) return response;
    runtime.debug?.('response modified', selection.rule.id, selection.request.url);
    const modified = createModifiedResponse(response, transformed.value, kind);
    void response.body?.cancel().catch(() => undefined);
    return modified;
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
  const nativeClone = modified.clone.bind(modified);
  Object.defineProperty(modified, 'clone', {
    configurable: true,
    value: () => preserveCloneMetadata(nativeClone(), original),
  });
  return modified;
}

function preserveCloneMetadata(clone: Response, original: Response): Response {
  for (const key of ['url', 'redirected', 'type'] as const)
    preserveReadonlyMetadata(clone, original, key);
  const nativeClone = clone.clone.bind(clone);
  Object.defineProperty(clone, 'clone', {
    configurable: true,
    value: () => preserveCloneMetadata(nativeClone(), original),
  });
  return clone;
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
