import type { JSX } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { JsonValue } from '../../domain/schema';
import type { Translator } from '../i18n';

export function JsonValueInput({
  value,
  onChange,
  t,
}: {
  value: JsonValue;
  onChange: (value: JsonValue) => void;
  t: Translator;
}): JSX.Element {
  const [text, setText] = useState(() => JSON.stringify(value, null, 2));
  const [valid, setValid] = useState(true);
  const emittedValue = useRef<{ value: JsonValue } | null>(null);

  useEffect(() => {
    if (emittedValue.current && Object.is(emittedValue.current.value, value)) {
      emittedValue.current = null;
      return;
    }
    setText(JSON.stringify(value, null, 2));
    setValid(true);
  }, [value]);

  return (
    <div class="nfs-json-input">
      <textarea
        value={text}
        aria-invalid={!valid}
        rows={3}
        onInput={(event) => {
          const next = event.currentTarget.value;
          setText(next);
          try {
            const parsed: unknown = JSON.parse(next);
            if (parsed === undefined) throw new Error('undefined');
            emittedValue.current = { value: parsed as JsonValue };
            onChange(emittedValue.current.value);
            setValid(true);
          } catch {
            setValid(false);
          }
        }}
      />
      {!valid && <span class="nfs-field-error">{t('invalidJson')}</span>}
    </div>
  );
}
