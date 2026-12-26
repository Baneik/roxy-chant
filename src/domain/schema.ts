import { z } from 'zod';
import { normalizeHostPattern } from './scope';

export const APP_SCHEMA_VERSION = 1 as const;
// Retain the v1 wire identifier so existing exported files round-trip unchanged.
export const RULES_EXPORT_FORMAT = 'neofetchspy-rules' as const;

export { filterOperators, httpMethods, responseKinds } from './model';

import {
  filterOperators,
  httpMethods,
  normalizeHeaderName,
  operatorNeedsValue,
  responseKinds,
} from './model';

const jsonPrimitiveSchema = z.union([z.string(), z.number().finite(), z.boolean(), z.null()]);
export type JsonValue =
  | string
  | number
  | boolean
  | null
  | JsonValue[]
  | { [key: string]: JsonValue };

export const jsonValueSchema: z.ZodType<JsonValue> = z.lazy(() =>
  z.union([jsonPrimitiveSchema, z.array(jsonValueSchema), z.record(z.string(), jsonValueSchema)]),
);

const stringMapSchema = z.record(z.string(), z.string());

export const filterConditionSchema = z.object({
  field: z.string().trim().min(1),
  operator: z.enum(filterOperators),
  value: jsonValueSchema.optional(),
});

export const actionSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('delete'),
    path: z.string().trim().min(1),
  }),
  z.object({
    type: z.literal('replace'),
    path: z.string().trim().min(1),
    value: jsonValueSchema,
  }),
  z.object({
    type: z.literal('filter'),
    iterablePath: z.string().trim().min(1),
    condition: filterConditionSchema,
  }),
  z.object({
    type: z.literal('regex'),
    pattern: z.string().min(1),
    flags: z.string().default('g'),
    replacement: z.string(),
  }),
]);

// Keep previously accepted rules readable so the user can repair them individually.
const storedRuleSchema = z.object({
  id: z.string().trim().min(1),
  name: z.string().trim().min(1),
  enabled: z.boolean(),
  scope: z
    .object({
      pageHosts: z.array(z.string().trim().min(1)).min(1),
    })
    .optional(),
  match: z.object({
    url: z.string().trim().min(1),
    method: z.enum(httpMethods),
    query: stringMapSchema.optional(),
    headers: stringMapSchema.optional(),
    postForm: stringMapSchema.optional(),
  }),
  responseType: z.enum(responseKinds),
  actions: z.array(actionSchema).min(1),
  createdAt: z.number().int().nonnegative(),
  updatedAt: z.number().int().nonnegative(),
});

export const ruleSchema = storedRuleSchema.superRefine((rule, context) => {
  const headers = Object.keys(rule.match.headers ?? {}).map(normalizeHeaderName);
  if (new Set(headers).size !== headers.length) {
    context.addIssue({
      code: 'custom',
      path: ['match', 'headers'],
      message: 'Header names must be unique regardless of case.',
    });
  }
  rule.actions.forEach((action, index) => {
    if (
      action.type === 'filter' &&
      operatorNeedsValue(action.condition.operator) &&
      action.condition.value === undefined
    ) {
      context.addIssue({
        code: 'custom',
        path: ['actions', index, 'condition', 'value'],
        message: 'The selected condition requires a value.',
      });
    }
  });
});

export const appStateSchema = z.object({
  schemaVersion: z.literal(APP_SCHEMA_VERSION),
  enabled: z.boolean(),
  debug: z.boolean(),
  settingsUpdatedAt: z.number().int().nonnegative(),
  rules: z.array(storedRuleSchema),
  ruleOrderUpdatedAt: z.number().int().nonnegative(),
  deletedRuleIds: z.record(z.string(), z.number().int().nonnegative()),
  presets: stringMapSchema,
  presetsUpdatedAt: z.number().int().nonnegative(),
  updatedAt: z.number().int().nonnegative(),
});

export type HttpMethod = (typeof httpMethods)[number];
export type ResponseKind = Exclude<(typeof responseKinds)[number], 'auto'>;
export type ResponseType = (typeof responseKinds)[number];
export type FilterOperator = (typeof filterOperators)[number];
export type FilterCondition = z.infer<typeof filterConditionSchema>;
export type Action = z.infer<typeof actionSchema>;
export type Rule = z.infer<typeof ruleSchema>;
export type AppState = z.infer<typeof appStateSchema>;

export type RuntimeRule = Pick<Rule, 'id' | 'match' | 'responseType' | 'actions'>;

export interface PageRuntimeSettings {
  enabled: boolean;
  debug: boolean;
  rules: RuntimeRule[];
}

export interface ValidationResult {
  valid: boolean;
  errors: string[];
}

export interface ImportResult {
  rules: Rule[];
  presets: Record<string, string>;
  errors: string[];
}

// An untouched installation is not a newer edit than an existing remote config.
export function createDefaultState(now = 0): AppState {
  return {
    schemaVersion: APP_SCHEMA_VERSION,
    enabled: true,
    debug: false,
    settingsUpdatedAt: now,
    rules: [],
    ruleOrderUpdatedAt: now,
    deletedRuleIds: {},
    presets: {},
    presetsUpdatedAt: now,
    updatedAt: now,
  };
}

export function createRule(now = Date.now()): Rule {
  return {
    id: createId('rule'),
    name: 'New rule',
    enabled: true,
    match: {
      url: '*://api.example.com/*',
      method: '*',
    },
    responseType: 'auto',
    actions: [
      {
        type: 'filter',
        iterablePath: '$.data.items',
        condition: { field: 'id', operator: 'exists' },
      },
    ],
    createdAt: now,
    updatedAt: now,
  };
}

export function parseAppState(input: unknown): AppState {
  const parsed = appStateSchema.safeParse(input);
  return parsed.success ? normalizeState(parsed.data) : createDefaultState();
}

export function validateRule(rule: Rule, presets: Record<string, string> = {}): ValidationResult {
  const parsed = ruleSchema.safeParse(rule);
  const errors = parsed.success
    ? []
    : parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`);

  if (!parsed.success) return { valid: false, errors };

  if (parsed.data.scope?.pageHosts.some((host) => normalizeHostPattern(host) === null))
    errors.push('Invalid page host scope.');

  parsed.data.actions.forEach((action, index) => {
    const prefix = `Action ${index + 1}`;
    if (action.type === 'regex') {
      const pattern = resolvePreset(action.pattern, presets);
      const replacement = resolveRegexReplacement(action.replacement, presets);
      if (pattern.missing) errors.push(`${prefix}: preset not found: ${pattern.name}`);
      if (replacement.missing) errors.push(`${prefix}: preset not found: ${replacement.name}`);
      if (!pattern.missing) {
        try {
          new RegExp(String(pattern.value), action.flags);
        } catch {
          errors.push(`${prefix}: invalid regular expression or flags`);
        }
      }
    }

    if (action.type === 'replace') {
      const value = resolvePreset(action.value, presets);
      if (value.missing) errors.push(`${prefix}: preset not found: ${value.name}`);
    }

    if (action.type === 'filter') {
      const { operator, value } = action.condition;
      const resolved = resolvePreset(value, presets);
      if (resolved.missing) errors.push(`${prefix}: preset not found: ${resolved.name}`);
      if (operator === 'text_regex' && !resolved.missing) {
        try {
          new RegExp(String(resolved.value ?? ''));
        } catch {
          errors.push(`${prefix}: invalid condition regular expression`);
        }
      }
      if (operator.startsWith('number_') && toFiniteNumber(resolved.value) === null) {
        errors.push(`${prefix}: invalid numeric comparison value`);
      }
    }
  });

  return { valid: errors.length === 0, errors };
}

export function parseRulesImport(text: string): ImportResult {
  try {
    const input: unknown = JSON.parse(text.replace(/^\uFEFF/, ''));
    const candidates = Array.isArray(input)
      ? input
      : isRecord(input) && input.format === RULES_EXPORT_FORMAT && Array.isArray(input.rules)
        ? input.rules
        : null;

    if (!candidates) {
      return {
        rules: [],
        presets: {},
        errors: ['The file does not contain a NeoFetchSpy rule list.'],
      };
    }
    if (isRecord(input) && input.version !== undefined && input.version !== APP_SCHEMA_VERSION) {
      return { rules: [], presets: {}, errors: ['Unsupported rules export version.'] };
    }
    const parsedPresets = stringMapSchema.safeParse(
      isRecord(input) && Object.hasOwn(input, 'presets') ? input.presets : {},
    );
    if (!parsedPresets.success) {
      return {
        rules: [],
        presets: {},
        errors: ['Invalid presets: expected an object with string values.'],
      };
    }
    if (candidates.length === 0 && Object.keys(parsedPresets.data).length === 0) {
      return { rules: [], presets: {}, errors: ['The file contains no rules or presets.'] };
    }

    const rules: Rule[] = [];
    const errors: string[] = [];
    candidates.forEach((candidate, index) => {
      const parsed = ruleSchema.safeParse(candidate);
      if (!parsed.success) {
        errors.push(`Rule ${index + 1}: ${parsed.error.issues[0]?.message ?? 'invalid rule'}`);
        return;
      }
      rules.push(normalizeRule(parsed.data));
    });
    return { rules, presets: parsedPresets.data, errors };
  } catch {
    return { rules: [], presets: {}, errors: ['Invalid JSON.'] };
  }
}

export function createRulesExport(rules: Rule[], presets: Record<string, string> = {}): string {
  return JSON.stringify(
    {
      format: RULES_EXPORT_FORMAT,
      version: APP_SCHEMA_VERSION,
      exportedAt: Date.now(),
      rules,
      presets,
    },
    null,
    2,
  );
}

export function normalizeRule(rule: Rule): Rule {
  const normalizeMap = (
    input: Record<string, string> | undefined,
    lowercaseKeys = false,
  ): Record<string, string> | undefined => {
    if (!input) return undefined;
    const entries = Object.entries(input)
      .map(
        ([key, value]) => [lowercaseKeys ? normalizeHeaderName(key) : key.trim(), value] as const,
      )
      .filter(([key]) => key.length > 0);
    return entries.length > 0 ? Object.fromEntries(entries) : undefined;
  };

  const pageHosts = rule.scope?.pageHosts
    .map((host) => normalizeHostPattern(host) ?? host.trim().toLowerCase())
    .filter((host): host is string => host !== null);

  return {
    ...rule,
    name: rule.name.trim(),
    scope: pageHosts && pageHosts.length > 0 ? { pageHosts: [...new Set(pageHosts)] } : undefined,
    match: {
      ...rule.match,
      url: rule.match.url.trim(),
      query: normalizeMap(rule.match.query),
      headers: normalizeMap(rule.match.headers, true),
      postForm: normalizeMap(rule.match.postForm),
    },
  };
}

export function resolvePresetValue(
  value: JsonValue | undefined,
  presets: Record<string, string>,
): JsonValue | undefined {
  const result = resolvePreset(value, presets);
  return result.missing ? value : (result.value as JsonValue | undefined);
}

function normalizeState(state: AppState): AppState {
  return {
    ...state,
    rules: state.rules.map(normalizeRule),
  };
}

function resolvePreset(
  value: JsonValue | undefined,
  presets: Record<string, string>,
): { value: JsonValue | undefined; missing: boolean; name?: string } {
  if (typeof value !== 'string' || !value.startsWith('$') || value.length === 1) {
    return { value, missing: false };
  }
  const name = value.slice(1);
  return Object.hasOwn(presets, name)
    ? { value: presets[name], missing: false, name }
    : { value, missing: true, name };
}

export function resolveRegexReplacement(
  value: string,
  presets: Record<string, string>,
): ReturnType<typeof resolvePreset> {
  // JS substitutions take precedence over similarly named presets, also during import.
  if (/^\$(?:[1-9$&'`]|0[1-9]|<[^>]+>)/.test(value)) return { value, missing: false };
  return resolvePreset(value, presets);
}

function toFiniteNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string' || value.trim() === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function createId(prefix: string): string {
  const id =
    globalThis.crypto?.randomUUID?.() ??
    `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  return `${prefix}_${id}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
