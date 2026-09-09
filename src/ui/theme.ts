import { useEffect, useState } from 'preact/hooks';
import { storage } from 'wxt/utils/storage';

const themeItem = storage.defineItem<boolean>('local:roxy-chant:theme', { fallback: true });

export function useTheme() {
  const [themed, setThemed] = useState(true);
  useEffect(() => {
    let changed = false;
    let mounted = true;
    const stop = themeItem.watch((next) => {
      changed = true;
      setThemed(next);
    });
    void themeItem
      .getValue()
      .then((next) => {
        if (mounted && !changed) setThemed(next);
      })
      .catch(() => undefined);
    return () => {
      mounted = false;
      stop();
    };
  }, []);
  useEffect(() => {
    document.documentElement.dataset.theme = themed ? 'roxy' : 'plain';
  }, [themed]);
  return {
    themed,
    setThemed: async (next: boolean) => {
      await themeItem.setValue(next);
      setThemed(next);
    },
  };
}
