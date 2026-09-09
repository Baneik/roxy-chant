import { type ComponentChildren, cloneElement, isValidElement, type JSX } from 'preact';
import { useId } from 'preact/hooks';

export function Button({
  children,
  variant = 'secondary',
  icon,
  ...props
}: JSX.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  icon?: string;
}): JSX.Element {
  return (
    <button type="button" {...props} class={`nfs-button is-${variant} ${props.class ?? ''}`}>
      {icon && (
        <span aria-hidden="true" class="nfs-button-icon">
          {icon}
        </span>
      )}
      {children}
    </button>
  );
}

export function IconButton({
  label,
  children,
  ...props
}: JSX.ButtonHTMLAttributes<HTMLButtonElement> & {
  label: string;
  children: ComponentChildren;
}): JSX.Element {
  return (
    <button
      type="button"
      {...props}
      class={`nfs-icon-button ${props.class ?? ''}`}
      aria-label={label}
      title={label}
    >
      {children}
    </button>
  );
}

export function Switch({
  checked,
  label,
  onChange,
}: {
  checked: boolean;
  label: string;
  onChange: (checked: boolean) => void;
}): JSX.Element {
  return (
    <label class="nfs-switch" title={label}>
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.currentTarget.checked)}
      />
      <span class="nfs-switch-track">
        <span />
      </span>
      <span class="sr-only">{label}</span>
    </label>
  );
}

export function Field({
  label,
  hint,
  className = '',
  children,
}: {
  label: string;
  hint?: string;
  className?: string;
  children: ComponentChildren;
}): JSX.Element {
  const id = useId();
  return (
    <div class={`nfs-field ${className}`}>
      <label htmlFor={id} class="nfs-field-label">
        {label}
      </label>
      {isValidElement(children)
        ? cloneElement(children, { id, 'aria-describedby': hint ? `${id}-hint` : undefined })
        : children}
      {hint && (
        <span id={`${id}-hint`} class="nfs-field-hint">
          {hint}
        </span>
      )}
    </div>
  );
}

export function Section({
  title,
  description,
  actions,
  children,
}: {
  title: string;
  description?: string;
  actions?: ComponentChildren;
  children: ComponentChildren;
}): JSX.Element {
  return (
    <section class="nfs-section">
      <header class="nfs-section-header">
        <div>
          <h2>{title}</h2>
          {description && <p>{description}</p>}
        </div>
        {actions && <div class="nfs-section-actions">{actions}</div>}
      </header>
      <div class="nfs-section-body">{children}</div>
    </section>
  );
}

export function BrandMark(): JSX.Element {
  return (
    <span class="nfs-brand-mark" aria-hidden="true">
      <img src="/roxy-mark.svg" alt="" width="44" height="44" />
    </span>
  );
}
