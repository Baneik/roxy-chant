import { describe, expect, it } from 'vitest';
import { hashAppState, mergeAppStates } from '../src/domain/merge';
import { createDefaultState, createRule } from '../src/domain/schema';

describe('state merge', () => {
  it('migrates presets and preferences into an untouched installation', () => {
    const remote = {
      ...createDefaultState(100),
      enabled: false,
      debug: true,
      presets: { greeting: '洛琪希' },
      rules: [createRule(100)],
    };
    const merged = mergeAppStates(createDefaultState(), remote).state;
    expect(merged.presets).toEqual(remote.presets);
    expect(merged.enabled).toBe(false);
    expect(merged.debug).toBe(true);
    expect(merged.rules).toEqual(remote.rules);
  });

  it('keeps the newest version of each rule in both directions', () => {
    const base = createRule(10);
    base.id = 'shared';
    const local = { ...createDefaultState(10), rules: [{ ...base, name: 'local', updatedAt: 30 }] };
    const remote = {
      ...createDefaultState(10),
      rules: [{ ...base, name: 'remote', updatedAt: 20 }],
    };
    const first = mergeAppStates(local, remote);
    expect(first.state.rules[0]?.name).toBe('local');
    expect(first.summary.keptLocal).toBe(1);

    remote.rules[0] = { ...base, name: 'remote-new', updatedAt: 40 };
    const second = mergeAppStates(local, remote);
    expect(second.state.rules[0]?.name).toBe('remote-new');
    expect(second.summary.updatedFromRemote).toBe(1);
  });

  it('uses deletion tombstones to prevent stale rule resurrection', () => {
    const rule = createRule(10);
    rule.id = 'deleted';
    const local = { ...createDefaultState(10), rules: [], deletedRuleIds: { deleted: 50 } };
    const remote = { ...createDefaultState(10), rules: [{ ...rule, updatedAt: 40 }] };
    const merged = mergeAppStates(local, remote);
    expect(merged.state.rules).toEqual([]);
    expect(merged.state.deletedRuleIds.deleted).toBe(50);
  });

  it('respects the latest rule ordering independently from rule edits', () => {
    const first = createRule(10);
    first.id = 'first';
    const second = createRule(11);
    second.id = 'second';
    const local = { ...createDefaultState(10), rules: [first, second], ruleOrderUpdatedAt: 20 };
    const remote = { ...createDefaultState(10), rules: [second, first], ruleOrderUpdatedAt: 30 };
    expect(mergeAppStates(local, remote).state.rules.map((rule) => rule.id)).toEqual([
      'second',
      'first',
    ]);
  });

  it('hashes semantically equal states deterministically', async () => {
    const left = createDefaultState(1);
    left.presets = { b: '2', a: '1' };
    const right = createDefaultState(1);
    right.presets = { a: '1', b: '2' };
    expect(await hashAppState(left)).toBe(await hashAppState(right));
  });
});
