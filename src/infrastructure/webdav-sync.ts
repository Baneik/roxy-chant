import { hashAppState, type MergeSummary, mergeAppStates } from '../domain/merge';
import {
  createWebDavDocument,
  type WebDavAction,
  type WebDavConfig,
  type WebDavSyncResult,
} from '../domain/webdav';
import { loadAppState, saveAppState } from './app-storage';
import { SerialTaskQueue } from './task-queue';
import { WebDavClient, WebDavConflictError } from './webdav-client';
import { loadWebDavConfig, saveWebDavConfig } from './webdav-storage';

const syncQueue = new SerialTaskQueue();

export function runWebDavAction(action: WebDavAction): Promise<WebDavSyncResult> {
  return syncQueue.run(() =>
    execute(action).catch((error: unknown) => ({
      ok: false,
      action,
      message: errorMessage(error),
    })),
  );
}

async function execute(action: WebDavAction): Promise<WebDavSyncResult> {
  const config = await loadWebDavConfig();
  if (action === 'auto' && (!config.enabled || !config.autoSync)) {
    return { ok: true, action, message: 'Automatic WebDAV sync is disabled.' };
  }
  if (!config.serverUrl.trim())
    return saveFailure(config, action, 'A WebDAV server URL is required.');

  try {
    if (action === 'test') {
      await new WebDavClient().test(config);
      return saveSuccess(config, action, 'WebDAV connection test passed.');
    }
    if (action === 'upload') return uploadLocal(config, action);
    if (action === 'pull') return pullRemote(config);
    return autoSync(config);
  } catch (error) {
    return saveFailure(config, action, errorMessage(error));
  }
}

async function uploadLocal(config: WebDavConfig, action: WebDavAction): Promise<WebDavSyncResult> {
  const state = await loadAppState();
  const client = new WebDavClient();
  const etag = await client.upload(config, createWebDavDocument(state, config.clientId));
  const hash = await hashAppState(state);
  return saveSuccess(
    config,
    action,
    'Local configuration uploaded to WebDAV.',
    {
      localHash: hash,
      remoteHash: hash,
      remoteEtag: etag,
    },
    emptySummary(true),
  );
}

async function pullRemote(config: WebDavConfig): Promise<WebDavSyncResult> {
  const client = new WebDavClient();
  const [local, remote] = await Promise.all([loadAppState(), client.download(config)]);
  if (!remote) return saveFailure(config, 'pull', 'The remote WebDAV document does not exist.');
  const merged = mergeAppStates(local, remote.document.state);
  await saveAppState(merged.state);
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

async function autoSync(config: WebDavConfig): Promise<WebDavSyncResult> {
  const client = new WebDavClient();
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const local = await loadAppState();
    const remote = await client.download(config);
    if (!remote) {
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

    const merged = mergeAppStates(local, remote.document.state);
    const [localHash, remoteHash, mergedHash] = await Promise.all([
      hashAppState(local),
      hashAppState(remote.document.state),
      hashAppState(merged.state),
    ]);
    if (mergedHash !== localHash) await saveAppState(merged.state);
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
  await saveWebDavConfig(withStatus(config, 'success', message, hashes));
  return summary ? { ok: true, action, message, summary } : { ok: true, action, message };
}

async function saveFailure(
  config: WebDavConfig,
  action: WebDavAction,
  message: string,
): Promise<WebDavSyncResult> {
  await saveWebDavConfig(withStatus(config, 'error', message));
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
