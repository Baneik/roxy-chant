import { storage } from 'wxt/utils/storage';
import {
  createDefaultWebDavConfig,
  parseWebDavConfig,
  type WebDavConfig,
  webDavConfigSchema,
} from '../domain/webdav';
import { SerialTaskQueue } from './task-queue';

export const WEBDAV_STORAGE_KEY = 'local:roxy-chant:webdav' as const;
const queue = new SerialTaskQueue();

const webDavItem = storage.defineItem<unknown>(WEBDAV_STORAGE_KEY, {
  fallback: null,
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

export function updateWebDavConfig(
  update: (current: WebDavConfig) => WebDavConfig,
): Promise<WebDavConfig> {
  return queue.run(async () => saveWebDavConfig(update(await loadWebDavConfig())));
}

export function sameWebDavEndpoint(left: WebDavConfig, right: WebDavConfig): boolean {
  return (
    left.serverUrl === right.serverUrl &&
    left.remotePath === right.remotePath &&
    left.username === right.username &&
    left.password === right.password
  );
}

export function saveWebDavSettings(input: unknown): Promise<WebDavConfig> {
  const parsed = webDavConfigSchema.parse(input);
  return updateWebDavConfig((current) => ({
    ...current,
    enabled: parsed.enabled,
    autoSync: parsed.autoSync,
    serverUrl: parsed.serverUrl.trim(),
    remotePath: parsed.remotePath.trim(),
    username: parsed.username,
    password: parsed.password,
    ...(!sameWebDavEndpoint(current, parsed)
      ? {
          lastResult: 'never' as const,
          lastSyncAt: 0,
          lastMessage: '',
          lastLocalHash: undefined,
          lastRemoteHash: undefined,
          lastRemoteEtag: undefined,
        }
      : {}),
  }));
}

export function watchWebDavConfig(listener: (config: WebDavConfig) => void): () => void {
  return webDavItem.watch((next) => listener(parseWebDavConfig(next)));
}
