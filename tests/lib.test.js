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

test('safeUrl only lets plain https links through', () => {
  assert.equal(PP.safeUrl('https://www.netflix.com/youraccount'), 'https://www.netflix.com/youraccount');
  assert.equal(PP.safeUrl('  HTTPS://example.com  '), 'https://example.com/');
  for (const bad of [
    'javascript:alert(1)', 'JaVaScRiPt:alert(1)', ' javascript:alert(1)',
    'data:text/html,<script>alert(1)</script>', 'http://example.com',
    'https://user:pass@evil.example', 'https://localhost', 'vbscript:x', '', null, 42, {},
  ]) {
    assert.equal(PP.safeUrl(bad), '', 'should reject ' + String(bad));
  }
  assert.equal(PP.urlHost('https://pay.example.com/x'), 'pay.example.com');
});

test('index.html opens payment links only through the https check', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const opens = html.match(/window\.open\(/g) || [];
  assert.equal(opens.length, 1, 'only openPay may call window.open');
  assert.match(html, /function openPay\(url\)\{const u=PP\.safeUrl\(url\);if\(!u\)return false;/);
});

test('sanitizeImport cleans a booby-trapped backup file', () => {
  const evil = {
    subs: [
      { name: '<img src=x onerror=alert(1)>', amount: '9.99', frequency: 'monthly', due: '2026-12-20',
        category: '" onmouseover="alert(1)', url: 'javascript:alert(1)', notes: 'x'.repeat(5000), paid: 'yes', usage: 99 },
      { name: 'No amount', due: '2026-12-20' },
      'not an object',
      { name: 'Good', amount: 10, frequency: 'weekly', due: '2026-12-21', category: 'music', url: 'https://ok.example.com', paid: true, usage: 3 },
    ],
    hist: [{ name: 'Good', amount: 10, date: '2026-12-01T00:00:00.000Z', type: 'batch' }, { name: 'bad', amount: 'abc', date: 'x' }],
    pd: { freq: '<b>', day: '9', last: 'tomorrow', budget: '<script>' },
    streak: { count: -5, lastDate: '2026-12-01' },
  };
  const res = PP.sanitizeImport(evil);
  assert.equal(res.ok, true);
  assert.equal(res.dropped, 3);
  const [a, b] = res.data.subs;
  assert.equal(res.data.subs.length, 2);
  assert.equal(a.amount, 9.99);
  assert.equal(a.category, 'other');
  assert.equal(a.url, '');
  assert.equal(a.notes.length, 200);
  assert.equal(a.paid, false);
  assert.equal(a.usage, 0);
  assert.equal(b.url, 'https://ok.example.com/');
  assert.equal(b.paid, true);
  assert.equal(b.frequency, 'weekly');
  assert.deepEqual(res.data.pd, { freq: 'fortnightly', day: '4', last: '', budget: 0 });
  assert.deepEqual(res.data.streak, { count: 0, lastDate: '2026-12-01' });
  assert.equal(res.data.hist.length, 1);
  assert.equal(res.data.hist[0].type, 'batch');
});

test('sanitizeImport rejects files that are not backups', () => {
  for (const bad of [null, 'text', 5, [], { hello: 'world' }]) {
    assert.equal(PP.sanitizeImport(bad).ok, false);
  }
});

test('sanitizeImport keeps a normal export unchanged in meaning', () => {
  const good = {
    subs: [{ name: 'Netflix', amount: 16.99, frequency: 'monthly', due: '2027-01-01', category: 'streaming',
      url: '', notes: '', paid: false, usage: 4, id: 123, priceHistory: [{ amount: 16.99, date: '2026-12-01T00:00:00.000Z' }] }],
    hist: [], pd: { freq: 'weekly', day: '2', last: '2026-12-10', budget: 300 }, streak: { count: 4, lastDate: '2026-12-13' },
  };
  const res = PP.sanitizeImport(good);
  assert.equal(res.dropped, 0);
  assert.deepEqual(res.data.subs[0], good.subs[0]);
  assert.deepEqual(res.data.pd, good.pd);
});

test('localDate uses the local calendar day, not the UTC one', () => {
  assert.equal(PP.localDate(new Date(2027, 0, 1, 8, 0)), '2027-01-01');
  assert.equal(PP.localDate(new Date(2026, 11, 5)), '2026-12-05');
});

test('addCycle keeps the billing day of the month', () => {
  assert.equal(PP.addCycle('2026-12-28', 'monthly'), '2027-01-28');
  assert.equal(PP.addCycle('2027-01-31', 'monthly'), '2027-02-28');
  assert.equal(PP.addCycle('2027-02-28', 'monthly', 31), '2027-03-31');
  assert.equal(PP.addCycle('2026-11-15', 'quarterly'), '2027-02-15');
  assert.equal(PP.addCycle('2028-02-29', 'yearly'), '2029-02-28');
  assert.equal(PP.addCycle('2026-12-28', 'weekly'), '2027-01-04');
  assert.equal(PP.addCycle('2026-12-28', 'fortnightly'), '2027-01-11');
});

test('ordinal suffixes', () => {
  assert.deepEqual([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 31].map(PP.ordinal),
    ['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '23rd', '31st']);
});

test('nextPayday steps from the last payday and keeps the day for monthly pay', () => {
  const now = new Date(2026, 11, 20, 9, 0); // 20 Dec 2026, 9 am local
  assert.equal(PP.localDate(PP.nextPayday('2026-12-10', 'fortnightly', now)), '2026-12-24');
  assert.equal(PP.localDate(PP.nextPayday('2026-12-17', 'weekly', now)), '2026-12-24');
  assert.equal(PP.localDate(PP.nextPayday('2026-01-31', 'monthly', now)), '2026-12-31');
  assert.equal(PP.localDate(PP.nextPayday('2026-12-20', 'weekly', now)), '2026-12-27', 'payday today moves to next one');
  assert.equal(PP.nextPayday('', 'weekly', now), null);
  assert.equal(PP.nextPayday('not-a-date', 'weekly', now), null);
});

test('withAmount records a price change and leaves an unchanged amount alone', () => {
  const sub = { name: 'Netflix', amount: 16.99, priceHistory: [{ amount: 16.99, date: '2026-01-01T00:00:00.000Z' }] };
  const up = PP.withAmount(sub, '18.99', '2026-12-20T00:00:00.000Z');
  assert.equal(up.amount, 18.99);
  assert.equal(up.priceHistory.length, 2);
  assert.deepEqual(PP.priceChanges(up), [{ from: 16.99, to: 18.99, date: '2026-12-20T00:00:00.000Z' }]);
  assert.equal(sub.amount, 16.99, 'original is not changed');
  const same = PP.withAmount(up, 18.99, '2026-12-21T00:00:00.000Z');
  assert.equal(same.priceHistory.length, 2);
  assert.equal(PP.withAmount(sub, 'abc'), null);
  assert.equal(PP.withAmount(sub, 0), null);
  const old = PP.withAmount({ name: 'Old', amount: 5 }, 6, 'x');
  assert.deepEqual(PP.priceChanges(old), [{ from: 5, to: 6, date: 'x' }], 'subs saved before history existed still track');
});
