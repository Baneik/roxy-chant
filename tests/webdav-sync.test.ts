import { beforeEach, describe, expect, it, vi } from 'vitest';
import { applyStateCommand } from '../src/domain/commands';
import { type AppState, createDefaultState, createRule } from '../src/domain/schema';
import {
  createDefaultWebDavConfig,
  createWebDavDocument,
  type WebDavConfig,
} from '../src/domain/webdav';
import { WebDavClient, WebDavConflictError } from '../src/infrastructure/webdav-client';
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
vi.mock('../src/infrastructure/webdav-storage', () => ({
  loadWebDavConfig: async () => structuredClone(config),
  updateWebDavConfig: async (update: (current: WebDavConfig) => WebDavConfig) => {
    config = update(config);
    return config;
  },
  sameWebDavEndpoint: (a: WebDavConfig, b: WebDavConfig) =>
    a.serverUrl === b.serverUrl &&
    a.remotePath === b.remotePath &&
    a.username === b.username &&
    a.password === b.password,
}));

beforeEach(() => {
  state = { ...createDefaultState(10), rules: [{ ...createRule(10), id: 'local' }] };
  config = { ...createDefaultWebDavConfig(), enabled: true, serverUrl: 'https://dav.example.com' };
});

describe('WebDAV synchronization lifecycle', () => {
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
