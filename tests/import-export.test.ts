import { describe, expect, it } from 'vitest';
import { applyStateCommand, StateConflictError, stateCommandSchema } from '../src/domain/commands';
import { mergeAppStates } from '../src/domain/merge';
import { createPageRuntimeSettings, isPageRuntimeSettings } from '../src/domain/runtime';
import {
  type AppState,
  createDefaultState,
  createRule,
  createRulesExport,
  normalizeRule,
  parseAppState,
  parseRulesImport,
  type Rule,
  validateRule,
} from '../src/domain/schema';
import { applyActions } from '../src/domain/transform';
import { StateRepository } from '../src/infrastructure/state-repository';

const importFile = (state: AppState, text: string, now = 100) => {
  const result = parseRulesImport(text);
  return applyStateCommand(
    state,
    stateCommandSchema.parse({
      type: 'import-rules',
      rules: result.rules,
      presets: result.presets,
    }),
    now,
  );
};

const presetRule = (): Rule => ({
  ...createRule(10),
  id: 'preset-rule',
  scope: { pageHosts: ['example.com'] },
  match: {
    url: '*://api.example.com/*',
    method: 'POST',
    query: { greeting: '$greeting' },
    headers: { 'x-example': 'fixture' },
    postForm: { page: '1' },
  },
  actions: [
    { type: 'replace', path: '$.greeting', value: '$greeting' },
    {
      type: 'filter',
      iterablePath: '$.items',
      condition: { field: 'score', operator: 'number_gt', value: '$limit' },
    },
    { type: 'regex', pattern: '$pattern', replacement: '$greeting', flags: 'gi' },
    { type: 'replace', path: '$.nested', value: { literal: '$greeting' } },
    { type: 'delete', path: '$.greeting' },
  ],
});

describe('rule and preset file transfer', () => {
  it.each(['text_equals', 'number_gt'] as const)(
    'rejects missing %s operands individually and isolates old saved rules',
    (operator) => {
      const bad: Rule = {
        ...createRule(),
        actions: [
          { type: 'filter', iterablePath: '$.items', condition: { field: 'id', operator } },
        ],
      };
      const good = createRule();
      const rules = [bad, good];
      const parsed = parseRulesImport(createRulesExport(rules));
      expect(parsed.errors).toHaveLength(1);
      expect(parsed.rules.map((rule) => rule.id)).toEqual([good.id]);
      expect(stateCommandSchema.safeParse({ type: 'import-rules', rules }).success).toBe(false);
      const existing = parseAppState({ ...createDefaultState(), rules });
      expect(existing.rules).toHaveLength(2);
      const runtime = createPageRuntimeSettings(existing, 'example.com');
      expect(isPageRuntimeSettings(runtime)).toBe(true);
      expect(runtime.rules.map((rule) => rule.id)).toEqual([good.id]);
    },
  );

  it.each(['$1', '$2-$1', '$01', '$<word>', '$&', '$$', "$'", '$`'])(
    'keeps JS replacement %s through validation and import collisions',
    (replacement) => {
      const rule: Rule = {
        ...createRule(),
        actions: [{ type: 'regex', pattern: '(?<word>foo)(bar)', flags: 'g', replacement }],
      };
      expect(validateRule(rule).valid).toBe(true);
      const name = replacement.slice(1);
      const state = importFile(
        { ...createDefaultState(), presets: { [name]: 'local' } },
        createRulesExport([rule], { [name]: 'imported' }),
      );
      const actions = createPageRuntimeSettings(state, 'example.com').rules[0]?.actions ?? [];
      expect(actions).toEqual(rule.actions);
      expect(applyActions('foobar', actions, 'text').value).toBe(
        'foobar'.replace(/(?<word>foo)(bar)/g, replacement),
      );
    },
  );

  it('still validates missing named presets in regex replacements', () => {
    expect(
      validateRule({
        ...createRule(),
        actions: [{ type: 'regex', pattern: 'a', flags: 'g', replacement: '$missing' }],
      }).valid,
    ).toBe(false);
  });

  it('round-trips all rules and saved presets without changing runtime behavior', () => {
    const source = {
      ...createDefaultState(10),
      rules: [presetRule(), { ...createRule(11), enabled: false }],
      presets: {
        greeting: '洛琪希\nこんにちは 🪄',
        limit: '0012',
        pattern: 'hello\\s+world',
        empty: '',
        unused: '{"value":false}',
        literal: '$greeting',
      },
    };
    const text = createRulesExport(source.rules, source.presets);
    const document = JSON.parse(text);
    expect(Object.keys(document).sort()).toEqual([
      'exportedAt',
      'format',
      'presets',
      'rules',
      'version',
    ]);
    expect(document).toMatchObject({ format: 'neofetchspy-rules', version: 1 });
    const parsed = parseRulesImport(text);
    expect(parsed.errors).toEqual([]);
    expect(parsed.rules).toEqual(source.rules.map(normalizeRule));
    expect(parsed.presets).toEqual(source.presets);
    const restored = importFile(createDefaultState(), text);
    expect(restored.presets).toEqual(source.presets);
    expect(createPageRuntimeSettings(restored, 'example.com')).toEqual(
      createPageRuntimeSettings(source, 'example.com'),
    );
  });

  it('supports presets-only files without changing rule ordering or global preferences', () => {
    const state = { ...createDefaultState(10), enabled: false, debug: true };
    const next = importFile(state, createRulesExport([], { empty: '', text: 'hello' }));
    expect(next).toMatchObject({
      rules: [],
      presets: { empty: '', text: 'hello' },
      enabled: false,
      debug: true,
      settingsUpdatedAt: 10,
      ruleOrderUpdatedAt: 10,
      presetsUpdatedAt: 100,
    });
    expect(mergeAppStates(state, next).state.presets).toEqual(next.presets);
  });

  it.each(['array', 'v1', 'unversioned'])(
    'imports legacy %s files and retains local presets',
    (kind) => {
      const rules = [presetRule()];
      const text = JSON.stringify(
        kind === 'array'
          ? rules
          : { format: 'neofetchspy-rules', ...(kind === 'v1' ? { version: 1 } : {}), rules },
      );
      const state = { ...createDefaultState(10), presets: { greeting: 'local' } };
      expect(parseRulesImport(text).errors).toEqual([]);
      const next = importFile(state, text);
      expect(next.presets).toEqual(state.presets);
      expect(next.presetsUpdatedAt).toBe(10);
      expect(next.rules[0]?.actions).toEqual(rules[0]?.actions);
    },
  );

  it('accepts UTF-8 BOM files', () => {
    expect(parseRulesImport(`\uFEFF${createRulesExport([], { text: 'hello' })}`)).toEqual({
      rules: [],
      presets: { text: 'hello' },
      errors: [],
    });
  });

  it.each([null, [], 'text', { limit: 12 }, { enabled: false }])(
    'rejects the whole import when its presets have invalid types: %j',
    (presets) => {
      const result = parseRulesImport(
        JSON.stringify({ format: 'neofetchspy-rules', version: 1, rules: [presetRule()], presets }),
      );
      expect(result).toMatchObject({ rules: [], presets: {} });
      expect(result.errors).toEqual(['Invalid presets: expected an object with string values.']);
    },
  );

  it.each([
    '{',
    'null',
    '[]',
    JSON.stringify({ format: 'foreign', rules: [presetRule()], presets: { text: 'hello' } }),
    JSON.stringify({ format: 'neofetchspy-rules', version: 999, rules: [presetRule()] }),
    createRulesExport([]),
  ])('rejects invalid, empty or unsupported documents: %s', (text) => {
    const result = parseRulesImport(text);
    expect(result.rules).toEqual([]);
    expect(result.presets).toEqual({});
    expect(result.errors.length).toBeGreaterThan(0);
  });

  it('retains valid rules and presets when another rule is malformed', () => {
    const text = JSON.stringify({
      format: 'neofetchspy-rules',
      version: 1,
      rules: [presetRule(), { id: 'invalid' }],
      presets: { greeting: 'hello' },
    });
    const result = parseRulesImport(text);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]).toContain('Rule 2:');
    expect(result.rules).toHaveLength(1);
    expect(importFile(createDefaultState(), text).presets).toEqual({ greeting: 'hello' });
  });

  it('renames collisions in every supported reference without modifying existing rules or literals', () => {
    const sourcePresets = {
      greeting: 'imported',
      limit: '12',
      pattern: 'hello',
      greeting_2: 'kept',
    };
    const state = {
      ...createDefaultState(10),
      rules: [presetRule()],
      presets: { greeting: 'local', greeting_3: 'reserved', limit: '10', pattern: 'world' },
    };
    const snapshot = structuredClone(state);
    const next = importFile(state, createRulesExport([presetRule()], sourcePresets));
    expect(next.presets).toEqual({
      ...state.presets,
      greeting_2: 'kept',
      greeting_4: 'imported',
      limit_2: '12',
      pattern_2: 'hello',
    });
    const imported = next.rules[1];
    expect(imported?.id).not.toBe(state.rules[0]?.id);
    expect(imported?.actions).toEqual([
      { type: 'replace', path: '$.greeting', value: '$greeting_4' },
      {
        type: 'filter',
        iterablePath: '$.items',
        condition: { field: 'score', operator: 'number_gt', value: '$limit_2' },
      },
      { type: 'regex', pattern: '$pattern_2', replacement: '$greeting_4', flags: 'gi' },
      { type: 'replace', path: '$.nested', value: { literal: '$greeting' } },
      { type: 'delete', path: '$.greeting' },
    ]);
    expect(imported?.match).toEqual(state.rules[0]?.match);
    expect(next.rules[0]).toEqual(state.rules[0]);
    expect(state).toEqual(snapshot);
    expect(createPageRuntimeSettings(next, 'example.com').rules[1]?.actions).toEqual(
      createPageRuntimeSettings(
        { ...createDefaultState(), rules: [presetRule()], presets: sourcePresets },
        'example.com',
      ).rules[0]?.actions,
    );
    const again = importFile(createDefaultState(), createRulesExport(next.rules, next.presets));
    expect(createPageRuntimeSettings(again, 'example.com')).toEqual(
      createPageRuntimeSettings(next, 'example.com'),
    );
  });

  it('reuses equal values, including empty strings, without changing the presets revision', () => {
    const state = { ...createDefaultState(10), presets: { greeting: '', limit: '12' } };
    const next = importFile(state, createRulesExport([presetRule()], state.presets));
    expect(next.presets).toEqual(state.presets);
    expect(next.presetsUpdatedAt).toBe(10);
    expect(next.rules[0]?.actions).toEqual(presetRule().actions);
  });

  it('handles inherited property names as ordinary preset names', () => {
    const presets = { constructor: 'fixture', toString: '' };
    const next = importFile(createDefaultState(), createRulesExport([], presets));
    expect(next.presets).toEqual(presets);
  });

  it('validates optional presets at the background command boundary', () => {
    expect(stateCommandSchema.safeParse({ type: 'import-rules', rules: [] }).success).toBe(false);
    expect(
      stateCommandSchema.safeParse({ type: 'import-rules', rules: [], presets: { value: 1 } })
        .success,
    ).toBe(false);
    expect(
      stateCommandSchema.safeParse({ type: 'import-rules', rules: [presetRule()] }).success,
    ).toBe(true);
  });

  it('merges with the latest presets and invalidates stale preset drafts', async () => {
    let stored = createDefaultState(10);
    const writes: AppState[] = [];
    const repository = new StateRepository(
      async () => structuredClone(stored),
      async (state) => {
        stored = state;
        writes.push(state);
      },
    );
    await Promise.all([
      repository.update((state) =>
        applyStateCommand(state, {
          type: 'presets',
          presets: { greeting: 'latest', retained: 'keep' },
          expectedUpdatedAt: 10,
        }),
      ),
      repository.update((state) =>
        importFile(state, createRulesExport([presetRule()], { greeting: 'imported' })),
      ),
    ]);
    expect(writes).toHaveLength(2);
    expect(writes[1]).toMatchObject({
      presets: { greeting: 'latest', retained: 'keep', greeting_2: 'imported' },
      rules: [{ actions: [{ value: '$greeting_2' }, {}, {}, {}, {}] }],
    });
    expect(() =>
      applyStateCommand(stored, { type: 'presets', presets: {}, expectedUpdatedAt: 10 }),
    ).toThrow(StateConflictError);
  });

  it('keeps both rules and presets unchanged when the import cannot be persisted', async () => {
    const stored = createDefaultState(10);
    const repository = new StateRepository(
      async () => stored,
      async () => {
        throw new Error('Storage quota exceeded');
      },
    );
    await expect(
      repository.update((state) =>
        importFile(state, createRulesExport([presetRule()], { greeting: 'hello' })),
      ),
    ).rejects.toThrow('Storage quota');
    expect(stored).toEqual(createDefaultState(10));
  });
});
