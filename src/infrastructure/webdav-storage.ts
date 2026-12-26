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
let activeSettings = new AbortController();
export const SETTINGS_CHANGED = 'WebDAV settings changed. Check the destination and try again.';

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

async function saveWebDavConfig(config: WebDavConfig): Promise<WebDavConfig> {
  const parsed = webDavConfigSchema.parse(config);
  await webDavItem.setValue(parsed);
  return parsed;
}

export function updateWebDavConfig(
  update: (current: WebDavConfig) => WebDavConfig,
): Promise<WebDavConfig> {
  return queue.run(async () => {
    const current = await loadWebDavConfig();
    const next = update(current);
    if (next === current) return current;
    const saved = await saveWebDavConfig(next);
    if (saved.settingsRevision !== current.settingsRevision) {
      activeSettings.abort(new Error(SETTINGS_CHANGED));
      activeSettings = new AbortController();
    }
    return saved;
  });
}

// Serialize local merges with preference changes, but never hold the queue during network I/O.
export function withCurrentWebDavConfig<T>(
  expected: WebDavConfig,
  task: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  return queue.run(async () => {
    const current = await loadWebDavConfig();
    if (!sameWebDavSettings(current, expected)) throw new Error(SETTINGS_CHANGED);
    return task(activeSettings.signal);
  });
}

export function sameWebDavSettings(left: WebDavConfig, right: WebDavConfig): boolean {
  return (
    left.settingsRevision === right.settingsRevision &&
    left.enabled === right.enabled &&
    left.autoSync === right.autoSync &&
    sameWebDavEndpoint(left, right)
  );
}

function sameWebDavEndpoint(left: WebDavConfig, right: WebDavConfig): boolean {
  return (
    left.serverUrl === right.serverUrl &&
    left.remotePath === right.remotePath &&
    left.username === right.username &&
    left.password === right.password
  );
}

export function saveWebDavSettings(input: unknown): Promise<WebDavConfig> {
  const parsed = webDavConfigSchema.parse(input);
  parsed.serverUrl = parsed.serverUrl.trim();
  parsed.remotePath = parsed.remotePath.trim();
  return updateWebDavConfig((current) => {
    if (current.settingsRevision !== parsed.settingsRevision) throw new Error(SETTINGS_CHANGED);
    if (sameWebDavSettings(current, parsed)) return current;
    return {
      ...current,
      settingsRevision: current.settingsRevision + 1,
      enabled: parsed.enabled,
      autoSync: parsed.autoSync,
      serverUrl: parsed.serverUrl,
      remotePath: parsed.remotePath,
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
    };
  });
}

export function watchWebDavConfig(listener: (config: WebDavConfig) => void): () => void {
  return webDavItem.watch((next) => listener(parseWebDavConfig(next)));
}
