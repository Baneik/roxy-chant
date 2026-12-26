import { hashAppState, type MergeSummary, mergeAppStates } from '../domain/merge';
import {
  createWebDavDocument,
  type WebDavAction,
  type WebDavConfig,
  type WebDavSyncResult,
} from '../domain/webdav';
import { loadAppState, updateAppState } from './app-storage';
import { SerialTaskQueue } from './task-queue';
import { WebDavClient, WebDavConflictError } from './webdav-client';
import {
  loadWebDavConfig,
  SETTINGS_CHANGED,
  sameWebDavSettings,
  updateWebDavConfig,
  withCurrentWebDavConfig,
} from './webdav-storage';

const syncQueue = new SerialTaskQueue();

export async function runWebDavAction(
  action: WebDavAction,
  expectedRevision?: number,
): Promise<WebDavSyncResult> {
  try {
    const config = await loadWebDavConfig();
    if (expectedRevision !== undefined && expectedRevision !== config.settingsRevision)
      throw new Error(SETTINGS_CHANGED);
    return await syncQueue.run(() => execute(action, config));
  } catch (error) {
    return { ok: false, action, message: errorMessage(error) };
  }
}

async function execute(action: WebDavAction, config: WebDavConfig): Promise<WebDavSyncResult> {
  if (action === 'auto' && (!config.enabled || !config.autoSync)) {
    return { ok: true, action, message: 'Automatic WebDAV sync is disabled.' };
  }
  const client = await withCurrentWebDavConfig(
    config,
    async (signal) => new WebDavClient(undefined, signal),
  );
  if (!config.serverUrl.trim())
    return saveFailure(config, action, 'A WebDAV server URL is required.');

  try {
    if (action === 'test') {
      await client.test(config);
      return saveSuccess(config, action, 'WebDAV connection test passed.');
    }
    if (action === 'upload') return await uploadLocal(config, client);
    if (action === 'pull') return await pullRemote(config, client);
    return await autoSync(config, client);
  } catch (error) {
    return saveFailure(config, action, errorMessage(error));
  }
}

async function uploadLocal(config: WebDavConfig, client: WebDavClient): Promise<WebDavSyncResult> {
  const state = await loadAppState();
  const etag = await client.upload(config, createWebDavDocument(state, config.clientId));
  const hash = await hashAppState(state);
  return saveSuccess(
    config,
    'upload',
    'Local configuration uploaded to WebDAV.',
    {
      localHash: hash,
      remoteHash: hash,
      remoteEtag: etag,
    },
    emptySummary(true),
  );
}

async function pullRemote(config: WebDavConfig, client: WebDavClient): Promise<WebDavSyncResult> {
  const remote = await client.download(config);
  if (!remote) return saveFailure(config, 'pull', 'The remote WebDAV document does not exist.');
  const merged = await withCurrentWebDavConfig(config, () => mergeRemote(remote.document.state));
  const [localHash, remoteHash] = await Promise.all([
    hashAppState(merged.state),
    hashAppState(remote.document.state),
  ]);
  return saveSuccess(
    config,
    'pull',
    'Remote configuration merged into this browser.',
    { localHash, remoteHash, remoteEtag: remote.etag },
    withUpload(merged.summary, false),
  );
}

async function autoSync(config: WebDavConfig, client: WebDavClient): Promise<WebDavSyncResult> {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const remote = await client.download(config);
    if (!remote) {
      const local = await loadAppState();
      try {
        const etag = await client.upload(config, createWebDavDocument(local, config.clientId), {
          createOnly: true,
        });
        const hash = await hashAppState(local);
        return saveSuccess(
          config,
          'auto',
          'Created the remote WebDAV configuration.',
          { localHash: hash, remoteHash: hash, remoteEtag: etag },
          emptySummary(true),
        );
      } catch (error) {
        if (error instanceof WebDavConflictError && attempt === 0) continue;
        throw error;
      }
    }

    const merged = await withCurrentWebDavConfig(config, () => mergeRemote(remote.document.state));
    const [remoteHash, mergedHash] = await Promise.all([
      hashAppState(remote.document.state),
      hashAppState(merged.state),
    ]);
    if (mergedHash === remoteHash) {
      return saveSuccess(
        config,
        'auto',
        'WebDAV configuration is synchronized.',
        { localHash: mergedHash, remoteHash, remoteEtag: remote.etag },
        withUpload(merged.summary, false),
      );
    }

    try {
      const etag = await client.upload(
        config,
        createWebDavDocument(merged.state, config.clientId),
        {
          etag: remote.etag,
        },
      );
      return saveSuccess(
        config,
        'auto',
        'Merged changes and updated the WebDAV configuration.',
        { localHash: mergedHash, remoteHash: mergedHash, remoteEtag: etag },
        withUpload(merged.summary, true),
      );
    } catch (error) {
      if (error instanceof WebDavConflictError && attempt === 0) continue;
      throw error;
    }
  }
  throw new Error('WebDAV synchronization could not settle after a concurrent update.');
}

async function saveSuccess(
  config: WebDavConfig,
  action: WebDavAction,
  message: string,
  hashes?: { localHash: string; remoteHash: string; remoteEtag?: string | undefined },
  summary?: WebDavSyncResult['summary'],
): Promise<WebDavSyncResult> {
  await updateWebDavConfig((current) =>
    sameWebDavSettings(current, config) ? withStatus(current, 'success', message, hashes) : current,
  );
  return summary ? { ok: true, action, message, summary } : { ok: true, action, message };
}

async function saveFailure(
  config: WebDavConfig,
  action: WebDavAction,
  message: string,
): Promise<WebDavSyncResult> {
  await updateWebDavConfig((current) =>
    sameWebDavSettings(current, config) ? withStatus(current, 'error', message) : current,
  );
  return { ok: false, action, message };
}

function withStatus(
  config: WebDavConfig,
  lastResult: WebDavConfig['lastResult'],
  lastMessage: string,
  hashes?: { localHash: string; remoteHash: string; remoteEtag?: string | undefined },
): WebDavConfig {
  const next: WebDavConfig = {
    ...config,
    lastSyncAt: Date.now(),
    lastResult,
    lastMessage,
    lastLocalHash: hashes?.localHash ?? config.lastLocalHash,
    lastRemoteHash: hashes?.remoteHash ?? config.lastRemoteHash,
    lastRemoteEtag: hashes?.remoteEtag ?? config.lastRemoteEtag,
  };
  return next;
}

function emptySummary(uploaded: boolean): NonNullable<WebDavSyncResult['summary']> {
  return { addedFromRemote: 0, updatedFromRemote: 0, keptLocal: 0, deleted: 0, uploaded };
}

function withUpload(
  summary: MergeSummary,
  uploaded: boolean,
): NonNullable<WebDavSyncResult['summary']> {
  return { ...summary, uploaded };
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function mergeRemote(remote: import('../domain/schema').AppState) {
  let summary: MergeSummary = {
    addedFromRemote: 0,
    updatedFromRemote: 0,
    keptLocal: 0,
    deleted: 0,
  };
  const state = await updateAppState((current) => {
    const merged = mergeAppStates(current, remote);
    summary = merged.summary;
    return JSON.stringify(merged.state) === JSON.stringify(current) ? current : merged.state;
  });
  return { state, summary };
}
