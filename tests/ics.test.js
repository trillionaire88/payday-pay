// Run with: node --test tests/*.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const PP = require('../lib.js');
const now = new Date(2027, 0, 10, 12, 0, 0);

test('occurrences keep the day of the month and skip past dates', () => {
  const o = PP.occurrences({ due: '2026-12-31', frequency: 'monthly' }, '2027-01-10', 3);
  assert.deepEqual(o, ['2027-01-31', '2027-02-28', '2027-03-31']);
  const w = PP.occurrences({ due: '2027-01-01', frequency: 'fortnightly' }, '2027-01-10', 1);
  assert.deepEqual(w, ['2027-01-15', '2027-01-29']);
});

test('toICS writes valid all-day events with a reminder and escapes text', () => {
  const ics = PP.toICS([{ id: 7, name: 'Gym, Inc; "Pro"\nPlan', amount: 19.5, frequency: 'monthly', due: '2027-01-20' }], now, 2);
  assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\n'));
  assert.ok(ics.endsWith('END:VCALENDAR\r\n'));
  assert.equal((ics.match(/BEGIN:VEVENT/g) || []).length, 2);
  assert.ok(ics.includes('DTSTART;VALUE=DATE:20270120'));
  assert.ok(ics.includes('DTEND;VALUE=DATE:20270121'));
  assert.ok(ics.includes('TRIGGER:-PT15H'));
  assert.ok(ics.includes('SUMMARY:Gym\\, Inc\\; "Pro"\\nPlan due ($19.50)'));
  assert.ok(ics.split('\r\n').every(l => l.length <= 75), 'lines folded to 75 characters');
  assert.ok(!/[^\r]\n/.test(ics), 'only CRLF line endings');
});

test('toICS with no bills is an empty calendar', () => {
  const ics = PP.toICS([], now);
  assert.equal((ics.match(/BEGIN:VEVENT/g) || []).length, 0);
});

test('dueSoon lists unpaid bills due within the window, soonest first', () => {
  const list = [
    { name: 'A', due: '2027-01-13', paid: false },
    { name: 'B', due: '2027-01-09', paid: false },
    { name: 'C', due: '2027-01-11', paid: true },
    { name: 'D', due: '2027-01-14', paid: false },
  ];
  assert.deepEqual(PP.dueSoon(list, now, 3).map(x => x.name), ['B', 'A']);
});

test('index.html offers calendar reminders and escapes bill names in the banner', () => {
  const html = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'index.html'), 'utf8');
  assert.ok(html.includes('exportICS()'));
  assert.ok(html.includes("esc(x.name)+' '+(d<0"));
});
