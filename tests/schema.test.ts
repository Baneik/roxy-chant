import { describe, expect, it } from 'vitest';
import {
  createDefaultState,
  createRule,
  createRulesExport,
  normalizeRule,
  parseAppState,
  parseRulesImport,
  validateRule,
} from '../src/domain/schema';

describe('configuration schema', () => {
  it('falls back to a fresh state when a foreign schema is loaded', () => {
    const state = parseAppState({ schemaVersion: 999, rules: [] });
    expect(state.schemaVersion).toBe(1);
    expect(state.rules).toEqual([]);
    expect(state.enabled).toBe(true);
  });

  it('normalizes rule hosts, header keys, and empty maps', () => {
    const rule = createRule(100);
    const normalized = normalizeRule({
      ...rule,
      scope: { pageHosts: [' HTTPS://Example.COM/path ', '*.Example.com', '*.Example.com'] },
      match: {
        ...rule.match,
        headers: { ' X-Token ': 'abc*' },
        query: { '': 'ignored' },
      },
    });

    expect(normalized.scope?.pageHosts).toEqual(['example.com', '*.example.com']);
    expect(normalized.match.headers).toEqual({ 'x-token': 'abc*' });
    expect(normalized.match.query).toBeUndefined();
  });

  it('rejects colliding header names before saving or importing, while preserving case-sensitive fields', () => {
    const base = createRule();
    const fields = { 'X-Test': 'first', 'x-test': 'second' };
    const other = { ...base, match: { ...base.match, query: fields, postForm: fields } };
    const invalid = { ...base, match: { ...base.match, headers: fields } };
    expect(validateRule(invalid).valid).toBe(false);
    expect(validateRule(other).valid).toBe(true);
    const parsed = parseRulesImport(createRulesExport([invalid, other]));
    expect(parsed.errors).toHaveLength(1);
    expect(parsed.rules).toEqual([normalizeRule(other)]);
  });

  it('validates preset references and regular expressions', () => {
    const rule = createRule();
    rule.actions = [
      { type: 'regex', pattern: '$pattern', flags: 'g', replacement: '$replacement' },
    ];
    expect(validateRule(rule, { pattern: '[', replacement: 'ok' }).errors).toContain(
      'Action 1: invalid regular expression or flags',
    );
    expect(validateRule(rule, {}).errors).toContain('Action 1: preset not found: pattern');
  });

  it('round-trips the new rules export format', () => {
    const rule = createRule(123);
    const imported = parseRulesImport(createRulesExport([rule]));
    expect(imported.errors).toEqual([]);
    expect(imported.rules).toHaveLength(1);
    expect(imported.rules[0]?.id).toBe(rule.id);
  });

  it('creates independent state timestamps', () => {
    const state = createDefaultState(42);
    expect(state.settingsUpdatedAt).toBe(42);
    expect(state.ruleOrderUpdatedAt).toBe(42);
    expect(state.presetsUpdatedAt).toBe(42);
  });
});
