import { browser } from 'wxt/browser';
import { defineBackground } from 'wxt/utils/define-background';
import { applyStateCommand, stateCommandSchema } from '../src/domain/commands';
import { ensureAppState, updateAppState, watchAppState } from '../src/infrastructure/app-storage';
import { isWebDavActionMessage } from '../src/infrastructure/runtime-messages';
import {
  loadWebDavConfig,
  saveWebDavSettings,
  watchWebDavConfig,
} from '../src/infrastructure/webdav-storage';
import { runWebDavAction } from '../src/infrastructure/webdav-sync';

const RETRY_ALARM = 'roxy-chant:sync-pending';
const PERIODIC_ALARM = 'roxy-chant:sync';

export default defineBackground(() => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const ready = Promise.all([ensureAppState(), loadWebDavConfig()]);
  const report = (error: unknown) =>
    console.error(
      '[Roxy Chant]',
      error instanceof Error ? error.message : 'Background operation failed',
    );
  const sync = async () => {
    await ready;
    await runWebDavAction('auto');
  };
  const schedule = () => {
    if (timer) clearTimeout(timer);
    void browser.alarms.create(RETRY_ALARM, { delayInMinutes: 0.5 }).catch(report);
    timer = setTimeout(() => {
      void sync()
        .then(() => browser.alarms.clear(RETRY_ALARM))
        .catch(report);
    }, 1_000);
  };
  browser.runtime.onMessage.addListener((message: unknown, sender) => {
    if (sender.id !== browser.runtime.id || !sender.url?.startsWith(browser.runtime.getURL('/')))
      return undefined;
    if (isWebDavActionMessage(message))
      return ready.then(() => runWebDavAction(message.action, message.settingsRevision));
    if (!message || typeof message !== 'object' || !('type' in message)) return undefined;
    if (message.type !== 'roxy-chant:command' && message.type !== 'roxy-chant:webdav-preferences')
      return undefined;
    const request = message as { type: string; command?: unknown; config?: unknown };
    return ready
      .then(async () => {
        const value =
          request.type === 'roxy-chant:command'
            ? await updateAppState((current) =>
                applyStateCommand(current, stateCommandSchema.parse(request.command)),
              )
            : await saveWebDavSettings(request.config);
        return { ok: true, value };
      })
      .catch((error: unknown) => ({
        ok: false,
        error: error instanceof Error ? error.message : 'Unable to save configuration.',
      }));
  });
  browser.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === PERIODIC_ALARM || alarm.name === RETRY_ALARM) void sync().catch(report);
  });
  watchAppState(schedule);
  watchWebDavConfig((config) => {
    if (config.enabled && config.autoSync && config.lastResult === 'never') schedule();
  });
  void ready
    .then(async () => {
      if (!(await browser.alarms.get(PERIODIC_ALARM)))
        await browser.alarms.create(PERIODIC_ALARM, { periodInMinutes: 5 });
    })
    .catch(report);
  browser.runtime.onStartup.addListener(schedule);
});
