import type { JSX } from 'preact';
import { type Action, type FilterOperator, filterOperators } from '../../domain/schema';
import type { Translator } from '../i18n';
import { JsonValueInput } from './JsonValueInput';
import { Field, IconButton } from './Primitives';

const actionTypes: Action['type'][] = ['filter', 'delete', 'replace', 'regex'];

export function ActionEditor({
  action,
  index,
  count,
  onChange,
  onMove,
  onRemove,
  t,
}: {
  action: Action;
  index: number;
  count: number;
  onChange: (action: Action) => void;
  onMove: (offset: -1 | 1) => void;
  onRemove: () => void;
  t: Translator;
}): JSX.Element {
  return (
    <article class="nfs-action-card">
      <header>
        <div class="nfs-action-title">
          <span class="nfs-action-index">{index + 1}</span>
          <select
            value={action.type}
            aria-label={t('action', { index: index + 1 })}
            onChange={(event) =>
              onChange(defaultAction(event.currentTarget.value as Action['type']))
            }
          >
            {actionTypes.map((type) => (
              <option value={type}>{actionLabel(type, t)}</option>
            ))}
          </select>
        </div>
        <div class="nfs-action-controls">
          <IconButton label={t('moveUp')} disabled={index === 0} onClick={() => onMove(-1)}>
            ↑
          </IconButton>
          <IconButton
            label={t('moveDown')}
            disabled={index === count - 1}
            onClick={() => onMove(1)}
          >
            ↓
          </IconButton>
          <IconButton label={t('removeAction')} class="is-danger" onClick={onRemove}>
            ×
          </IconButton>
        </div>
      </header>
      <div class="nfs-action-grid">{renderFields(action, onChange, t)}</div>
    </article>
  );
}

function renderFields(
  action: Action,
  onChange: (action: Action) => void,
  t: Translator,
): JSX.Element {
  if (action.type === 'delete') {
    return (
      <Field label={t('jsonPath')} className="is-wide">
        <input
          value={action.path}
          onInput={(event) => onChange({ ...action, path: event.currentTarget.value })}
        />
      </Field>
    );
  }
  if (action.type === 'replace') {
    return (
      <>
        <Field label={t('jsonPath')}>
          <input
            value={action.path}
            onInput={(event) => onChange({ ...action, path: event.currentTarget.value })}
          />
        </Field>
        <Field label={t('replacementValue')} className="is-wide">
          <JsonValueInput
            value={action.value}
            onChange={(value) => onChange({ ...action, value })}
            t={t}
          />
        </Field>
      </>
    );
  }
  if (action.type === 'regex') {
    return (
      <>
        <Field label={t('pattern')}>
          <input
            value={action.pattern}
            onInput={(event) => onChange({ ...action, pattern: event.currentTarget.value })}
          />
        </Field>
        <Field label={t('flags')}>
          <input
            value={action.flags}
            onInput={(event) => onChange({ ...action, flags: event.currentTarget.value })}
          />
        </Field>
        <Field label={t('replacement')} className="is-wide">
          <textarea
            rows={2}
            value={action.replacement}
            onInput={(event) => onChange({ ...action, replacement: event.currentTarget.value })}
          />
        </Field>
      </>
    );
  }
  const needsValue =
    action.condition.operator.startsWith('text_') ||
    action.condition.operator.startsWith('number_');
  return (
    <>
      <Field label={t('arrayPath')}>
        <input
          value={action.iterablePath}
          onInput={(event) => onChange({ ...action, iterablePath: event.currentTarget.value })}
        />
      </Field>
      <Field label={t('fieldPath')}>
        <input
          value={action.condition.field}
          onInput={(event) =>
            onChange({
              ...action,
              condition: { ...action.condition, field: event.currentTarget.value },
            })
          }
        />
      </Field>
      <Field label={t('condition')}>
        <select
          value={action.condition.operator}
          onChange={(event) => {
            const operator = event.currentTarget.value as FilterOperator;
            onChange({
              ...action,
              condition:
                operator.startsWith('text_') || operator.startsWith('number_')
                  ? { ...action.condition, operator, value: action.condition.value ?? '' }
                  : { field: action.condition.field, operator },
            });
          }}
        >
          {filterOperators.map((operator) => (
            <option value={operator}>{operatorLabel(operator, t)}</option>
          ))}
        </select>
      </Field>
      {needsValue && (
        <Field label={t('compareValue')}>
          <input
            value={String(action.condition.value ?? '')}
            onInput={(event) =>
              onChange({
                ...action,
                condition: { ...action.condition, value: event.currentTarget.value },
              })
            }
          />
        </Field>
      )}
    </>
  );
}

function defaultAction(type: Action['type']): Action {
  if (type === 'delete') return { type, path: '$.data.debug' };
  if (type === 'replace') return { type, path: '$.data.value', value: null };
  if (type === 'regex') return { type, pattern: 'old', flags: 'g', replacement: 'new' };
  return { type, iterablePath: '$.data.items', condition: { field: 'id', operator: 'exists' } };
}

function actionLabel(type: Action['type'], t: Translator): string {
  if (type === 'filter') return t('filter');
  if (type === 'delete') return t('deleteAction');
  if (type === 'replace') return t('replace');
  return t('regex');
}

function operatorLabel(operator: FilterOperator, t: Translator): string {
  const keys: Record<FilterOperator, Parameters<Translator>[0]> = {
    exists: 'statusExists',
    not_exists: 'statusNotExists',
    is_empty: 'statusEmpty',
    is_not_empty: 'statusNotEmpty',
    text_equals: 'textEquals',
    text_not_equals: 'textNotEquals',
    text_contains: 'textContains',
    text_not_contains: 'textNotContains',
    text_regex: 'textRegex',
    number_equals: 'numberEquals',
    number_not_equals: 'numberNotEquals',
    number_gt: 'numberGt',
    number_gte: 'numberGte',
    number_lt: 'numberLt',
    number_lte: 'numberLte',
  };
  return t(keys[operator]);
}

export { defaultAction };
