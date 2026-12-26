import { z } from 'zod';
import { APP_SCHEMA_VERSION, type AppState, appStateSchema } from './schema';

export const WEBDAV_SCHEMA_VERSION = 1 as const;
export const WEBDAV_DOCUMENT_FORMAT = 'neofetchspy-state' as const;
export const WEBDAV_QUICK_CONFIG_FORMAT = 'neofetchspy-webdav-config' as const;

export const webDavConfigSchema = z.object({
  schemaVersion: z.literal(WEBDAV_SCHEMA_VERSION),
  enabled: z.boolean(),
  autoSync: z.boolean(),
  serverUrl: z.string(),
  username: z.string(),
  password: z.string(),
  remotePath: z.string().min(1),
  clientId: z.string().min(1),
  settingsRevision: z.number().int().nonnegative().default(0),
  lastSyncAt: z.number().int().nonnegative(),
  lastResult: z.enum(['never', 'success', 'error', 'skipped']),
  lastMessage: z.string(),
  lastLocalHash: z.string().optional(),
  lastRemoteHash: z.string().optional(),
  lastRemoteEtag: z.string().optional(),
});

export const webDavDocumentSchema = z.object({
  format: z.literal(WEBDAV_DOCUMENT_FORMAT),
  version: z.literal(APP_SCHEMA_VERSION),
  exportedAt: z.number().int().nonnegative(),
  clientId: z.string().min(1),
  state: appStateSchema,
});

export type WebDavConfig = z.infer<typeof webDavConfigSchema>;
export type WebDavDocument = z.infer<typeof webDavDocumentSchema>;
export type WebDavAction = 'test' | 'upload' | 'pull' | 'auto';

export interface WebDavSyncResult {
  ok: boolean;
  action: WebDavAction;
  message: string;
  summary?: {
    addedFromRemote: number;
    updatedFromRemote: number;
    keptLocal: number;
    deleted: number;
    uploaded: boolean;
  };
}

export function createDefaultWebDavConfig(): WebDavConfig {
  return {
    schemaVersion: WEBDAV_SCHEMA_VERSION,
    enabled: false,
    autoSync: true,
    serverUrl: '',
    username: '',
    password: '',
    remotePath: 'NeoFetchSpy/config.json',
    clientId: createClientId(),
    settingsRevision: 0,
    lastSyncAt: 0,
    lastResult: 'never',
    lastMessage: '',
  };
}

export function parseWebDavConfig(input: unknown): WebDavConfig {
  const parsed = webDavConfigSchema.safeParse(input);
  return parsed.success ? parsed.data : createDefaultWebDavConfig();
}

export function createWebDavDocument(state: AppState, clientId: string): WebDavDocument {
  return {
    format: WEBDAV_DOCUMENT_FORMAT,
    version: APP_SCHEMA_VERSION,
    exportedAt: Date.now(),
    clientId,
    state,
  };
}

export function encodeQuickConfig(config: WebDavConfig): string {
  const json = JSON.stringify({
    format: WEBDAV_QUICK_CONFIG_FORMAT,
    version: WEBDAV_SCHEMA_VERSION,
    serverUrl: config.serverUrl,
    username: config.username,
    password: config.password,
    remotePath: config.remotePath,
  });
  return bytesToBase64(new TextEncoder().encode(json));
}

export function decodeQuickConfig(value: string, current: WebDavConfig): WebDavConfig | null {
  try {
    const trimmed = value.trim();
    const json = trimmed.startsWith('{')
      ? trimmed
      : new TextDecoder().decode(base64ToBytes(trimmed));
    const parsed: unknown = JSON.parse(json);
    if (!isRecord(parsed) || parsed.format !== WEBDAV_QUICK_CONFIG_FORMAT) return null;
    return webDavConfigSchema.parse({
      ...current,
      serverUrl: typeof parsed.serverUrl === 'string' ? parsed.serverUrl : '',
      username: typeof parsed.username === 'string' ? parsed.username : '',
      password: typeof parsed.password === 'string' ? parsed.password : '',
      remotePath: typeof parsed.remotePath === 'string' ? parsed.remotePath : current.remotePath,
    });
  } catch {
    return null;
  }
}

function createClientId(): string {
  return `client_${globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`}`;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function base64ToBytes(value: string): Uint8Array {
  const binary = atob(value);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
