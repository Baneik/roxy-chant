import { describe, expect, it, vi } from 'vitest';
import { createRuleIndex } from '../src/domain/matching';
import type { RuntimeRule } from '../src/domain/schema';
import { interceptFetch } from '../src/infrastructure/fetch-interceptor';

function rule(actions: RuntimeRule['actions']): RuntimeRule {
  return {
    id: 'rewrite',
    match: { url: '*://api.example.com/*', method: 'GET' },
    responseType: 'json',
    actions,
  };
}

describe('fetch interceptor', () => {
  it('returns the untouched response when no rule matches', async () => {
    const original = new Response('{"ok":true}', {
      headers: { 'content-type': 'application/json' },
    });
    const fetcher = vi.fn(async () => original) as unknown as typeof fetch;
    const response = await interceptFetch(fetcher, 'https://other.example.com/data', undefined, {
      ruleIndex: createRuleIndex([rule([{ type: 'delete', path: '$.ok' }])]),
    });
    expect(response).toBe(original);
    expect(fetcher).toHaveBeenCalledOnce();
  });

  it('rewrites a matched JSON response and removes stale transfer headers', async () => {
    const original = new Response('{"ok":true,"secret":1}', {
      status: 201,
      headers: {
        'content-type': 'application/json',
        'content-length': '99',
        'content-encoding': 'gzip',
      },
    });
    Object.defineProperty(original, 'url', { value: 'https://api.example.com/data' });
    const fetcher = vi.fn(async () => original) as unknown as typeof fetch;
    const response = await interceptFetch(fetcher, 'https://api.example.com/data', undefined, {
      ruleIndex: createRuleIndex([rule([{ type: 'delete', path: '$.secret' }])]),
    });
    expect(await response.json()).toEqual({ ok: true });
    expect(response.status).toBe(201);
    expect(response.url).toBe('https://api.example.com/data');
    expect(response.headers.has('content-length')).toBe(false);
    expect(response.headers.has('content-encoding')).toBe(false);
  });

  it('does not rebuild a response when actions produce no change', async () => {
    const original = new Response('{"ok":true}', {
      headers: { 'content-type': 'application/json' },
    });
    const fetcher = vi.fn(async () => original) as unknown as typeof fetch;
    const response = await interceptFetch(fetcher, 'https://api.example.com/data', undefined, {
      ruleIndex: createRuleIndex([rule([{ type: 'delete', path: '$.missing' }])]),
    });
    expect(response).toBe(original);
  });
});
