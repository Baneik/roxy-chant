import type { JSX } from 'preact';
import type { Translator } from '../i18n';
import { Button, IconButton } from './Primitives';

export function KeyValueEditor({
  value,
  onChange,
  t,
}: {
  value: Record<string, string> | undefined;
  onChange: (value: Record<string, string> | undefined) => void;
  t: Translator;
}): JSX.Element {
  const entries = Object.entries(value ?? {});

  const update = (index: number, key: string, nextValue: string): void => {
    const next = [...entries];
    next[index] = [key, nextValue];
    const valid = next
      .filter(([entryKey]) => entryKey.trim())
      .map(([entryKey, entryValue]) => [entryKey.trim(), entryValue]);
    onChange(valid.length ? Object.fromEntries(valid) : undefined);
  };

  return (
    <div class="nfs-kv-editor">
      {entries.map(([key, entryValue], index) => (
        <div class="nfs-kv-row" key={`${key}-${index}`}>
          <input
            aria-label={t('key')}
            value={key}
            onInput={(event) => update(index, event.currentTarget.value, entryValue)}
          />
          <input
            aria-label={t('value')}
            value={entryValue}
            onInput={(event) => update(index, key, event.currentTarget.value)}
          />
          <IconButton
            label={t('delete')}
            onClick={() => {
              const next = entries.filter((_, entryIndex) => entryIndex !== index);
              onChange(next.length ? Object.fromEntries(next) : undefined);
            }}
          >
            ×
          </IconButton>
        </div>
      ))}
      <Button
        type="button"
        variant="ghost"
        icon="+"
        onClick={() => {
          let index = entries.length + 1;
          let key = `parameter${index}`;
          while (value?.[key] !== undefined) key = `parameter${++index}`;
          onChange({ ...(value ?? {}), [key]: '' });
        }}
      >
        {t('addEntry')}
      </Button>
    </div>
  );
}
