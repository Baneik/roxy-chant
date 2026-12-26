export const httpMethods = [
  '*',
  'GET',
  'POST',
  'PUT',
  'PATCH',
  'DELETE',
  'HEAD',
  'OPTIONS',
] as const;

export const responseKinds = ['auto', 'json', 'text'] as const;

export const filterOperators = [
  'exists',
  'not_exists',
  'is_empty',
  'is_not_empty',
  'text_equals',
  'text_not_equals',
  'text_contains',
  'text_not_contains',
  'text_regex',
  'number_equals',
  'number_not_equals',
  'number_gt',
  'number_gte',
  'number_lt',
  'number_lte',
] as const;

export function operatorNeedsValue(operator: string): boolean {
  return operator.startsWith('text_') || operator.startsWith('number_');
}

export function normalizeHeaderName(key: string): string {
  return key.trim().toLowerCase();
}
