import type { JSX } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import {
  type AppState,
  createRule,
  createRulesExport,
  normalizeRule,
  parseRulesImport,
  type Rule,
  validateRule,
} from '../../domain/schema';
import { loadAppState, saveAppState } from '../../infrastructure/app-storage';
import { BrandMark, Button, Switch } from '../components/Primitives';
import { useStoredState, useWebDavConfig } from '../hooks';
import { useI18n } from '../i18n';
import { RuleEditor } from './RuleEditor';
import { SettingsPanel } from './SettingsPanel';

type View = 'rules' | 'settings';

export function OptionsApp(): JSX.Element {
  const storedState = useStoredState();
  const webDavConfig = useWebDavConfig();
  const { language, setLanguage, t } = useI18n();
  const [view, setView] = useState<View>('rules');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Rule | null>(null);
  const [draftDirty, setDraftDirty] = useState(false);
  const [settingsDirty, setSettingsDirty] = useState(false);
  const draftUpdatedAt = useRef<number | null>(null);
  const [search, setSearch] = useState('');
  const [toast, setToast] = useState<{ message: string; error: boolean } | null>(null);
  const importInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!storedState) return;
    const requested = new URLSearchParams(location.search).get('rule');
    const nextId =
      selectedId && storedState.rules.some((rule) => rule.id === selectedId)
        ? selectedId
        : requested && storedState.rules.some((rule) => rule.id === requested)
          ? requested
          : (storedState.rules[0]?.id ?? null);
    setSelectedId(nextId);
  }, [storedState, selectedId]);

  useEffect(() => {
    const selected = storedState?.rules.find((rule) => rule.id === selectedId) ?? null;
    if (!selected) {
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
    if (!draftDirty && selected.updatedAt > (draftUpdatedAt.current ?? 0)) {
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

  const saveCurrentRule = async (): Promise<void> => {
    if (!draft) return;
    const now = Date.now();
    const nextRule = normalizeRule({ ...draft, updatedAt: now });
    const validation = validateRule(nextRule, storedState.presets);
    if (!validation.valid)
      return notify(t('validationFailed', { errors: validation.errors.join('; ') }), true);
    const current = await loadAppState();
    await saveAppState({
      ...current,
      rules: current.rules.map((rule) => (rule.id === nextRule.id ? nextRule : rule)),
      updatedAt: now,
    });
    setDraft(nextRule);
    setDraftDirty(false);
    draftUpdatedAt.current = nextRule.updatedAt;
    notify(t('saved'));
  };

  const addRule = async (): Promise<void> => {
    if (!confirmDraftNavigation()) return;
    const now = Date.now();
    const rule = { ...createRule(now), name: t('newRule') };
    const current = await loadAppState();
    await saveAppState({
      ...current,
      rules: [...current.rules, rule],
      ruleOrderUpdatedAt: now,
      updatedAt: now,
    });
    setView('rules');
    setSelectedId(rule.id);
    notify(t('createdRule'));
  };

  const duplicateRule = async (): Promise<void> => {
    if (!draft) return;
    const now = Date.now();
    const copy = structuredClone(draft);
    copy.id = createRule(now).id;
    copy.name = `${draft.name} · ${t('duplicate')}`;
    copy.createdAt = now;
    copy.updatedAt = now;
    const current = await loadAppState();
    const index = current.rules.findIndex((rule) => rule.id === draft.id);
    const rules = [...current.rules];
    rules.splice(index + 1, 0, copy);
    await saveAppState({ ...current, rules, ruleOrderUpdatedAt: now, updatedAt: now });
    setSelectedId(copy.id);
    notify(t('copiedRule'));
  };

  const deleteRule = async (): Promise<void> => {
    if (!draft || !window.confirm(t('confirmDelete', { name: draft.name }))) return;
    const now = Date.now();
    const current = await loadAppState();
    const index = current.rules.findIndex((rule) => rule.id === draft.id);
    const rules = current.rules.filter((rule) => rule.id !== draft.id);
    await saveAppState({
      ...current,
      rules,
      deletedRuleIds: { ...current.deletedRuleIds, [draft.id]: now },
      ruleOrderUpdatedAt: now,
      updatedAt: now,
    });
    setSelectedId(rules[Math.min(index, rules.length - 1)]?.id ?? null);
    notify(t('deletedRule'));
  };

  const moveRule = async (ruleId: string, offset: -1 | 1): Promise<void> => {
    const current = await loadAppState();
    const index = current.rules.findIndex((rule) => rule.id === ruleId);
    const target = index + offset;
    if (index < 0 || target < 0 || target >= current.rules.length) return;
    const rules = [...current.rules];
    const rule = rules[index];
    const other = rules[target];
    if (!rule || !other) return;
    rules[index] = other;
    rules[target] = rule;
    const now = Date.now();
    await saveAppState({ ...current, rules, ruleOrderUpdatedAt: now, updatedAt: now });
  };

  const toggleRule = async (ruleId: string, enabled: boolean): Promise<void> => {
    setDraft((current) => (current?.id === ruleId ? { ...current, enabled } : current));
    const current = await loadAppState();
    const now = Date.now();
    await saveAppState({
      ...current,
      rules: current.rules.map((rule) =>
        rule.id === ruleId ? { ...rule, enabled, updatedAt: now } : rule,
      ),
      updatedAt: now,
    });
  };

  const importRules = async (file: File): Promise<void> => {
    if (!confirmDraftNavigation()) return;
    const result = parseRulesImport(await file.text());
    if (result.rules.length === 0) return notify(result.errors.join('; '), true);
    const current = await loadAppState();
    const now = Date.now();
    const existingIds = new Set(current.rules.map((rule) => rule.id));
    const rules = result.rules.map((rule) => {
      if (!existingIds.has(rule.id)) {
        existingIds.add(rule.id);
        return rule;
      }
      return { ...rule, id: createRule(now).id, createdAt: now, updatedAt: now };
    });
    await saveAppState({
      ...current,
      rules: [...current.rules, ...rules],
      ruleOrderUpdatedAt: now,
      updatedAt: now,
    });
    setDraftDirty(false);
    setSelectedId(rules[0]?.id ?? null);
    notify(
      result.errors.length
        ? t('importPartial', { count: rules.length, failed: result.errors.length })
        : t('importComplete', { count: rules.length }),
    );
  };

  const exportRules = (): void => {
    downloadText(
      `neofetchspy-rules-${new Date().toISOString().slice(0, 10)}.json`,
      createRulesExport(storedState.rules),
    );
    notify(t('exportComplete'));
  };

  const updateGlobals = async (patch: Pick<AppState, 'enabled' | 'debug'>): Promise<void> => {
    const current = await loadAppState();
    const now = Date.now();
    await saveAppState({ ...current, ...patch, settingsUpdatedAt: now, updatedAt: now });
    notify(t('globalUpdated'));
  };

  const savePresets = async (presets: Record<string, string>): Promise<void> => {
    const current = await loadAppState();
    const now = Date.now();
    await saveAppState({ ...current, presets, presetsUpdatedAt: now, updatedAt: now });
    notify(t('saved'));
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
            onChange={(enabled) => void updateGlobals({ enabled, debug: storedState.debug })}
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
          <span>⚙</span>
          {t('settings')}
        </button>
        <div class="nfs-rule-search">
          <span>⌕</span>
          <input
            value={search}
            placeholder={t('searchRules')}
            onInput={(event) => setSearch(event.currentTarget.value)}
          />
        </div>
        <div class="nfs-rule-list">
          {filteredRules.length === 0 && <div class="nfs-empty-list">{t('noRules')}</div>}
          {filteredRules.map((rule) => (
            <div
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
          <span>WXT · MV3</span>
        </footer>
      </aside>

      <main class="nfs-main-pane">
        {view === 'settings' ? (
          <SettingsPanel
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
            rule={draft}
            dirty={draftDirty}
            onChange={(rule) => {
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
            <h1>{t('selectRule')}</h1>
            <Button variant="primary" onClick={() => void addRule()}>
              {t('newRule')}
            </Button>
          </div>
        )}
      </main>

      {toast && <div class={`nfs-toast ${toast.error ? 'is-error' : ''}`}>{toast.message}</div>}
    </div>
  );
}

function downloadText(filename: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json;charset=utf-8' }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}
