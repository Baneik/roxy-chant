import { describe, expect, it, vi } from 'vitest';
import { createDefaultState } from '../src/domain/schema';
import {
  createDefaultWebDavConfig,
  createWebDavDocument,
  decodeQuickConfig,
  encodeQuickConfig,
} from '../src/domain/webdav';
import { WebDavClient, WebDavConflictError } from '../src/infrastructure/webdav-client';

describe('WebDAV support', () => {
  it('round-trips Unicode credentials through quick configuration', () => {
    const config = {
      ...createDefaultWebDavConfig(),
      serverUrl: 'https://dav.example.com/root/',
      username: '测试用户',
      password: 'pässword',
    };
    const decoded = decodeQuickConfig(encodeQuickConfig(config), createDefaultWebDavConfig());
    expect(decoded?.serverUrl).toBe(config.serverUrl);
    expect(decoded?.username).toBe(config.username);
    expect(decoded?.password).toBe(config.password);
  });

  it('encodes path segments, credentials, and optimistic concurrency headers', async () => {
    const responses = [
      new Response(null, { status: 201 }),
      new Response(null, { status: 204, headers: { etag: '"next"' } }),
    ];
    const fetcher = vi.fn(
      async () => responses.shift() ?? new Response(null, { status: 500 }),
    ) as unknown as typeof fetch;
    const config = {
      ...createDefaultWebDavConfig(),
      serverUrl: 'https://dav.example.com/root/',
      remotePath: '配置/config file.json',
      username: 'user',
      password: 'secret',
    };
    const client = new WebDavClient(fetcher);
    const etag = await client.upload(
      config,
      createWebDavDocument(createDefaultState(1), config.clientId),
      {
        etag: '"before"',
      },
    );

    expect(etag).toBe('"next"');
    expect(fetcher).toHaveBeenNthCalledWith(
      1,
      'https://dav.example.com/root/%E9%85%8D%E7%BD%AE/',
      expect.objectContaining({ method: 'MKCOL' }),
    );
    expect(fetcher).toHaveBeenNthCalledWith(
      2,
      'https://dav.example.com/root/%E9%85%8D%E7%BD%AE/config%20file.json',
      expect.objectContaining({
        method: 'PUT',
        headers: expect.objectContaining({
          authorization: expect.stringMatching(/^Basic /),
          'if-match': '"before"',
        }),
      }),
    );
  });

  it('surfaces remote precondition failures as conflicts', async () => {
    const fetcher = vi.fn(
      async (_url: string | URL | Request, init?: RequestInit) =>
        new Response(null, { status: init?.method === 'MKCOL' ? 405 : 412 }),
    ) as unknown as typeof fetch;
    const config = { ...createDefaultWebDavConfig(), serverUrl: 'https://dav.example.com/' };
    await expect(
      new WebDavClient(fetcher).upload(
        config,
        createWebDavDocument(createDefaultState(1), config.clientId),
        { createOnly: true },
      ),
    ).rejects.toBeInstanceOf(WebDavConflictError);
  });

  it('binds the default fetcher to its WorkerGlobalScope', async () => {
    const originalFetch = globalThis.fetch;
    const fetcher = vi.fn(function (this: typeof globalThis, _input: RequestInfo | URL) {
      if (this !== globalThis) throw new TypeError('Illegal invocation');
      return Promise.resolve(
        new Response(JSON.stringify(createWebDavDocument(createDefaultState(1), 'client')), {
          status: 200,
          headers: { etag: '"current"' },
        }),
      );
    }) as unknown as typeof fetch;
    vi.stubGlobal('fetch', fetcher);

    try {
      const config = { ...createDefaultWebDavConfig(), serverUrl: 'https://dav.example.com/' };
      await expect(new WebDavClient().download(config)).resolves.toMatchObject({
        etag: '"current"',
      });
      expect(fetcher).toHaveBeenCalledTimes(1);
    } finally {
      vi.stubGlobal('fetch', originalFetch);
    }
  });
});
