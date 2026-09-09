import { defineContentScript } from 'wxt/utils/define-content-script';
import { createRuleIndex, type RuleIndex } from '../src/domain/matching';
import type { PageRuntimeSettings } from '../src/domain/schema';
import { interceptFetch } from '../src/infrastructure/fetch-interceptor';
import {
  isBridgeHelloMessage,
  isPageSettingsMessage,
  PAGE_CHANNEL,
  type PageReadyMessage,
} from '../src/infrastructure/page-channel';
import { createDeferredRuleIndex } from '../src/infrastructure/runtime-gate';

const INSTALL_KEY = '__roxy_chant_v1_installed__';

export default defineContentScript({
  matches: ['<all_urls>'],
  runAt: 'document_start',
  allFrames: true,
  world: 'MAIN',
  main() {
    const pageWindow = window as Window & typeof globalThis & Record<string, unknown>;
    if (pageWindow[INSTALL_KEY]) return;
    pageWindow[INSTALL_KEY] = true;

    const instanceId = createInstanceId();
    let settings: PageRuntimeSettings = { enabled: true, debug: false, rules: [] };
    let ruleIndex: RuleIndex = createRuleIndex([]);
    let runtimeReady = false;
    let resolveRuntimeReady: (() => void) | undefined;
    const runtimeReadyPromise = new Promise<void>((resolve) => {
      resolveRuntimeReady = resolve;
    });
    const deferredIndex = createDeferredRuleIndex(runtimeReadyPromise, () => ruleIndex);

    const markRuntimeReady = (): void => {
      if (runtimeReady) return;
      runtimeReady = true;
      resolveRuntimeReady?.();
      resolveRuntimeReady = undefined;
    };

    // Storage normally responds in a few milliseconds. The timeout prevents a broken bridge
    // from blocking a page's initial fetch calls indefinitely.
    setTimeout(markRuntimeReady, 500);

    const debug = (...values: unknown[]): void => {
      if (settings.debug) console.debug('[Roxy Chant]', ...values);
    };

    const announceReady = (): void => {
      window.postMessage(
        {
          channel: PAGE_CHANNEL,
          source: 'page',
          type: 'ready',
          instanceId,
        } satisfies PageReadyMessage,
        targetOrigin(),
      );
    };

    window.addEventListener('message', (event: MessageEvent<unknown>) => {
      if (event.source !== window) return;
      if (isBridgeHelloMessage(event.data)) {
        announceReady();
        return;
      }
      if (!isPageSettingsMessage(event.data) || event.data.instanceId !== instanceId) return;
      settings = event.data.settings;
      ruleIndex = createRuleIndex(settings.enabled ? settings.rules : []);
      markRuntimeReady();
      debug('runtime settings updated', ruleIndex.size);
    });

    const realFetch = window.fetch.bind(window);
    Object.defineProperty(window, 'fetch', {
      configurable: true,
      enumerable: true,
      writable: true,
      value: new Proxy(realFetch, {
        apply(_target, _thisArg, argumentsList: [RequestInfo | URL, RequestInit?]) {
          if (!runtimeReady) {
            return interceptFetch(realFetch, argumentsList[0], argumentsList[1], {
              ruleIndex: deferredIndex,
              debug,
            });
          }
          return interceptFetch(realFetch, argumentsList[0], argumentsList[1], {
            ruleIndex,
            debug,
          });
        },
      }),
    });

    announceReady();
    debug('fetch interceptor installed');
  },
});

function createInstanceId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`;
}

function targetOrigin(): string {
  return window.location.origin && window.location.origin !== 'null' ? window.location.origin : '*';
}
