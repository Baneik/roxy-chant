import { storage } from 'wxt/utils/storage';
import {
  createDefaultWebDavConfig,
  parseWebDavConfig,
  type WebDavConfig,
  webDavConfigSchema,
} from '../domain/webdav';

export const WEBDAV_STORAGE_KEY = 'local:neofetchspy:webdav' as const;

const webDavItem = storage.defineItem<unknown>(WEBDAV_STORAGE_KEY, {
  fallback: createDefaultWebDavConfig(),
});

export async function loadWebDavConfig(): Promise<WebDavConfig> {
  const raw = await webDavItem.getValue();
  const parsed = webDavConfigSchema.safeParse(raw);
  if (parsed.success) return parsed.data;
  const config = createDefaultWebDavConfig();
  await webDavItem.setValue(config);
  return config;
}

export async function saveWebDavConfig(config: WebDavConfig): Promise<WebDavConfig> {
  const parsed = webDavConfigSchema.parse(config);
  await webDavItem.setValue(parsed);
  return parsed;
}

export function watchWebDavConfig(listener: (config: WebDavConfig) => void): () => void {
  return webDavItem.watch((next) => listener(parseWebDavConfig(next)));
}
