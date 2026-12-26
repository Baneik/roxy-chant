import { normalizeUrl, type RuleIndex } from '../domain/matching';

/** Hold selection until storage is ready, without delaying the actual network request. */
export function createDeferredRuleIndex(
  ready: Promise<void>,
  getIndex: () => RuleIndex,
): RuleIndex {
  return {
    size: 1,
    select(input, init) {
      // Fetch consumes a Request synchronously. Retain a branch only during startup.
      // The document base can change while storage is loading.
      const snapshot =
        input instanceof Request
          ? input.body && init?.body == null
            ? input.clone()
            : input
          : normalizeUrl(String(input));
      return ready
        .then(() => getIndex().select(snapshot, init))
        .finally(() => {
          if (snapshot !== input && snapshot instanceof Request && !snapshot.bodyUsed) {
            void snapshot.body?.cancel().catch(() => undefined);
          }
        });
    },
  };
}
