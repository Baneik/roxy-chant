export class SerialTaskQueue {
  private tail: Promise<void> = Promise.resolve();

  run<TResult>(task: () => Promise<TResult>): Promise<TResult> {
    const result = this.tail.then(task);
    this.tail = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }
}
