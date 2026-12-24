// The iPhone layer's reminder planning, plus checks that the store build is clean.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const PP = require('../lib.js');
const { planReminders, MAX_PENDING } = require('../ios-app/native/native.js');
const ios = f => fs.readFileSync(path.join(__dirname, '..', 'ios-app', f), 'utf8');

const now = new Date(2026, 11, 25, 10, 0);
const bill = (o) => Object.assign({ id: 1, name: 'Gym', amount: 30, frequency: 'monthly', due: '2026-12-30', paid: false }, o);

test('a bill gets a reminder at 9am local time the day before it is due', () => {
  const r = planReminders(PP, [bill()], now, 12);
  assert.equal(r[0].at.getTime(), new Date(2026, 11, 29, 9, 0).getTime());
  assert.equal(r[0].title, 'Gym is due tomorrow');
  assert.equal(r[0].body, '$30.00');
  assert.equal(r[1].due, '2027-01-30');
});

test('a reminder time that has passed is not scheduled', () => {
  // Due tomorrow, but 9am today is already gone.
  const r = planReminders(PP, [bill({ due: '2026-12-26' })], now, 12);
  assert.equal(r[0].due, '2027-01-26');
  assert.ok(r.every(x => x.at > now));
});

test('a paid bill skips this due date but keeps the next one', () => {
  const r = planReminders(PP, [bill({ paid: true })], now, 12);
  assert.equal(r[0].due, '2027-01-30');
});

test('bills due on the same day share one reminder with the total', () => {
  const list = ['A', 'B', 'C', 'D'].map((n, i) => bill({ id: i, name: n, amount: 10.5 }));
  const r = planReminders(PP, list, now, 1);
  assert.equal(r[0].title, '4 bills are due tomorrow');
  assert.equal(r[0].body, 'A, B, C and 1 more · $42.00 in total');
  assert.equal(r.filter(x => x.due === '2026-12-30').length, 1);
});

test('a bill on the 31st follows short months', () => {
  const r = planReminders(PP, [bill({ due: '2026-12-31' })], now, 4);
  assert.deepEqual(r.map(x => x.due), ['2026-12-31', '2027-01-31', '2027-02-28', '2027-03-31']);
});

test('never asks iOS for more than it keeps, and ids are unique', () => {
  const list = Array.from({ length: 7 }, (_, i) => bill({ id: i, frequency: 'weekly', due: '2026-12-' + (26 + (i % 6)) }));
  const r = planReminders(PP, list, now, 12);
  assert.equal(r.length, MAX_PENDING);
  assert.ok(MAX_PENDING <= 64);
  assert.equal(new Set(r.map(x => x.id)).size, r.length);
  for (let i = 1; i < r.length; i++) assert.ok(r[i].at >= r[i - 1].at);
});

test('no bills, or broken data, gives no reminders', () => {
  assert.deepEqual(planReminders(PP, [], now, 12), []);
  assert.deepEqual(planReminders(PP, null, now, 12), []);
  assert.deepEqual(planReminders(PP, [bill({ due: 'soon' })], now, 12), []);
});

test('the iPhone build leaves out the service worker and the CI self-test', () => {
  const { execFileSync } = require('node:child_process');
  execFileSync(process.execPath, [path.join(__dirname, '..', 'ios-app', 'build-web.mjs')]);
  const html = ios('www/index.html');
  assert.doesNotMatch(html, /serviceWorker|selftest/);
  assert.match(html, /<script src="native\.js"><\/script>/);
  assert.ok(!fs.existsSync(path.join(__dirname, '..', 'ios-app', 'www', 'selftest.js')));
});

test('the website does not load the iPhone layer', () => {
  assert.doesNotMatch(fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8'), /native\.js/);
});

test('iPhone app settings: package name, export answer, no permissions it does not need', () => {
  const plist = ios('ios/App/App/Info.plist');
  assert.match(ios('capacitor.config.json'), /"appId": "au\.com\.everyvoice\.paydaypay"/);
  assert.match(plist, /ITSAppUsesNonExemptEncryption<\/key>\s*<false\/>/);
  assert.doesNotMatch(plist, /UsageDescription/);
});
