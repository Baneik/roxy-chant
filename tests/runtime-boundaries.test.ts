import { describe, expect, it, vi } from 'vitest';
import { createRuleIndex } from '../src/domain/matching';
import { isPageRuntimeSettings } from '../src/domain/runtime-validation';
import { createRule } from '../src/domain/schema';
import { interceptFetch } from '../src/infrastructure/fetch-interceptor';
import { createDeferredRuleIndex } from '../src/infrastructure/runtime-gate';

const rule = () => ({
  ...createRule(10),
  match: { url: '*', method: '*' as const },
  responseType: 'json' as const,
  actions: [{ type: 'delete' as const, path: '$.secret' }],
});

describe('fetch lifecycle boundaries', () => {
  it('matches the actual multipart boundary without reading the upload stream', async () => {
    const body = new FormData();
    body.set('scene', 'feed');
    const ruleIndex = createRuleIndex([
      {
        ...rule(),
        match: {
          url: '*',
          method: 'POST',
          headers: { 'content-type': 'multipart/form-data; boundary=*' },
          postForm: { scene: 'feed' },
        },
      },
    ]);
    const response = await interceptFetch(
      async (input, init) => {
        const request = new Request(input, init);
        expect((await request.formData()).get('scene')).toBe('feed');
        return new Response('{"secret":1}');
      },
      'https://example.com/upload',
      { method: 'POST', body },
      { ruleIndex },
    );
    expect(await response.json()).toEqual({});
  });

  it.each(['hit', 'miss', 'startup'] as const)(
    'preserves single-use headers for a %s',
    async (scenario) => {
      const url = 'https://api.example.com/data';
      const headers = new Map([['x-test', 'value']]).entries() as unknown as HeadersInit;
      const base = createRuleIndex([
        {
          ...rule(),
          match: {
            url: scenario === 'miss' ? '*/other' : '*',
            method: 'POST',
            headers: { 'x-test': 'value' },
          },
        },
      ]);
      const ruleIndex =
        scenario === 'startup' ? createDeferredRuleIndex(Promise.resolve(), () => base) : base;
      const init = Object.assign(Object.create({ method: 'POST' }), { headers, body: 'payload' });
      const response = await interceptFetch(
        async (input, actual) => {
          const sent = new Request(input, actual);
          expect(sent.headers.get('x-test')).toBe('value');
          expect(await sent.text()).toBe('payload');
          return new Response('{"secret":1}');
        },
        url,
        init,
        { ruleIndex },
      );
      expect(await response.json()).toEqual(scenario === 'miss' ? { secret: 1 } : {});
      expect(init.headers).toBe(headers);
    },
  );

  it('resolves a startup URL before a pending route change', async () => {
    const doc = { baseURI: 'https://example.com/a/' };
    vi.stubGlobal('document', doc);
    try {
      const gate = createDeferredRuleIndex(Promise.resolve(), () => createRuleIndex([rule()]));
      const pending = gate.select('data');
      doc.baseURI = 'https://example.com/b/';
      expect((await pending)?.request.url).toBe('https://example.com/a/data');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('returns the exact native promise when disabled or when metadata does not match', () => {
    const native = Promise.resolve(new Response('untouched'));
    const fetcher = vi.fn(() => native);
    expect(
      interceptFetch(fetcher, '/anything', undefined, { ruleIndex: createRuleIndex([]) }),
    ).toBe(native);
    expect(
      interceptFetch(fetcher, 'https://other.example.com', undefined, {
        ruleIndex: createRuleIndex([
          { ...rule(), match: { url: 'https://api.example.com/*', method: '*' } },
        ]),
      }),
    ).toBe(native);
  });

  it('starts a network request immediately while configuration is still loading', async () => {
    let ready!: () => void;
    const gate = createDeferredRuleIndex(
      new Promise<void>((resolve) => {
        ready = resolve;
      }),
      () => createRuleIndex([rule()]),
    );
    const fetcher = vi.fn(async () => new Response('{"secret":1,"ok":true}'));
    const pending = interceptFetch(fetcher, 'https://api.example.com/data', undefined, {
      ruleIndex: gate,
    });
    expect(fetcher).toHaveBeenCalledOnce();
    ready();
    expect(await (await pending).json()).toEqual({ ok: true });
  });

  it('retains startup form matching when native fetch consumes the Request body', async () => {
    let ready!: () => void;
    const matching = {
      ...rule(),
      match: { url: '*', method: 'POST' as const, postForm: { scene: 'feed' } },
    };
    const gate = createDeferredRuleIndex(
      new Promise<void>((resolve) => {
        ready = resolve;
      }),
      () => createRuleIndex([matching]),
    );
    const request = new Request('https://api.example.com/data', {
      method: 'POST',
      body: new URLSearchParams({ scene: 'feed' }),
    });
    const pending = interceptFetch(
      async (input) => {
        await (input as Request).text();
        return new Response('{"secret":1,"ok":true}');
      },
      request,
      undefined,
      { ruleIndex: gate },
    );
    ready();
    expect(await (await pending).json()).toEqual({ ok: true });
  });

  it('propagates a rejected fetch immediately even if request inspection never settles', async () => {
    const failure = new DOMException('Aborted', 'AbortError');
    const pending = interceptFetch(() => Promise.reject(failure), '/data', undefined, {
      ruleIndex: { size: 1, select: () => new Promise(() => undefined) },
    });
    await expect(pending).rejects.toBe(failure);
  });

  it.each([204, 205, 304])('preserves bodyless status %i', async (status) => {
    const original = new Response(null, { status });
    const clone = vi.spyOn(original, 'clone');
    expect(
      await interceptFetch(async () => original, '/data', undefined, {
        ruleIndex: createRuleIndex([rule()]),
      }),
    ).toBe(original);
    expect(clone).not.toHaveBeenCalled();
  });

  it('leaves HEAD responses and event streams untouched without reading them', async () => {
    for (const [method, contentType] of [
      ['HEAD', 'application/json'],
      ['GET', 'text/event-stream'],
    ]) {
      const original = new Response('data: hello', {
        headers: { 'content-type': contentType ?? '' },
      });
      const clone = vi.spyOn(original, 'clone');
      expect(
        await interceptFetch(
          async () => original,
          '/data',
          { method: method ?? 'GET' },
          { ruleIndex: createRuleIndex([rule()]) },
        ),
      ).toBe(original);
      expect(clone).not.toHaveBeenCalled();
    }
  });

  it('returns a readable original on malformed JSON or synchronous inspection failure', async () => {
    const original = new Response('{not json');
    expect(
      await interceptFetch(async () => original, '/data', undefined, {
        ruleIndex: createRuleIndex([rule()]),
      }),
    ).toBe(original);
    expect(await original.text()).toBe('{not json');
    const untouched = new Response('valid');
    expect(
      await interceptFetch(async () => untouched, '/data', undefined, {
        ruleIndex: {
          size: 1,
          select: () => {
            throw new Error('Inspection failed');
          },
        },
      }),
    ).toBe(untouched);
  });

  it('preserves URL, redirect, type, status, and native body locking across repeated clones', async () => {
    const original = new Response('{"secret":1}', { status: 201, statusText: 'Created' });
    Object.defineProperties(original, {
      url: { value: 'https://api.example.com/final' },
      redirected: { value: true },
      type: { value: 'cors' },
    });
    const response = await interceptFetch(async () => original, '/data', undefined, {
      ruleIndex: createRuleIndex([rule()]),
    });
    const clone = response.clone().clone();
    expect(clone.url).toBe(original.url);
    expect(clone.redirected).toBe(true);
    expect(clone.type).toBe('cors');
    expect(clone.status).toBe(201);
    expect(clone.statusText).toBe('Created');
    expect(await clone.json()).toEqual({});
    expect(clone.bodyUsed).toBe(true);
    expect(() => clone.clone()).toThrow();
    expect(await response.json()).toEqual({});
  });

  it('rejects malformed runtime payloads before compiling rules', () => {
    expect(
      isPageRuntimeSettings({
        enabled: true,
        debug: false,
        rules: [{ ...rule(), actions: [{ type: 'replace', path: '$', value: Infinity }] }],
      }),
    ).toBe(false);
    expect(
      isPageRuntimeSettings({
        enabled: true,
        debug: false,
        rules: [{ ...rule(), match: { url: '*', method: 'EXEC' } }],
      }),
    ).toBe(false);
  });
});
