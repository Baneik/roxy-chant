import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRuleIndex, inspectRequest, matchWildcard } from '../src/domain/matching';
import type { RuntimeRule } from '../src/domain/schema';

function runtimeRule(overrides: Partial<RuntimeRule> = {}): RuntimeRule {
  return {
    id: 'rule-1',
    match: { url: '*://api.example.com/*', method: '*' },
    responseType: 'auto',
    actions: [{ type: 'delete', path: '$.debug' }],
    ...overrides,
  };
}

describe('request matching', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('uses the current document base at selection time unless explicitly pinned', async () => {
    const doc = { baseURI: 'https://api.example.com/one/' };
    vi.stubGlobal('document', doc);
    const rules = [runtimeRule()];
    const index = createRuleIndex(rules);
    const pinned = createRuleIndex(rules, doc.baseURI);
    doc.baseURI = 'https://api.example.com/two/';
    expect((await index.select('data'))?.request.url).toBe('https://api.example.com/two/data');
    expect((await pinned.select('data'))?.request.url).toBe('https://api.example.com/one/data');
  });

  it.each(['params', 'blob', 'string', 'bytes'] as const)(
    'matches equivalent %s forms with inferred or replaced headers',
    async (kind) => {
      const url = 'https://api.example.com/submit';
      const type = 'application/x-www-form-urlencoded';
      const headers = { 'content-type': type };
      const body =
        kind === 'params'
          ? new URLSearchParams({ k: 'v' })
          : kind === 'blob'
            ? new Blob(['k=v'], { type })
            : kind === 'bytes'
              ? new TextEncoder().encode('k=v')
              : 'k=v';
      const init = {
        method: 'POST',
        body,
        ...(kind === 'bytes' || kind === 'string' ? { headers } : {}),
      };
      const rule = runtimeRule({
        match: {
          url,
          method: 'POST',
          headers: { 'content-type': `${type}*` },
          postForm: { k: 'v' },
        },
      });
      const index = createRuleIndex([rule, runtimeRule({ id: 'fallback' })]);
      const request = new Request(url, init);
      expect((await index.select(url, init))?.rule.id).toBe(rule.id);
      expect((await index.select(request))?.rule.id).toBe(rule.id);
      expect(
        (await index.select(new Request(url, { method: 'POST', body: 'k=v' }), { headers }))?.rule
          .id,
      ).toBe(rule.id);
      expect(
        (await index.select(request, { headers: { 'content-type': 'text/plain' } }))?.rule.id,
      ).toBe('fallback');
      expect(request.bodyUsed).toBe(false);
    },
  );

  it('supports case-insensitive wildcard URLs and escaped punctuation', () => {
    expect(
      matchWildcard('https://example.com/v?/items.json', 'HTTPS://EXAMPLE.COM/v1/items.json'),
    ).toBe(true);
    expect(matchWildcard('https://example.com/*.json', 'https://example.com/fileXjson')).toBe(
      false,
    );
  });

  it('uses init headers as a replacement for Request headers', () => {
    const request = new Request('https://api.example.com/items?q=one', {
      headers: { 'x-original': 'yes' },
    });
    const snapshot = inspectRequest(request, { headers: { 'x-override': 'yes' } });
    expect(snapshot.headers).toEqual({ 'x-override': 'yes' });
    expect(snapshot.query).toEqual({ q: 'one' });
  });

  it('matches form bodies only after metadata candidates are found', async () => {
    const index = createRuleIndex([
      runtimeRule({
        match: {
          url: '*://api.example.com/*',
          method: 'POST',
          headers: { 'content-type': 'application/x-www-form-urlencoded*' },
          postForm: { scene: 'feed', token: 'abc*' },
        },
      }),
    ]);
    const selected = await index.select('https://api.example.com/feed', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded;charset=utf-8' },
      body: 'scene=feed&token=abcdef',
    });
    expect(selected?.rule.id).toBe('rule-1');
    expect(selected?.request.postForm).toEqual({ scene: 'feed', token: 'abcdef' });
  });

  it('keeps rule priority deterministic', async () => {
    const index = createRuleIndex([runtimeRule({ id: 'first' }), runtimeRule({ id: 'second' })]);
    expect((await index.select('https://api.example.com/items'))?.rule.id).toBe('first');
  });
});
