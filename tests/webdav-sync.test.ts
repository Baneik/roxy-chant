import { beforeEach, describe, expect, it, vi } from 'vitest';
import { applyStateCommand } from '../src/domain/commands';
import { type AppState, createDefaultState, createRule } from '../src/domain/schema';
import {
  createDefaultWebDavConfig,
  createWebDavDocument,
  type WebDavConfig,
} from '../src/domain/webdav';
import { WebDavClient, WebDavConflictError } from '../src/infrastructure/webdav-client';
import { SETTINGS_CHANGED, saveWebDavSettings } from '../src/infrastructure/webdav-storage';
import { runWebDavAction } from '../src/infrastructure/webdav-sync';

let state: AppState;
let config: WebDavConfig;
vi.mock('../src/infrastructure/app-storage', () => ({
  loadAppState: async () => structuredClone(state),
  updateAppState: async (update: (current: AppState) => AppState) => {
    state = update(state);
    return state;
  },
}));
vi.mock('wxt/utils/storage', () => ({
  storage: {
    defineItem: () => ({
      getValue: async () => structuredClone(config),
      setValue: async (next: WebDavConfig) => {
        config = structuredClone(next);
      },
    }),
  },
}));

beforeEach(() => {
  state = { ...createDefaultState(10), rules: [{ ...createRule(10), id: 'local' }] };
  config = { ...createDefaultWebDavConfig(), enabled: true, serverUrl: 'https://dav.example.com' };
});

describe('WebDAV synchronization lifecycle', () => {
  it('refuses stale commands and settings even after switching back to the same destination', async () => {
    const original = structuredClone(config);
    const upload = vi.spyOn(WebDavClient.prototype, 'upload').mockResolvedValue(undefined);
    await saveWebDavSettings({ ...config, remotePath: 'other.json' });
    await saveWebDavSettings({ ...config, remotePath: original.remotePath });
    await saveWebDavSettings(config);
    expect(config.settingsRevision).toBe(2);
    await expect(saveWebDavSettings(original)).rejects.toThrow(SETTINGS_CHANGED);
    expect(await runWebDavAction('upload', original.settingsRevision)).toMatchObject({
      ok: false,
      message: SETTINGS_CHANGED,
    });
    expect(upload).not.toHaveBeenCalled();
  });

  it.each(['pull', 'auto'] as const)(
    'discards a late %s and a queued upload after changing accounts',
    async (action) => {
      const started = Promise.withResolvers<void>();
      const finish = Promise.withResolvers<void>();
      vi.spyOn(WebDavClient.prototype, 'download').mockImplementation(async () => {
        started.resolve();
        await finish.promise;
        const other = { ...createDefaultState(20), rules: [{ ...createRule(20), id: 'from-a' }] };
        return { document: createWebDavDocument(other, 'a') };
      });
      const upload = vi.spyOn(WebDavClient.prototype, 'upload').mockResolvedValue(undefined);
      const pulling = runWebDavAction(action);
      await started.promise;
      const queued = runWebDavAction('upload', config.settingsRevision);
      await saveWebDavSettings({ ...config, username: 'account-b', autoSync: false });
      finish.resolve();
      for (const result of await Promise.all([pulling, queued])) {
        expect(result).toMatchObject({ ok: false, message: SETTINGS_CHANGED });
      }
      expect(state.rules.map((rule) => rule.id)).toEqual(['local']);
      expect(config.lastResult).toBe('never');
      expect(upload).not.toHaveBeenCalled();
    },
  );

  it('stops before PUT when settings change during collection creation', async () => {
    const fetcher = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      await saveWebDavSettings({ ...config, enabled: false });
      return new Response(null, { status: 201 });
    });
    expect(await runWebDavAction('upload')).toMatchObject({ ok: false, message: SETTINGS_CHANGED });
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher.mock.calls[0]?.[1]?.method).toBe('MKCOL');
    expect(fetcher.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
  });

  it('merges into current storage after download, retaining edits made during the request', async () => {
    const remote = { ...createDefaultState(10), rules: [{ ...createRule(10), id: 'remote' }] };
    vi.spyOn(WebDavClient.prototype, 'download').mockImplementation(async () => {
      state = applyStateCommand(
        state,
        {
          type: 'save-rule',
          rule: { ...firstRule(state), name: 'Edited during download' },
          expectedUpdatedAt: 10,
        },
        20,
      );
      return { document: createWebDavDocument(remote, 'remote') };
    });
    expect((await runWebDavAction('pull')).ok).toBe(true);
    expect(state.rules.find((rule) => rule.id === 'local')?.name).toBe('Edited during download');
    expect(state.rules.find((rule) => rule.id === 'remote')).toBeDefined();
  });

  it('retries one optimistic-write conflict with a fresh download and ETag', async () => {
    const remote = { ...createDefaultState(10), rules: [] };
    const download = vi
      .spyOn(WebDavClient.prototype, 'download')
      .mockResolvedValueOnce({ document: createWebDavDocument(remote, 'remote'), etag: '"first"' })
      .mockResolvedValueOnce({
        document: createWebDavDocument(remote, 'remote'),
        etag: '"second"',
      });
    const upload = vi
      .spyOn(WebDavClient.prototype, 'upload')
      .mockRejectedValueOnce(new WebDavConflictError())
      .mockResolvedValueOnce('"final"');
    expect((await runWebDavAction('auto')).ok).toBe(true);
    expect(download).toHaveBeenCalledTimes(2);
    expect(upload.mock.calls[1]?.[2]?.etag).toBe('"second"');
  });

  it('records asynchronous failures and lets the next sync proceed', async () => {
    const download = vi
      .spyOn(WebDavClient.prototype, 'download')
      .mockRejectedValueOnce(new Error('Network unavailable'))
      .mockResolvedValueOnce({ document: createWebDavDocument(state, 'remote') });
    expect((await runWebDavAction('pull')).ok).toBe(false);
    expect(config.lastResult).toBe('error');
    expect((await runWebDavAction('pull')).ok).toBe(true);
    expect(download).toHaveBeenCalledTimes(2);
    expect(config.lastResult).toBe('success');
  });

  it('does not overwrite credentials changed while a connection test is running', async () => {
    vi.spyOn(WebDavClient.prototype, 'test').mockImplementation(async () => {
      config = { ...config, serverUrl: 'https://new.example.com', lastResult: 'never' };
    });
    expect((await runWebDavAction('test')).ok).toBe(true);
    expect(config.serverUrl).toBe('https://new.example.com');
    expect(config.lastResult).toBe('never');
  });

  it('does not contact a server when automatic synchronization is disabled', async () => {
    config.enabled = false;
    const download = vi.spyOn(WebDavClient.prototype, 'download');
    expect((await runWebDavAction('auto')).ok).toBe(true);
    expect(download).not.toHaveBeenCalled();
  });
});

function firstRule(state: import('../src/domain/schema').AppState) {
  const rule = state.rules[0];
  if (!rule) throw new Error('Test requires a rule');
  return rule;
}
