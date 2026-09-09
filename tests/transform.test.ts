import { describe, expect, it } from 'vitest';
import { applyActions, testCondition } from '../src/domain/transform';

describe('response transformations', () => {
  it('deletes wildcard matches without skipping array elements', () => {
    const input = { items: [{ secret: 1 }, { secret: 2 }], values: [1, 2, 3] };
    const result = applyActions(
      input,
      [
        { type: 'delete', path: '$.items[*].secret' },
        { type: 'delete', path: '$.values[*]' },
      ],
      'json',
    );
    expect(result.changed).toBe(true);
    expect(result.value).toEqual({ items: [{}, {}], values: [] });
    expect(input).toEqual({ items: [{ secret: 1 }, { secret: 2 }], values: [1, 2, 3] });
  });

  it('replaces all selected values and supports replacing the root', () => {
    const nested = applyActions(
      { items: [{ active: false }, { active: false }] },
      [{ type: 'replace', path: '$.items[*].active', value: true }],
      'json',
    );
    expect(nested.value).toEqual({ items: [{ active: true }, { active: true }] });
    expect(
      applyActions({ old: true }, [{ type: 'replace', path: '$', value: { fresh: true } }], 'json')
        .value,
    ).toEqual({ fresh: true });
  });

  it('filters arrays with wildcard field paths and numeric conditions', () => {
    const result = applyActions(
      {
        items: [{ content: { a: { score: '9' } } }, { content: { b: { score: 2 } } }],
      },
      [
        {
          type: 'filter',
          iterablePath: '$.items',
          condition: { field: 'content.*.score', operator: 'number_gte', value: 5 },
        },
      ],
      'json',
    );
    expect(result.value).toEqual({ items: [{ content: { b: { score: 2 } } }] });
  });

  it('distinguishes missing fields from falsy values', () => {
    expect(testCondition({ value: false }, { field: 'value', operator: 'exists' })).toBe(true);
    expect(testCondition({ value: 0 }, { field: 'value', operator: 'is_empty' })).toBe(false);
    expect(testCondition({}, { field: 'value', operator: 'not_exists' })).toBe(true);
  });

  it('applies text regex actions only to text responses', () => {
    const result = applyActions(
      'token=abc token=abc',
      [{ type: 'regex', pattern: 'abc', flags: 'g', replacement: 'x' }],
      'text',
    );
    expect(result).toEqual({ value: 'token=x token=x', changed: true });
  });
});
