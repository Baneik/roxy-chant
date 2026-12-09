import { describe, expect, it } from 'vitest';
import { formatPageHosts, parsePageHosts, ruleAppliesToHost } from '../src/domain/scope';

describe('page host scope', () => {
  it('normalizes host lists', () => {
    expect(parsePageHosts(', Example.com, *.Example.com\nexample.com, ')).toEqual([
      'example.com',
      '*.example.com',
    ]);
    expect(formatPageHosts(['example.com', '*.example.com'])).toBe('example.com, *.example.com');
  });

  it.each(['', ' \t ', ' ,\t,\n'])('treats %j as unrestricted', (input) => {
    expect(parsePageHosts(input)).toBeUndefined();
  });

  it('matches an apex host and subdomains for wildcard scopes', () => {
    const rule = { scope: { pageHosts: ['*.example.com'] } };
    expect(ruleAppliesToHost(rule, 'example.com')).toBe(true);
    expect(ruleAppliesToHost(rule, 'api.example.com')).toBe(true);
    expect(ruleAppliesToHost(rule, 'notexample.com')).toBe(false);
  });
});
