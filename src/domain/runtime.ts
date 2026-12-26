import { isRuntimeRule } from './runtime-validation';
import {
  type Action,
  type AppState,
  type PageRuntimeSettings,
  resolvePresetValue,
  resolveRegexReplacement,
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
            actions: rule.actions.map((action) => resolveActionPresets(action, state.presets)),
          }))
          .filter(isRuntimeRule)
      : [],
  };
}

export function resolveActionPresets(action: Action, presets: Record<string, string>): Action {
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
      replacement: String(resolveRegexReplacement(action.replacement, presets).value ?? ''),
    };
  }
  return action;
}

export { isPageRuntimeSettings } from './runtime-validation';
