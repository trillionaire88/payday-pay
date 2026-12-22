// Payday Pay safety helpers. Pure functions, no DOM, so they run in the
// browser (as window.PP) and in Node for the unit tests (module.exports).
(function (root) {
  'use strict';

  var FREQS = ['weekly', 'fortnightly', 'monthly', 'quarterly', 'yearly'];
  var CATS = ['streaming', 'music', 'software', 'insurance', 'utilities', 'fitness', 'finance', 'other'];
  var PD_FREQS = ['weekly', 'fortnightly', 'monthly'];
  var MAX_SUBS = 500;
  var MAX_HIST = 5000;
  var MAX_TEXT = 200;

  // Escape text before it goes into innerHTML or an HTML attribute.
  function esc(v) {
    return String(v == null ? '' : v)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  // Only allow plain https:// links to be saved or opened. Anything else
  // (javascript:, data:, http:, look-alike schemes, links with a user name
  // or password in them) returns '' so it is never opened.
  function safeUrl(v) {
    if (typeof v !== 'string') return '';
    var s = v.trim();
    if (!s || s.length > 2000) return '';
    if (!/^https:\/\//i.test(s)) return '';
    var u;
    try { u = new URL(s); } catch (e) { return ''; }
    if (u.protocol !== 'https:') return '';
    if (u.username || u.password) return '';
    if (!u.hostname || u.hostname.indexOf('.') === -1) return '';
    return u.href;
  }

  function urlHost(v) {
    var s = safeUrl(v);
    if (!s) return '';
    try { return new URL(s).hostname; } catch (e) { return ''; }
  }

  function text(v, max) {
    if (v == null) return '';
    return String(v).slice(0, max || MAX_TEXT);
  }

  function num(v) {
    var n = typeof v === 'number' ? v : parseFloat(v);
    if (!isFinite(n) || n < 0 || n > 1e7) return null;
    return Math.round(n * 100) / 100;
  }

  function isoDate(v) {
    if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return '';
    var d = new Date(v + 'T00:00:00');
    return isNaN(d.getTime()) ? '' : v;
  }

  function pick(v, list, dflt) {
    return list.indexOf(v) !== -1 ? v : dflt;
  }

  function cleanSub(x) {
    if (!x || typeof x !== 'object') return null;
    var name = text(x.name).trim();
    var amount = num(x.amount);
    var due = isoDate(x.due);
    if (!name || amount === null || !due) return null;
    var usage = parseInt(x.usage, 10);
    var ph = Array.isArray(x.priceHistory) ? x.priceHistory.slice(0, 100).map(function (p) {
      var a = p && num(p.amount);
      return a === null || !p ? null : { amount: a, date: text(p.date, 40) };
    }).filter(Boolean) : [];
    return {
      name: name,
      amount: amount,
      frequency: pick(x.frequency, FREQS, 'monthly'),
      due: due,
      category: pick(x.category, CATS, 'other'),
      url: safeUrl(x.url),
      notes: text(x.notes),
      paid: x.paid === true,
      usage: usage >= 0 && usage <= 5 ? usage : 0,
      id: typeof x.id === 'number' && isFinite(x.id) ? x.id : 0,
      priceHistory: ph
    };
  }

  function cleanHist(x) {
    if (!x || typeof x !== 'object') return null;
    var name = text(x.name).trim();
    var amount = num(x.amount);
    var d = new Date(x.date);
    if (!name || amount === null || isNaN(d.getTime())) return null;
    return { name: name, amount: amount, date: d.toISOString(), type: x.type === 'batch' ? 'batch' : 'single' };
  }

  // Check a backup file before it replaces the saved data. Returns
  // { ok, data, dropped } where data only holds checked, cleaned values.
  function sanitizeImport(d) {
    if (!d || typeof d !== 'object' || Array.isArray(d)) return { ok: false, data: null, dropped: 0 };
    var out = {};
    var dropped = 0;
    var seen = false;
    if (Array.isArray(d.subs)) {
      seen = true;
      out.subs = d.subs.slice(0, MAX_SUBS).map(cleanSub).filter(Boolean);
      dropped += Math.min(d.subs.length, MAX_SUBS) - out.subs.length;
      // Keep ids unique so rows cannot collide.
      out.subs.forEach(function (s, i) { if (!s.id) s.id = Date.now() + i; });
    }
    if (Array.isArray(d.hist)) {
      seen = true;
      out.hist = d.hist.slice(0, MAX_HIST).map(cleanHist).filter(Boolean);
      dropped += Math.min(d.hist.length, MAX_HIST) - out.hist.length;
    }
    if (d.pd && typeof d.pd === 'object') {
      seen = true;
      var day = String(d.pd.day);
      out.pd = {
        freq: pick(d.pd.freq, PD_FREQS, 'fortnightly'),
        day: /^[1-5]$/.test(day) ? day : '4',
        last: isoDate(d.pd.last),
        budget: num(d.pd.budget) || 0
      };
    }
    if (d.streak && typeof d.streak === 'object') {
      seen = true;
      var c = parseInt(d.streak.count, 10);
      out.streak = { count: c >= 0 && c < 100000 ? c : 0, lastDate: isoDate(d.streak.lastDate) };
    }
    return { ok: seen, data: seen ? out : null, dropped: dropped };
  }

  // Calendar date (YYYY-MM-DD) in the person's own time zone. toISOString()
  // gives the UTC date, which is the day before in Australia until 10 am.
  function localDate(d) {
    var m = d.getMonth() + 1, day = d.getDate();
    return d.getFullYear() + '-' + (m < 10 ? '0' : '') + m + '-' + (day < 10 ? '0' : '') + day;
  }

  // Next due date after one billing cycle. Monthly, quarterly and yearly bills
  // move by calendar months and keep their day of the month (baseDay), so a
  // bill due on the 31st falls on 28 Feb and then back on 31 Mar, instead of
  // drifting with a fixed 30 days.
  function addCycle(due, freq, baseDay) {
    var p = String(due).split('-').map(Number);
    var d = new Date(p[0], p[1] - 1, p[2]);
    if (freq === 'weekly') { d.setDate(d.getDate() + 7); return localDate(d); }
    if (freq === 'fortnightly') { d.setDate(d.getDate() + 14); return localDate(d); }
    var months = freq === 'quarterly' ? 3 : freq === 'yearly' ? 12 : 1;
    var want = baseDay || p[2];
    var y = p[0], mo = p[1] - 1 + months;
    y += Math.floor(mo / 12); mo = ((mo % 12) + 12) % 12;
    var last = new Date(y, mo + 1, 0).getDate();
    return localDate(new Date(y, mo, Math.min(want, last)));
  }


  // 1st, 2nd, 3rd, 4th ... 11th, 12th, 13th, 21st.
  function ordinal(n) {
    var v = n % 100;
    if (v >= 11 && v <= 13) return n + 'th';
    return n + ({ 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] || 'th');
  }

  // Next payday strictly after "now", stepping from the last payday the person
  // entered. Monthly pay keeps its day of the month instead of adding 30 days.
  function nextPayday(last, freq, now) {
    if (!isoDate(last)) return null;
    var f = PD_FREQS.indexOf(freq) !== -1 ? freq : 'fortnightly';
    var today = localDate(now || new Date());
    var day = +last.slice(8, 10);
    var n = last, guard = 0;
    while (n <= today && guard++ < 5000) n = addCycle(n, f, day);
    var p = n.split('-').map(Number);
    return new Date(p[0], p[1] - 1, p[2]);
  }

  // Apply an edited amount. A changed amount is added to the price history
  // (newest last, at most 100 entries) so price rises show in Insights.
  function withAmount(sub, amount, whenIso) {
    var a = num(amount);
    if (!sub || a === null || a <= 0) return null;
    var out = {};
    for (var k in sub) if (Object.prototype.hasOwnProperty.call(sub, k)) out[k] = sub[k];
    var hist = Array.isArray(sub.priceHistory) ? sub.priceHistory.slice() : [];
    if (!hist.length && typeof sub.amount === 'number') hist.push({ amount: sub.amount, date: '' });
    if (a !== sub.amount) {
      hist.push({ amount: a, date: whenIso || new Date().toISOString() });
    }
    out.amount = a;
    out.priceHistory = hist.slice(-100);
    return out;
  }

  // Price changes for one subscription, oldest first: [{from, to, date}].
  function priceChanges(sub) {
    var h = (sub && Array.isArray(sub.priceHistory)) ? sub.priceHistory : [];
    var out = [];
    for (var i = 1; i < h.length; i++) {
      if (h[i].amount !== h[i - 1].amount) out.push({ from: h[i - 1].amount, to: h[i].amount, date: h[i].date });
    }
    return out;
  }


  // ---- Calendar reminders (.ics) ----
  // Bills become all-day calendar events with a reminder at 9am the day
  // before, so the phone's own calendar reminds people even when the app is
  // closed. Each bill gets its next occurrences (same date logic as the app,
  // so a bill due on the 31st falls on 28 Feb), not an RRULE that calendars
  // read differently.
  function icsText(v) {
    return String(v == null ? '' : v).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
  }
  function icsFold(line) {
    var out = [], s = line;
    while (s.length > 74) { out.push(s.slice(0, 74)); s = ' ' + s.slice(74); }
    out.push(s);
    return out.join('\r\n');
  }
  function icsStamp(d) {
    return d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  }
  function occurrences(sub, fromIso, months) {
    if (!sub || !isoDate(sub.due)) return [];
    var f = FREQS.indexOf(sub.frequency) !== -1 ? sub.frequency : 'monthly';
    var p = fromIso.split('-').map(Number);
    var end = localDate(new Date(p[0], p[1] - 1 + (months || 12), p[2]));
    var day = +sub.due.slice(8, 10), d = sub.due, out = [], guard = 0;
    while (d < fromIso && guard++ < 2000) d = addCycle(d, f, day);
    while (d <= end && out.length < 60) { out.push(d); d = addCycle(d, f, day); }
    return out;
  }
  function toICS(list, now, months) {
    var n = now || new Date(), from = localDate(n), stamp = icsStamp(n);
    var L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Every Voice//Payday Pay//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'X-WR-CALNAME:Payday Pay bills'];
    (Array.isArray(list) ? list : []).forEach(function (sub, i) {
      var amt = typeof sub.amount === 'number' ? '$' + sub.amount.toFixed(2) : '';
      occurrences(sub, from, months).forEach(function (d) {
        var ymd = d.replace(/-/g, ''), nx = new Date(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10) + 1);
        L.push('BEGIN:VEVENT', 'UID:pp-' + (sub.id || i) + '-' + ymd + '@payday-pay', 'DTSTAMP:' + stamp,
          'DTSTART;VALUE=DATE:' + ymd, 'DTEND;VALUE=DATE:' + localDate(nx).replace(/-/g, ''),
          icsFold('SUMMARY:' + icsText(text(sub.name, 200) + ' due' + (amt ? ' (' + amt + ')' : ''))),
          icsFold('DESCRIPTION:' + icsText('Added by Payday Pay. Mark it paid in the app.')),
          'TRANSP:TRANSPARENT',
          'BEGIN:VALARM', 'ACTION:DISPLAY', 'TRIGGER:-PT15H', icsFold('DESCRIPTION:' + icsText(text(sub.name, 200) + ' is due tomorrow')), 'END:VALARM',
          'END:VEVENT');
      });
    });
    L.push('END:VCALENDAR');
    return L.join('\r\n') + '\r\n';
  }
  // Unpaid bills due within the next `days` days (overdue ones included), soonest first.
  function dueSoon(list, now, days) {
    var today = localDate(now || new Date()), p = today.split('-').map(Number);
    var limit = localDate(new Date(p[0], p[1] - 1, p[2] + (days == null ? 3 : days)));
    return (Array.isArray(list) ? list : []).filter(function (x) { return x && !x.paid && isoDate(x.due) && x.due <= limit; })
      .sort(function (a, b) { return a.due < b.due ? -1 : a.due > b.due ? 1 : 0; });
  }

  var api = { esc: esc, safeUrl: safeUrl, urlHost: urlHost, sanitizeImport: sanitizeImport, cleanSub: cleanSub, localDate: localDate, addCycle: addCycle, ordinal: ordinal, nextPayday: nextPayday, withAmount: withAmount, priceChanges: priceChanges, occurrences: occurrences, toICS: toICS, dueSoon: dueSoon, FREQS: FREQS, CATS: CATS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.PP = api;
})(typeof window !== 'undefined' ? window : this);
