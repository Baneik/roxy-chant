import type { JSX } from 'preact';
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { type JsonValue, jsonValueSchema } from '../../domain/schema';
import type { Translator } from '../i18n';

export function JsonValueInput({
  id,
  value,
  onChange,
  t,
}: {
  id?: string;
  value: JsonValue;
  onChange: (value: JsonValue) => void;
  t: Translator;
}): JSX.Element {
  const [text, setText] = useState(() => JSON.stringify(value, null, 2));
  const [valid, setValid] = useState(true);
  const input = useRef<HTMLTextAreaElement>(null);
  const emittedValue = useRef<{ value: JsonValue } | null>(null);

  useLayoutEffect(() => {
    if (emittedValue.current && Object.is(emittedValue.current.value, value)) {
      emittedValue.current = null;
      return;
    }
    setText(JSON.stringify(value, null, 2));
    setValid(true);
    input.current?.setCustomValidity('');
  }, [value]);

  return (
    <div class="nfs-json-input">
      <textarea
        id={id}
        ref={input}
        spellcheck={false}
        value={text}
        aria-invalid={!valid}
        rows={3}
        onInput={(event) => {
          const next = event.currentTarget.value;
          setText(next);
          try {
            const parsed = jsonValueSchema.parse(JSON.parse(next));
            emittedValue.current = { value: parsed };
            onChange(emittedValue.current.value);
            setValid(true);
            event.currentTarget.setCustomValidity('');
          } catch {
            setValid(false);
            event.currentTarget.setCustomValidity(t('invalidJson'));
          }
        }}
      />
      {!valid && <span class="nfs-field-error">{t('invalidJson')}</span>}
    </div>
  );
}
