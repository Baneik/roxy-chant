import { browser } from 'wxt/browser';
import { defineBackground } from 'wxt/utils/define-background';
import { ensureAppState, watchAppState } from '../src/infrastructure/app-storage';
import { isWebDavActionMessage } from '../src/infrastructure/runtime-messages';
import { runWebDavAction } from '../src/infrastructure/webdav-sync';

export default defineBackground(() => {
  let autoSyncTimer: ReturnType<typeof setTimeout> | undefined;

  browser.runtime.onInstalled.addListener(() => {
    void ensureAppState();
  });

  browser.runtime.onStartup.addListener(() => {
    void ensureAppState();
  });

  browser.runtime.onMessage.addListener((message: unknown) => {
    if (!isWebDavActionMessage(message)) return undefined;
    return runWebDavAction(message.action);
  });

  watchAppState(() => {
    if (autoSyncTimer) clearTimeout(autoSyncTimer);
    autoSyncTimer = setTimeout(() => {
      void runWebDavAction('auto');
    }, 1_000);
  });

  void ensureAppState();
});
