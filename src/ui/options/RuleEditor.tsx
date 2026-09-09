import type { JSX } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import type { Action, HttpMethod, ResponseType, Rule } from '../../domain/schema';
import { formatPageHosts, parsePageHosts } from '../../domain/scope';
import { ActionEditor, defaultAction } from '../components/ActionEditor';
import { KeyValueEditor } from '../components/KeyValueEditor';
import { Button, Field, Section, Switch } from '../components/Primitives';
import type { Translator } from '../i18n';

export function RuleEditor({
  rule,
  dirty,
  onChange,
  onSave,
  onDuplicate,
  onDelete,
  onMoveRule,
  canMoveUp,
  canMoveDown,
  t,
}: {
  rule: Rule;
  dirty: boolean;
  onChange: (rule: Rule) => void;
  onSave: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onMoveRule: (offset: -1 | 1) => void;
  canMoveUp: boolean;
  canMoveDown: boolean;
  t: Translator;
}): JSX.Element {
  const [pageHostsText, setPageHostsText] = useState(() => formatPageHosts(rule.scope?.pageHosts));

  useEffect(() => {
    setPageHostsText(formatPageHosts(rule.scope?.pageHosts));
  }, [rule.id]);

  const changeAction = (index: number, action: Action): void => {
    const actions = [...rule.actions];
    actions[index] = action;
    onChange({ ...rule, actions });
  };

  return (
    <div class="nfs-editor">
      <header class="nfs-editor-header">
        <div>
          <div class="nfs-editor-status-line">
            <span class="nfs-editor-eyebrow">{rule.enabled ? t('enabled') : t('disabled')}</span>
            {dirty && <span class="nfs-unsaved-badge">{t('unsavedChanges')}</span>}
          </div>
          <h1>{rule.name || t('newRule')}</h1>
          <p>{rule.match.url}</p>
        </div>
        <div class="nfs-editor-toolbar">
          <Button variant="ghost" disabled={!canMoveUp} onClick={() => onMoveRule(-1)}>
            ↑ {t('moveUp')}
          </Button>
          <Button variant="ghost" disabled={!canMoveDown} onClick={() => onMoveRule(1)}>
            ↓ {t('moveDown')}
          </Button>
          <Button variant="secondary" onClick={onDuplicate}>
            {t('duplicate')}
          </Button>
          <Button variant="danger" onClick={onDelete}>
            {t('delete')}
          </Button>
          <Button variant="primary" onClick={onSave}>
            {t('save')}
          </Button>
        </div>
      </header>

      <Section title={t('basics')}>
        <div class="nfs-form-grid">
          <Field label={t('ruleName')} className="is-wide">
            <input
              value={rule.name}
              onInput={(event) => onChange({ ...rule, name: event.currentTarget.value })}
            />
          </Field>
          <Field label={t('pageHosts')} hint={t('pageHostsHint')} className="is-wide">
            <input
              value={pageHostsText}
              placeholder="example.com, *.example.com"
              onInput={(event) => {
                const text = event.currentTarget.value;
                setPageHostsText(text);
                const pageHosts = parsePageHosts(text);
                onChange({ ...rule, scope: pageHosts ? { pageHosts } : undefined });
              }}
              onBlur={() => setPageHostsText(formatPageHosts(rule.scope?.pageHosts))}
            />
          </Field>
          <Field label={t('responseType')}>
            <select
              value={rule.responseType}
              onChange={(event) =>
                onChange({ ...rule, responseType: event.currentTarget.value as ResponseType })
              }
            >
              <option value="auto">{t('automatic')}</option>
              <option value="json">{t('json')}</option>
              <option value="text">{t('text')}</option>
            </select>
          </Field>
          <div class="nfs-inline-setting">
            <div>
              <strong>{t('enabled')}</strong>
              <span>{rule.enabled ? t('enabled') : t('disabled')}</span>
            </div>
            <Switch
              checked={rule.enabled}
              label={t('enabled')}
              onChange={(enabled) => onChange({ ...rule, enabled })}
            />
          </div>
        </div>
      </Section>

      <Section title={t('requestMatch')}>
        <div class="nfs-form-grid">
          <Field label={t('urlPattern')} className="is-wide">
            <input
              value={rule.match.url}
              placeholder="*://api.example.com/*"
              onInput={(event) =>
                onChange({ ...rule, match: { ...rule.match, url: event.currentTarget.value } })
              }
            />
          </Field>
          <Field label={t('method')}>
            <select
              value={rule.match.method}
              onChange={(event) =>
                onChange({
                  ...rule,
                  match: { ...rule.match, method: event.currentTarget.value as HttpMethod },
                })
              }
            >
              {['*', 'GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'].map((method) => (
                <option value={method}>{method}</option>
              ))}
            </select>
          </Field>
        </div>
        <div class="nfs-match-groups">
          <div>
            <h3>{t('query')}</h3>
            <KeyValueEditor
              value={rule.match.query}
              onChange={(query) => onChange({ ...rule, match: { ...rule.match, query } })}
              t={t}
            />
          </div>
          <div>
            <h3>{t('headers')}</h3>
            <KeyValueEditor
              value={rule.match.headers}
              onChange={(headers) => onChange({ ...rule, match: { ...rule.match, headers } })}
              t={t}
            />
          </div>
          <div>
            <h3>{t('postForm')}</h3>
            <KeyValueEditor
              value={rule.match.postForm}
              onChange={(postForm) => onChange({ ...rule, match: { ...rule.match, postForm } })}
              t={t}
            />
          </div>
        </div>
      </Section>

      <Section
        title={t('actions')}
        description={t('rulePriorityHint')}
        actions={
          <div class="nfs-add-actions">
            <Button
              variant="ghost"
              onClick={() =>
                onChange({ ...rule, actions: [...rule.actions, defaultAction('filter')] })
              }
            >
              {t('addFilter')}
            </Button>
            <Button
              variant="ghost"
              onClick={() =>
                onChange({ ...rule, actions: [...rule.actions, defaultAction('delete')] })
              }
            >
              {t('addDelete')}
            </Button>
            <Button
              variant="ghost"
              onClick={() =>
                onChange({ ...rule, actions: [...rule.actions, defaultAction('replace')] })
              }
            >
              {t('addReplace')}
            </Button>
            <Button
              variant="ghost"
              onClick={() =>
                onChange({ ...rule, actions: [...rule.actions, defaultAction('regex')] })
              }
            >
              {t('addRegex')}
            </Button>
          </div>
        }
      >
        <div class="nfs-action-list">
          {rule.actions.map((action, index) => (
            <ActionEditor
              key={`${rule.id}-${index}`}
              action={action}
              index={index}
              count={rule.actions.length}
              t={t}
              onChange={(next) => changeAction(index, next)}
              onMove={(offset) => {
                const target = index + offset;
                if (target < 0 || target >= rule.actions.length) return;
                const actions = [...rule.actions];
                const current = actions[index];
                const other = actions[target];
                if (!current || !other) return;
                actions[index] = other;
                actions[target] = current;
                onChange({ ...rule, actions });
              }}
              onRemove={() =>
                onChange({
                  ...rule,
                  actions: rule.actions.filter((_, actionIndex) => actionIndex !== index),
                })
              }
            />
          ))}
        </div>
      </Section>

      <div class="nfs-security-note">{t('securityNote')}</div>
    </div>
  );
}
