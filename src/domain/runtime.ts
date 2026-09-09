import {
  type Action,
  type AppState,
  filterOperators,
  httpMethods,
  type PageRuntimeSettings,
  type RuntimeRule,
  resolvePresetValue,
} from './schema';
import { ruleAppliesToHost } from './scope';

export function createPageRuntimeSettings(state: AppState, pageHost: string): PageRuntimeSettings {
  return {
    enabled: state.enabled,
    debug: state.debug,
    rules: state.enabled
      ? state.rules
          .filter((rule) => rule.enabled && ruleAppliesToHost(rule, pageHost))
          .map((rule) => ({
            id: rule.id,
            match: rule.match,
            responseType: rule.responseType,
            actions: rule.actions.map((action) => resolveAction(action, state.presets)),
          }))
      : [],
  };
}

function resolveAction(action: Action, presets: Record<string, string>): Action {
  if (action.type === 'replace') {
    return { ...action, value: resolvePresetValue(action.value, presets) ?? null };
  }
  if (action.type === 'filter') {
    const value = resolvePresetValue(action.condition.value, presets);
    return {
      ...action,
      condition:
        value === undefined
          ? { field: action.condition.field, operator: action.condition.operator }
          : { ...action.condition, value },
    };
  }
  if (action.type === 'regex') {
    return {
      ...action,
      pattern: String(resolvePresetValue(action.pattern, presets) ?? ''),
      replacement: String(resolvePresetValue(action.replacement, presets) ?? ''),
    };
  }
  return action;
}

export function isPageRuntimeSettings(value: unknown): value is PageRuntimeSettings {
  if (!isRecord(value) || typeof value.enabled !== 'boolean' || typeof value.debug !== 'boolean') {
    return false;
  }
  return Array.isArray(value.rules) && value.rules.every(isRuntimeRule);
}

function isRuntimeRule(value: unknown): value is RuntimeRule {
  if (!isRecord(value) || typeof value.id !== 'string' || !isRecord(value.match)) return false;
  if (
    typeof value.match.url !== 'string' ||
    !httpMethods.includes(value.match.method as (typeof httpMethods)[number]) ||
    !isStringMap(value.match.query) ||
    !isStringMap(value.match.headers) ||
    !isStringMap(value.match.postForm)
  ) {
    return false;
  }
  if (
    value.responseType !== 'auto' &&
    value.responseType !== 'json' &&
    value.responseType !== 'text'
  ) {
    return false;
  }
  return Array.isArray(value.actions) && value.actions.every(isAction);
}

function isAction(value: unknown): value is Action {
  if (!isRecord(value)) return false;
  if (value.type === 'delete') return isNonEmptyString(value.path);
  if (value.type === 'replace') return isNonEmptyString(value.path) && isJsonValue(value.value);
  if (value.type === 'regex') {
    return (
      typeof value.pattern === 'string' &&
      typeof value.flags === 'string' &&
      typeof value.replacement === 'string'
    );
  }
  return (
    value.type === 'filter' &&
    isNonEmptyString(value.iterablePath) &&
    isFilterCondition(value.condition)
  );
}

function isFilterCondition(value: unknown): boolean {
  if (!isRecord(value) || !isNonEmptyString(value.field)) return false;
  if (!filterOperators.includes(value.operator as (typeof filterOperators)[number])) return false;
  const operator = String(value.operator);
  return !operator.startsWith('text_') && !operator.startsWith('number_')
    ? value.value === undefined || isJsonValue(value.value)
    : isJsonValue(value.value);
}

function isStringMap(value: unknown): boolean {
  return (
    value === undefined ||
    (isRecord(value) && Object.values(value).every((entry) => typeof entry === 'string'))
  );
}

function isJsonValue(value: unknown): boolean {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return true;
  if (typeof value === 'number') return Number.isFinite(value);
  if (Array.isArray(value)) return value.every(isJsonValue);
  return isRecord(value) && Object.values(value).every(isJsonValue);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
