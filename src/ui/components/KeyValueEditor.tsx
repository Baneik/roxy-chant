import type { JSX } from 'preact';
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { Translator } from '../i18n';
import { Button, IconButton } from './Primitives';

type Row = { id: string; key: string; value: string };
const toRows = (value: Record<string, string> | undefined): Row[] =>
  Object.entries(value ?? {}).map(([key, value]) => ({ id: crypto.randomUUID(), key, value }));

export function KeyValueEditor({
  value,
  onChange,
  t,
}: {
  value: Record<string, string> | undefined;
  onChange: (value: Record<string, string> | undefined) => void;
  t: Translator;
}): JSX.Element {
  const [rows, setRows] = useState(() => toRows(value));
  const emitted = useRef(JSON.stringify(value));
  const root = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const signature = JSON.stringify(value);
    if (signature === emitted.current) return;
    emitted.current = signature;
    setRows(toRows(value));
  }, [value]);
  useLayoutEffect(() => {
    const inputs = root.current?.querySelectorAll<HTMLInputElement>('input[data-key]');
    rows.forEach((row, index) => {
      const duplicate = rows.some(
        (other) => other.id !== row.id && other.key.trim() === row.key.trim(),
      );
      const invalid = !row.key.trim() || duplicate;
      inputs?.[index]?.setCustomValidity(invalid ? t('invalidKey') : '');
      inputs?.[index]?.setAttribute('aria-invalid', String(invalid));
    });
  }, [rows, t]);
  const publish = (next: Row[]) => {
    setRows(next);
    const entries = next.filter((row) => row.key.trim()).map((row) => [row.key.trim(), row.value]);
    const result = entries.length ? Object.fromEntries(entries) : undefined;
    emitted.current = JSON.stringify(result);
    onChange(result);
  };
  return (
    <div class="nfs-kv-editor" ref={root}>
      {rows.map((row) => (
        <div class="nfs-kv-row" key={row.id}>
          <input
            data-key="true"
            aria-label={t('key')}
            placeholder={t('key')}
            value={row.key}
            onInput={(event) =>
              publish(
                rows.map((item) =>
                  item.id === row.id ? { ...item, key: event.currentTarget.value } : item,
                ),
              )
            }
          />
          <input
            aria-label={t('value')}
            placeholder={t('value')}
            value={row.value}
            onInput={(event) =>
              publish(
                rows.map((item) =>
                  item.id === row.id ? { ...item, value: event.currentTarget.value } : item,
                ),
              )
            }
          />
          <IconButton
            label={t('delete')}
            onClick={() => publish(rows.filter((item) => item.id !== row.id))}
          >
            ×
          </IconButton>
        </div>
      ))}
      <Button
        variant="ghost"
        icon="+"
        onClick={() => {
          let index = rows.length + 1;
          while (rows.some((row) => row.key === `parameter${index}`)) index += 1;
          publish([...rows, { id: crypto.randomUUID(), key: `parameter${index}`, value: '' }]);
        }}
      >
        {t('addEntry')}
      </Button>
    </div>
  );
}
