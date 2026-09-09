import { browser } from 'wxt/browser';
import type { StateCommand } from '../domain/commands';
import { type AppState, appStateSchema } from '../domain/schema';
import { type WebDavConfig, webDavConfigSchema } from '../domain/webdav';

export async function dispatchCommand(command: StateCommand): Promise<AppState> {
  const result = await request({ type: 'roxy-chant:command', command });
  return appStateSchema.parse(result);
}

export async function saveWebDavPreferences(config: WebDavConfig): Promise<WebDavConfig> {
  const result = await request({ type: 'roxy-chant:webdav-preferences', config });
  return webDavConfigSchema.parse(result);
}

async function request(message: unknown): Promise<unknown> {
  const response = await browser.runtime.sendMessage(message);
  if (!response || typeof response !== 'object' || !('ok' in response)) {
    throw new Error('The background service is unavailable. Reload the extension and try again.');
  }
  if (!response.ok) throw new Error(String(response.error ?? 'Unable to save configuration.'));
  return response.value;
}
