import { type WebDavConfig, type WebDavDocument, webDavDocumentSchema } from '../domain/webdav';

export interface DownloadedWebDavDocument {
  document: WebDavDocument;
  etag?: string;
}

export interface UploadOptions {
  etag?: string | undefined;
  createOnly?: boolean;
}

export class WebDavConflictError extends Error {
  constructor() {
    super('The remote WebDAV document changed during synchronization.');
    this.name = 'WebDavConflictError';
  }
}

export class WebDavClient {
  constructor(
    private readonly fetcher: typeof fetch = globalThis.fetch.bind(globalThis),
    private readonly signal?: AbortSignal,
  ) {}

  async download(config: WebDavConfig): Promise<DownloadedWebDavDocument | null> {
    const response = await this.request(config, remoteUrl(config), { method: 'GET' });
    if (response.status === 404) return null;
    ensureSuccess(response, 'WebDAV download failed');
    let input: unknown;
    try {
      input = JSON.parse(await response.text());
    } catch {
      throw new Error('The remote WebDAV document is not valid JSON.');
    }
    const parsed = webDavDocumentSchema.safeParse(input);
    if (!parsed.success)
      throw new Error('The remote file is not a compatible NeoFetchSpy document.');
    const etag = response.headers.get('etag') ?? undefined;
    return etag ? { document: parsed.data, etag } : { document: parsed.data };
  }

  async upload(
    config: WebDavConfig,
    document: WebDavDocument,
    options: UploadOptions = {},
  ): Promise<string | undefined> {
    await this.ensureCollections(config);
    const headers: Record<string, string> = { 'content-type': 'application/json; charset=utf-8' };
    if (options.etag) headers['if-match'] = options.etag;
    if (options.createOnly) headers['if-none-match'] = '*';
    const response = await this.request(config, remoteUrl(config), {
      method: 'PUT',
      body: JSON.stringify(document, null, 2),
      headers,
    });
    if (response.status === 409 || response.status === 412) throw new WebDavConflictError();
    ensureSuccess(response, 'WebDAV upload failed');
    return response.headers.get('etag') ?? undefined;
  }

  async test(config: WebDavConfig): Promise<void> {
    assertConfig(config);
    await this.ensureCollections(config);
    const parts = normalizedPath(config.remotePath).split('/');
    parts[parts.length - 1] = `.neofetchspy-test-${config.clientId}.txt`;
    const testConfig = { ...config, remotePath: parts.join('/') };
    const content = `NeoFetchSpy ${new Date().toISOString()}`;
    const put = await this.request(testConfig, remoteUrl(testConfig), {
      method: 'PUT',
      body: content,
      headers: { 'content-type': 'text/plain; charset=utf-8' },
    });
    ensureSuccess(put, 'WebDAV test upload failed');
    try {
      const get = await this.request(testConfig, remoteUrl(testConfig), { method: 'GET' });
      ensureSuccess(get, 'WebDAV test download failed');
      if ((await get.text()) !== content)
        throw new Error('The WebDAV test file was corrupted in transit.');
    } finally {
      await this.request(testConfig, remoteUrl(testConfig), { method: 'DELETE' }).catch(
        () => undefined,
      );
    }
  }

  private async ensureCollections(config: WebDavConfig): Promise<void> {
    assertConfig(config);
    const parts = normalizedPath(config.remotePath).split('/').slice(0, -1);
    for (let index = 1; index <= parts.length; index += 1) {
      const url = pathUrl(config, parts.slice(0, index).join('/'), true);
      const response = await this.request(config, url, { method: 'MKCOL' });
      if (response.ok || [301, 302, 405].includes(response.status)) continue;
      ensureSuccess(
        response,
        `WebDAV collection creation failed for ${parts.slice(0, index).join('/')}`,
      );
    }
  }

  private request(config: WebDavConfig, url: string, init: RequestInit): Promise<Response> {
    const timeout = AbortSignal.timeout(15_000);
    // Still clean up a connection test file created before a settings change.
    const signal =
      this.signal && init.method !== 'DELETE' ? AbortSignal.any([this.signal, timeout]) : timeout;
    signal.throwIfAborted();
    return this.fetcher(url, {
      ...init,
      cache: 'no-store',
      signal,
      headers: {
        ...authorizationHeaders(config),
        ...(init.headers ?? {}),
      },
    });
  }
}

function remoteUrl(config: WebDavConfig): string {
  assertConfig(config);
  return pathUrl(config, normalizedPath(config.remotePath), false);
}

function pathUrl(config: WebDavConfig, path: string, collection: boolean): string {
  const base = config.serverUrl.trim().replace(/\/*$/, '/');
  const encoded = path.split('/').filter(Boolean).map(encodeURIComponent).join('/');
  return new URL(`${encoded}${collection ? '/' : ''}`, base).href;
}

function normalizedPath(path: string): string {
  const value = path.trim().replace(/^\/+|\/+$/g, '');
  if (!value || value.split('/').some((part) => part === '.' || part === '..')) {
    throw new Error('The WebDAV remote path is invalid.');
  }
  return value;
}

function assertConfig(config: WebDavConfig): void {
  let url: URL;
  try {
    url = new URL(config.serverUrl.trim());
  } catch {
    throw new Error('A valid WebDAV server URL is required.');
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new Error('The WebDAV server URL must use HTTP or HTTPS.');
  }
  normalizedPath(config.remotePath);
}

function authorizationHeaders(config: WebDavConfig): Record<string, string> {
  if (!config.username && !config.password) return {};
  const bytes = new TextEncoder().encode(`${config.username}:${config.password}`);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return { authorization: `Basic ${btoa(binary)}` };
}

function ensureSuccess(response: Response, message: string): void {
  if (response.ok || response.status === 207) return;
  throw new Error(`${message}: HTTP ${response.status}`);
}
