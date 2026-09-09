import { describe, expect, it } from 'vitest';
import { createPageRuntimeSettings, isPageRuntimeSettings } from '../src/domain/runtime';
import { createDefaultState, createRule } from '../src/domain/schema';

describe('page runtime settings', () => {
  it('filters disabled and out-of-scope rules and resolves presets', () => {
    const active = createRule(1);
    active.scope = { pageHosts: ['*.example.com'] };
    active.actions = [{ type: 'replace', path: '$.token', value: '$token' }];
    const disabled = { ...createRule(2), enabled: false };
    const state = {
      ...createDefaultState(1),
      rules: [active, disabled],
      presets: { token: 'resolved' },
    };
    const runtime = createPageRuntimeSettings(state, 'app.example.com');
    expect(runtime.rules).toHaveLength(1);
    expect(runtime.rules[0]?.actions[0]).toEqual({
      type: 'replace',
      path: '$.token',
      value: 'resolved',
    });
  });

  it('rejects malformed settings posted by page scripts', () => {
    expect(
      isPageRuntimeSettings({
        enabled: true,
        debug: false,
        rules: [
          {
            id: 'spoofed',
            match: { url: '*', method: 'TRACE', headers: 'not-a-map' },
            responseType: 'json',
            actions: [{ type: 'filter', iterablePath: '$.items', condition: {} }],
          },
        ],
      }),
    ).toBe(false);
  });
});
