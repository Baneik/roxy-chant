import { storage } from 'wxt/utils/storage';
import { type AppState, appStateSchema, createDefaultState, parseAppState } from '../domain/schema';

export const APP_STATE_STORAGE_KEY = 'local:neofetchspy:state' as const;

const appStateItem = storage.defineItem<unknown>(APP_STATE_STORAGE_KEY, {
  fallback: createDefaultState(),
});

let updateQueue: Promise<void> = Promise.resolve();

export async function ensureAppState(): Promise<AppState> {
  const raw = await appStateItem.getValue();
  const parsed = appStateSchema.safeParse(raw);
  if (parsed.success) return parseAppState(parsed.data);
  const state = createDefaultState();
  await appStateItem.setValue(state);
  return state;
}

export async function loadAppState(): Promise<AppState> {
  return parseAppState(await appStateItem.getValue());
}

export async function saveAppState(state: AppState): Promise<void> {
  await appStateItem.setValue(appStateSchema.parse(state));
}

export async function updateAppState(updater: (current: AppState) => AppState): Promise<AppState> {
  let result: AppState | undefined;
  updateQueue = updateQueue.then(async () => {
    const current = await loadAppState();
    result = appStateSchema.parse(updater(current));
    await appStateItem.setValue(result);
  });
  await updateQueue;
  if (!result) throw new Error('App state update did not produce a result.');
  return result;
}

export function watchAppState(listener: (state: AppState) => void): () => void {
  return appStateItem.watch((next) => listener(parseAppState(next)));
}
