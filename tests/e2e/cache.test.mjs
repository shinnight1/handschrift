// Browser-Test: Cache-Versionen (tools/version.mjs). Jedes Modul lädt mit ?v=, auch in Browsern
// ohne Import Maps (Safari vor 16.4, iPadOS 15): Der Test nimmt die Map aus der Seite, wie ein
// solcher Browser sie übergeht. Kein Modul darf doppelt laden (einmal mit, einmal ohne Version).
// Läuft nur mit Playwright (siehe harness.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { openSite, openApp, writeCells } from './harness.mjs';

const site = await openSite();

// Lädt eine Seite und sammelt die Adressen der eigenen Module (Pfad mit Abfrage).
async function moduleUrls(path, { withoutMap = false, after } = {}) {
  const { page, errors, context } = await site.newPage('desktop');
  const urls = [];
  page.on('request', (r) => {
    const u = new URL(r.url());
    if (/^\/(src|landing)\/.*\.js$/.test(u.pathname)) urls.push(u.pathname + u.search);
  });
  if (withoutMap) {
    await page.route((url) => url.pathname === new URL(path, site.url).pathname, async (route) => {
      const res = await route.fetch();
      const body = (await res.text()).replace(/<script type="importmap">[\s\S]*?<\/script>/, '');
      await route.fulfill({ response: res, body });
    });
  }
  if (path.includes('app/')) await openApp(page, `${site.url}${path}`);
  else await page.goto(`${site.url}${path}`, { waitUntil: 'load' });
  await after?.(page);
  await page.waitForLoadState('networkidle');
  assert.deepEqual(errors, [], path);
  await context.close();
  return urls;
}

for (const path of ['app/?hand=cursive#setzen', 'en/app/', '', 'ki/']) {
  test(`Ohne Import Map lädt jedes Modul mit Version: /${path}`, { skip: site.skip }, async () => {
    const plain = await moduleUrls(path, { withoutMap: true });
    assert.ok(plain.length >= (path.includes('app/') ? 25 : 2), `${plain.length} Module`);
    assert.deepEqual(plain.filter((u) => !/\?v=[0-9a-f]{8}$/.test(u)), [], 'ohne ?v=');
    const files = plain.map((u) => u.split('?')[0]);
    assert.equal(new Set(files).size, files.length, 'kein Modul doppelt');
    // Mit Map dieselben Adressen
    const mapped = await moduleUrls(path);
    assert.deepEqual([...new Set(mapped)].sort(), [...new Set(plain)].sort());
  });
}

test('Ohne Import Map funktioniert die App: schreiben und setzen', { skip: site.skip }, async () => {
  await moduleUrls('app/', {
    withoutMap: true,
    after: async (page) => {
      await writeCells(page, 3);
      assert.equal(await page.textContent('#count'), '3');
      await page.goto(`${site.url}app/#text=Hallo&hand=print`);
      await page.waitForFunction(() => !document.getElementById('save-pdf').disabled);
    },
  });
});
