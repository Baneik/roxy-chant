import preact from '@preact/preset-vite';
import { defineConfig } from 'wxt';

const icons = { 16: 'icon/16.png', 32: 'icon/32.png', 48: 'icon/48.png', 128: 'icon/128.png' };

export default defineConfig({
  manifestVersion: 3,
  modules: [],
  vite: () => ({
    plugins: [preact()],
  }),
  manifest: ({ browser }) => ({
    name: '__MSG_extensionName__',
    description: '__MSG_extensionDescription__',
    default_locale: 'en',
    icons,
    permissions: ['storage', 'alarms'],
    host_permissions: ['<all_urls>'],
    action: {
      default_icon: icons,
      default_title: '__MSG_actionTitle__',
    },
    ...(browser === 'firefox'
      ? {
          browser_specific_settings: {
            gecko: {
              id: 'roxy-chant@extensions.local',
              data_collection_permissions: {
                required: ['none' as const],
              },
            },
          },
        }
      : {}),
  }),
});
