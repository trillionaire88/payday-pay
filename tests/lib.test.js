// Run with: node --test tests/
const test = require('node:test');
const assert = require('node:assert/strict');
const PP = require('../lib.js');

test('esc turns HTML into plain text', () => {
  assert.equal(PP.esc('<img src=x onerror=alert(1)>'), '&lt;img src=x onerror=alert(1)&gt;');
  assert.equal(PP.esc('"a" & \'b\''), '&quot;a&quot; &amp; &#39;b&#39;');
  assert.equal(PP.esc(null), '');
  assert.equal(PP.esc(12.5), '12.5');
});

test('index.html escapes every user field it writes as HTML', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const raw = ['${x.name}', '${x.notes}', "+x.notes", '${x.frequency}', '${x.category}', '${p.budget}', '${c}</span>'];
  for (const bad of raw) {
    assert.equal(html.includes(bad), false, 'unescaped ' + bad + ' found in index.html');
  }
});
