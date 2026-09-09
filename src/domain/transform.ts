import { JSONPath } from 'jsonpath-plus';
import type { Action, FilterCondition, ResponseKind } from './schema';

export interface TransformResult {
  value: unknown;
  changed: boolean;
}

interface PathMatch {
  parent?: Record<string | number, unknown> | unknown[];
  parentProperty?: string | number;
  value: unknown;
}

const conditionCache = new WeakMap<
  FilterCondition,
  {
    parts: string[];
    keywords: string[];
    regex: RegExp | null;
  }
>();
const regexCache = new WeakMap<Action, RegExp | null>();

export function applyActions(
  body: unknown,
  actions: Action[],
  kind: ResponseKind,
  options: { mutate?: boolean } = {},
): TransformResult {
  // The interceptor owns its freshly parsed response. Pure callers (including
  // the editor preview) keep the default copy, while the hot path avoids it.
  let result = options.mutate ? body : cloneValue(body);
  let changed = false;
  for (const action of actions) {
    if (kind === 'json' && action.type === 'regex') continue;
    if (kind === 'text' && action.type !== 'regex') continue;
    const next = applyAction(result, action);
    result = next.value;
    changed ||= next.changed;
  }
  return { value: result, changed };
}

export function testCondition(item: unknown, condition: FilterCondition): boolean {
  let compiled = conditionCache.get(condition);
  if (!compiled) {
    compiled = {
      parts: condition.field.split('.').filter(Boolean),
      keywords: splitKeywords(condition.value),
      regex:
        condition.operator === 'text_regex' ? compileRegex(String(condition.value ?? '')) : null,
    };
    conditionCache.set(condition, compiled);
  }
  const field = resolveFieldParts(item, compiled.parts, 0);
  switch (condition.operator) {
    case 'exists':
      return field.exists;
    case 'not_exists':
      return !field.exists;
    case 'is_empty':
      return field.exists && isEmpty(field.value);
    case 'is_not_empty':
      return field.exists && !isEmpty(field.value);
    case 'text_equals':
      return field.exists && String(field.value) === String(condition.value);
    case 'text_not_equals':
      return field.exists && String(field.value) !== String(condition.value);
    case 'text_contains':
      return (
        field.exists && compiled.keywords.some((keyword) => String(field.value).includes(keyword))
      );
    case 'text_not_contains':
      return (
        field.exists && compiled.keywords.every((keyword) => !String(field.value).includes(keyword))
      );
    case 'text_regex':
      return field.exists && (compiled.regex?.test(String(field.value)) ?? false);
    case 'number_equals':
      return compareNumbers(field.value, condition.value, (left, right) => left === right);
    case 'number_not_equals':
      return compareNumbers(field.value, condition.value, (left, right) => left !== right);
    case 'number_gt':
      return compareNumbers(field.value, condition.value, (left, right) => left > right);
    case 'number_gte':
      return compareNumbers(field.value, condition.value, (left, right) => left >= right);
    case 'number_lt':
      return compareNumbers(field.value, condition.value, (left, right) => left < right);
    case 'number_lte':
      return compareNumbers(field.value, condition.value, (left, right) => left <= right);
  }
}

function applyAction(body: unknown, action: Action): TransformResult {
  if (action.type === 'delete') return deleteByPath(body, action.path);
  if (action.type === 'replace') return replaceByPath(body, action.path, action.value);
  if (action.type === 'filter')
    return filterByCondition(body, action.iterablePath, action.condition);
  if (typeof body !== 'string') return { value: body, changed: false };
  try {
    if (!regexCache.has(action)) regexCache.set(action, compileRegex(action.pattern, action.flags));
    const regex = regexCache.get(action);
    if (!regex) return { value: body, changed: false };
    regex.lastIndex = 0;
    const value = body.replace(regex, action.replacement);
    return { value, changed: value !== body };
  } catch {
    return { value: body, changed: false };
  }
}

function deleteByPath(body: unknown, path: string): TransformResult {
  if (path === '$') return { value: null, changed: body !== null };
  const matches = queryAll(body, path);
  const arrays = new Map<unknown[], Set<number>>();
  let changed = false;

  for (const match of matches) {
    const parent = match.parent;
    const property = match.parentProperty;
    if (!parent || property === undefined) continue;
    if (Array.isArray(parent)) {
      const index = Number(property);
      if (!Number.isInteger(index)) continue;
      const indexes = arrays.get(parent) ?? new Set<number>();
      indexes.add(index);
      arrays.set(parent, indexes);
      continue;
    }
    if (Object.hasOwn(parent, property)) {
      delete parent[property];
      changed = true;
    }
  }

  for (const [array, indexes] of arrays) {
    let write = 0;
    for (let index = 0; index < array.length; index += 1) {
      if (indexes.has(index)) changed = true;
      else array[write++] = array[index];
    }
    array.length = write;
  }
  return { value: body, changed };
}

function replaceByPath(body: unknown, path: string, value: unknown): TransformResult {
  if (path === '$') return { value: cloneValue(value), changed: !jsonEqual(body, value) };
  let changed = false;
  for (const match of queryAll(body, path)) {
    const parent = match.parent;
    const property = match.parentProperty;
    if (!parent || property === undefined) continue;
    const record = parent as Record<string | number, unknown>;
    if (jsonEqual(record[property], value)) continue;
    Object.defineProperty(record, property, {
      value: cloneValue(value),
      writable: true,
      enumerable: true,
      configurable: true,
    });
    changed = true;
  }
  return { value: body, changed };
}

function filterByCondition(
  body: unknown,
  path: string,
  condition: FilterCondition,
): TransformResult {
  const arrays = queryAll(body, path).map((match) => match.value);
  let changed = false;
  for (const value of arrays) {
    if (!Array.isArray(value)) continue;
    let write = 0;
    for (let index = 0; index < value.length; index += 1) {
      if (testCondition(value[index], condition)) {
        changed = true;
      } else value[write++] = value[index];
    }
    value.length = write;
  }
  return { value: body, changed };
}

function queryAll(body: unknown, path: string): PathMatch[] {
  try {
    return JSONPath({ path, json: body as object, resultType: 'all' }) as PathMatch[];
  } catch {
    return [];
  }
}

function resolveFieldParts(
  current: unknown,
  parts: string[],
  index: number,
): { exists: boolean; value: unknown } {
  if (index >= parts.length) return { exists: true, value: current };
  if (current === null || typeof current !== 'object') return { exists: false, value: undefined };
  const part = parts[index];
  if (part === undefined) return { exists: true, value: current };
  const record = current as Record<string, unknown>;
  if (part === '*') {
    for (const child of Object.values(record)) {
      const result = resolveFieldParts(child, parts, index + 1);
      if (result.exists) return result;
    }
    return { exists: false, value: undefined };
  }
  if (!Object.hasOwn(record, part)) return { exists: false, value: undefined };
  return resolveFieldParts(record[part], parts, index + 1);
}

function isEmpty(value: unknown): boolean {
  if (value === null || value === undefined || value === '') return true;
  if (Array.isArray(value)) return value.length === 0;
  return typeof value === 'object' && Object.keys(value).length === 0;
}

function splitKeywords(value: unknown): string[] {
  return String(value ?? '')
    .split('|')
    .map((keyword) => keyword.trim())
    .filter(Boolean);
}

function compileRegex(pattern: string, flags?: string): RegExp | null {
  try {
    return new RegExp(pattern, flags);
  } catch {
    return null;
  }
}

function compareNumbers(
  leftValue: unknown,
  rightValue: unknown,
  compare: (left: number, right: number) => boolean,
): boolean {
  const left = finiteNumber(leftValue);
  const right = finiteNumber(rightValue);
  return left !== null && right !== null && compare(left, right);
}

function finiteNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string' || value.trim() === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function cloneValue<T>(value: T): T {
  return structuredClone(value);
}

function jsonEqual(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true;
  try {
    return JSON.stringify(left) === JSON.stringify(right);
  } catch {
    return false;
  }
}
