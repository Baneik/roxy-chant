import { describe, expect, it } from 'vitest';
import { SerialTaskQueue } from '../src/infrastructure/task-queue';

describe('SerialTaskQueue', () => {
  it('runs asynchronous tasks in submission order', async () => {
    const queue = new SerialTaskQueue();
    const events: string[] = [];
    let releaseFirst: (() => void) | undefined;
    const firstGate = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });

    const first = queue.run(async () => {
      events.push('first:start');
      await firstGate;
      events.push('first:end');
      return 'first';
    });
    const second = queue.run(async () => {
      events.push('second:start');
      return 'second';
    });

    await Promise.resolve();
    expect(events).toEqual(['first:start']);
    releaseFirst?.();
    await expect(Promise.all([first, second])).resolves.toEqual(['first', 'second']);
    expect(events).toEqual(['first:start', 'first:end', 'second:start']);
  });

  it('continues after a task fails', async () => {
    const queue = new SerialTaskQueue();
    const failed = queue.run(async () => {
      throw new Error('failed');
    });
    const recovered = queue.run(async () => 'recovered');

    await expect(failed).rejects.toThrow('failed');
    await expect(recovered).resolves.toBe('recovered');
  });
});
