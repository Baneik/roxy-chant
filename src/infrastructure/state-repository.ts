import { type AppState, appStateSchema } from '../domain/schema';
import { SerialTaskQueue } from './task-queue';

/** One repository in the background owns every state mutation, including remote merges. */
export class StateRepository {
  private readonly queue = new SerialTaskQueue();

  constructor(
    private readonly read: () => Promise<AppState>,
    private readonly write: (state: AppState) => Promise<void>,
  ) {}

  update(updater: (current: AppState) => AppState): Promise<AppState> {
    return this.queue.run(async () => {
      const current = await this.read();
      const next = updater(current);
      if (next === current) return current;
      const state = appStateSchema.parse(next);
      await this.write(state);
      return state;
    });
  }
}
