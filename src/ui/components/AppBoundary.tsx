import type { ComponentChildren } from 'preact';
import { useErrorBoundary } from 'preact/hooks';

export function AppBoundary({ children }: { children: ComponentChildren }) {
  const [error] = useErrorBoundary();
  if (error)
    return (
      <main class="rc-error-screen" role="alert">
        <img src="/roxy-mark.svg" alt="" width="64" height="64" />
        <h1>Roxy Chant</h1>
        <p>无法加载配置 / Unable to load configuration</p>
        <p>{error instanceof Error ? error.message : String(error)}</p>
        <button type="button" class="nfs-button is-primary" onClick={() => location.reload()}>
          重新加载 / Reload
        </button>
      </main>
    );
  return <>{children}</>;
}
