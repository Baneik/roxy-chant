import { useEffect, useState } from 'preact/hooks';
import type { AppState } from '../domain/schema';
import type { WebDavConfig } from '../domain/webdav';
import { loadAppState, watchAppState } from '../infrastructure/app-storage';
import { loadWebDavConfig, watchWebDavConfig } from '../infrastructure/webdav-storage';

export function useStoredState(): AppState | null {
  return useStoredResource(loadAppState, watchAppState);
}

export function useWebDavConfig(): WebDavConfig | null {
  return useStoredResource(loadWebDavConfig, watchWebDavConfig);
}

function useStoredResource<T>(
  load: () => Promise<T>,
  watch: (listener: (value: T) => void) => () => void,
): T | null {
  const [value, setValue] = useState<T | null>(null);
  const [error, setError] = useState<unknown>(null);
  useEffect(() => {
    let changed = false;
    let mounted = true;
    const stop = watch((next) => {
      changed = true;
      setValue(next);
      setError(null);
    });
    void load()
      .then((next) => {
        if (mounted && !changed) setValue(next);
      })
      .catch((error: unknown) => {
        if (mounted && !changed) setError(error);
      });
    return () => {
      mounted = false;
      stop();
    };
  }, [load, watch]);
  if (error) throw error;
  return value;
}
