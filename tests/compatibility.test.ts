import { describe, expect, it, vi } from 'vitest';
import { createRuleIndex } from '../src/domain/matching';
import { createPageRuntimeSettings } from '../src/domain/runtime';
import {
  createDefaultState,
  createRule,
  type FilterCondition,
  parseRulesImport,
  validateRule,
} from '../src/domain/schema';
import { applyActions, testCondition } from '../src/domain/transform';
import {
  createDefaultWebDavConfig,
  decodeQuickConfig,
  webDavDocumentSchema,
} from '../src/domain/webdav';

describe('NeoFetchSpy v1 compatibility contract', () => {
  it.each<[FilterCondition['operator'], unknown, unknown, boolean]>([
    ['exists', null, undefined, true],
    ['not_exists', undefined, undefined, true],
    ['is_empty', [], undefined, true],
    ['is_empty', {}, undefined, true],
    ['is_empty', false, undefined, false],
    ['is_empty', 0, undefined, false],
    ['is_not_empty', 'hello', undefined, true],
    ['text_equals', 12, '12', true],
    ['text_not_equals', 'A', 'a', true],
    ['text_contains', 'one two', 'zero | two', true],
    ['text_not_contains', 'one', 'zero | two', true],
    ['text_regex', 'AB12', '^[A-Z]+\\d+$', true],
    ['number_equals', '12', 12, true],
    ['number_not_equals', 11, 12, true],
    ['number_gt', '13', '12', true],
    ['number_gte', 12, 12, true],
    ['number_lt', 11, 12, true],
    ['number_lte', 12, 12, true],
    ['number_equals', null, 0, false],
    ['number_equals', '', 0, false],
    ['number_not_equals', undefined, 0, false],
    ['text_contains', 'hello', '', false],
    ['text_not_contains', 'hello', '', true],
    ['text_regex', 'hello', '[', false],
  ])(
    '%s comparison preserves falsy/missing/coercion behavior (%j)',
    (operator, value, comparison, expected) => {
      const item = value === undefined ? {} : { value };
      const condition: FilterCondition = {
        field: 'value',
        operator,
        ...(comparison === undefined ? {} : { value: comparison as string }),
      };
      expect(testCondition(item, condition)).toBe(expected);
    },
  );

  it('preserves first-existing wildcard field semantics and ordered actions', () => {
    expect(
      testCondition(
        { group: { a: { x: 1 }, b: { x: 9 } } },
        { field: 'group.*.x', operator: 'number_gt', value: 5 },
      ),
    ).toBe(false);
    const result = applyActions(
      { items: [{ score: 1 }, { score: 8 }], debug: 1 },
      [
        {
          type: 'filter',
          iterablePath: '$.items',
          condition: { field: 'score', operator: 'number_gt', value: 5 },
        },
        { type: 'replace', path: '$.items[*].score', value: { visible: true } },
        { type: 'delete', path: '$..debug' },
      ],
      'json',
    );
    expect(result.value).toEqual({ items: [{ score: { visible: true } }] });
  });

  it('accepts old rule exports, raw rule arrays, remote documents and quick configs', () => {
    const rule = createRule(10);
    expect(
      parseRulesImport(JSON.stringify({ format: 'neofetchspy-rules', version: 1, rules: [rule] }))
        .rules,
    ).toHaveLength(1);
    expect(parseRulesImport(JSON.stringify([rule])).rules).toHaveLength(1);
    expect(
      webDavDocumentSchema.safeParse({
        format: 'neofetchspy-state',
        version: 1,
        exportedAt: 10,
        clientId: 'old',
        state: createDefaultState(10),
      }).success,
    ).toBe(true);
    expect(
      decodeQuickConfig(
        JSON.stringify({
          format: 'neofetchspy-webdav-config',
          serverUrl: 'https://dav.example.com',
          remotePath: 'old/config.json',
        }),
        createDefaultWebDavConfig(),
      )?.remotePath,
    ).toBe('old/config.json');
  });

  it('resolves all preset action types without exposing unused presets or UI metadata', () => {
    const state = {
      ...createDefaultState(10),
      presets: { text: 'hello', unused: 'not-published' },
      rules: [
        {
          ...createRule(10),
          name: 'private label',
          actions: [{ type: 'replace' as const, path: '$', value: '$text' }],
        },
      ],
    };
    const settings = createPageRuntimeSettings(state, 'example.com');
    expect(settings.rules[0]?.actions).toEqual([{ type: 'replace', path: '$', value: 'hello' }]);
    expect(JSON.stringify(settings)).not.toContain('private label');
    expect(JSON.stringify(settings)).not.toContain('not-published');
    expect(
      validateRule({
        ...createRule(),
        actions: [{ type: 'replace', path: '$', value: '$toString' }],
      }).valid,
    ).toBe(false);
  });

  it('does not clone a form request because only a lower-priority rule needs its body', async () => {
    const request = new Request('https://api.example.com/data', {
      method: 'POST',
      body: new URLSearchParams({ scene: 'feed' }),
    });
    const clone = vi.spyOn(request, 'clone');
    const first = createRule();
    const second = { ...createRule(), match: { ...first.match, postForm: { scene: 'feed' } } };
    expect((await createRuleIndex([first, second]).select(request))?.rule.id).toBe(first.id);
    expect(clone).not.toHaveBeenCalled();
  });

  it.each(['urlencoded', 'formdata', 'request', 'typed-array', 'blob'])(
    'matches %s bodies without consuming the caller request',
    async (kind) => {
      const rule = {
        ...createRule(),
        match: { url: '*://api.example.com/*', method: 'POST' as const, postForm: { scene: 'f*' } },
      };
      const headers = { 'content-type': 'application/x-www-form-urlencoded' };
      let body: BodyInit = new URLSearchParams({ scene: 'feed' });
      if (kind === 'formdata') {
        const form = new FormData();
        form.set('scene', 'feed');
        body = form;
      }
      if (kind === 'typed-array') body = new TextEncoder().encode('scene=feed');
      if (kind === 'blob') body = new Blob(['scene=feed']);
      const input =
        kind === 'request'
          ? new Request('https://api.example.com/data', { method: 'POST', body })
          : 'https://api.example.com/data';
      const selected = await createRuleIndex([rule]).select(
        input,
        kind === 'request'
          ? undefined
          : { method: 'POST', body, ...(kind === 'formdata' ? {} : { headers }) },
      );
      expect(selected?.rule.id).toBe(rule.id);
      if (input instanceof Request) expect(input.bodyUsed).toBe(false);
    },
  );

  it('keeps prototype-looking JSON keys as data when replacing a field', () => {
    const result = applyActions(
      JSON.parse('{"__proto__":{"x":1}}'),
      [{ type: 'replace', path: "$['__proto__']", value: { x: 2 } }],
      'json',
    );
    expect(Object.getPrototypeOf(result.value)).toBe(Object.prototype);
    expect(Object.hasOwn(result.value as object, '__proto__')).toBe(true);
    expect(JSON.stringify(result.value)).toBe('{"__proto__":{"x":2}}');
  });

  it('continues after an invalid filter path and preserves successful actions', () => {
    expect(
      applyActions(
        { a: 1, b: 2 },
        [
          { type: 'delete', path: '$.a' },
          {
            type: 'filter',
            iterablePath: '$[?(@.x = )]',
            condition: { field: 'id', operator: 'exists' },
          },
          { type: 'replace', path: '$.b', value: 3 },
        ],
        'json',
      ).value,
    ).toEqual({ b: 3 });
  });

  it('filters a large array without losing survivor order and keeps pure callers immutable', () => {
    const data = {
      items: Array.from({ length: 50_000 }, (_, id) => ({ id, remove: id % 2 === 0 })),
    };
    const result = applyActions(
      data,
      [
        {
          type: 'filter',
          iterablePath: '$.items',
          condition: { field: 'remove', operator: 'text_equals', value: true },
        },
      ],
      'json',
    );
    expect((result.value as typeof data).items.map((item) => item.id)).toEqual(
      data.items.filter((item) => !item.remove).map((item) => item.id),
    );
    expect(data.items).toHaveLength(50_000);
  });
});
