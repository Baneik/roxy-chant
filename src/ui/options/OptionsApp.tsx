import type { JSX } from 'preact';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import {
  type AppState,
  createRule,
  createRulesExport,
  parseRulesImport,
  type Rule,
} from '../../domain/schema';
import { loadAppState } from '../../infrastructure/app-storage';
import { dispatchCommand } from '../../infrastructure/state-client';
import { BrandMark, Button, Switch } from '../components/Primitives';
import { useStoredState, useWebDavConfig } from '../hooks';
import { useI18n } from '../i18n';
import { useTheme } from '../theme';
import { RuleEditor } from './RuleEditor';
import { SettingsPanel } from './SettingsPanel';

type View = 'rules' | 'settings';

export function OptionsApp(): JSX.Element {
  useTheme();
  const storedState = useStoredState();
  const webDavConfig = useWebDavConfig();
  const { language, setLanguage, t } = useI18n();
  const [view, setView] = useState<View>('rules');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Rule | null>(null);
  const [draftDirty, setDraftDirty] = useState(false);
  const [settingsDirty, setSettingsDirty] = useState(false);
  const [settingsGeneration, setSettingsGeneration] = useState(0);
  const draftUpdatedAt = useRef<number | null>(null);
  const [search, setSearch] = useState('');
  const [toast, setToast] = useState<{ message: string; error: boolean } | null>(null);
  const importInput = useRef<HTMLInputElement>(null);
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const editRevision = useRef(0);

  useLayoutEffect(() => {
    if (!storedState) return;
    if (draftDirty && selectedId) return;
    const requested = new URLSearchParams(location.search).get('rule');
    const nextId =
      selectedId && storedState.rules.some((rule) => rule.id === selectedId)
        ? selectedId
        : requested && storedState.rules.some((rule) => rule.id === requested)
          ? requested
          : (storedState.rules[0]?.id ?? null);
    setSelectedId(nextId);
  }, [storedState, selectedId, draftDirty]);

  useLayoutEffect(() => {
    const selected = storedState?.rules.find((rule) => rule.id === selectedId) ?? null;
    if (!selected) {
      if (draftDirty) return;
      setDraft(null);
      setDraftDirty(false);
      draftUpdatedAt.current = null;
      return;
    }
    if (draft?.id !== selected.id) {
      setDraft(structuredClone(selected));
      setDraftDirty(false);
      draftUpdatedAt.current = selected.updatedAt;
      return;
    }
    if (!draftDirty && selected.updatedAt !== draftUpdatedAt.current) {
      setDraft(structuredClone(selected));
      draftUpdatedAt.current = selected.updatedAt;
    }
  }, [storedState, selectedId, draft?.id, draftDirty]);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 3_600);
    return () => clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    if (!draftDirty && !settingsDirty) return;
    const warnBeforeUnload = (event: BeforeUnloadEvent): void => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warnBeforeUnload);
    return () => window.removeEventListener('beforeunload', warnBeforeUnload);
  }, [draftDirty, settingsDirty]);

  const notify = (message: string, error = false): void => setToast({ message, error });

  const filteredRules = useMemo(() => {
    if (!storedState) return [];
    const query = search.trim().toLowerCase();
    return query
      ? storedState.rules.filter((rule) =>
          `${rule.name} ${rule.match.url}`.toLowerCase().includes(query),
        )
      : storedState.rules;
  }, [storedState, search]);

  if (!storedState || !webDavConfig) return <div class="nfs-loading">{t('loading')}</div>;

  const confirmDraftNavigation = (): boolean => {
    const hasUnsavedChanges = view === 'settings' ? settingsDirty : draftDirty;
    if (!hasUnsavedChanges) return true;
    if (!window.confirm(t('confirmDiscard'))) return false;
    if (view === 'settings') {
      setSettingsDirty(false);
      return true;
    }
    const selected = storedState.rules.find((rule) => rule.id === selectedId) ?? null;
    setDraft(selected ? structuredClone(selected) : null);
    setDraftDirty(false);
    draftUpdatedAt.current = selected?.updatedAt ?? null;
    return true;
  };

  const selectRule = (ruleId: string): void => {
    if (view === 'rules' && ruleId === selectedId) return;
    if (!confirmDraftNavigation()) return;
    setSelectedId(ruleId);
    setView('rules');
  };

  const showSettings = (): void => {
    if (view === 'settings') return;
    if (!confirmDraftNavigation()) return;
    setView('settings');
  };

  const attempt = async (operation: () => Promise<void>): Promise<void> => {
    try {
      await operation();
    } catch (error) {
      notify(error instanceof Error ? error.message : t('operationFailed'), true);
    }
  };

  const saveCurrentRule = () =>
    attempt(async () => {
      if (!draft) return;
      const revision = editRevision.current;
      const next = await dispatchCommand({
        type: 'save-rule',
        rule: draft,
        expectedUpdatedAt: draftUpdatedAt.current ?? draft.updatedAt,
      });
      const saved = next.rules.find((rule) => rule.id === draft.id);
      if (!saved) return;
      if (draftRef.current?.id === saved.id) {
        draftUpdatedAt.current = saved.updatedAt;
        if (editRevision.current === revision) {
          setDraft(saved);
          setDraftDirty(false);
        }
      }
      notify(t('saved'));
    });

  const addRule = () =>
    attempt(async () => {
      if (!confirmDraftNavigation()) return;
      const rule = { ...createRule(), name: t('newRule') };
      await dispatchCommand({ type: 'add-rule', rule });
      setSearch('');
      setView('rules');
      setSelectedId(rule.id);
      notify(t('createdRule'));
    });

  const duplicateRule = () =>
    attempt(async () => {
      if (!draft) return;
      const copy = {
        ...structuredClone(draft),
        id: createRule().id,
        name: `${draft.name} · ${t('duplicate')}`,
      };
      await dispatchCommand({ type: 'add-rule', rule: copy, afterId: draft.id });
      setDraftDirty(false);
      setSearch('');
      setSelectedId(copy.id);
      notify(t('copiedRule'));
    });

  const deleteRule = () =>
    attempt(async () => {
      if (!draft || !window.confirm(t('confirmDelete', { name: draft.name }))) return;
      const index = storedState.rules.findIndex((rule) => rule.id === draft.id);
      const next = await dispatchCommand({
        type: 'delete-rule',
        id: draft.id,
        expectedUpdatedAt: draftUpdatedAt.current ?? draft.updatedAt,
      });
      setDraftDirty(false);
      setSelectedId(next.rules[Math.min(index, next.rules.length - 1)]?.id ?? null);
      notify(t('deletedRule'));
    });

  const moveRule = (id: string, offset: -1 | 1) =>
    attempt(async () => {
      await dispatchCommand({ type: 'move-rule', id, offset });
    });

  const toggleRule = (id: string, enabled: boolean) =>
    attempt(async () => {
      const next = await dispatchCommand({ type: 'toggle-rule', id, enabled });
      const saved = next.rules.find((rule) => rule.id === id);
      if (
        draft?.id === id &&
        saved &&
        storedState.rules.find((rule) => rule.id === id)?.updatedAt === draftUpdatedAt.current
      ) {
        setDraft((current) => (current ? { ...current, enabled } : current));
        draftUpdatedAt.current = saved.updatedAt;
      }
    });

  const importRules = (file: File) =>
    attempt(async () => {
      const result = parseRulesImport(await file.text());
      const presetCount = Object.keys(result.presets).length;
      if (result.rules.length === 0 && presetCount === 0)
        return notify(result.errors.join('; '), true);
      const hasUnsavedChanges = view === 'settings' ? settingsDirty : draftDirty;
      if (hasUnsavedChanges && !window.confirm(t('confirmDiscard'))) return;
      const next = await dispatchCommand({
        type: 'import-rules',
        rules: result.rules,
        presets: result.presets,
      });
      setDraft(null);
      setDraftDirty(false);
      setSettingsDirty(false);
      setSettingsGeneration((generation) => generation + 1);
      setView(result.rules.length ? 'rules' : 'settings');
      setSearch('');
      if (result.rules.length)
        setSelectedId(next.rules[next.rules.length - result.rules.length]?.id ?? null);
      notify(
        result.errors.length
          ? t('importPartial', {
              count: result.rules.length,
              presets: presetCount,
              failed: result.errors.length,
            })
          : t('importComplete', { count: result.rules.length, presets: presetCount }),
      );
    });

  const exportRules = () =>
    attempt(async () => {
      const current = await loadAppState();
      downloadText(
        `roxy-chant-rules-${new Date().toISOString().slice(0, 10)}.json`,
        createRulesExport(current.rules, current.presets),
      );
      notify(t('exportComplete'));
    });

  const updateGlobals = (patch: Partial<Pick<AppState, 'enabled' | 'debug'>>) =>
    attempt(async () => {
      await dispatchCommand({ type: 'globals', patch });
      notify(t('globalUpdated'));
    });

  const savePresets = async (
    presets: Record<string, string>,
    expectedUpdatedAt: number,
  ): Promise<void> => {
    await dispatchCommand({ type: 'presets', presets, expectedUpdatedAt });
    notify(t('saved'));
  };

  const reloadDraft = () => {
    if (!confirmDraftNavigation()) return;
    const current = storedState.rules.find((rule) => rule.id === selectedId) ?? null;
    setDraft(current ? structuredClone(current) : null);
    draftUpdatedAt.current = current?.updatedAt ?? null;
  };

  const selectedIndex = storedState.rules.findIndex((rule) => rule.id === selectedId);
  return (
    <div class="nfs-options-shell">
      <aside class="nfs-sidebar">
        <header class="nfs-sidebar-brand">
          <BrandMark />
          <div class="nfs-sidebar-brand-copy">
            <strong>{t('appName')}</strong>
            <span>
              {t('activeRules', {
                active: storedState.rules.filter((rule) => rule.enabled).length,
                total: storedState.rules.length,
              })}
            </span>
          </div>
          <Switch
            checked={storedState.enabled}
            label={t('globalEnabled')}
            onChange={(enabled) => void updateGlobals({ enabled })}
          />
        </header>
        <div class="nfs-sidebar-actions">
          <Button variant="primary" icon="+" onClick={() => void addRule()}>
            {t('newRule')}
          </Button>
          <Button variant="secondary" onClick={() => importInput.current?.click()}>
            {t('import')}
          </Button>
          <Button variant="secondary" onClick={exportRules}>
            {t('export')}
          </Button>
          <input
            ref={importInput}
            type="file"
            accept="application/json,.json"
            hidden
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              if (file) void importRules(file);
              event.currentTarget.value = '';
            }}
          />
        </div>
        <button
          type="button"
          class={`nfs-settings-link ${view === 'settings' ? 'is-active' : ''}`}
          aria-current={view === 'settings' ? 'page' : undefined}
          onClick={showSettings}
        >
          <span aria-hidden="true">⚙</span>
          {t('settings')}
        </button>
        <div class="nfs-rule-search">
          <span aria-hidden="true">⌕</span>
          <input
            value={search}
            placeholder={t('searchRules')}
            onInput={(event) => setSearch(event.currentTarget.value)}
          />
        </div>
        <div class="rc-list-caption">
          <span>{t('workspace')}</span>
          <span>{t('ruleOrder')}</span>
        </div>
        <div class="nfs-rule-list">
          {filteredRules.length === 0 && <div class="nfs-empty-list">{t('noRules')}</div>}
          {filteredRules.map((rule) => (
            <div
              key={rule.id}
              class={`nfs-rule-item ${view === 'rules' && rule.id === selectedId ? 'is-active' : ''}`}
            >
              <button
                type="button"
                class="nfs-rule-select"
                aria-current={view === 'rules' && rule.id === selectedId ? 'page' : undefined}
                onClick={() => selectRule(rule.id)}
              >
                <span class={`nfs-rule-dot ${rule.enabled ? 'is-on' : ''}`} />
                <span class="nfs-rule-copy">
                  <strong>{rule.name}</strong>
                  <small>
                    {rule.match.method} · {rule.match.url}
                  </small>
                </span>
              </button>
              <Switch
                checked={rule.enabled}
                label={t('enabled')}
                onChange={(enabled) => void toggleRule(rule.id, enabled)}
              />
            </div>
          ))}
        </div>
        <footer>
          <span>v1.0.0</span>
          <span>Roxy edition · 01</span>
        </footer>
      </aside>

      <main class="nfs-main-pane">
        {view === 'settings' ? (
          <SettingsPanel
            key={settingsGeneration}
            state={storedState}
            config={webDavConfig}
            language={language}
            setLanguage={setLanguage}
            onUpdateGlobals={updateGlobals}
            onSavePresets={savePresets}
            notify={notify}
            onDirtyChange={setSettingsDirty}
            t={t}
          />
        ) : draft ? (
          <RuleEditor
            key={draft.id}
            rule={draft}
            presets={storedState.presets}
            conflict={
              draftDirty &&
              storedState.rules.find((rule) => rule.id === draft.id)?.updatedAt !==
                draftUpdatedAt.current
            }
            onReload={reloadDraft}
            onDirty={() => {
              editRevision.current += 1;
              setDraftDirty(true);
            }}
            dirty={draftDirty}
            onChange={(rule) => {
              editRevision.current += 1;
              setDraft(rule);
              setDraftDirty(true);
            }}
            onSave={() => void saveCurrentRule()}
            onDuplicate={() => void duplicateRule()}
            onDelete={() => void deleteRule()}
            onMoveRule={(offset) => void moveRule(draft.id, offset)}
            canMoveUp={selectedIndex > 0}
            canMoveDown={selectedIndex >= 0 && selectedIndex < storedState.rules.length - 1}
            t={t}
          />
        ) : (
          <div class="nfs-empty-pane">
            <BrandMark />
            <span class="rc-empty-eyebrow">ROXY CHANT / RESPONSE EDITOR</span>
            <h1>{t('selectRule')}</h1>
            <p>{t('emptyHint')}</p>
            <Button variant="primary" onClick={() => void addRule()}>
              {t('newRule')}
            </Button>
          </div>
        )}
      </main>

      {toast && (
        <div
          role={toast.error ? 'alert' : 'status'}
          class={`nfs-toast ${toast.error ? 'is-error' : ''}`}
        >
          {toast.message}
        </div>
      )}
    </div>
  );
}

function downloadText(filename: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json;charset=utf-8' }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1_000);
}
