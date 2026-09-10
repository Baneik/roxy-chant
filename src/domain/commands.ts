import { z } from 'zod';
import { resolveActionPresets } from './runtime';
import { type AppState, createRule, normalizeRule, ruleSchema, validateRule } from './schema';

// Commands describe intent. Only the background service reads and writes the latest state.
export const stateCommandSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('globals'),
    patch: z.object({ enabled: z.boolean().optional(), debug: z.boolean().optional() }),
  }),
  z.object({ type: z.literal('save-rule'), rule: ruleSchema, expectedUpdatedAt: z.number() }),
  z.object({ type: z.literal('add-rule'), rule: ruleSchema, afterId: z.string().optional() }),
  z.object({ type: z.literal('delete-rule'), id: z.string(), expectedUpdatedAt: z.number() }),
  z.object({ type: z.literal('toggle-rule'), id: z.string(), enabled: z.boolean() }),
  z.object({
    type: z.literal('move-rule'),
    id: z.string(),
    offset: z.union([z.literal(-1), z.literal(1)]),
  }),
  z
    .object({
      type: z.literal('import-rules'),
      rules: z.array(ruleSchema),
      presets: z.record(z.string(), z.string()).optional(),
    })
    .refine(
      (command) => command.rules.length > 0 || Object.keys(command.presets ?? {}).length > 0,
      {
        message: 'The import contains no rules or presets.',
      },
    ),
  z.object({
    type: z.literal('presets'),
    presets: z.record(z.string(), z.string()),
    expectedUpdatedAt: z.number(),
  }),
]);

export type StateCommand = z.infer<typeof stateCommandSchema>;

export class StateConflictError extends Error {
  constructor() {
    super(
      'This item changed in another editor or during sync. Reload it, or duplicate your draft to keep both versions.',
    );
    this.name = 'StateConflictError';
  }
}

export function applyStateCommand(
  current: AppState,
  command: StateCommand,
  clock = Date.now(),
): AppState {
  // Monotonic revisions protect edits even within the same millisecond or after clock rollback.
  let now = Math.max(
    clock,
    current.updatedAt + 1,
    current.settingsUpdatedAt + 1,
    current.presetsUpdatedAt + 1,
    current.ruleOrderUpdatedAt + 1,
  );
  for (const rule of current.rules) now = Math.max(now, rule.updatedAt + 1);
  for (const time of Object.values(current.deletedRuleIds)) now = Math.max(now, time + 1);
  let next = { ...current, updatedAt: now };
  if (command.type === 'globals')
    return {
      ...next,
      enabled: command.patch.enabled ?? current.enabled,
      debug: command.patch.debug ?? current.debug,
      settingsUpdatedAt: now,
    };
  if (command.type === 'presets') {
    if (command.expectedUpdatedAt !== current.presetsUpdatedAt) throw new StateConflictError();
    return { ...next, presets: command.presets, presetsUpdatedAt: now };
  }
  if (command.type === 'import-rules') {
    const { presets, references } = mergeImportedPresets(current.presets, command.presets ?? {});
    const ids = new Set([
      ...current.rules.map((rule) => rule.id),
      ...Object.keys(current.deletedRuleIds),
    ]);
    const imported = command.rules.map((rule) => {
      const id = ids.has(rule.id) ? createRule(now).id : rule.id;
      ids.add(id);
      return normalizeRule({
        ...rule,
        id,
        actions: rule.actions.map((action) => resolveActionPresets(action, references)),
        createdAt: now,
        updatedAt: now,
      });
    });
    return {
      ...next,
      rules: [...current.rules, ...imported],
      ruleOrderUpdatedAt: imported.length ? now : current.ruleOrderUpdatedAt,
      presets,
      presetsUpdatedAt: presets === current.presets ? current.presetsUpdatedAt : now,
    };
  }
  if (command.type === 'add-rule' || command.type === 'save-rule') {
    const validation = validateRule(command.rule, current.presets);
    if (!validation.valid) throw new Error(validation.errors.join('; '));
    const rule = normalizeRule({ ...command.rule, updatedAt: now });
    const existing = current.rules.find((item) => item.id === rule.id);
    if (command.type === 'save-rule') {
      if (!existing || existing.updatedAt !== command.expectedUpdatedAt)
        throw new StateConflictError();
      return {
        ...next,
        rules: current.rules.map((item) =>
          item.id === rule.id ? { ...rule, createdAt: existing.createdAt } : item,
        ),
      };
    }
    if (existing || Object.hasOwn(current.deletedRuleIds, rule.id)) throw new StateConflictError();
    const rules = [...current.rules];
    const index = command.afterId
      ? rules.findIndex((item) => item.id === command.afterId) + 1
      : rules.length;
    rules.splice(index, 0, { ...rule, createdAt: now });
    return { ...next, rules, ruleOrderUpdatedAt: now };
  }
  const index = current.rules.findIndex((rule) => rule.id === command.id);
  const rule = current.rules[index];
  if (!rule) throw new StateConflictError();
  if (command.type === 'toggle-rule') {
    if (rule.enabled === command.enabled) return current;
    return {
      ...next,
      rules: current.rules.map((item) =>
        item.id === rule.id ? { ...item, enabled: command.enabled, updatedAt: now } : item,
      ),
    };
  }
  if (command.type === 'delete-rule') {
    if (rule.updatedAt !== command.expectedUpdatedAt) throw new StateConflictError();
    return {
      ...next,
      rules: current.rules.filter((item) => item.id !== rule.id),
      deletedRuleIds: { ...current.deletedRuleIds, [rule.id]: now },
      ruleOrderUpdatedAt: now,
    };
  }
  const target = index + command.offset;
  if (target < 0 || target >= current.rules.length) return current;
  const rules = [...current.rules];
  rules.splice(index, 1);
  rules.splice(target, 0, rule);
  next = { ...next, rules, ruleOrderUpdatedAt: now };
  return next;
}

function mergeImportedPresets(current: Record<string, string>, incoming: Record<string, string>) {
  const reserved = new Set([...Object.keys(current), ...Object.keys(incoming)]);
  const additions = new Map<string, string>();
  const references = new Map<string, string>();
  for (const [name, value] of Object.entries(incoming)) {
    let target = name;
    if (Object.hasOwn(current, name)) {
      if (current[name] === value) continue;
      // Reserve incoming names too, so a renamed preset cannot shadow another imported preset.
      let suffix = 2;
      while (reserved.has(`${name}_${suffix}`)) suffix += 1;
      target = `${name}_${suffix}`;
      references.set(name, `$${target}`);
    }
    reserved.add(target);
    additions.set(target, value);
  }
  return {
    presets: additions.size ? { ...current, ...Object.fromEntries(additions) } : current,
    references: Object.fromEntries(references),
  };
}
