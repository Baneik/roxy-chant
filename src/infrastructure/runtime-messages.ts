import { browser } from 'wxt/browser';
import type { WebDavAction, WebDavSyncResult } from '../domain/webdav';

export interface WebDavActionMessage {
  type: 'neofetchspy:webdav';
  action: WebDavAction;
}

export function isWebDavActionMessage(value: unknown): value is WebDavActionMessage {
  if (value === null || typeof value !== 'object') return false;
  const candidate = value as Partial<WebDavActionMessage>;
  return (
    candidate.type === 'neofetchspy:webdav' &&
    (candidate.action === 'test' ||
      candidate.action === 'upload' ||
      candidate.action === 'pull' ||
      candidate.action === 'auto')
  );
}

export async function requestWebDavAction(action: WebDavAction): Promise<WebDavSyncResult> {
  const response: unknown = await browser.runtime.sendMessage({
    type: 'neofetchspy:webdav',
    action,
  } satisfies WebDavActionMessage);
  if (isWebDavSyncResult(response)) return response;
  return {
    ok: false,
    action,
    message: 'The extension background service returned an invalid response.',
  };
}

function isWebDavSyncResult(value: unknown): value is WebDavSyncResult {
  return (
    value !== null &&
    typeof value === 'object' &&
    typeof (value as Partial<WebDavSyncResult>).ok === 'boolean' &&
    typeof (value as Partial<WebDavSyncResult>).message === 'string'
  );
}
