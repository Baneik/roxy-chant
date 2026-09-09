import type { JSX } from 'preact';
import { useState } from 'preact/hooks';
import { browser } from 'wxt/browser';
import { dispatchCommand } from '../../infrastructure/state-client';
import { BrandMark, Button, Switch } from '../components/Primitives';
import { useStoredState } from '../hooks';
import { useI18n } from '../i18n';
import { useTheme } from '../theme';

export function PopupApp(): JSX.Element {
  useTheme();
  const state = useStoredState();
  const [error, setError] = useState('');
  const { t } = useI18n();
  if (!state) return <div class="nfs-loading">{t('loading')}</div>;
  const active = state.rules.filter((rule) => rule.enabled);

  const toggleGlobal = async (enabled: boolean): Promise<void> => {
    try {
      await dispatchCommand({ type: 'globals', patch: { enabled } });
      setError('');
    } catch (error) {
      setError(error instanceof Error ? error.message : t('operationFailed'));
    }
  };

  return (
    <main class="nfs-popup">
      <header class="nfs-popup-header">
        <BrandMark />
        <div>
          <h1>{t('appName')}</h1>
          <p>{t('appTagline')}</p>
        </div>
      </header>
      <section class={`nfs-popup-status ${state.enabled ? 'is-on' : ''}`}>
        <div>
          <span class="nfs-live-dot" />
          <div>
            <strong>{state.enabled ? t('enabled') : t('disabled')}</strong>
            <small>{t('activeRules', { active: active.length, total: state.rules.length })}</small>
          </div>
        </div>
        <Switch
          checked={state.enabled}
          label={t('globalEnabled')}
          onChange={(enabled) => void toggleGlobal(enabled)}
        />
      </section>
      {error && (
        <p class="nfs-field-error" role="alert">
          {error}
        </p>
      )}
      <section class="nfs-popup-rules">
        <header>
          <h2>{t('rules')}</h2>
          <span>{active.length}</span>
        </header>
        {active.length === 0 ? (
          <p class="nfs-popup-empty">{t('noRules')}</p>
        ) : (
          active.slice(0, 5).map((rule) => (
            <button
              type="button"
              class="nfs-popup-rule"
              key={rule.id}
              title={t('editRule', { name: rule.name })}
              onClick={() => void openEditor(rule.id)}
            >
              <span class="nfs-popup-rule-dot" />
              <div>
                <strong>{rule.name}</strong>
                <small>
                  {rule.match.method} · {rule.match.url}
                </small>
              </div>
              <span class="nfs-popup-rule-arrow" aria-hidden="true">
                →
              </span>
            </button>
          ))
        )}
      </section>
      <Button variant="primary" class="nfs-popup-open" onClick={() => void openEditor()}>
        {t('openSettings')} <span>→</span>
      </Button>
    </main>
  );
}

async function openEditor(ruleId?: string): Promise<void> {
  const url = new URL(browser.runtime.getURL('/options.html'));
  if (ruleId) url.searchParams.set('rule', ruleId);
  await browser.tabs.create({ url: url.href });
  window.close();
}
