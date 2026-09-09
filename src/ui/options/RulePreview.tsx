import { useState } from 'preact/hooks';
import { createPageRuntimeSettings } from '../../domain/runtime';
import { createDefaultState, type Rule, validateRule } from '../../domain/schema';
import { applyActions } from '../../domain/transform';
import { inferResponseKind } from '../../infrastructure/fetch-interceptor';
import { Button, Field } from '../components/Primitives';
import type { Translator } from '../i18n';

export function RulePreview({
  rule,
  presets,
  t,
}: {
  rule: Rule;
  presets: Record<string, string>;
  t: Translator;
}) {
  const [input, setInput] = useState(
    '{\n  "data": {\n    "items": [{ "id": 1 }, { "name": "Roxy" }]\n  }\n}',
  );
  const [result, setResult] = useState<{ text: string; changed: boolean; error: boolean } | null>(
    null,
  );
  const [tested, setTested] = useState('');
  const signature = JSON.stringify([rule.actions, rule.responseType, presets, input]);
  const run = () => {
    try {
      const validation = validateRule(rule, presets);
      if (!validation.valid) throw new Error(validation.errors.join('; '));
      const runtime = createPageRuntimeSettings(
        { ...createDefaultState(), presets, rules: [{ ...rule, enabled: true, scope: undefined }] },
        '',
      ).rules[0];
      if (!runtime) return;
      const kind = inferResponseKind(runtime, null);
      const body: unknown = kind === 'json' ? JSON.parse(input) : input;
      const next = applyActions(body, runtime.actions, kind);
      setResult({
        text: kind === 'json' ? JSON.stringify(next.value, null, 2) : String(next.value),
        changed: next.changed,
        error: false,
      });
    } catch (error) {
      setResult({
        text: error instanceof Error ? error.message : String(error),
        changed: false,
        error: true,
      });
    }
    setTested(signature);
  };
  return (
    <details class="rc-preview">
      <summary>
        <span>{t('preview')}</span>
        <span>{t('previewLocal')}</span>
      </summary>
      <div class="rc-preview-body">
        <p>{t('previewHint')}</p>
        <div class="rc-preview-grid">
          <Field label={t('sampleResponse')}>
            <textarea
              spellcheck={false}
              rows={10}
              value={input}
              onInput={(event) => {
                event.stopPropagation();
                setInput(event.currentTarget.value);
              }}
            />
          </Field>
          <div class="rc-preview-output">
            <span class="nfs-field-label">{t('previewOutput')}</span>
            <pre aria-live="polite" class={result?.error ? 'is-error' : ''}>
              {result?.text ?? t('previewReady')}
            </pre>
          </div>
        </div>
        <div class="rc-preview-footer">
          <span>
            {result &&
              (tested !== signature
                ? t('previewStale')
                : result.changed
                  ? t('previewChanged')
                  : result.error
                    ? t('operationFailed')
                    : t('previewUnchanged'))}
          </span>
          <Button onClick={run}>{t('runPreview')} →</Button>
        </div>
      </div>
    </details>
  );
}
