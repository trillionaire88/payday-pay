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
