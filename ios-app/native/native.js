// iPhone-only layer for Payday Pay. build-web.mjs adds it to the iOS copy of
// the app; the website and the Android app never load it.
//
// It gives the app what a web page on iPhone can't do:
//  1. real reminders from the phone, at 9am the day before a bill is due
//  2. backups and calendar files through the iPhone share sheet
//  3. a second copy of the bills in the app's own iOS storage, because iOS may
//     clear web storage when the phone runs low on space
//
// planReminders is pure so it can be tested in Node.
(function (root) {
  'use strict';

  var MAX_PENDING = 60;   // iOS keeps at most 64 scheduled notifications per app.
  var HOUR = 9;

  function dayBefore9am(iso) {
    var p = iso.split('-').map(Number);
    return new Date(p[0], p[1] - 1, p[2] - 1, HOUR, 0, 0, 0);
  }

  // One notification per due date, however many bills fall on it, soonest
  // first. A bill marked paid skips its current due date. Times already past
  // are dropped.
  function planReminders(PP, list, now, months) {
    var from = PP.localDate(now), byDate = {};
    (Array.isArray(list) ? list : []).forEach(function (b) {
      PP.occurrences(b, from, months || 12).forEach(function (d) {
        if (b.paid && d === b.due) return;
        (byDate[d] = byDate[d] || []).push(b);
      });
    });
    return Object.keys(byDate).sort().map(function (d) {
      var bills = byDate[d];
      var total = bills.reduce(function (t, b) { return t + (typeof b.amount === 'number' ? b.amount : 0); }, 0);
      var names = bills.slice(0, 3).map(function (b) { return String(b.name).slice(0, 40); }).join(', ');
      if (bills.length > 3) names += ' and ' + (bills.length - 3) + ' more';
      return {
        at: dayBefore9am(d),
        due: d,
        title: bills.length === 1 ? names + ' is due tomorrow' : bills.length + ' bills are due tomorrow',
        body: bills.length === 1 ? '$' + total.toFixed(2) : names + ' · $' + total.toFixed(2) + ' in total'
      };
    }).filter(function (r) { return r.at > now; }).slice(0, MAX_PENDING).map(function (r, i) {
      r.id = 1000 + i;
      return r;
    });
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { planReminders: planReminders, MAX_PENDING: MAX_PENDING };
    return;
  }

  var cap = root.Capacitor;
  if (!cap || !cap.isNativePlatform || !cap.isNativePlatform()) return;
  var P = cap.Plugins, PP = root.PP;
  var KEYS = ['pp_subs_v2', 'pp_hist_v2', 'pp_pd_v2', 'pp_streak_v2', 'pp_rem_v1'];
  var REM = 'pp_rem_v1';

  function read(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } }
  function remindersOn() { return read(REM) === true; }

  // ---- Second copy of the data in iOS storage ----
  var rawSet = Storage.prototype.setItem, rawRemove = Storage.prototype.removeItem;
  Storage.prototype.setItem = function (k, v) {
    rawSet.call(this, k, v);
    if (this === localStorage && KEYS.indexOf(k) !== -1) {
      P.Preferences.set({ key: k, value: String(v) }).catch(function () {});
      if (k === 'pp_subs_v2') queueReschedule();
    }
  };
  Storage.prototype.removeItem = function (k) {
    rawRemove.call(this, k);
    if (this === localStorage && KEYS.indexOf(k) !== -1) {
      P.Preferences.remove({ key: k }).catch(function () {});
      if (k === 'pp_subs_v2') queueReschedule();
    }
  };

  // If iOS cleared the web storage, put the saved copy back. Only fills keys
  // that are missing, so it can never overwrite newer data.
  function restore() {
    return Promise.all(KEYS.map(function (k) {
      return P.Preferences.get({ key: k }).then(function (r) {
        var here = localStorage.getItem(k);
        if (here === null && r && typeof r.value === 'string') { rawSet.call(localStorage, k, r.value); return true; }
        if (here !== null && (!r || r.value !== here)) P.Preferences.set({ key: k, value: here }).catch(function () {});
        return false;
      }).catch(function () { return false; });
    })).then(function (done) { return done.some(Boolean); });
  }

  // ---- Reminders ----
  var timer = null, chain = Promise.resolve();
  function queueReschedule() { clearTimeout(timer); timer = setTimeout(reschedule, 400); }
  function reschedule() {
    // One at a time, so a quick second change can't interleave with the first.
    chain = chain.then(function () {
      return P.LocalNotifications.getPending().then(function (p) {
        var old = (p && p.notifications || []).map(function (n) { return { id: n.id }; });
        return old.length ? P.LocalNotifications.cancel({ notifications: old }) : null;
      }).then(function () {
        if (!remindersOn()) return null;
        var plan = planReminders(PP, read('pp_subs_v2') || [], new Date(), 12);
        if (!plan.length) return null;
        return P.LocalNotifications.schedule({
          notifications: plan.map(function (r) {
            return { id: r.id, title: r.title, body: r.body, schedule: { at: r.at } };
          })
        });
      });
    }).catch(function () { root.toast && root.toast('⚠️ Reminders could not be updated'); });
    return chain;
  }

  function toggleReminders() {
    if (remindersOn()) {
      localStorage.setItem(REM, 'false');
      return reschedule().then(function () { paint(); root.toast('🔕 Reminders are off'); });
    }
    // iOS shows its own question, and only here, after the person asks for reminders.
    return P.LocalNotifications.requestPermissions().then(function (r) {
      if (!r || r.display !== 'granted') {
        root.toast('Turn on notifications for Payday Pay in the iPhone Settings app');
        return;
      }
      localStorage.setItem(REM, 'true');
      return reschedule().then(function () { paint(); root.toast('🔔 You will get a reminder at 9am the day before each bill'); });
    }).catch(function () { root.toast('⚠️ Reminders could not be turned on'); });
  }

  function paint() {
    var v = document.getElementById('ios-rem-val');
    if (v) v.textContent = remindersOn() ? 'On · 9am the day before' : 'Off · tap to turn on';
  }

  // ---- Files through the share sheet ----
  function shareFile(name, text) {
    return P.Filesystem.writeFile({ path: name, data: text, directory: 'CACHE', encoding: 'utf8' })
      .then(function (r) { return P.Share.share({ files: [r.uri] }); })
      .catch(function (e) {
        if (!/cancel/i.test(String(e && e.message || e))) root.toast('⚠️ The file could not be shared');
      });
  }
  root.exportJSON = function () {
    var d = { subs: read('pp_subs_v2') || [], hist: read('pp_hist_v2') || [], pd: read('pp_pd_v2') || {}, streak: read('pp_streak_v2') || {}, version: '1.0.0', exported: new Date().toISOString() };
    return shareFile('paydaypay-' + PP.localDate(new Date()) + '.json', JSON.stringify(d, null, 2));
  };
  root.exportICS = function () {
    var s = read('pp_subs_v2') || [];
    if (!s.length) { root.toast('⚠️ Add a bill first'); return; }
    return shareFile('payday-pay-bills.ics', PP.toICS(s, new Date(), 12));
  };
  // The web version shares its own address, which inside the app is not a
  // public link. Share words only until the App Store link exists.
  root.shareApp = function () {
    P.Share.share({ title: 'Payday Pay', text: 'Payday Pay shows which bills are due before payday.' }).catch(function () {});
  };

  function start() {
    var cal = document.querySelector('.set-row[onclick="exportICS()"]');
    if (cal && !document.getElementById('ios-rem')) {
      var row = document.createElement('div');
      row.className = 'set-row'; row.id = 'ios-rem';
      row.innerHTML = '<span class="set-label">🔔 Bill Reminders</span><span class="set-val" id="ios-rem-val"></span>';
      row.addEventListener('click', toggleReminders);
      cal.parentNode.insertBefore(row, cal);
    }
    restore().then(function (restored) {
      if (restored && root.go) root.go('home', true);
      paint();
      if (remindersOn()) reschedule();
    });
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible') { paint(); if (remindersOn()) reschedule(); }
    });
  }
  root.PPNative = { planReminders: planReminders, reschedule: reschedule, restore: restore, toggleReminders: toggleReminders, paint: paint };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})(typeof window !== 'undefined' ? window : this);
