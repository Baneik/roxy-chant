import { storage } from 'wxt/utils/storage';
import { type AppState, appStateSchema, createDefaultState, parseAppState } from '../domain/schema';
import { StateRepository } from './state-repository';

export const APP_STATE_STORAGE_KEY = 'local:roxy-chant:state' as const;

const appStateItem = storage.defineItem<unknown>(APP_STATE_STORAGE_KEY, {
  fallback: null,
});

const repository = new StateRepository(loadAppState, saveAppState);

export async function ensureAppState(): Promise<AppState> {
  const raw = await appStateItem.getValue();
  const parsed = appStateSchema.safeParse(raw);
  if (parsed.success) return parseAppState(parsed.data);
  if (raw !== null && raw !== undefined)
    throw new Error('Saved configuration is invalid. The original data has been preserved.');
  const state = createDefaultState();
  await appStateItem.setValue(state);
  return state;
}

export async function loadAppState(): Promise<AppState> {
  const raw = await appStateItem.getValue();
  if (raw == null) return createDefaultState();
  return parseAppState(appStateSchema.parse(raw));
}

export async function saveAppState(state: AppState): Promise<void> {
  await appStateItem.setValue(appStateSchema.parse(state));
}

export async function updateAppState(updater: (current: AppState) => AppState): Promise<AppState> {
  return repository.update(updater);
}

export function watchAppState(listener: (state: AppState) => void): () => void {
  return appStateItem.watch((next) => listener(parseAppState(next)));
}
