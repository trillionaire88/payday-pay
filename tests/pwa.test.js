// Run with: node --test tests/*.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');

test('service worker caches relative paths that exist in the repo', () => {
  const sw = read('sw.js');
  const m = sw.match(/const ASSETS=(\[[^\]]*\])/);
  assert.ok(m, 'ASSETS list not found');
  const assets = JSON.parse(m[1].replace(/'/g, '"'));
  assert.ok(assets.includes('./lib.js'), 'lib.js must be cached for offline use');
  for (const a of assets) {
    assert.ok(a.startsWith('./'), a + ' must be relative so it works on a GitHub Pages sub-folder');
    if (a !== './') assert.ok(fs.existsSync(path.join(root, a)), a + ' is missing');
  }
});

test('manifest start_url and scope are relative', () => {
  const m = JSON.parse(read('manifest.json'));
  assert.equal(m.start_url, './');
  assert.equal(m.scope, './');
  for (const i of m.icons) assert.ok(fs.existsSync(path.join(root, i.src)), i.src + ' is missing');
});

test('page allows pinch-zoom and sets a content security policy', () => {
  const html = read('index.html');
  assert.doesNotMatch(html, /user-scalable=no/);
  assert.doesNotMatch(html, /maximum-scale=1/);
  assert.match(html, /http-equiv="Content-Security-Policy"[^>]*object-src 'none'/);
  assert.match(html, /<script src="lib\.js"><\/script>/);
});

test('store text does not claim the app moves money', () => {
  const m = JSON.parse(read('manifest.json'));
  assert.doesNotMatch(m.description, /^Pay your subscriptions/);
  assert.doesNotMatch(read('index.html'), /name="description" content="Pay your subscriptions/);
});

test('Play install needs: maskable icons, privacy page and offline copies', () => {
  const m = JSON.parse(read('manifest.json'));
  const purposes = m.icons.map(i => i.purpose + ' ' + i.sizes);
  for (const want of ['any 192x192', 'any 512x512', 'maskable 192x192', 'maskable 512x512']) assert.ok(purposes.includes(want), 'missing icon ' + want);
  for (const i of m.icons) assert.ok(fs.existsSync(path.join(root, i.src)), i.src + ' is missing');
  assert.ok(m.id && m.name && m.short_name.length <= 12 && m.display === 'standalone');
  assert.equal(m.theme_color, '#0a0a0a');
  const sw = read('sw.js');
  for (const f of ['./privacy.html', './icon-512-maskable.png']) assert.ok(sw.includes(f), f + ' not cached');
  assert.match(sw, /caches\.match\('\.\/index\.html'\)/, 'offline page fallback missing');
  assert.match(read('index.html'), /href="privacy\.html"/, 'privacy policy not linked in the app');
  assert.match(read('privacy.html'), /id="delete"/, 'privacy policy has no deletion section');
});

test('Back button walks back through views instead of closing the app', () => {
  const html = read('index.html');
  assert.match(html, /history\.pushState\(\{v\}/);
  assert.match(html, /addEventListener\('popstate'/);
});

test('TWA config matches the web app', () => {
  const t = JSON.parse(read('twa/twa-manifest.json'));
  const m = JSON.parse(read('manifest.json'));
  assert.equal(t.name, m.name);
  assert.equal(t.themeColor, m.theme_color);
  assert.match(t.packageId, /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/);
  const a = JSON.parse(read('twa/assetlinks.template.json'));
  assert.equal(a[0].target.package_name, t.packageId);
});
