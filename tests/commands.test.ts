import { describe, expect, it } from 'vitest';
import { applyStateCommand, StateConflictError } from '../src/domain/commands';
import { mergeAppStates } from '../src/domain/merge';
import { createDefaultState, createRule } from '../src/domain/schema';
import { StateRepository } from '../src/infrastructure/state-repository';

const initial = () => ({ ...createDefaultState(10), rules: [{ ...createRule(10), id: 'a' }] });

describe('background command ownership', () => {
  it('serializes simultaneous edits from independent clients without lost updates', async () => {
    let stored = initial();
    const repository = new StateRepository(
      async () => structuredClone(stored),
      async (state) => {
        stored = state;
      },
    );
    await Promise.all([
      repository.update((state) =>
        applyStateCommand(state, { type: 'globals', patch: { enabled: false } }, 20),
      ),
      repository.update((state) =>
        applyStateCommand(state, { type: 'add-rule', rule: { ...createRule(20), id: 'b' } }, 20),
      ),
      repository.update((state) =>
        applyStateCommand(state, { type: 'globals', patch: { debug: true } }, 20),
      ),
    ]);
    expect(stored).toMatchObject({ enabled: false, debug: true });
    expect(stored.rules.map((rule) => rule.id)).toEqual(['a', 'b']);
  });

  it('recovers after a failed storage write and reports that failure', async () => {
    let stored = initial();
    let fail = true;
    const repository = new StateRepository(
      async () => stored,
      async (state) => {
        if (fail) {
          fail = false;
          throw new Error('Storage quota exceeded');
        }
        stored = state;
      },
    );
    await expect(repository.update((state) => ({ ...state, debug: true }))).rejects.toThrow(
      'Storage quota',
    );
    await repository.update((state) => ({ ...state, enabled: false }));
    expect(stored).toMatchObject({ enabled: false, debug: false });
  });

  it('rejects a stale save and a stale delete, retaining the latest stored rule', () => {
    const state = initial();
    const draft = firstRule(state);
    const next = applyStateCommand(
      state,
      { type: 'save-rule', rule: { ...draft, name: 'Other editor' }, expectedUpdatedAt: 10 },
      20,
    );
    expect(() =>
      applyStateCommand(next, { type: 'save-rule', rule: draft, expectedUpdatedAt: 10 }),
    ).toThrow(StateConflictError);
    expect(() =>
      applyStateCommand(next, { type: 'delete-rule', id: 'a', expectedUpdatedAt: 10 }),
    ).toThrow(StateConflictError);
    expect(next.rules[0]?.name).toBe('Other editor');
  });

  it('allows preserving a conflicted draft as a separate rule', () => {
    const state = initial();
    const next = applyStateCommand(
      state,
      { type: 'add-rule', rule: { ...firstRule(state), id: 'copy' }, afterId: 'a' },
      20,
    );
    expect(next.rules.map((rule) => rule.id)).toEqual(['a', 'copy']);
  });

  it('creates monotonic revisions when the clock moves backwards', () => {
    const next = applyStateCommand(initial(), { type: 'toggle-rule', id: 'a', enabled: false }, 1);
    expect(next.updatedAt).toBe(11);
    expect(next.rules[0]?.updatedAt).toBe(11);
  });

  it('does not revive tombstoned imports with old timestamps', () => {
    const before = initial();
    const deleted = applyStateCommand(
      before,
      { type: 'delete-rule', id: 'a', expectedUpdatedAt: 10 },
      20,
    );
    const imported = applyStateCommand(deleted, { type: 'import-rules', rules: before.rules }, 30);
    expect(imported.rules[0]?.id).not.toBe('a');
    expect(mergeAppStates(imported, deleted).state.rules).toHaveLength(1);
  });

  it('allocates independent identities for duplicate IDs in one import', () => {
    const state = initial();
    const next = applyStateCommand(state, {
      type: 'import-rules',
      rules: [firstRule(state), firstRule(state)],
    });
    expect(new Set(next.rules.map((rule) => rule.id)).size).toBe(3);
  });

  it('preserves priority, refuses out-of-bounds moves, and records deletions', () => {
    const state = applyStateCommand(
      initial(),
      { type: 'add-rule', rule: { ...createRule(10), id: 'b' } },
      20,
    );
    const moved = applyStateCommand(state, { type: 'move-rule', id: 'b', offset: -1 }, 30);
    expect(moved.rules.map((rule) => rule.id)).toEqual(['b', 'a']);
    expect(applyStateCommand(moved, { type: 'move-rule', id: 'b', offset: -1 })).toBe(moved);
    const deleted = applyStateCommand(
      moved,
      { type: 'delete-rule', id: 'b', expectedUpdatedAt: 20 },
      40,
    );
    expect(deleted.deletedRuleIds.b).toBe(40);
  });

  it('validates against the latest presets and detects concurrent preset edits', () => {
    const state = initial();
    expect(() =>
      applyStateCommand(state, {
        type: 'save-rule',
        rule: { ...firstRule(state), actions: [{ type: 'replace', path: '$', value: '$missing' }] },
        expectedUpdatedAt: 10,
      }),
    ).toThrow('preset not found');
    expect(() =>
      applyStateCommand(state, { type: 'presets', presets: {}, expectedUpdatedAt: 1 }),
    ).toThrow(StateConflictError);
  });
});

function firstRule(state: import('../src/domain/schema').AppState) {
  const rule = state.rules[0];
  if (!rule) throw new Error('Test requires a rule');
  return rule;
}
