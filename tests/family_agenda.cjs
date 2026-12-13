const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const http = require('node:http');
const path = require('node:path');
const { chromium, webkit, devices } = require('playwright');

const root = path.resolve(__dirname, '../family-agenda');
const scope = 'https://www.googleapis.com/auth/drive.file';
const file = 'synthetic-agenda';
const mime = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
  '.webmanifest': 'application/manifest+json', '.png': 'image/png'
};
const server = http.createServer(async (req, res) => {
  const name = req.url === '/' ? 'index.html' : req.url.slice(1);
  try {
    if (!/^[\w.-]+$/.test(name) || !mime[path.extname(name)]) throw Error();
    res.setHeader('Content-Type', mime[path.extname(name)]);
    res.end(await fs.readFile(path.join(root, name)));
  } catch {
    res.writeHead(404).end();
  }
});

function fixture() {
  return {
    version: 1, weekStart: '2026-01-01', weekEnd: '2026-01-07', note: 'Synthetic note',
    events: [{ title: '<script>example</script>', date: '2026-01-02', source: 'javascript:void(0)' }],
    tasks: [
      { id: 'synthetic-1', title: '🌱 sample', completed: false, keep: 'false' },
      { id: 'synthetic-2', title: 'Another sample' }
    ],
    changes: [], upcoming: [], sources: []
  };
}

function documentResponse(source, revision) {
  let cursor = 1;
  const lines = source.match(/[^\n]*\n/g);
  return {
    revisionId: revision,
    body: {
      content: [{ endIndex: 1, sectionBreak: {} }, ...lines.map(content => {
        const startIndex = cursor;
        cursor += content.length;
        return { startIndex, endIndex: cursor, paragraph: { elements: [
          { startIndex, endIndex: cursor, textRun: { content } }
        ] } };
      })]
    }
  };
}

async function verify(browser, url) {
  const context = await browser.newContext({ ...devices['iPhone 13'], serviceWorkers: 'block' });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error));
  let source = JSON.stringify(fixture(), null, 2) + '\n';
  let revision = 'revision-1';
  let stale = false;
  let denyRead = false;
  let reads = 0;
  const firstExpected = source.replace('"completed": false', '"completed": true');
  let attempted = 0;
  let delayRead;
  let markReadStarted;
  let releaseRead;
  await context.route('https://accounts.google.com/gsi/client', route => route.fulfill({
    contentType: 'text/javascript',
    body: `
      window.google ??= {};
      google.accounts = { oauth2: {
        initTokenClient(config) {
          if (config.scope !== ${JSON.stringify(scope)} || config.include_granted_scopes !== false) {
            throw Error('unexpected scope');
          }
          return { requestAccessToken() {
            config.callback({ access_token: 'mock-access-token', expires_in: 3600, scope: config.scope });
          } };
        }
      } };
    `
  }));
  await context.route('https://apis.google.com/js/api.js', route => route.fulfill({
    contentType: 'text/javascript',
    body: `
      window.google ??= {};
      window.gapi = { load(name, config) { config.callback(); } };
      class Builder {
        addView() { return this; }
        setOAuthToken(value) { if (value !== 'mock-access-token') throw Error('token'); return this; }
        setDeveloperKey() { return this; }
        setAppId(value) { if (value !== '123456789') throw Error('project'); return this; }
        setOrigin(value) { if (value !== location.origin) throw Error('origin'); return this; }
        setCallback(callback) { window.mockPick = callback; return this; }
        build() { return this; }
        setVisible(visible) { window.mockPickerVisible = visible; }
      }
      google.picker = {
        DocsView: class { setMimeTypes() { return this; } setMode() { return this; } },
        DocsViewMode: { LIST: 'list' }, ViewId: { DOCUMENTS: 'documents' },
        Response: { ACTION: 'action', DOCUMENTS: 'docs' }, Document: { ID: 'id' },
        Action: { PICKED: 'picked', CANCEL: 'cancel' }, PickerBuilder: Builder
      };
    `
  }));
  await context.route('https://docs.googleapis.com/v1/documents/**', async route => {
    const request = route.request();
    assert.equal(request.headers().authorization, 'Bearer mock-access-token');
    assert.ok(new URL(request.url()).pathname.endsWith(file + (request.method() === 'POST' ? ':batchUpdate' : '')));
    if (request.method() === 'GET') {
      reads++;
      if (denyRead) return route.fulfill({ status: 403, json: {} });
      if (delayRead) {
        markReadStarted();
        await delayRead;
      }
      await route.fulfill({ json: documentResponse(source, revision) }).catch(() => {});
      return;
    }
    attempted++;
    const update = request.postDataJSON();
    assert.equal(update.writeControl.requiredRevisionId, revision);
    if (stale) {
      stale = false;
      revision = 'concurrent-revision';
      source = source.replace('Synthetic note', 'Concurrent update');
      return route.fulfill({ status: 400, json: {} });
    }
    for (const change of update.requests) {
      if (change.deleteContentRange) {
        const { startIndex, endIndex } = change.deleteContentRange.range;
        assert.ok(endIndex - startIndex <= 5);
        source = source.slice(0, startIndex - 1) + source.slice(endIndex - 1);
      } else {
        const { location, text } = change.insertText;
        source = source.slice(0, location.index - 1) + text + source.slice(location.index - 1);
      }
    }
    revision = 'saved-' + attempted;
    return route.fulfill({ json: {} });
  });
  try {
    await page.goto(url);
    const manifest = await (await page.request.get(url + 'manifest.webmanifest')).json();
    assert.equal(manifest.display, 'standalone');
    assert.equal(manifest.start_url, './');
    assert.equal(manifest.scope, './');
    for (const icon of manifest.icons) assert.ok((await page.request.get(new URL(icon.src, url).href)).ok());
    assert.ok((await page.request.get(url + 'icon-180.png')).ok());
    assert.equal(await page.locator('#dashboard').isVisible(), false);
    assert.equal(await page.locator('#open-live').isVisible(), false);
    assert.ok(await page.locator('#connect').isEnabled());
    await page.locator('#connect').click();
    await page.getByText('Enter your Google Cloud configuration below, then tap Connect Google.').waitFor();
    assert.equal(await page.locator('#client').evaluate(element => document.activeElement === element), true);
    const css = await page.locator('main').evaluate(el => el.scrollWidth <= document.documentElement.clientWidth);
    assert.ok(css, 'dashboard shell fits iPhone viewport');

    await page.locator('#client').fill('synthetic-client.apps.googleusercontent.com');
    await page.locator('#key').fill('synthetic-key');
    await page.locator('#project').fill('123456789');
    await page.getByRole('button', { name: 'Save configuration' }).click();
    await page.waitForFunction(() => window.google?.picker && window.google?.accounts);
    await page.locator('#connect').click();
    assert.equal(await page.locator('#connect').isVisible(), false);
    assert.ok(await page.locator('#pick').isVisible());
    await page.locator('#pick').click();
    await page.evaluate(() => window.mockPick({ action: 'cancel' }));
    await page.locator('#pick').click();
    await page.evaluate(id => window.mockPick({ action: 'picked', docs: [{ id }] }), file);
    await page.getByText('Loaded private agenda.', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Week', exact: true }).click();
    await page.getByText('<script>example</script>', { exact: true }).waitFor();
    assert.equal(await page.getByRole('link', { name: 'Original source' }).count(), 0);

    await page.getByRole('button', { name: 'To do' }).click();
    await page.getByRole('checkbox').first().click();
    await page.getByText('Checklist saved and verified in Google Docs.').waitFor();
    assert.equal(source, firstExpected, 'only the selected completion token changed');
    assert.equal(await page.getByRole('checkbox').first().isChecked(), true);

    stale = true;
    await page.getByRole('checkbox').first().click();
    await page.getByText(/Checklist save could not be confirmed/).waitFor();
    await page.getByText(/Concurrent update/).waitFor();
    assert.equal(await page.getByRole('checkbox').first().isChecked(), true);
    assert.equal(attempted, 2, 'a stale write is never silently retried');

    await page.getByRole('checkbox').nth(1).click();
    await page.getByText('Checklist saved and verified in Google Docs.').waitFor();
    assert.equal(JSON.parse(source).tasks[1].completed, true);
    assert.equal(JSON.parse(source).tasks[0].keep, 'false');
    const readStarted = new Promise(resolve => { markReadStarted = resolve; });
    delayRead = new Promise(resolve => { releaseRead = resolve; });
    await page.locator('#refresh').click();
    await readStarted;
    await page.locator('#lock').click();
    releaseRead();
    await page.getByText('Locked. Connect Google to view your agenda.').waitFor();
    assert.equal(await page.getByText(/Concurrent update/).count(), 0);
    assert.equal(await page.locator('#dashboard').isVisible(), false);
    assert.ok(await page.locator('#connect').isVisible());
    const storage = await page.evaluate(() => ({ local: { ...localStorage }, session: { ...sessionStorage } }));
    const configKey = 'sangraha.familyAgenda.google.v1';
    const selectionKey = 'sangraha.familyAgenda.selection.v1';
    assert.deepEqual(Object.keys(storage.local).sort(), [configKey, selectionKey]);
    const settings = JSON.parse(storage.local[configKey]);
    assert.deepEqual(Object.keys(settings), ['client', 'key', 'project']);
    assert.deepEqual(JSON.parse(storage.local[selectionKey]), { client: settings.client, file });
    assert.deepEqual(storage.session, {});

    const readsBeforeReload = reads;
    await page.reload();
    await page.getByRole('button', { name: 'Forget saved agenda' }).waitFor();
    await page.waitForFunction(() => window.google?.picker && window.google?.accounts);
    assert.equal(reads, readsBeforeReload, 'a saved document must only be read after Google authorization');
    assert.equal(await page.locator('#dashboard').isVisible(), false);
    await page.locator('#connect').click();
    await page.getByText('Loaded private agenda.', { exact: true }).waitFor();
    assert.equal(reads, readsBeforeReload + 1, 'a fresh authorization reopens the picked document');
    assert.equal(await page.evaluate(() => Boolean(window.mockPickerVisible)), false);

    denyRead = true;
    await page.locator('#lock').click();
    await page.locator('#connect').click();
    await page.getByText(/Google Docs access is unavailable/).waitFor();
    assert.equal(await page.locator('#dashboard').isVisible(), false);
    assert.ok(await page.locator('#pick').isEnabled());
    await page.locator('#lock').click();
    await page.getByRole('button', { name: 'Forget saved agenda' }).click();
    assert.equal(await page.evaluate(key => localStorage.getItem(key), selectionKey), null);
    await page.locator('#connect').click();
    await page.getByText('Authorized. Select your private agenda document.').waitFor();
    assert.equal(reads, readsBeforeReload + 2, 'forgetting the document returns to manual selection');
    assert.deepEqual(errors, []);
  } finally {
    releaseRead?.();
    await context.close();
  }
}

async function verifyOfflineShell(browser, url) {
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    await page.goto(url);
    await page.evaluate(async () => { await navigator.serviceWorker.ready; });
    await page.reload();
    await page.waitForFunction(() => navigator.serviceWorker.controller);
    const files = await page.evaluate(async () => {
      const cache = await caches.open('sangraha-family-agenda-shell-v4');
      return (await cache.keys()).map(request => new URL(request.url).pathname).sort();
    });
    assert.deepEqual(files, [
      '/agenda.js', '/app.js', '/icon-180.png', '/icon-192.png', '/icon-512.png',
      '/index.html', '/manifest.webmanifest', '/styles.css'
    ]);
    await context.setOffline(true);
    await page.reload();
    await page.getByText('Locked. Connect Google to view your agenda.').waitFor();
    assert.equal(await page.locator('#dashboard').isVisible(), false);
  } finally {
    await context.close();
  }
}

async function verifySharedOrigin(browser) {
  const context = await browser.newContext({ ...devices['iPhone 13'], serviceWorkers: 'block' });
  try {
    const origin = 'https://shared.example.test';
    await context.route(origin + '/family-agenda/**', async route => {
      const pathname = new URL(route.request().url()).pathname;
      const name = path.basename(pathname.endsWith('/') ? pathname + 'index.html' : pathname);
      await route.fulfill({ path: path.join(root, name), contentType: mime[path.extname(name)] });
    });
    const page = await context.newPage();
    await page.goto(origin + '/family-agenda/');
    const link = page.getByRole('link', { name: 'Open Family Agenda' });
    await link.waitFor();
    assert.equal(await link.getAttribute('href'), 'https://sangraha-family-agenda.web.app/');
    assert.equal(await page.locator('#connect').isVisible(), false);
    assert.equal(await page.locator('#configuration').isVisible(), false);
  } finally {
    await context.close();
  }
}

async function verifyDeploymentConfig(browser, url, managed) {
  const context = await browser.newContext({ ...devices['iPhone 13'], serviceWorkers: 'block' });
  const testKey = 'synthetic-picker-key';
  const testClient = 'synthetic-client.apps.googleusercontent.com';
  const testProject = '123456789';
  try {
    await context.route(url, async (route) => {
      const html = (await fs.readFile(path.join(root, 'index.html'), 'utf8'))
        .replace('data-client=""', `data-client="${testClient}"`)
        .replace('data-project=""', `data-project="${testProject}"`)
        .replace('data-key=""', `data-key="${managed ? testKey : ''}"`);
      await route.fulfill({ body: html, contentType: 'text/html' });
    });
    await context.route('https://accounts.google.com/gsi/client', route => route.fulfill({
      contentType: 'text/javascript',
      body: `window.google ??= {}; google.accounts = {oauth2: {initTokenClient(config) {
        window.capturedClient = config.client_id;
        return {requestAccessToken() {}};
      }}};`
    }));
    await context.route('https://apis.google.com/js/api.js', route => route.fulfill({
      contentType: 'text/javascript',
      body: `window.google ??= {}; google.picker = {}; window.gapi = {load(name, config) {config.callback();}};`
    }));
    const page = await context.newPage();
    await page.goto(url);
    await page.locator('#connect').waitFor();
    assert.equal(await page.locator('#client').isVisible(), false);
    assert.equal(await page.locator('#project').isVisible(), false);
    if (managed) {
      assert.equal(await page.locator('#configuration').isVisible(), false);
    } else {
      await page.locator('#key').fill(testKey);
      await page.getByRole('button', {name: 'Save configuration'}).click();
      await page.reload();
      assert.equal(await page.locator('#key').inputValue(), testKey);
      assert.equal(await page.locator('#settings').evaluate(element => element.open), false);
    }
    await page.waitForFunction(() => window.google?.accounts && window.google?.picker);
    await page.locator('#connect').click();
    await page.waitForFunction(client => window.capturedClient === client, testClient);
    if (managed) {
      assert.equal(await page.evaluate(() => localStorage.length), 0);
    }
  } finally {
    await context.close();
  }
}

(async () => {
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const url = 'http://127.0.0.1:' + server.address().port + '/';
  try {
    for (const [name, engine] of [['Chromium', chromium], ['WebKit', webkit]]) {
      const browser = await engine.launch(name === 'Chromium' ? {
        executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
      } : {});
      try {
        await verify(browser, url);
        await verifySharedOrigin(browser);
        await verifyDeploymentConfig(browser, url, false);
        await verifyDeploymentConfig(browser, url, true);
        if (name === 'Chromium') await verifyOfflineShell(browser, url);
        console.log(name + ' Family Agenda flow passed');
      } finally {
        await browser.close();
      }
    }
  } finally {
    server.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
