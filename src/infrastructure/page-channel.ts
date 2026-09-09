import { isPageRuntimeSettings } from '../domain/runtime-validation';
import type { PageRuntimeSettings } from '../domain/schema';

export const PAGE_CHANNEL = 'roxy-chant:page:v1';

export interface PageReadyMessage {
  channel: typeof PAGE_CHANNEL;
  source: 'page';
  type: 'ready';
  instanceId: string;
}

export interface BridgeHelloMessage {
  channel: typeof PAGE_CHANNEL;
  source: 'bridge';
  type: 'hello';
}

export interface PageSettingsMessage {
  channel: typeof PAGE_CHANNEL;
  source: 'bridge';
  type: 'settings';
  instanceId: string;
  settings: PageRuntimeSettings;
}

export function isPageReadyMessage(value: unknown): value is PageReadyMessage {
  return (
    isRecord(value) &&
    value.channel === PAGE_CHANNEL &&
    value.source === 'page' &&
    value.type === 'ready' &&
    typeof value.instanceId === 'string'
  );
}

export function isBridgeHelloMessage(value: unknown): value is BridgeHelloMessage {
  return (
    isRecord(value) &&
    value.channel === PAGE_CHANNEL &&
    value.source === 'bridge' &&
    value.type === 'hello'
  );
}

export function isPageSettingsMessage(value: unknown): value is PageSettingsMessage {
  return (
    isRecord(value) &&
    value.channel === PAGE_CHANNEL &&
    value.source === 'bridge' &&
    value.type === 'settings' &&
    typeof value.instanceId === 'string' &&
    isPageRuntimeSettings(value.settings)
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
