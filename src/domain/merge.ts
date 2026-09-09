import type { AppState, Rule } from './schema';

export interface MergeSummary {
  addedFromRemote: number;
  updatedFromRemote: number;
  keptLocal: number;
  deleted: number;
}

export interface MergeResult {
  state: AppState;
  summary: MergeSummary;
}

type RuleEvent =
  | { kind: 'rule'; timestamp: number; source: 'local' | 'remote'; rule: Rule }
  | { kind: 'delete'; timestamp: number; source: 'local' | 'remote' };

export function mergeAppStates(local: AppState, remote: AppState): MergeResult {
  const summary: MergeSummary = {
    addedFromRemote: 0,
    updatedFromRemote: 0,
    keptLocal: 0,
    deleted: 0,
  };
  const localRules = new Map(local.rules.map((rule) => [rule.id, rule]));
  const remoteRules = new Map(remote.rules.map((rule) => [rule.id, rule]));
  const allIds = new Set([
    ...localRules.keys(),
    ...remoteRules.keys(),
    ...Object.keys(local.deletedRuleIds),
    ...Object.keys(remote.deletedRuleIds),
  ]);
  const winners = new Map<string, Rule>();
  const deletedRuleIds: Record<string, number> = Object.create(null);

  for (const id of allIds) {
    const events: RuleEvent[] = [];
    const localRule = localRules.get(id);
    const remoteRule = remoteRules.get(id);
    if (localRule)
      events.push({
        kind: 'rule',
        timestamp: localRule.updatedAt,
        source: 'local',
        rule: localRule,
      });
    if (remoteRule)
      events.push({
        kind: 'rule',
        timestamp: remoteRule.updatedAt,
        source: 'remote',
        rule: remoteRule,
      });
    const localDeletedAt = local.deletedRuleIds[id];
    const remoteDeletedAt = remote.deletedRuleIds[id];
    if (localDeletedAt !== undefined)
      events.push({ kind: 'delete', timestamp: localDeletedAt, source: 'local' });
    if (remoteDeletedAt !== undefined)
      events.push({ kind: 'delete', timestamp: remoteDeletedAt, source: 'remote' });

    const winner = events.sort(compareEvents).at(-1);
    if (!winner) continue;
    if (winner.kind === 'delete') {
      deletedRuleIds[id] = winner.timestamp;
      if (localRule || remoteRule) summary.deleted += 1;
      continue;
    }

    winners.set(id, winner.rule);
    if (winner.source === 'remote') {
      if (!localRule) summary.addedFromRemote += 1;
      else if (!sameRule(localRule, winner.rule)) summary.updatedFromRemote += 1;
    } else if (!remoteRule || !sameRule(remoteRule, winner.rule)) {
      summary.keptLocal += 1;
    }
  }

  const orderSource = chooseOrderSource(local, remote);
  const orderedIds = orderSource.rules.map((rule) => rule.id).filter((id) => winners.has(id));
  const orderedSet = new Set(orderedIds);
  const missingIds = [...winners.keys()]
    .filter((id) => !orderedSet.has(id))
    .sort((left, right) => {
      const leftRule = winners.get(left);
      const rightRule = winners.get(right);
      return (leftRule?.createdAt ?? 0) - (rightRule?.createdAt ?? 0) || left.localeCompare(right);
    });
  const rules = [...orderedIds, ...missingIds]
    .map((id) => winners.get(id))
    .filter((rule): rule is Rule => rule !== undefined);

  const globalSource = chooseByTimestamp(
    local,
    remote,
    local.settingsUpdatedAt,
    remote.settingsUpdatedAt,
    (state) => ({ enabled: state.enabled, debug: state.debug }),
  );
  const presetSource = chooseByTimestamp(
    local,
    remote,
    local.presetsUpdatedAt,
    remote.presetsUpdatedAt,
    (state) => state.presets,
  );

  return {
    state: {
      schemaVersion: local.schemaVersion,
      enabled: globalSource.enabled,
      debug: globalSource.debug,
      settingsUpdatedAt: Math.max(local.settingsUpdatedAt, remote.settingsUpdatedAt),
      rules,
      ruleOrderUpdatedAt: Math.max(local.ruleOrderUpdatedAt, remote.ruleOrderUpdatedAt),
      deletedRuleIds,
      presets: presetSource.presets,
      presetsUpdatedAt: Math.max(local.presetsUpdatedAt, remote.presetsUpdatedAt),
      updatedAt: Math.max(local.updatedAt, remote.updatedAt),
    },
    summary,
  };
}

export async function hashAppState(state: AppState): Promise<string> {
  const comparable = {
    schemaVersion: state.schemaVersion,
    enabled: state.enabled,
    debug: state.debug,
    settingsUpdatedAt: state.settingsUpdatedAt,
    rules: state.rules,
    ruleOrderUpdatedAt: state.ruleOrderUpdatedAt,
    deletedRuleIds: state.deletedRuleIds,
    presets: state.presets,
    presetsUpdatedAt: state.presetsUpdatedAt,
  };
  const bytes = new TextEncoder().encode(JSON.stringify(stableValue(comparable)));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

function compareEvents(left: RuleEvent, right: RuleEvent): number {
  if (left.timestamp !== right.timestamp) return left.timestamp - right.timestamp;
  if (left.kind !== right.kind) return left.kind === 'delete' ? 1 : -1;
  if (left.kind === 'delete' || right.kind === 'delete')
    return left.source.localeCompare(right.source);
  return canonical(left.rule).localeCompare(canonical(right.rule));
}

function chooseOrderSource(local: AppState, remote: AppState): AppState {
  return chooseByTimestamp(
    local,
    remote,
    local.ruleOrderUpdatedAt,
    remote.ruleOrderUpdatedAt,
    (state) => state.rules.map((rule) => rule.id),
  );
}

function chooseByTimestamp<T>(
  local: AppState,
  remote: AppState,
  localTimestamp: number,
  remoteTimestamp: number,
  select: (state: AppState) => T,
): AppState {
  if (localTimestamp !== remoteTimestamp) return localTimestamp > remoteTimestamp ? local : remote;
  return canonical(select(local)) <= canonical(select(remote)) ? local : remote;
}

function sameRule(left: Rule, right: Rule): boolean {
  return canonical(left) === canonical(right);
}

function canonical(value: unknown): string {
  return JSON.stringify(stableValue(value));
}

function stableValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stableValue);
  if (value === null || typeof value !== 'object') return value;
  const record = value as Record<string, unknown>;
  return Object.fromEntries(
    Object.keys(record)
      .sort()
      .map((key) => [key, stableValue(record[key])]),
  );
}
