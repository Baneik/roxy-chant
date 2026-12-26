import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { test as base, expect, type Page } from 'playwright/test';
import {
  createDefaultState,
  createRule,
  createRulesExport,
  type Rule,
} from '../../src/domain/schema';
import { createWebDavDocument } from '../../src/domain/webdav';

const test = base.extend<{ options: Page }>({
  context: async ({ playwright }, use) => {
    const extension = resolve('.output/chrome-mv3');
    const context = await playwright.chromium.launchPersistentContext('', {
      channel: 'chromium',
      headless: true,
      locale: 'en-US',
      args: [
        '--mute-audio',
        `--disable-extensions-except=${extension}`,
        `--load-extension=${extension}`,
      ],
    });
    try {
      await use(context);
    } finally {
      await context.close();
    }
  },
  options: async ({ context }, use) => {
    const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
    const options = await context.newPage();
    await options.goto(new URL('/options.html', worker.url()).href);
    await expect(options.locator('.nfs-sidebar')).toBeVisible();
    await use(options);
  },
});

function rule(path: string, mark: string): Rule {
  return {
    ...createRule(),
    name: mark,
    match: { url: `*${path}`, method: '*' },
    actions: [{ type: 'replace', path: '$.mark', value: mark }],
  };
}

async function importRules(options: Page, rules: Rule[], presets: Record<string, string> = {}) {
  await options.locator('input[type=file]').setInputFiles({
    name: 'fixture.json',
    mimeType: 'application/json',
    buffer: Buffer.from(createRulesExport(rules, presets)),
  });
  await expect(options.locator('.nfs-toast')).toContainText('Imported');
}

async function openSite(page: Page) {
  await page.route('http://fixture.test/**', (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    if (path.endsWith('.html'))
      return route.fulfill({
        contentType: 'text/html',
        body: '<!doctype html><title>Fixture</title>',
      });
    if (path === '/text') return route.fulfill({ contentType: 'text/plain', body: 'foobar' });
    return route.fulfill({ json: { path, mark: 'original', header: req.headers()['x-fixture'] } });
  });
  await page.goto('http://fixture.test/one/index.html');
}

test('keeps valid imports active and matches the current route without consuming headers', async ({
  page,
  options,
}) => {
  const invalid = rule('/unused', 'invalid');
  invalid.actions = [
    { type: 'filter', iterablePath: '$.items', condition: { field: 'id', operator: 'number_gt' } },
  ];
  await importRules(options, [rule('/one/data', 'one'), invalid, rule('/two/data', 'two')]);
  await expect(options.locator('.nfs-rule-select')).toHaveCount(2);
  await openSite(page);
  const results = await page.evaluate(async () => {
    const read = async () => (await fetch('data')).json();
    const first = await read();
    history.pushState({}, '', '/two/index.html');
    const second = await read();
    const headers = new Map([['x-fixture', 'preserved']]).entries() as unknown as HeadersInit;
    const miss = await (await fetch('/miss', { headers })).json();
    return [first, second, miss];
  });
  expect(results).toEqual([
    { path: '/one/data', mark: 'one' },
    { path: '/two/data', mark: 'two' },
    { path: '/miss', mark: 'original', header: 'preserved' },
  ]);
});

test('matches equivalent POST forms against the effective headers', async ({ page, options }) => {
  const form = rule('/submit', 'matched');
  form.match = {
    ...form.match,
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded*' },
    postForm: { k: 'v' },
  };
  await importRules(options, [form]);
  await openSite(page);
  const marks = await page.evaluate(async () => {
    const type = 'application/x-www-form-urlencoded';
    const method = 'POST';
    const send = async (input: RequestInfo, init?: RequestInit) =>
      (await (await fetch(input, init)).json()).mark;
    return Promise.all([
      send('/submit', { method, body: new URLSearchParams({ k: 'v' }) }),
      send('/submit', { method, body: new Blob(['k=v'], { type }) }),
      send(new Request('/submit', { method, body: 'k=v' }), { headers: { 'content-type': type } }),
    ]);
  });
  expect(marks).toEqual(['matched', 'matched', 'matched']);
});

test('retains a preset value while its only key is cleared and renamed', async ({ options }) => {
  await importRules(options, [], { greeting: 'hello' });
  const editor = options.locator('.nfs-settings-editor .nfs-kv-editor');
  const key = editor.locator('[data-key]');
  await key.fill('');
  await expect(key).toHaveAttribute('aria-invalid', 'true');
  await expect(editor.locator('input').last()).toHaveValue('hello');
  const save = options.getByRole('button', { name: 'Save presets' });
  await save.click();
  await expect(key).toBeFocused();
  await key.fill('renamed');
  await save.click();
  await expect(options.locator('.nfs-toast')).toHaveText('Changes saved');
  await options.reload();
  await options.locator('.nfs-settings-link').click();
  await expect(key).toHaveValue('renamed');
  await expect(editor.locator('input').last()).toHaveValue('hello');
});

test('blocks duplicate headers and saves native regex capture substitutions', async ({
  options,
  page,
}) => {
  const text = rule('/text', 'text');
  text.responseType = 'text';
  text.actions = [{ type: 'regex', pattern: '(foo)(bar)', flags: 'g', replacement: 'old' }];
  await importRules(options, [text]);
  const headers = options.locator('.nfs-match-groups .nfs-kv-editor').nth(1);
  for (const name of ['X-Test', 'x-test']) {
    await headers.locator('.nfs-button').click();
    await headers.locator('[data-key]').last().fill(name);
  }
  await expect(headers.locator('[aria-invalid=true]')).toHaveCount(2);
  const save = options.locator('button[type=submit]');
  await save.click();
  await expect(headers.locator('[data-key]').first()).toBeFocused();
  await headers.locator('.nfs-icon-button').last().click();
  await headers.locator('.nfs-icon-button').click();
  await options.locator('.is-regex textarea').fill('$2-$1');
  await save.click();
  await expect(options.locator('.nfs-toast')).toHaveText('Changes saved');
  await openSite(page);
  expect(await page.evaluate(async () => (await fetch('/text')).text())).toBe('bar-foo');
});

test('changing the WebDAV destination cancels a pending download and queued overwrite', async ({
  context,
  options,
}) => {
  const requests: string[] = [];
  const release = Promise.withResolvers<void>();
  const server = createServer(async (req, res) => {
    requests.push(`${req.method} ${req.url}`);
    if (req.method === 'GET') {
      await release.promise;
      const state = { ...createDefaultState(), rules: [rule('/a', 'from A')] };
      res.end(JSON.stringify(createWebDavDocument(state, 'fixture')));
    } else res.end();
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Missing local server address');
    const url = `http://127.0.0.1:${address.port}`;
    await options.locator('.nfs-settings-link').click();
    await options.getByLabel('Server URL').fill(`${url}/a/`);
    await options.getByLabel('Remote file path').fill('config.json');
    await options.getByLabel('Enable WebDAV sync').check({ force: true });
    await options.getByRole('button', { name: 'Save WebDAV settings' }).click();
    await expect.poll(() => requests).toEqual(['GET /a/config.json']);
    const other = await context.newPage();
    await other.goto(options.url());
    await other.locator('.nfs-settings-link').click();
    await other.getByLabel('Server URL').fill(`${url}/b/`);
    await other.getByLabel('Sync automatically after changes').uncheck({ force: true });
    options.once('dialog', (dialog) => dialog.accept());
    const upload = options.getByRole('button', { name: 'Upload', exact: true });
    await upload.click();
    await expect(upload).toBeDisabled();
    await other.getByRole('button', { name: 'Save WebDAV settings' }).click();
    await expect(other.locator('.nfs-toast')).toHaveText('Changes saved');
    release.resolve();
    await expect(options.getByRole('alert')).toContainText('WebDAV settings changed');
    await expect(upload).toBeEnabled();
    await expect(options.locator('.nfs-rule-select')).toHaveCount(0);
    expect(requests).toEqual(['GET /a/config.json']);
  } finally {
    release.resolve();
    server.close();
    server.closeAllConnections();
  }
});
