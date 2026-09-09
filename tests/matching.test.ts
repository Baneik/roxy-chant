import { describe, expect, it } from 'vitest';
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
