import { defineContentScript } from 'wxt/utils/define-content-script';
import { createPageRuntimeSettings } from '../src/domain/runtime';
import { loadAppState, watchAppState } from '../src/infrastructure/app-storage';
import {
  type BridgeHelloMessage,
  isPageReadyMessage,
  PAGE_CHANNEL,
  type PageSettingsMessage,
} from '../src/infrastructure/page-channel';

export default defineContentScript({
  matches: ['<all_urls>'],
  runAt: 'document_start',
  allFrames: true,
  world: 'ISOLATED',
  main() {
    let instanceId: string | null = null;
    let latestStatePromise = loadAppState();

    const postSettings = async (): Promise<void> => {
      if (!instanceId) return;
      const state = await latestStatePromise;
      window.postMessage(
        {
          channel: PAGE_CHANNEL,
          source: 'bridge',
          type: 'settings',
          instanceId,
          settings: createPageRuntimeSettings(state, window.location.hostname),
        } satisfies PageSettingsMessage,
        targetOrigin(),
      );
    };

    window.addEventListener('message', (event: MessageEvent<unknown>) => {
      if (event.source !== window || !isPageReadyMessage(event.data)) return;
      instanceId = event.data.instanceId;
      void postSettings();
    });

    watchAppState((state) => {
      latestStatePromise = Promise.resolve(state);
      void postSettings();
    });

    window.postMessage(
      { channel: PAGE_CHANNEL, source: 'bridge', type: 'hello' } satisfies BridgeHelloMessage,
      targetOrigin(),
    );
  },
});

function targetOrigin(): string {
  return window.location.origin && window.location.origin !== 'null' ? window.location.origin : '*';
}
