import { useEffect, useState } from 'preact/hooks';
import type { AppState } from '../domain/schema';
import type { WebDavConfig } from '../domain/webdav';
import { loadAppState, watchAppState } from '../infrastructure/app-storage';
import { loadWebDavConfig, watchWebDavConfig } from '../infrastructure/webdav-storage';

export function useStoredState(): AppState | null {
  const [state, setState] = useState<AppState | null>(null);
  useEffect(() => {
    void loadAppState().then(setState);
    return watchAppState(setState);
  }, []);
  return state;
}

export function useWebDavConfig(): WebDavConfig | null {
  const [config, setConfig] = useState<WebDavConfig | null>(null);
  useEffect(() => {
    void loadWebDavConfig().then(setConfig);
    return watchWebDavConfig(setConfig);
  }, []);
  return config;
}
