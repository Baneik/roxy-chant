import type { JSX } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import type { AppState } from '../../domain/schema';
import {
  decodeQuickConfig,
  encodeQuickConfig,
  type WebDavAction,
  type WebDavConfig,
} from '../../domain/webdav';
import { requestWebDavAction } from '../../infrastructure/runtime-messages';
import { saveWebDavConfig } from '../../infrastructure/webdav-storage';
import { KeyValueEditor } from '../components/KeyValueEditor';
import { Button, Field, Section, Switch } from '../components/Primitives';
import type { Language, Translator } from '../i18n';

export function SettingsPanel({
  state,
  config,
  language,
  setLanguage,
  onUpdateGlobals,
  onSavePresets,
  notify,
  onDirtyChange,
  t,
}: {
  state: AppState;
  config: WebDavConfig;
  language: Language;
  setLanguage: (language: Language) => Promise<void>;
  onUpdateGlobals: (patch: Pick<AppState, 'enabled' | 'debug'>) => Promise<void>;
  onSavePresets: (presets: Record<string, string>) => Promise<void>;
  notify: (message: string, error?: boolean) => void;
  onDirtyChange: (dirty: boolean) => void;
  t: Translator;
}): JSX.Element {
  const [presets, setPresets] = useState(state.presets);
  const [draft, setDraft] = useState(config);
  const [quickConfig, setQuickConfig] = useState('');
  const [working, setWorking] = useState(false);
  const [presetsDirty, setPresetsDirty] = useState(false);
  const [webDavDirty, setWebDavDirty] = useState(false);
  const dirty = presetsDirty || webDavDirty;

  useEffect(() => {
    if (presetsDirty) return;
    setPresets(state.presets);
  }, [state.presets, presetsDirty]);
  useEffect(() => {
    if (webDavDirty) return;
    setDraft(config);
  }, [config, webDavDirty]);
  useEffect(() => onDirtyChange(dirty), [dirty, onDirtyChange]);

  const updateDraft = (patch: Partial<WebDavConfig>): void => {
    setDraft((current) => ({ ...current, ...patch }));
    setWebDavDirty(true);
  };

  const saveConfig = async (): Promise<WebDavConfig> => {
    const saved = await saveWebDavConfig(draft);
    setDraft(saved);
    setWebDavDirty(false);
    notify(t('saved'));
    return saved;
  };

  const runAction = async (action: WebDavAction): Promise<void> => {
    if (action === 'upload' && !window.confirm(t('confirmUpload'))) return;
    if (action === 'pull' && !window.confirm(t('confirmPull'))) return;
    setWorking(true);
    await saveWebDavConfig(draft);
    setWebDavDirty(false);
    const result = await requestWebDavAction(action);
    notify(result.message, !result.ok);
    setWorking(false);
  };

  return (
    <div class="nfs-editor nfs-settings-editor">
      <header class="nfs-editor-header">
        <div>
          <div class="nfs-editor-status-line">
            <span class="nfs-editor-eyebrow">NeoFetchSpy</span>
            {dirty && <span class="nfs-unsaved-badge">{t('unsavedChanges')}</span>}
          </div>
          <h1>{t('settings')}</h1>
          <p>{t('appTagline')}</p>
        </div>
      </header>

      <Section title={t('preferences')}>
        <div class="nfs-settings-stack nfs-preferences-stack">
          <div class="nfs-inline-setting">
            <div>
              <strong>{t('globalEnabled')}</strong>
              <span>{state.enabled ? t('enabled') : t('disabled')}</span>
            </div>
            <Switch
              checked={state.enabled}
              label={t('globalEnabled')}
              onChange={(enabled) => void onUpdateGlobals({ enabled, debug: state.debug })}
            />
          </div>
          <div class="nfs-inline-setting">
            <div>
              <strong>{t('debugLogs')}</strong>
              <span>console.debug('[NeoFetchSpy]')</span>
            </div>
            <Switch
              checked={state.debug}
              label={t('debugLogs')}
              onChange={(debug) => void onUpdateGlobals({ enabled: state.enabled, debug })}
            />
          </div>
          <Field label={t('language')}>
            <select
              value={language}
              onChange={(event) => void setLanguage(event.currentTarget.value as Language)}
            >
              <option value="auto">{t('browserLanguage')}</option>
              <option value="en">{t('english')}</option>
              <option value="zh-CN">{t('chinese')}</option>
              <option value="ja">{t('japanese')}</option>
            </select>
          </Field>
        </div>
      </Section>

      <Section
        title={t('presets')}
        description={t('presetsHint')}
        actions={
          <Button
            variant="primary"
            onClick={() =>
              void onSavePresets(presets).then(() => {
                setPresetsDirty(false);
              })
            }
          >
            {t('savePresets')}
          </Button>
        }
      >
        <KeyValueEditor
          value={presets}
          onChange={(next) => {
            setPresets(next ?? {});
            setPresetsDirty(true);
          }}
          t={t}
        />
      </Section>

      <Section title={t('webDav')}>
        <div class="nfs-settings-stack">
          <div class="nfs-inline-setting">
            <div>
              <strong>{t('webDavEnabled')}</strong>
              <span>{draft.enabled ? t('enabled') : t('disabled')}</span>
            </div>
            <Switch
              checked={draft.enabled}
              label={t('webDavEnabled')}
              onChange={(enabled) => updateDraft({ enabled })}
            />
          </div>
          <div class="nfs-inline-setting">
            <div>
              <strong>{t('autoSync')}</strong>
              <span>{draft.autoSync ? t('enabled') : t('disabled')}</span>
            </div>
            <Switch
              checked={draft.autoSync}
              label={t('autoSync')}
              onChange={(autoSync) => updateDraft({ autoSync })}
            />
          </div>
          <div class="nfs-form-grid">
            <Field label={t('serverUrl')} className="is-wide">
              <input
                placeholder="https://dav.example.com/"
                value={draft.serverUrl}
                onInput={(event) => updateDraft({ serverUrl: event.currentTarget.value })}
              />
            </Field>
            <Field label={t('username')}>
              <input
                value={draft.username}
                autoComplete="username"
                onInput={(event) => updateDraft({ username: event.currentTarget.value })}
              />
            </Field>
            <Field label={t('password')}>
              <input
                type="password"
                value={draft.password}
                autoComplete="current-password"
                onInput={(event) => updateDraft({ password: event.currentTarget.value })}
              />
            </Field>
            <Field label={t('remotePath')} className="is-wide">
              <input
                value={draft.remotePath}
                onInput={(event) => updateDraft({ remotePath: event.currentTarget.value })}
              />
            </Field>
          </div>
          <Field label={t('quickConfig')} hint={t('quickConfigHint')}>
            <textarea
              rows={3}
              value={quickConfig}
              onInput={(event) => setQuickConfig(event.currentTarget.value)}
            />
          </Field>
          <div class="nfs-button-row nfs-webdav-actions">
            <Button variant="ghost" onClick={() => setQuickConfig(encodeQuickConfig(draft))}>
              {t('generateConfig')}
            </Button>
            <Button
              variant="ghost"
              onClick={() => {
                const parsed = decodeQuickConfig(quickConfig, draft);
                if (!parsed) return notify(t('invalidJson'), true);
                setDraft(parsed);
                setWebDavDirty(true);
                notify(t('quickConfigApplied'));
              }}
            >
              {t('applyConfig')}
            </Button>
            <Button variant="primary" onClick={() => void saveConfig()}>
              {t('saveWebDav')}
            </Button>
          </div>
          <div class="nfs-sync-panel">
            <div>
              <strong>
                {working
                  ? t('syncing')
                  : draft.lastResult === 'never'
                    ? t('neverSynced')
                    : draft.lastResult}
              </strong>
              <span>
                {draft.lastSyncAt
                  ? t('lastSync', {
                      date: new Date(draft.lastSyncAt).toLocaleString(),
                      message: draft.lastMessage,
                    })
                  : t('neverSynced')}
              </span>
            </div>
            <div class="nfs-button-row">
              <Button disabled={working} onClick={() => void runAction('test')}>
                {t('testConnection')}
              </Button>
              <Button disabled={working} onClick={() => void runAction('pull')}>
                {t('pull')}
              </Button>
              <Button disabled={working} onClick={() => void runAction('upload')}>
                {t('upload')}
              </Button>
            </div>
          </div>
        </div>
      </Section>
    </div>
  );
}
