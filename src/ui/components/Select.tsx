import type { JSX } from 'preact';
import { createPortal } from 'preact/compat';
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'preact/hooks';

type SelectProps<T extends string> = {
  id?: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
  'aria-label'?: string;
  'aria-describedby'?: string;
};

/** A select-only combobox. Focus stays on the trigger while navigating the list. */
export function Select<T extends string>({
  id,
  value,
  options,
  onChange,
  ...labelProps
}: SelectProps<T>): JSX.Element {
  const generatedId = useId();
  const triggerId = id ?? generatedId;
  const listId = `${triggerId}-options`;
  const selected = Math.max(
    0,
    options.findIndex((option) => option.value === value),
  );
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(selected);
  const [position, setPosition] = useState<JSX.CSSProperties>({});
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const search = useRef({ text: '', time: 0 });

  const show = () => {
    setActive(selected);
    search.current = { text: '', time: 0 };
    setOpen(true);
  };
  const choose = (index: number) => {
    const option = options[index];
    if (option && option.value !== value) onChange(option.value);
    setOpen(false);
  };

  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const rect = trigger.current?.getBoundingClientRect();
      if (!rect) return;
      if (rect.bottom < 0 || rect.top > window.innerHeight) {
        setOpen(false);
        return;
      }
      const gap = 6;
      const edge = 12;
      const below = window.innerHeight - rect.bottom - gap - edge;
      const above = rect.top - gap - edge;
      const height = Math.min(288, menu.current?.scrollHeight ?? 288);
      const upwards = below < height && above > below;
      const width = Math.min(Math.max(rect.width, 200), window.innerWidth - edge * 2);
      setPosition({
        left: Math.max(edge, Math.min(rect.left, window.innerWidth - width - edge)),
        width,
        maxHeight: Math.max(0, Math.min(288, upwards ? above : below)),
        ...(upwards ? { bottom: window.innerHeight - rect.top + gap } : { top: rect.bottom + gap }),
      });
    };
    place();
    window.addEventListener('resize', place);
    // Capture ancestor scrolling too, but ignore the list's own keyboard scrolling.
    const onScroll = (event: Event) => {
      if (!menu.current?.contains(event.target as Node)) place();
    };
    window.addEventListener('scroll', onScroll, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [open]);

  useEffect(() => {
    const list = menu.current;
    const option = list?.children[active] as HTMLElement | undefined;
    if (!open || !list || !option) return;
    // Scroll only the list: scrollIntoView can also move the editor behind a portal.
    const top = option.offsetTop;
    const bottom = top + option.offsetHeight;
    if (top < list.scrollTop) list.scrollTop = top;
    else if (bottom > list.scrollTop + list.clientHeight)
      list.scrollTop = bottom - list.clientHeight;
  }, [active, open]);

  useEffect(() => {
    if (!open) return;
    const dismiss = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!trigger.current?.contains(target) && !menu.current?.contains(target)) setOpen(false);
    };
    document.addEventListener('pointerdown', dismiss);
    return () => document.removeEventListener('pointerdown', dismiss);
  }, [open]);

  const onKeyDown = (event: JSX.TargetedKeyboardEvent<HTMLButtonElement>) => {
    const last = options.length - 1;
    if (event.key === 'Tab') {
      if (open) choose(active);
      return;
    }
    if (event.key === 'Escape') {
      if (open) {
        event.preventDefault();
        event.stopPropagation();
        setOpen(false);
      }
      return;
    }
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      if (open) choose(active);
      else show();
      return;
    }
    if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
      event.preventDefault();
      if (!open) show();
      if (event.key === 'Home') setActive(0);
      else if (event.key === 'End') setActive(last);
      else if (open)
        setActive(Math.max(0, Math.min(last, active + (event.key === 'ArrowDown' ? 1 : -1))));
      return;
    }
    if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault();
      const now = Date.now();
      const prefix = now - search.current.time < 700 ? search.current.text : '';
      const text = `${prefix}${event.key.toLocaleLowerCase()}`;
      // Repeated letters cycle through matches, as in native selects.
      const query = [...text].every((character) => character === text.charAt(0))
        ? text.charAt(0)
        : text;
      const start = open ? active : selected;
      const match = options.findIndex((_, offset) => {
        const index = (start + offset + (query.length === 1 ? 1 : 0)) % options.length;
        return options[index]?.label.toLocaleLowerCase().startsWith(query);
      });
      if (!open) show();
      search.current = { text, time: now };
      if (match >= 0) setActive((start + match + (query.length === 1 ? 1 : 0)) % options.length);
    }
  };

  return (
    <>
      <button
        {...labelProps}
        id={triggerId}
        ref={trigger}
        class="nfs-select"
        type="button"
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-haspopup="listbox"
        aria-activedescendant={open ? `${listId}-${active}` : undefined}
        onClick={() => (open ? setOpen(false) : show())}
        onKeyDown={onKeyDown}
        onBlur={() => setOpen(false)}
      >
        <span>{options[selected]?.label}</span>
        <span class="nfs-select-chevron" aria-hidden="true" />
      </button>
      {open &&
        createPortal(
          <div
            id={listId}
            ref={menu}
            role="listbox"
            aria-labelledby={triggerId}
            class="nfs-select-menu"
            style={position}
            onMouseDown={(event) => event.preventDefault()}
          >
            {options.map((option, index) => (
              <button
                type="button"
                tabIndex={-1}
                key={option.value}
                id={`${listId}-${index}`}
                role="option"
                aria-selected={option.value === value}
                class={`nfs-select-option ${index === active ? 'is-active' : ''}`}
                onClick={() => {
                  choose(index);
                  trigger.current?.focus();
                }}
              >
                <span>{option.label}</span>
                <span class="nfs-select-check" aria-hidden="true">
                  {option.value === value ? '✓' : ''}
                </span>
              </button>
            ))}
          </div>,
          document.body,
        )}
    </>
  );
}
